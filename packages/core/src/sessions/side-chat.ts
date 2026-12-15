import type { Session } from '../types/index.js';
import type { SessionEntry } from './session-manager.js';
import { sessionEntryPath } from './session-context.js';

export const SIDE_CHAT_KEY = 'aiHarnessSideChat';
export const SIDE_CHAT_BOUNDARY = 'side-chat-boundary';
export const SIDE_CHAT_TOOLS = ['read', 'grep', 'find', 'ls', 'bash', 'powershell'] as const;
export const SIDE_CHAT_CONTEXT = 'This side chat starts here. Earlier messages are a frozen snapshot of the parent conversation for reference. Only messages after this boundary are tasks for this chat; do not continue unfinished work from the parent.';

type SideChat = { version: 1; sourceEntryId: string; boundaryEntryId: string; tools: string[] };

/** Undefined means a regular session; false is a damaged reserved marker, never a tool fallback. */
export function readSideChat(session: Pick<Session, 'id' | 'parentId' | 'metadata'>): SideChat | false | undefined {
  const property = Object.getOwnPropertyDescriptor(session.metadata ?? {}, SIDE_CHAT_KEY);
  if (!property) return undefined;
  const row: unknown = property.value;
  if (!row || typeof row !== 'object' || Array.isArray(row) || typeof session.parentId !== 'string'
    || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(session.parentId) || session.parentId === session.id) return false;
  const read = (key: string): unknown => Object.getOwnPropertyDescriptor(row, key)?.value;
  const sourceEntryId = read('sourceEntryId'), boundaryEntryId = read('boundaryEntryId'), tools = read('tools');
  const entryId = (value: unknown): value is string => typeof value === 'string' && value.length > 0
    && Buffer.byteLength(value) <= 256 && !/[\x00-\x1f\x7f-\x9f]/u.test(value);
  if (Reflect.ownKeys(row).length !== 4 || read('version') !== 1 || !entryId(sourceEntryId) || !entryId(boundaryEntryId)
    || !Array.isArray(tools) || tools.length > SIDE_CHAT_TOOLS.length) return false;
  const owned = Array.from({ length: tools.length }, (_, index) => Object.getOwnPropertyDescriptor(tools, index)?.value as unknown);
  if (!owned.every((value): value is string => SIDE_CHAT_TOOLS.some(name => name === value))
    || new Set(owned).size !== owned.length) return false;
  return { version: 1, sourceEntryId, boundaryEntryId, tools: owned };
}

/** Partition by graph identity, not wall-clock order or the times copied rows carry. */
export function readSideChatOwnEntries(entries: readonly SessionEntry[], leaf: string | undefined, boundaryId: string): SessionEntry[] | undefined {
  const path = sessionEntryPath(entries, leaf);
  if (!path.complete) return undefined;
  const boundary = path.entries.findIndex(row => row.id === boundaryId && row.type === 'custom_message'
    && row.customType === SIDE_CHAT_BOUNDARY && row.display === false);
  return boundary < 0 ? undefined : path.entries.slice(boundary + 1);
}
