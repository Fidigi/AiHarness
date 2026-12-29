import { apiFetch, type ApiResponse, type ApiSession } from './api';
import type { DisplayedSessionCopyTarget } from '../components/session-row-copy-target';

export async function forkSavedSession(id: string, cwd: string, signal: AbortSignal, foreign = false): Promise<ApiResponse<ApiSession>> {
  const failure = { success: false, error: 'The saved conversation could not be forked.' };
  try {
    const response = await apiFetch(`/api/sessions/${encodeURIComponent(id)}/fork`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(foreign ? { expectedCwd: cwd } : {}), signal,
    });
    if (!response.ok) return failure;
    const data = await response.json() as ApiSession;
    return typeof data?.id === 'string' && data.id && data.id !== id && data.cwd === cwd && data.parentId === id
      ? { success: true, data } : failure;
  } catch { return failure; }
}

/** Fixed native endpoint; captured cwd is a source comparison, not an execution
 * root or destination. Never fall back to generic clone or retry a refusal. */
export async function copyDisplayedSession(
  target: Readonly<DisplayedSessionCopyTarget>, signal?: AbortSignal,
): Promise<ApiResponse<ApiSession>> {
  try {
    const response = await apiFetch(`/api/sessions/${encodeURIComponent(target.sessionId)}/clone`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ entryId: target.entryId, expectedCwd: target.cwd }),
    });
    if (!response.ok) return { success: false, error: 'Displayed session entry could not be copied.' };
    const data = await response.json() as ApiSession;
    if (!data || typeof data.id !== 'string' || !data.id || data.id === target.sessionId || data.cwd !== target.cwd
      || data.metadata?.clonedFromSessionId !== target.sessionId || data.metadata?.clonedFromEntryId !== target.entryId) {
      return { success: false, error: 'Displayed session entry could not be copied.' };
    }
    return { success: true, data };
  } catch {
    return { success: false, error: 'Displayed session entry could not be copied.' };
  }
}
