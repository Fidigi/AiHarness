import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '/app/node_modules/playwright/index.mjs';

const platform = process.argv[2];
assert.ok(platform === 'native' || platform === 'pi-web');
const native = platform === 'native';
const root = '/audit-fixture', cwd = `${root}/project`, agent = `${root}/agent`, output = '/audit-pair';
for (const dir of [cwd, agent, `${root}/home`, output]) await mkdir(dir, { recursive: true });
execFileSync('git', ['init', '-q', '--initial-branch=main', cwd], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
const title = 'Checkout notes', question = 'Summarize the release notes.';
const answer = 'The release checklist is ready — été.';
const draft = 'Keep the unsent draft — été';
const terminalApi = native ? '/api/terminals' : '/api/terminal';
const base = 'http://127.0.0.1:3088', now = new Date('2026-12-13T04:00:00.000Z');
let id, finish, nextExit;
if (native) {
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
  let stopping = false;
  const ended = new Promise(resolve => next.once('exit', (code, signal) => {
    nextExit = { code, signal, duringCleanup: stopping }; console.log('Next exit:', JSON.stringify(nextExit)); resolve();
  }));
  finish = async () => { stopping = true; if (!nextExit) next.kill('SIGTERM'); await ended; };
}

const profiles = [['desktop-light', 1440, 900, 'light'], ['desktop-dark', 1440, 900, 'dark'],
  ['phone-light', 390, 844, 'light'], ['phone-dark', 390, 844, 'dark']];
const result = { platform, id, profiles: [], providerRequests: [] };
const provider = createServer((request, response) => {
  result.providerRequests.push({ method: request.method, path: request.url }); response.writeHead(503).end();
});
await new Promise(resolve => provider.listen(3190, '127.0.0.1', resolve));
const box = element => {
  const rect = element.getBoundingClientRect();
  return { ...rect.toJSON(), centerHit: element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
};
let browser;
try {
  let ready = false;
  const readyBy = performance.now() + 90_000;
  while (performance.now() < readyBy && !ready && !nextExit) {
    ready = await fetch(native ? `${base}/health` : base, { signal: AbortSignal.timeout(15_000) })
      .then(async r => { await r.body?.cancel(); return r.ok; }, () => false);
    if (!ready) await delay(250);
  }
  assert.ok(ready, 'Loopback application ready');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  result.chromium = browser.version();
  if (native) {
    const setup = await browser.newContext();
    try {
      assert.equal((await setup.request.post(`${base}/api/auth/login`, { data: { token: 'audit-synthetic-admin' } })).status(), 200);
      const grant = await setup.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } });
      result.fixtureTrust = { cwd, status: grant.status() };
      assert.equal(grant.status(), 200);
    } finally { await setup.close(); }
  }
  for (const [name, width, height, theme] of profiles) {
    const touch = width < 500;
    const record = { name, width, height, theme, status: 'failed', blockedExternal: [], errors: [], effects: [], rpcReads: [], navigation: [], terminalRequests: [] };
    result.profiles.push(record);
    let context, page, terminalId;
    try {
      assert.ok(!nextExit, `Reference exited before profile: ${JSON.stringify(nextExit)}`);
      context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, locale: 'en-US', hasTouch: touch,
        isMobile: touch, reducedMotion: 'reduce', serviceWorkers: 'block' });
      await context.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.origin === base) return route.continue();
        record.blockedExternal.push(u.origin); return route.abort();
      });
      await context.addInitScript(({ native, theme }) => {
        if (native) {
          localStorage.setItem('ai-harness-locale', 'en');
          localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: true, theme }));
        } else localStorage.setItem('pi-theme', theme);
      }, { native, theme });
      if (native) assert.equal((await context.request.post(`${base}/api/auth/login`, { data: { token: 'audit-synthetic-admin' } })).status(), 200);
      page = await context.newPage();
      page.on('pageerror', e => record.errors.push(e.message));
      page.on('request', request => {
        const u = new URL(request.url()), method = request.method();
        if (u.pathname === terminalApi || u.pathname.startsWith(`${terminalApi}/`)) {
          record.terminalRequests.push({ path: u.pathname, method, ...(method === 'POST' ? { body: request.postDataJSON() } : {}) }); return;
        }
        if (!u.pathname.startsWith('/api/') || ['GET', 'HEAD', 'OPTIONS'].includes(method)) return;
        if (method === 'POST') {
          const body = request.postDataJSON();
          const lease = native ? `/api/agent/sessions/${id}/lease` : `/api/agent/${id}/lease`;
          if (u.pathname === lease) { record.navigation.push({ kind: 'lease' }); return; }
          if (native && u.pathname === '/api/workspaces/validate' && body?.cwd === cwd) { record.navigation.push({ kind: 'validate' }); return; }
          if (native && u.pathname === '/api/sessions/ui-state/read' && body?.cwd === cwd && body?.sessionId === id) { record.navigation.push({ kind: 'read-receipt' }); return; }
          if (!native && u.pathname === '/api/sessions/ui-state') {
            if (body?.action === 'read' && Array.isArray(body.ids) && body.ids.length && body.ids.every(value => value === id)) { record.navigation.push({ kind: 'read-receipt' }); return; }
            if (body?.action === 'add-projects' && Array.isArray(body.keys) && body.keys.length === 1 && body.keys[0] === cwd) { record.navigation.push({ kind: 'project-order-seed' }); return; }
          }
          if (!native && u.pathname === `/api/agent/${id}`) {
            if (['get_state', 'get_commands', 'get_session_stats', 'get_tools'].includes(body?.type)) { record.rpcReads.push(body.type); return; }
            record.effects.push({ method, path: u.pathname, kind: body?.type ?? null }); return;
          }
        }
        record.effects.push({ method, path: u.pathname });
      });
      const address = native ? `${base}/chat/${id}?cwd=${encodeURIComponent(cwd)}` : `${base}/?session=${id}`;
      await page.goto(address, { waitUntil: 'domcontentloaded' });
      await page.getByText(answer, { exact: true }).last().waitFor({ state: 'visible' });
      const editor = page.locator('textarea:visible:not(.xterm-helper-textarea)').first();
      await editor.fill(draft);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
      const act = control => touch ? control.tap() : control.click();
      if (!native && touch) {
        await act(page.getByRole('button', { name: 'Show sidebar', exact: true }));
        await act(page.getByRole('tab', { name: 'Files', exact: true }));
      }
      const open = native ? page.getByRole('button', { name: 'Open workspace terminal', exact: true }) : page.getByTitle('Open workspace terminal', { exact: true });
      const started = page.waitForResponse(response => new URL(response.url()).pathname === terminalApi && response.request().method() === 'POST');
      await act(open);
      const creation = await started;
      assert.ok(creation.ok(), `Terminal creation HTTP ${creation.status()}`);
      const frame = await creation.json();
      terminalId = frame.id;
      assert.ok(typeof terminalId === 'string' && terminalId);
      if (native) assert.equal(frame.cwd, cwd);
      else assert.deepEqual(creation.request().postDataJSON().cwd, cwd);
      record.id = terminalId;
      const panel = page.locator(native ? '.terminal-panel' : '#file-panel');
      const xterm = panel.locator('.xterm');
      await xterm.waitFor({ state: 'visible' });
      const ownedPath = `${terminalApi}/${encodeURIComponent(terminalId)}`;
      const state = async () => {
        const response = await context.request.get(`${base}${ownedPath}`);
        assert.equal(response.status(), 200);
        const json = await response.json();
        assert.deepEqual({ id: json.id, cwd: json.cwd }, { id: terminalId, cwd });
        if (native) assert.equal(json.status, 'running');
      };
      const write = async label => {
        const data = `${label === 'OPEN' ? 'audit_probe=READY; ' : ''}printf '\\nAUDIT_${label}_%s\\n' "$audit_probe"\r`;
        const sent = await context.request.post(`${base}${ownedPath}${native ? '/input' : ''}`, { data: native ? { data } : { type: 'input', data } });
        record.fixtureInput ??= []; record.fixtureInput.push({ label, status: sent.status() });
        assert.ok(sent.ok(), `Fixture PTY input HTTP ${sent.status()}`);
      };
      const outputRow = text => xterm.getByText(text, { exact: true }).last();
      await state();
      await write('OPEN');
      await outputRow('AUDIT_OPEN_READY').waitFor({ state: 'visible' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${output}/${name}-open.png`, animations: 'disabled', caret: 'hide' });
      record.initial = { panel: await panel.evaluate(box), editor: await editor.evaluate(box) };
      const hide = native ? panel.getByRole('button', { name: 'Hide terminal', exact: true })
        : panel.getByRole('button', { name: 'Hide file panel', exact: true });
      await act(hide);
      if (native) await panel.waitFor({ state: 'hidden' });
      else await page.locator('#file-panel.right-panel-closed').waitFor({ state: 'attached' });
      await state();
      await write('HIDDEN');
      await editor.waitFor({ state: 'visible' });
      assert.equal(await editor.inputValue(), draft);
      await page.screenshot({ path: `${output}/${name}-hidden.png`, animations: 'disabled', caret: 'hide' });
      record.hidden = { editor: await editor.evaluate(box), xtermMounted: (await xterm.count()) === 1 };
      assert.equal(record.hidden.editor.centerHit, true);
      await act(native ? open : page.getByRole('button', { name: 'Show file panel', exact: true }));
      await outputRow('AUDIT_HIDDEN_READY').waitFor({ state: 'visible' });
      assert.equal(await outputRow('AUDIT_OPEN_READY').count(), 1);
      await state();
      assert.equal(await editor.inputValue(), draft);
      assert.equal(page.url(), address);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: `${output}/${name}-reopened.png`, animations: 'disabled', caret: 'hide' });
      record.restored = { panel: await panel.evaluate(box), editor: await editor.evaluate(box) };
      assert.equal(record.restored.panel.centerHit, true);
      const creates = record.terminalRequests.filter(r => r.method === 'POST' && r.path === terminalApi);
      if (native) assert.equal(creates.length, 1);
      else assert.ok(creates.length && creates.every(r => r.body.id === terminalId && r.body.cwd === cwd));
      assert.deepEqual(record.terminalRequests.filter(r => r.method === 'DELETE'), []);
      const events = record.terminalRequests.filter(r => r.path.endsWith('/events'));
      assert.ok(events.length && events.every(r => r.path === `${ownedPath}/events`));
      assert.deepEqual(record.effects, []);
      assert.ok(!nextExit, `Reference exited during profile: ${JSON.stringify(nextExit)}`);
      record.status = 'passed';
    } catch (error) {
      record.error = String(error);
      await page?.screenshot({ path: `${output}/${name}-failed.png`, animations: 'disabled', timeout: 5000 }).catch(() => undefined);
    } finally {
      if (terminalId) record.cleanupStatus = (await context.request.delete(`${base}${terminalApi}/${encodeURIComponent(terminalId)}`).catch(() => undefined))?.status();
      await context?.close();
      await writeFile(`${output}/result.json`, `${JSON.stringify(result, null, 2)}\n`);
    }
  }
  if (result.profiles.some(p => p.status !== 'passed' || p.effects.length) || result.providerRequests.length) process.exitCode = 1;
} finally {
  await browser?.close(); await finish();
  provider.closeAllConnections(); await new Promise(resolve => provider.close(resolve));
}
