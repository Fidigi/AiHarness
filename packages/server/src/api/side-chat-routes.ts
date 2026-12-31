import { Router } from 'express';
import { lstat } from 'node:fs/promises';
import { readSideChat, SessionBranchCancelledError, type Session, type SidebarReadReceipt } from '@ai-harness/core';
import { providerOperation } from '../runtime/provider-administration.js';
import { resolveAgentRunPolicy } from '../runtime/agent-run-policy.js';
import { resolveEffectiveConfiguration } from '../config/effective-configuration.js';
import type { RuntimeServices } from '../runtime/services.js';
import { sessionCopyRequest } from './session-copy-request.js';
import { serializeSessionPage } from './session-pagination.js';

const MAX_SIDE_CHATS = 100;
const main = (session: Session | undefined): session is Session & { cwd: string } => Boolean(
  session?.cwd && readSideChat(session) === undefined && !session.parentAgentId && session.metadata?.subagent !== true,
);

export function createSideChatRouter(servicesPromise: Promise<RuntimeServices>, mutations: Set<string>,
  readEpoch: string, readReceipts: () => Promise<SidebarReadReceipt[]>): Router {
  const router = Router({ mergeParams: true });
  router.get('/', providerOperation(servicesPromise, async (req, res) => {
    const { sessionManager: manager, agentRuntime, workspaceManager, trustManager } = await servicesPromise;
    const parent = manager.get(req.params.id);
    if (!main(parent)) { res.status(404).json({ error: 'Parent session is unavailable.' }); return; }
    const { cwd, workspaceId } = parent;
    let reads: Map<string, SidebarReadReceipt> | undefined;
    let runWorkspaceId = workspaceId;
    if (req.query.activity === 'true') {
      const receipts = await readReceipts();
      const workspace = await workspaceManager.describe(cwd, false);
      if (workspace.cwd !== cwd || (workspaceId !== undefined && workspaceId !== workspace.id) || !await trustManager.isTrusted(cwd)
        || manager.get(parent.id) !== parent || parent.cwd !== cwd || parent.workspaceId !== workspaceId || !main(parent)) {
        res.status(409).json({ error: 'Parent session is unavailable.' }); return;
      }
      runWorkspaceId = workspace.id;
      reads = new Map(receipts.map(row => [row.sessionId, row]));
    }
    const rows = manager.list().filter(session => session.parentId === parent.id && session.cwd === cwd
      && session.workspaceId === workspaceId && !!readSideChat(session));
    res.json(rows.slice(0, MAX_SIDE_CHATS).map(session => {
      const { id, title, updatedAt } = session;
      const row = { id, title, updatedAt };
      if (!reads) return row;
      const run = agentRuntime.getSessionRun(id);
      if (!run || run.sessionId !== id || run.cwd !== cwd || (run.workspaceId !== undefined && run.workspaceId !== runWorkspaceId)) return row;
      if (!['completed', 'stopped', 'failed'].includes(run.phase)) return { ...row, activity: 'running' };
      const read = reads.get(id);
      if (read?.epoch === readEpoch && read.sequence >= run.lastSequence && read.messageId === session.messages.at(-1)?.id) return row;
      return { ...row, activity: run.phase === 'failed' ? 'attention' : 'unread' };
    }));
  }));
  router.post('/', providerOperation(servicesPromise, async (req, res, next) => {
    const { id } = req.params;
    if (req.body !== undefined && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) {
      res.status(400).json({ error: 'Side chat creation does not accept workspace or tool overrides.' }); return;
    }
    if (mutations.has(id)) { res.status(409).json({ code: 'SIDE_CHAT_BUSY', error: 'Session family is busy.' }); return; }
    const lifetime = sessionCopyRequest(req, res);
    mutations.add(id);
    try {
      const services = await servicesPromise, manager = services.sessionManager;
      const parent = manager.get(id) ?? await manager.loadFromStore(id) ?? undefined;
      if (!main(parent)) { res.status(409).json({ code: 'SIDE_CHAT_SOURCE', error: 'The source cannot start a side chat.' }); return; }
      if (manager.list().filter(session => session.parentId === id && readSideChat(session) !== undefined).length >= MAX_SIDE_CHATS) {
        res.status(409).json({ code: 'SIDE_CHAT_LIMIT', error: 'Side chat inventory limit reached.' }); return;
      }
      const { cwd, workspaceId } = parent;
      const registry = services.agentRuntime.getSessionExtensionRegistry(id);
      const current = () => !lifetime.signal.aborted && manager.get(id) === parent && parent.cwd === cwd
        && parent.workspaceId === workspaceId && main(parent) && services.agentRuntime.getSessionExtensionRegistry(id) === registry;
      const root = await lstat(cwd);
      const authorize = async () => {
        if (!current() || !root.isDirectory() || await services.workspaceManager.resolve(cwd, { kind: 'directory' }) !== cwd
          || !await services.trustManager.isTrusted(cwd)) return false;
        const actual = await lstat(cwd);
        return current() && actual.isDirectory() && actual.dev === root.dev && actual.ino === root.ino;
      };
      if (!await authorize()) { res.status(409).json({ code: 'SIDE_CHAT_SOURCE', error: 'The source workspace is unavailable.' }); return; }
      const fallback = await resolveAgentRunPolicy(services, parent, { cwd, workspaceId, projectTrusted: true, registry });
      const tools = services.agentRuntime.captureSideChatTools(parent, fallback);
      const run = services.agentRuntime.getSessionRun(id);
      const active = run && !['completed', 'failed', 'stopped'].includes(run.phase) ? run : undefined;
      const selection = { provider: active?.provider ?? fallback.provider, model: active?.model ?? fallback.model,
        thinking: fallback.thinking, systemPrompt: resolveEffectiveConfiguration(services, { projectId: workspaceId, session: parent }).values.systemPrompt };
      const provider = services.resolveProvider(selection.provider, registry);
      if (!provider || services.resolveProvider(selection.provider) !== provider) {
        res.status(409).json({ code: 'SIDE_CHAT_SOURCE', error: 'The parent provider is not available to the side chat.' }); return;
      }
      const side = await manager.createSideChat(id, tools, { signal: lifetime.signal, current, authorize: async () => {
        if (!await authorize()) return false;
        const fresh = await resolveAgentRunPolicy(services, parent, { cwd, workspaceId, projectTrusted: true, registry });
        if (!await authorize()) return false;
        const admitted = new Set(services.agentRuntime.captureSideChatTools(parent, fresh));
        return services.resolveProvider(selection.provider, registry) === provider
          && services.resolveProvider(selection.provider) === provider && tools.every(name => admitted.has(name));
      } }, selection);
      if (res.destroyed) return;
      if (!side) { res.status(409).json({ code: 'SIDE_CHAT_EMPTY', error: 'A saved parent conversation is required.' }); return; }
      res.status(201).json(serializeSessionPage(side, { limit: 80 }));
    } catch (error) {
      if (res.destroyed || lifetime.signal.aborted) return;
      if (error instanceof SessionBranchCancelledError || error instanceof DOMException && error.name === 'AbortError') {
        res.status(409).json({ code: 'SIDE_CHAT_SOURCE', error: 'Side chat admission was withdrawn.' });
      } else next(error);
    } finally { lifetime.dispose(); mutations.delete(id); }
  }));
  return router;
}
