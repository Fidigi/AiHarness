import type { AgentRunSnapshot, Message } from '@ai-harness/core';
import type { ApiResponse } from './api';
import { apiFetch } from './api-transport';

export async function enqueueAgentMessage(
  runId: string,
  kind: 'steer' | 'follow-up',
  content: string,
  blocks?: Message['blocks'],
): Promise<ApiResponse<AgentRunSnapshot>> {
  try {
    const response = await apiFetch(`/api/agent/runs/${encodeURIComponent(runId)}/queue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, content, blocks }),
    });
    const data = await response.json().catch(() => ({})) as AgentRunSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to queue message' };
  }
}

export async function clearAgentQueue(
  runId: string,
  kind?: 'steer' | 'follow-up',
): Promise<ApiResponse<AgentRunSnapshot>> {
  try {
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : '';
    const response = await apiFetch(`/api/agent/runs/${encodeURIComponent(runId)}/queue${query}`, { method: 'DELETE' });
    const data = await response.json().catch(() => ({})) as AgentRunSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to clear queue' };
  }
}
