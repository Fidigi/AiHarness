import { test as base, type APIRequestContext } from '@playwright/test';
import { quotaDelayMs } from './api-budget';
export * from '@playwright/test';

/** Reserve genuine server quota between cases. Keep the production limiter,
 * original assertions/timeouts and zero retries; never mask a 429 within a case.
 * Static hosts and authenticated deployments without anonymous protected reads
 * have no applicable protected-read quota header. */
export async function reserveReadBudget(request: APIRequestContext, baseURL = '', protectedReadReserve = 200): Promise<void> {
  while (true) {
    const observations: Array<{ headers: Record<string, string>; reserve: number }> = [];
    for (const [endpoint, reserve] of [['/api/agent/running', protectedReadReserve], ['/api/auth/status', 60]] as const) {
      const response = await request.get(`${baseURL}${endpoint}`);
      observations.push({ headers: response.headers(), reserve });
    }
    const delay = quotaDelayMs(observations, Date.now());
    const insufficient = observations.some(({ headers, reserve }) => headers['ratelimit-remaining'] !== undefined
      && headers['ratelimit-reset'] !== undefined && Number(headers['ratelimit-remaining']) < reserve);
    if (!insufficient) return;
    // Server counters, not a single wall-clock estimate, admit the next case.
    // The existing fixture timeout bounds this wait; no test body/429 is retried.
    await new Promise(resolve => setTimeout(resolve, Math.max(1_000, delay)));
  }
}

export const test = base.extend<{ serverReadBudget: void; protectedReadReserve: number }>({
  protectedReadReserve: [200, { option: true }],
  serverReadBudget: [async ({ request, protectedReadReserve }, use) => {
    await reserveReadBudget(request, '', protectedReadReserve);
    await use();
  }, { auto: true, timeout: 70_000 }],
});
