import type { ApiResponse, WorkspaceFileContent } from './api';
import { apiFetch } from './api-transport';

export async function getFileContent(cwd: string, path: string, signal?: AbortSignal): Promise<ApiResponse<WorkspaceFileContent>> {
  try {
    const response = await apiFetch(`/api/files/content?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`, { signal });
    const data = await response.json().catch(() => ({})) as WorkspaceFileContent & { error?: string; code?: string; downloadable?: boolean };
    if (!response.ok) {
      return {
        success: false,
        error: data.error || `HTTP ${response.status}`,
        ...(response.status === 401 || response.status === 403 || data.code === 'PROJECT_TRUST_REQUIRED' ? { code: 'FILE_READ_FORBIDDEN' } : {}),
        ...(data.downloadable && data.path ? { data } : {}),
      };
    }
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to read file' };
  }
}
