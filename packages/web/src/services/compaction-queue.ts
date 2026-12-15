import type { MessageContentBlock, QueuedAgentMessage } from '@ai-harness/core';
import { apiFetch } from './api-transport';
import { getRunAuthority, getSessionRecord, useSessionStore, type DraftAttachment } from '../store/session-store';

export async function changeCompactionQueue(sessionId: string, compactionId: string, cwd: string,
  action: 'park' | 'recall' | 'stop', input?: { content: string; blocks: MessageContentBlock[] } | { messageId: string }): Promise<QueuedAgentMessage> {
  const response = await apiFetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}/compact/${encodeURIComponent(compactionId)}/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd, ...input }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  return result;
}

export async function parkCompactionPrompt(sessionId: string, compactionId: string, cwd: string,
  draft: string, content: string, attachments: DraftAttachment[]): Promise<void> {
  await changeCompactionQueue(sessionId, compactionId, cwd, 'park', { content, blocks: [
    { type: 'text', text: content }, ...attachments.map(({ id: _id, ...attachment }) => ({ type: 'image' as const, ...attachment })),
  ] });
  const state = useSessionStore.getState();
  if (getRunAuthority(state.runAuthorities, sessionId)?.deleted) return;
  if (getSessionRecord(state.drafts, sessionId) === draft) state.setDraft(sessionId, '');
  for (const attachment of attachments) state.removeAttachment(sessionId, attachment.id);
}

export async function recallCompactionPrompt(sessionId: string, compactionId: string, cwd: string, messageId: string,
  images: (message: QueuedAgentMessage) => DraftAttachment[]): Promise<void> {
  const message = await changeCompactionQueue(sessionId, compactionId, cwd, 'recall', { messageId });
  const state = useSessionStore.getState();
  if (getRunAuthority(state.runAuthorities, sessionId)?.deleted) return;
  state.setDraft(sessionId, [message.content, getSessionRecord(state.drafts, sessionId)].filter(Boolean).join('\n\n'));
  state.addAttachments(sessionId, images(message));
}
