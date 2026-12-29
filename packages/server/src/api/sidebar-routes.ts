import { Router, type Request, type Response, type NextFunction } from 'express';
import { readSideChat, type SidebarReadReceipt, type SidebarState } from '@ai-harness/core';
import type { RuntimeServices } from '../runtime/services.js';
import { parseSidebarChange, sidebarError, SidebarStateStore } from '../runtime/sidebar-state.js';
import { requireCapability } from '../security/request-security.js';
import { sessionCopyRequest } from './session-copy-request.js';
import { deleteProjectBatch, matchesBatchIds, planProjectBatch } from './rail-project-batch.js';

function readId(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && Buffer.byteLength(value) <= 256
    && !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
}

export function createSidebarRouter(services: Promise<RuntimeServices>, file: string, readEpoch: string, sideMutations: Set<string>): {
  router: Router; projectPaths(): Promise<string[]>; readReceipts(): Promise<SidebarReadReceipt[]>; close(): Promise<void>;
} {
  const router = Router();
  const store = new SidebarStateStore(file);
  const pending = new Set<Promise<unknown>>();
  let closed = false;
  function write<T>(operation: () => Promise<T>): Promise<T> {
    if (closed) return Promise.reject(sidebarError(503, 'sidebar-state-busy'));
    const work = Promise.resolve().then(operation);
    pending.add(work);
    void work.then(() => pending.delete(work), () => pending.delete(work));
    return work;
  }
  const runningFamilies = ({sessionManager,agentRuntime}: RuntimeServices) => new Set(agentRuntime.listRunning().map(run => {
    const session = sessionManager.get(run.sessionId);
    const parentId = session && (readSideChat(session) || session.metadata?.subagent === true ? session.parentId : undefined);
    const owner = (parentId ? sessionManager.get(parentId) : undefined) ?? session;
    return owner?.branchId || owner?.id || run.sessionId;
  }));
  const project = (state: SidebarState, runtime: RuntimeServices): SidebarState => {
    if (!state.families.some(row => row.archived)) return state;
    const running = runningFamilies(runtime);
    return {...state, families:state.families.flatMap(row => {
      if (!row.archived) return [row];
      const messageAt = runtime.sessionManager.lastConversationMessageAt(row.id);
      if (running.has(row.id) || row.archivedAt !== undefined && messageAt !== undefined && messageAt > row.archivedAt) return [];
      return [{id:row.id,pinned:false,archived:true,...(row.archivedAt !== undefined ? {archivedAt:row.archivedAt} : {})}];
    })};
  };
  router.use(requireCapability('sessions'), (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); });
  router.get('/', async (_request, response, next) => {
    try { response.json(project(await store.read(), await services)); } catch (error) { next(error); }
  });
  router.get('/project-batch', requireCapability('workspace:read'), async (request, response, next) => {
    try {
      const runtime = await services;
      const protect = [request.query.protect ?? []].flat();
      if (protect.length > 100 || !protect.every(readId)) throw sidebarError(400, 'invalid-sidebar-change');
      const { detail } = await planProjectBatch(runtime, project(await store.read(), runtime), request.query.cwd, request.query.projectId, protect);
      if (!response.destroyed) response.json(detail);
    } catch (error) { next(error); }
  });
  router.delete('/project-batch', requireCapability('workspace:read'), async (request, response, next) => {
    try {
      const { cwd, projectId, ids } = request.body ?? {};
      if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(readId)) throw sidebarError(400, 'invalid-sidebar-change');
      const runtime = await services;
      const { detail, order } = await planProjectBatch(runtime, project(await store.read(), runtime), cwd, projectId);
      if (!matchesBatchIds(ids, detail.deleteIds)) throw sidebarError(409, 'sidebar-project-changed');
      if (!response.destroyed) response.json(await write(() => deleteProjectBatch(runtime, order, sideMutations)));
    } catch (error) { next(error); }
  });
  router.post('/read', async (request, response, next) => {
    const lifetime = sessionCopyRequest(request, response);
    try {
      const body = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some(key => !['sessionId', 'messageId', 'cwd', 'epoch'].includes(key))
        || !readId(body.sessionId) || body.sessionId.startsWith('draft:') || !readId(body.messageId)
        || typeof body.cwd !== 'string' || !body.cwd || Buffer.byteLength(body.cwd) > 4_096) {
        throw sidebarError(400, 'invalid-sidebar-read');
      }
      const { sessionId, messageId, cwd, epoch } = body;
      if (epoch !== readEpoch) throw sidebarError(409, 'sidebar-read-changed');
      const { sessionManager, agentRuntime } = await services;
      const session = sessionManager.get(sessionId);
      if (!session || session.cwd !== cwd) throw sidebarError(404, 'sidebar-session-not-found');
      const workspace = session.workspaceId;
      const receipt = await write(() => store.acknowledgeRead(() => {
        lifetime.signal.throwIfAborted();
        if (sessionManager.get(sessionId) !== session || session.cwd !== cwd || session.workspaceId !== workspace
          || session.messages.at(-1)?.id !== messageId) throw sidebarError(409, 'sidebar-read-changed');
        return { sessionId, messageId, epoch: readEpoch, sequence: agentRuntime.journal.lastSequence(sessionId) };
      }));
      if (!lifetime.signal.aborted) response.json(receipt);
    } catch (error) { if (!lifetime.signal.aborted) next(error); }
    finally { lifetime.dispose(); }
  });
  router.post('/', async (request, response, next) => {
    try {
      const body = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some(key => !['revision', 'change', 'undoToken'].includes(key))
        || (body.undoToken !== undefined && (typeof body.undoToken !== 'string' || body.undoToken.length > 64 || body.change !== undefined))) {
        throw sidebarError(400, 'invalid-sidebar-change');
      }
      let change = body.undoToken === undefined ? parseSidebarChange(body.change) : undefined;
      const runtime = await services;
      let scopeCheck: (() => Promise<void>) | undefined;
      if (change?.kind === 'archive-project') {
        const { cwd, projectId, ids, older, protect } = change;
        const snapshot = await store.read();
        scopeCheck = async () => {
          const { detail } = await planProjectBatch(runtime, project(snapshot, runtime), cwd, projectId, protect);
          if (!matchesBatchIds(ids, older ? detail.olderIds : detail.archiveIds)) throw sidebarError(409, 'sidebar-project-changed');
        };
        change = { kind: 'families', ids, archived: true };
      }
      if (change) {
        const order = change.kind === 'order-projects' ? change.cwds : change.kind === 'project' ? change.order : undefined;
        if (order) for (const cwd of order) if (await runtime.workspaceManager.resolve(cwd, { kind: 'directory' }) !== cwd) {
          throw sidebarError(409, 'sidebar-project-changed');
        }
        if (change.kind === 'families') {
          const known = new Set(runtime.sessionManager.list().map(session => session.branchId || session.id));
          if (change.ids.some(id => !known.has(id))) throw sidebarError(404, 'sidebar-family-not-found');
        } else if (change.kind !== 'order-projects') {
          change.cwd = await runtime.workspaceManager.resolve(change.cwd, { kind: 'directory' });
          if (change.kind === 'move-project' && change.before) change.before = await runtime.workspaceManager.resolve(change.before, { kind: 'directory' });
        }
      }
      const idsToArchive = change?.kind === 'families' && change.archived === true ? change.ids : undefined;
      const authorize = idsToArchive ? async () => {
        if (scopeCheck) await scopeCheck();
        const running = runningFamilies(runtime);
        if (idsToArchive.some(id => running.has(id))) throw sidebarError(409, 'sidebar-family-running');
      } : undefined;
      const result = await write(() => store.mutate(body.revision, change, body.undoToken, authorize));
      response.json({...result,state:project(result.state,runtime)});
    } catch (error) { next(error); }
  });
  router.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
    const failure = error as { code?: string; status?: number };
    if (failure && typeof failure.code === 'string' && /^(?:invalid-sidebar-|sidebar-)[a-z-]+$/.test(failure.code)
      && [400, 404, 409, 503].includes(failure.status ?? 0)) {
      response.status(failure.status!).json({ error: failure.code, code: failure.code });
    } else next(error);
  });
  return {
    router,
    projectPaths: async () => (await store.read()).projects.map(item => item.cwd),
    readReceipts: async () => (await store.read()).reads ?? [],
    close() {
      closed = true;
      return Promise.allSettled([...pending]).then(() => undefined);
    },
  };
}
