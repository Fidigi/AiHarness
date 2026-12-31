import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { OpenAiProvider } from '../packages/core/dist/index.js';
import { start, stop, getProxy } from '../packages/server/dist/index.js';
import { createRuntimeServices, type RuntimeServices } from '../packages/server/dist/runtime/services.js';
import { resourceProvider } from '../packages/core/src/mcp/fixtures/resource-provider.mjs';
import { expect, test, reserveReadBudget } from './fixtures/test-budget';
import { selectMcpServer } from './fixtures/mcp-navigation';

test('retains an MCP connection for the remaining chat view and reopens after idle expiry without losing the draft', async ({ page, context }) => {
  const previous = { AI_HARNESS_WEB_SESSION_IDLE_TIMEOUT_MS: process.env.AI_HARNESS_WEB_SESSION_IDLE_TIMEOUT_MS,
    AI_HARNESS_AUTH_TOKEN: process.env.AI_HARNESS_AUTH_TOKEN, AI_HARNESS_ADMIN_TOKEN: process.env.AI_HARNESS_ADMIN_TOKEN };
  process.env.AI_HARNESS_WEB_SESSION_IDLE_TIMEOUT_MS = '3000';
  process.env.AI_HARNESS_AUTH_TOKEN = 'disposable-lease-user';
  process.env.AI_HARNESS_ADMIN_TOKEN = 'disposable-lease-admin';
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-web-lease-')), data = path.join(root, 'data'), cwd = path.join(root, 'work');
  const wire = await resourceProvider();
  let services!: RuntimeServices, releaseRun: (() => void) | undefined;
  try {
    await Promise.all([mkdir(data), mkdir(cwd)]);
    await writeFile(path.join(data, 'mcp.json'), JSON.stringify({ mcpServers: { docs: { command: process.execPath,
      args: [fileURLToPath(new URL('../packages/core/src/mcp/fixtures/resource-server.mjs', import.meta.url))],
      env: { MCP_RICH_TOOL: 'yes' } } } }));
    const server = await start({ host: '127.0.0.1', port: 0, dataDir: data, defaultCwd: cwd, allowedRoots: [root],
      webRoot: fileURLToPath(new URL('../packages/web/dist/', import.meta.url)), enableMockProvider: true,
      runtimeServicesFactory: async (proxy, options) => (services = await createRuntimeServices(proxy, options)) });
    const base = `http://localhost:${server.port}`;
    await services.trustManager.trust(cwd);
    getProxy().setCustomProvider('resources', new OpenAiProvider({ type: 'openai', baseUrl: wire.url, model: 'fixture', apiKey: 'disposable-lease-key' }));
    expect((await page.request.post(base + '/api/auth/login', { headers: { Origin: base }, data: { token: 'disposable-lease-admin' } })).status()).toBe(200);
    await reserveReadBudget(page.request, base);
    const started = await page.request.post(base + '/api/agent/runs', { headers: { Origin: base }, data: {
      cwd, provider: 'resources', model: 'fixture', input: 'Read MCP resources', toolPreset: 'read-only',
    } });
    expect(started.status()).toBe(202);
    const { run } = await started.json() as { run: { id: string; sessionId: string } };
    const chat = `${base}/chat/${run.sessionId}?cwd=${encodeURIComponent(cwd)}`;
    const lease = (tab: typeof page) => tab.waitForResponse(response => response.url() === `${base}/api/agent/sessions/${run.sessionId}/lease`
      && response.request().method() === 'POST');
    const leased = lease(page);
    await page.goto(chat);
    expect(await (await leased).json()).toEqual({ renewAfterMs: 1000 });
    await expect(page.locator('.message.assistant').last()).toContainText('MCP resources complete');
    const prepared = () => services.mcpHost.getPreparedTools(run.sessionId).tools.length;
    expect(prepared()).toBeGreaterThan(0);
    const peer = await context.newPage();
    const peerLease = lease(peer);
    await peer.goto(chat);
    expect((await peerLease).status()).toBe(200);
    await peer.close();
    await page.bringToFront();
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('Unsent native draft');
    for (let i = 0; i < 4; i++) expect((await lease(page)).status()).toBe(200);
    expect(prepared()).toBeGreaterThan(0);
    await page.locator('.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page).toHaveURL(/\/settings(?:[?#]|$)/u);
    await expect.poll(prepared, { timeout: 6_000 }).toBe(0);
    const reopened = lease(page);
    await page.goBack();
    await expect(page).toHaveURL(chat);
    expect((await reopened).status()).toBe(200);
    await expect(composer).toHaveValue('Unsent native draft');
    await expect(page.locator('.message.assistant').last()).toContainText('MCP resources complete');
    expect(prepared()).toBe(0); // Opening a page is still passive.
    const active = Promise.withResolvers<void>(), held = Promise.withResolvers<void>();
    releaseRun = held.resolve;
    const provider = new OpenAiProvider({ type: 'openai', baseUrl: wire.url, model: 'fixture', apiKey: 'disposable-held-key' });
    provider.streamChat = async (_messages, _chunk, complete) => {
      active.resolve(); await held.promise; complete?.({ content: 'Held run complete' });
    };
    getProxy().setCustomProvider('resources', provider);
    const next = await page.request.post(base + '/api/agent/runs', { headers: { Origin: base }, data: {
      sessionId: run.sessionId, cwd, provider: 'resources', model: 'fixture', input: 'Read MCP resources again', toolPreset: 'read-only',
    } });
    expect(next.status()).toBe(202);
    const activeRunId = (await next.json()).run.id;
    await active.promise;
    await page.goto('about:blank');
    await new Promise(resolve => setTimeout(resolve, 3_250));
    expect(services.agentRuntime.capturePendingAgentWork(run.sessionId)).toBeDefined();
    expect(prepared()).toBeGreaterThan(0);
    releaseRun();
    expect((await services.agentRuntime.wait(activeRunId))?.phase).toBe('completed');
  } finally {
    releaseRun?.();
    await page.goto('about:blank').catch(() => undefined);
    await stop(); await wire.close(); await rm(root, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

for (const registered of [false, true]) for (const locale of ['en', 'fr'] as const) test(`native ${locale} MCP resources${registered ? ' registered by extension' : ''}, structured/images and session-bound binary download`, async ({ page }) => {
  const previous = { AI_HARNESS_AUTH_TOKEN: process.env.AI_HARNESS_AUTH_TOKEN, AI_HARNESS_ADMIN_TOKEN: process.env.AI_HARNESS_ADMIN_TOKEN };
  process.env.AI_HARNESS_AUTH_TOKEN = 'disposable-resource-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'disposable-resource-admin';
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-resource-browser-')), data = path.join(root, 'data'), cwd = path.join(root, 'work');
  const wire = await resourceProvider();
  try {
    await mkdir(data); await mkdir(cwd);
    const config = { mcpServers: { docs: { command: process.execPath,
      args: [fileURLToPath(new URL('../packages/core/src/mcp/fixtures/resource-server.mjs', import.meta.url))],
      env: { MCP_RICH_TOOL: 'yes', MCP_SECRET: 'disposable-resource-secret' } } } };
    const extension = path.join(data, 'extensions', 'resources.mjs');
    if (registered) {
      await mkdir(path.dirname(extension));
      await writeFile(extension, `export default api => { api.registerMcpServer('docs', ${JSON.stringify(config.mcpServers.docs)}); };`);
    } else await writeFile(path.join(data, 'mcp.json'), JSON.stringify(config));
    const server = await start({ host: '127.0.0.1', port: 0, dataDir: data, defaultCwd: cwd, allowedRoots: [root],
      webRoot: fileURLToPath(new URL('../packages/web/dist/', import.meta.url)), enableMockProvider: true });
    const base = `http://localhost:${server.port}`;
    // Only the provider is a disposable wire peer; MCP, trust, persistence and Web are native.
    getProxy().setCustomProvider('resources', new OpenAiProvider({ type: 'openai', baseUrl: wire.url, model: 'fixture', apiKey: 'opaque-fixture-provider-key' }));
    expect((await page.request.get(base + '/api/mcp/content/unknown/00000000-0000-4000-8000-000000000001')).status()).toBe(401);
    expect((await page.request.post(base + '/api/auth/login', { headers: { Origin: base }, data: { token: 'disposable-resource-admin' } })).status()).toBe(200);
    await reserveReadBudget(page.request, base);
    expect((await page.request.post(base + '/api/workspaces/trust', { headers: { Origin: base }, data: { cwd, confirm: true } })).status()).toBe(200);
    if (registered) {
      const inventoryResponse = await page.request.get(`${base}/api/mcp?cwd=${encodeURIComponent(cwd)}`);
      expect(inventoryResponse.status()).toBe(200);
      const inventory = await inventoryResponse.json();
      expect(inventory.servers[0]).toMatchObject({ name: 'docs', registration: { extensionId: extension, shadowedByFile: false } });
      expect(inventory.servers[0].runtimeStatus).toBeUndefined();
      expect(JSON.stringify(inventory)).not.toContain('disposable-resource-secret');
    }
    await page.addInitScript(value => {
      localStorage.setItem('ai-harness-locale', value);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, lastSettingsSection: 'mcp', filesOpen: false }));
    }, locale);
    if (locale === 'fr') await page.setViewportSize({ width: 390, height: 844 });
    if (registered) {
      await page.goto(base + '/settings#mcp');
      await selectMcpServer(page, 'global', 'docs');
      const card = page.locator('#mcp .mcp-server-card'); await expect(card).toHaveCount(1);
      await expect(card.locator('.mcp-server-detail')).toContainText(locale === 'en' ? 'Temporary server registered by' : 'Serveur temporaire inscrit par');
      await expect(card.locator('.mcp-exposure-control select').first()).toBeDisabled();
      const action = (name: string) => card.getByRole('button', { name: `${name} docs`, exact: true });
      const testServer = action(locale === 'en' ? 'Test' : 'Tester');
      await expect(testServer).toBeEnabled();
      for (const name of locale === 'en' ? ['Edit', 'Disable', 'Remove'] : ['Modifier', 'Désactiver', 'Supprimer']) {
        await expect(action(name)).toBeDisabled();
      }
      const testing = page.waitForResponse(response => response.url() === base + '/api/mcp/test' && response.request().method() === 'POST');
      await testServer.click(); expect((await testing).status()).toBe(200);
      await expect(card.locator('.mcp-test-summary .status-success')).toBeVisible();
    }
    const started = await page.request.post(base + '/api/agent/runs', { headers: { Origin: base }, data: {
      cwd, provider: 'resources', model: 'fixture', input: 'Read MCP resources', toolPreset: 'read-only',
    } });
    expect(started.status()).toBe(202);
    const { run } = await started.json() as { run: { sessionId: string } };
    await page.goto(`${base}/chat/${run.sessionId}?cwd=${encodeURIComponent(cwd)}`);
    // The fallback already contains the final text, but rendering the tool messages can move the link mid-click.
    await expect(page.locator('.message.assistant').last().getByRole('paragraph')).toHaveText('MCP resources complete');
    await expect(page.locator('.message .markdown-loading')).toHaveCount(0);
    await expect(page.locator('.message.tool img[src^="data:image/png;base64,"]')).toHaveCount(2);
    await expect(page.locator('.message.tool')).toContainText(['resources', 'resourceTemplates', 'MCP returned no text', 'mcp-content:', '42']);
    const links = page.locator('a.mcp-content-download'); await expect(links).toHaveCount(2);
    expect(await page.locator('iframe').count()).toBe(0);
    expect(await page.evaluate(() => (globalThis as typeof globalThis & { mcpAppRan?: unknown }).mcpAppRan)).toBeUndefined();
    const href = await links.first().getAttribute('href'); expect(href).toMatch(new RegExp(`/api/mcp/content/${run.sessionId}/[a-f0-9-]{36}$`));
    const downloading = page.waitForEvent('download'); await links.first().click();
    const download = await downloading; expect(download.url()).toBe(base + href);
    expect(download.suggestedFilename()).toBe('mcp-content.bin');
    expect((await readFile((await download.path())!)).toString()).toBe('disposable-audio');
    const retained = await page.request.get(base + href!);
    expect(retained.status()).toBe(200); expect(retained.headers()['content-type']).toContain('application/octet-stream');
    expect(retained.headers()['content-security-policy']).toContain('sandbox'); expect(retained.headers()['x-content-type-options']).toBe('nosniff');
    expect(retained.headers()['cache-control']).toBe('no-store');
    expect((await page.request.get(base + href!.replace(run.sessionId, 'unknown-session'))).status()).toBe(404);
    await page.reload(); await expect(page.locator('.message.tool img[src^="data:image/png;base64,"]')).toHaveCount(2);
    expect(await page.locator('body').textContent()).not.toContain('disposable-resource-secret');
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('disposable-resource-secret');
    expect(JSON.stringify(wire.observed)).not.toContain('ui://app'); expect(wire.failure()).toBeUndefined();
    if (registered) {
      await writeFile(extension, 'export default () => {};');
      const reloaded = await page.request.post(base + '/api/agent/reload', { headers: { Origin: base }, data: { cwd } });
      expect(reloaded.status()).toBe(200); expect((await reloaded.json()).errors).toEqual([]);
      await expect(readFile(path.join(data, 'mcp.json'))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(path.join(cwd, '.ai-harness', 'mcp.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    } else {
      config.mcpServers.docs.env.MCP_RICH_TOOL = 'changed'; await writeFile(path.join(data, 'mcp.json'), JSON.stringify(config));
    }
    expect((await page.request.get(base + href!)).status()).toBe(404);
  } finally {
    await page.goto('about:blank').catch(() => undefined); await stop(); await wire.close(); await rm(root, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
