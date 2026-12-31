import { sessionEntryParent } from './session-context.js';
import type { SessionEntry } from './session-manager.js';

// Check every branch, not just the current model projection. A tool result must answer
// a call on this path and no leaf (including the selected position) may split a group.
export function completeRecoveryGraph(entries: SessionEntry[], activeLeaf?: string): boolean {
  const children = new Map<string | undefined, SessionEntry[]>();
  for (const entry of entries) {
    const parent = sessionEntryParent(entry), siblings = children.get(parent);
    if (siblings) siblings.push(entry); else children.set(parent, [entry]);
  }
  const stack = (children.get(undefined) ?? []).map(entry => ({ entry, pending: [] as string[] }));
  let visited = 0;
  while (stack.length) {
    const next = stack.pop()!, entry = next.entry;
    let pending = next.pending;
    if (entry.type === 'command' && (entry.status === 'queued' || entry.status === 'running')) return false;
    if (entry.type === 'message') {
      if (entry.role === 'tool') {
        if (!entry.toolCallId || !pending.includes(entry.toolCallId)) return false;
        pending = pending.filter(id => id !== entry.toolCallId);
      } else {
        if (pending.length) return false;
        const blocks = entry.blocks?.filter(b => b.type === 'tool_call') ?? [];
        const calls = entry.toolCalls ?? blocks;
        if (calls.length > 1024 || calls.length && entry.role !== 'assistant' || calls.some(call => !call?.id || !call.name)) return false;
        pending = calls.map(call => call.id);
        if (new Set(pending).size !== pending.length || blocks.length && (blocks.length !== pending.length || blocks.some((b, i) => b.id !== pending[i]))) return false;
      }
    }
    const branch = children.get(entry.id);
    if ((!branch || entry.id === activeLeaf) && pending.length) return false;
    for (const child of branch ?? []) stack.push({ entry: child, pending });
    visited++;
  }
  // Strict journal decoding already rejects duplicate IDs. Unreachable nodes have broken/cyclic ancestry.
  return visited === entries.length && entries.some(e => e.type === 'message');
}
