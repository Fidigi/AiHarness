import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '/app/node_modules/playwright/index.mjs';

const platform = process.argv[2];
assert.ok(platform === 'native' || platform === 'pi-web');
const root = '/audit-fixture', cwd = `${root}/project`, agent = `${root}/agent`, output = '/audit-pair';
for (const dir of [cwd, agent, `${root}/home`, output]) await mkdir(dir, { recursive: true });
execFileSync('git', ['init', '-q', '--initial-branch=main', cwd], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
const title = 'Checkout notes', question = 'Where are the reading notes?', answer = 'See [README.md](README.md) for the review checklist.';
const heading = 'Independent review';
const paragraph = 'Keep the two checkouts separate. Record the observed result before changing any files.';
const source = `# ${heading}\n\n${paragraph}\n\n- Review the exported notes.\n- Keep the original journal.\n\n\`\`\`text\nsource: review notes — été\n\`\`\`\n`;
await writeFile(`${cwd}/README.md`, source);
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
  await writeFile(`${agent}/settings.json`, JSON.stringify({ defaultProvider: 'audit-loopback', defaultModel: 'audit-model', defaultThinkingLevel: 'off', cacheWarming: 'off' }));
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
const result = { platform, profiles: [], providerRequests: [] };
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
  if (platform === 'native') {
    // Use the fixture administrator once, before browser profiles, for this disposable checkout only.
    const setup = await browser.newContext();
    try {
      const login = await setup.request.post(`${base}/api/auth/login`, { data: { token: 'audit-synthetic-admin' } });
      assert.equal(login.status(), 200);
      const trust = await setup.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } });
      result.fixtureTrust = { cwd, status: trust.status(), body: await trust.json() };
      assert.equal(trust.status(), 200, JSON.stringify(result.fixtureTrust));
    } finally { await setup.close(); }
  }
  for (const [name, width, height, theme] of profiles) {
    const record = { name, width, height, theme, status: 'failed', blockedExternal: [], errors: [], effects: [], rpcReads: [], fileRequests: [] };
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
        if (/^\/api\/(?:workspace\/[^/]*file[^/]*|files?(?:\/|$))/.test(u.pathname) && request.method() !== 'GET') {
          record.effects.push({ path: u.pathname, method: request.method() });
        }
        if (/^\/api\/(?:workspace\/[^/]*file[^/]*|files?(?:\/|$))/.test(u.pathname)) {
          record.fileRequests.push({ path: u.pathname, query: u.search, method: request.method() });
        }
        if (u.pathname === '/api/workspaces/trust' && request.method() !== 'GET') {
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
      const address = page.url();
      await page.getByRole('link', { name: 'README.md', exact: true }).first().click();
      if (platform === 'pi-web') await page.getByRole('tab', { name: 'README.md', exact: true }).waitFor();
      const preview = platform === 'native'
        ? page.locator('.file-viewer nav').getByRole('button', { name: 'Preview', exact: true })
        : page.getByRole('button', { name: 'Preview', exact: true });
      await preview.waitFor({ state: 'visible' });
      if (await preview.getAttribute('aria-pressed') !== 'true') await preview.click();
      assert.equal(await preview.getAttribute('aria-pressed'), 'true');
      const titleInReader = page.getByRole('heading', { name: heading, exact: true });
      await titleInReader.waitFor({ state: 'visible' });
      await page.getByText(paragraph, { exact: true }).waitFor({ state: 'visible' });
      await page.getByText('source: review notes — été', { exact: true }).waitFor({ state: 'visible' });
      assert.equal(page.url(), address);
      await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
      record.metrics = await titleInReader.evaluate(node => {
        const measure = el => {
          if (!el || !el.getClientRects().length) return null;
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height };
        };
        return { heading: measure(node), content: measure(node.parentElement),
          sidebar: measure(document.querySelector('.sidebar,#session-sidebar')),
          font: getComputedStyle(node).fontSize, overflow: document.documentElement.scrollWidth > innerWidth,
          theme: document.documentElement.dataset.theme };
      });
      assert.equal(record.metrics.theme, theme);
      assert.equal(record.metrics.overflow, false);
      await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled', caret: 'hide' });
      assert.deepEqual(record.effects, []);
      assert.ok(record.fileRequests.some(({ path, query, method }) => {
        if (method !== 'GET') return false;
        const params = new URLSearchParams(query);
        return platform === 'native' ? path === '/api/files/content' && params.get('cwd') === cwd && params.get('path') === 'README.md'
          : decodeURIComponent(path) === `/api/files${cwd}/README.md` && params.get('type') === 'read' && params.get('sessionId') === id;
      }));
      assert.equal(await readFile(`${cwd}/README.md`, 'utf8'), source);
      record.status = 'passed';
    } catch (error) {
      record.error = String(error);
      await page?.screenshot({ path: `${output}/${name}-failed.png`, timeout: 5000 }).catch(() => undefined);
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
