import { setTimeout as pause } from 'node:timers/promises';
import type { APIRequestContext } from '@playwright/test';

export const quotaAdmissionMs = 63_000; // Below the independent 70s fixture, including cleanup.

export async function reserveQuota(request: Pick<APIRequestContext, 'get'>, baseURL = '', reserve = 200,
  deadline = performance.now() + quotaAdmissionMs, signal?: AbortSignal): Promise<void> {
  const cancelled = () => Object.assign(new Error('Quota admission cancelled.'), { name: 'AbortError' });
  const remaining = () => {
    if (signal?.aborted) throw cancelled();
    const value = deadline - performance.now();
    if (value <= 0) throw new Error('Quota admission deadline exhausted.');
    return value;
  };
  while (true) {
    const observations: Array<{ headers: Record<string, string>; reserve: number }> = [];
    for (const [endpoint, needed] of [['/api/agent/running', reserve], ['/api/auth/status', 60]] as const) {
      const timeout = Math.min(5_000, remaining());
      let response;
      try { response = await request.get(`${baseURL}${endpoint}`, { timeout }); }
      catch {
        if (signal?.aborted) throw cancelled();
        throw Object.assign(new Error('Quota admission request failed.'), { phase: 'quota-request', timeoutMs: timeout });
      }
      try { observations.push({ headers: response.headers(), reserve: needed }); }
      finally { await response.dispose(); }
    }
    const delay = quotaDelayMs(observations, Date.now());
    const insufficient = observations.some(({ headers, reserve }) => headers['ratelimit-remaining'] !== undefined
      && headers['ratelimit-reset'] !== undefined && Number(headers['ratelimit-remaining']) < reserve);
    if (!insufficient) { remaining(); return; }
    const waitMs = Math.min(Math.max(1_000, delay), remaining());
    try { await pause(waitMs, undefined, { signal }); }
    catch { if (signal?.aborted) throw cancelled(); throw new Error('Quota admission wait failed.'); }
  }
}

export function quotaDelayMs(observations: Array<{ headers: Record<string, string>; reserve: number }>, now: number): number {
  let readyAt = now;
  for (const { headers, reserve } of observations) {
    if (headers['ratelimit-remaining'] === undefined || headers['ratelimit-reset'] === undefined) continue;
    const remaining = Number(headers['ratelimit-remaining']);
    const reset = Number(headers['ratelimit-reset']);
    if (!Number.isFinite(remaining) || !Number.isFinite(reset) || remaining < 0 || reset < 0) {
      throw new Error('Invalid server quota headers');
    }
    if (remaining < reserve) readyAt = Math.max(readyAt, reset * 1000 + 200);
  }
  return Math.max(0, readyAt - now);
}
