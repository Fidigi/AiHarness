import type { SerializedSession, Session, SessionManager, TranscriptNotice } from '@ai-harness/core';
import { getTranscriptNotices, readSideChat, serializeSession, TRANSCRIPT_NOTICE_SETTING, WorkspaceManager } from '@ai-harness/core';
import type { ConfigurationStore } from '../config/config-store.js';

export const DEFAULT_MESSAGE_PAGE_SIZE = 80;
export const MAX_MESSAGE_PAGE_SIZE = 250;

export interface SessionMessagePageInfo {
  start: number;
  end: number;
  total: number;
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
  nextBefore?: string;
  nextAfter?: string;
  revision: number;
  tailMessageId?: string;
  targetIndex?: number;
}

export interface PaginatedSerializedSession extends SerializedSession {
  messagePage: SessionMessagePageInfo;
  sideChat?: { parentSessionId: string; boundaryEntryId: string };
}

export interface SessionPageOptions {
  limit?: number;
  before?: string;
  around?: string;
  includeCommands?: boolean;
}

export function boundedMessageLimit(value: unknown, fallback = DEFAULT_MESSAGE_PAGE_SIZE, allowZero = false): number {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (!Number.isSafeInteger(parsed)) return fallback;
  const minimum = allowZero ? 0 : 1;
  return Math.max(minimum, Math.min(MAX_MESSAGE_PAGE_SIZE, parsed as number));
}

/**
 * Select a stable message window without serializing the rest of a potentially
 * large session. Cursors are message IDs so appends do not invalidate them.
 */
export function getSessionMessagePage(
  session: Session,
  options: SessionPageOptions = {},
): { messages: Session['messages']; page: SessionMessagePageInfo } {
  const total = session.messages.length;
  const limit = boundedMessageLimit(options.limit, DEFAULT_MESSAGE_PAGE_SIZE, true);
  let start = total;
  let end = total;
  let targetIndex: number | undefined;

  if (limit > 0 && options.around) {
    targetIndex = session.messages.findIndex(message => message.id === options.around);
    if (targetIndex < 0) {
      throw Object.assign(new Error('Message target not found'), {
        status: 404,
        code: 'MESSAGE_TARGET_NOT_FOUND',
      });
    }
    const desiredBefore = Math.floor(limit / 3);
    start = Math.max(0, Math.min(targetIndex - desiredBefore, Math.max(0, total - limit)));
    end = Math.min(total, start + limit);
  } else if (limit > 0) {
    if (options.before) {
      const beforeIndex = session.messages.findIndex(message => message.id === options.before);
      if (beforeIndex < 0) {
        throw Object.assign(new Error('Message cursor not found'), {
          status: 400,
          code: 'MESSAGE_CURSOR_NOT_FOUND',
        });
      }
      end = beforeIndex;
    }
    start = Math.max(0, end - limit);
  }

  const page: SessionMessagePageInfo = {
    start,
    end,
    total,
    hasMoreBefore: start > 0,
    hasMoreAfter: end < total,
    ...(start > 0 && session.messages[start] ? { nextBefore: session.messages[start].id } : {}),
    ...(end < total && end > 0 && session.messages[end - 1] ? { nextAfter: session.messages[end - 1].id } : {}),
    revision: session.updatedAt.getTime(),
    ...(total ? { tailMessageId: session.messages[total - 1]!.id } : {}),
    ...(targetIndex === undefined ? {} : { targetIndex }),
  };
  return { messages: session.messages.slice(start, end), page };
}

/** A cold transcript projection, never an extension callback or a model message. */
export function visibleCustomText(entries:Awaited<ReturnType<SessionManager['getActiveBranchEntries']>>,textFor:(entry:{id:string;customType:string;content:string})=>string){
  const items:Array<{id:string;text:string}>=[];let bytes=0;
  for(let i=entries.length-1;i>=0 && items.length<256;i--){
    const entry=entries[i];if(entry.type!=='custom_message'||entry.display!==true)continue;
    const row={id:entry.id,text:textFor(entry)},size=Buffer.byteLength(JSON.stringify(row));
    if(bytes+size>512*1024)continue;
    bytes+=size;items.push(row);
  }
  return items.reverse();
}

/** Passive presentation on the exact checkout; all-off and metadata-only reads need no ancestry. */
export async function sessionTranscriptNotices(manager: SessionManager, session: Session,
  messageIds: readonly string[], configuration: ConfigurationStore, readEntries = () => manager.getActiveBranchEntries(session.id)) {
  const cwd = session.cwd, workspaceId = session.workspaceId, leaf = session.activeLeafId;
  const settings = configuration.getNoticeSettings(workspaceId ?? (cwd ? WorkspaceManager.idForCanonicalPath(cwd) : undefined));
  const kinds = Object.keys(TRANSCRIPT_NOTICE_SETTING) as TranscriptNotice['kind'][];
  const noticeKinds = kinds.filter(kind => settings[TRANSCRIPT_NOTICE_SETTING[kind]]);
  const visible = new Set(messageIds);
  let transcriptNotices: TranscriptNotice[] = [];
  if (noticeKinds.length && visible.size) {
    try {
      const entries = await readEntries();
      if (manager.get(session.id) === session && session.cwd === cwd && session.workspaceId === workspaceId && session.activeLeafId === leaf) {
        transcriptNotices = getTranscriptNotices(entries, settings).filter(notice => visible.has(notice.afterEntryId)).slice(-500);
      }
    } catch {
      // Auxiliary presentation requires complete owned ancestry; never guess from a raw journal.
    }
  }
  return { noticeKinds, transcriptNotices };
}

export function serializeSessionPage(
  session: Session,
  options: SessionPageOptions = {},
): PaginatedSerializedSession {
  const { messages, page } = getSessionMessagePage(session, options);
  const pagedSession: Session = {
    ...session,
    messages,
    ...(options.includeCommands === false ? { commands: undefined } : {}),
  };
  const wire = serializeSession(pagedSession);
  const side = readSideChat(session);
  if (side !== undefined) wire.metadata = undefined;
  return { ...wire, messagePage: page, ...(side ? { sideChat: { parentSessionId: session.parentId!, boundaryEntryId: side.boundaryEntryId } } : {}) };
}
