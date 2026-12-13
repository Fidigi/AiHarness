import { apiFetch } from './api-transport';
import type { ApiSession } from './api';

export interface SideChatRow { id: string; title?: string; updatedAt: string; activity?: 'running' | 'unread' | 'attention' }

export const sideChatReads = new EventTarget();
export const publishSideChatRead = () => { sideChatReads.dispatchEvent(new Event('read')); };

function url(parent: string): string { return `/api/sessions/${encodeURIComponent(parent)}/side-chats`; }

export async function listSideChats(parent: string, signal: AbortSignal, activity = false): Promise<SideChatRow[]> {
  const response = await apiFetch(url(parent) + (activity ? '?activity=true' : ''), { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<SideChatRow[]>;
}

export async function createSideChat(parent: string, signal: AbortSignal): Promise<ApiSession> {
  const response = await apiFetch(url(parent), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal });
  const data = await response.json() as ApiSession & { error?: string };
  if (!response.ok || data.sideChat?.parentSessionId !== parent) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
