import type { ApiResponse } from './api';
import { apiFetch } from './api-transport';

interface FileManagerAvailability {
  available: boolean;
  reason?: 'remote-request' | 'unsupported-platform';
}
const endpoint = '/api/workspaces/file-manager';

export async function getFileManagerAvailability(signal?: AbortSignal): Promise<ApiResponse<FileManagerAvailability>> {
  try {
    const response = await apiFetch(endpoint, { signal, cache: 'no-store' });
    const data = await response.json().catch(() => ({})) as FileManagerAvailability & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'File manager availability failed' };
  }
}

export async function openWorkspaceInFileManager(cwd: string): Promise<ApiResponse<void>> {
  try {
    const response = await apiFetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd }),
    });
    const data = await response.json().catch(() => ({})) as { error?: string; code?: string };
    if (!response.ok) return { success: false, error: data.error || `HTTP ${response.status}`, code: data.code };
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to open the file manager' };
  }
}
