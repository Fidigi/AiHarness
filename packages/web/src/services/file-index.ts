import type { ApiResponse } from './api';
import { apiFetch } from './api-transport';

export interface WorkspaceFileIndex {
  files: string[];
  directories?: string[];
  truncated: boolean;
  total: number;
  directoryTotal?: number;
}

export async function searchFiles(cwd: string, query: string, signal?: AbortSignal): Promise<ApiResponse<WorkspaceFileIndex>> {
  try {
    const response = await apiFetch(`/api/files/index?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(query)}`, { signal });
    const data = await response.json().catch(() => ({})) as WorkspaceFileIndex & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to search files' };
  }
}
