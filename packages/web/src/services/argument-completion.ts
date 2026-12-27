import type { ApiResponse } from './api';
import { apiFetch } from './api-transport';

export async function completeExtensionArgument(sessionId: string, name: string, draft: {
  cwd: string; completionId: string; text: string; cursor: number;
}, signal: AbortSignal): Promise<ApiResponse<string>> {
  const response = await apiFetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}/command-completion/${encodeURIComponent(name)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft), signal,
  }).catch(() => undefined);
  if (response?.status === 204) return { success: true };
  if (response?.status !== 200) return { success: false };
  const data = await response.json().catch(() => undefined);
  const value = data?.insertion;
  return typeof value === 'string' && value.length > 0 && value.length <= 4096 && new TextEncoder().encode(value).length <= 4096
    && !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/u.test(value) ? { success: true, data: value } : { success: false };
}
