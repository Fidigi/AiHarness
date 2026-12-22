import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { start, stop } from '../packages/server/dist/index.js';
import { expect, test } from './fixtures/test-budget';
import { selectCatalogueModel } from './fixtures/settings-navigation';

const admin = 'llama-browser-admin', key = 'llama-browser-router-key', hubKey = 'llama-browser-hub-key';
const repository = 'native/example-GGUF', selected = `${repository}:Q4_K_M`;
const names = {
  en: { title: 'llama.cpp router', refresh: 'Refresh models', load: 'Load', unload: 'Unload', confirm: 'Confirm', back: 'Back',
    input: 'Search Hugging Face GGUF models', search: 'Search', quant: 'Quantization', download: 'Download', cancel: 'Cancel download',
    gated: 'This repository requires access.', downloading: 'Downloading', cancelled: 'Cancelled' },
  fr: { title: 'Routeur llama.cpp', refresh: 'Actualiser les modèles', load: 'Charger', unload: 'Décharger', confirm: 'Confirmer', back: 'Retour',
    input: 'Rechercher des modèles GGUF sur Hugging Face', search: 'Rechercher', quant: 'Quantification', download: 'Télécharger',
    cancel: 'Annuler le téléchargement', gated: 'Ce dépôt requiert un accès.', downloading: 'Téléchargement', cancelled: 'Annulé' },
};

test.describe.configure({ timeout: 60_000 });
for (const locale of ['en', 'fr'] as const) test(`${locale}: manages a configured llama.cpp router and cancels an explicitly chosen GGUF`, async ({ page }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-browser-llama-'));
  const query = locale === 'fr' ? 'typed/other-GGUF' : 'example';
  let loaded = false, downloading = false;
  const upstreamCalls: Array<{ method?: string; path?: string; auth?: string; model?: string }> = [];
  const upstream = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const model = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()).model as string : undefined;
    upstreamCalls.push({ method: request.method, path: request.url, auth: request.headers.authorization, ...(model ? { model } : {}) });
    if (request.method === 'GET') {
      response.end(JSON.stringify({ data: [{ id: 'local.gguf', status: { value: loaded ? 'loaded' : 'unloaded' }, source: '/private/synthetic.gguf' },
        ...(downloading ? [{ id: selected, status: { value: 'downloading' } }] : [])] })); return;
    }
    if (request.url === '/models/load' && model === 'local.gguf') loaded = true;
    if (request.url === '/models/unload' && model === 'local.gguf') loaded = false;
    if (request.url === '/models' && model === selected) downloading = true;
    if (request.url === '/models/unload' && model === selected) downloading = false;
    response.end('{}');
  });
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const env = { AI_HARNESS_ADMIN_TOKEN: admin, AI_HARNESS_AUTH_TOKEN: 'llama-browser-user', AI_HARNESS_MASTER_KEY: '31'.repeat(32),
    AI_HARNESS_AGENT_DIR: path.join(root, 'agent'), AI_HARNESS_LLAMA_ROUTER_KEY: key, AI_HARNESS_LLAMA_HF_TOKEN: hubKey,
    AI_HARNESS_LLAMA_ROUTER_URL: `http://127.0.0.1:${(upstream.address() as { port: number }).port}/v1` };
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  Object.assign(process.env, env);
  const native = fetch;
  const hubCalls: Array<{ path: string; auth: string | null }> = [];
  globalThis.fetch = async (input, init) => {
    const target = new URL(input instanceof Request ? input.url : String(input));
    if (target.origin === 'https://huggingface.co') {
      hubCalls.push({ path: target.pathname, auth: new Headers(init?.headers).get('authorization') });
      if (target.pathname === '/api/models') {
        expect(target.searchParams.get('search')).toBe(query);
        return Response.json([{ id: repository }]);
      }
      if (target.pathname === `/api/models/${repository}`) return Response.json({ id: repository, gated: 'manual',
        siblings: [{ rfilename: 'only-Q4_K_M.gguf', size: 123 }], internals: hubKey });
      return new Response(null, { status: 404 });
    }
    if (target.hostname === '127.0.0.1') return native(input, init);
    throw new Error('Non-fixture outbound request blocked.');
  };
  let host: Awaited<ReturnType<typeof start>> | undefined;
  try {
    host = await start({ port: 0, host: '127.0.0.1', defaultCwd: root, dataDir: path.join(root, 'data'), allowedRoots: [root],
      enableMockProvider: true, webRoot: path.resolve('packages/web/dist') });
    const base = `http://127.0.0.1:${host.port}`;
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: admin } })).status()).toBe(200);
    await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
    await page.goto(`${base}/settings?cwd=${encodeURIComponent(root)}#providers`);
    const text = names[locale], panel = page.getByRole('region', { name: text.title, exact: true });
    await expect(panel).toBeVisible(); expect(upstreamCalls).toEqual([]); expect(hubCalls).toEqual([]);
    const button = (label: string) => panel.getByRole('button', { name: label, exact: true });
    await button(text.refresh).click();
    await expect(panel).toContainText('local.gguf');
    await button(text.load).click(); await button(text.back).click();
    expect(upstreamCalls.filter(row => row.method === 'POST')).toEqual([]);
    await button(text.load).click(); await button(text.confirm).click();
    await button(text.unload).click(); await button(text.confirm).click();
    await expect(button(text.load)).toBeEnabled();
    await panel.getByLabel(text.input, { exact: true }).fill(query);
    expect(hubCalls).toEqual([]);
    await button(text.search).click(); await button(repository).click();
    await expect(panel).toContainText(text.gated);
    await panel.getByRole('combobox', { name: text.quant, exact: true }).selectOption('Q4_K_M');
    await button(text.download).click(); await button(text.confirm).click();
    await expect(panel.getByRole('status').filter({ hasText: selected })).toContainText(text.downloading);
    await button(text.cancel).click(); await button(text.confirm).click();
    await expect(panel.getByRole('status').filter({ hasText: selected })).toContainText(text.cancelled);
    for (const hidden of [key, hubKey, '/private/synthetic.gguf']) await expect(panel).not.toContainText(hidden);
    expect(upstreamCalls.filter(row => row.method === 'POST')).toEqual([
      ['/models/load', 'local.gguf'], ['/models/unload', 'local.gguf'], ['/models', selected], ['/models/unload', selected],
    ].map(([path, model]) => ({ path, model, method: 'POST', auth: `Bearer ${key}` })));
    expect(hubCalls.map(row => row.path)).toEqual(['/api/models', `/api/models/${repository}`, `/api/models/${repository}`]);
    expect(hubCalls.every(row => row.auth === `Bearer ${hubKey}`)).toBe(true);
  } finally {
    if (host) await stop();
    globalThis.fetch = native;
    upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve()));
    for (const [name, value] of Object.entries(previous)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await rm(root, { force: true, recursive: true });
  }
});

test('shows the trained window of an autoloadable llama.cpp model in Settings without loading it', async ({ page }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-browser-llama-inference-'));
  const inferenceKey = 'disposable-browser-llama-inference';
  const calls: Array<{ method?: string; path?: string; auth?: string }> = [];
  const peer = createServer((request, response) => {
    calls.push({ method: request.method, path: request.url, auth: request.headers.authorization });
    if (request.method === 'GET' && request.url === '/models') {
      response.end(JSON.stringify({ data: [{ id: 'autoloadable.gguf', source: '/private/model.gguf', status: { value: 'unloaded' }, context_length: 65536 }] })); return;
    }
    if (request.method === 'GET' && request.url === '/props') { response.end('{"models_autoload":true}'); return; }
    response.writeHead(404).end();
  });
  await new Promise<void>(resolve => peer.listen(0, '127.0.0.1', resolve));
  const env = { AI_HARNESS_ADMIN_TOKEN: admin, AI_HARNESS_AUTH_TOKEN: 'llama-browser-user', AI_HARNESS_MASTER_KEY: '32'.repeat(32),
    AI_HARNESS_AGENT_DIR: path.join(root, 'agent'), AI_HARNESS_LLAMA_ROUTER_URL: '', LOCAL_BASE_URL: '', LOCAL_API_KEY: '',
    LLAMA_BASE_URL: `http://127.0.0.1:${(peer.address() as { port: number }).port}/v1`, LLAMA_API_KEY: inferenceKey };
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  Object.assign(process.env, env);
  let host: Awaited<ReturnType<typeof start>> | undefined;
  try {
    host = await start({ port: 0, host: '127.0.0.1', defaultCwd: root, dataDir: path.join(root, 'data'), allowedRoots: [root],
      webRoot: path.resolve('packages/web/dist') });
    const base = `http://127.0.0.1:${host.port}`;
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: admin } })).status()).toBe(200);
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'en'));
    await page.goto(`${base}/settings?cwd=${encodeURIComponent(root)}#model`);
    await selectCatalogueModel(page, 'Local Model', 'autoloadable.gguf');
    const row = page.locator('[data-settings-selection="local:autoloadable.gguf"]');
    await expect(row).toBeVisible(); await expect(row).toContainText('65,536 ctx'); await expect(row).toContainText('65,536 max');
    await expect(row).not.toContainText('Unavailable');
    expect(calls.map(call => call.path)).toEqual(expect.arrayContaining(['/models', '/props']));
    expect(calls.every(call => call.method === 'GET' && ['/models', '/props'].includes(call.path!) && call.auth === `Bearer ${inferenceKey}`)).toBe(true);
    await expect(page.locator('body')).not.toContainText(inferenceKey);
    await expect(page.locator('body')).not.toContainText('/private/model.gguf');
  } finally {
    if (host) await stop();
    peer.closeAllConnections(); await new Promise<void>(resolve => peer.close(() => resolve()));
    for (const [name, value] of Object.entries(previous)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await rm(root, { force: true, recursive: true });
  }
});
