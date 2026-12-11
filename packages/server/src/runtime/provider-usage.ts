import type { ProviderUsageId, ProviderUsageResult } from '@ai-harness/core';
import { projectProviderUsage } from './provider-usage-projection.js';

const endpoints: Readonly<Record<ProviderUsageId, string>> = {
  'openai-codex': 'https://chatgpt.com/backend-api/wham/usage',
  deepseek: 'https://api.deepseek.com/user/balance',
  openrouter: 'https://openrouter.ai/api/v1/key',
  moonshotai: 'https://api.moonshot.ai/v1/users/me/balance',
  'moonshotai-cn': 'https://api.moonshot.cn/v1/users/me/balance',
  minimax: 'https://api.minimax.io',
  'minimax-cn': 'https://api.minimaxi.com',
  'vercel-ai-gateway': 'https://ai-gateway.vercel.sh/v1/credits',
  'opencode-go': 'https://opencode.ai/zen/go/v1/usage',
  'kimi-coding': 'https://api.kimi.com/coding/v1/usages',
};
const MAX_BYTES = 65_536;

export function isOfficialProviderUsageOrigin(provider: ProviderUsageId, baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return !url.username && !url.password && url.origin === new URL(endpoints[provider]).origin;
  } catch { return false; }
}

function wait<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => { signal.throwIfAborted(); return read(); }).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

async function parse(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.body || Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('Usage response is invalid.');
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, json = '', finished = false;
  try {
    for (;;) {
      const part = await wait(signal, () => reader.read());
      if (part.done) { finished = true; break; }
      bytes += part.value.byteLength;
      if (bytes > MAX_BYTES) throw new Error('Usage response is too large.');
      json += decoder.decode(part.value, { stream: true });
    }
    signal.throwIfAborted();
    return JSON.parse(json + decoder.decode()) as unknown;
  } finally {
    if (!finished) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** One read per admitted request. Callers supply only an owned local grant, never headers or target URLs. */
export async function queryProviderUsage(provider: ProviderUsageId, grant: { token: string; accountId?: string; current?(): boolean },
  caller: AbortSignal, fetcher: typeof fetch = fetch): Promise<ProviderUsageResult> {
  const signal = AbortSignal.any([caller, AbortSignal.timeout(15_000)]);
  const { token, accountId } = grant;
  if (!/^[!-~]{1,16384}$/u.test(token) || (provider === 'openai-codex'
    ? !accountId || !/^[A-Za-z0-9._:-]{1,256}$/u.test(accountId) : accountId !== undefined)) {
    return { provider, status: 'unavailable' };
  }
  let target = endpoints[provider];
  if (provider === 'minimax' || provider === 'minimax-cn') target += token.startsWith('sk-api-') ? '/account/query_balance' : '/v1/token_plan/remains';
  let response: Response | undefined;
  try {
    response = await wait(signal, async () => {
      if (grant.current?.() === false) return undefined;
      const value = await fetcher(target, { method: 'GET', signal, redirect: 'error', cache: 'no-store', credentials: 'omit',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(accountId ? { 'ChatGPT-Account-Id': accountId } : {}) } });
      if (signal.aborted) { void value.body?.cancel().catch(() => undefined); signal.throwIfAborted(); }
      return value;
    });
    signal.throwIfAborted();
    if (!response) return { provider, status: 'unavailable' };
    if (response.redirected || response.url && response.url !== target) return { provider, status: 'error' };
    if (response.status === 401 || response.status === 403) return { provider, status: 'unavailable' };
    if (!response.ok) return { provider, status: 'error' };
    const payload = await parse(response, signal);
    const report = projectProviderUsage(provider, payload, Date.now());
    return report ? { provider, status: 'ready', report } : { provider, status: 'error' };
  } catch { return { provider, status: 'error' }; }
  finally { if (response?.body && !response.body.locked) void response.body.cancel().catch(() => undefined); }
}
