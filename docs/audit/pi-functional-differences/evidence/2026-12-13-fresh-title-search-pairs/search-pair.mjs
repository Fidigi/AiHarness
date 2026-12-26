import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '/app/node_modules/playwright/index.mjs';

const platform = process.argv[2];
assert.ok(platform === 'native' || platform === 'pi-web');
const root = '/audit-fixture', cwd = `${root}/project`, agent = `${root}/agent`, output = '/audit-pair';
for (const dir of [cwd, agent, `${root}/home`, output]) await mkdir(dir, { recursive: true });
execFileSync('git', ['init', '-q', '--initial-branch=main', cwd], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
const startThread = { title: 'Checkout notes', question: 'Summarize the review notes.', answer: 'The review notes are ready.' };
const targetThread = { title: 'Orchid release notes', question: 'Summarize the release notes.', answer: 'The release checklist belongs to this conversation — été.' };
const term = 'Orchid';
const base = 'http://127.0.0.1:3088';
const now = new Date('2026-12-13T04:00:00.000Z');
let id, targetId, finish, nextExit;
if (platform === 'native') {
  process.env.AI_HARNESS_AUTH_TOKEN = 'audit-synthetic-auth';
  process.env.AI_HARNESS_ADMIN_TOKEN = 'audit-synthetic-admin';
  process.env.AI_HARNESS_AGENT_DIR = agent;
  const { JsonlSessionStore, SessionManager } = await import('/app/packages/core/dist/index.js');
  const sm = new SessionManager({ store: new JsonlSessionStore(`${root}/data/sessions`) });
  const create = ({ title, question, answer }) => sm.create({ title, cwd, model: 'audit-model', providerConfig: { type: 'mock' }, createdAt: now, updatedAt: now,
    messages: [{ id: 'question', role: 'user', content: question, timestamp: now }, { id: 'answer', role: 'assistant', content: answer, timestamp: now }] });
  id = (await create(startThread)).id;
  targetId = (await create(targetThread)).id;
  const { start, stop } = await import('/app/packages/server/dist/index.js');
  await start({ port: 3088, host: '127.0.0.1', dataDir: `${root}/data`, defaultCwd: cwd, allowedRoots: [root], webRoot: '/app/packages/web/dist', enableMockProvider: true });
  finish = () => stop();
} else {
  id = '11111111-1111-4111-8111-111111111111';
  targetId = '22222222-2222-4222-8222-222222222222';
  const dir = `${agent}/sessions/audit`;
  await mkdir(dir, { recursive: true });
  const timestamp = now.toISOString();
  for (const [journalId, { title, question, answer }] of [[id, startThread], [targetId, targetThread]]) {
    const entries = [{ type: 'session', version: 3, id: journalId, timestamp, cwd },
      { type: 'session_info', id: 'name', parentId: null, timestamp, name: title },
      { type: 'message', id: 'question', parentId: 'name', timestamp, message: { role: 'user', content: question } },
      { type: 'message', id: 'answer', parentId: 'question', timestamp, message: { role: 'assistant', content: [{ type: 'text', text: answer }],
        provider: 'audit-loopback', api: 'openai-completions', model: 'audit-model', stopReason: 'stop', timestamp: +now,
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } }];
    await writeFile(`${dir}/${timestamp.replaceAll(':', '-')}_${journalId}.jsonl`, `${entries.map(x => JSON.stringify(x)).join('\n')}\n`);
  }
  await writeFile(`${agent}/settings.json`, JSON.stringify({ defaultProvider: 'audit-loopback', defaultModel: 'audit-model', defaultThinkingLevel: 'off', cacheWarming: 'off' }));
  await writeFile(`${agent}/models.json`, JSON.stringify({ providers: { 'audit-loopback': { baseUrl: 'http://127.0.0.1:3190/v1', apiKey: 'audit-synthetic-model-key', api: 'openai-completions',
    models: [{ id: 'audit-model', name: 'Audit model', reasoning: false, input: ['text'], contextWindow: 128000, maxTokens: 4096, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } } }));
  const next = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-H', '127.0.0.1', '-p', '3088'], {
    cwd: '/audit/pi-web', env: { ...process.env, HOME: `${root}/home`, PI_CODING_AGENT_DIR: agent,
      PI_WEB_PASSWORD: '', PI_WEB_SKIP_VERSION_CHECK: '1', NEXT_TELEMETRY_DISABLED: '1' }, stdio: 'inherit',
  });
  let stopping = false;
  const ended = new Promise(resolve => next.once('exit', (code, signal) => {
    nextExit = { code, signal, duringCleanup: stopping, at: new Date().toISOString() };
    console.log('Next exit:', JSON.stringify(nextExit)); resolve();
  }));
  finish = async () => { stopping = true; if (next.exitCode === null && next.signalCode === null) next.kill('SIGTERM'); await ended; };
}

const profiles = [['desktop-light', 1440, 900, 'light'], ['desktop-dark', 1440, 900, 'dark'],
  ['phone-light', 390, 844, 'light'], ['phone-dark', 390, 844, 'dark']];
const result = { platform, startId: id, targetId, profiles: [], providerRequests: [] };
const address = id => platform === 'native' ? `${base}/chat/${id}?cwd=${encodeURIComponent(cwd)}` : `${base}/?session=${id}`;
const provider = createServer((request, response) => {
  result.providerRequests.push({ method: request.method, path: request.url });
  response.writeHead(503).end();
});
await new Promise(resolve => provider.listen(3190, '127.0.0.1', resolve));
let browser;
try {
  const readyBy = performance.now() + 90_000;
  let ready = false;
  while (performance.now() < readyBy && !ready && !nextExit) {
    ready = await fetch(platform === 'native' ? `${base}/health` : base, { signal: AbortSignal.timeout(15_000) })
      .then(async r => { await r.body?.cancel(); return r.ok; }, () => false);
    if (!ready) await delay(250);
  }
  assert.ok(ready, 'Loopback application ready');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  result.chromium = browser.version();
  for (const [name, width, height, theme] of profiles) {
    const record = { name, width, height, theme, status: 'failed', blockedExternal: [], errors: [], effects: [], rpcReads: [], navigation: [], orderSeeds: [] };
    result.profiles.push(record);
    let context, page;
    try {
      assert.ok(!nextExit, `Reference exited before profile: ${JSON.stringify(nextExit)}`);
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
        if (!u.pathname.startsWith('/api/') || ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return;
        if (request.method() === 'POST') {
          const lease = [id, targetId].find(id => u.pathname === (platform === 'native' ? `/api/agent/sessions/${id}/lease` : `/api/agent/${id}/lease`));
          if (lease) { record.navigation.push({ kind: 'lease', id: lease }); return; }
          if (platform === 'native' && u.pathname === '/api/workspaces/validate' && request.postDataJSON()?.cwd === cwd) {
            record.navigation.push({ kind: 'validate', cwd }); return;
          }
          if (platform === 'native' && u.pathname === '/api/sessions/ui-state/read') {
            const body = request.postDataJSON();
            if (body?.cwd === cwd && [id, targetId].includes(body.sessionId)) {
              record.navigation.push({ kind: 'native-read-receipt', id: body.sessionId }); return;
            }
          }
          if (platform === 'pi-web' && u.pathname === '/api/sessions/ui-state') {
            const body = request.postDataJSON();
            if (body?.action === 'read' && Array.isArray(body.ids) && body.ids.length && body.ids.every(value => value === id || value === targetId)) {
              record.navigation.push({ kind: 'pi-web-read-receipt', ids: body.ids }); return;
            }
            if (body?.action === 'add-projects' && Array.isArray(body.keys) && body.keys.length) {
              record.orderSeeds.push(body.keys); return;
            }
            record.effects.push({ path: u.pathname, action: body?.action ?? null }); return;
          }
        }
        if (platform === 'pi-web' && request.method() === 'POST' && [id, targetId].some(id => u.pathname === `/api/agent/${id}`)) {
          const kind = request.postDataJSON()?.type;
          if (['get_state', 'get_commands', 'get_session_stats', 'get_tools'].includes(kind)) { record.rpcReads.push(kind); return; }
          record.effects.push({ path: u.pathname, kind: typeof kind === 'string' ? kind : null });
        } else record.effects.push({ path: u.pathname, method: request.method() });
      });
      await page.goto(address(id), { waitUntil: 'domcontentloaded' });
      await page.getByText(startThread.answer, { exact: true }).last().waitFor({ state: 'visible' });
      if (width < 500) await page.getByRole('button', { name: platform === 'native' ? 'Toggle navigation' : 'Show sidebar', exact: true }).tap();
      if (platform === 'pi-web') await page.getByRole('button', { name: 'Search conversations', exact: true }).click();
      const input = page.getByRole('searchbox', { name: platform === 'native' ? 'Search conversations' : 'Search all conversations...', exact: true });
      const searched = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/sessions/search' && url.searchParams.get('q') === term;
      });
      await input.fill(term);
      const response = await searched;
      assert.equal(response.status(), 200);
      const { results } = await response.json();
      assert.equal(results.length, 1);
      const [hit] = results;
      assert.equal(platform === 'native' ? hit.sessionId : hit.session.id, targetId);
      assert.equal(platform === 'native' ? hit.messageId ?? null : hit.entryId ?? null, null);
      record.search = new URL(response.url()).search;
      const row = platform === 'native' ? page.locator('.session-search-link')
        : page.locator('#session-sidebar').getByRole('button').filter({ hasText: targetThread.title });
      await row.waitFor({ state: 'visible' });
      assert.ok((await row.innerText()).includes(targetThread.title));
      assert.equal(page.url(), address(id));
      await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
      record.metrics = {
        input: await input.boundingBox(), result: await row.boundingBox(),
        sidebar: await page.locator(platform === 'native' ? '.sidebar' : '#session-sidebar').boundingBox(),
        ...await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, overflow: document.documentElement.scrollWidth > innerWidth })),
      };
      assert.equal(record.metrics.theme, theme);
      assert.equal(record.metrics.overflow, false);
      assert.ok(await row.evaluate(node => {
        const box = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }), 'Exact result is actionable inside the visible drawer');
      await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled', caret: 'hide' });
      if (width < 500) await row.tap(); else await row.press('Enter');
      await page.waitForURL(address(targetId));
      await page.getByText(targetThread.answer, { exact: true }).last().waitFor({ state: 'visible' });
      assert.equal(await page.getByText(startThread.answer, { exact: true }).count(), 0);
      record.opened = page.url();
      await page.screenshot({ path: `${output}/${name}-opened.png`, animations: 'disabled', caret: 'hide' });
      if (platform === 'pi-web') for (const keys of record.orderSeeds) {
        assert.deepEqual(keys, [hit.session.projectKey ?? hit.session.projectRoot ?? hit.session.cwd]);
      }
      assert.deepEqual(record.effects, []);
      assert.ok(!nextExit, `Reference exited during profile: ${JSON.stringify(nextExit)}`);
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
  await browser?.close();
  await finish();
  provider.closeAllConnections();
  await new Promise(resolve => provider.close(resolve));
}
