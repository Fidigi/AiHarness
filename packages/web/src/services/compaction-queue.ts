import type { MessageContentBlock, QueuedAgentMessage } from '@ai-harness/core';
import { apiFetch } from './api-transport';

export async function changeCompactionQueue(sessionId: string, compactionId: string, cwd: string,
  action: 'park' | 'recall' | 'stop', input?: { content: string; blocks: MessageContentBlock[] } | { messageId: string }): Promise<QueuedAgentMessage> {
  const response = await apiFetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}/compact/${encodeURIComponent(compactionId)}/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd, ...input }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  return result;
}
