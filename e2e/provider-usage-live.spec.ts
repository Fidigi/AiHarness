import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { start, stop } from '../packages/server/dist/index.js';
import { createRuntimeServices, type RuntimeServices } from '../packages/server/dist/runtime/services.js';
import { expect, test } from './fixtures/test-budget';

const admin = 'usage-browser-disposable';
const token = 'never-visible-usage-browser-key';
const target = 'https://api.deepseek.com/user/balance';
const quotaTarget = 'https://opencode.ai/zen/go/v1/usage';
const renewal = '2027-01-01T00:00:00.000Z';
const names = {
  en: { panel: 'Account usage and balances', provider: 'Account usage provider', query: 'Check account usage', stale: 'Stale result',
    error: 'Account usage query failed.', unavailable: 'Account usage unavailable for this connection.', distinction: 'not estimated from conversations' },
  fr: { panel: 'Usage et soldes du compte', provider: 'Fournisseur du compte', query: 'Consulter l’usage du compte', stale: 'Résultat périmé',
    error: 'La consultation de l’usage a échoué.', unavailable: 'Usage du compte indisponible pour cette connexion.', distinction: 'pas des estimations tirées des conversations' },
} as const;

test.describe.configure({ timeout: 60_000 });
for (const locale of ['en', 'fr'] as const) test(`${locale}: account usage requires explicit Check, renders supplier data, expires locally and never reflects credentials`, async ({ page }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-browser-usage-'));
  const env = { AI_HARNESS_MASTER_KEY: '17'.repeat(32), AI_HARNESS_ADMIN_TOKEN: admin, AI_HARNESS_AUTH_TOKEN: 'usage-browser-ordinary' };
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  Object.assign(process.env, env);
  const native = fetch;
  const outward: Array<{ url: string; authorization: string | null }> = [];
  let fail = false, host: Awaited<ReturnType<typeof start>> | undefined;
  const refusal = Promise.withResolvers<void>();
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === target) {
      outward.push({ url, authorization: new Headers(init?.headers).get('authorization') });
      if (fail) {
        await refusal.promise;
        return new Response(`private diagnostic ${token}`, { status: 503 });
      }
      return Response.json({ balance_infos: [{ currency: 'USD', total_balance: '19.3750' }], debug: token });
    }
    if (url === quotaTarget) {
      outward.push({ url, authorization: new Headers(init?.headers).get('authorization') });
      return Response.json({ usage: { weekly: { percent: 30, resetsAt: renewal } } });
    }
    if (new URL(url).hostname === '127.0.0.1') return native(input, init);
    throw new Error('Non-fixture outbound request blocked.');
  };
  try {
    let services!: RuntimeServices;
    host = await start({ port: 0, host: '127.0.0.1', defaultCwd: root, dataDir: path.join(root, 'data'), allowedRoots: [root],
      offline: true, enableMockProvider: true, webRoot: path.resolve('packages/web/dist'),
      runtimeServicesFactory: async (proxy, options) => { services = await createRuntimeServices(proxy, options); return services; } });
    await services.providerRegistry.upsertProvider({ id: 'usage-browser', name: 'Usage fixture connection', dialect: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1', apiKey: token });
    await services.providerRegistry.upsertProvider({ id: 'usage-go', name: 'Quota fixture connection', dialect: 'opencode-go',
      baseUrl: 'https://opencode.ai/zen/go/v1', apiKey: 'disposable-browser-quota' });
    const base = `http://127.0.0.1:${host.port}`;
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: admin } })).status()).toBe(200);
    const reads: string[] = [];
    page.on('request', request => { if (request.url().includes('/api/provider-usage/')) reads.push(request.method()); });
    await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
    await page.clock.install();
    await page.goto(`${base}/settings?cwd=${encodeURIComponent(root)}#providers`);
    const title = names[locale], toggle = page.locator('summary').filter({ hasText: title.panel });
    await expect(toggle).toBeVisible(); expect(reads).toEqual([]); expect(outward).toEqual([]);
    await toggle.click();
    const panel = page.getByRole('region', { name: title.panel, exact: true });
    await expect(panel).toContainText(title.distinction);
    const provider = panel.getByLabel(title.provider, { exact: true });
    await expect(provider.locator('option')).toHaveCount(10);
    await provider.selectOption('deepseek');
    const check = panel.getByRole('button', { name: title.query, exact: true });
    await expect(check).toBeEnabled(); expect(outward).toEqual([]);
    expect(reads).toEqual(['GET']);
    const query = page.waitForResponse(response => new URL(response.url()).pathname === '/api/provider-usage/query');
    await check.click();
    const reply = await query;
    expect(reply.request().postDataJSON()).toEqual({ provider: 'deepseek', connection: 'usage-browser', confirm: true });
    expect(reply.status(), await reply.text()).toBe(200);
    expect(await reply.json()).toMatchObject({ status: 'ready' });
    await expect(panel).toContainText('19.3750 USD');
    await expect(panel).not.toContainText(token);
    expect(outward).toEqual([{ url: target, authorization: `Bearer ${token}` }]);
    await page.clock.fastForward(6 * 60_000);
    await expect(panel).toContainText(title.stale); expect(outward).toHaveLength(1);
    fail = true; await check.click();
    await expect(check).toBeDisabled();
    await expect(check).toBeFocused();
    await check.press('Enter');
    refusal.resolve();
    await expect(panel).toContainText(title.error); await expect(panel).toContainText('19.3750 USD');
    await expect(panel).not.toContainText('private diagnostic');
    await provider.selectOption('openai-codex');
    await expect(panel).not.toContainText('19.3750 USD');
    await check.click(); await expect(panel).toContainText(title.unavailable); expect(outward).toHaveLength(2);
    await provider.selectOption('opencode-go'); expect(outward).toHaveLength(2);
    await check.click();
    await expect(panel).toContainText('70%');
    await expect(panel.locator(`time[datetime="${renewal}"]`)).toBeVisible();
    expect(outward.at(-1)).toEqual({ url: quotaTarget, authorization: 'Bearer disposable-browser-quota' });
    await toggle.click(); await expect(panel).not.toBeVisible();
    await page.reload(); await expect(toggle).toBeVisible();
    expect(reads).toEqual(['GET', 'POST', 'POST', 'POST', 'POST']); expect(outward).toHaveLength(3);
  } finally {
    refusal.resolve();
    globalThis.fetch = native;
    if (host) await stop(host);
    for (const [name, value] of Object.entries(previous)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await rm(root, { force: true, recursive: true });
  }
});
