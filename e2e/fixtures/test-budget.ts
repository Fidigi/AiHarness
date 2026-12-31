import { test as base, type APIRequestContext, type TestInfo } from '@playwright/test';
import { quotaAdmissionMs, reserveQuota } from './api-budget';
export * from '@playwright/test';

type Owner = { start: number; controller: AbortController; pending: Set<Promise<void>> };
const owners = new WeakMap<TestInfo, Owner>();
const requestOwners = new WeakMap<APIRequestContext, Owner>();

/** Reserve genuine server quota between cases. Explicit fixtures have their own
 * clock; direct in-body callers share the current test's cumulative remaining
 * budget. Never retry a test body/429 or alter the production limiter. */
export function reserveReadBudget(request: APIRequestContext, baseURL = '', protectedReadReserve = 200): Promise<void> {
  let info: TestInfo | undefined;
  try { info = base.info(); } catch { /* Standalone callers still have a finite admission budget. */ }
  const owner = requestOwners.get(request) ?? (info && owners.get(info));
  if (owner) requestOwners.set(request, owner);
  const deadline = Math.min(performance.now() + quotaAdmissionMs,
    owner && info?.timeout ? owner.start + info.timeout - 1_000 : Infinity);
  const pending = reserveQuota(request, baseURL, protectedReadReserve, deadline, owner?.controller.signal);
  if (owner) {
    owner.pending.add(pending);
    pending.finally(() => owner.pending.delete(pending)).catch(() => {});
  }
  return pending;
}

export async function useServerReadBudget(request: APIRequestContext, protectedReadReserve: number,
  use: () => Promise<void>, info: TestInfo, baseURL = ''): Promise<void> {
  const owner: Owner = { start: 0, controller: new AbortController(), pending: new Set() };
  const start = performance.now();
  let quotaMs: number | null = null;
  try {
    await base.step('Quota admission', () => reserveQuota(request, baseURL, protectedReadReserve));
    quotaMs = performance.now() - start;
    owner.start = performance.now();
    owners.set(info, owner);
    requestOwners.set(request, owner);
    await use();
  } finally {
    const cleanup = performance.now();
    owner.controller.abort();
    await Promise.allSettled([...owner.pending]);
    // Weak identities retain the closed owner for late calls; never reopen
    // an old request just because a later test is now displayed.
    await info.attach('quota-admission-timing', { contentType: 'application/json', body: JSON.stringify({
      quotaMs, cleanupMs: performance.now() - cleanup, admissionBudgetMs: quotaAdmissionMs,
      independentFixtureBudgetMs: 70_000, requestCapMs: 5_000,
      authority: 'Quota setup and owned admission cleanup,not body/hook timing. Null quota means setup did not complete.',
    }) });
  }
}

export const test = base.extend<{ serverReadBudget: void; protectedReadReserve: number }>({
  protectedReadReserve: [200, { option: true }],
  serverReadBudget: [({ request, protectedReadReserve }, use, info) =>
    useServerReadBudget(request, protectedReadReserve, use, info), { auto: true, timeout: 70_000 }],
});
