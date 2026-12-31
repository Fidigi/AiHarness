import type { ApiResponse } from './api';
import { apiFetch } from './api-transport';

export interface DeleteSessionResult {
  deletedCount?: number;
  requiresCascade?: boolean;
  descendants?: Array<{ id: string; title?: string }>;
}

/** Delete a session, surfacing branch descendants before an explicit cascade. */
export async function deleteSession(sessionId: string, cascade = false, expectedCwd?: string): Promise<ApiResponse<DeleteSessionResult>> {
  try {
    const query = new URLSearchParams();
    if (cascade) query.set('cascade', 'true');
    if (expectedCwd) query.set('expectedCwd', expectedCwd);
    const response = await apiFetch(`/api/sessions/${encodeURIComponent(sessionId)}${query.size ? `?${query}` : ''}`, { method: 'DELETE' });
    const payload = await response.json().catch(() => ({})) as {
      error?: string; code?: string; deletedCount?: number; descendants?: Array<{ id: string; title?: string }>;
    };
    if (response.status === 409 && payload.code === 'CASCADE_CONFIRMATION_REQUIRED') {
      return {
        success: false,
        error: payload.error || 'Cascade confirmation required',
        data: { requiresCascade: true, descendants: payload.descendants ?? [] },
      };
    }
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return { success: true, data: { deletedCount: payload.deletedCount } };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to delete session',
    };
  }
}
