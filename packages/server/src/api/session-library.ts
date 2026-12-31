import path from 'node:path';
import { readSideChat, WorkspacePathError, type SessionLibraryCheckout, type SessionLibraryPage } from '@ai-harness/core';
import type { RuntimeServices } from '../runtime/services.js';

export async function libraryCheckout(services: RuntimeServices, cwd: string, groupByGit = true): Promise<SessionLibraryCheckout | undefined> {
  const { workspaceManager: manager, trustManager } = services;
  if (!path.isAbsolute(cwd)) return;
  const fallback = { cwd, projectId: `cwd:${cwd}`, projectName: path.basename(cwd) || cwd, sessions: [] };
  try {
    if (await manager.resolve(cwd, { kind: 'directory' }) !== cwd) return;
    const trust = groupByGit ? await trustManager.getStatus(cwd) : undefined;
    const git = trust?.decision === true && !trust.decisionError ? await manager.gitInfo(cwd) : undefined;
    return { ...fallback, missing: false, projectId: git?.projectId ?? fallback.projectId,
      projectName: git?.projectName ?? fallback.projectName, branch: git?.branch };
  } catch (error) {
    if (!(error instanceof WorkspacePathError)) throw error;
    if (error.code !== 'NOT_FOUND') return;
    // Even an unavailable history destination must still be under a canonical allowed root.
    if (await manager.resolve(cwd, { mustExist: false }).catch(() => undefined) === cwd) return { ...fallback, missing: true };
    return undefined;
  }
}

export async function sessionLibraryPage(services: RuntimeServices, start: number, cancelled: () => boolean,
  savedProjects: readonly string[] = []): Promise<SessionLibraryPage> {
  const all = services.sessionManager.list(), running = new Set(services.agentRuntime.listRunning().map(run => run.sessionId));
  // Page both inventories. Do not scan neighboring session records to prove a saved path is empty.
  const total = savedProjects.length + all.length;
  const checkouts = new Map<string, SessionLibraryCheckout | undefined>();
  let offset = start;
  for (; offset < Math.min(start + 64, total) && !cancelled(); offset++) {
    const session = offset < savedProjects.length ? undefined : all[offset - savedProjects.length];
    const cwd = session?.cwd ?? savedProjects[offset];
    if (!cwd || session && readSideChat(session) !== undefined) continue;
    if (!checkouts.has(cwd)) {
      if (checkouts.size >= 12) break;
      checkouts.set(cwd, await libraryCheckout(services, cwd));
    }
    if (session) checkouts.get(cwd)?.sessions.push({ id: session.id, familyId: session.branchId || session.id,
      title: session.title?.slice(0, 500), running: running.has(session.id), createdAt: session.createdAt.getTime(),
      activityAt: services.sessionManager.lastConversationMessageAt(session.id) ?? session.createdAt.getTime() });
  }
  // A saved name isn't authority, and a missing directory without journal hits has no history to recover.
  return { checkouts: [...checkouts.values()].filter((row): row is SessionLibraryCheckout => !!row && (!row.missing || !!row.sessions.length)),
    ...(offset < total ? { next: offset } : {}) };
}
