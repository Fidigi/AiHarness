import type { Message } from '@ai-harness/core';
import { getSessionRecord } from '../store/session-store';

export interface SessionScrollPosition {
  top: number;
  fromBottom: number;
  anchorId?: string;
  anchorOffset?: number;
  updatedAt: number;
}

export function scrollStorageKey(cwd: string): string {
  return `ai-harness:scroll:v1:${encodeURIComponent(cwd)}`;
}

export function normalizeSessionScroll(value: unknown): SessionScrollPosition | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Partial<SessionScrollPosition>;
  if (!Number.isFinite(input.top) || !Number.isFinite(input.fromBottom) || !Number.isFinite(input.updatedAt)
    || Date.now() - input.updatedAt! > 24 * 60 * 60 * 1_000) return undefined;
  return {
    top: Math.max(0, Math.min(1_000_000_000, input.top!)),
    fromBottom: Math.max(0, Math.min(1_000_000_000, input.fromBottom!)),
    ...(typeof input.anchorId === 'string' && input.anchorId.length <= 500 ? { anchorId: input.anchorId } : {}),
    ...(Number.isFinite(input.anchorOffset) ? { anchorOffset: Math.max(-1_000_000, Math.min(1_000_000, input.anchorOffset!)) } : {}),
    updatedAt: input.updatedAt!,
  };
}

export function readSessionScroll(cwd: string, sessionId: string): SessionScrollPosition | undefined {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(scrollStorageKey(cwd)) ?? '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    return normalizeSessionScroll(getSessionRecord(parsed as Record<string, unknown>, sessionId));
  } catch {
    return undefined;
  }
}

/** Count only loaded entries after the last observed tail. Older pages increase
 * its index, not the unread count; a missing/retired tail grants no new evidence. */
export function unseenMessagesAfter(messages: readonly Pick<Message, 'id'>[], tailId: string | undefined): number {
  const index = tailId === undefined ? -1 : messages.findIndex(message => message.id === tailId);
  return index < 0 ? 0 : messages.length - index - 1;
}
