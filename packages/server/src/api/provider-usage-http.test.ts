import { access, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { EncryptedCredentialStore, ProviderCredentialService, type ProviderUsageId } from '@ai-harness/core';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

const native = fetch, key = '41'.repeat(32), admin = 'account-usage-admin', user = 'account-usage-user';
const syntheticAccount = 'account-fixture-codex';
const codexToken = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: syntheticAccount } })).toString('base64url') + '.test-signature';
const byProvider = [
  ['deepseek', 'deepseek', 'https://api.deepseek.com/user/balance', { balance_infos: [{ currency: 'USD', total_balance: '10.20' }] }],
  ['openrouter', 'openrouter', 'https://openrouter.ai/api/v1/key', { data: { usage: 2 } }],
  ['moonshotai', 'moonshot', 'https://api.moonshot.ai/v1/users/me/balance', { code: 0, status: true, data: { available_balance: 10 } }],
  ['moonshotai-cn', 'moonshot-cn', 'https://api.moonshot.cn/v1/users/me/balance', { code: 0, status: true, data: { available_balance: 10 } }],
  ['minimax', 'minimax', 'https://api.minimax.io/v1/token_plan/remains', { model_remains: [{ current_weekly_remaining_percent: 90 }] }],
  ['minimax-cn', 'minimax-cn', 'https://api.minimaxi.com/v1/token_plan/remains', { model_remains: [{ current_weekly_remaining_percent: 80 }] }],
  ['vercel-ai-gateway', 'vercel-ai-gateway', 'https://ai-gateway.vercel.sh/v1/credits', { balance: '18.05' }],
  ['opencode-go', 'opencode-go', 'https://opencode.ai/zen/go/v1/usage', { usage: { rolling: { percent: 4 } } }],
  ['kimi-coding', 'kimi-coding', 'https://api.kimi.com/coding/v1/usages', { usage: { limit: '100', remaining: '88' } }],
] as const;
const payloads = new Map<string, unknown>(byProvider.map(row => [row[2], row[3]]));
const codexUrl = 'https://chatgpt.com/backend-api/wham/usage';
payloads.set(codexUrl, { credits: { balance: '3' }, account: syntheticAccount });
const syntheticKey = (provider: ProviderUsageId) => `disposable-${provider}-usage-key`;
const call = vi.fn<typeof fetch>(async input => {
  const url = String(input);
  if (!payloads.has(url)) throw new Error('Unexpected non-fixture account request.');
  return Response.json(payloads.get(url));
});
let root: string, base: string, services: RuntimeServices, credentials: ProviderCredentialService;

const get = (route: string, token = admin) => native(`${base}/api/provider-usage${route}`, { headers: { Authorization: `Bearer ${token}` } });
const query = (body: unknown, token = admin, extra?: Record<string, string>) => native(`${base}/api/provider-usage/query`, {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body),
});
const ask = (provider: ProviderUsageId, connection = `usage-${provider}`) => query({ provider, connection, confirm: true });

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-account-usage-'));
  vi.stubEnv('AI_HARNESS_MASTER_KEY', key); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', admin); vi.stubEnv('AI_HARNESS_AUTH_TOKEN', user);
  vi.stubEnv('KIMI_CODE_OAUTH_HOST', undefined); vi.stubEnv('KIMI_OAUTH_HOST', undefined);
  vi.stubEnv('AI_HARNESS_OPENAI_API_KEY_COMMAND', `touch ${JSON.stringify(path.join(root, 'unexpected-credential-command'))}`);
  credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(root, 'data', 'credentials.enc'), key) });
  await credentials.load();
  await credentials.setOAuth('openai-codex', { accessToken: codexToken, refreshToken: 'codex-synthetic-refresh', expiresAt: Date.now() + 3_600_000,
    subscription: { provider: 'openai-codex', accountId: syntheticAccount } });
  vi.stubGlobal('fetch', call);
  const host = await start({ host: '127.0.0.1', port: 0, dataDir: path.join(root, 'data'), allowedRoots: [root], defaultCwd: root, offline: true,
    runtimeServicesFactory: async (proxy, config) => { services = await createRuntimeServices(proxy, config); return services; } });
  base = `http://127.0.0.1:${host.port}`;
  for (const [id, dialect, url] of byProvider) await services.providerRegistry.upsertProvider({ id: `usage-${id}`, name: `Fixture ${id}`,
    dialect, baseUrl: `${new URL(url).origin}/v1`, apiKey: syntheticKey(id), headers: { 'x-fixture': 'must-not-leave-process' } });
});
afterAll(async () => { await stop(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); if (root) await rm(root, { recursive: true, force: true }); });

it('lists exact configured connections passively and rejects anonymous, ordinary, foreign and unconfirmed requests', async () => {
  expect((await native(`${base}/api/provider-usage/connections`)).status).toBe(401);
  expect((await get('/connections', user)).status).toBe(403);
  expect((await query({ provider: 'deepseek', connection: 'usage-deepseek', confirm: true }, user)).status).toBe(403);
  expect((await query({ provider: 'deepseek', connection: 'usage-deepseek', confirm: true }, admin, { Origin: 'https://untrusted.invalid' })).status).toBe(403);
  const inventory = await get('/connections'); expect(inventory.status).toBe(200); expect(inventory.headers.get('cache-control')).toBe('no-store');
  const choices = await inventory.json(); expect(choices).toHaveLength(10);
  expect(JSON.stringify(choices)).not.toMatch(/disposable|must-not-leave/);
  for (const invalid of [{ provider: 'deepseek', connection: 'usage-deepseek' }, { provider: 'constructor', connection: 'usage-deepseek', confirm: true },
    { provider: 'deepseek', connection: 'usage-deepseek', confirm: true, url: 'https://elsewhere.invalid' }]) expect((await query(invalid)).status).toBe(400);
  expect(call).not.toHaveBeenCalled();
});

it('queries all ten through the actual authenticated route, including a cold Codex grant, with no bootstrap side effects', async () => {
  const codex = await ask('openai-codex', 'openai-codex'); expect(codex.status).toBe(200);
  expect(await codex.json()).toMatchObject({ provider: 'openai-codex', status: 'ready', report: { metrics: [{ value: 3 }] } });
  expect(call.mock.calls[0]?.[0]).toBe(codexUrl);
  expect(new Headers(call.mock.calls[0]?.[1]?.headers).get('chatgpt-account-id')).toBe(syntheticAccount);
  expect(new Headers(call.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(`Bearer ${codexToken}`);
  for (const [id, , url] of byProvider) {
    const response = await ask(id); expect(response.status).toBe(200);
    const result = await response.json(); expect(result).toMatchObject({ provider: id, status: 'ready' });
    expect(JSON.stringify(result)).not.toContain(syntheticKey(id));
    const [endpoint, init] = call.mock.calls.at(-1)!;
    expect(endpoint).toBe(url); expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${syntheticKey(id)}`);
    expect(new Headers(init?.headers).has('x-fixture')).toBe(false);
  }
  expect(call).toHaveBeenCalledTimes(10);
  await expect(access(path.join(root, 'unexpected-credential-command'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('does not retire a grant when Settings passively reloads the identical provider registry', async () => {
  call.mockClear();
  let finish!: (response: Response) => void;
  call.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const pending = ask('deepseek');
  await vi.waitFor(() => expect(call).toHaveBeenCalledOnce());
  try { await services.providerRegistry.reload(); }
  finally { finish(Response.json({ balance_infos: [{ currency: 'USD', total_balance: '10.2' }] })); }
  expect(await (await pending).json()).toMatchObject({ status: 'ready' });
});

it('withholds mismatched, expired, proxied and replaced grants even on an otherwise valid response', async () => {
  call.mockClear();
  expect(await (await ask('moonshotai-cn', 'usage-moonshotai')).json()).toEqual({ provider: 'moonshotai-cn', status: 'unavailable' });
  await credentials.setOAuth('openai-codex', { accessToken: codexToken, refreshToken: 'codex-synthetic-refresh', expiresAt: 1,
    subscription: { provider: 'openai-codex', accountId: syntheticAccount } });
  expect(await (await ask('openai-codex', 'openai-codex')).json()).toEqual({ provider: 'openai-codex', status: 'unavailable' });
  await services.providerRegistry.upsertProvider({ id: 'proxied', name: 'Proxy', dialect: 'deepseek', baseUrl: 'https://untrusted.invalid/v1', apiKey: 'proxy-private-fixture' });
  expect(await (await ask('deepseek', 'proxied')).json()).toEqual({ provider: 'deepseek', status: 'unavailable' });
  expect(call).not.toHaveBeenCalled();
  let finish!: (response: Response) => void;
  call.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const pending = ask('deepseek');
  await vi.waitFor(() => expect(call).toHaveBeenCalledOnce());
  try { await services.providerRegistry.upsertProvider({ apiKey: 'rotated-fixture' }, 'usage-deepseek'); }
  finally { finish(Response.json({ balance_infos: [{ currency: 'USD', total_balance: '10.2' }] })); }
  expect(await (await pending).json()).toEqual({ provider: 'deepseek', status: 'unavailable' });
  expect(await (await ask('deepseek')).json()).toMatchObject({ status: 'ready' });
  expect(new Headers(call.mock.calls.at(-1)?.[1]?.headers).get('authorization')).toBe('Bearer rotated-fixture');
});

it('retires a held account result when its administrator session logs out', async () => {
  call.mockClear();
  const login = await native(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: admin }) });
  expect(login.status).toBe(200);
  const cookie = login.headers.getSetCookie()[0]!.split(';')[0]!;
  let finish!: (response: Response) => void;
  call.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const pending = query({ provider: 'deepseek', connection: 'usage-deepseek', confirm: true }, '', { Cookie: cookie });
  await vi.waitFor(() => expect(call).toHaveBeenCalledOnce());
  try { expect((await native(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } })).status).toBe(200); }
  finally { finish(Response.json({ balance_infos: [{ currency: 'USD', total_balance: '9876.54' }] })); }
  const received = await pending;
  expect(received.status).toBe(403);
  expect(await received.text()).not.toContain('9876.54');
});

it('uses a fresh official Kimi coding OAuth token without sending refresh credentials or allowing another issuer', async () => {
  call.mockClear();
  const custom = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(root, 'data', 'provider-secrets.enc'), key) });
  await custom.load();
  const accessToken = 'kimi-coding-fixture-oauth';
  const refreshToken = 'kimi-fixture-only-refresh';
  const realm = (oauthHost: string) => ({ provider: 'kimi-coding' as const, oauthHost, grantId: '517b9857-64ad-4d75-8d7c-082966f53cf2' });
  await custom.setOAuth('usage-kimi-coding', { accessToken, refreshToken, expiresAt: Date.now() + 3_600_000, subscription: realm('https://auth.kimi.com') });
  await services.providerRegistry.reload();
  expect(await (await ask('kimi-coding')).json()).toMatchObject({ status: 'ready' });
  expect(call).toHaveBeenCalledOnce();
  expect(new Headers(call.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(`Bearer ${accessToken}`);
  expect(JSON.stringify(call.mock.calls)).not.toContain(refreshToken);
  await custom.setOAuth('usage-kimi-coding', { accessToken, refreshToken, expiresAt: Date.now() + 3_600_000, subscription: realm('https://elsewhere.invalid') });
  await services.providerRegistry.reload();
  expect(await (await ask('kimi-coding')).json()).toEqual({ provider: 'kimi-coding', status: 'unavailable' });
  expect(call).toHaveBeenCalledOnce();
});
