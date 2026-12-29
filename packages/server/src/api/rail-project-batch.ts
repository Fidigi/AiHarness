import { readSideChat, type Session, type SidebarProjectBatch, type SidebarState } from '@ai-harness/core';
import type { RuntimeServices } from '../runtime/services.js';
import { sidebarError } from '../runtime/sidebar-state.js';
import { libraryCheckout } from './session-library.js';

const limit = 100;
export const matchesBatchIds = (expected: readonly string[], actual?: readonly string[]) => !!actual
  && expected.length === actual.length && new Set(expected).size === actual.length && expected.every(id => actual.includes(id));

/** Resolve the same authorized grouping as the catalogue, never the materialized browser page. */
export async function planProjectBatch(services: RuntimeServices, state: SidebarState, cwd: unknown, projectId: unknown, protect: readonly string[] = []) {
  if (typeof cwd !== 'string' || Buffer.byteLength(cwd) > 4_096 || typeof projectId !== 'string') throw sidebarError(400, 'invalid-sidebar-change');
  const anchor = await libraryCheckout(services, cwd);
  if (!anchor || anchor.missing || anchor.projectId !== projectId) throw sidebarError(409, 'sidebar-project-changed');
  const paths = new Set([cwd]);
  if (!projectId.startsWith('cwd:')) {
    const checkouts = await services.workspaceManager.listWorktrees(cwd);
    // The Git inventory itself caps this listing at 500. Refuse an ambiguous scope.
    if (checkouts.length >= 500) throw sidebarError(409, 'sidebar-project-changed');
    const occupied = new Set(services.sessionManager.list().map(row => row.cwd));
    for (const item of checkouts) if (item.path !== cwd && occupied.has(item.path)) {
      const checkout = await libraryCheckout(services, item.path);
      if (checkout && !checkout.missing && checkout.projectId === projectId) paths.add(item.path);
    }
  }
  const all = services.sessionManager.list();
  const inProject = (session: Session) => !!session.cwd && paths.has(session.cwd);
  const selected = all.filter(inProject);
  const ids = new Set(selected.map(row => row.id));
  const running = new Set(services.agentRuntime.listRunning().map(run => run.sessionId));
  const busy = (row: Session) => running.has(row.id) || row.commands?.some(command => command.status === 'running' || command.status === 'queued');
  const familyId = (row: Session) => {
    const parent = row.parentId && (readSideChat(row) !== undefined || row.metadata?.subagent === true)
      ? services.sessionManager.get(row.parentId) : undefined;
    const owner = parent ?? row;
    return owner.branchId || owner.id;
  };
  const archived = new Set(state.families.filter(row => row.archived).map(row => row.id));
  const pinned = new Set(state.families.filter(row => row.pinned).map(row => row.id));
  const protectedIds = new Set(protect);
  const named = new Set(selected.filter(row => readSideChat(row) === undefined && row.metadata?.subagent !== true).map(familyId));
  const blocked = new Set<string>(), latest = new Map<string, number>();
  for (const row of all) {
    const id = familyId(row);
    if (!named.has(id)) continue;
    if (!inProject(row) || busy(row) || protectedIds.has(row.id)) blocked.add(id);
    else latest.set(id, Math.max(latest.get(id) ?? 0, services.sessionManager.lastConversationMessageAt(row.id) ?? row.createdAt.getTime()));
  }
  const archive = [...named].filter(id => !archived.has(id) && !pinned.has(id) && !blocked.has(id));
  const cutoff = Date.now() - 7 * 86_400_000;
  const older = archive.filter(id => (latest.get(id) ?? Infinity) < cutoff);
  const runningFamilies = new Set(all.filter(busy).map(familyId));
  const kept = new Set(selected.filter(row => runningFamilies.has(familyId(row))).map(row => row.id));
  // Retain every ancestor of a surviving child; unlike a cascade, a batch must
  // never rewrite another checkout or orphan a running conversation.
  const parentOf = new Map(selected.map(row => [row.id, row.parentId]));
  for (const row of all) if (!ids.has(row.id) || kept.has(row.id)) {
    let parent = row.parentId;
    while (parent && ids.has(parent) && !kept.has(parent)) { kept.add(parent); parent = parentOf.get(parent); }
  }
  const deletable = selected.filter(row => !kept.has(row.id));
  const detail: SidebarProjectBatch = { count: deletable.length, kept: kept.size, archived: [...named].filter(id => archived.has(id)).length,
    archiveCount: archive.length, archiveIds: archive.length <= limit ? archive : undefined,
    olderCount: older.length, olderIds: older.length <= limit ? older : undefined };
  const order: Session[] = [];
  if (deletable.length <= limit) {
    // Descendants first so an I/O failure cannot leave a surviving child of a removed parent.
    const pending = new Map(deletable.map(row => [row.id, row]));
    while (pending.size) {
      const parents = new Set([...pending.values()].map(row => row.parentId));
      const leaves = [...pending.values()].filter(row => !parents.has(row.id));
      if (!leaves.length) break;
      for (const leaf of leaves) { order.push(leaf); pending.delete(leaf.id); }
    }
    if (!pending.size) detail.deleteIds = order.map(row => row.id);
  }
  return { detail, order };
}

export async function deleteProjectBatch(services: RuntimeServices, order: readonly Session[], locked: Set<string>) {
  const reservations: Array<() => void> = [], deletedIds: string[] = [];
  if (order.some(row => locked.has(row.id))) throw sidebarError(409, 'sidebar-family-running');
  for (const row of order) locked.add(row.id);
  try {
    for (const row of order) {
      const release = services.agentRuntime.reserveManualCompaction(row);
      if (!release) throw sidebarError(409, 'sidebar-family-running');
      reservations.push(release);
    }
    for (const row of order) {
      // Delete precisely the confirmed set. Do not cascade into newly discovered rows.
      try { if (!await services.sessionManager.delete(row.id)) break; }
      catch { break; }
      deletedIds.push(row.id);
    }
    return { deletedIds, complete: deletedIds.length === order.length };
  } finally {
    reservations.forEach(release => release());
    for (const row of order) locked.delete(row.id);
  }
}
