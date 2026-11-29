import { describe, expect, it, vi } from 'vitest';
import { PROVIDER_USAGE_IDS, type ProviderUsageId } from '@ai-harness/core';
import { isOfficialProviderUsageOrigin, queryProviderUsage } from './provider-usage.js';

const instant = '2026-09-21T03:17:42Z';
const now = Date.parse(instant);
const token = 'fixture-private-account-key';
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const cases: Array<{ id: ProviderUsageId; url: string; body: unknown; result: unknown }> = [
  { id: 'deepseek', url: 'https://api.deepseek.com/user/balance', body: { is_available: true, balance_infos: [
    { currency: 'USD', total_balance: '12.3400', granted_balance: '0.03', topped_up_balance: '12.31' },
  ] }, result: { windows: [], metrics: [{ key: 'balance', currency: 'USD', value: '12.3400' }, { key: 'granted', currency: 'USD', value: '0.03' },
    { key: 'topped-up', currency: 'USD', value: '12.31' }, { key: 'availability', value: true }] } },
  { id: 'openrouter', url: 'https://openrouter.ai/api/v1/key', body: { data: {
    limit: 25, limit_remaining: 21, limit_reset: 'monthly', usage_daily: 1, usage_weekly: 3, usage_monthly: 4, usage: 14, label: token,
  } }, result: { windows: [{ kind: 'key-limit', unit: 'currency', currency: 'USD', limit: 25, remaining: 21, used: 4, period: 'monthly' }],
    metrics: [{ key: 'daily', value: '1' }, { key: 'weekly', value: '3' }, { key: 'monthly', value: '4' }, { key: 'spent', value: '14' }] } },
  { id: 'moonshotai', url: 'https://api.moonshot.ai/v1/users/me/balance', body: { code: 0, status: true, data: { available_balance: 2.5 } },
    result: { metrics: [{ key: 'balance', value: '2.5', currency: 'USD' }] } },
  { id: 'moonshotai-cn', url: 'https://api.moonshot.cn/v1/users/me/balance', body: { code: 0, status: true, data: { cash_balance: 40, voucher_balance: 1 } },
    result: { metrics: [{ key: 'voucher', value: '1', currency: 'CNY' }, { key: 'cash', value: '40', currency: 'CNY' }] } },
  { id: 'minimax', url: 'https://api.minimax.io/v1/token_plan/remains', body: { base_resp: { status_code: 0 }, model_remains: [{
    model_name: token, start_time: now - 3_600_000, end_time: now, current_interval_total_count: 100,
    current_interval_usage_count: 20, current_interval_remaining_percent: 80, current_weekly_status: 3,
  }] }, result: { windows: [{ kind: 'rolling', group: 0, unit: 'count', used: 20, remaining: 80, limit: 100, minutes: 60, resetsAt: now },
    { kind: 'weekly', group: 0, unlimited: true }] } },
  { id: 'minimax-cn', url: 'https://api.minimaxi.com/v1/token_plan/remains', body: { model_remains: [{ current_weekly_remaining_percent: 35, weekly_end_time: now }] },
    result: { windows: [{ kind: 'weekly', remaining: 35, used: 65, resetsAt: now }] } },
  { id: 'openai-codex', url: 'https://chatgpt.com/backend-api/wham/usage', body: { rate_limit: {
    primary_window: { used_percent: 35, reset_at: now / 1_000, limit_window_seconds: 18_000 }, secondary_window: { used_percent: 5 },
  }, additional_rate_limits: [{ metered_feature: token, rate_limit: { primary_window: { used_percent: 99 } } }], credits: { unlimited: true } },
  result: { windows: [{ kind: 'primary', remaining: 65, resetsAt: now, minutes: 300 }, { kind: 'secondary', remaining: 95 },
    { kind: 'primary', group: 0, remaining: 1 }], metrics: [{ key: 'credits', value: 'unlimited' }] } },
  { id: 'vercel-ai-gateway', url: 'https://ai-gateway.vercel.sh/v1/credits', body: { balance: '17.500', total_used: '3.48' },
    result: { metrics: [{ key: 'balance', value: '17.500', currency: 'USD' }, { key: 'spent', value: '3.48', currency: 'USD' }] } },
  { id: 'opencode-go', url: 'https://opencode.ai/zen/go/v1/usage', body: { usage: {
    rolling: { percent: 3, resetsAt: instant }, weekly: { usage_percent: 60 }, monthly: { usagePercent: 21 }, [token]: { percent: 10 },
  } }, result: { windows: [{ kind: 'rolling', remaining: 97, resetsAt: now }, { kind: 'weekly', remaining: 40 }, { kind: 'monthly', remaining: 79 }] } },
  { id: 'kimi-coding', url: 'https://api.kimi.com/coding/v1/usages', body: { user: { email: token }, usage: { limit: '100', used: '1', resetTime: instant },
    limits: [{ window: { duration: 5, timeUnit: 'TIME_UNIT_HOUR' }, detail: { limit: '20', remaining: '10' } }], parallel: { limit: '30' } },
  result: { windows: [{ kind: 'overall', used: 1, remaining: 99, limit: 100, resetsAt: now },
    { kind: 'limit', group: 0, used: 10, limit: 20, minutes: 300 }], metrics: [{ key: 'parallel', value: 30 }] } },
];

const caller = () => new AbortController().signal;
describe('fixed provider account reads', () => {
  it('covers exactly the ten audited integrations', () => expect(cases.map(row => row.id).sort()).toEqual([...PROVIDER_USAGE_IDS].sort()));
  it.each(cases)('$id sends one scoped request and returns only projected account data', async ({ id, url, body, result }) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(body));
    const output = await queryProviderUsage(id, { token, ...(id === 'openai-codex' ? { accountId: 'synthetic-account' } : {}) }, caller(), fetcher);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith(url, { method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit', signal: expect.any(AbortSignal),
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(id === 'openai-codex' ? { 'ChatGPT-Account-Id': 'synthetic-account' } : {}) } });
    expect(output).toMatchObject({ provider: id, status: 'ready', report: { capturedAt: expect.any(Number), ...result as object } });
    expect(JSON.stringify(output)).not.toContain(token);
    expect(JSON.stringify(output)).not.toContain('synthetic-account');
    expect(isOfficialProviderUsageOrigin(id, new URL('/arbitrary/inference/path', url).href)).toBe(true);
    expect(isOfficialProviderUsageOrigin(id, url.replace('https://', 'https://user@'))).toBe(false);
    expect(isOfficialProviderUsageOrigin(id, 'https://example.invalid')).toBe(false);
  });
  it.each([['minimax', 'https://api.minimax.io', 'USD'], ['minimax-cn', 'https://api.minimaxi.com', 'CNY']] as const)(
    '%s also binds the official balance path to API-key grants', async (id, host, currency) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ available_amount: '3.4000' }));
      expect(await queryProviderUsage(id, { token: 'sk-api-fixture' }, caller(), fetcher)).toMatchObject({ status: 'ready', report: { metrics: [{ value: '3.4000', currency }] } });
      expect(fetcher.mock.calls[0]?.[0]).toBe(`${host}/account/query_balance`);
    },
  );
  it('refuses invalid grants locally, never follows redirects, and separates unavailable from query errors', async () => {
    const fetcher = vi.fn<typeof fetch>();
    expect(await queryProviderUsage('openai-codex', { token }, caller(), fetcher)).toEqual({ provider: 'openai-codex', status: 'unavailable' });
    expect(await queryProviderUsage('deepseek', { token: 'different\nheader' }, caller(), fetcher)).toEqual({ provider: 'deepseek', status: 'unavailable' });
    expect(fetcher).not.toHaveBeenCalled();
    for (const [status, state] of [[302, 'error'], [401, 'unavailable'], [403, 'unavailable'], [503, 'error']] as const) {
      fetcher.mockResolvedValueOnce(new Response(token, { status, headers: { Location: 'https://not-a-recipient.invalid/' } }));
      expect(await queryProviderUsage('deepseek', { token }, caller(), fetcher)).toEqual({ provider: 'deepseek', status: state });
    }
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it('bounds actual streamed bytes and refuses unsupported or empty fields rather than returning zeros', async () => {
    let cancelled = false;
    const bytes = new Uint8Array(40_000);
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.enqueue(bytes); }, cancel() { cancelled = true; } });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body)).mockResolvedValueOnce(json({ data: { arbitrary: token } }));
    expect(await queryProviderUsage('openrouter', { token }, caller(), fetcher)).toEqual({ provider: 'openrouter', status: 'error' });
    expect(cancelled).toBe(true);
    expect(await queryProviderUsage('openrouter', { token }, caller(), fetcher)).toEqual({ provider: 'openrouter', status: 'error' });
  });
  it('withdraws an unpublished response when its caller disconnects', async () => {
    let complete!: (value: Response) => void, reused = false;
    const fetcher = vi.fn<typeof fetch>(() => new Promise(resolve => { complete = resolve; }));
    const owner = new AbortController();
    const running = queryProviderUsage('deepseek', { token }, owner.signal, fetcher);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce()); owner.abort();
    expect(await running).toEqual({ provider: 'deepseek', status: 'error' });
    const response = new Response(new ReadableStream({ cancel() { reused = true; } }));
    complete(response);
    await vi.waitFor(() => expect(reused).toBe(true));
  });
});
