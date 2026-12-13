import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '/app/node_modules/playwright/index.mjs';

const [platform, state] = process.argv.slice(2);
assert.ok(platform === 'native' || platform === 'pi-web');
assert.ok(state === 'absent' || state === 'present');
const root = '/audit-fixture', cwd = `${root}/project`, agent = `${root}/agent`, output = '/audit-pair';
for (const dir of [cwd, agent, `${root}/home`, output]) await mkdir(dir, { recursive: true });
execFileSync('git', ['init', '-q', '--initial-branch=main', cwd], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
const title = 'Checkout notes', question = 'Summarize the review notes.', answer = 'The review notes are ready. Keep the two checkouts separate.';
const name = 'audit-catalogue-kit', source = `${root}/${name}`;
await mkdir(source);
await writeFile(`${source}/package.json`, JSON.stringify({ name, version: '1.0.0', description: 'Synthetic catalogue entry',
  pi: { extensions: [], skills: [], prompts: [], themes: [] } }));
let rowName = name;
const base = 'http://127.0.0.1:3088';
const now = new Date('2026-12-13T04:00:00.000Z');
let id, finish;
if (platform === 'native') {
  process.env.AI_HARNESS_AUTH_TOKEN = 'audit-synthetic-auth';
  process.env.AI_HARNESS_ADMIN_TOKEN = 'audit-synthetic-admin';
  process.env.AI_HARNESS_AGENT_DIR = agent;
  const { JsonlSessionStore, SessionManager } = await import('/app/packages/core/dist/index.js');
  const sm = new SessionManager({ store: new JsonlSessionStore(`${root}/data/sessions`) });
  const session = await sm.create({ title, cwd, model: 'audit-model', providerConfig: { type: 'mock' }, createdAt: now, updatedAt: now,
    messages: [{ id: 'question', role: 'user', content: question, timestamp: now }, { id: 'answer', role: 'assistant', content: answer, timestamp: now }] });
  id = session.id;
  const { start, stop } = await import('/app/packages/server/dist/index.js');
  await start({ port: 3088, host: '127.0.0.1', dataDir: `${root}/data`, defaultCwd: cwd, allowedRoots: [root], webRoot: '/app/packages/web/dist', enableMockProvider: true });
  finish = () => stop();
} else {
  id = '11111111-1111-4111-8111-111111111111';
  const dir = `${agent}/sessions/audit`;
  await mkdir(dir, { recursive: true });
  const timestamp = now.toISOString();
  const entries = [{ type: 'session', version: 3, id, timestamp, cwd },
    { type: 'session_info', id: 'name', parentId: null, timestamp, name: title },
    { type: 'message', id: 'question', parentId: 'name', timestamp, message: { role: 'user', content: question } },
    { type: 'message', id: 'answer', parentId: 'question', timestamp, message: { role: 'assistant', content: [{ type: 'text', text: answer }],
      provider: 'audit-loopback', api: 'openai-completions', model: 'audit-model', stopReason: 'stop', timestamp: +now,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } }];
  await writeFile(`${dir}/${timestamp.replaceAll(':', '-')}_${id}.jsonl`, `${entries.map(x => JSON.stringify(x)).join('\n')}\n`);
  await writeFile(`${agent}/settings.json`, JSON.stringify({ defaultProvider: 'audit-loopback', defaultModel: 'audit-model', defaultThinkingLevel: 'off', cacheWarming: 'off', packages: [] }));
  await writeFile(`${agent}/models.json`, JSON.stringify({ providers: { 'audit-loopback': { baseUrl: 'http://127.0.0.1:3190/v1', apiKey: 'audit-synthetic-model-key', api: 'openai-completions',
    models: [{ id: 'audit-model', name: 'Audit model', reasoning: false, input: ['text'], contextWindow: 128000, maxTokens: 4096, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } } }));
  const next = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-H', '127.0.0.1', '-p', '3088'], {
    cwd: '/audit/pi-web', env: { ...process.env, HOME: `${root}/home`, PI_CODING_AGENT_DIR: agent,
      PI_WEB_PASSWORD: '', PI_WEB_SKIP_VERSION_CHECK: '1', NEXT_TELEMETRY_DISABLED: '1' }, stdio: 'inherit',
  });
  const ended = new Promise(resolve => next.once('exit', (code, signal) => { console.log('Next exit:', code, signal); resolve(); }));
  finish = async () => { if (next.exitCode === null && next.signalCode === null) next.kill('SIGTERM'); await ended; };
}

const profiles = [['desktop-light', 1440, 900, 'light'], ['desktop-dark', 1440, 900, 'dark'],
  ['phone-light', 390, 844, 'light'], ['phone-dark', 390, 844, 'dark']];
const result = { platform, state, profiles: [], providerRequests: [] };
const provider = createServer((request, response) => {
  result.providerRequests.push({ method: request.method, path: request.url });
  response.writeHead(503).end();
});
await new Promise(resolve => provider.listen(3190, '127.0.0.1', resolve));
let browser;
try {
  const readyBy = performance.now() + 90_000;
  let ready = false;
  while (performance.now() < readyBy && !ready) {
    ready = await fetch(platform === 'native' ? `${base}/health` : base, { signal: AbortSignal.timeout(15_000) })
      .then(async r => { await r.body?.cancel(); return r.ok; }, () => false);
    if (!ready) await delay(250);
  }
  assert.ok(ready, 'Loopback application ready');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  result.chromium = browser.version();
  if (state === 'present') {
    const setup = await browser.newContext();
    try {
      if (platform === 'native') {
        const login = await setup.request.post(`${base}/api/auth/login`, { data: { token: 'audit-synthetic-admin' } });
        assert.equal(login.status(), 200);
      }
      const install = await setup.request.post(`${base}/api/plugins`, { headers: { Origin: base },
        data: { action: 'install', scope: 'global', source, cwd } });
      result.fixtureInstall = { status: install.status(), body: await install.json() };
      assert.ok(install.ok(), JSON.stringify(result.fixtureInstall));
      if (platform === 'pi-web') {
        const actual = result.fixtureInstall.body.packages.find(pkg => pkg.installedPath === source && pkg.scope === 'global');
        assert.equal(actual?.source, '../audit-catalogue-kit');
        rowName = actual.source;
        assert.equal(actual?.status, 'installed');
        assert.equal(actual?.packageName, name);
        assert.equal(actual?.version, '1.0.0');
        assert.deepEqual(actual?.counts, { extensions: 0, skills: 0, prompts: 0, themes: 0 });
      }
    } finally { await setup.close(); }
  }
  for (const [profile, width, height, theme] of profiles) {
    const record = { profile, width, height, theme, status: 'failed', blockedExternal: [], errors: [], effects: [], rpcReads: [], catalogueReads: [] };
    result.profiles.push(record);
    let context, page;
    try {
      context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, locale: 'en-US', hasTouch: width < 500,
        isMobile: width < 500, reducedMotion: 'reduce', serviceWorkers: 'block' });
      await context.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.origin === base) return route.continue();
        record.blockedExternal.push(u.origin);
        return route.abort();
      });
      await context.addInitScript(({ platform, theme }) => {
        if (platform === 'native') {
          localStorage.setItem('ai-harness-locale', 'en');
          localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: true, theme }));
        } else localStorage.setItem('pi-theme', theme);
      }, { platform, theme });
      if (platform === 'native') assert.equal((await context.request.post(`${base}/api/auth/login`, { data: { token: 'audit-synthetic-auth' } })).status(), 200);
      page = await context.newPage();
      page.on('pageerror', e => record.errors.push(e.message));
      page.on('request', request => {
        const u = new URL(request.url());
        if (u.pathname === '/api/plugins' && request.method() === 'GET') record.catalogueReads.push(u.search);
        if (/^\/api\/plugins(?:\/|$)/.test(u.pathname) && request.method() !== 'GET') {
          record.effects.push({ path: u.pathname, method: request.method() });
        }
        if (request.method() !== 'POST' || !/^\/api\/agent\/[^/]+$/.test(u.pathname)) return;
        if (platform === 'pi-web' && u.pathname === `/api/agent/${id}`) {
          // Pi Web sends read-only RPC queries through its POST command transport.
          const kind = request.postDataJSON()?.type;
          if (['get_state', 'get_commands', 'get_session_stats', 'get_tools'].includes(kind)) { record.rpcReads.push(kind); return; }
          record.effects.push({ path: u.pathname, kind: typeof kind === 'string' ? kind : null });
        } else record.effects.push({ path: u.pathname });
      });
      await page.goto(platform === 'native' ? `${base}/chat/${id}?cwd=${encodeURIComponent(cwd)}` : `${base}/?session=${id}`, { waitUntil: 'domcontentloaded' });
      await page.getByText(title, { exact: true }).first().waitFor({ state: 'visible' });
      await page.getByText(question, { exact: true }).last().waitFor({ state: 'visible' });
      await page.getByText(answer, { exact: true }).last().waitFor({ state: 'visible' });
      if (platform === 'native') await page.goto(`${base}/settings#plugins`, { waitUntil: 'domcontentloaded' });
      else {
        if (width < 500) await page.getByRole('button', { name: 'Show sidebar', exact: true }).click();
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.getByRole('button', { name: 'Plugins', exact: true }).click();
      }
      const row = page.getByRole('button', { name: rowName, exact: true });
      const empty = page.getByText(platform === 'native' ? 'No package or standalone extension matches this workspace and filter.' : 'No plugins configured', { exact: true });
      if (state === 'present') await row.waitFor({ state: 'visible' });
      else { await empty.waitFor({ state: 'visible' }); assert.equal(await row.count(), 0); }
      const stateNode = state === 'present' ? row : empty;
      record.initialBounds = await stateNode.boundingBox();
      await stateNode.scrollIntoViewIfNeeded();
      await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
      record.metrics = await stateNode.evaluate(node => {
        const measure = el => {
          if (!el || !el.getClientRects().length) return null;
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height };
        };
        return { state: measure(node), text: node.textContent,
          font: getComputedStyle(node).fontSize, overflow: document.documentElement.scrollWidth > innerWidth,
          theme: document.documentElement.dataset.theme };
      });
      assert.equal(record.metrics.theme, theme);
      assert.equal(record.metrics.overflow, false);
      const bounds = record.metrics.state;
      assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1,
        `Catalogue state must fit inside the captured profile: ${JSON.stringify(bounds)}`);
      await page.screenshot({ path: `${output}/${profile}.png`, animations: 'disabled', caret: 'hide' });
      assert.deepEqual(record.effects, []);
      assert.ok(record.catalogueReads.length >= 1);
      record.status = 'passed';
    } catch (error) {
      record.error = String(error);
      await page?.screenshot({ path: `${output}/${profile}-failed.png`, timeout: 5000 }).catch(() => undefined);
    } finally {
      await context?.close();
      await writeFile(`${output}/result.json`, `${JSON.stringify(result, null, 2)}\n`);
    }
  }
  if (result.profiles.some(p => p.status !== 'passed' || p.effects.length) || result.providerRequests.length) process.exitCode = 1;
} finally {
  await writeFile(`${output}/result.json`, `${JSON.stringify(result, null, 2)}\n`);
  await browser?.close();
  await finish();
  provider.closeAllConnections();
  await new Promise(resolve => provider.close(resolve));
}
