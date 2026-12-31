import type { SessionQuotePreview } from '@ai-harness/core';
import { apiFetch } from './api-transport';

export async function fetchSessionQuote(id: string, cwd: string, signal: AbortSignal, sourceCwd?: string): Promise<SessionQuotePreview> {
  const query = new URLSearchParams({ cwd });
  if (sourceCwd && sourceCwd !== cwd) query.set('sourceCwd', sourceCwd);
  const response = await apiFetch(`/api/agent/session-quotes/${encodeURIComponent(id)}?${query}`, { signal });
  if (!response.ok) throw new Error('Unavailable quote');
  return response.json();
}
