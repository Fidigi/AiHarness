import type { ApiSession } from './api';
import { apiFetch } from './api-transport';

export async function navigateSessionHistory(session: Pick<ApiSession, 'id' | 'cwd' | 'activeLeafId'>,
  entryId: string, beforeUser: boolean, signal: AbortSignal): Promise<{ session: ApiSession; treeRevision: string }> {
  const response = await apiFetch(`/api/agent/sessions/${encodeURIComponent(session.id)}/history`, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cwd: session.cwd, expectedActiveLeafId: session.activeLeafId ?? null, entryId,
      ...(beforeUser ? { beforeUser: true } : {}) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
