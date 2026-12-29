import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { atomicWriteStableFile, readBoundedResourceText } from '@ai-harness/core';
import type { SidebarChange, SidebarMutationResult, SidebarReadReceipt, SidebarState } from '@ai-harness/core';
import { withSidebarLock } from './sidebar-lock.js';

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_READS = 4_000;
const EMPTY: SidebarState = { version: 1, revision: 'initial', families: [], projects: [] };
export function sidebarError(status: number, code: string): Error {
  return Object.assign(new Error(code), { status, code });
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && !!value.trim() && Buffer.byteLength(value) <= max
    && !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
}
const projectOrder = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.length <= 256
  && value.every(cwd => text(cwd, 4096)) && new Set(value).size === value.length;

export function parseSidebarChange(value: unknown): SidebarChange {
  const invalid = (): never => { throw sidebarError(400, 'invalid-sidebar-change'); };
  if (!record(value)) return invalid();
  if (value.kind === 'families') {
    if (Object.keys(value).some(key => !['kind', 'ids', 'pinned', 'archived'].includes(key))
      || !Array.isArray(value.ids) || !value.ids.length || value.ids.length > 100
      || !value.ids.every(id => text(id, 256) && !id.startsWith('draft:'))
      || new Set(value.ids).size !== value.ids.length
      || ((value.pinned === undefined) === (value.archived === undefined))
      || (value.pinned !== undefined && typeof value.pinned !== 'boolean')
      || (value.archived !== undefined && typeof value.archived !== 'boolean')) return invalid();
  } else if (value.kind === 'project') {
    if (Object.keys(value).some(key => !['kind', 'cwd', 'name', 'pinned', 'order'].includes(key)) || !text(value.cwd, 4096)
      || value.order !== undefined && (!projectOrder(value.order) || typeof value.cwd !== 'string' || !value.order.includes(value.cwd))
      || (value.pinned === undefined ? value.name !== null && !text(value.name, 120)
        : typeof value.pinned !== 'boolean' || value.name !== undefined)) return invalid();
  } else if (value.kind === 'move-project') {
    if (Object.keys(value).some(key => !['kind', 'cwd', 'before'].includes(key))
      || !text(value.cwd, 4096) || (value.before !== null && !text(value.before, 4096))) return invalid();
  } else if (value.kind === 'order-projects') {
    if (Object.keys(value).some(key => !['kind', 'cwds'].includes(key)) || !projectOrder(value.cwds)) return invalid();
  } else if (value.kind === 'archive-project') {
    if (Object.keys(value).some(key => !['kind', 'cwd', 'projectId', 'ids', 'older', 'protect'].includes(key)) || !text(value.cwd, 4096)
      || value.protect !== undefined && (!Array.isArray(value.protect) || value.protect.length > 100 || !value.protect.every(id => text(id, 256)))
      || !text(value.projectId, 4100) || typeof value.older !== 'boolean' || !Array.isArray(value.ids) || !value.ids.length || value.ids.length > 100
      || !value.ids.every(id => text(id, 256) && !id.startsWith('draft:')) || new Set(value.ids).size !== value.ids.length) return invalid();
  } else return invalid();
  return structuredClone(value) as unknown as SidebarChange;
}
function validateState(value: unknown): SidebarState {
  if (!record(value) || value.version !== 1 || !text(value.revision, 64)
    || Object.keys(value).some(key => !['version', 'revision', 'families', 'projects', 'reads'].includes(key))
    || !Array.isArray(value.families) || value.families.length > 10_000
    || !Array.isArray(value.projects) || value.projects.length > 256) throw sidebarError(503, 'invalid-sidebar-state');
  const time = (value: unknown) => value === undefined || typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  for (const item of value.families) {
    if (!record(item) || !text(item.id, 256) || typeof item.pinned !== 'boolean' || typeof item.archived !== 'boolean'
      || !time(item.pinnedAt) || !time(item.archivedAt)
      || Object.keys(item).some(key => !['id', 'pinned', 'archived', 'pinnedAt', 'archivedAt'].includes(key))) throw sidebarError(503, 'invalid-sidebar-state');
  }
  for (const item of value.projects) {
    if (!record(item) || !text(item.cwd, 4096) || !path.isAbsolute(item.cwd)
      || (item.name !== undefined && !text(item.name, 120))
      || (item.pinned !== undefined && typeof item.pinned !== 'boolean')
      || Object.keys(item).some(key => !['cwd', 'name', 'pinned'].includes(key))) throw sidebarError(503, 'invalid-sidebar-state');
  }
  if (new Set(value.families.map(item => item.id)).size !== value.families.length
    || new Set(value.projects.map(item => item.cwd)).size !== value.projects.length) throw sidebarError(503, 'invalid-sidebar-state');
  if (value.reads !== undefined && (!Array.isArray(value.reads) || value.reads.length > MAX_READS
    || !value.reads.every(item => record(item) && text(item.sessionId, 256) && text(item.messageId, 256) && text(item.epoch, 64)
      && typeof item.sequence === 'number' && Number.isSafeInteger(item.sequence) && item.sequence >= 0
      && Object.keys(item).every(key => ['sessionId', 'messageId', 'epoch', 'sequence'].includes(key)))
    || new Set(value.reads.map(item => item.sessionId)).size !== value.reads.length)) throw sidebarError(503, 'invalid-sidebar-state');
  return value as unknown as SidebarState;
}

/** Fresh reads, atomic private writes, exclusive cooperating-process lock. No journal writes. */
export class SidebarStateStore {
  private undo = new Map<string, { revision: string; before: SidebarState; expires: number }>();
  constructor(private readonly file: string) {}
  async read(): Promise<SidebarState> {
    let source: string;
    try { source = await readBoundedResourceText(this.file, MAX_BYTES); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return structuredClone(EMPTY);
      throw sidebarError(503, 'sidebar-state-unavailable');
    }
    try { return validateState(JSON.parse(source)); }
    catch { throw sidebarError(503, 'invalid-sidebar-state'); }
  }
  private async withLock<T>(operation: (before: SidebarState, verify: () => Promise<void>) => Promise<T>): Promise<T> {
    return withSidebarLock(this.file, async verify => {
      const before = await this.read();
      await verify();
      return operation(before, verify);
    });
  }
  private async write(state: SidebarState, verify: () => Promise<void>): Promise<void> {
    try { validateState(state); }
    catch { throw sidebarError(400, 'sidebar-state-limit'); }
    await atomicWriteStableFile(this.file, JSON.stringify(state) + '\n', { overwrite: true, mode: 0o600, maxBytes: MAX_BYTES, beforeCommit: verify });
  }
  async acknowledgeRead(capture: () => SidebarReadReceipt): Promise<SidebarReadReceipt> {
    return this.withLock(async (before, verify) => {
      const receipt = capture();
      const reads = before.reads ?? [];
      const previous = reads.find(row => row.sessionId === receipt.sessionId);
      if (previous?.epoch === receipt.epoch && previous.sequence >= receipt.sequence && previous.messageId === receipt.messageId) return previous;
      const next = [...reads.filter(row => row.sessionId !== receipt.sessionId), receipt].slice(-MAX_READS);
      await this.write({ ...before, reads: next }, verify);
      return receipt;
    });
  }
  async mutate(revision: unknown, change?: SidebarChange, undoToken?: string, authorize?: () => void | Promise<void>): Promise<SidebarMutationResult> {
    if (!text(revision, 64)) throw sidebarError(400, 'invalid-sidebar-revision');
    return this.withLock(async (before, verify) => {
      if (before.revision !== revision) throw sidebarError(409, 'sidebar-state-conflict');
      for (const [token, entry] of this.undo) if (entry.expires <= Date.now()) this.undo.delete(token);
      let state = structuredClone(before);
      const reorder = (cwds: string[]) => {
        const registered = new Map(state.projects.map(item => [item.cwd, item]));
        const order = new Set(cwds);
        state.projects = [...cwds.map(cwd => registered.get(cwd) ?? { cwd }), ...state.projects.filter(row => !order.has(row.cwd))];
      };
      if (undoToken) {
        const entry = this.undo.get(undoToken);
        if (!entry || entry.revision !== revision) throw sidebarError(409, 'sidebar-undo-expired');
        state = { ...structuredClone(entry.before), reads: before.reads };
      } else if (change?.kind === 'families') {
        for (const id of change.ids) {
          const row = state.families.find(item => item.id === id) ?? { id, pinned: false, archived: false };
          if (row.archived) { row.pinned = false; delete row.pinnedAt; } // Legacy simultaneous flags: archive wins.
          if (change.pinned !== undefined) {
            row.pinned = change.pinned;
            if (change.pinned) { row.pinnedAt ??= Date.now(); row.archived = false; delete row.archivedAt; }
            else delete row.pinnedAt;
          }
          if (change.archived !== undefined) {
            row.archived = change.archived;
            if (change.archived) { row.archivedAt = Date.now(); row.pinned = false; delete row.pinnedAt; }
            else delete row.archivedAt;
          }
          state.families = state.families.filter(item => item.id !== id);
          if (row.pinned || row.archived) state.families.push(row);
        }
      } else if (change?.kind === 'order-projects') {
        reorder(change.cwds);
      } else if (change?.kind === 'project' || change?.kind === 'move-project') {
        const project = state.projects.find(item => item.cwd === change.cwd) ?? { cwd: change.cwd };
        if (change.kind === 'project') {
          if (change.pinned !== undefined) {
            if (change.pinned) project.pinned = true;
            else delete project.pinned;
          } else if (change.name === null) delete project.name;
          else project.name = change.name.trim();
          if (!state.projects.some(item => item.cwd === change.cwd)) state.projects.push(project);
          if (change.order) reorder(change.order);
        } else if (change.cwd !== change.before) {
          state.projects = state.projects.filter(item => item.cwd !== change.cwd);
          if (change.before && !state.projects.some(item => item.cwd === change.before)) state.projects.push({ cwd: change.before });
          const index = change.before ? state.projects.findIndex(item => item.cwd === change.before) : state.projects.length;
          state.projects.splice(index, 0, project);
        }
      } else throw sidebarError(400, 'invalid-sidebar-change');
      state.revision = randomUUID();
      await this.write(state, async () => {
        await verify();
        const check = authorize?.();
        if (check) { await check; await verify(); }
      });
      if (undoToken) { this.undo.delete(undoToken); return { state }; }
      while (this.undo.size >= 100) this.undo.delete(this.undo.keys().next().value!);
      const token = randomUUID();
      this.undo.set(token, { before, revision: state.revision, expires: Date.now() + 60_000 });
      return { state, undoToken: token };
    });
  }
}
