import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { createServer, type ServerResponse } from 'node:http';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { JsonlSessionStore, SessionManager, type AgentRunSnapshot, type ManualCompactionQueue, type Message, type ShellCommandSnapshot, type TerminalComponentSnapshot } from '@ai-harness/core';
import { getSessionManager, start, stop } from '../packages/server/dist/index.js';
import { expect, test as budgetTest, useServerReadBudget, type Page } from './fixtures/test-budget';
import { installViewportSignals, signals } from './fixtures/viewport-signals';
import { expectContrast } from './fixtures/contrast';
import { closeSettings, openLanguageSettings } from './fixtures/settings-navigation';

async function selectLiveLocale(page: Page, locale: 'en' | 'fr') {
  await (await openLanguageSettings(page)).selectOption(locale);
  await closeSettings(page);
}

// Real emitted Web, Express, disk extensions, Core and JSONL. Only the upstream
// model is deterministic. Offline mode drops the browser transport, not the run.
const test = budgetTest.extend({
  serverReadBudget: [async ({ page, protectedReadReserve }, use, info) => {
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'web02-disposable' } })).ok()).toBe(true);
    // These journeys only use the owned server. Don't reserve a second budget
    // on Standard's shared development server.
    await useServerReadBudget(page.request, protectedReadReserve, use, info, base);
  }, { auto: true, timeout: 70_000 }],
});
test.describe.configure({ mode: 'default', timeout: 60_000 });

const moveTerminalToDock = (page: Page, fr = false) => page.getByRole('button', {
  name: fr ? 'Déplacer le terminal dans le dock inférieur' : 'Move terminal to lower dock', exact: true,
}).press('Enter');
const moveTerminalToReader = (page: Page, fr = false) => page.getByRole('button', {
  name: fr ? 'Déplacer le terminal dans le panneau droit' : 'Move terminal to right pane', exact: true,
}).press('Enter');
let root: string, cwd: string, base: string;
let host: Awaited<ReturnType<typeof start>>;
let upstream: ReturnType<typeof createServer>;
const calls = new Map<string, number>();
const promptBodies = new Map<string, string>();
const compactionClosed = new Set<string>();
const envNames = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_MASTER_KEY', 'AI_HARNESS_AGENT_DIR'] as const;
const previous = envNames.map(name => process.env[name]);
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=';
const savedReasoning = 'Recorded reasoning notes.md:14';
const longToolResult = `Native structured result\n\u001b[36m${'sample '.repeat(7_500)}\u001b[0m\nComplete marker notes.md:14`;
const longPostHookInstruction = `${'retainedInstruction'.repeat(10)}finHistoriqueÉté`;
const longDockReply = [
  'First paragraph — début.',
  ...Array.from({ length: 14 }, (_, index) => `Paragraph ${index + 2}: read the complete synthetic handoff before closing the terminal.`),
  'Last paragraph — finÉté.',
].join('\n\n');
const rich = '## Durable answer\n\nOwned selection survives live updates.\n\n| Item | Result |\n| --- | --- |\n| Native | **Ready** |\n\n```json\n{"verified": true}\n```\n\n<img src=x onerror="window.__executed=1">';
const gate = (key: string) => writeFile(path.join(cwd, key), 'go');
async function wait(key: string, response: ServerResponse) {
  while (!response.destroyed) {
    try { await access(path.join(cwd, key)); return; } catch { /* Real upstream gate. */ }
    await new Promise(resolve => setTimeout(resolve, 15));
  }
}
function userTexts(messages: Array<{ role: string; content: unknown }>) {
  return messages.filter(message => message.role === 'user').flatMap(message =>
    typeof message.content === 'string' ? [message.content] : Array.isArray(message.content)
      ? message.content.filter(block => block.type === 'text').map(block => String(block.text)) : []);
}
function delta(response: ServerResponse, content: string, finish: string | null = null) {
  response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: finish }] })}\n\n`);
}

const questionnaire = `async (context, signal) => {
  const answer = await context.requestInteraction({ kind: 'custom', title: 'Review questionnaire', signal,
    fields: [{ name: 'decision', label: 'Decision', type: 'select', required: true,
      options: [{ value: 'later', label: 'Review later' }, { value: 'accept', label: 'Accept review' }] },
    { name: 'note', label: 'Review note', type: 'textarea', required: true }] });
  return { content: answer.cancelled ? 'Questionnaire cancelled' : JSON.stringify(answer.value) };
}`;

test.beforeAll(async ({ request }) => {
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-web02-')); cwd = path.join(root, 'work');
  await mkdir(path.join(cwd, '.ai-harness', 'extensions'), { recursive: true });
  await writeFile(path.join(cwd, 'side-read-fixture.txt'), 'Disposable side read marker.\n');
  await writeFile(path.join(cwd, '.ai-harness', 'extensions', 'reading.js'), `import { access } from 'node:fs/promises';
import path from 'node:path';
export default api => { let priorNotice;
api.registerCommand('reading-retired-notice', { description: 'Exercise a callback from the previous run', handler: async key => {
  if (priorNotice?.key !== key) throw Error('Missing previous run callback');
  await priorNotice.notify('Retired run notice must stay hidden.', 'warning');
  return 'Previous callback invoked';
} });
api.before('before:agent', event => event.input === 'history:refused' ? false : undefined);
api.before('before:session:branch', async event => {
  if (event.operation !== 'branch-before') return;
  try { await access(path.join(${JSON.stringify(cwd)}, event.sourceSessionId + '-veto')); } catch { return; }
  return false;
});
api.before('before:tool:result', async event => {
  if (event.tool !== 'read' || !event.result.content?.includes('Disposable side read marker.')) return;
  while (!event.signal.aborted) { try { await access(path.join(${JSON.stringify(cwd)}, 'side-read-release')); break; } catch {} await new Promise(r => setTimeout(r, 15)); }
});
api.before('before:provider', event => event.messages.some(message => message.content === 'plain:prompt-provenance')
  ? { options: { ...event.options, systemPrompt: ${JSON.stringify(`BROWSER_POST_HOOK web02-model-disposable\n${longPostHookInstruction}`)} } } : undefined);
api.registerTool({ name: 'reading_probe', description: 'Native reading probe',
  parameters: { type: 'object', properties: { key: { type: 'string' }, dialog: { type: 'boolean' }, long: { type: 'boolean' }, questionnaire: { type: 'boolean' } }, required: ['key'] },
  execute: async (input, context, signal) => {
    await context.onProgress({ version: 1, content: 'Native tool in progress' });
    if (input.capture) priorNotice = { key: input.key, notify: context.notify };
    if (input.dialog) await context.requestInteraction({ kind: 'input', title: 'Native reading approval', signal });
    while (!signal?.aborted) { try { await access(path.join(context.cwd, input.key + '-tool')); break; } catch {} await new Promise(r => setTimeout(r, 15)); }
    if (input.questionnaire) return (${questionnaire})(context, signal);
    return { content: input.long ? ${JSON.stringify(longToolResult)} : 'Native structured result', structuredContent: { verified: true, count: 2 },
      blocks: [{ type: 'image', mediaType: 'image/png', name: 'reading.png', url: '${png}' }] };
  }
}); };`);
  process.env.AI_HARNESS_AUTH_TOKEN = 'web02-disposable'; process.env.AI_HARNESS_ADMIN_TOKEN = 'web02-disposable';
  process.env.AI_HARNESS_MASTER_KEY = '22'.repeat(32); process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
  upstream = createServer(async (request, response) => {
    if (request.url?.endsWith('/models')) { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ data: [{ id: 'reading-model' }] })); return; }
    if (request.method !== 'POST' || !request.url?.endsWith('/chat/completions')) { response.writeHead(404).end(); return; }
    const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()) as {
      messages: Array<{ role: string; content: unknown }>;
      tools?: Array<{ function: { name: string } }>;
      stream?: boolean;
    };
    const summary = !body.stream && /Manual queue proof (success|failure|stop)/u.exec(JSON.stringify(body.messages));
    if (summary) {
      const operation = summary[1]!;
      calls.set(`summary-${operation}`, (calls.get(`summary-${operation}`) ?? 0) + 1);
      response.once('close', () => compactionClosed.add(operation));
      await wait(`summary-${operation}-release`, response);
      if (!response.destroyed) response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: operation === 'failure' ? ' ' : 'Native queue summary.' }, finish_reason: 'stop' }],
      }));
      return;
    }
    const texts = userTexts(body.messages);
    const prompt = texts.find(text => /^quote:[\w-]+\n/u.test(text))?.split('\n')[0]
      ?? texts.filter(text => /^\w+:[\w-]+$/.test(text)).at(-1)!;
    const [mode, key] = prompt.split(':'); promptBodies.set(key, JSON.stringify(body)); const attempt = (calls.get(key) ?? 0) + 1; calls.set(key, attempt);
    if ((['retry', 'retryside'].includes(mode) && attempt === 1) || (mode === 'retrydefault' && attempt <= 3)) {
      if (mode !== 'retrydefault') await wait(key + '-fail', response);
      response.writeHead(503, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ error: { message: 'Temporary reading outage' } })); return;
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if ((mode === 'readside' || mode === 'readcheckout') && attempt === 1 && body.tools?.some(tool => tool.function.name === 'read')) {
      if (mode === 'readside') {
        delta(response, 'Preparing the side read.');
        await wait(`${key}-read`, response);
        if (response.destroyed) return;
      }
      const file = mode === 'readcheckout' ? 'checkout-probe.txt' : 'side-read-fixture.txt';
      response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'side-read-call', type: 'function',
        function: { name: 'read', arguments: JSON.stringify({ path: file }) } }] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`); return;
    }
    if (mode === 'webcard' && !body.messages.some(message => message.role === 'tool')) {
      if (body.tools?.some(tool => tool.function.name === 'web_review')) {
        response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'web-review-call', type: 'function',
          function: { name: 'web_review', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`);
      } else {
        delta(response, 'Web review extension is absent.', 'stop'); response.end('data: [DONE]\n\n');
      }
      return;
    }
    if (mode === 'packaged' && !body.messages.some(message => message.role === 'tool')) {
      if (body.tools?.some(tool => tool.function.name === 'packaged_review')) {
        response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'reading-call', type: 'function',
          function: { name: 'packaged_review', arguments: JSON.stringify({ key }) } }] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`);
      } else {
        delta(response, 'Packaged questionnaire is absent.', 'stop');
        response.end('data: [DONE]\n\n');
      }
      return;
    }
    if (['tool', 'dialog', 'rich', 'richside', 'reconnect', 'questionnaire'].includes(mode) && !body.messages.some(message => message.role === 'tool')) {
      response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'reading-call', type: 'function',
        function: { name: 'reading_probe', arguments: JSON.stringify({ key, dialog: mode === 'dialog' || mode === 'reconnect', capture: mode === 'reconnect', ...(mode === 'richside' ? { long: true } : {}), ...(mode === 'questionnaire' ? { questionnaire: true } : {}) }) } }] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`); return;
    }
    delta(response, mode === 'error' ? 'Durable partial answer.' : mode === 'source' ? 'New run prefix. '
      : mode === 'side' ? 'Live side prefix. ' : 'Live reading prefix. ');
    if (mode === 'reconnect') {
      for (let index = 0; index < 2_050; index++) delta(response, 'replayed-word ');
      delta(response, 'Held reconnect checkpoint. ');
      await wait(key + '-advance', response);
      if (response.destroyed) return;
      delta(response, 'One new live delta. ');
    }
    if (mode === 'thinkside') {
      const reasoning = (text: string) => response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { reasoning_content: text }, finish_reason: null }] })}\n\n`);
      reasoning('Side reasoning first.');
      await wait(key + '-advance', response);
      if (response.destroyed) return;
      reasoning(' Side reasoning second.');
    }
    if (mode === 'queued') {
      await wait(`${key}-finish-${attempt}`, response);
      if (response.destroyed) return;
      delta(response, `Completed turn ${attempt}.`, 'stop');
      response.end('data: [DONE]\n\n'); return;
    }
    await wait(key + '-finish', response);
    if (response.destroyed) return;
    if (mode === 'error') { response.end('data: INVALID_PROVIDER_JSON\n\n'); return; }
    if (mode === 'large') for (let index = 0; index < 2_000; index++) delta(response, `Stream ${index}: ` + 'bounded '.repeat(20) + '\n');
    if (mode === 'richside') response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { reasoning_content: savedReasoning }, finish_reason: null }] })}\n\n`);
    delta(response, mode === 'rich' || mode === 'richside' ? '\n\n' + rich : mode === 'longdock' ? '\n\n' + longDockReply
      : mode === 'side' ? 'Canonical side reply.' : 'Canonical reading complete.', mode === 'lengthside' ? 'length' : 'stop');
    if (mode === 'retrydefault' || mode === 'history' || mode === 'readcheckout') response.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } })}\n\n`);
    response.end('data: [DONE]\n\n');
  });
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  host = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd,
    allowedRoots: [root], webRoot: path.resolve('packages/web/dist') });
  base = `http://127.0.0.1:${host.port}`;
  expect((await request.post(`${base}/api/auth/login`, { data: { token: 'web02-disposable' } })).ok()).toBe(true);
  expect((await request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).ok()).toBe(true);
  const registered = await request.post(`${base}/api/provider-registry/custom`, { data: { id: 'reading-upstream', name: 'Reading upstream',
    dialect: 'openai-completions', baseUrl: `http://127.0.0.1:${(upstream.address() as { port: number }).port}/v1`, apiKey: 'web02-model-disposable' } });
  expect(registered.ok(), await registered.text()).toBe(true);
  const reload = await request.post(`${base}/api/agent/reload`, { data: { cwd } }); expect(reload.ok()).toBe(true);
  expect((await reload.json()).errors).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem('ai-harness-locale', 'en');
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, sidebarVisible: false, filesOpen: false, selectionActions: true }));
  });
});
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const id = /\/chat\/([^/?#]+)/.exec(page.url())?.[1];
  if (id && !/^draft(?::|%3a)/i.test(id)) {
    const file = testInfo.outputPath('canonical-failure-state.json');
    await writeFile(file, JSON.stringify(await state(page, id), null, 2));
    await testInfo.attach('canonical-failure-state', { path: file, contentType: 'application/json' });
  }
});
test.afterAll(async () => {
  if (host) await stop(host);
  if (upstream) { upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve())); }
  envNames.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
  if (root) await rm(root, { recursive: true, force: true });
});
test('prompt inspection separates current instructions from retained post-hook history', async ({ page }) => {
  const instructions = path.join(cwd, 'AGENTS.md');
  const longInstruction = `${'projectInstruction'.repeat(10)}finPromptÉté`;
  await writeFile(instructions, `BROWSER_PROJECT_INSTRUCTIONS web02-model-disposable\n${longInstruction}`);
  try {
    const session = await create(page, 'Prompt provenance');
    await page.goto(`${base}/chat/${session.id}`);
    const context = page.getByRole('button', { name: 'Context', exact: true });
    await context.click();
    const panel = page.locator('.capabilities-panel');
    await expect(panel.getByText('System prompt inspection', { exact: true })).toBeVisible();
    await expect(panel).toContainText('Current resolved instructions (before hooks)');
    await expect(panel).toContainText('BROWSER_PROJECT_INSTRUCTIONS [REDACTED]');
    const resolved = panel.locator('pre').filter({ hasText: longInstruction });
    await expect(resolved).toHaveCount(1);
    expect(await resolved.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    await expect(panel).toContainText('No historical prompt recorded on this branch.');
    await expect(panel).not.toContainText('web02-model-disposable');
    await context.click();
    await gate('prompt-provenance-finish');
    const response = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: session.id, cwd,
      provider: 'reading-upstream', model: 'reading-model', input: 'plain:prompt-provenance', maxRetries: 0 } });
    expect(response.status()).toBe(202);
    await expect.poll(async () => (await state(page, session.id)).run?.phase).toBe('completed');
    await context.click();
    await expect(panel).toContainText('Historical prompt (after hooks, before dispatch)');
    await expect(panel).toContainText('BROWSER_POST_HOOK [REDACTED]');
    const historical = panel.locator('pre').filter({ hasText: 'BROWSER_POST_HOOK [REDACTED]' });
    expect(await historical.textContent()).toBe(`BROWSER_POST_HOOK [REDACTED]\n${longPostHookInstruction}`);
    expect(await historical.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    await expect(panel).toContainText('reading-upstream / reading-model');
    await expect(panel).toContainText('not proof of a sent or successful request');
    await expect(panel).not.toContainText('web02-model-disposable');
    expect(promptBodies.get('prompt-provenance')).toContain('BROWSER_POST_HOOK [REDACTED]');
    await page.reload();
    await page.getByRole('button', { name: 'Context', exact: true }).click();

    await expect(page.locator('.capabilities-panel')).toContainText('BROWSER_POST_HOOK [REDACTED]');
  } finally { await rm(instructions, { force: true }); }
});

async function state(page: Page, id: string) {
  const response = await page.request.get(`${base}/api/agent/sessions/${id}/state`); expect(response.status(), await response.text()).toBe(200);
  return await response.json() as { run: AgentRunSnapshot; manualCompaction?: ManualCompactionQueue; session: { messages: Message[] };
    components?: TerminalComponentSnapshot[]; lastSequence: number };
}
async function create(page: Page, title = 'Native conversation', checkout = cwd) {
  const response = await page.request.post(`${base}/api/sessions`, { data: { cwd: checkout, title } }); expect(response.status()).toBe(201);
  return await response.json() as { id: string };
}
for (const outcome of ['success', 'failure', 'stop'] as const) test.describe(`native manual compaction queue · ${outcome}`, () => {
  const fr = outcome === 'stop';
  test.use({ viewport: fr ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: fr, isMobile: fr });
  test('recalls exact images and delivers remaining prompts only after settlement', async ({ page }, testInfo) => {
    if (fr) await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
    const target = await create(page, `Manual queue ${outcome}`), manager = await getSessionManager();
    await manager.update(target.id, { providerConfig: { type: 'reading-upstream', model: 'reading-model' }, model: 'reading-model', autoCompaction: false });
    for (let i = 0; i < 10; i++) {
      await manager.addMessage(target.id, { role: 'user', content: `History ${i}: ` + 'context '.repeat(750) });
      await manager.addMessage(target.id, { role: 'assistant', content: `Prior reply ${i}: ` + 'details '.repeat(750) });
    }
    if (outcome === 'success') {
      await page.goto(`${base}/settings#behavior`);
      await page.getByText('Queued message delivery', { exact: true }).click();
      const steering = page.getByRole('combobox', { name: 'Steering', exact: true });
      const follow = page.getByRole('combobox', { name: 'Follow-up', exact: true });
      await steering.selectOption('all'); await expect(steering).toHaveValue('all');
      await follow.selectOption('one-at-a-time'); await expect(follow).toHaveValue('one-at-a-time');
      await expect(steering).toHaveValue('all');
      await page.screenshot({ path: testInfo.outputPath('delivery-settings.png') });
    }
    await page.goto(`${base}/chat/${target.id}?cwd=${encodeURIComponent(cwd)}`);
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const cancel = page.getByRole('button', { name: fr ? 'Annuler la compaction' : 'Cancel compaction', exact: true });
    const queue = page.getByRole('button', { name: fr ? 'Ajouter' : 'Queue', exact: true });
    const pane = page.getByRole('region', { name: fr ? 'Messages en attente' : 'Pending agent messages', exact: true });
    const send = async (value: string) => { await composer.fill(value); await queue.click(); await expect(composer).toHaveValue(''); };
    const prompts = [1, 2, 3].map(n => `queued:${outcome}-park-${n}`);
    try {
      await composer.fill(`/compact Manual queue proof ${outcome}`);
      await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
      await expect(cancel).toBeEnabled();
      await expect.poll(() => calls.get(`summary-${outcome}`)).toBe(1);
      await expect(composer).toBeEnabled();
      const inbox = (await state(page, target.id)).manualCompaction!;
      const foreign = await create(page, 'No compaction here');
      expect((await page.request.post(`${base}/api/agent/sessions/${foreign.id}/compact/${inbox.id}/stop`, { data: { cwd } })).status()).toBe(409);
      await send(prompts[0]!);
      await page.locator('input[type="file"][accept*="image"]').setInputFiles({ name: 'recall.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1]!, 'base64') });
      await expect(page.getByRole('img', { name: 'recall.png', exact: true })).toHaveAttribute('src', png);
      await send('This image must not be sent');
      await send(prompts[1]!); await send(prompts[2]!);
      const before = (await state(page, target.id)).manualCompaction;
      expect(before?.rows.map(row => row.content)).toEqual([prompts[0], 'This image must not be sent', ...prompts.slice(1)]);
      expect((await state(page, target.id)).run).toBeUndefined();
      await page.reload();
      await expect(cancel).toBeEnabled();
      await pane.getByRole('button', { name: 'This image must not be sent', exact: true }).click();
      await expect(composer).toHaveValue('This image must not be sent');
      await expect(composer).toBeFocused();
      await expect(page.getByRole('button', { name: fr ? 'Retirer recall.png' : 'Remove recall.png' })).toBeVisible();
      await expect(page.getByRole('img', { name: 'recall.png', exact: true })).toHaveAttribute('src', png);
      await expect(pane.getByText('This image must not be sent')).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath('compaction-queue.png') });
      if (outcome === 'stop') await cancel.click(); else await gate(`summary-${outcome}-release`);
      await expect.poll(() => compactionClosed.has(outcome)).toBe(true);
      const key = `${outcome}-park-1`;
      await expect.poll(() => calls.get(key)).toBe(1);
      await expect(composer).toHaveValue('This image must not be sent');
      expect(JSON.stringify([...promptBodies].filter(([key]) => key.startsWith(`${outcome}-`)))).not.toContain('This image must not be sent');
      expect((await manager.getRawEntries(target.id)).filter(row => row.type === 'compaction')).toHaveLength(outcome === 'success' ? 1 : 0);
      const run = (await state(page, target.id)).run;
      expect(run.steerQueue.map(row => row.content)).toEqual(prompts.slice(1));
      for (const n of [1, 2]) expect((await page.request.post(`${base}/api/agent/runs/${run.id}/queue`, {
        data: { kind: 'follow-up', content: `queued:${outcome}-follow-${n}` },
      })).status()).toBe(202);
      if (outcome === 'failure') {
        expect((await page.request.patch(`${base}/api/configuration/scope`, {
          data: { scope: 'global', values: { followUpMode: 'all' } },
        })).ok()).toBe(true);
      }
      const expected = outcome === 'success' ? [`${outcome}-park-3`] : [`${outcome}-park-2`, `${outcome}-park-3`];
      if (outcome !== 'failure') expected.push(`${outcome}-follow-1`);
      for (const next of [...expected, `${outcome}-follow-2`]) {
        await gate(`${key}-finish-1`);
        await expect.poll(() => calls.get(next)).toBe(1);
        await gate(`${next}-finish-1`);
      }
      await expect.poll(async () => (await state(page, target.id)).run.phase).toBe('completed');
      if (outcome === 'success') expect(calls.get('success-park-2')).toBeUndefined();
      if (outcome === 'failure') expect(calls.get('failure-follow-1')).toBeUndefined();
      expect(manager.get(target.id)!.messages.filter(row => row.role === 'user' && row.content.startsWith('queued:')).map(row => row.content))
        .toEqual([...prompts, `queued:${outcome}-follow-1`, `queued:${outcome}-follow-2`]);
    } finally {
      if (outcome !== 'stop') expect((await page.request.patch(`${base}/api/configuration/scope`, {
        data: { scope: 'global', values: { steeringMode: null, followUpMode: null } },
      })).ok()).toBe(true);
    }
  });
});

for (const fr of [false, true]) test.describe(`native conversation quotes ${fr ? 'fr' : 'en'}`, () => {
  test.use({ viewport: fr ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: fr, isMobile: fr });
  test('previews and persists only the selected branch as quoted background', async ({ page }, testInfo) => {
    if (fr) await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
    const manager = await getSessionManager(), title = fr ? 'Source de référence' : 'Reference source';
    const source = await create(page, title), target = await create(page, 'Quote destination');
    await manager.update(target.id, { providerConfig: { type: 'reading-upstream', model: 'reading-model' }, model: 'reading-model', autoCompaction: false });
    const origin = await manager.addMessageWithId(source.id, { role: 'user', content: 'Shared question web02-model-disposable' });
    await manager.addMessage(source.id, { role: 'assistant', content: 'UNSELECTED SIBLING' });
    await manager.navigateTree(source.id, origin!);
    await manager.addMessage(source.id, { role: 'assistant', content: 'TOOL PREAMBLE', toolCalls: [{ id: 'private-tool', name: 'read', input: { value: 'PRIVATE ARGUMENT' } }] });
    await manager.addMessage(source.id, { role: 'tool', content: 'PRIVATE TOOL RESULT', toolCallId: 'private-tool' });
    await manager.addMessage(source.id, { role: 'assistant', content: 'Selected final answer.', blocks: [
      { type: 'reasoning', text: 'PRIVATE REASONING', thinkingSignature: 'PRIVATE SIGNATURE' }, { type: 'text', text: 'Selected final answer.' },
    ], metadata: { diagnostic: 'PRIVATE DIAGNOSTIC' } });
    await manager.appendCustomEntry(source.id, 'provider.router_state', { hidden: 'PRIVATE ROUTER STATE' });
    const sourceEntries = await manager.getRawEntries(source.id);
    await page.goto(`${base}/chat/${target.id}?cwd=${encodeURIComponent(cwd)}`);
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const picker = page.getByRole('region', { name: fr ? 'Citer une conversation' : 'Quote a conversation' });
    const send = page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
    await composer.fill('Nothing selected #');
    await expect(picker).toBeVisible();
    await picker.getByRole('searchbox').press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(composer).toHaveValue('Nothing selected #');
    await expect(composer).toBeFocused();
    const quoteRoute = `**/api/agent/session-quotes/${source.id}?*`;
    await page.route(quoteRoute, route => route.fulfill({ status: 503, json: { error: 'Synthetic unavailable quote' } }), { times: 1 });
    await composer.fill('Draft that stays unchanged #');
    await expect(picker).toBeVisible();
    const search = picker.getByRole('searchbox');
    await composer.press('Tab');
    await search.fill('no matching quote');
    await expect(picker.getByRole('status')).toHaveText(fr ? 'Aucune conversation correspondante.' : 'No matching conversations.');
    await search.fill(title);
    await search.press('ArrowDown');
    const failedSource = picker.getByRole('button', { name: title, exact: true });
    await expect(failedSource).toBeFocused();
    await failedSource.press('Enter');
    await expect(picker.getByRole('alert')).toHaveText(fr ? 'Citation indisponible.' : 'Quote unavailable.');
    await failedSource.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(composer).toHaveValue('Draft that stays unchanged #');
    await expect(composer).toBeFocused();
    // The rail takes the same authorized quote path without rewriting the draft.
    const railToggle = page.getByRole('button', { name: fr ? 'Afficher ou masquer la navigation' : 'Toggle navigation', exact: true });
    if (await railToggle.getAttribute('aria-expanded') === 'false') await railToggle.click();
    const sourceRow = page.locator('.sidebar-nav li').filter({ hasText: title });
    const rowActions = sourceRow.getByRole('button', { name: fr ? 'Actions de conversation' : 'Conversation actions', exact: true });
    if (fr) await rowActions.tap(); else { await sourceRow.hover(); await rowActions.press('Enter'); }
    const insert = page.getByRole('menuitem', { name: fr ? 'Insérer dans le chat' : 'Insert into chat', exact: true });
    if (fr) await insert.tap(); else await insert.press('i');
    const direct = page.locator('.session-quote-items');
    await expect(direct).toContainText('Selected final answer.');
    await expect(direct).not.toContainText(/PRIVATE|UNSELECTED SIBLING/);
    await expect(composer).toHaveValue('Draft that stays unchanged #');
    expect(manager.get(target.id)?.messages).toEqual([]);
    await direct.getByRole('button', { name: fr ? `Retirer la citation: ${title}` : `Remove quote: ${title}` }).click();
    const choose = async () => {
      await composer.fill('Draft #');
      await expect(picker).toBeVisible();
      await composer.press('Tab');
      const search = picker.getByRole('searchbox');
      await expect(search).toBeFocused();
      await search.fill(title);
      const candidate = picker.getByRole('button', { name: title, exact: true });
      if (fr) await candidate.tap(); else await candidate.press('Enter');
      const preview = picker.getByLabel(fr ? 'Aperçu de la citation' : 'Quote preview');
      await expect(preview).toContainText('Selected final answer.');
      if (!fr) await expect(preview).toBeFocused();
      await expect(preview).toContainText(`Source: ${source.id}`);
      const text = (await preview.textContent())!;
      expect(text).not.toMatch(/PRIVATE|UNSELECTED SIBLING|TOOL PREAMBLE|web02-model-disposable|\.jsonl/u);
      return { text, add: picker.getByRole('button', { name: fr ? 'Ajouter la citation' : 'Add quote' }) };
    };
    const first = await choose();
    await page.screenshot({ path: testInfo.outputPath('quote-preview.png') });
    expect(await manager.getRawEntries(source.id)).toEqual(sourceEntries);
    expect(manager.get(target.id)?.messages).toEqual([]);
    await first.add.click();
    await expect(composer).toHaveValue('Draft ');
    await expect(composer).toBeFocused();
    await manager.addMessage(source.id, { role: 'user', content: 'Later committed source text.' });
    await composer.fill('Unsent exact draft  ');
    const resultForSend = () => page.waitForResponse(response => new URL(response.url()).pathname === '/api/agent/runs');
    const stale = resultForSend(); await send.click(); expect((await stale).status()).toBe(409);
    await expect(composer).toHaveValue('Unsent exact draft  ');
    await expect(page.getByRole('button', { name: new RegExp(title, 'u') }).filter({ hasText: '×' })).toBeVisible();
    expect(manager.get(target.id)?.messages).toEqual([]);
    await page.getByRole('button', { name: fr ? `Retirer la citation: ${title}` : `Remove quote: ${title}` }).click();
    const fresh = await choose(); expect(fresh.text).toContain('Later committed source text.');
    await fresh.add.click();
    const key = `ref-${target.id}`;
    const literal = `quote:${key}\n\n\\#${source.id} and \`#${source.id}\`\n\n\`\`\`text\n#${source.id}\n\`\`\``;
    await composer.fill(literal); await gate(key + '-finish');
    const accepted = resultForSend(); await send.click(); expect((await accepted).status()).toBe(202);
    await expect.poll(async () => (await state(page, target.id)).run.phase).toBe('completed');
    const expected = literal + '\n\n' + fresh.text.split('\n').map(line => '    ' + line).join('\n');
    expect(userTexts(JSON.parse(promptBodies.get(key)!).messages)).toEqual([expected]);
    expect(calls.get(key)).toBe(1);
    await page.reload();
    const user = page.locator('.message.user');
    await expect(user).toHaveCount(1);
    const replay = user.locator('.quoted-conversation');
    await expect(replay).toContainText(fr ? 'Citation de conversation' : 'Conversation quote');
    const quoteBody = replay.locator('pre');
    await expect(quoteBody).toContainText('Later committed source text.');
    expect(await quoteBody.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    expect((await state(page, target.id)).session.messages[0]?.content).toBe(expected);
    const exported = await page.request.get(`${base}/api/sessions/${target.id}/export`);
    expect(exported.status()).toBe(200);
    expect((await exported.json()).messages[0].content).toBe(expected);
    const cold = new SessionManager({ store: new JsonlSessionStore(path.join(root, 'data', 'sessions')) });
    expect((await cold.loadFromStore(target.id))?.messages[0]?.content).toBe(expected);
    await page.screenshot({ path: testInfo.outputPath('quote-reloaded.png') });
  });
});

test('native quote HTTP bounds, unavailable sources and checkout refusal', async ({ page, playwright }) => {
  const manager = await getSessionManager(), source = await create(page), target = await create(page);
  await manager.addMessage(source.id, { role: 'user', content: 'Été '.repeat(9_000) });
  const url = (id: string, dir = cwd) => `${base}/api/agent/session-quotes/${id}?${new URLSearchParams({ cwd: dir })}`;
  const anonymous = await playwright.request.newContext();
  try { expect((await anonymous.get(url(source.id))).status()).toBe(401); }
  finally { await anonymous.dispose(); }
  const response = await page.request.get(url(source.id)); expect(response.status(), await response.text()).toBe(200);
  expect(response.headers()['cache-control']).toBe('no-store');
  const { text, revision, truncated } = await response.json();
  expect(truncated).toBe(true); expect(Buffer.byteLength(text)).toBeLessThanOrEqual(6_144);
  expect(text).toContain('Transcript excerpt truncated.'); expect(text).not.toContain('�');
  expect((await page.request.get(url(crypto.randomUUID()))).status()).toBe(404);
  const other = await mkdtemp(path.join(root, 'quote-foreign-'));
  expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: other, confirm: true } })).ok()).toBe(true);
  const foreign = await create(page, 'Foreign project', other);
  await manager.addMessage(foreign.id, { role: 'user', content: 'Never include foreign content.' });
  expect((await page.request.get(url(foreign.id))).status()).toBe(404);
  const foreignPreview = await page.request.get(url(foreign.id, other)); expect(foreignPreview.status()).toBe(200);
  const post = (sessionQuotes: unknown, input = 'No model admission') => page.request.post(`${base}/api/agent/runs`, { data: { sessionId: target.id,
    cwd, input, sessionQuotes } });
  expect((await post([{ sessionId: foreign.id, revision: (await foreignPreview.json()).revision }])).status()).toBe(404);
  expect((await post([{ sessionId: source.id, revision }, { sessionId: source.id, revision }])).status()).toBe(400);
  expect((await post([{ sessionId: source.id, revision }], 'x'.repeat(100_000))).status()).toBe(413);
  const many = [];
  for (let index = 0; index < 3; index++) {
    const part = await create(page);
    await manager.addMessage(part.id, { role: 'user', content: '\né'.repeat(5_000) });
    const preview = await page.request.get(url(part.id)); expect(preview.status()).toBe(200);
    many.push({ sessionId: part.id, revision: (await preview.json()).revision });
  }
  expect((await post(many)).status()).toBe(413);
  expect(manager.get(target.id)?.messages).toEqual([]);
  expect(calls.has(target.id)).toBe(false);
});

test('foreign row Insert adds an exact quote without sending and rechecks the source checkout on Send', async ({ page }) => {
  const other = await mkdtemp(path.join(root, 'rail-quote-source-'));
  const trust = (allow: boolean) => page.request.fetch(`${base}/api/workspaces/trust`, { method: allow ? 'POST' : 'DELETE', data: { cwd: other, confirm: true } });
  expect((await trust(true)).status()).toBe(200);
  const target = await create(page, 'Rail quote destination'), source = await create(page, 'Rail quote foreign source', other);
  const manager = await getSessionManager();
  await manager.update(target.id, { providerConfig: { type: 'reading-upstream', model: 'reading-model' }, model: 'reading-model', autoCompaction: false });
  await manager.addMessage(source.id, { role: 'user', content: 'Exact synthetic foreign background.' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'en'));
  await page.goto(`${base}/chat/${target.id}?cwd=${encodeURIComponent(cwd)}`);
  await openNavigation(page);
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const draft = `quote:rail-${target.id}`;
  await composer.fill(draft);
  await page.getByRole('button', { name: path.basename(other), exact: true }).click();
  const row = page.locator(`li[data-sidebar-session="${source.id}"]`);
  await row.getByRole('link').focus();
  await row.getByRole('button', { name: 'Conversation actions', exact: true }).press('Enter');
  const insert = page.getByRole('menuitem', { name: 'Insert into chat', exact: true });
  await expect(insert).toHaveAttribute('aria-keyshortcuts', 'I'); await expect(insert).toBeEnabled();
  const fetched = page.waitForResponse(response => new URL(response.url()).pathname === `/api/agent/session-quotes/${source.id}`);
  await insert.press('i');
  const previewResponse = await fetched; expect(previewResponse.status()).toBe(200);
  const preview = await previewResponse.json(); expect(preview).toMatchObject({ sourceCwd: other, sessionId: source.id });
  expect(preview.text).toContain('Exact synthetic foreign background.');
  await expect(page.getByRole('button', { name: 'Remove quote: Rail quote foreign source' })).toBeVisible();
  await expect(composer).toHaveValue(draft); await expect(composer).toBeFocused();
  expect(manager.get(target.id)?.messages).toEqual([]);
  const run = () => page.waitForResponse(response => new URL(response.url()).pathname === '/api/agent/runs');
  expect((await trust(false)).status()).toBe(200);
  const refused = run(); await page.getByRole('button', { name: 'Send', exact: true }).click();
  expect((await refused).status()).toBe(404);
  await expect(composer).toHaveValue(draft);
  expect(manager.get(target.id)?.messages).toEqual([]);
  expect((await trust(true)).status()).toBe(200);
  await gate(`rail-${target.id}-finish`);
  const accepted = run(); await page.getByRole('button', { name: 'Send', exact: true }).click();
  expect((await accepted).status()).toBe(202);
  await expect.poll(async () => (await state(page, target.id)).run.phase).toBe('completed');
  expect(userTexts(JSON.parse(promptBodies.get(`rail-${target.id}`)!).messages))
    .toEqual([draft + '\n\n' + preview.text.split('\n').map((line: string) => '    ' + line).join('\n')]);
});

test('a thousand saved conversations reveal the selected checkout row without fetching neighboring histories', async ({ page }) => {
  const checkout = await mkdtemp(path.join(root, 'large-library-')), manager = await getSessionManager();
  const ids: string[] = [];
  try {
    for (let i = 0; i < 1001; i++) ids.push((await manager.create({ cwd: checkout, title: `Large library ${i}` })).id);
    const selected = ids[137]!, marker = 'Selective catalogue needle';
    const entry = await manager.addMessageWithId(selected, { role: 'user', content: marker }); expect(entry).toBeTruthy();
    // Put the selected journal outside the first window without changing its identity.
    for (const id of ids.slice(-54)) await manager.addMessage(id, { role: 'user', content: 'Unrelated journal body' });
    const reads: string[] = [];
    page.on('request', r => {
      const match = /^\/api\/sessions\/([^/]+)(?:\/messages)?$/.exec(new URL(r.url()).pathname);
      if (match && ids.includes(match[1]!)) reads.push(match[1]!);
    });
    const list = page.waitForResponse(r => { const url = new URL(r.url()); return url.pathname === '/api/sessions'
      && url.searchParams.get('cwd') === checkout && url.searchParams.get('messageLimit') === '0'; });
    await page.goto(`${base}/chat/${selected}?cwd=${encodeURIComponent(checkout)}`);
    const summaries = await (await list).json(); expect(summaries).toHaveLength(1001);
    expect(summaries.every((row: { messages: unknown[] }) => !row.messages.length)).toBe(true);
    await openNavigation(page);
    const nav = page.locator('.sidebar-nav'), active = nav.locator('[aria-current="page"]');
    await expect(nav.locator('a.session-main')).toHaveCount(40); await expect(active).toContainText('Large library 137');
    await expect(active).toBeInViewport();
    await page.getByRole('button', { name: 'Search conversations', exact: true }).click();
    const search = page.getByRole('searchbox', { name: 'Search conversations' }); await search.fill('needle "Selective catalogue"');
    const hit = page.locator('.search-results').getByRole('link', { name: /Large library 137/ });
    await expect(hit).toHaveAttribute('href', `/chat/${selected}?cwd=${encodeURIComponent(checkout)}#${entry}`);
    expect(reads.every(id => id === selected)).toBe(true);
  } finally {
    await page.goto('about:blank');
    for (const id of ids) await manager.delete(id);
  }
});

test('project library follows exact checkout links and creates only a local project draft', async ({ page }) => {
  const other = await mkdtemp(path.join(root, 'other-library-project-'));
  const first = await create(page, 'Library source');
  const title = 'Library destination — follow up on the independent checkout before merging';
  const response = await page.request.post(`${base}/api/sessions`, { data: { cwd: other, title } });
  expect(response.status()).toBe(201); const target = await response.json();
  await create(page, 'Later unpinned conversation', other);
  const state = await (await page.request.get(`${base}/api/sessions/ui-state`)).json();
  expect((await page.request.post(`${base}/api/sessions/ui-state`, { data: { revision: state.revision,
    change: { kind: 'project', cwd: other, name: path.basename(other) } } })).ok()).toBe(true);
  const empty = await mkdtemp(path.join(root, 'saved-empty-'));
  const revision = (await (await page.request.get(`${base}/api/sessions/ui-state`)).json()).revision;
  expect((await page.request.post(`${base}/api/sessions/ui-state`, { data: { revision,
    change: { kind: 'project', cwd: empty, name: 'Saved empty checkout' } } })).ok()).toBe(true);
  const afterEmpty = (await (await page.request.get(`${base}/api/sessions/ui-state`)).json()).revision;
  expect((await page.request.post(`${base}/api/sessions/ui-state`, { data: { revision: afterEmpty,
    change: { kind: 'families', ids: [target.id], pinned: true } } })).ok()).toBe(true);
  await page.goto(`${base}/chat/${first.id}?cwd=${encodeURIComponent(cwd)}`);
  await openNavigation(page);
  const library = page.getByRole('navigation', { name: 'Conversations' });
  const emptyGroup = library.locator('.library-project').filter({ has: page.getByRole('button', { name: 'Saved empty checkout', exact: true }) });
  await emptyGroup.getByRole('button', { name: 'Saved empty checkout', exact: true }).click();
  await expect(emptyGroup).toContainText('No visible conversations in this checkout.');
  await expect(emptyGroup.getByRole('link', { name: `Start a conversation in ${empty}`, exact: true })).toHaveAttribute('href', `/new?cwd=${encodeURIComponent(empty)}`);
  await library.getByRole('button', { name: path.basename(other), exact: true }).click();
  const group = library.locator('.library-project').filter({ has: page.getByRole('button', { name: path.basename(other), exact: true }) });
  await expect(group.locator('a.session-main')).toHaveAccessibleName('Later unpinned conversation');
  const pins = library.locator('.library-section').filter({ hasText: 'Pinned conversations' });
  const link = pins.getByRole('link', { name: /Library destination/ });
  await expect(link).toHaveAccessibleName(`${title} Pinned ${path.basename(other)}`);
  await expect(link).toHaveAttribute('href', `/chat/${target.id}?cwd=${encodeURIComponent(other)}`);
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await composer.fill('Draft stays in the source checkout');
  const organise = page.locator('.sidebar-organisation > summary'); await organise.click();
  await page.locator('.sidebar-projects > summary').click();
  const foreignProject = page.locator('.sidebar-projects').getByRole('link', { name: path.basename(other), exact: true });
  await expect(foreignProject).toHaveAttribute('href', `/?cwd=${encodeURIComponent(other)}`);
  await expect(foreignProject).toHaveAttribute('target', '_blank'); await expect(foreignProject).toHaveAttribute('rel', /noopener/);
  const projectTab = page.context().waitForEvent('page'); await foreignProject.click();
  const opened = await projectTab;
  try { await expect.poll(() => new URL(opened.url()).searchParams.get('cwd')).toBe(other); } finally { await opened.close(); }
  await expect(composer).toHaveValue('Draft stays in the source checkout'); await organise.click();
  await page.getByRole('button', { name: 'Search conversations', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search conversations', exact: true });
  await search.fill('destination Library');
  const found = page.locator('.search-results .session-search-link');
  await expect(found).toBeVisible();
  const scoped = page.waitForResponse(r => r.url().includes('/api/sessions/search?') && new URL(r.url()).searchParams.get('scope') === 'project');
  await page.getByRole('combobox', { name: 'Search scope' }).selectOption('project'); expect((await scoped).ok()).toBe(true);
  await expect(page.locator('.search-results')).toContainText('0 results');
  await page.getByRole('combobox', { name: 'Search scope' }).selectOption('all');
  await expect(found).toHaveAttribute('href', `/chat/${target.id}?cwd=${encodeURIComponent(other)}`);
  await expect(found).not.toHaveAttribute('target', '_blank'); await expect(found.locator('mark')).toHaveText('destination');
  await search.fill('');
  await expect(link).not.toHaveAttribute('target', '_blank');
  const targetReadsOrWrites: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === `/api/sessions/${target.id}` || path.startsWith(`/api/sessions/${target.id}/`)) targetReadsOrWrites.push(path);
  });
  await link.focus(); await page.keyboard.press('Tab');
  const actions = link.locator('..').getByRole('button', { name: 'Conversation actions' });
  await expect(actions).toBeFocused(); await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Conversation actions' });
  await expect(menu.getByText(title, { exact: true })).toBeVisible();
  const openTab = menu.getByRole('menuitem', { name: 'Open conversation in a new tab' });
  await expect(menu.getByRole('menuitem', { name: 'Unpin', exact: true })).toBeFocused();
  await expect(openTab).toHaveAttribute('href', `/chat/${target.id}?cwd=${encodeURIComponent(other)}`);
  await expect(openTab).toHaveAttribute('rel', /noopener/);
  await expect(menu.getByRole('menuitem')).toHaveCount(8);
  await page.keyboard.press('Escape'); await expect(actions).toBeFocused();
  await page.keyboard.press('Enter');
  expect(targetReadsOrWrites).toEqual([]);
  const newTab = page.context().waitForEvent('page'); await openTab.click();
  const popup = await newTab;
  try {
    await expect(popup).toHaveURL(`${base}/chat/${target.id}?cwd=${encodeURIComponent(other)}`);
    await expect(popup.locator('.chat-toolbar small').first()).toHaveText(other);
    expect(await popup.evaluate(() => window.opener === null)).toBe(true);
  }
  finally { await popup.close(); }
  await expect(composer).toHaveValue('Draft stays in the source checkout');
  await link.click();
  await expect(page).toHaveURL(`${base}/chat/${target.id}?cwd=${encodeURIComponent(other)}`);
  await expect(page.locator('.chat-toolbar small').first()).toHaveText(other);
  await openNavigation(page);
  const current = library.locator('[aria-current="page"]'); await current.focus(); await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); await expect(menu.getByText(title, { exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Rename conversation' })).toBeVisible(); await page.keyboard.press('Escape');
  const writes: string[] = [];
  page.on('request', request => { if (request.method() === 'POST' && ['/api/sessions', '/api/agent/runs'].includes(new URL(request.url()).pathname)) writes.push(request.url()); });
  await library.getByRole('link', { name: `Start a conversation in ${cwd}`, exact: true }).click();
  await expect(page).toHaveURL(/\/chat\/draft(?:%3A|:)/);
  await expect(page.locator('.chat-toolbar small').first()).toHaveText(cwd);
  await expect(composer).toHaveValue(''); expect(writes).toEqual([]);
});

async function checkoutRoot(page: Page) {
  const main = await mkdtemp(path.join(root, 'parallel-'));
  execFileSync('git', ['init', '-q', '-b', 'main', main]);
  execFileSync('git', ['-C', main, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'Fixture']);
  expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: main, confirm: true } })).ok()).toBe(true);
  return main;
}

async function checkoutPair(page: Page) {
  const main = await checkoutRoot(page), linked = `${main}-linked`;
  execFileSync('git', ['-C', main, 'worktree', 'add', '-qb', 'parallel-b', linked]);
  expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: linked, confirm: true } })).ok()).toBe(true);
  return { main, linked };
}

test('draft checkout transfer keeps model, thinking, attachment and the pre-existing destination draft', async ({ page }) => {
  const { main, linked } = await checkoutPair(page);
  const saved = await create(page, 'Saved source conversation', main);
  await create(page, 'Destination checkout', linked);
  const vanished = `${main}-vanished`; execFileSync('git', ['-C', main, 'worktree', 'add', '-qb', 'vanishing-draft-target', vanished]);
  const writes: string[] = [];
  page.on('request', r => { if (r.method() === 'POST' && ['/api/sessions', '/api/agent/runs'].includes(new URL(r.url()).pathname)) writes.push(r.url()); });
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await page.goto(`${base}/chat/${saved.id}?cwd=${encodeURIComponent(main)}`); await openNavigation(page);
  const projectNew = page.getByRole('link', { name: `Start a conversation in ${linked}`, exact: true });
  await expect(projectNew).toHaveAttribute('href', `/new?cwd=${encodeURIComponent(linked)}`); await projectNew.click();
  await composer.fill('Already parked in B'); const parked = page.url();
  await page.goto(`${base}/new?cwd=${encodeURIComponent(main)}`);
  await expect(composer).toHaveValue('');
  const draftId = new URL(page.url()).pathname;
  await composer.fill('Move A to B');
  const model = page.getByLabel('Select the model', { exact: true }); await model.focus();
  const options = page.locator('#model-suggestions option'); await expect.poll(() => options.count()).toBeGreaterThan(0);
  const chosen = await options.first().getAttribute('value'); expect(chosen).toBeTruthy(); await model.fill(chosen!);
  await page.getByRole('combobox', { name: 'Thinking level', exact: true }).selectOption('medium');
  await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'handoff.png', mimeType: 'image/png',
    buffer: Buffer.from(png.split(',')[1]!, 'base64') });
  const image = page.getByRole('img', { name: 'handoff.png' }); await expect(image).toBeVisible(); const src = await image.getAttribute('src');
  await page.getByRole('button', { name: 'Choose checkout for this draft' }).click();
  const picker = page.getByRole('combobox', { name: 'Git worktree', exact: true }); await expect(picker).toBeFocused();
  await expect(picker.locator('option').filter({ hasText: 'vanishing-draft-target' })).toHaveCount(1);
  await rm(vanished, { recursive: true }); const prior = page.url();
  const refused = page.waitForResponse(r => r.url().endsWith('/api/workspaces/validate') && r.request().postDataJSON().cwd === vanished);
  await picker.selectOption(vanished); expect((await refused).status()).toBe(404);
  await expect(page.locator('.workspace-selector').getByRole('alert')).toHaveText('The workspace path was not found.');
  await expect(page).toHaveURL(prior);
  await expect(composer).toHaveValue('Move A to B'); await expect(image).toHaveAttribute('src', src!);
  await picker.selectOption(linked);
  await expect(page).toHaveURL(`${base}${draftId}?cwd=${encodeURIComponent(linked)}`);
  await expect(composer).toHaveValue('Move A to B'); await expect(image).toHaveAttribute('src', src!);
  await expect(model).toHaveValue(chosen!);
  await expect(page.getByRole('combobox', { name: 'Thinking level', exact: true })).toHaveValue('medium');
  await page.goto(parked); await expect(composer).toHaveValue('Already parked in B'); await expect(image).toHaveCount(0);
  expect(await (await page.request.get(`${base}/api/sessions/${saved.id}`)).json()).toMatchObject({ cwd: main, messages: [] });
  expect(writes).toEqual([]);
});

// These multi-page journeys need more than the default 200 reads in one real server window.
const longJourneyTest = test.extend({ protectedReadReserve: 290 });
longJourneyTest('parallel worktrees: reopening B and stopping its run keeps A streaming and its draft intact', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const main = await checkoutRoot(page), aCwd = `${main}-feature-a`, linked = `${main}-feature-b`;
  const mainHead = execFileSync('git', ['-C', main, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  const mainWorkspace = await page.request.post(`${base}/api/workspaces/validate`, { data: { cwd: main } });
  expect(mainWorkspace.status()).toBe(200);
  const projectId = (await mainWorkspace.json()).git.projectId;
  expect(projectId).toBeTruthy();
  for (const [dir, branch] of [[aCwd, 'feature/a'], [linked, 'feature/b']]) {
    const created = await page.request.post(`${base}/api/workspaces/worktrees`, { data: {
      cwd: main, path: dir, branch, createBranch: true, startPoint: 'main',
    } });
    expect(created.status(), await created.text()).toBe(201);
    expect(await created.json()).toMatchObject({ cwd: dir, git: { branch } });
    const trusted = await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: dir, confirm: true } });
    expect(trusted.status()).toBe(200);
    expect(await trusted.json()).toMatchObject({ operationTrusted: true });
    const validated = await page.request.post(`${base}/api/workspaces/validate`, { data: { cwd: dir } });
    expect(validated.status()).toBe(200);
    expect(await validated.json()).toMatchObject({ cwd: dir, git: { projectId, branch } });
  }
  for (const [dir, text] of [[aCwd, 'Exact source A — été'], [linked, 'Exact source B — hiver']]) {
    await writeFile(path.join(dir, 'checkout-probe.txt'), text);
    execFileSync('git', ['-C', dir, 'add', '--', 'checkout-probe.txt']);
    execFileSync('git', ['-C', dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Exact source fixture']);
  }
  const manager = await getSessionManager();
  const a = await manager.create({ cwd: aCwd, title: 'Parallel A', model: 'reading-model', providerConfig: { type: 'reading-upstream' } });
  await manager.addMessage(a.id, { role: 'user', content: 'Keep this inherited context.' });
  const link = '[Read checkout source](file:checkout-probe.txt)';
  await manager.addMessage(a.id, { role: 'assistant', content: `Previously billed answer.\n\n${link}`, usage: { totalTokens: 77 } });
  const b = await create(page, 'Parallel B', linked), observer = await create(page, 'Observe A settling', aCwd);
  await manager.addMessage(b.id, { role: 'assistant', content: link });
  const needle = `Older checkout reference ${b.id}`;
  const oldDate = new Date('2025-01-02T03:04:05Z');
  const older = await manager.create({ cwd: linked, title: 'Older B review', createdAt: oldDate, updatedAt: oldDate,
    messages: Array.from({ length: 84 }, (_, i) => ({
      id: `checkout-history-${i}`, role: i % 2 ? 'assistant' : 'user',
      content: i === 0 ? needle : `Earlier review entry ${i}`, timestamp: oldDate,
    })) });
  const anchor = older.messages[0]!.id;
  const olderJournal = path.join(root, 'data', 'sessions', `${older.id}.jsonl`);
  const olderBytes = await readFile(olderJournal);
  const organisation = async () => {
    const reply = await page.request.get(`${base}/api/sessions/ui-state`);
    expect(reply.status()).toBe(200);
    return reply.json();
  };
  const beforeArchive = await organisation();
  const archive = await page.request.post(`${base}/api/sessions/ui-state`, { data: {
    revision: beforeArchive.revision, change: { kind: 'families', ids: [older.id], archived: true },
  } });
  expect(archive.status(), await archive.text()).toBe(200);
  const archived = (await archive.json()).state.families;
  expect(archived).toEqual([...beforeArchive.families, { id: older.id, pinned: false, archived: true, archivedAt: expect.any(Number) }]);
  const otherCwd = await checkoutRoot(page);
  const otherWorkspace = await page.request.post(`${base}/api/workspaces/validate`, { data: { cwd: otherCwd } });
  expect(otherWorkspace.status()).toBe(200);
  const otherProject = (await otherWorkspace.json()).git.projectId;
  expect(otherProject).toBeTruthy();
  expect(otherProject).not.toBe(projectId);
  const other = await create(page, 'Independent project review', otherCwd);
  await manager.addMessage(other.id, { role: 'user', content: 'History in the independent project only.' });
  const sideKey = `parallel-side-${a.id}`;
  const childKey = `parallel-child-${a.id}`;
  const runIds = new Map<string, string>();
  let terminalId: string | undefined;
  const dock = page.getByRole('region', { name: 'Terminal', exact: true });
  const listTerminals = async (dir: string) => {
    const reply = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(dir)}`);
    expect(reply.status()).toBe(200);
    return reply.json();
  };
  const readSource = async (view: Page, dir: string, text: string) => {
    const requested = view.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/api/files/content' && url.searchParams.get('path') === 'checkout-probe.txt';
    });
    await view.getByRole('log').getByRole('link', { name: 'Read checkout source', exact: true }).click();
    const reply = await requested;
    expect(new URL(reply.url()).searchParams.get('cwd')).toBe(dir);
    expect(reply.status()).toBe(200);
    const reader = view.locator('.workspace-panel.viewer-open');
    await expect(reader.getByRole('tab', { name: 'checkout-probe.txt', exact: true, selected: true })).toBeVisible();
    await expect(reader.getByText(text, { exact: true })).toBeInViewport();
  };
  try {
    for (const [session, dir] of [[a, aCwd], [b, linked]] as const) {
      const run = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: session.id, cwd: dir,
        provider: 'reading-upstream', model: 'reading-model', input: `model:${session.id}`, maxRetries: 0 } });
      expect(run.status(), await run.text()).toBe(202);
      runIds.set(session.id, (await run.json()).run.id);
      await expect.poll(() => calls.get(session.id)).toBe(1);
    }
    const busy = await page.request.delete(`${base}/api/workspaces/worktrees`, { data: { cwd: aCwd, path: linked, confirm: true, force: true } });
    expect(busy.status()).toBe(409); expect(await busy.json()).toMatchObject({ code: 'worktree-occupied' });
    await page.goto(`${base}/chat/${a.id}?cwd=${encodeURIComponent(aCwd)}`);
    await expect(page.getByRole('log')).toContainText('Live reading prefix.');
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await draft.fill('Follow up in A only');
    await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'parallel-draft.png', mimeType: 'image/png',
      buffer: Buffer.from(png.split(',')[1]!, 'base64') });
    const attachment = page.locator('.attachment-previews img'); await expect(attachment).toHaveAttribute('src', png);
    const created = await page.request.post(`${base}/api/sessions/${a.id}/side-chats`, { data: {} });
    expect(created.status(), await created.text()).toBe(201); const side = await created.json();
    await page.getByRole('button', { name: 'Side chats', exact: true }).click();
    const pane = page.getByRole('complementary', { name: 'Side chats' });
    await expect(pane.getByRole('log')).toContainText('Previously billed answer.');
    await pane.getByRole('textbox', { name: 'Side chat message' }).fill(`readcheckout:${sideKey}`);
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(pane.getByRole('log')).toContainText('Live reading prefix.');
    const sideState = await state(page, side.id);
    expect(sideState.run).toMatchObject({ cwd: aCwd, phase: 'streaming' });
    const toolResults = sideState.session.messages.filter(message => message.role === 'tool');
    expect(toolResults).toEqual([expect.objectContaining({ name: 'read', toolCallId: 'side-read-call' })]);
    const result = toolResults[0]!.content;
    expect(result).toContain('Exact source A — été');
    expect(result).not.toContain('Exact source B — hiver');
    const wire = JSON.parse(promptBodies.get(sideKey)!);
    expect(wire.messages.filter((message: { role: string }) => message.role === 'tool')).toEqual([
      expect.objectContaining({ tool_call_id: 'side-read-call', content: result }),
    ]);
    expect((await state(page, a.id)).run).toMatchObject({ id: runIds.get(a.id), phase: 'streaming', cwd: aCwd });
    expect((await state(page, b.id)).run).toMatchObject({ id: runIds.get(b.id), phase: 'streaming', cwd: linked });
    await gate(`${sideKey}-finish`);
    await expect(pane.getByRole('log')).toContainText('Canonical reading complete.');
    expect(promptBodies.get(sideKey)).toContain('Previously billed answer.');
    const sideOutput = pane.locator('article[data-message-role="tool"]').filter({ hasText: 'Exact source A — été' });
    await expect(sideOutput).toBeInViewport();
    await expect(sideOutput).not.toContainText('Exact source B — hiver');
    await page.screenshot({ path: testInfo.outputPath('parallel-side-checkout-read.png'), animations: 'disabled', caret: 'hide' });
    // Streamed text can be visible before the side turn commits its usage.
    await expect.poll(async () => (await state(page, side.id)).run?.phase).toBe('completed');
    for (const [id, usage] of [[side.id, 6], [a.id, 77]] as const) {
      const info = await page.request.get(`${base}/api/sessions/${id}/info`);
      expect(info.status(), await info.text()).toBe(200); expect((await info.json()).usage.totalTokens).toBe(usage);
    }
    await pane.getByRole('button', { name: 'Close side chat panel' }).click();
    const launching = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Open workspace terminal', exact: true }).click();
    const launched = await launching;
    expect(launched.status()).toBe(201);
    const terminal = await launched.json();
    terminalId = terminal.id;
    expect(terminal).toMatchObject({ cwd: aCwd, status: 'running' });
    await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
    const xterm = await dock.locator('.xterm').elementHandle();
    await readSource(page, aCwd, 'Exact source A — été');
    await expect(draft).toBeInViewport();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath('parallel-a-files-terminal.png'), animations: 'disabled', caret: 'hide' });
    const reader = page.locator('.workspace-panel.viewer-open');
    const source = reader.getByText('Exact source A — été', { exact: true });
    const strip = reader.getByRole('tablist', { name: 'Workspace tabs', exact: true });
    const fileTab = strip.getByRole('tab', { name: 'checkout-probe.txt', exact: true });
    const terminalTab = strip.getByRole('tab', { name: 'Terminal 1', exact: true });
    await expect(fileTab).toHaveAttribute('aria-selected', 'true');
    await expect(terminalTab).toBeVisible();
    const childTask = `history:${childKey}`;
    await gate(`${childKey}-finish`);
    const startedChild = await page.request.post(`${base}/api/subagents/runs`, { data: {
      parentSessionId: a.id, profileId: 'general', task: childTask, provider: 'reading-upstream', background: true,
    } });
    expect(startedChild.status(), await startedChild.text()).toBe(202);
    const child = await startedChild.json();
    const childState = () => page.request.get(`${base}/api/subagents/runs/${child.id}`).then(response => response.json());
    await expect.poll(async () => (await childState()).status).toBe('completed');
    expect((await state(page, child.childSessionId)).session).toMatchObject({ cwd: aCwd, parentId: a.id });
    const childReads: Array<Record<string, string>> = [], childWrites: string[] = [];
    const childLease = `/api/agent/sessions/${child.childSessionId}/lease`;
    const observeChild = (request: import('@playwright/test').Request) => {
      const { pathname, searchParams } = new URL(request.url());
      if (pathname === `/api/sessions/${child.childSessionId}/messages`) childReads.push(Object.fromEntries(searchParams));
      if (request.method() === 'POST' && (pathname === childLease || pathname === '/api/subagents/runs' || pathname === '/api/agent/runs'
        || pathname === '/api/sessions' || /^\/api\/agent\/runs\/[^/]+\/stop$/.test(pathname))) childWrites.push(pathname);
      if (request.method() === 'POST' && pathname === '/api/sessions/ui-state/read'
        && request.postDataJSON().sessionId === child.childSessionId) childWrites.push(pathname);
    };
    page.on('request', observeChild);
    try {
      const address = page.url(), family = page.locator('.subagent-toggle');
      await family.press('Enter');
      await page.getByRole('button', { name: 'View in panel', exact: true }).press('Enter');
      const childPane = page.getByRole('complementary', { name: 'Child agent history', exact: true });
      await expect(childPane.getByRole('log')).toContainText('Canonical reading complete.');
      await expect(childPane.getByRole('log')).toContainText(childTask);
      await expect(childPane.getByRole('textbox')).toHaveCount(0);
      await expect(childPane.getByRole('link', { name: 'Open details', exact: true }))
        .toHaveAttribute('href', `/chat/${child.childSessionId}?cwd=${encodeURIComponent(aCwd)}`);
      await expect(page).toHaveURL(address);
      await expect(draft).toHaveValue('Follow up in A only');
      await expect(draft).toBeInViewport();
      await expect(attachment).toHaveAttribute('src', png);
      const childTab = strip.getByRole('tab', { name: new RegExp(childKey) });
      await expect(childTab).toHaveAttribute('aria-selected', 'true');
      await expect(childTab).toBeInViewport();
      await expect(source).toBeHidden();
      const childLog = childPane.getByRole('log');
      const logBox = (await childLog.boundingBox())!;
      expect(logBox.height).toBeGreaterThanOrEqual(64);
      expect(logBox.y + logBox.height).toBeLessThanOrEqual((await reader.boundingBox())!.y + (await reader.boundingBox())!.height);
      await expect(dock).toHaveCount(0);
      await page.mouse.move(logBox.x + logBox.width / 2, logBox.y + logBox.height / 2);
      await page.mouse.wheel(0, logBox.height);
      await expect(childLog.getByText('Live reading prefix. Canonical reading complete.', { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(childPane.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('parallel-a-child-preview.png'), animations: 'disabled', caret: 'hide' });
      const maximize = reader.getByRole('button', { name: 'Maximize workspace pane', exact: true });
      const transcript = await childLog.elementHandle();
      await expect(maximize).toBeVisible();
      await maximize.press('Enter');
      await expect(reader).toHaveClass(/viewer-expanded/);
      await expect(childTab).toHaveAttribute('aria-selected', 'true');
      await expect(childLog.getByText('Live reading prefix. Canonical reading complete.', { exact: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('parallel-a-child-maximized.png'), animations: 'disabled', caret: 'hide' });
      await page.keyboard.press('Escape');
      await expect(maximize).toBeFocused();
      expect(await transcript?.evaluate(element => element.isConnected)).toBe(true);
      for (const width of [820, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(childTab).toHaveAttribute('aria-selected', 'true');
        await expect(childPane.getByRole('link', { name: 'Open details', exact: true })).toBeInViewport({ ratio: 1 });
      }
      await fileTab.press('Enter');
      await expect(fileTab).toHaveAttribute('aria-selected', 'true');
      await expect(source).toBeInViewport();
      await terminalTab.press('Enter');
      await expect(dock).toBeVisible();
      expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
      await childTab.press('Enter');
      await expect(childTab).toHaveAttribute('aria-selected', 'true');
      await childPane.getByRole('button', { name: 'Close', exact: true }).press('Escape');
      await expect(childPane).toHaveCount(0);
      await expect(fileTab).toBeFocused();
      await expect(source).toBeInViewport();
      await expect(page).toHaveURL(address);
      expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
      expect(childReads).toEqual([{ limit: '80', expectedCwd: aCwd, expectedParentId: a.id }]);
      expect(childWrites).toEqual([]);

      await family.press('Enter');
      await page.getByRole('button', { name: 'View in panel', exact: true }).press('Enter');
      const details = childPane.getByRole('link', { name: 'Open details', exact: true });
      const childPath = `/chat/${child.childSessionId}?cwd=${encodeURIComponent(aCwd)}`;
      await expect(details).toHaveAttribute('href', childPath);
      expect(childWrites).toEqual([]);
      const leased = page.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === childLease);
      await details.press('Enter');
      await expect(page).toHaveURL(base + childPath);
      expect((await leased).ok()).toBe(true);
      await expect(childPane).toHaveCount(0);
      await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
      await expect(draft).toHaveValue('');
      await expect(attachment).toHaveCount(0);
      await expect(page.locator('.workspace-panel.viewer-open')).toHaveCount(0);
      expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
      const parent = page.getByRole('button', { name: 'Back to parent agent', exact: true });
      await expect(parent).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('parallel-a-child-details.png'), animations: 'disabled', caret: 'hide' });
      await parent.press('Enter');
      await expect(page).toHaveURL(address);
      await expect(draft).toHaveValue('Follow up in A only');
      await expect(attachment).toHaveAttribute('src', png);
      await readSource(page, aCwd, 'Exact source A — été');
      await page.screenshot({ path: testInfo.outputPath('parallel-a-parent-return.png'), animations: 'disabled', caret: 'hide' });
      expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
      expect(childWrites).toContain(childLease);
      expect(childWrites.filter(path => path !== childLease && path !== '/api/sessions/ui-state/read')).toEqual([]);
      for (const [member, dir] of [[a, aCwd], [b, linked]] as const) {
        expect((await state(page, member.id)).run).toMatchObject({ id: runIds.get(member.id), phase: 'streaming', cwd: dir });
      }
      expect((await state(page, side.id)).run.phase).toBe('completed');
      expect(await listTerminals(aCwd)).toEqual([expect.objectContaining({ id: terminalId, cwd: aCwd, status: 'running' })]);
    } finally { page.off('request', observeChild); }
    const terminalWrites: string[] = [], stops: string[] = [];
    page.context().on('request', request => {
      const { pathname } = new URL(request.url());
      const method = request.method();
      if ((method === 'POST' && /^\/api\/terminals(?:\/[^/]+\/input)?$/.test(pathname))
        || (method === 'DELETE' && pathname.startsWith('/api/terminals/'))) terminalWrites.push(pathname);
      if (method === 'POST' && /^\/api\/agent\/runs\/[^/]+\/stop$/.test(pathname)) stops.push(pathname);
    });
    await openNavigation(page);
    const project = page.locator('.library-project').filter({ has: page.getByRole('link', { name: /Parallel A/ }) });
    const toggleForm = page.getByRole('button', { name: 'Create a worktree' }); await toggleForm.click();
    const confirmations: string[] = [];
    const confirm = async (dialog: import('@playwright/test').Dialog) => { confirmations.push(dialog.message()); if (confirmations.length === 1) await dialog.accept(); else await dialog.dismiss(); };
    page.on('dialog', confirm);
    try {
      await page.getByRole('button', { name: 'Delete: feature/b', exact: true }).click();
      await expect(page.getByRole('alert').filter({ hasText: 'Stop the active work in this checkout' })).toBeVisible(); expect(confirmations).toHaveLength(1);
    } finally { page.off('dialog', confirm); }
    await toggleForm.click();
    const branches = project.locator('.library-checkout > header small');
    await expect(branches).toHaveCount(2);
    await expect(branches.filter({ hasText: /^feature\/a$/ })).toHaveAttribute('title', aCwd);
    await expect(branches.filter({ hasText: /^feature\/b$/ })).toHaveAttribute('title', linked);
    const target = project.getByRole('link', { name: /Parallel B/ });
    await expect(target.getByRole('img', { name: 'Agent running' })).toBeVisible();
    await expect(target).toHaveAttribute('href', `/chat/${b.id}?cwd=${encodeURIComponent(linked)}`);
    const opened = page.context().waitForEvent('page'); await target.click({ modifiers: ['Control'] }); const tab = await opened;
    try {
      await expect(tab.getByRole('log')).toContainText('Live reading prefix.');
      await tab.setViewportSize({ width: 1280, height: 900 });
      await tab.emulateMedia({ colorScheme: 'light' });
      await tab.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
      await tab.reload(); await expect(tab.getByRole('log')).toContainText('Live reading prefix.');
      expect((await state(tab, b.id)).run).toMatchObject({ id: runIds.get(b.id), phase: 'streaming', cwd: linked });
      await expect(tab.getByRole('textbox', { name: 'Zone de rédaction', exact: true })).toHaveValue('');
      await expect(tab.locator('.attachment-previews img')).toHaveCount(0);
      await readSource(tab, linked, 'Exact source B — hiver');
      await expect(tab.getByRole('region', { name: 'Terminal', exact: true })).toHaveCount(0);
      expect(await listTerminals(linked)).toEqual([]);
      await expect(tab.locator('html')).toHaveAttribute('data-theme', 'light');
      await tab.screenshot({ path: testInfo.outputPath('parallel-b-own-source.png'), animations: 'disabled', caret: 'hide' });
      const bRoute = tab.url();
      const sidebar = tab.locator('.sidebar');
      const olderRow = sidebar.locator(`.sidebar-nav a.session-main[href="/chat/${older.id}?cwd=${encodeURIComponent(linked)}"]`);
      await expect(sidebar.locator('.sidebar-nav a.session-main[aria-current="page"]')).toContainText('Parallel B');
      await expect(olderRow).toHaveCount(0);
      const organise = sidebar.locator('.sidebar-organisation > summary');
      await organise.click();
      const archives = sidebar.getByRole('button', { name: 'Archives', exact: true });
      await expect(archives).toHaveAttribute('aria-pressed', 'false');
      await archives.click();
      await expect(archives).toHaveAttribute('aria-pressed', 'true');
      await olderRow.scrollIntoViewIfNeeded();
      await expect(olderRow).toBeInViewport({ ratio: 1 });
      await expect(olderRow.getByLabel('Archivée', { exact: true })).toBeVisible();
      await tab.screenshot({ path: testInfo.outputPath('parallel-b-archived-row.png'), animations: 'disabled', caret: 'hide' });
      const projects = sidebar.getByRole('button', { name: 'Projets', exact: true });
      await projects.click();
      await expect(projects).toHaveAttribute('aria-pressed', 'true');
      await expect(olderRow).toHaveCount(0);
      await organise.click();
      const reads: Array<Record<string, string>> = [], detourDispatches: string[] = [];
      tab.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname === `/api/sessions/${older.id}/messages`) reads.push(Object.fromEntries(url.searchParams));
        if (request.method() === 'POST' && ['/api/sessions', '/api/agent/runs', '/api/subagents/runs', '/api/sessions/ui-state'].includes(url.pathname)) detourDispatches.push(url.pathname);
      });
      await tab.getByRole('button', { name: 'Rechercher dans les conversations', exact: true }).click();
      const search = tab.getByRole('searchbox', { name: 'Rechercher dans les conversations', exact: true });
      await search.fill(`"${needle}"`);
      const hit = tab.locator('.search-results .session-search-link');
      await expect(hit).toHaveCount(1);
      const target = `/chat/${older.id}?cwd=${encodeURIComponent(linked)}#${encodeURIComponent(anchor)}`;
      await expect(hit).toHaveAttribute('href', target);
      await expect(hit).toContainText('Older B review');
      await tab.screenshot({ path: testInfo.outputPath('parallel-b-older-search.png'), animations: 'disabled', caret: 'hide' });
      await hit.click();
      await expect(tab).toHaveURL(base + target);
      const historicEntry = tab.getByRole('log').locator(`article[id="${anchor}"]`);
      await expect(historicEntry.getByText(needle, { exact: true })).toBeVisible();
      await expect(historicEntry).toBeInViewport();
      expect(reads).toEqual([{ limit: '80', around: anchor }]);
      await tab.screenshot({ path: testInfo.outputPath('parallel-b-older-anchor.png'), animations: 'disabled', caret: 'hide' });
      await tab.goBack();
      await expect(tab).toHaveURL(bRoute);
      await expect(tab.getByRole('log')).toContainText('Live reading prefix.');
      expect((await state(tab, b.id)).run).toMatchObject({ id: runIds.get(b.id), phase: 'streaming', cwd: linked });
      expect((await state(tab, older.id)).run).toBeFalsy();
      await search.press('Escape');
      await expect(search).toHaveValue('');
      const foreignGroup = tab.getByRole('button', { name: path.basename(otherCwd), exact: true });
      await expect(foreignGroup).toHaveAttribute('aria-expanded', 'false');
      await foreignGroup.click();
      const foreign = tab.locator('.library-project').getByRole('link', { name: /Independent project review/ });
      const foreignPath = `/chat/${other.id}?cwd=${encodeURIComponent(otherCwd)}`;
      await expect(foreign).toHaveAttribute('href', foreignPath);
      await foreign.click();
      await expect(tab).toHaveURL(base + foreignPath);
      await expect(tab.getByRole('log')).toContainText('History in the independent project only.');
      await expect(tab.getByRole('log')).not.toContainText('Live reading prefix.');
      await expect(tab.getByRole('textbox', { name: 'Zone de rédaction', exact: true })).toHaveValue('');
      await expect(tab.locator('.attachment-previews img')).toHaveCount(0);
      await expect(tab.locator('.workspace-panel.viewer-open')).toHaveCount(0);
      await expect(tab.getByRole('region', { name: 'Terminal', exact: true })).toHaveCount(0);
      await expect(tab.getByRole('button', { name: 'Arrêter le modèle', exact: true })).toHaveCount(0);
      expect(await listTerminals(otherCwd)).toEqual([]);
      expect((await state(tab, other.id)).run).toBeFalsy();
      await tab.screenshot({ path: testInfo.outputPath('parallel-independent-project.png'), animations: 'disabled', caret: 'hide' });
      await tab.goBack();
      await expect(tab).toHaveURL(bRoute);
      await expect(tab.getByRole('log')).toContainText('Live reading prefix.');
      await expect(tab.getByRole('log')).not.toContainText('History in the independent project only.');
      expect((await state(tab, b.id)).run).toMatchObject({ id: runIds.get(b.id), phase: 'streaming', cwd: linked });
      expect(detourDispatches).toEqual([]);
      await tab.getByRole('button', { name: 'Arrêter le modèle', exact: true }).click();
      await expect.poll(async () => (await state(page, b.id)).run.phase).toBe('stopped');
    } finally { await tab.close(); }
    expect((await organisation()).families).toEqual(archived);
    expect(await readFile(olderJournal)).toEqual(olderBytes);
    await expect(draft).toHaveValue('Follow up in A only');
    expect((await state(page, a.id)).run.phase).toBe('streaming');
    await expect(page.locator('.workspace-panel.viewer-open').getByText('Exact source A — été', { exact: true })).toBeInViewport();
    expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
    expect(await listTerminals(aCwd)).toEqual([expect.objectContaining({ id: terminalId, cwd: aCwd, status: 'running' })]);
    await expect(attachment).toHaveAttribute('src', png);
    expect(stops).toEqual([`/api/agent/runs/${runIds.get(b.id)}/stop`]);
    expect(terminalWrites).toEqual([]);
    const dirty = path.join(linked, 'checkout-probe.txt');
    await writeFile(dirty, 'Unsaved source B only');
    const deletions: Array<{ status: number; body: unknown }> = [];
    await toggleForm.click();
    const removeB = page.getByRole('button', { name: 'Delete: feature/b', exact: true });
    const removeWithConsent = async (force: boolean) => {
      const messages: string[] = [];
      const consent = async (dialog: import('@playwright/test').Dialog) => {
        messages.push(dialog.message());
        if (messages.length === 1 || force) await dialog.accept(); else await dialog.dismiss();
      };
      const removal = (response: import('@playwright/test').Response, forced: boolean) => response.request().method() === 'DELETE'
        && new URL(response.url()).pathname === '/api/workspaces/worktrees'
        && response.request().postDataJSON().force === forced;
      page.on('dialog', consent);
      try {
        const initial = page.waitForResponse(response => removal(response, false));
        const confirmed = force ? page.waitForResponse(response => removal(response, true)) : undefined;
        await removeB.click();
        const refused = await initial;
        expect(await refused.json()).toMatchObject({ code: 'force-required' });
        deletions.push({ status: refused.status(), body: refused.request().postDataJSON() });
        await expect.poll(() => messages).toEqual([
          `Remove worktree ${linked}? Uncommitted changes can be lost.`,
          `Git reports local changes in ${linked}. Force removal and permanently discard them?`,
        ]);
        if (confirmed) {
          const response = await confirmed;
          deletions.push({ status: response.status(), body: response.request().postDataJSON() });
        }
      } finally { page.off('dialog', consent); }
    };
    await removeWithConsent(false);
    expect(await readFile(dirty, 'utf8')).toBe('Unsaved source B only');
    await expect(removeB).toBeVisible();
    await removeWithConsent(true);
    const removalBody = { cwd: aCwd, path: linked, confirm: true };
    expect(deletions).toEqual([
      { status: 409, body: { ...removalBody, force: false } },
      { status: 409, body: { ...removalBody, force: false } },
      { status: 200, body: { ...removalBody, force: true } },
    ]);
    await expect(removeB).toHaveCount(0);
    await toggleForm.click();
    await expect(access(linked)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(execFileSync('git', ['-C', main, 'show', 'feature/b:checkout-probe.txt'], { encoding: 'utf8' })).toBe('Exact source B — hiver');
    expect(execFileSync('git', ['-C', main, 'rev-parse', 'HEAD'], { encoding: 'utf8' })).toBe(mainHead);
    expect(execFileSync('git', ['-C', main, 'status', '--porcelain'], { encoding: 'utf8' })).toBe('');
    await writeFile(testInfo.outputPath('force-removal.json'), JSON.stringify(deletions, null, 2));

    const history = await page.context().newPage();
    const bAddress = `${base}/chat/${b.id}?cwd=${encodeURIComponent(linked)}`;
    const journal = path.join(root, 'data', 'sessions', `${b.id}.jsonl`);
    const sourceBytes = await readFile(journal);
    try {
      await history.setViewportSize({ width: 390, height: 844 });
      await history.emulateMedia({ colorScheme: 'light' });
      await history.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
      await history.goto(bAddress);
      await expect(history.locator('main')).toContainText(`model:${b.id}`);
      await expect(history.getByRole('textbox', { name: 'Zone de rédaction', exact: true })).toHaveCount(0);
      await history.getByRole('button', { name: 'Copier dans un autre répertoire', exact: true }).click();
      const field = history.getByLabel('Répertoire de destination');
      await expect(field).toBeFocused();
      const destination = await mkdtemp(path.join(root, 'parallel-recovery-'));
      await field.fill(destination);
      await history.screenshot({ path: testInfo.outputPath('parallel-b-read-only-recovery.png'), animations: 'disabled', caret: 'hide' });
      const recovering = history.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === `/api/sessions/${b.id}/recover`);
      await history.getByRole('button', { name: 'Créer une copie indépendante', exact: true }).click();
      const recovered = await recovering;
      expect(recovered.status()).toBe(201);
      expect(recovered.request().postDataJSON()).toEqual({ expectedCwd: linked, destinationCwd: destination, confirm: true });
      const copy = history.getByRole('link', { name: 'Ouvrir la conversation récupérée', exact: true });
      await expect(copy).toBeFocused();
      const copyAddress = new URL((await copy.getAttribute('href'))!, base);
      const copyId = copyAddress.pathname.split('/').pop()!;
      expect(copyId).not.toBe(b.id);
      expect(copyAddress.searchParams.get('cwd')).toBe(destination);
      expect(await recovered.json()).toMatchObject({ id: copyId, cwd: destination });
      const saved = await history.request.get(`${base}/api/sessions/${copyId}`);
      expect(saved.status()).toBe(200);
      expect(await saved.json()).toMatchObject({ cwd: destination, metadata: { recoveredFromSessionId: b.id },
        messages: expect.arrayContaining([expect.objectContaining({ role: 'user', content: `model:${b.id}` })]) });
      expect((await state(history, copyId)).run).toBeFalsy();
      expect(await readFile(journal)).toEqual(sourceBytes);
      await expect(history).toHaveURL(bAddress);
      await history.screenshot({ path: testInfo.outputPath('parallel-b-recovery-ready.png'), animations: 'disabled', caret: 'hide' });
      await copy.click();
      await expect(history).toHaveURL(copyAddress.href);
      expect((await state(history, copyId)).run).toBeFalsy();
      expect(calls.has(copyId)).toBe(false);
      await expect(access(linked)).rejects.toMatchObject({ code: 'ENOENT' });
      const destinationScope = await history.request.post(`${base}/api/workspaces/validate`, { data: { cwd: destination } });
      expect(destinationScope.status()).toBe(200);
      expect(await destinationScope.json()).toMatchObject({ cwd: destination, operationTrusted: false });
      expect(await listTerminals(destination)).toEqual([]);
    } finally { await history.close(); }
    expect((await state(page, a.id)).run).toMatchObject({ id: runIds.get(a.id), phase: 'streaming', cwd: aCwd });
    expect(await listTerminals(aCwd)).toEqual([expect.objectContaining({ id: terminalId, cwd: aCwd, status: 'running' })]);
    expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
    await expect(draft).toHaveValue('Follow up in A only');
    await expect(attachment).toHaveAttribute('src', png);
    expect(stops).toEqual([`/api/agent/runs/${runIds.get(b.id)}/stop`]);
    expect(terminalWrites).toEqual([]);
    await page.getByRole('button', { name: 'Create a worktree' }).click();
    const branch = page.getByPlaceholder('Branch name'), destination = page.getByPlaceholder('Destination path');
    const suggest = page.getByRole('button', { name: 'Suggest a destination' });
    await mkdir(`${aCwd}-review-taken`); await branch.fill('review/taken'); await suggest.click();
    await expect(page.locator('.worktree-form')).toContainText('No unused sibling destination');
    await expect(destination).toHaveValue('');
    await branch.fill('review/next'); await suggest.click();
    await expect(destination).toHaveValue(`${aCwd}-review-next`);
    await expect(access(`${aCwd}-review-next`)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(draft).toHaveValue('Follow up in A only');
    await page.getByRole('button', { name: 'Create worktree', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Use without trusting' }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get('cwd')).toBe(`${aCwd}-review-next`);
    expect((await state(page, a.id)).run).toMatchObject({ id: runIds.get(a.id), phase: 'streaming', cwd: aCwd });
    expect((await state(page, b.id)).run).toMatchObject({ phase: 'stopped', cwd: linked });
    // Observe settlement before returning to A; the draft and attachment are
    // checked on that return and again after the deliberate reload below.
    await page.goto(`${base}/chat/${observer.id}?cwd=${encodeURIComponent(aCwd)}`);
    await openNavigation(page); await draft.fill('Unchanged while A settles');
    const sourceRow = page.getByRole('link', { name: /Parallel A/ });
    await expect(sourceRow.getByRole('img', { name: 'Agent running' })).toBeVisible();
    const peerJournals = [journal, olderJournal, ...[side.id, child.childSessionId].map(id => path.join(root, 'data', 'sessions', `${id}.jsonl`))];
    const peerBytes = await Promise.all(peerJournals.map(file => readFile(file)));
    await gate(`${a.id}-finish`);
    const unread = sourceRow.getByRole('img', { name: 'Unread activity' }); await expect(unread).toBeVisible();
    await expect(draft).toHaveValue('Unchanged while A settles');
    await sourceRow.click();
    const reply = page.getByRole('log').getByText('Live reading prefix. Canonical reading complete.', { exact: true });
    await expect(reply).toHaveCount(1);
    // The restored reading position can precede the reply that arrived while away.
    const latest = page.getByRole('button', { name: 'Back to bottom', exact: true });
    if (await latest.isVisible()) await latest.click();
    await expect(reply).toBeInViewport();
    await expect(unread).toHaveCount(0); await expect(draft).toHaveValue('Follow up in A only');
    await expect(attachment).toHaveAttribute('src', png);
    await page.reload();
    await expect(page).toHaveURL(`${base}/chat/${a.id}?cwd=${encodeURIComponent(aCwd)}`);
    await openNavigation(page);
    await expect(sourceRow).toBeInViewport();
    await expect(sourceRow).toHaveAttribute('aria-current', 'page');
    await expect(reply).toHaveCount(1);
    await expect(reply).toBeInViewport();
    await expect(unread).toHaveCount(0);
    await expect(draft).toHaveValue('Follow up in A only');
    await expect(attachment).toHaveAttribute('src', png);
    const recoveredA = await state(page, a.id);
    expect(recoveredA.run).toMatchObject({ id: runIds.get(a.id), phase: 'completed', cwd: aCwd });
    expect(recoveredA.session.messages.map(message => message.content)).toEqual([
      'Keep this inherited context.', `Previously billed answer.\n\n${link}`, `model:${a.id}`, 'Live reading prefix. Canonical reading complete.',
    ]);
    expect(await Promise.all(peerJournals.map(file => readFile(file)))).toEqual(peerBytes);
    expect(stops).toEqual([`/api/agent/runs/${runIds.get(b.id)}/stop`]);
    expect([a.id, b.id, sideKey, childKey].map(key => calls.get(key))).toEqual([1, 1, 2, 1]);
    await page.screenshot({ path: testInfo.outputPath('parallel-a-settled-reload.png'), animations: 'disabled', caret: 'hide' });
  } finally {
    await Promise.all([a.id, b.id, sideKey, childKey].map(key => gate(`${key}-finish`)));
    if (terminalId) await page.request.delete(`${base}/api/terminals/${terminalId}`);
  }
});

test('removed checkout retains read-only history without rebinding the session', async ({ page }) => {
  const removed = await mkdtemp(path.join(root, 'disposable-checkout-'));
  expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: removed, confirm: true } })).ok()).toBe(true);
  // Seed the durable graph before this Server opens it; do not make a network write for each history row.
  const manager = new SessionManager({ store: new JsonlSessionStore(path.join(root, 'data', 'sessions')) });
  const { id } = await manager.create({ cwd: removed, title: 'Removed checkout', model: 'reading-model', thinking: 'off',
    providerConfig: { type: 'reading-upstream' }, toolPreset: 'full', messages: Array.from({ length: 85 }, (_, i) => ({
    id: `removed-entry-${i}`, role: i % 2 ? 'assistant' : 'user', content: `Removed history entry #${i}.`, timestamp: new Date(1_730_000_000_000 + i),
  })) });
  await gate(`${id}-finish`);
  const run = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: id, cwd: removed,
    provider: 'reading-upstream', model: 'reading-model', input: `history:${id}` } });
  expect(run.status(), await run.text()).toBe(202);
  await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
  await rm(removed, { recursive: true });
  const address = `${base}/chat/${id}?cwd=${encodeURIComponent(removed)}`;
  await page.goto(address);
  await expect(page.locator('main')).toContainText('Canonical reading complete.');
  await expect(page.locator('main')).toContainText(removed);
  await expect(page.getByRole('textbox', { name: 'Message composer' })).toHaveCount(0);
  await expect(page.getByText('Removed history entry #0.', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Load earlier messages' }).click();
  await expect(page.getByText('Removed history entry #0.', { exact: true })).toBeVisible();
  await expect(page.locator('.messages-container article')).toHaveCount(7);
  await page.getByRole('button', { name: 'Latest messages' }).click();
  await expect(page.locator('main')).toContainText('Canonical reading complete.');
  await page.goto(`${address}#removed-entry-1`);
  const anchored = page.locator('.checkout-history article[aria-current="location"]');
  await expect(anchored).toContainText('Removed history entry #1.');
  await expect(anchored).toHaveCSS('border-inline-start-width', '3px');
  await expect(page.getByRole('textbox', { name: 'Message composer' })).toHaveCount(0);
  await expect(page).toHaveURL(`${address}#removed-entry-1`);
  await page.goto(`${address}#unavailable-entry`);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Conversation unavailable');
  await expect(page.locator('.messages-container article')).toHaveCount(0);
  await page.getByRole('button', { name: 'Latest messages' }).click(); await expect(page).toHaveURL(address);
  await expect(page.locator('main')).toContainText('Canonical reading complete.');
  const refused = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: id, cwd: removed,
    provider: 'reading-upstream', model: 'reading-model', input: `history:${id}` } });
  expect(refused.ok()).toBe(false); expect(calls.get(id)).toBe(1);
  expect(await (await page.request.get(`${base}/api/sessions/${id}`)).json()).toMatchObject({ cwd: removed });
  await expect(access(removed)).rejects.toMatchObject({ code: 'ENOENT' });
  const sourceBytes = await readFile(path.join(root, 'data', 'sessions', `${id}.jsonl`));
  const destination = await mkdtemp(path.join(root, 'recovery-target-'));
  const wrongRun = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: id, cwd, provider: 'reading-upstream',
    model: 'must-not-write', input: `history:${id}` } });
  expect(wrongRun.status()).toBe(409); expect(await readFile(path.join(root, 'data', 'sessions', `${id}.jsonl`))).toEqual(sourceBytes);
  expect((await page.request.get(`${base}/api/models`)).ok()).toBe(true);
  await page.getByRole('button', { name: 'Copy into another checkout' }).click();
  const field = page.getByLabel('Destination checkout'); await expect(field).toBeFocused();
  await field.fill(removed); await page.getByRole('button', { name: 'Create independent copy' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Copy unavailable' })).toBeVisible(); await expect(page).toHaveURL(address);
  await field.fill(root); await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await page.getByRole('button', { name: path.basename(destination), exact: true }).click();
  await page.getByRole('button', { name: 'Use this workspace', exact: true }).click();
  await expect(field).toBeFocused(); await expect(field).toHaveValue(destination);
  await page.getByRole('button', { name: 'Create independent copy' }).click();
  const copy = page.getByRole('link', { name: 'Open recovered conversation' }); await expect(copy).toBeVisible();
  const href = new URL((await copy.getAttribute('href'))!, base); expect(href.searchParams.get('cwd')).toBe(destination);
  const copyId = href.pathname.split('/').pop(); expect(copyId).not.toBe(id);
  const saved = await (await page.request.get(`${base}/api/sessions/${copyId}`)).json();
  expect(saved).toMatchObject({ cwd: destination, model: 'reading-model', thinking: 'off', metadata: { recoveredFromSessionId: id } });
  expect(saved.toolPreset).toBeUndefined(); expect(saved.parentId).toBeUndefined();
  expect(await readFile(path.join(root, 'data', 'sessions', `${id}.jsonl`))).toEqual(sourceBytes);
  await copy.click(); await expect(page).toHaveURL(href.href);
  await expect(page.locator('.chat-toolbar small').first()).toHaveText(destination);
  expect(calls.get(id)).toBe(1); expect(calls.has(copyId!)).toBe(false); await expect(access(removed)).rejects.toMatchObject({ code: 'ENOENT' });
});

async function namedSide(page: Page, parent: string, title: string) {
  const created = await page.request.post(`${base}/api/sessions/${parent}/side-chats`, { data: {} });
  expect(created.status(), await created.text()).toBe(201);
  const side = await created.json();
  expect((await page.request.patch(`${base}/api/sessions/${side.id}`, { data: { title } })).ok()).toBe(true);
  return side;
}

for (const [locale, theme, width] of [
  ['en', 'light', 1440], ['fr', 'dark', 1440], ['fr', 'light', 320], ['en', 'dark', 390],
] as const) test(`native Family side marker ${locale}/${width}`, async ({ page }, testInfo) => {
  const fr = locale === 'fr';
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ colorScheme: theme, forcedColors: 'active', reducedMotion: 'reduce' });
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
  }, { locale, theme });
  const parent = await create(page, 'Parent review');
  await (await getSessionManager()).addMessage(parent.id, { role: 'user', content: 'Shared parent note.' });
  const side = await namedSide(page, parent.id, 'Current side'), neighbor = await namedSide(page, parent.id, 'Other side');
  const mainAddress = `/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}`;
  const address = `${base}${mainAddress}&side=${encodeURIComponent(side.id)}`;
  await page.goto(address);
  const draft = page.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
  await draft.fill('Side draft — été');
  const mutations: string[] = [], neighborReads: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === `/api/agent/sessions/${neighbor.id}/state`) neighborReads.push(path);
    if (request.method() !== 'GET' && path.startsWith('/api/') && path !== '/api/sessions/ui-state/read') mutations.push(path);
  });
  const name = fr ? 'Famille de conversations' : 'Conversation family';
  const trigger = page.getByRole('button', { name: new RegExp(`^${name} ·`) });
  await trigger.press('Enter');
  const family = page.getByRole('complementary', { name, exact: true });
  const main = family.getByRole('link', { name: fr ? 'Conversation principale' : 'Main conversation', exact: true });
  const current = family.getByRole('link', { name: /^Current side/ });
  const other = family.getByRole('link', { name: 'Other side', exact: true });
  await expect(main).toHaveAttribute('aria-current', 'page');
  await expect(main).toHaveAttribute('href', mainAddress);
  await expect(current).toHaveAttribute('aria-current', 'true');
  await expect(current).toHaveAttribute('href', `${mainAddress}&side=${encodeURIComponent(side.id)}`);
  await expect(current).toContainText(fr ? 'Dans le panneau' : 'In panel');
  await expect(other).not.toHaveAttribute('aria-current');
  await page.keyboard.press('Tab');
  await expect(family.getByRole('button', { name: fr ? 'Nouveau chat latéral' : 'New side chat', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  const close = family.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
  await expect(close).toBeFocused();
  await expect(close).toHaveCSS('outline-style', 'solid');
  await expect(current).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('family-side-marker.png'), animations: 'disabled', caret: 'hide' });
  await expect(current).toHaveCSS('border-inline-start-width', '3px');
  for (const link of [main, other]) await expect(link).toHaveCSS('border-inline-start-width', '0px');
  await page.keyboard.press('Escape');
  await expect(family).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(draft).toHaveValue('Side draft — été');
  await expect(page).toHaveURL(address);
  expect(neighborReads).toEqual([]);
  expect(mutations).toEqual([]);
});

// Keep the two-tab journey separate from cross-checkout navigation: full
// document reloads consume the shared authenticated GET budget.
test('side draft survives a second tab closing and restoring its own side tabs', async ({ page }) => {
  const parent = await create(page);
  expect((await page.request.post(`${base}/api/sessions/${parent.id}/messages`, { data: { role: 'user', content: 'Parent entry' } })).status()).toBe(201);
  const first = await namedSide(page, parent.id, 'First detour');
  const second = await namedSide(page, parent.id, 'Second detour');
  const address = `${base}/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}`;
  await page.goto(address);
  await page.getByRole('button', { name: 'Side chats', exact: true }).click();
  await page.getByRole('button', { name: 'Second detour', exact: true }).click();
  const side = page.getByRole('textbox', { name: 'Side chat message' });
  await side.fill('Unsent side note');
  const peer = await page.context().newPage();
  try {
    await peer.goto(address);
    const peerToggle = peer.getByRole('button', { name: 'Side chats', exact: true });
    await expect(peerToggle).toHaveAttribute('aria-expanded', 'false'); await peerToggle.click();
    await peer.getByRole('button', { name: 'Second detour', exact: true }).click();
    await expect(peer.getByRole('textbox', { name: 'Side chat message' })).toHaveValue('');
    const close = peer.getByRole('button', { name: 'Close this side tab', exact: true });
    const remaining = peer.getByRole('button', { name: 'First detour', exact: true });
    const mutations: string[] = [];
    peer.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) mutations.push(request.method()); });
    await close.focus(); await peer.keyboard.press('Enter');
    await expect(remaining).toHaveAttribute('aria-pressed', 'true'); await expect(remaining).toBeFocused();
    await expect(peer.getByRole('button', { name: 'Second detour', exact: true })).toHaveCount(0);
    await expect(peer).toHaveURL(address); expect(mutations).toEqual([]);
    expect(await peer.evaluate(key => sessionStorage.getItem(`${key}:selected`), `aih-side-view:${JSON.stringify([cwd, parent.id])}`)).toBe(first.id);
    const linked = `${address}&side=${encodeURIComponent(second.id)}`;
    await peer.goto(linked);
    await expect(peer.getByRole('button', { name: 'Second detour', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await close.focus(); await peer.keyboard.press('Enter');
    const successor = `${address}&side=${encodeURIComponent(first.id)}`;
    await expect(peer).toHaveURL(successor); await expect(remaining).toBeFocused();
    await peer.reload(); await expect(remaining).toHaveAttribute('aria-pressed', 'true'); await expect(remaining).not.toBeFocused();
    await close.focus(); await peer.keyboard.press('Enter');
    await expect(peer).toHaveURL(address);
    await expect(peer.getByRole('button', { name: 'New side chat', exact: true })).toBeFocused();
    await expect(peer.getByRole('textbox', { name: 'Side chat message' })).toHaveCount(0);
    await expect(side).toHaveValue('Unsent side note');
  } finally { await peer.close(); }
});

longJourneyTest('side draft survives visiting another conversation and returning to the parent', async ({ page }, testInfo) => {
  const otherCwd = await mkdtemp(path.join(root, 'side-view-project-'));
  expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: otherCwd, confirm: true } })).ok()).toBe(true);
  const parent = await create(page), other = await create(page, 'Other parent', otherCwd);
  expect((await page.request.post(`${base}/api/sessions/${other.id}/messages`, { data: { role: 'user', content: 'Other parent entry' } })).status()).toBe(201);
  const otherCreated = await page.request.post(`${base}/api/sessions/${other.id}/side-chats`, { data: {} });
  expect(otherCreated.status()).toBe(201); const otherSide = await otherCreated.json();
  await gate(`${parent.id}-finish`);
  expect((await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: parent.id, cwd,
    provider: 'reading-upstream', model: 'reading-model', input: `history:${parent.id}` } })).status()).toBe(202);
  await expect.poll(async () => (await state(page, parent.id)).run.phase).toBe('completed');
  const first = await namedSide(page, parent.id, 'First detour');
  const second = await namedSide(page, parent.id, 'Second detour');
  const address = `${base}/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}`;
  await page.goto(address);
  const toggle = page.getByRole('button', { name: 'Side chats', exact: true });
  await toggle.click();
  const side = page.getByRole('textbox', { name: 'Side chat message' });
  const selected = page.getByRole('button', { name: 'Second detour', exact: true });
  await selected.click();
  await side.fill('Unsent side note');
  await page.getByRole('button', { name: 'First detour', exact: true }).click();
  await expect(side).toHaveValue('');
  await selected.click(); await expect(side).toHaveValue('Unsent side note');
  await page.goto(`${base}/chat/${other.id}?cwd=${encodeURIComponent(otherCwd)}`);
  await expect(page.getByRole('textbox', { name: 'Message composer' })).toHaveValue('');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false'); await toggle.click();
  await expect(side).toHaveValue(''); await side.fill('Only in the other project');
  await page.goBack();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await expect(side).toHaveValue('Unsent side note');
  await page.reload(); await expect(side).toHaveValue('Unsent side note');
  await page.getByRole('button', { name: 'Close side chat panel' }).click();
  await page.reload(); await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect((await page.request.delete(`${base}/api/sessions/${second.id}`)).ok()).toBe(true);
  await toggle.click(); await expect(selected).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'First detour', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(side).toHaveValue('');
  const entry = (await state(page, first.id)).session.messages[0]!.id;
  await page.goto(`${base}/chat/${first.id}?cwd=${encodeURIComponent(cwd)}#${encodeURIComponent(entry)}`);
  await expect(page).toHaveURL(`${address}&side=${encodeURIComponent(first.id)}&sideMessage=${encodeURIComponent(entry)}`);
  await expect(side).toHaveValue('');
  await page.getByRole('button', { name: 'Close side chat panel' }).click();
  const writes: string[] = [];
  page.on('request', r => { if (r.method() !== 'GET' && /\/(side-chats|runs|stop)$/.test(new URL(r.url()).pathname)) writes.push(r.url()); });
  await page.getByRole('button', { name: 'Conversation family · Child agents: 0' }).click();
  const family = page.getByRole('complementary', { name: 'Conversation family', exact: true });
  await expect(family.getByRole('link', { name: 'Main conversation' })).toHaveAttribute('href', `/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}`);
  const member = family.getByRole('link', { name: 'First detour' });
  await expect(member).toHaveAttribute('href', `/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}&side=${first.id}`);
  await member.press('Enter');
  await expect(family).toHaveCount(0); await expect(side).toBeVisible();
  await expect(page).toHaveURL(`${address}&side=${first.id}`); expect(writes).toEqual([]);
  await page.getByRole('button', { name: 'Conversation family · Child agents: 0' }).click();
  await expect(family.getByRole('link', { name: 'Main conversation' })).toHaveAttribute('aria-current', 'page');
  const inPanel = family.getByRole('link', { name: /First detour/ });
  await expect(inPanel).toHaveAttribute('aria-current', 'true');
  await expect(inPanel).toContainText('In panel');
  expect(writes).toEqual([]);
  const foreignReads: string[] = [];
  page.on('request', r => { if (new URL(r.url()).pathname === `/api/agent/sessions/${otherSide.id}/state`) foreignReads.push(r.url()); });
  const listed = page.waitForResponse(response => response.request().method() === 'GET'
    && new URL(response.url()).pathname === `/api/sessions/${parent.id}/side-chats`);
  await page.goto(`${address}&side=${otherSide.id}`); // A real side in another checkout is not this parent's member.
  expect((await listed).status()).toBe(200);
  const pane = page.getByRole('complementary', { name: 'Side chats', exact: true });
  await expect(pane).toContainText('This side conversation is no longer available.');
  await page.screenshot({ path: testInfo.outputPath('foreign-side-refused.png'), animations: 'disabled', caret: 'hide' });
  await expect(side).toHaveCount(0);
  await pane.getByRole('button', { name: 'First detour' }).click();
  await expect(page).toHaveURL(`${address}&side=${first.id}`); await expect(side).toHaveValue(''); expect(foreignReads).toEqual([]);
  await page.goto(`${base}/chat/${other.id}?cwd=${encodeURIComponent(otherCwd)}`);
  await expect(side).toHaveValue('Only in the other project');
  const remove = pane.getByRole('button', { name: 'Delete side chat', exact: true });
  await remove.focus();
  page.once('dialog', dialog => dialog.dismiss()); await page.keyboard.press('Enter');
  await expect(remove).toBeFocused(); await expect(side).toHaveValue('Only in the other project');
  const linkedOther = `${base}/chat/${other.id}?cwd=${encodeURIComponent(otherCwd)}&side=${otherSide.id}`;
  await page.goto(linkedOther); await expect(side).toHaveValue('Only in the other project');
  const deleted = page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/sessions/${otherSide.id}`);
  await remove.focus(); page.once('dialog', dialog => dialog.accept()); await page.keyboard.press('Enter');
  expect((await deleted).ok()).toBe(true);
  await expect(page).toHaveURL(linkedOther.split('&side=')[0]!);
  await expect(side).toHaveCount(0); await expect(pane.getByRole('button', { name: 'New side chat', exact: true })).toBeFocused();
  expect((await page.request.get(`${base}/api/sessions/${first.id}`)).ok()).toBe(true);
  await page.reload(); await expect(pane).toContainText('No side chats yet.');
  expect(await page.evaluate(key => sessionStorage.getItem(key), `aih-side-draft:${JSON.stringify([otherCwd, other.id, otherSide.id])}`)).toBeNull();
});

async function openNavigation(page: Page) {
  await page.locator('.main-content').focus();
  await page.keyboard.press('Control+Shift+S');
  await expect(page.locator('.sidebar')).toBeVisible();
}
async function begin(page: Page, mode: string, composerName = 'Message composer', history?: string) {
  const session = await create(page); const key = session.id;
  if (history) await (await getSessionManager()).addMessage(key, { role: 'user', content: history });
  if (mode === 'webcard') {
    // Ensure the tail actually scrolls at both reader widths, even on a wide desktop.
    await (await getSessionManager()).addMessage(key, { role: 'assistant', content: 'Earlier review.\n\n'.repeat(48) });
  }
  const connections: string[] = [];
  page.on('request', request => { if (request.url().includes(`/api/agent/sessions/${session.id}/events?`)) connections.push(request.url()); });
  await page.goto(`${base}/chat/${session.id}?cwd=${encodeURIComponent(cwd)}`);
  const composer = page.getByRole('textbox', { name: composerName, exact: true });
  await expect(composer).toBeVisible();
  if (mode === 'webcard') {
    await expect.poll(() => page.getByRole('log').evaluate(log => log.scrollTop > 0 && log.scrollHeight - log.clientHeight - log.scrollTop < 1)).toBe(true);
    await composer.focus();
  }
  const response = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: session.id, cwd,
    provider: 'reading-upstream', model: 'reading-model', input: `${mode}:${key}`, toolPreset: 'full', autoCompaction: false, maxRetries: mode === 'retry' ? 2 : 0 } });
  expect(response.status(), await response.text()).toBe(202);
  return { id: session.id, key, connections };
}

for (const [locale, theme, width] of [['en', 'dark', 1440], ['fr', 'light', 390]] as const) test.describe(`installed Web component ${locale}`, () => {
  const fr = locale === 'fr';
  test.use({ viewport: { width, height: 900 }, colorScheme: theme, hasTouch: fr, isMobile: fr });
  // The desktop case holds the real module request across a reader scroll.
  if (!fr) test.use({ serviceWorkers: 'block' });
  test('runs an isolated tool card, floating command and nonblocking command tab', async ({ page }, testInfo) => {
    await page.addInitScript(locale => { if (window === window.top) localStorage.setItem('ai-harness-locale', locale); }, locale);
    const source = path.join(cwd, `web-component-${locale}`), name = `browser-components-${locale}`;
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, 'package.json'), JSON.stringify({ name, version: '1.0.0', aiHarness: { extensions: ['register.mjs'] } }));
    await writeFile(path.join(source, 'register.mjs'), `
const options=(title,entry='card.mjs')=>({title,web:{entry}});
const component=(kind)=>control=>{
  let count=0;
  return {render:()=>['Native '+kind+' '+count],renderWeb:()=>({kind,count}),
    handleInput:key=>{if(key==='j')count++;if(key==='\\r')control.complete('native:'+count);control.requestRender()},
    handleWebMessage:message=>{if(message.action==='add')count++;else if(message.action==='answer')control.complete(message.value);control.requestRender()}};
};
export default api=>{
  api.registerTool({name:'web_review',description:'Installed Web questionnaire',parameters:{type:'object',properties:{}},execute:async(_input,ctx)=>{
    const result=await ctx.requestTerminalComponent(component('tool'),options('Review Web card'));
    return {content:result.status==='completed'?'Web answer: '+result.value:'Web review cancelled'};
  }});
  api.registerCommand('web-float',{description:'Show floating Web component',handler:async(_args,ctx)=>{
    const result=await ctx.requestTerminalComponent(component('float'),options('Floating Web command'));
    return 'Floating result: '+result.value;
  }});
  api.registerCommand('web-panel',{description:'Open Web tab',handler:async(_args,ctx)=>{
    if(!await ctx.openWebPanel?.(component('panel'),options('Persistent Web panel')))throw Error('Panel unavailable');
  }});
  api.registerCommand('web-broken',{description:'Exercise native fallback',handler:async(_args,ctx)=>{
    return String((await ctx.requestTerminalComponent(component('fallback'),options('Broken Web command','broken.mjs'))).value);
  }});
};`);
    await writeFile(path.join(source, 'broken.mjs'), 'export function mount(){throw Error("synthetic module failure")}');
    await writeFile(path.join(source, 'card.mjs'), `
const probe=fetch(${JSON.stringify(`${base}/web-worker-network-probe`)}, {credentials:'include'}).then(()=> 'network allowed',()=> 'network blocked');
export function mount({render}) {
  let value='', state, theme, result='checking transport';
  const show=()=>render({tag:'div',children:[
    {tag:'p',text:'Kind '+state.kind+' count '+state.count+' scheme '+theme.scheme},
    {tag:'p',text:result+'; DOM '+typeof document+'; storage '+typeof localStorage},
    {tag:'textarea',label:'Web answer',action:'edit',value},
    ...(state.kind==='panel'?[{tag:'input',label:'Local panel note'}]:[]),
    {tag:'div',layout:'row',children:[{tag:'button',text:'Increment',action:'add'},{tag:'button',text:'Answer',action:'answer'}]}
  ]});
  probe.then(proof=>{result=proof;if(state)show()});
  return {update(next,colors){state=next;theme=colors;show()},input(action,answer){
    if(action==='edit'){value=answer;return}return {action,value};
  }};
}`);
    const reload = async () => {
      const reply = await page.request.post(`${base}/api/plugins/reload`, { data: { cwd } });
      expect(reply.status(), await reply.text()).toBe(200);
      expect((await reply.json()).reload).toMatchObject({ committed: true, errors: [] });
    };
    let packageKey: string | undefined;
    const remove = async () => {
      if (!packageKey) return;
      expect((await page.request.post(`${base}/api/plugins`, { data: { action: 'remove', key: packageKey, scope: 'project', cwd } })).status()).toBe(200);
      packageKey = undefined; await reload();
    };
    try {
      const installed = await page.request.post(`${base}/api/plugins`, { data: { action: 'install', scope: 'project', cwd, source } });
      expect(installed.status(), await installed.text()).toBe(200);
      packageKey = (await installed.json()).packages.find((item: { packageName: string }) => item.packageName === name).key;
      await reload();
      const probes: string[] = [];
      page.on('request', request => { if (new URL(request.url()).pathname === '/web-worker-network-probe') probes.push(request.url()); });
      const label = fr ? 'Zone de rédaction' : 'Message composer';
      const { id, key } = await begin(page, 'webcard', label);
      await gate(`${key}-finish`);
      const composer = page.getByRole('textbox', { name: label, exact: true });
      const iframe = (title: string) => page.frameLocator(`iframe[title="${title}"]`);
      const tool = iframe('Review Web card');
      await expect(tool.getByText('network blocked; DOM undefined; storage undefined')).toBeVisible();
      await expect(tool.getByText(`Kind tool count 0 scheme ${theme}`)).toBeVisible();
      const card = page.getByRole('log').getByRole('region', { name: 'Review Web card', exact: true });
      await expect(card).toHaveAttribute('data-tool-call', 'web-review-call');
      // A frame action would scroll the card into view and hide a missed tail update.
      await expect(card).toBeInViewport({ ratio: 1 });
      await expect(composer).toBeFocused();
      if (!fr) {
        // A shorter log must still follow the card without a frame action or a reader gesture.
        await page.setViewportSize({ width, height: 820 });
        await expect(card).toBeInViewport({ ratio: 1 });
        await expect(composer).toBeFocused();
        await page.setViewportSize({ width, height: 900 });
        const held = Promise.withResolvers<void>();
        await page.route('**/components/*/module?*', async route => { await held.promise; await route.continue(); }, { times: 1 });
        const log = page.getByRole('log');
        try {
          await Promise.all([page.waitForRequest('**/components/*/module?*'), page.reload()]);
          await expect(card.getByRole('status')).toHaveText('Loading…');
          await expect(card).toBeInViewport({ ratio: 1 });
          await log.hover({ position: { x: 5, y: 5 } }); await page.mouse.wheel(0, -10_000);
          await expect.poll(() => log.evaluate(element => element.scrollTop)).toBe(0);
        } finally { held.resolve(); }
        await expect(tool.getByText('Kind tool count 0 scheme dark')).toBeVisible();
        await expect(card).not.toBeInViewport();
        expect(await log.evaluate(element => element.scrollTop)).toBe(0);
        await page.mouse.wheel(0, 10_000);
        await expect(card).toBeInViewport({ ratio: 1 });
      }
      await expect(card.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await composer.fill('Draft stays in the host');
      await tool.getByRole('textbox', { name: 'Web answer' }).fill('Décision exacte — été');
      await page.screenshot({ path: testInfo.outputPath('isolated-tool-card.png') });
      await tool.getByRole('button', { name: 'Answer', exact: true }).click();
      await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
      expect(promptBodies.get(key)).toContain('Web answer: Décision exacte — été');
      await expect(composer).toHaveValue('Draft stays in the host');

      const command = async (name: string) => {
        await composer.fill(`/${name}`);
        await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
      };
      await command('web-float');
      const floating = iframe('Floating Web command');
      await expect(page.getByRole('dialog', { name: 'Floating Web command' })).toBeVisible();
      await floating.getByRole('button', { name: 'Increment' }).click();
      await expect(floating.getByText(`Kind float count 1 scheme ${theme}`)).toBeVisible();
      await page.reload();
      await expect(floating.getByText(`Kind float count 1 scheme ${theme}`)).toBeVisible();
      await floating.getByRole('button', { name: 'Answer', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Floating Web command' })).toHaveCount(0);
      await command('web-broken');
      const fallback = page.getByRole('dialog', { name: 'Broken Web command' });
      await expect(fallback).toContainText(fr ? 'Carte Web indisponible. Le rendu natif reste utilisable.' : 'Web card unavailable. The native fallback is still available.');
      await expect(fallback).toContainText('Native fallback 0');
      await fallback.getByRole('button', { name: fr ? 'Annuler' : 'Cancel', exact: true }).click();
      await expect(fallback).toHaveCount(0);

      await command('web-panel');
      const panel = iframe('Persistent Web panel');
      const snapshot = async () => (await (await page.request.get(`${base}/api/agent/sessions/${id}/state`)).json()).components[0] as { id: string; revision: number };
      await expect(panel.getByText(`Kind panel count 0 scheme ${theme}`)).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Persistent Web panel' })).toBeVisible();
      const first = await snapshot();
      expect((await fetch(`${base}/api/agent/sessions/${id}/components/${first.id}/module?cwd=${encodeURIComponent(cwd)}`)).status).toBe(401);
      await panel.getByRole('button', { name: 'Increment' }).click();
      await expect(panel.getByText(`Kind panel count 1 scheme ${theme}`)).toBeVisible();
      if (!fr) {
        const strip = page.getByRole('tablist', { name: 'Workspace tabs', exact: true });
        const extension = strip.getByRole('tab', { name: 'Persistent Web panel', exact: true });
        await expect(extension).toHaveAttribute('aria-selected', 'true');
        const frame = await page.locator('iframe[title="Persistent Web panel"]').elementHandle();
        await panel.getByRole('textbox', { name: 'Web answer' }).fill('Unsent guest edit');
        const note = panel.getByRole('textbox', { name: 'Local panel note', exact: true });
        await note.fill('Unsubmitted panel note');
        const beforeSwitch = await snapshot();
        const reader = page.locator('.workspace-panel.viewer-open');
        const resize = reader.getByRole('separator', { name: 'Resize workspace pane', exact: true });
        await expect(resize).toHaveAttribute('aria-valuenow', '605');
        await resize.press('Shift+ArrowLeft');
        await expect(resize).toHaveAttribute('aria-valuenow', '637');
        const maximize = reader.getByRole('button', { name: 'Maximize workspace pane', exact: true });
        await maximize.press('Enter');
        await expect(reader).toHaveCSS('width', '1440px');
        await expect(panel.getByRole('textbox', { name: 'Web answer' })).toHaveValue('Unsent guest edit');
        await page.screenshot({ path: testInfo.outputPath('extension-pane-maximized.png'), animations: 'disabled', caret: 'hide' });
        await page.keyboard.press('Escape');
        await expect(maximize).toBeFocused();
        for (const width of [820, 390, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await expect(panel.getByRole('textbox', { name: 'Web answer' })).toHaveValue('Unsent guest edit');
          expect(await frame?.evaluate(element => element.isConnected)).toBe(true);
          if (width < 960) await expect(page.locator('.extension-web-dock iframe')).toBeVisible();
        }
        await expect(resize).toHaveAttribute('aria-valuenow', '637');
        await resize.dblclick();
        await expect(resize).toHaveAttribute('aria-valuenow', '605');
        await expect(extension).toHaveAttribute('aria-selected', 'true');
        await composer.press('Control+Shift+F');
        const explorer = page.getByRole('region', { name: 'Workspace explorer', exact: true });
        await expect(explorer).toBeVisible();
        await explorer.getByRole('button', { name: 'side-read-fixture.txt', exact: true }).click();
        await expect(strip.getByRole('tab', { name: 'side-read-fixture.txt', exact: true, selected: true })).toBeVisible();
        await expect(page.getByText('Disposable side read marker.', { exact: true })).toBeInViewport();
        await expect(panel.getByRole('textbox', { name: 'Web answer' })).toBeHidden();
        await extension.press('Enter');
        const answer = panel.getByRole('textbox', { name: 'Web answer' });
        await expect(answer).toHaveValue('Unsent guest edit');
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(answer).toHaveValue('Unsent guest edit');
        await expect(note).toHaveValue('Unsubmitted panel note');
        await answer.click({ trial: true });
        await expect(page.getByRole('button', { name: 'Workspace explorer', exact: true })).toHaveAttribute('aria-expanded', 'false');
        await page.emulateMedia({ forcedColors: 'active' });
        const dock = page.getByRole('tablist', { name: 'Extension panels', exact: true });
        const chosen = dock.getByRole('tab', { name: 'Persistent Web panel', exact: true, selected: true });
        await chosen.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        await expect(chosen).toBeFocused();
        await expect(chosen).toHaveCSS('border-bottom-width', '3px');
        await expectContrast(chosen, 'borderBottomColor', 3);
        await expectContrast(answer);
        await expect(answer).toHaveValue('Unsent guest edit');
        await expect(note).toHaveValue('Unsubmitted panel note');
        await page.screenshot({ path: testInfo.outputPath('extension-forced-colors.png'), animations: 'disabled', caret: 'hide' });
        await page.emulateMedia({ forcedColors: 'none' });
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(extension).toHaveAttribute('aria-selected', 'true');
        await expect(strip.getByRole('tab', { name: 'side-read-fixture.txt', exact: true })).toHaveAttribute('aria-selected', 'false');
        expect(await frame?.evaluate(element => element.isConnected)).toBe(true);
        expect(await snapshot()).toEqual(beforeSwitch);
      }
      const input = `${base}/api/agent/sessions/${id}/components/${first.id}/input`;
      expect((await page.request.post(input, { data: { revision: first.revision, webMessage: '{"action":"add"}' } })).status()).toBe(409);
      const other = await create(page);
      expect((await page.request.get(`${base}/api/agent/sessions/${other.id}/components/${first.id}/module?cwd=${encodeURIComponent(cwd)}`)).status()).toBe(404);
      await composer.fill('Keep this while the panel is live');
      await page.reload();
      await expect(panel.getByText(`Kind panel count 1 scheme ${theme}`)).toBeVisible();
      await expect(composer).toHaveValue('Keep this while the panel is live');
      const running = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: id, cwd,
        provider: 'reading-upstream', model: 'reading-model', input: `plain:panel-${key}`, maxRetries: 0 } });
      expect(running.status()).toBe(202);
      await expect(page.getByRole('log')).toContainText('Live reading prefix.');
      await page.locator('.stop-button').click();
      await expect.poll(async () => (await state(page, id)).run.phase).toBe('stopped');
      await expect(panel.getByText(`Kind panel count 1 scheme ${theme}`)).toBeVisible();
      await expect(page.getByRole('tabpanel', { name: 'Persistent Web panel' }).getByRole('button', {
        name: fr ? 'Fermer' : 'Close', exact: true,
      })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('nonblocking-web-panel.png') });
      if (fr) {
        expect((await page.request.delete(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200);
        try { await expect(page.getByRole('tab', { name: 'Persistent Web panel' })).toHaveCount(0); }
        finally { expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200); }
      }
      await remove();
      await expect(page.getByRole('tab', { name: 'Persistent Web panel' })).toHaveCount(0);
      expect((await page.request.post(input, { data: { revision: first.revision, webMessage: '{"action":"add"}' } })).status()).toBe(404);
      expect(probes).toEqual([]);
    } finally { await remove(); await rm(source, { recursive: true, force: true }); }
  });
});

test('installed author panels keep colliding registrations and assets scoped to their workspace and session', async ({ page }, testInfo) => {
  const consumer = await mkdtemp(path.join(root, 'panel-sdk-'));
  const otherCwd = await mkdtemp(path.join(root, 'other-panel-workspace-'));
  const source = await mkdtemp(path.join(cwd, 'panel-authors-'));
  const keys = new Map<string, string>();
  const collisions = ['Package command collision: review-panel; kind-specific precedence applies.'];
  const reload = async (target: string, diagnostics: string[]) => {
    const response = await page.request.post(`${base}/api/plugins/reload`, { data: { cwd: target } });
    expect(response.status(), await response.text()).toBe(200);
    const report = (await response.json()).reload;
    expect(report).toMatchObject({ committed: true, restartRequired: false });
    expect(report.errors.map((error: { message: string }) => error.message)).toEqual(diagnostics);
  };
  const remove = async (owner: string) => {
    const response = await page.request.post(`${base}/api/plugins`, { data: { action: 'remove', scope: 'project', key: keys.get(owner), cwd } });
    expect(response.status(), await response.text()).toBe(200);
    keys.delete(owner);
  };
  const route = (id: string, target: string) => `${base}/chat/${id}?cwd=${encodeURIComponent(target)}`;
  const posts: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/agent/runs') posts.push(request.url());
  });
  try {
    // Compile the actual author code outside the checkout against a packed
    // public Core artifact. The browser then consumes those compiled bytes.
    const installedCore = path.join(consumer, 'node_modules', '@ai-harness', 'core');
    await mkdir(installedCore, { recursive: true });
    const archive = execFileSync('npm', ['pack', './packages/core', '--offline', '--ignore-scripts', '--silent', '--pack-destination', consumer], {
      encoding: 'utf8', timeout: 20_000,
      env: { PATH: process.env.PATH, HOME: consumer, NPM_CONFIG_USERCONFIG: path.join(consumer, 'user.npmrc'),
        NPM_CONFIG_GLOBALCONFIG: path.join(consumer, 'global.npmrc') },
    }).trim();
    execFileSync('tar', ['-xzf', path.join(consumer, archive), '--strip-components=1', '-C', installedCore]);
    const author = path.join(consumer, 'author.mts');
    await writeFile(author, await readFile(new URL('./fixtures/extension-panel-author.mts', import.meta.url)));
    execFileSync(process.execPath, ['--no-maglev', '--no-turbofan', path.resolve('node_modules/typescript/bin/tsc'),
      '--strict', '--module', 'nodenext', '--skipLibCheck', author], { cwd: consumer, timeout: 15_000 });
    const emitted = await readFile(path.join(consumer, 'author.mjs'));
    for (const owner of ['beta', 'alpha']) {
      const directory = path.join(source, owner), name = `review-author-${owner}`;
      await mkdir(directory);
      await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name, version: '1.0.0', aiHarness: { extensions: ['register.mjs'] } }));
      await writeFile(path.join(directory, 'author.mjs'), emitted);
      await writeFile(path.join(directory, 'register.mjs'), `import { registerReviewPanel } from './author.mjs'; export default registerReviewPanel(${JSON.stringify(owner)});`);
      await writeFile(path.join(directory, 'card.mjs'), `export function mount({render}) {
  return { update(state) { render({tag:'div',children:[{tag:'p',text:${JSON.stringify(`Asset ${owner}`)}+' / State '+state.owner+' '+state.count},
    {tag:'button',text:'Increment',action:'increment'}]}); }, input(action) {return action;} };
}`);
      const installed = await page.request.post(`${base}/api/plugins`, { data: { action: 'install', scope: 'project', cwd, source: directory } });
      expect(installed.status(), await installed.text()).toBe(200);
      const entry = (await installed.json()).packages.find((item: { packageName: string }) => item.packageName === name);
      expect(entry).toMatchObject({ scope: 'project', enabled: true });
      keys.set(owner, entry.key);
    }
    await reload(cwd, collisions);
    expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: otherCwd, confirm: true } })).status()).toBe(200);
    const session = await create(page, 'Authored panel owner'), foreign = await create(page, 'Independent workspace', otherCwd);
    const address = route(session.id, cwd), foreignAddress = route(foreign.id, otherCwd);
    const componentUrl = (frame: TerminalComponentSnapshot, endpoint: string) => `${base}/api/agent/sessions/${session.id}/components/${frame.id}/${endpoint}`;
    const getFrames = async () => (await state(page, session.id)).components ?? [];
    const stale = async (frame: TerminalComponentSnapshot) => {
      expect((await page.request.get(componentUrl(frame, `module?cwd=${encodeURIComponent(cwd)}`))).status()).toBe(404);
      expect((await page.request.post(componentUrl(frame, 'input'), { data: { revision: frame.revision, webMessage: '"increment"' } })).status()).toBe(404);
    };
    await page.goto(address);
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    const tabs = page.getByRole('tablist', { name: 'Workspace tabs', exact: true });
    const tab = (owner: string) => tabs.getByRole('tab', { name: `Review panel ${owner}`, exact: true });
    const frame = (owner: string) => page.frameLocator(`iframe[title="Review panel ${owner}"]`);
    const count = (owner: string, value: number) => frame(owner).getByText(`Asset ${owner} / State ${owner} ${value}`, { exact: true });
    const palette = page.locator('.composer-menu-results').getByRole('option');
    const open = async (aliases: string[], index: number, owner: string) => {
      await composer.fill('/review-panel');
      await expect(palette.locator('strong')).toHaveText(aliases);
      await palette.nth(index).click();
      await expect(composer).toHaveValue(`${aliases[index]} `);
      const reply = page.waitForResponse(response => new URL(response.url()).pathname.endsWith(`/commands/${encodeURIComponent(aliases[index]!.slice(1))}`));
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      expect((await reply).status()).toBe(200); // The handler settled while its panel stayed open.
      await expect(count(owner, 0)).toBeVisible();
    };
    const aliases = ['/review-panel:1', '/review-panel:2'];
    await open(aliases, 0, 'alpha');
    await frame('alpha').getByRole('button', { name: 'Increment' }).press('Enter');
    await expect(count('alpha', 1)).toBeVisible();
    await open(aliases, 1, 'beta');
    await expect(tab('beta')).toHaveAttribute('aria-selected', 'true');
    await tab('beta').press('ArrowLeft');
    await expect(tab('alpha')).toBeFocused();
    await expect(tab('alpha')).toHaveAttribute('aria-selected', 'true');
    await expect(count('alpha', 1)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('colliding-author-panels.png') });
    const original = await getFrames();
    expect(original.map(item => JSON.parse(item.web!.state))).toEqual([{ owner: 'alpha', count: 1 }, { owner: 'beta', count: 0 }]);
    expect((await state(page, session.id)).session.messages).toEqual([]);
    expect((await state(page, session.id)).run).toBeUndefined();

    await composer.fill('Draft in the authored workspace');
    await page.goto(foreignAddress);
    await expect(composer).toBeVisible();
    await expect(composer).toHaveValue('');
    await expect(tabs).toHaveCount(0);
    expect((await state(page, foreign.id)).components).toEqual([]);
    expect((await page.request.get(componentUrl(original[0]!, `module?cwd=${encodeURIComponent(otherCwd)}`))).status()).toBe(404);
    expect((await getFrames()).map(item => item.id)).toEqual(original.map(item => item.id));
    await page.screenshot({ path: testInfo.outputPath('other-workspace-no-panel.png') });
    await reload(otherCwd, []);
    for (const component of original) await stale(component);
    await page.goto(address);
    await expect(composer).toHaveValue('Draft in the authored workspace');
    await expect(tabs).toHaveCount(0);

    await reload(cwd, collisions);
    await page.reload();
    await open(aliases, 0, 'alpha');
    const retiring = (await getFrames())[0]!;
    await remove('alpha');
    await expect(count('alpha', 0)).toBeVisible(); // Catalogue change alone is not executable withdrawal.
    await reload(cwd, []);
    await expect(tabs).toHaveCount(0);
    await stale(retiring);
    await page.reload();
    await open(['/review-panel'], 0, 'beta');
    const remaining = (await getFrames())[0]!;
    expect((await page.request.delete(`${base}/api/sessions/${session.id}`)).status()).toBe(200);
    await expect(tabs).toHaveCount(0);
    await stale(remaining);
    expect(posts).toEqual([]);
  } finally {
    for (const owner of keys.keys()) await remove(owner);
    await reload(cwd, []);
    await Promise.all([consumer, source, otherCwd].map(directory => rm(directory, { force: true, recursive: true })));
  }
});

for (const [locale, theme, width, height, variant] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
  ['fr', 'light', 320, 640, 'cancel'], ['en', 'dark', 1440, 900, 'cancel'],
  ['fr', 'light', 320, 640, 'package'], ['en', 'dark', 1440, 900, 'package'],
  ['fr', 'light', 320, 640, 'withdraw'], ['en', 'dark', 1440, 900, 'withdraw'],
] as const) test.describe(`native tool questionnaire ${locale}/${width}${variant ? ' ' + variant : ''}`, () => {
  const phone = width < 960, fr = locale === 'fr', cancelRequested = variant === 'cancel', withdraw = variant === 'withdraw';
  const packaged = variant === 'package' || withdraw;
  test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone, colorScheme: theme });
  test(withdraw ? 'retires the unanswered package request only on executable reload'
    : cancelRequested ? 'cancels the original request without sending the form values' : 'returns the exact browser answer through its original tool call', async ({ page }, testInfo) => {
    const source = path.join(cwd, 'review-questionnaire-package');
    let removedWithoutReload = false;
    const reload = async () => {
      const response = await page.request.post(`${base}/api/plugins/reload`, { data: { cwd } });
      expect(response.status(), await response.text()).toBe(200);
      expect((await response.json()).reload).toMatchObject({ committed: true, errors: [] });
      removedWithoutReload = false;
    };
    let packageKey: string | undefined;
    let runKey: string | undefined;
    const removePackage = async () => {
      if (!packageKey) return;
      const response = await page.request.post(`${base}/api/plugins`, { data: { action: 'remove', scope: 'project', key: packageKey, cwd } });
      expect(response.status(), await response.text()).toBe(200);
      packageKey = undefined;
      removedWithoutReload = true;
    };
    try {
      if (packaged) {
        await mkdir(source, { recursive: true });
        await writeFile(path.join(source, 'package.json'), JSON.stringify({ name: 'review-questionnaire', version: '1.0.0', aiHarness: { extensions: ['review.mjs'] } }));
        await writeFile(path.join(source, 'review.mjs'), `import { access } from 'node:fs/promises';
import path from 'node:path';
export default api => api.registerTool({ name: 'packaged_review', description: 'Review questionnaire from a local package',
  parameters: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
  execute: async ({ key }, context, signal) => {
    while (!signal.aborted) { try { await access(path.join(context.cwd, key + '-tool')); break; } catch {} await new Promise(resolve => setTimeout(resolve, 15)); }
    return (${questionnaire})(context, signal);
  } });`);
        const installed = await page.request.post(`${base}/api/plugins`, { data: { action: 'install', source, scope: 'project', cwd } });
        expect(installed.status(), await installed.text()).toBe(200);
        const entry = (await installed.json()).packages.find((item: { packageName: string; scope: string }) => item.packageName === 'review-questionnaire' && item.scope === 'project');
        expect(entry).toMatchObject({ enabled: true });
        packageKey = entry.key;
        await reload();
      }
      const { id, key } = await begin(page, packaged ? 'packaged' : 'questionnaire');
      runKey = key;
      const address = page.url();
      if (fr) await selectLiveLocale(page, locale);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      await draft.fill('Keep this draft — été');
      await expect.poll(async () => (await state(page, id)).run.phase).toBe('tool');
      const run = (await state(page, id)).run;
      await gate(`${key}-tool`);
      const dialog = page.getByRole('dialog', { name: 'Review questionnaire', exact: true });
      await expect(dialog).toBeInViewport();
      const decision = dialog.getByRole('combobox', { name: /^Decision\b/ });
      const note = dialog.getByRole('textbox', { name: 'Review note', exact: true });
      await expect(decision).toBeVisible();
      await decision.selectOption('accept');
      await note.fill('Exact answer — été');
      await expect(note).toBeFocused();
      const submit = dialog.getByRole('button', { name: fr ? 'Valider' : 'Submit', exact: true });
      const cancel = dialog.getByRole('button', { name: fr ? 'Annuler' : 'Cancel', exact: true });
      await expect(submit).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('tool-questionnaire.png'), animations: 'disabled', caret: 'hide' });
      const requestId = (await state(page, id)).run.extensionRequest?.id;
      expect(requestId).toBeTruthy();
      const answers: string[] = [];
      const answerPath = `/api/agent/sessions/${id}/interactions/${requestId}`;
      page.on('request', request => {
        const pathname = new URL(request.url()).pathname;
        if (request.method() === 'POST' && pathname.startsWith(`/api/agent/sessions/${id}/interactions/`)) answers.push(pathname);
      });
      const value = { decision: 'accept', note: 'Exact answer — été' };
      if (withdraw) {
        await removePackage();
        await expect(dialog).toBeVisible();
        await expect(note).toBeFocused();
        await expect(note).toHaveValue(value.note);
        expect((await state(page, id)).run).toMatchObject({ id: run.id, phase: 'tool', extensionRequest: { id: requestId } });
        expect(calls.get(key)).toBe(1);
        await page.screenshot({ path: testInfo.outputPath('package-pending-removal.png'), animations: 'disabled', caret: 'hide' });
        const pending = (await state(page, id)).run.extensionRequests;
        const invalid = path.join(cwd, '.ai-harness', 'extensions', 'rejected-review.js');
        await writeFile(invalid, 'export default syntax error');
        try {
          const rejected = await page.request.post(`${base}/api/plugins/reload`, { data: { cwd, sessionId: id } });
          expect(rejected.status(), await rejected.text()).toBe(200);
          expect((await rejected.json()).reload).toMatchObject({ committed: false, restartRequired: true, sessionId: id });
          expect((await state(page, id)).run).toMatchObject({ id: run.id, phase: 'tool', extensionRequests: pending });
          expect(calls.get(key)).toBe(1);
          expect(answers).toEqual([]);
          await expect(decision).toHaveValue(value.decision);
          await expect(note).toBeFocused();
          await expect(note).toHaveValue(value.note);
          await expect(page).toHaveURL(address);
          await page.screenshot({ path: testInfo.outputPath('package-reload-rejected.png'), animations: 'disabled', caret: 'hide' });
        } finally {
          await rm(invalid, { force: true });
        }
        await reload();
      } else {
        const submitted = page.waitForRequest(request => new URL(request.url()).pathname === answerPath && request.method() === 'POST');
        if (phone) {
          expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
          for (const control of [cancel, submit]) {
            await expect(control).toBeInViewport({ ratio: 1 });
            const box = (await control.boundingBox())!;
            expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
            expect(await control.evaluate(node => {
              const rect = node.getBoundingClientRect();
              return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.bottom - 2));
            })).toBe(true);
          }
          const box = (await (cancelRequested ? cancel : submit).boundingBox())!;
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 2);
        } else if (cancelRequested) await page.keyboard.press('Escape');
        else await submit.press('Enter');
        expect((await submitted).postDataJSON()).toEqual(cancelRequested ? { cancelled: true } : { cancelled: false, value });
      }
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => calls.get(key)).toBe(2);
      const answer = cancelRequested || withdraw ? 'Questionnaire cancelled' : JSON.stringify(value);
      expect((await state(page, id)).session.messages.filter(row => row.role === 'tool')).toEqual([
        expect.objectContaining({ name: packaged ? 'packaged_review' : 'reading_probe', toolCallId: 'reading-call', content: answer }),
      ]);
      const wire = promptBodies.get(key)!;
      expect(JSON.parse(wire).messages).toContainEqual(expect.objectContaining({ role: 'tool', content: answer }));
      if (cancelRequested || withdraw) {
        expect(wire).not.toContain(value.note);
        expect(wire).not.toContain('Keep this draft — été');
        const retired = await page.request.post(`${base}${answerPath}`, { data: { cancelled: false, value } });
        expect(retired.status()).toBe(404);
        expect(await retired.json()).toMatchObject({ code: 'EXTENSION_INTERACTION_NOT_FOUND' });
        await expect(dialog).toHaveCount(0);
        await page.screenshot({ path: testInfo.outputPath(withdraw ? 'package-request-retired.png' : 'tool-questionnaire-cancelled.png'), animations: 'disabled', caret: 'hide' });
      }
      await expect(draft).toHaveValue('Keep this draft — été');
      await expect(page).toHaveURL(address);
      await gate(`${key}-finish`);
      await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
      await expect.poll(async () => (await state(page, id)).run).toMatchObject({ id: run.id, phase: 'completed', extensionRequests: [] });
      expect(calls.get(key)).toBe(2);
      expect(answers).toEqual(withdraw ? [] : [answerPath]);
      if (packaged) {
        if (!withdraw) {
          await removePackage();
          await reload();
        }
        const fresh = await begin(page, 'packaged');
        await expect(page.getByRole('log')).toContainText('Packaged questionnaire is absent.');
        await expect(dialog).toHaveCount(0);
        expect(calls.get(fresh.key)).toBe(1);
        await expect.poll(async () => (await state(page, fresh.id)).run).toMatchObject({ phase: 'completed', extensionRequests: [] });
        expect((await state(page, fresh.id)).session.messages.filter(row => row.role === 'tool')).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('package-removed.png'), animations: 'disabled', caret: 'hide' });
      }
    } finally {
      if (runKey) await Promise.all([gate(`${runKey}-tool`), gate(`${runKey}-finish`)]);
      if (packaged) {
        await removePackage();
        if (removedWithoutReload) await reload();
        await rm(source, { recursive: true, force: true });
      }
    }
  });
});

for (const [locale, theme, width, height] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
] as const) test.describe(`native Information download ${locale}/${width}`, () => {
  const phone = width < 960;
  test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  test('tabs to the owned history download without sending the draft', async ({ page }, testInfo) => {
    const { id, key } = await begin(page, 'plain');
    const fr = locale === 'fr';
    if (fr) await selectLiveLocale(page, locale);
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Finish the visible transcript's read receipt before auditing the download for writes.
    const acknowledged = page.waitForResponse(response => response.url().endsWith('/api/sessions/ui-state/read')
      && response.request().postDataJSON().sessionId === id);
    await gate(key + '-finish');
    await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
    await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
    const receipt = await acknowledged;
    expect(receipt.status()).toBe(200);
    expect(await receipt.json()).toMatchObject({ sessionId: id, messageId: (await state(page, id)).session.messages.at(-1)?.id });
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Unsent export draft — été');
    const writes: string[] = [], downloads: string[] = [];
    page.on('download', download => downloads.push(download.url()));
    page.on('request', request => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(request.method())) writes.push(`${request.method()} ${pathname}`);
    });
    const name = fr ? 'Informations' : 'Information';
    const toolbar = page.locator('.chat-toolbar');
    const more = toolbar.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions', exact: true });
    const open = toolbar.getByRole('button', { name, exact: true });
    if (phone) await more.press('Enter');
    await open.press('Enter');
    const info = page.getByRole('complementary', { name, exact: true });
    const link = info.getByRole('link', { name: fr ? 'Télécharger l’historique complet' : 'Download full history', exact: true });
    const href = `/api/sessions/${id}/export?format=json`;
    await expect(link).toHaveAttribute('href', href);
    const close = info.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
    await close.focus();
    const previousTop = await info.evaluate(element => element.scrollTop);
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport({ ratio: 1 });
    if (phone && fr) expect(await info.evaluate(element => element.scrollTop)).toBeGreaterThan(previousTop);
    await page.screenshot({ path: testInfo.outputPath('information-download.png'), animations: 'disabled', caret: 'hide' });
    if (phone) {
      const target = (await link.boundingBox())!;
      expect(Math.min(target.width, target.height), 'History link touch target').toBeGreaterThanOrEqual(44);
      expect(await link.evaluate(element => {
        const box = element.getBoundingClientRect();
        const panel = element.closest('.session-info')!;
        const frame = panel.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        return {
          fits: text.width > 0 && text.left >= frame.left && text.right <= frame.right && text.top >= frame.top && text.bottom <= frame.bottom,
          hit: element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height - 2)),
        };
      })).toEqual({ fits: true, hit: true });
    }
    const downloading = page.waitForEvent('download');
    if (phone && !fr) {
      const target = (await link.boundingBox())!;
      await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height - 2);
    } else await page.keyboard.press('Enter');
    const download = await downloading;
    expect(download.url()).toBe(`${base}${href}`);
    expect(download.suggestedFilename()).toBe('Native-conversation.json');
    const downloaded = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(downloaded).toMatchObject({ id, cwd });
    expect(downloaded.messages.map(({ role, content }: { role: string; content: string }) => [role, content])).toEqual([
      ['user', `plain:${id}`], ['assistant', 'Live reading prefix. Canonical reading complete.'],
    ]);
    await expect(link).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(info).toHaveCount(0);
    await expect(phone ? more : open).toBeFocused();
    await expect(draft).toHaveValue('Unsent export draft — été');
    await expect(page).toHaveURL(address);
    expect(downloads).toEqual([`${base}${href}`]);
    expect(writes).toEqual([]);
    expect(calls.get(key)).toBe(1);
  });
});

test('toolbar history, Diagnostics and direct side creation preserve the held parent', async ({ page }) => {
  const { id, key } = await begin(page, 'plain');
  const toolbar = page.locator('.chat-toolbar');
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await expect(page.getByRole('log')).toContainText('Live reading prefix.');
  const run = (await state(page, id)).run;
  const address = page.url();
  await draft.fill('Keep this parent draft — été');
  const writes: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/') && !['GET', 'HEAD'].includes(request.method())) writes.push(path);
  });
  const historyOpened = page.context().waitForEvent('page');
  const history = toolbar.getByRole('link', { name: 'Full history', exact: true });
  await expect(history).toHaveAttribute('rel', 'noopener noreferrer');
  await history.press('Enter');
  const tab = await historyOpened;
  await expect(tab.locator('article').first()).toContainText(`plain:${id}`);
  expect(new URL(tab.url()).searchParams.get('expectedCwd')).toBe(cwd);
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await tab.close();
  const diagnostics = toolbar.getByRole('button', { name: 'Diagnostics', exact: true });
  await diagnostics.press('Enter');
  const diagnostic = page.getByRole('complementary', { name: 'Diagnostics', exact: true });
  await expect(diagnostic).toContainText('Model is responding');
  await expect(diagnostic).not.toContainText(cwd);
  await expect(diagnostic).not.toContainText(id);
  await page.keyboard.press('Escape');
  await expect(diagnostics).toBeFocused();
  await expect(diagnostic).toHaveCount(0);
  await expect(page).toHaveURL(address);
  expect(writes).toEqual([]);
  await toolbar.getByRole('button', { name: /^Conversation family/ }).press('Enter');
  const family = page.getByRole('complementary', { name: 'Conversation family', exact: true });
  await family.getByRole('button', { name: 'New side chat', exact: true }).press('Enter');
  const side = page.getByRole('textbox', { name: 'Side chat message', exact: true });
  await expect(side).toBeFocused();
  await expect(draft).toHaveValue('Keep this parent draft — été');
  expect(writes).toEqual([`/api/sessions/${id}/side-chats`]);
  expect((await state(page, id)).run).toMatchObject({ id: run.id, phase: 'streaming' });
  await expect(page.locator('.composer-controls').getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
  await gate(key + '-finish');
  await expect(page.getByRole('log').first()).toContainText('Canonical reading complete.');
});

test('native phone pending queue recall and clear leave the held model running', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { id, key } = await begin(page, 'plain');
  const text = 'Review the complete answer — summary';
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await composer.fill(text);
  await page.getByRole('button', { name: 'Queue', exact: true }).click();
  const run = (await state(page, id)).run;
  const pane = page.getByRole('region', { name: 'Pending agent messages', exact: true });
  const recall = pane.getByRole('button', { name: text, exact: true });
  await recall.press('Enter');
  await expect(composer).toHaveValue(text);
  await expect(composer).toBeFocused();
  expect((await state(page, id)).run.steerQueue).toEqual(run.steerQueue);
  const cleared = page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/agent/runs/${run.id}/queue`);
  await pane.getByRole('button', { name: 'Clear queues', exact: true }).press('Enter');
  expect((await cleared).ok()).toBe(true);
  await expect(pane).toHaveCount(0);
  await expect(composer).toHaveValue(text);
  expect((await state(page, id)).run).toMatchObject({ id: run.id, phase: 'streaming', steerQueue: [], followUpQueue: [] });
  await gate(key + '-finish');
  await expect(page.getByText('Canonical reading complete.', { exact: false })).toBeVisible();
  expect(calls.get(key)).toBe(1);
});

for (const [locale, theme, width, height, condition] of [
  ['fr', 'light', 390, 844, ''], ['en', 'dark', 1280, 900, ''],
  ['fr', 'light', 390, 844, ' across reconnect'], ['fr', 'light', 390, 844, ' with reduced viewport'],
] as const) {
  test.describe(`native dock queue delivery ${locale}/${width}${condition}`, () => {
    const fr = locale === 'fr';
    const reconnect = condition === ' across reconnect';
    const reduced = condition === ' with reduced viewport';
    test.use({ viewport: { width, height }, hasTouch: fr, isMobile: fr });
    test('delivers two follow-ups in order on normal completion without sending the draft', async ({ page }, testInfo) => {
      if (reduced) await installViewportSignals(page);
      const { id, key, connections } = await begin(page, 'queued');
      let terminalId: string | undefined;
      try {
        if (fr) await selectLiveLocale(page, locale);
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const log = page.getByRole('log');
        await expect(log).toContainText('Live reading prefix.');
        const address = page.url();
        const run = (await state(page, id)).run;
        const writes: string[] = [];
        page.on('request', request => {
          const pathname = new URL(request.url()).pathname;
          if (/^\/api\/agent\/(runs|commands)(\/|$)/.test(pathname) && request.method() !== 'GET') writes.push(`${request.method()} ${pathname}`);
        });
        const terminal = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
        await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).click();
        const response = await terminal;
        expect(response.status()).toBe(201);
        terminalId = (await response.json() as { id: string }).id;
        const dock = page.getByRole('region', { name: 'Terminal', exact: true });
        await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
        const xterm = await dock.locator('.xterm').elementHandle();
        await moveTerminalToDock(page, fr);
        const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
        const queue = page.getByRole('button', { name: fr ? 'Ajouter' : 'Queue', exact: true });
        const pane = page.getByRole('region', { name: fr ? 'Messages en attente' : 'Pending agent messages', exact: true });
        const followUps = fr ? ['Premier suivi — été', 'Deuxième suivi — déjà prêt'] : ['First follow-up — summer', 'Second follow-up — ready'];
        const unsent = fr ? 'Mon brouillon reste ici — à relire' : 'My unsent draft stays here';
        await page.locator('.queue-mode').selectOption('follow-up');
        for (const text of followUps) {
          await draft.fill(text);
          if (fr) await queue.tap(); else await queue.click();
          await expect(pane.getByRole('button', { name: text, exact: true })).toBeVisible();
        }
        await draft.fill(unsent);
        const capture = (name: string) => page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled', caret: 'hide' });
        const wireUsers = () => userTexts(JSON.parse(promptBodies.get(key)!).messages);
        const initial = `queued:${key}`;
        expect(wireUsers()).toEqual([initial]);
        const chat = page.locator('.chat-view');
        const assertReducedDraft = async () => {
          await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
          await expect(draft).toBeFocused();
          const box = (await draft.boundingBox())!;
          expect(box.y).toBeGreaterThanOrEqual(16);
          expect(box.y + box.height).toBeLessThanOrEqual(16 + 505);
          expect(await draft.evaluate(element => {
            const rect = element.getBoundingClientRect();
            return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === element;
          })).toBe(true);
        };
        if (reduced) {
          await signals(page, { height: 505, offsetTop: 16 });
          await assertReducedDraft();
        }
        await capture('two-pending');
        for (const [index, content] of followUps.entries()) {
          if (reconnect && index === 0) {
            expect(connections.length).toBeGreaterThan(0);
            const resumedStreams: string[] = [];
            const notice = page.locator('.pwa-status');
            await page.context().setOffline(true);
            try {
              await expect(notice).toContainText('Hors ligne');
              await expect(draft).toHaveValue(unsent);
              await expect(draft).toBeFocused();
              await capture('offline');
              await gate(`${key}-finish-1`);
              await expect.poll(() => calls.get(key)).toBe(2);
              expect(wireUsers()).toEqual([initial, followUps[0]]);
            } finally {
              page.on('response', response => {
                if (new URL(response.url()).pathname === `/api/agent/sessions/${id}/events` && response.ok()) resumedStreams.push(response.url());
              });
              await page.context().setOffline(false);
            }
            await expect(notice).toHaveCount(0);
            await expect.poll(() => resumedStreams.length).toBeGreaterThan(0);
            expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
          } else await gate(`${key}-finish-${index + 1}`);
          await expect.poll(() => calls.get(key)).toBe(index + 2);
          expect(wireUsers()).toEqual([initial, ...followUps.slice(0, index + 1)]);
          const boundary = await state(page, id);
          expect(boundary.run).toMatchObject({ id: run.id, phase: 'streaming' });
          expect(boundary.run.followUpQueue.map(message => message.content)).toEqual(followUps.slice(index + 1));
          expect(boundary.session.messages.filter(message => message.role === 'user').map(message => message.content)).toEqual(wireUsers());
          await expect(pane.getByRole('button', { name: content, exact: true })).toHaveCount(0);
          await expect(log.locator('.message.user')).toHaveText(wireUsers().map(text => new RegExp(text)));
          await expect(log.locator('.message.assistant').last()).toContainText('Live reading prefix.');
          expect(boundary.run.partialMessage?.id).toBeTruthy();
          await expect.poll(() => log.locator('article.message:is(.user, .assistant)').evaluateAll(rows => rows.map(row => row.id)))
            .toEqual([...boundary.session.messages.map(message => message.id), boundary.run.partialMessage!.id]);
          expect((await state(page, id)).run).toMatchObject({ id: run.id, phase: 'streaming' });
          await expect(draft).toHaveValue(unsent);
          await expect(draft).toBeFocused();
          if (reduced) await assertReducedDraft();
          if (index === 0) {
            await expect(pane.getByRole('button', { name: followUps[1], exact: true })).toBeVisible();
            await capture('one-pending');
          }
        }
        await expect(pane).toHaveCount(0);
        await gate(`${key}-finish-3`);
        await expect.poll(async () => (await state(page, id)).run).toMatchObject({ id: run.id, phase: 'completed', steerQueue: [], followUpQueue: [] });
        await expect(log.locator('.message.user')).toHaveText([initial, ...followUps].map(text => new RegExp(text)));
        await expect(log.locator('.message.assistant')).toHaveText([1, 2, 3].map(attempt => new RegExp(`Completed turn ${attempt}\\.`)));
        await expect(page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true })).toBeVisible();
        await expect(draft).toHaveValue(unsent);
        await expect(draft).toBeFocused();
        await expect(page).toHaveURL(address);
        expect((await state(page, id)).session.messages.map(({ role, content }) => [role, content])).toEqual(
          [initial, ...followUps].flatMap((text, index) => [['user', text], ['assistant', `Live reading prefix. Completed turn ${index + 1}.`]]));
        const terminals = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(cwd)}`);
        expect(await terminals.json()).toEqual([expect.objectContaining({ id: terminalId, cwd, status: 'running' })]);
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        expect(calls.get(key)).toBe(3);
        const queueWrite = `POST /api/agent/runs/${run.id}/queue`;
        expect(writes).toEqual([queueWrite, queueWrite]);
        if (reduced) await assertReducedDraft();
        await capture('completed');
        if (reduced) {
          await signals(page, { height, offsetTop: 0 });
          await expect(chat).not.toHaveAttribute('data-mobile-keyboard', 'true');
          await expect(draft).toBeFocused();
          await expect(draft).toHaveValue(unsent);
          await expect(page).toHaveURL(address);
          expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
          expect((await draft.boundingBox())!.y + (await draft.boundingBox())!.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
          expect(writes).toEqual([queueWrite, queueWrite]);
          await capture('restored');
        }
      } finally {
        await Promise.all([1, 2, 3].map(attempt => gate(`${key}-finish-${attempt}`)));
        if (terminalId) await page.request.delete(`${base}/api/terminals/${terminalId}`);
      }
    });
  });
}

for (const [locale, theme, width, height] of [['fr', 'light', 320, 640], ['en', 'dark', 390, 844]] as const) {
  test.describe(`native virtual history above dock ${locale}/${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test('copies the exact older hit from a bounded virtual history window', async ({ page }, testInfo) => {
      const manager = await getSessionManager();
      const session = await create(page, 'Virtual history and terminal');
      const replyText = 'Saved answer — début.\n\nExact final line — finÉté.';
      let terminalId: string | undefined;
      try {
        let target: string | undefined;
        for (let index = 0; index < 166; index++) {
          const entry = await manager.addMessageWithId(session.id, {
            role: index % 2 ? 'assistant' : 'user',
            content: index === 41 ? replyText : `Historical entry ${index}`,
          });
          if (index === 41) target = entry;
        }
        expect(target).toBeTruthy();
        const address = `${base}/chat/${session.id}?cwd=${encodeURIComponent(cwd)}#${target}`;
        const reads: string[] = [];
        page.on('request', request => {
          const url = new URL(request.url());
          if (url.pathname === `/api/sessions/${session.id}/messages`) reads.push(url.search);
        });
        await page.addInitScript(value => localStorage.setItem('ai-harness-locale', value), locale);
        await page.goto(address);
        const fr = locale === 'fr';
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const log = page.getByRole('log');
        await expect(log).toHaveAttribute('data-virtualized', 'true');
        const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
        await draft.fill('Unsent virtual history draft — été');
        const launch = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
        await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).tap();
        const created = await launch;
        expect(created.status()).toBe(201);
        terminalId = (await created.json() as { id: string }).id;
        const dock = page.getByRole('region', { name: 'Terminal', exact: true });
        await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
        const xterm = await dock.locator('.xterm').elementHandle();
        const writes: string[] = [];
        page.on('request', request => {
          const { pathname } = new URL(request.url());
          if (pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(request.method())
            && pathname !== `/api/terminals/${terminalId}/resize`) writes.push(`${request.method()} ${pathname}`);
        });
        await moveTerminalToDock(page, fr);
        const reply = log.locator(`article[id="${target}"]`);
        const copy = reply.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
        const frame = (await log.boundingBox())!;
        expect(frame.y + frame.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
        expect(await log.locator('.virtual-message-row').count()).toBeLessThan(45);
        const read = async (target: typeof copy) => {
          const offset = await target.evaluate(element => {
            const rect = element.getBoundingClientRect();
            const bounds = element.closest('[role="log"]')!.getBoundingClientRect();
            return Math.round(rect.top + rect.height / 2 - bounds.top - bounds.height / 2);
          });
          await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
          await page.mouse.wheel(0, offset);
          await expect(target).toBeInViewport({ ratio: 1 });
        };
        await read(reply.getByText('Exact final line — finÉté.'));
        await read(copy);
        const box = (await copy.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        expect(await copy.evaluate(element => {
          const rect = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        })).toBe(true);
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
        await copy.tap();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(replyText);
        await expect(copy).toBeFocused();
        await expect(reply.getByRole('status')).toHaveText(fr ? 'Message copié.' : 'Message copied.');
        await page.screenshot({ path: testInfo.outputPath('virtual-history-copy.png'), animations: 'disabled', caret: 'hide' });
        expect(reads.map(query => Object.fromEntries(new URLSearchParams(query)))).toEqual([{ limit: '80', around: target }]);
        expect(writes).toEqual([]);
        await expect(draft).toHaveValue('Unsent virtual history draft — été');
        await expect(page).toHaveURL(address);
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        const terminals = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(cwd)}`);
        expect(await terminals.json()).toEqual([expect.objectContaining({ id: terminalId, cwd, status: 'running' })]);
      } finally {
        if (terminalId) await page.request.delete(`${base}/api/terminals/${terminalId}`);
        await page.goto('about:blank');
        await manager.delete(session.id);
      }
    });
  });
}

for (const [locale, theme, width, height] of [['fr', 'light', 320, 640], ['en', 'dark', 390, 844]] as const) {
  test.describe(`native long reply above dock ${locale}/${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test('reads both ends of a saved reply and copies it exactly without terminal input', async ({ page }, testInfo) => {
      const { id, key } = await begin(page, 'longdock');
      let terminalId: string | undefined;
      try {
        const fr = locale === 'fr';
        if (fr) await selectLiveLocale(page, locale);
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
        const draftText = 'Unsent — brouillon été';
        const address = page.url();
        await draft.fill(draftText);
        const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
        await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).tap();
        const response = await created;
        expect(response.status()).toBe(201);
        terminalId = (await response.json() as { id: string }).id;
        const dock = page.getByRole('region', { name: 'Terminal', exact: true });
        await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
        const xterm = await dock.locator('.xterm').elementHandle();
        const writes: string[] = [];
        page.on('request', request => {
          const pathname = new URL(request.url()).pathname;
          if (/^\/api\/(agent\/(runs|commands)|terminals)(\/|$)/.test(pathname) && request.method() !== 'GET'
            && pathname !== `/api/terminals/${terminalId}/resize`) writes.push(`${request.method()} ${pathname}`);
        });
        await moveTerminalToDock(page, fr);
        const original = (await state(page, id)).run;
        expect(original.phase).toBe('streaming');
        await gate(key + '-finish');
        await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
        const log = page.getByRole('log');
        const reply = log.locator('.message.assistant');
        const copy = reply.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
        const first = reply.getByText('First paragraph — début.', { exact: true });
        const last = reply.getByText('Last paragraph — finÉté.', { exact: true });
        await expect(log).toHaveAttribute('aria-busy', 'false');
        await expect(last).toBeAttached();
        const back = page.getByRole('button', { name: fr ? 'Revenir en bas' : 'Back to bottom', exact: true });
        if (await back.isVisible()) await back.tap();
        await expect.poll(() => log.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(1);
        await expect(first).not.toBeInViewport();
        const frame = (await log.boundingBox())!;
        expect(frame.y + frame.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
        const read = async (target: typeof first) => {
          await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
          for (let step = 0; step < 3; step++) {
            const offset = await target.evaluate(element => {
              const rect = element.getBoundingClientRect();
              const bounds = element.closest('[role="log"]')!.getBoundingClientRect();
              return rect.top >= bounds.top && rect.bottom <= bounds.bottom ? 0
                : Math.round(rect.top + rect.height / 2 - bounds.top - bounds.height / 2);
            });
            if (!offset) break;
            const before = await log.evaluate(element => element.scrollTop);
            await page.mouse.wheel(0, offset);
            await expect.poll(() => log.evaluate(element => element.scrollTop)).not.toBe(before);
          }
          await expect(target).toBeInViewport({ ratio: 1 });
          expect(await target.evaluate(element => {
            const rect = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          })).toBe(true);
        };
        await read(first);
        await expect(last).not.toBeInViewport();
        await page.screenshot({ path: testInfo.outputPath('long-dock-start.png'), animations: 'disabled', caret: 'hide' });
        await read(last);
        await expect(first).not.toBeInViewport();
        await page.screenshot({ path: testInfo.outputPath('long-dock-end.png'), animations: 'disabled', caret: 'hide' });
        await read(copy);
        const copyBox = (await copy.boundingBox())!;
        expect(copyBox.width).toBeGreaterThanOrEqual(44);
        expect(copyBox.height).toBeGreaterThanOrEqual(44);
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
        await copy.tap();
        await expect(copy).toBeFocused();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`Live reading prefix. \n\n${longDockReply}`);
        await expect(reply.getByRole('status')).toHaveText(fr ? 'Message copié.' : 'Message copied.');
        await page.screenshot({ path: testInfo.outputPath('long-dock-copy.png'), animations: 'disabled', caret: 'hide' });
        expect((await state(page, id)).run).toMatchObject({ id: original.id, phase: 'completed' });
        expect(calls.get(key)).toBe(1);
        expect(writes).toEqual([]);
        const terminals = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(cwd)}`);
        expect(await terminals.json()).toEqual([expect.objectContaining({ id: terminalId, cwd, status: 'running' })]);
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        await expect(draft).toHaveValue(draftText);
        await expect(page).toHaveURL(address);
      } finally {
        await gate(key + '-finish');
        if (terminalId) await page.request.delete(`${base}/api/terminals/${terminalId}`);
      }
    });
  });
}

for (const [locale, theme, width, height, reduced] of [['fr', 'light', 320, 640, 400], ['en', 'dark', 390, 844, 505]] as const) {
  test.describe(`native phone model and dock ${locale}/${width}`, () => {
    // The test owns the delayed Files module request, not the service worker.
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    test('keeps follow-up, Recall and targeted Stop above the active PTY', async ({ page }, testInfo) => {
      await installViewportSignals(page);
      // Leave enough history to swipe without crossing the near-bottom threshold.
      const { id, key } = await begin(page, 'plain', 'Message composer', locale === 'fr' ? 'Earlier work.\n'.repeat(48) : undefined);
      let terminalId: string | undefined;
      try {
        const fr = locale === 'fr';
        if (fr) await selectLiveLocale(page, locale);
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
        const stopModel = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
        const queue = page.getByRole('button', { name: fr ? 'Ajouter' : 'Queue', exact: true });
        const text = fr ? 'Garder ce brouillon — été' : 'Keep this draft — summer';
        await expect(page.getByRole('log')).toContainText('Live reading prefix.');
        await draft.fill(text);
        await page.locator('.queue-mode').selectOption('follow-up');
        const address = page.url();
        const run = (await state(page, id)).run;
        expect(run.phase).toBe('streaming');
        const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('aih-open-terminal', { detail: { dock: true } })));
        const response = await created;
        expect(response.status()).toBe(201);
        terminalId = (await response.json() as { id: string }).id;
        const dock = page.getByRole('region', { name: 'Terminal', exact: true });
        await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
        const xterm = await dock.locator('.xterm').elementHandle();
        const writes: string[] = [];
        page.on('request', request => {
          const pathname = new URL(request.url()).pathname;
          if (/^\/api\/agent\/(runs|commands)(\/|$)/.test(pathname) && request.method() !== 'GET') writes.push(`${request.method()} ${pathname}`);
        });
        const files = page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
        const panelAsset = /\/assets\/WorkspacePanel-[^/]+\.js$/;
        let releasePanel!: () => void;
        const held = new Promise<void>(resolve => { releasePanel = resolve; });
        let requested = false;
        await page.route(panelAsset, async route => { requested = true; await held; await route.continue(); }, { times: 1 });
        try {
          await files.press('Enter');
          const pending = page.locator('.workspace-panel-loading');
          await expect(pending.getByRole('status')).toBeVisible();
          await expect.poll(() => requested).toBe(true);
          await expect(files).toBeFocused();
          const cancel = pending.getByRole('button', { name: fr ? 'Annuler' : 'Cancel', exact: true });
          const close = pending.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
          const tabOrder: string[] = [];
          let reachedClose = false;
          for (let i = 0; i < 16; i++) {
            await page.keyboard.press('Tab');
            tabOrder.push(await page.evaluate(() => {
              const element = document.activeElement;
              return element?.getAttribute('aria-label') || (element instanceof HTMLButtonElement ? element.textContent?.trim() : '') || element?.tagName || '';
            }));
            if (await close.evaluate(element => element === document.activeElement)) reachedClose = true;
            if (await cancel.evaluate(element => element === document.activeElement)) break;
          }
          await writeFile(testInfo.outputPath('pending-files-tab-order.json'), JSON.stringify(tabOrder, null, 2));
          expect(reachedClose, `Tab order from Files: ${tabOrder.join(' → ')}`).toBe(true);
          await expect(cancel).toBeFocused();
          await page.screenshot({ path: testInfo.outputPath('pending-files-escape.png'), animations: 'disabled', caret: 'hide' });
          await page.keyboard.press('Escape');
          await expect(pending).toHaveCount(0);
          await expect(files).toBeFocused();
          await expect(files).toHaveAttribute('aria-expanded', 'false');
          await expect(draft).toHaveValue(text);
          await expect(page).toHaveURL(address);
          expect((await state(page, id)).run).toMatchObject({ id: run.id, phase: 'streaming' });
          expect(writes).toEqual([]);
          expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
          await page.screenshot({ path: testInfo.outputPath('pending-files-escaped.png'), animations: 'disabled', caret: 'hide' });
        } finally { releasePanel(); }
        for (const control of [draft, queue, stopModel]) {
          const box = (await control.boundingBox())!;
          expect(box.y + box.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
          await control.click({ trial: true });
        }
        await queue.tap();
        const pane = page.getByRole('region', { name: fr ? 'Messages en attente' : 'Pending agent messages', exact: true });
        const recall = pane.getByRole('button', { name: text, exact: true });
        const clear = pane.getByRole('button', { name: fr ? 'Vider les files' : 'Clear queues', exact: true });
        await expect(recall).toBeVisible();
        await expect(draft).toHaveValue('');
        await page.screenshot({ path: testInfo.outputPath('pending-phone-dock.png'), animations: 'disabled', caret: 'hide' });
        const queued = (await state(page, id)).run;
        expect(queued).toMatchObject({ id: run.id, phase: 'streaming', steerQueue: [], followUpQueue: [{ kind: 'follow-up', content: text }] });
        for (const control of [stopModel, recall, clear]) {
          const box = (await control.boundingBox())!;
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
          expect(await control.evaluate(element => {
            const rect = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          })).toBe(true);
        }
        const log = page.getByRole('log');
        const transcript = (await log.boundingBox())!;
        expect(transcript.height).toBeGreaterThanOrEqual(64);
        for (const control of [recall, clear]) {
          const box = (await control.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
        const reply = log.getByText('Live reading prefix.', { exact: true });
        if (fr) {
          await log.evaluate(element => { element.scrollTop = 0; });
          await expect.poll(() => log.evaluate(element => element.scrollTop)).toBe(0);
          const initialScroll = await log.evaluate(element => {
            element.addEventListener('scrollend', () => element.setAttribute('data-swipe-ended', ''), { once: true });
            return element.scrollTop;
          });
          const dockY = (await dock.boundingBox())!.y;
          const touch = await page.context().newCDPSession(page);
          const x = Math.round(transcript.x + transcript.width / 2);
          try {
            await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: Math.floor(transcript.y + transcript.height - 4) }] });
            for (const offset of [transcript.height / 2, 4]) {
              await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: Math.ceil(transcript.y + offset) }] });
            }
            await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          } finally { await touch.detach(); }
          await expect.poll(() => log.evaluate(element => element.scrollTop)).toBeGreaterThan(initialScroll);
          // Activate the separate Return control after the native gesture, not during its fling.
          await expect(log).toHaveAttribute('data-swipe-ended', '');
          expect((await dock.boundingBox())!.y).toBe(dockY);
          expect(writes).toEqual([`POST /api/agent/runs/${run.id}/queue`]);
          const back = page.getByRole('button', { name: 'Revenir en bas', exact: true });
          await expect(back).toBeVisible();
          await page.screenshot({ path: testInfo.outputPath('pending-phone-dock-swipe.png'), animations: 'disabled', caret: 'hide' });
          expect((await log.boundingBox())!.height).toBeGreaterThanOrEqual(64);
          const box = (await back.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(box.y + box.height).toBeLessThanOrEqual(dockY);
          await back.tap();
          await expect(back).toHaveCount(0);
          await expect.poll(() => log.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(1);
          expect(writes).toEqual([`POST /api/agent/runs/${run.id}/queue`]);
          await page.screenshot({ path: testInfo.outputPath('pending-phone-dock-return.png'), animations: 'disabled', caret: 'hide' });
          const copy = log.locator('.message.assistant').getByRole('button', { name: 'Copier', exact: true });
          const copyBox = (await copy.boundingBox())!;
          expect(copyBox.width).toBeGreaterThanOrEqual(44);
          expect(copyBox.height).toBeGreaterThanOrEqual(44);
          await expect(copy).toBeInViewport({ ratio: 1 });
          await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
          await page.evaluate(async () => {
            const clipboard = navigator.clipboard;
            await clipboard.writeText('Synthetic clipboard sentinel');
            Object.defineProperty(clipboard, 'writeText', { configurable: true, value: () => {
              Reflect.deleteProperty(clipboard, 'writeText');
              return Promise.reject(new DOMException('Synthetic clipboard refusal', 'NotAllowedError'));
            } });
          });
          const status = log.locator('.message.assistant').getByRole('status');
          for (const [feedback, clipboard, capture] of [
            ['Impossible de copier ce message.', 'Synthetic clipboard sentinel', 'copy-refused'],
            ['Message copié.', 'Live reading prefix. ', 'copy'],
          ] as const) {
            await copy.tap();
            await expect(copy).toBeFocused();
            await expect(status).toHaveText(feedback);
            expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(clipboard);
            expect(writes).toEqual([`POST /api/agent/runs/${run.id}/queue`]);
            await page.screenshot({ path: testInfo.outputPath(`pending-phone-dock-${capture}.png`), animations: 'disabled', caret: 'hide' });
            expect(await status.evaluate(element => {
              const range = document.createRange();
              range.selectNodeContents(element);
              const text = range.getBoundingClientRect();
              const log = element.closest('[role="log"]')!.getBoundingClientRect();
              return { text: element.textContent, fits: text.height > 0 && text.top >= log.top && text.bottom <= log.bottom && text.left >= log.left && text.right <= log.right };
            })).toEqual({ text: feedback, fits: true });
            await expect(reply).toBeInViewport({ ratio: 1 });
            await expect(copy).toBeInViewport({ ratio: 1 });
          }
          await expect(status).toBeEmpty();
        } else {
          await reply.evaluate(element => {
            const scroller = element.closest<HTMLElement>('[role="log"]')!;
            scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
          });
        }
        await expect(reply).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: testInfo.outputPath('pending-phone-dock-tail.png'), animations: 'disabled', caret: 'hide' });
        const queuePath = `/api/agent/runs/${run.id}/queue`;
        await recall.tap();
        await expect(draft).toHaveValue(text);
        await expect(draft).toBeFocused();
        expect((await state(page, id)).run.followUpQueue).toEqual(queued.followUpQueue);
        expect(writes).toEqual([`POST ${queuePath}`]);
        const second = fr ? 'Deuxième suivi — déjà prêt' : 'Second follow-up — ready';
        await draft.fill(second);
        await queue.tap();
        const recallSecond = pane.getByRole('button', { name: second, exact: true });
        await expect(recallSecond).toBeVisible();
        const both = (await state(page, id)).run.followUpQueue;
        expect(both.map(item => item.content)).toEqual([text, second]);
        await recallSecond.tap();
        await expect(draft).toHaveValue(second);
        await recall.tap();
        await expect(draft).toHaveValue(text);
        await expect(draft).toBeFocused();
        expect((await state(page, id)).run.followUpQueue).toEqual(both);
        await signals(page, { height: reduced, offsetTop: 16 });
        const chat = page.locator('.chat-view');
        await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
        await page.screenshot({ path: testInfo.outputPath('pending-phone-dock-keyboard.png'), animations: 'disabled', caret: 'hide' });
        for (const control of [draft, stopModel, recall, recallSecond, clear]) {
          expect(await control.evaluate(element => {
            const box = element.getBoundingClientRect(), viewport = visualViewport!;
            return box.top >= viewport.offsetTop && box.bottom <= viewport.offsetTop + viewport.height
              && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
          })).toBe(true);
        }
        for (const control of [recall, recallSecond, clear]) {
          await expect(control).toBeInViewport({ ratio: 1 });
          const box = (await control.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(await control.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
        }
        await expect(draft).toBeFocused();
        await expect(draft).toHaveValue(text);
        await clear.tap();
        await expect(pane).toHaveCount(0);
        expect((await state(page, id)).run).toMatchObject({ id: run.id, phase: 'streaming', steerQueue: [], followUpQueue: [] });
        expect(writes).toEqual([`POST ${queuePath}`, `POST ${queuePath}`, `DELETE ${queuePath}`]);
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        await draft.tap();
        await signals(page, { height: reduced, offsetTop: 16 });
        await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
        await expect(draft).toHaveValue(text);
        await page.screenshot({ path: testInfo.outputPath('cleared-phone-dock-keyboard.png'), animations: 'disabled', caret: 'hide' });
        await stopModel.tap();
        await expect.poll(async () => (await state(page, id)).run).toMatchObject({ id: run.id, phase: 'stopped' });
        expect(writes).toEqual([`POST ${queuePath}`, `POST ${queuePath}`, `DELETE ${queuePath}`, `POST /api/agent/runs/${run.id}/stop`]);
        await signals(page, { height, offsetTop: 0 });
        await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
        await page.screenshot({ path: testInfo.outputPath('stopped-phone-dock-restored.png'), animations: 'disabled', caret: 'hide' });
        await expect(draft).toHaveValue(text);
        await expect(page).toHaveURL(address);
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        const terminals = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(cwd)}`);
        expect(terminals.ok()).toBe(true);
        expect(await terminals.json()).toEqual([expect.objectContaining({ id: terminalId, cwd, status: 'running' })]);
        expect(calls.get(key)).toBe(1);
      } finally {
        await gate(key + '-finish');
        if (terminalId) await page.request.delete(`${base}/api/terminals/${terminalId}`);
      }
    });
  });
}

for (const [locale, theme, width, height] of [['fr', 'light', 320, 640], ['en', 'dark', 390, 844]] as const) {
  test.describe(`native offline phone dock ${locale}/${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme: theme });
    test('keeps the composer and running terminal above the offline notice', async ({ page }, testInfo) => {
      const { id, key } = await begin(page, 'plain');
      const fr = locale === 'fr';
      let terminalId: string | undefined;
      try {
        if (fr) await selectLiveLocale(page, locale);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.getByRole('log')).toContainText('Live reading prefix.');
        const address = page.url();
        const run = (await state(page, id)).run;
        expect(run.phase).toBe('streaming');
        const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
        await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).tap();
        const response = await created;
        expect(response.status()).toBe(201);
        terminalId = (await response.json() as { id: string }).id;
        const dock = page.getByRole('region', { name: 'Terminal', exact: true });
        const rows = dock.locator('.xterm-rows');
        await expect(rows).toContainText(/[$#]/);
        await moveTerminalToDock(page, fr);
        const xterm = await dock.locator('.xterm').elementHandle();
        const input = async (data: string) => {
          const result = await page.request.post(`${base}/api/terminals/${terminalId}/input`, { data: { data } });
          expect(result.status()).toBe(200);
        };
        await input("dock_value=original; printf 'PTY_%s\\n' READY\r");
        await expect(rows).toContainText('PTY_READY');
        const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
        const queue = page.getByRole('button', { name: fr ? 'Ajouter' : 'Queue', exact: true });
        const stopModel = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
        const hide = dock.getByRole('button', { name: fr ? 'Masquer le terminal' : 'Hide terminal', exact: true });
        await page.locator('.queue-mode').selectOption('follow-up');
        const text = fr ? 'Brouillon gardé — été' : 'Draft kept — summer';
        await draft.fill(text);
        const notice = page.locator('.pwa-status');
        const writes: string[] = [], resizes: string[] = [];
        page.on('request', request => {
          const pathname = new URL(request.url()).pathname;
          if (!/^\/api\/(agent\/(runs|commands)|terminals)(\/|$)/.test(pathname) || request.method() === 'GET') return;
          const change = `${request.method()} ${pathname}`;
          if (pathname.startsWith('/api/terminals/') && pathname.endsWith('/resize')) resizes.push(change);
          else writes.push(change);
        });
        const capture = (name: string) => page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled', caret: 'hide' });
        await capture('online');
        await page.context().setOffline(true);
        try {
          await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
          await expect(draft).toBeFocused();
          await expect(draft).toHaveValue(text);
          await capture('offline');
          const dockBox = (await dock.boundingBox())!, noticeBox = (await notice.boundingBox())!;
          expect(dockBox.y + dockBox.height, 'Dock must end above the offline notice').toBeLessThanOrEqual(noticeBox.y);
          await expect(notice).toBeInViewport({ ratio: 1 });
          await expect(dock).toBeInViewport({ ratio: 1 });
          for (const control of [draft, queue, stopModel]) {
            const box = (await control.boundingBox())!;
            expect(box.y + box.height).toBeLessThanOrEqual(dockBox.y);
            await expect(control).toBeInViewport({ ratio: 1 });
            await control.click({ trial: true });
          }
          await hide.click({ trial: true });
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
          expect(writes).toEqual([]);
        } finally { await page.context().setOffline(false); }
        await expect(notice).toHaveCount(0);
        await expect(draft).toBeFocused();
        await expect(draft).toHaveValue(text);
        await input("printf 'PTY_%s\\n' \"$dock_value\"\r");
        await expect(rows).toContainText('PTY_original');
        await stopModel.tap();
        await expect.poll(async () => (await state(page, id)).run).toMatchObject({ id: run.id, phase: 'stopped' });
        await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click({ trial: true });
        await expect(draft).toHaveValue(text);
        await expect(page).toHaveURL(address);
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        const terminals = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(cwd)}`);
        expect(terminals.ok()).toBe(true);
        expect(await terminals.json()).toEqual([expect.objectContaining({ id: terminalId, cwd, status: 'running' })]);
        expect(writes).toEqual([`POST /api/agent/runs/${run.id}/stop`]);
        expect(resizes.filter(change => change !== `POST /api/terminals/${terminalId}/resize`)).toEqual([]);
        expect(calls.get(key)).toBe(1);
        await capture('reconnected');
      } finally {
        await gate(key + '-finish');
        if (terminalId) await page.request.delete(`${base}/api/terminals/${terminalId}`);
      }
    });
  });
}

for (const [locale, theme, width] of [['fr', 'light', 390], ['en', 'dark', 1440]] as const) {
  test.describe(`native shared workspace tabs ${locale}/${width}`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: width < 960, isMobile: width < 960, colorScheme: theme });
    test('selects file and real PTYs from one strip without changing the model run', async ({ page }, testInfo) => {
      const { id, key } = await begin(page, 'plain');
      const terminals: string[] = [];
      try {
        const fr = locale === 'fr';
        if (fr) await selectLiveLocale(page, locale);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.getByRole('log')).toContainText('Live reading prefix.');
        const address = page.url();
        const original = (await state(page, id)).run;
        expect(original.phase).toBe('streaming');
        const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
        await draft.fill('Unsent shared workspace — été');
        await page.keyboard.press('Control+Shift+F');
        const explorer = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
        await explorer.getByRole('button', { name: 'side-read-fixture.txt', exact: true }).click();
        const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
        const source = reader.locator('.source-view');
        await expect(source).toContainText('Disposable side read marker.');
        const sharedOpen = async () => {
          if (fr) {
            await reader.getByRole('button', { name: 'Retour aux fichiers', exact: true }).tap();
            await expect(explorer.getByRole('button', { name: 'side-read-fixture.txt', exact: true })).toBeFocused();
          }
          await explorer.locator('.panel-header-actions button:last-child').click();
          await explorer.getByRole('button', { name: fr ? 'Ouvrir le terminal depuis l’explorateur' : 'Open terminal from file explorer', exact: true }).click();
        };
        const created = async (action: () => Promise<void>) => {
          const response = page.waitForResponse(item => new URL(item.url()).pathname === '/api/terminals' && item.request().method() === 'POST');
          await action();
          const result = await response;
          expect(result.status()).toBe(201);
          terminals.push((await result.json() as { id: string }).id);
        };
        await created(sharedOpen);
        const dock = page.getByRole('region', { name: 'Terminal', exact: true });
        const output = dock.locator('.xterm-rows');
        const fixtureInput = async (terminal: string, data: string) => {
          expect((await page.request.post(`${base}/api/terminals/${terminal}/input`, { data: { data } })).status()).toBe(200);
        };
        await expect(output).toContainText(/[$#]/);
        await fixtureInput(terminals[0]!, "owned=original; printf 'SHARED_%s\\n' ONE\r");
        await expect(output).toContainText('SHARED_ONE');
        await created(() => dock.getByRole('button', { name: fr ? 'Nouveau terminal' : 'New terminal', exact: true }).click());
        await expect(output).toContainText(/[$#]/);
        await fixtureInput(terminals[1]!, "printf 'SHARED_%s\\n' TWO\r");
        await expect(output).toContainText('SHARED_TWO');
        const strip = reader.getByRole('tablist', { name: fr ? 'Onglets du workspace' : 'Workspace tabs', exact: true });
        const file = strip.getByRole('tab', { name: 'side-read-fixture.txt', exact: true });
        const first = strip.getByRole('tab', { name: 'Terminal 1', exact: true });
        const second = strip.getByRole('tab', { name: 'Terminal 2', exact: true });
        await expect(strip.getByRole('tab')).toHaveCount(3);
        await expect(second).toHaveAttribute('aria-selected', 'true');
        if (!fr) {
          const resize = reader.getByRole('separator', { name: 'Resize workspace pane', exact: true });
          await expect(resize).toBeVisible();
          const before = Number(await resize.getAttribute('aria-valuenow'));
          await resize.press('ArrowLeft');
          await expect(resize).toHaveAttribute('aria-valuenow', String(before + 12));
          const box = (await resize.boundingBox())!;
          const x = box.x + box.width / 2, y = box.y + box.height / 2;
          await page.mouse.move(x, y); await page.mouse.down();
          await page.mouse.move(x - 48, y, { steps: 4 }); await page.mouse.up();
          await expect(resize).toHaveAttribute('aria-valuenow', String(before + 60));
          const maximize = reader.getByRole('button', { name: 'Maximize workspace pane', exact: true });
          const xterm = await dock.locator('.xterm').elementHandle();
          const terminalNow = async () => (await page.request.get(`${base}/api/terminals/${terminals[1]}`)).json();
          const columnsBefore = (await terminalNow()).cols;
          await maximize.press('Enter');
          await expect(dock).toHaveCSS('width', `${width - 1}px`);
          await expect.poll(async () => (await terminalNow()).cols).toBeGreaterThan(columnsBefore);
          await expect(output).toContainText('SHARED_TWO');
          await page.screenshot({ path: testInfo.outputPath('terminal-reader-maximized.png'), animations: 'disabled', caret: 'hide' });
          const escapeInput = page.waitForRequest(request => request.method() === 'POST'
            && new URL(request.url()).pathname === `/api/terminals/${terminals[1]}/input`);
          await dock.locator('.xterm-helper-textarea').press('Escape');
          expect((await escapeInput).postDataJSON()).toEqual({ data: '\u001b' });
          const restore = reader.getByRole('button', { name: 'Restore workspace pane', exact: true });
          await restore.focus();
          await page.keyboard.press('Escape');
          await expect(maximize).toBeFocused();
          await expect(resize).toHaveAttribute('aria-valuenow', String(before + 60));
          expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
          await expect(page.getByText('Live reading prefix.', { exact: true })).toBeInViewport({ ratio: 1 });
          await page.screenshot({ path: testInfo.outputPath('workspace-tabs-desktop.png'), animations: 'disabled', caret: 'hide' });
        }
        const mutations: string[] = [], sourceReads: string[] = [];
        page.on('request', request => {
          const path = new URL(request.url()).pathname;
          if (path === '/api/files/content') sourceReads.push(request.url());
          if (request.method() !== 'GET' && (/^\/api\/agent\/(runs|commands)(\/|$)/.test(path)
            || (path.startsWith('/api/terminals') && !terminals.some(terminal => path === `/api/terminals/${terminal}/resize`)))) mutations.push(`${request.method()} ${path}`);
        });
        await file.press('ArrowRight');
        await expect(first).toBeFocused();
        await expect(first).toHaveAttribute('aria-selected', 'true');
        await expect(file).toHaveAttribute('aria-selected', 'false');
        await expect(output).toContainText('SHARED_ONE');
        const xterm = await dock.locator('.xterm').elementHandle();
        await first.press('ArrowLeft');
        await expect(file).toBeFocused();
        await expect(source).toContainText('Disposable side read marker.');
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        await first.press('Enter');
        if (!fr) await reader.getByRole('button', { name: 'Maximize workspace pane', exact: true }).press('Enter');
        await moveTerminalToDock(page, fr);
        await expect(reader.getByRole('dialog')).toHaveCount(0);
        await expect(source).toBeVisible();
        const sidebarHidden = !fr && await page.locator('.app.sidebar-hidden').count() === 1;
        if (sidebarHidden) await page.keyboard.press('Control+Shift+S');
        const targetWidth = fr ? 844 : width;
        if (fr) await page.setViewportSize({ width: targetWidth, height: 420 });
        await expect.poll(async () => (await dock.boundingBox())!.width).toBeLessThan(targetWidth);
        const dockedWidth = (await dock.boundingBox())!.width;
        const pty = async () => {
          const response = await page.request.get(`${base}/api/terminals/${terminals[0]}`);
          expect(response.status()).toBe(200);
          return await response.json() as { cols: number; rows: number; id: string; cwd: string; status: string };
        };
        const fittedColumns = async () => {
          const size = await pty();
          return dock.locator('.terminal-surface').evaluate((surface, { cols, rows }) => {
            const screen = surface.querySelector('.xterm-screen')!.getBoundingClientRect();
            const frame = surface.getBoundingClientRect(), css = getComputedStyle(surface);
            const scrollbar = surface.querySelector<HTMLElement>('.scrollbar.vertical')?.offsetWidth ?? 0;
            const slackX = frame.right - screen.right - parseFloat(css.paddingRight) - scrollbar;
            const slackY = frame.bottom - screen.bottom - parseFloat(css.paddingBottom);
            const rowCount = surface.querySelectorAll('.xterm-rows > div').length;
            return rowCount === rows && slackX >= -1 && slackX <= screen.width / cols + 1
              && slackY >= -1 && slackY <= screen.height / rows + 1 ? cols : 0;
          }, size);
        };
        await expect.poll(fittedColumns).toBeGreaterThan(0);
        const dockedColumns = (await pty()).cols;
        const wide = dock.getByRole('button', { name: fr ? 'Terminal en pleine largeur' : 'Full-width terminal', exact: true });
        await expect(wide).toHaveAttribute('aria-pressed', 'false');
        await page.screenshot({ path: testInfo.outputPath('terminal-docked.png'), animations: 'disabled', caret: 'hide' });
        if (fr) await wide.tap(); else await wide.press('Enter');
        await expect(wide).toHaveAttribute('aria-pressed', 'true');
        if (!fr) await expect(wide).toBeFocused();
        await expect.poll(async () => {
          const box = (await dock.boundingBox())!;
          return [box.x, box.width];
        }).toEqual([0, targetWidth]);
        await expect.poll(fittedColumns).toBeGreaterThan(dockedColumns);
        const wideColumns = (await pty()).cols;
        await expect.poll(pty).toMatchObject({ id: terminals[0], cwd, status: 'running', cols: wideColumns });
        await expect(file).toBeInViewport({ ratio: 1 });
        await expect(source.getByText('Disposable side read marker.', { exact: true })).toBeInViewport({ ratio: 1 });
        const stopModel = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
        await stopModel.click({ trial: true });
        await testInfo.attach('terminal-width', { contentType: 'application/json', body: JSON.stringify({
          dockedWidth, dockedColumns, wideWidth: (await dock.boundingBox())!.width, wideColumns,
        }) });
        await page.screenshot({ path: testInfo.outputPath('terminal-full-width.png'), animations: 'disabled', caret: 'hide' });
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
        const ink = await output.getByText('SHARED_ONE', { exact: true }).evaluate(line => {
          const range = document.createRange(); range.selectNodeContents(line);
          return range.getBoundingClientRect().toJSON() as DOMRect;
        });
        await page.mouse.move(ink.left + 1, ink.y + ink.height / 2);
        await page.mouse.down();
        await page.mouse.move(ink.right + 1, ink.y + ink.height / 2, { steps: 10 });
        await page.mouse.up();
        await dock.locator('.xterm-helper-textarea').press('Control+Shift+C');
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('SHARED_ONE');
        await wide.press('Enter');
        await expect(wide).toBeFocused();
        await expect(wide).toHaveAttribute('aria-pressed', 'false');
        await expect.poll(async () => (await dock.boundingBox())!.width).toBe(dockedWidth);
        await expect.poll(fittedColumns).toBe(dockedColumns);
        if (!fr) {
          const resizePath = `**/api/terminals/${terminals[0]}/resize`;
          const held = Promise.withResolvers<void>();
          const screen = dock.locator('.xterm-screen');
          const gridWidth = (await screen.boundingBox())!.width;
          await page.route(resizePath, async route => {
            if (route.request().postDataJSON().cols !== wideColumns) return route.continue();
            const response = await route.fetch();
            await held.promise;
            await route.fulfill({ response });
          });
          try {
            await wide.press('Enter');
            await expect.poll(pty).toMatchObject({ cols: wideColumns });
            await wide.press('Enter');
            await expect.poll(async () => (await screen.boundingBox())!.width).toBe(gridWidth);
            expect((await pty()).cols).toBe(wideColumns);
            held.resolve();
            await expect.poll(fittedColumns).toBe(dockedColumns);
          } finally {
            held.resolve();
            await page.unroute(resizePath);
          }
        }
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
        expect(sourceReads).toEqual([]);
        expect(mutations).toEqual([]);
        if (sidebarHidden) await page.keyboard.press('Control+Shift+S');
        await moveTerminalToReader(page, fr);
        await file.press('End');
        await expect(second).toBeFocused();
        await page.setViewportSize(fr ? { width: 320, height: 844 } : { width: 844, height: 420 });
        await expect(second).toBeFocused();
        await expect(second).toBeInViewport({ ratio: 1 });
        await expect(output).toContainText('SHARED_TWO');
        await second.press('ArrowLeft');
        await expect(first).toBeFocused();
        await expect(output).toContainText('SHARED_ONE');
        await page.screenshot({ path: testInfo.outputPath('workspace-tabs.png'), animations: 'disabled', caret: 'hide' });
        await dock.getByRole('button', { name: fr ? 'Masquer le terminal' : 'Hide terminal', exact: true }).press('Enter');
        await expect(dock).toHaveCount(0);
        await expect(file).toBeFocused();
        await expect(source).toContainText('Disposable side read marker.');
        await sharedOpen();
        await expect(first).toHaveAttribute('aria-selected', 'true');
        await fixtureInput(terminals[0]!, "printf 'SHARED_%s\\n' \"$owned\"\r");
        await expect(output).toContainText('SHARED_original');
        const list = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(cwd)}`).then(response => response.json());
        expect(list).toHaveLength(2);
        expect(list).toEqual(expect.arrayContaining(terminals.map(terminal => expect.objectContaining({ id: terminal, cwd, status: 'running' }))));
        await expect(file).toHaveAttribute('aria-selected', 'false');
        expect(sourceReads).toEqual([]);
        expect(mutations).toEqual([]);
        await file.press('End');
        const closeSecond = dock.getByRole('button', { name: fr ? 'Fermer Terminal 2' : 'Close Terminal 2', exact: true });
        page.once('dialog', dialog => dialog.dismiss());
        await closeSecond.press('Enter');
        await expect(second).toHaveAttribute('aria-selected', 'true');
        expect(mutations).toEqual([]);
        page.once('dialog', dialog => dialog.accept());
        await closeSecond.press('Enter');
        await expect(second).toHaveCount(0);
        await expect(first).toHaveAttribute('aria-selected', 'true');
        await expect(dock.getByRole('button', { name: fr ? 'Fermer Terminal 1' : 'Close Terminal 1', exact: true })).toBeFocused();
        await expect(output).toContainText('SHARED_original');
        expect(mutations.splice(0)).toEqual([`DELETE /api/terminals/${terminals[1]}`]);
        const restoredXterm = await dock.locator('.xterm').elementHandle();
        await first.press('Home');
        await expect(file).toBeFocused();
        await first.press('Enter');
        await moveTerminalToDock(page, fr);
        await file.press('Delete');
        await expect(reader).toHaveCount(0);
        await expect(dock.getByRole('button', { name: 'Terminal 1', exact: true })).toBeVisible();
        await explorer.getByRole('searchbox').press('Escape');
        await expect(explorer).toHaveCount(0);
        await page.setViewportSize({ width, height: 844 });
        const reply = page.getByText('Live reading prefix.', { exact: true });
        await reply.scrollIntoViewIfNeeded();
        await expect(reply).toBeInViewport({ ratio: 1 });
        expect(await reply.evaluate(element => {
          const box = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        })).toBe(true);
        await stopModel.click({ trial: true });
        expect(await restoredXterm?.evaluate(element => element.isConnected)).toBe(true);
        await expect(draft).toHaveValue('Unsent shared workspace — été');
        await expect(page).toHaveURL(address);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect((await state(page, id)).run).toMatchObject({ id: original.id, phase: 'streaming' });
        expect(mutations).toEqual([]);
        await stopModel.click();
        await expect.poll(async () => (await state(page, id)).run).toMatchObject({ id: original.id, phase: 'stopped' });
        expect(mutations).toEqual([`POST /api/agent/runs/${original.id}/stop`]);
      } finally {
        await gate(key + '-finish');
        for (const terminal of terminals) await page.request.delete(`${base}/api/terminals/${terminal}`);
      }
    });
  });
}

for (const [locale, theme, width] of [['fr', 'light', 1060], ['en', 'dark', 1440]] as const) {
  test(`native model Stop with Files and live dock ${locale}/${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const { id, key } = await begin(page, 'plain');
    let terminalId: string | undefined;
    try {
      await openNavigation(page);
      if (locale === 'fr') await selectLiveLocale(page, locale);
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const fr = locale === 'fr';
      const stop = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
      const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      const text = fr ? 'Garder ce brouillon — été' : 'Keep this draft — summer';
      await expect(stop).toBeVisible();
      await expect(page.getByRole('log')).toContainText('Live reading prefix.');
      await draft.fill(text);
      const address = page.url();
      const run = (await state(page, id)).run;
      expect(run.phase).toBe('streaming');
      const writes: string[] = [], reads: string[] = [];
      page.on('request', request => {
        const url = new URL(request.url());
        if (/^\/api\/agent\/(runs|commands)(\/|$)/.test(url.pathname) && request.method() !== 'GET') writes.push(`${request.method()} ${url.pathname}`);
        if (url.pathname === '/api/files/content' && request.method() === 'GET') reads.push(url.searchParams.get('path') ?? '');
      });
      const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
      await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).click();
      const response = await created;
      expect(response.status()).toBe(201);
      terminalId = (await response.json() as { id: string }).id;
      const dock = page.getByRole('region', { name: 'Terminal', exact: true });
      await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
      const xterm = await dock.locator('.xterm').elementHandle();
      await moveTerminalToDock(page, fr);
      await page.evaluate(() => window.dispatchEvent(new Event('aih-show-files')));
      await page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true })
        .getByRole('button', { name: 'side-read-fixture.txt', exact: true }).click();
      const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
      const source = reader.getByText('Disposable side read marker.', { exact: true });
      await expect(source).toBeInViewport({ ratio: 1 });
      await page.mouse.move(0, 0);
      await page.screenshot({ path: testInfo.outputPath('model-files-dock.png'), animations: 'disabled', caret: 'hide' });
      const queue = page.getByRole('button', { name: fr ? 'Ajouter' : 'Queue', exact: true });
      for (const control of [draft, stop, queue]) {
        const box = (await control.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
        await control.click({ trial: true });
      }
      expect(writes).toEqual([]);
      const queuePath = `/api/agent/runs/${run.id}/queue`;
      await page.locator('.queue-mode').selectOption('follow-up');
      await queue.click();
      const pending = page.getByRole('region', { name: fr ? 'Messages en attente' : 'Pending agent messages', exact: true });
      const recall = pending.getByRole('button', { name: text, exact: true });
      const clear = pending.getByRole('button', { name: fr ? 'Vider les files' : 'Clear queues', exact: true });
      await expect(recall).toBeVisible();
      await expect(draft).toHaveValue('');
      const queued = (await state(page, id)).run;
      expect(queued).toMatchObject({ id: run.id, phase: 'streaming', steerQueue: [],
        followUpQueue: [{ kind: 'follow-up', content: text, blocks: [{ type: 'text', text }] }] });
      expect(writes).toEqual([`POST ${queuePath}`]);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: testInfo.outputPath('pending-files-dock.png'), animations: 'disabled', caret: 'hide' });
      expect(await pending.evaluate(element => {
        const headings = [...element.querySelectorAll('strong')].map(heading => heading.getBoundingClientRect());
        const button = element.querySelector('section button')!;
        return {
          headingsFit: [...element.querySelectorAll('strong')].every(heading => heading.scrollWidth <= heading.clientWidth),
          headingsSeparate: headings[0]!.right < headings[1]!.left || headings[0]!.bottom < headings[1]!.top,
          recallFits: button.scrollWidth <= button.clientWidth,
        };
      })).toEqual({ headingsFit: true, headingsSeparate: true, recallFits: true });
      const log = page.getByRole('log');
      const transcript = (await log.boundingBox())!;
      expect(transcript.height).toBeGreaterThanOrEqual(100);
      await page.mouse.move(transcript.x + transcript.width / 2, transcript.y + transcript.height / 2);
      await page.mouse.wheel(0, 900);
      await expect(log.getByText('Live reading prefix.', { exact: true })).toBeInViewport({ ratio: 1 });
      await page.mouse.move(0, 0);
      await page.screenshot({ path: testInfo.outputPath('pending-files-dock-tail.png'), animations: 'disabled', caret: 'hide' });
      if (!fr) {
        await page.setViewportSize({ width, height: 600 });
        await page.screenshot({ path: testInfo.outputPath('pending-files-dock-short.png'), animations: 'disabled', caret: 'hide' });
        const dockTop = (await dock.boundingBox())!.y;
        for (const control of [draft, stop, recall, clear, reader.getByRole('link', { name: 'Download', exact: true })]) {
          expect(await control.evaluate((element, edge) => {
            const box = element.getBoundingClientRect();
            return box.top >= 0 && box.bottom <= edge && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
          }, dockTop)).toBe(true);
        }
        expect(await recall.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
        await expect(source).toBeInViewport({ ratio: 1 });
      }
      for (const control of [recall, clear]) {
        const box = (await control.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual((await dock.boundingBox())!.y);
        await control.click({ trial: true });
      }
      await recall.press('Enter');
      await expect(draft).toHaveValue(text);
      await expect(draft).toBeFocused();
      expect((await state(page, id)).run.followUpQueue).toEqual(queued.followUpQueue);
      expect(writes).toEqual([`POST ${queuePath}`]);
      await clear.press('Enter');
      await expect(pending).toHaveCount(0);
      expect((await state(page, id)).run).toMatchObject({ id: run.id, phase: 'streaming', steerQueue: [], followUpQueue: [] });
      if (!fr) {
        await (await page.context().newCDPSession(page)).send('Emulation.setTouchEmulationEnabled', { enabled: true });
        await page.setViewportSize({ width: 390, height: 900 });
        await expect(source).toBeInViewport({ ratio: 1 });
        await expect(stop).toBeHidden();
        await reader.getByRole('button', { name: 'Back to files', exact: true }).click();
        await expect(draft).toHaveValue(text);
        await expect(stop).toBeInViewport({ ratio: 1 });
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
      }
      await stop.click();
      await expect.poll(async () => (await state(page, id)).run).toMatchObject({ id: run.id, phase: 'stopped' });
      if (!fr) await page.setViewportSize({ width, height: 600 });
      expect(writes).toEqual([`POST ${queuePath}`, `DELETE ${queuePath}`, `POST /api/agent/runs/${run.id}/stop`]);
      await expect(draft).toHaveValue(text);
      await expect(page).toHaveURL(address);
      if (!fr) await page.screenshot({ path: testInfo.outputPath('stopped-files-dock-short.png'), animations: 'disabled', caret: 'hide' });
      await expect(source).toBeInViewport({ ratio: 1 });
      expect(reads).toEqual(['side-read-fixture.txt']);
      expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
      await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
      const terminals = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(cwd)}`);
      expect(terminals.ok()).toBe(true);
      expect(await terminals.json()).toEqual([expect.objectContaining({ id: terminalId, cwd, status: 'running' })]);
      expect(calls.get(key)).toBe(1);
    } finally {
      await gate(key + '-finish');
      if (terminalId) await page.request.delete(`${base}/api/terminals/${terminalId}`);
    }
  });
}

const commandAssetTest = test.extend({ serviceWorkers: 'block' });
commandAssetTest('native phone command Stop cancels only the explicit shell command even without its styles', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.route('**/assets/command-run-card-*.css', route => route.abort());
  const { id, key } = await begin(page, 'plain');
  const modelStop = page.getByRole('button', { name: 'Stop model', exact: true });
  await expect(modelStop).toBeVisible();
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const commandText = `printf 'running é'; while [ ! -f '${key}-command-tail' ]; do sleep 0.05; done; printf ' + tail'; sleep 30`;
  const output = 'running é + tail';
  let releaseEvents!: () => void;
  const eventGate = new Promise<void>(resolve => { releaseEvents = resolve; });
  await page.route('**/api/agent/commands/*/events?*', async route => {
    await eventGate;
    await route.continue();
  });
  await composer.fill(`!!${commandText}`);
  const stylesheetFailure = page.waitForEvent('requestfailed', { predicate: r => /\/assets\/command-run-card-[^/]+\.css$/.test(r.url()) });
  const admitted = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/agent/commands');
  let command: ShellCommandSnapshot;
  try {
    await page.getByRole('button', { name: 'Queue', exact: true }).click();
    const response = await admitted;
    expect(response.status()).toBe(202);
    command = await response.json();
    expect(command).toMatchObject({ command: commandText, sessionId: id, cwd, excludedFromContext: true });
    expect(command.lastSequence).toBe(0);
    // Force the opening snapshot to include output that is also replayed from zero.
    await expect.poll(async () => {
      const snapshot = await (await page.request.get(`${base}/api/agent/commands/${command.id}`)).json();
      return { output: snapshot.output, lastSequence: snapshot.lastSequence };
    }).toEqual({ output: 'running é', lastSequence: 1 });
  } finally { releaseEvents(); }
  const card = page.locator('.command-run');
  await expect(card.locator('code')).toHaveText(`$ ${commandText}`);
  await expect(card.locator('pre')).toContainText('running é');
  await gate(key + '-command-tail');
  await expect(card.locator('pre')).toHaveText(output);
  await stylesheetFailure;
  const stop = card.getByRole('button', { name: 'Stop command', exact: true });
  const cancelled = page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/agent/commands/${command.id}`);
  await stop.click();
  expect((await cancelled).ok()).toBe(true);
  await expect(card).toContainText('cancelled');
  await expect(modelStop).toBeVisible();
  expect((await state(page, id)).run.phase).toBe('streaming');
  await gate(key + '-finish');
  await expect(page.getByText('Canonical reading complete.', { exact: false })).toBeVisible();
  expect(calls.get(key)).toBe(1);
  await expect.poll(async () => (await (await page.request.get(`${base}/api/sessions/${id}`)).json()).commands?.[0]?.exitCode).toBe(130);
  await page.reload();
  await selectLiveLocale(page, 'fr');
  const saved = page.locator('.message.command');
  await expect(saved.locator('.message-role')).toHaveText(commandText);
  await expect(saved.locator('pre')).toHaveText(output);
  await expect(saved.locator('footer')).toContainText('Code de sortie : 130');
});

for (const [locale, theme, width, height, hideDock] of [
  ['fr', 'light', 1280, 900], ['en', 'dark', 1440, 900],
  ['fr', 'light', 320, 640, true], ['en', 'dark', 390, 844, true],
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
] as const) test.describe(`native side drafts above the dock ${locale}/${width}${width < 960 && !hideDock ? ' with the dock visible' : ''}`, () => {
  const phone = width < 960;
  test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  test(hideDock ? 'hides the dock to stop only the side run, then restores the original PTY and drafts' : 'stops only the side run without discarding either draft or the PTY', async ({ page }, testInfo) => {
    const { id, key } = await begin(page, 'sideparent');
    const sideKey = `dock-side-${key}`;
    const fr = locale === 'fr';
    let terminalId: string | undefined;
    try {
      if (!phone) await openNavigation(page);
      if (fr) await selectLiveLocale(page, locale);
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByRole('log')).toContainText('Live reading prefix.');
      const address = page.url();
      const originalRun = (await state(page, id)).run;
      expect(originalRun.phase).toBe('streaming');
      const savedSide = await page.request.post(`${base}/api/sessions/${id}/side-chats`, { data: {} });
      expect(savedSide.status()).toBe(201);
      const { id: sideId } = await savedSide.json();
      const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
      await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).click();
      const response = await created;
      expect(response.status()).toBe(201);
      terminalId = (await response.json()).id;
      const dock = page.getByRole('region', { name: 'Terminal', exact: true });
      await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
      const xterm = await dock.locator('.xterm').elementHandle();
      const writes: string[] = [];
      page.on('request', request => {
        const { pathname } = new URL(request.url());
        // A visible settled side reply can acknowledge its own tail, not the parent.
        if (request.method() === 'POST' && pathname === '/api/sessions/ui-state/read'
          && request.postDataJSON().sessionId === sideId && request.postDataJSON().cwd === cwd) return;
        if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())
          && pathname !== `/api/terminals/${terminalId}/resize`) writes.push(`${request.method()} ${pathname}`);
      });
      await moveTerminalToDock(page, fr);
      const sideName = fr ? 'Chats latéraux' : 'Side chats';
      const open = page.getByRole('button', { name: sideName, exact: true });
      const openSide = async () => {
        if (phone) await page.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions', exact: true }).press('Enter');
        await open.press('Enter');
      };
      const mainDraft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      await mainDraft.fill('Parent draft — été');
      await openSide();
      const pane = page.getByRole('complementary', { name: sideName, exact: true });
      const sideDraft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
      await expect(sideDraft).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('side-dock-open.png'), animations: 'disabled', caret: 'hide' });
      const hitTests = (control: typeof mainDraft) => control.evaluate(element => {
        const box = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      });
      const aboveDock = async (control: typeof mainDraft) => {
        const box = (await control.boundingBox())!;
        expect(box.y + box.height, 'The visible control must stay above the dock').toBeLessThanOrEqual((await dock.boundingBox())!.y);
        expect(await hitTests(control)).toBe(true);
      };
      if (hideDock) {
        await dock.getByRole('button', { name: fr ? 'Masquer le terminal' : 'Hide terminal', exact: true }).tap();
        await expect(dock).toHaveCount(0);
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(false);
        await expect(sideDraft).toBeInViewport({ ratio: 1 });
        expect(await sideDraft.evaluate(element => {
          const box = element.getBoundingClientRect();
          return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element;
        })).toBe(true);
      } else {
        if (!phone) await aboveDock(mainDraft);
        await aboveDock(sideDraft);
      }
      await sideDraft.fill('Side draft — à relire');
      await expect(sideDraft).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(pane).toHaveCount(0);
      await expect(mainDraft).toBeFocused();
      await expect(mainDraft).toHaveValue('Parent draft — été');
      if (!hideDock) await aboveDock(mainDraft);
      await openSide();
      await expect(sideDraft).toHaveValue('Side draft — à relire');
      await page.screenshot({ path: testInfo.outputPath('side-dock-restored.png'), animations: 'disabled', caret: 'hide' });
      const assertOriginalPty = async () => {
        const terminals = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(cwd)}`);
        expect(await terminals.json()).toEqual([expect.objectContaining({ id: terminalId, cwd, status: 'running' })]);
      };
      await expect(page).toHaveURL(address);
      await assertOriginalPty();
      expect((await state(page, id)).run).toMatchObject({ id: originalRun.id, phase: 'streaming' });
      expect((await state(page, sideId)).run).toBeFalsy();
      expect(calls.get(key)).toBe(1);
      expect(writes).toEqual([]);

      await sideDraft.fill(`side:${sideKey}`);
      const send = pane.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
      if (phone) await send.tap(); else await send.click();
      await expect(pane.getByRole('log')).toContainText('Live side prefix.');
      const sideRun = (await state(page, sideId)).run;
      expect(sideRun.phase).toBe('streaming');
      expect(sideRun.id).not.toBe(originalRun.id);
      await sideDraft.fill('Unsent side follow-up — été');
      const stopSide = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
      if (phone) {
        if (hideDock) await expect(dock).toHaveCount(0);
        const box = (await stopSide.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        for (const control of [stopSide, sideDraft]) {
          await expect(control).toBeInViewport({ ratio: 1 });
          expect(await hitTests(control)).toBe(true);
        }
      }
      if (!hideDock) {
        await aboveDock(stopSide);
        await aboveDock(sideDraft);
        expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
      }
      if (phone && !hideDock) expect((await pane.getByRole('log').boundingBox())!.height).toBeGreaterThanOrEqual(64);
      await page.screenshot({ path: testInfo.outputPath('side-dock-both-running.png'), animations: 'disabled', caret: 'hide' });
      if (phone) await stopSide.tap(); else await stopSide.click();
      await expect(stopSide).toHaveCount(0);
      expect((await state(page, sideId)).run).toMatchObject({ id: sideRun.id, phase: 'stopped' });
      await expect(sideDraft).toHaveValue('Unsent side follow-up — été');
      await page.screenshot({ path: testInfo.outputPath('side-dock-side-stopped.png'), animations: 'disabled', caret: 'hide' });
      if (phone) {
        await sideDraft.focus();
        await page.keyboard.press('Escape');
        await expect(pane).toHaveCount(0);
        await expect(mainDraft).toBeFocused();
        if (hideDock) {
          await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).tap();
          await moveTerminalToDock(page, fr);
        }
        await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
        await aboveDock(mainDraft);
        await page.screenshot({ path: testInfo.outputPath('side-dock-reopened.png'), animations: 'disabled', caret: 'hide' });
      }
      await expect(mainDraft).toHaveValue('Parent draft — été');
      await expect(page).toHaveURL(address);
      expect(await xterm?.evaluate(element => element.isConnected)).toBe(!hideDock);
      await assertOriginalPty();
      expect((await state(page, id)).run).toMatchObject({ id: originalRun.id, phase: 'streaming' });
      expect(writes).toEqual(['POST /api/agent/runs', `POST /api/agent/runs/${sideRun.id}/stop`]);
      expect(calls.get(key)).toBe(1);
      expect(calls.get(sideKey)).toBe(1);
    } finally {
      await Promise.all([gate(`${key}-finish`), gate(`${sideKey}-finish`)]);
      if (terminalId) await page.request.delete(`${base}/api/terminals/${terminalId}`);
    }
  });
});

for (const [locale, theme, width, height] of [
  ['fr', 'light', 667, 320], ['en', 'dark', 844, 390],
] as const) test.describe(`native side Stop in short landscape ${locale}/${width}`, () => {
  const fr = locale === 'fr';
  test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, colorScheme: theme });
  test('keeps reading and stops only the side run without losing either draft', async ({ page }, testInfo) => {
    const { id, key } = await begin(page, 'sideparent');
    const sideKey = `landscape-side-${key}`;
    try {
      if (fr) await selectLiveLocale(page, locale);
      await expect(page.locator('.chat-view').getByRole('log')).toContainText('Live reading prefix.');
      const address = page.url();
      const parentRun = (await state(page, id)).run;
      expect(parentRun.phase).toBe('streaming');
      const parent = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      await parent.fill('Parent draft — été');
      const saved = await page.request.post(`${base}/api/sessions/${id}/side-chats`, { data: {} });
      expect(saved.status()).toBe(201);
      const { id: sideId } = await saved.json();
      const sideName = fr ? 'Chats latéraux' : 'Side chats';
      const action = page.getByRole('button', { name: sideName, exact: true });
      const more = page.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions', exact: true });
      if (!(await action.isVisible())) await more.tap();
      await action.tap();
      const pane = page.getByRole('complementary', { name: sideName, exact: true });
      const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
      const log = pane.getByRole('log');
      const stops: string[] = [];
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (request.method() === 'POST' && /^\/api\/agent\/runs\/[^/]+\/stop$/.test(path)) stops.push(path);
      });
      await draft.fill(`side:${sideKey}`);
      await pane.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).tap();
      await expect(log).toContainText('Live side prefix.');
      const sideRun = (await state(page, sideId)).run;
      expect(sideRun.phase).toBe('streaming');
      expect(sideRun.id).not.toBe(parentRun.id);
      await draft.fill('Side draft — à relire');
      const stopSide = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
      await page.screenshot({ path: testInfo.outputPath('side-landscape-running.png'), animations: 'disabled', caret: 'hide' });
      expect((await log.boundingBox())!.height).toBeGreaterThanOrEqual(64);
      for (const control of [draft, stopSide]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        expect(await control.evaluate(node => {
          const box = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        })).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await stopSide.tap();
      await expect(stopSide).toHaveCount(0);
      expect((await state(page, sideId)).run).toMatchObject({ id: sideRun.id, phase: 'stopped' });
      await expect(draft).toHaveValue('Side draft — à relire');
      await page.screenshot({ path: testInfo.outputPath('side-landscape-stopped.png'), animations: 'disabled', caret: 'hide' });
      await draft.focus();
      await page.keyboard.press('Escape');
      await expect(pane).toHaveCount(0);
      await expect(parent).toBeFocused();
      await expect(parent).toHaveValue('Parent draft — été');
      await expect(page).toHaveURL(address);
      expect((await state(page, id)).run).toMatchObject({ id: parentRun.id, phase: 'streaming' });
      expect(stops).toEqual([`/api/agent/runs/${sideRun.id}/stop`]);
      expect(calls.get(key)).toBe(1);
      expect(calls.get(sideKey)).toBe(1);
    } finally { await Promise.all([gate(`${key}-finish`), gate(`${sideKey}-finish`)]); }
  });
});

test('family opens the empty native side pane without creating a conversation or stopping the parent', async ({ page }) => {
  const { id, key } = await begin(page, 'sideparent');
  try {
    await expect(page.getByRole('log')).toContainText('Live reading prefix.');
    const address = page.url();
    const family = page.getByRole('button', { name: 'Conversation family · Child agents: 0', exact: true });
    const mainDraft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await mainDraft.fill('Keep the parent draft');
    const writes: string[] = [];
    page.on('request', request => { if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url()); });
    await family.press('Enter');
    const shortcut = page.getByRole('button', { name: 'Open side chats', exact: true });
    await expect(shortcut).toBeVisible(); await shortcut.press('Enter');
    const pane = page.getByRole('complementary', { name: 'Side chats', exact: true });
    const close = pane.getByRole('button', { name: 'Close side chat panel', exact: true });
    await expect(close).toBeFocused();
    await expect(pane).toContainText('No side chats yet.');
    await expect(page).toHaveURL(address);
    expect(await (await page.request.get(`${base}/api/sessions/${id}/side-chats`)).json()).toEqual([]);
    await page.keyboard.press('Enter');
    await expect(pane).toHaveCount(0);
    await expect(mainDraft).toBeFocused(); await expect(mainDraft).toHaveValue('Keep the parent draft');
    expect(writes).toEqual([]);
    expect((await state(page, id)).run.phase).toBe('streaming'); expect(calls.get(key)).toBe(1);
  } finally { await gate(`${key}-finish`); }
});

test('a side pane reads inherited tool output and images without dispatching tools or changing the parent', async ({ page }) => {
  await page.addInitScript(() => {
    let attempt = 0;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => {
        if (++attempt === 1) throw new Error('Fixture denies the first copy');
        Reflect.set(window, '__aihSideCopy', text);
      },
    } });
  });
  const { id } = await begin(page, 'richside');
  await gate(`${id}-tool`); await gate(`${id}-finish`);
  await expect(page.getByRole('heading', { name: 'Durable answer' })).toBeVisible();
  const created = await page.request.post(`${base}/api/sessions/${id}/side-chats`, { data: {} });
  expect(created.status()).toBe(201); const side = await created.json();
  const manager = await getSessionManager();
  for (let i = 0; i < 83; i++) await manager.addMessage(side.id, { role: i % 2 ? 'assistant' : 'user', content: `Side page row ${String(i).padStart(3, '0')}` });
  const address = page.url(), count = calls.get(id);
  await page.getByRole('button', { name: 'Side chats', exact: true }).click();
  const pane = page.getByRole('complementary', { name: 'Side chats' });
  const log = pane.getByRole('log');
  await expect(log).toContainText('Side page row 082');
  await expect(log).not.toContainText('Native structured result');
  const composer = pane.getByRole('textbox', { name: 'Side chat message' });
  await composer.fill('Draft stays in this side chat while reading');
  const earlier = pane.getByRole('button', { name: 'Load earlier messages', exact: true });
  await expect(earlier).toBeVisible();
  const pageRead = page.waitForRequest(r => new URL(r.url()).pathname === `/api/sessions/${side.id}/messages`);
  await earlier.click();
  const request = await pageRead, params = new URL(request.url()).searchParams;
  expect(params.get('before')).toBeTruthy(); expect(params.get('limit')).toBe('80');
  expect(params.get('expectedCwd')).toBe(cwd); expect(params.get('expectedSideParentId')).toBe(id);
  await expect(log).not.toContainText('Side page row 082');
  await expect(pane.getByText('Side chat starts here')).toBeVisible();
  await expect(log).toContainText('Native structured result');
  await expect(pane.getByRole('img', { name: 'reading.png' })).toBeVisible();
  // The graph copies displayable blocks, not the parent's private execution metadata.
  await expect(page.locator('.chat-view .generic-tool-progress[data-status="completed"]')).toBeVisible();
  const sideState = await state(page, side.id);
  const history = await (await request.response())!.json() as { messages: Message[] };
  const tool = history.messages.find(message => message.role === 'tool');
  expect(tool).toBeDefined(); expect(tool).not.toHaveProperty('metadata.toolProgress');
  await expect(pane.locator('.generic-tool-progress')).toHaveCount(0);
  await expect(pane.getByRole('table')).toContainText('Ready');
  const answer = log.locator('article').filter({ has: page.getByRole('heading', { name: 'Durable answer' }) });
  await expect(answer).toHaveCount(1);
  const copy = answer.getByRole('button', { name: 'Copy message', exact: true });
  await expect(copy).toBeVisible(); await copy.focus(); await page.keyboard.press('Enter');
  const messageCopyStatus = answer.locator('.side-message-copy').getByRole('status');
  await expect(messageCopyStatus).toHaveText('Could not copy this message.');
  expect(await page.evaluate(() => Reflect.get(window, '__aihSideCopy'))).toBeUndefined();
  await page.keyboard.press('Enter'); await expect(messageCopyStatus).toHaveText('Message copied.');
  const raw = history.messages.find(message => message.content.includes('## Durable answer'))?.content;
  expect(raw).toContain('```json'); expect(await page.evaluate(() => Reflect.get(window, '__aihSideCopy'))).toBe(raw);
  await expect(copy).toBeFocused();
  const reasoning = answer.locator('details.reasoning-block');
  expect(history.messages.find(message => message.content === raw)?.blocks?.find(block => block.type === 'reasoning')).toMatchObject({ text: savedReasoning });
  await expect(reasoning).toHaveCount(1);
  await expect(reasoning.getByText(savedReasoning, { exact: true })).toBeHidden();
  const summary = reasoning.locator('summary'); await summary.focus(); await page.keyboard.press('Enter');
  await expect(reasoning.getByText(savedReasoning, { exact: true })).toBeVisible();
  await expect(reasoning.getByRole('button', { name: /notes\.md/ })).toHaveCount(0);
  await reasoning.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await page.evaluate(() => Reflect.get(window, '__aihSideCopy'))).toBe(savedReasoning);
  const result = log.locator('details.tool-block');
  await expect(result).toHaveCount(1);
  const expand = result.getByRole('button', { name: 'Show complete output' });
  await expect(expand).toBeVisible(); await expect(log).not.toContainText('Complete marker');
  await expand.focus(); await page.keyboard.press('Enter');
  await expect(result).toContainText('Complete marker notes.md:14');
  await expect(result.getByRole('button', { name: /notes\.md/ })).toHaveCount(0);
  await result.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(result.getByRole('status')).toHaveText('Output copied.');
  const complete = `[Structured result]\n{"verified":true,"count":2}\n${longToolResult}`;
  expect(tool!.blocks?.find(block => block.type === 'tool_result')).toMatchObject({ truncated: true, fullContent: complete });
  expect(await page.evaluate(() => Reflect.get(window, '__aihSideCopy'))).toBe(complete);
  const downloaded = page.waitForEvent('download');
  await result.getByRole('button', { name: 'Download', exact: true }).click();
  expect(await readFile((await (await downloaded).path())!, 'utf8')).toBe(complete);
  await expect(composer).toHaveValue('Draft stays in this side chat while reading');
  await expect(pane.getByRole('button', { name: 'Latest messages', exact: true })).toBeVisible();
  await pane.getByRole('button', { name: 'Latest messages', exact: true }).click();
  await expect(log).toContainText('Side page row 082'); await expect(log).not.toContainText('Native structured result');
  await expect(composer).toHaveValue('Draft stays in this side chat while reading');
  await expect(page).toHaveURL(address);
  const olderId = history.messages.find(message => message.content === 'Side page row 000')!.id;
  const around = page.waitForRequest(r => new URL(r.url()).searchParams.get('around') === olderId);
  await page.goto(`${address}&side=${encodeURIComponent(side.id)}&sideMessage=${encodeURIComponent(olderId)}`);
  const scope = new URL((await around).url()).searchParams;
  expect(scope.get('expectedCwd')).toBe(cwd); expect(scope.get('expectedSideParentId')).toBe(id);
  await expect(log.locator('article[aria-current="location"]')).toContainText('Side page row 000');
  await expect(composer).toHaveValue('Draft stays in this side chat while reading');
  expect(calls.get(id)).toBe(count); expect(sideState.run).toBeFalsy();
});

for (const [locale, theme, width, height] of [['fr', 'light', 320, 640], ['en', 'dark', 1440, 900]] as const) {
  const fr = locale === 'fr';
  test.describe(`native short side history ${locale}/${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: fr, isMobile: fr, colorScheme: theme });
    test('keeps focus on Latest after clearing an in-window anchor', async ({ page }, testInfo) => {
      await page.addInitScript(({ locale, theme }) => {
        localStorage.setItem('ai-harness-locale', locale);
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
      }, { locale, theme });
      const parent = await create(page, 'Short side history parent');
      const manager = await getSessionManager();
      await manager.addMessage(parent.id, { role: 'user', content: 'Shared parent note.' });
      const side = await namedSide(page, parent.id, 'Short side history');
      const anchor = (await manager.addMessageWithId(side.id, { role: 'assistant', content: 'Exact anchor — été' }))!;
      await manager.addMessage(side.id, { role: 'assistant', content: 'Latest reply — été' });
      const parentAddress = `${base}/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}`;
      const parentDraft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      await page.goto(parentAddress);
      await parentDraft.fill('Parent draft — été');
      const address = `${parentAddress}&side=${encodeURIComponent(side.id)}&sideMessage=${encodeURIComponent(anchor)}`;
      await page.goto(address);
      const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
      const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
      const latest = pane.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages', exact: true });
      const earlier = pane.getByRole('button', { name: fr ? 'Charger les messages précédents' : 'Load earlier messages', exact: true });
      const log = pane.getByRole('log');
      const current = log.locator('article[aria-current="location"]');
      await expect(current).toContainText('Exact anchor — été');
      await expect(earlier).toBeDisabled();
      await draft.fill('Side draft — été');
      const requests: string[] = [];
      page.on('request', request => {
        const { pathname } = new URL(request.url());
        if (pathname === `/api/sessions/${side.id}/messages` || (request.method() !== 'GET'
          && /^\/api\/(agent|sessions)\//.test(pathname) && pathname !== '/api/sessions/ui-state/read')) requests.push(pathname);
      });
      await latest.focus();
      await expect(latest).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(current).toHaveCount(0);
      await expect(log.getByText('Latest reply — été', { exact: true })).toBeInViewport();
      await expect(latest).toBeFocused();
      await expect(latest).toHaveAttribute('aria-disabled', 'true');
      await expect(page).toHaveURL(address);
      await expect(draft).toHaveValue('Side draft — été');
      await expect(parentDraft).toHaveValue('Parent draft — été');
      expect(requests).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath('short-side-latest.png'), animations: 'disabled', caret: 'hide' });
    });
  });
}

for (const [locale, theme, width] of [
  ['en', 'light', 1440], ['fr', 'dark', 1440], ['fr', 'light', 320], ['en', 'dark', 390],
] as const) test(`native side history anchor marker ${locale}/${width}`, async ({ page }, testInfo) => {
  const fr = locale === 'fr';
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ colorScheme: theme, forcedColors: 'active', reducedMotion: 'reduce' });
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
  }, { locale, theme });
  const parent = await create(page, 'Parent review');
  const manager = await getSessionManager();
  await manager.addMessage(parent.id, { role: 'user', content: 'Shared parent note.' });
  const side = await namedSide(page, parent.id, 'Side review');
  const target = fr ? 'Ancienne réponse — été' : 'Older answer — été';
  const anchor = (await manager.addMessageWithId(side.id, { role: 'assistant', content: target }))!;
  for (let i = 0; i < 80; i++) await manager.addMessage(side.id, { role: 'assistant', content: `Side entry ${i}` });
  const reads: Record<string, string>[] = [], writes: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === `/api/sessions/${side.id}/messages`) reads.push(Object.fromEntries(url.searchParams));
    if (request.method() !== 'GET' && /^(?:\/api\/agent\/(?:runs|commands)|\/api\/sessions\/)/.test(url.pathname)
      && url.pathname !== '/api/sessions/ui-state/read') writes.push(url.pathname);
  });
  const parentAddress = `${base}/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}`;
  const parentDraft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
  await page.goto(parentAddress);
  await parentDraft.fill('Parent draft — été');
  const address = `${parentAddress}&side=${encodeURIComponent(side.id)}&sideMessage=${encodeURIComponent(anchor)}`;
  await page.goto(address);
  const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
  const log = pane.getByRole('log');
  const current = log.locator('article[aria-current="location"]');
  const neighbor = log.locator('article:not([aria-current])').filter({ has: page.getByText('Side entry 0', { exact: true }) });
  const latest = pane.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages', exact: true });
  const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
  await expect(current).toContainText(target);
  await draft.fill('Side draft — été');
  await latest.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(latest).toBeFocused();
  await expect(latest).toHaveCSS('outline-style', 'solid');
  await expect(current).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('side-anchor-forced.png'), animations: 'disabled', caret: 'hide' });
  await expect(current).toHaveCSS('border-inline-start-width', '3px');
  await expect(neighbor).toHaveCSS('border-inline-start-width', '0px');
  await page.emulateMedia({ forcedColors: 'none' });
  await expect(current).toHaveCSS('border-inline-start-width', '0px');
  await page.screenshot({ path: testInfo.outputPath('side-anchor-ordinary.png'), animations: 'disabled', caret: 'hide' });
  await latest.press('Enter');
  await expect(current).toHaveCount(0);
  await expect(log).toContainText('Side entry 79');
  await expect(log).not.toContainText(target);
  await expect(draft).toHaveValue('Side draft — été');
  await expect(parentDraft).toHaveValue('Parent draft — été');
  await expect(page).toHaveURL(address);
  expect(reads).toEqual([{ limit: '80', around: anchor, expectedCwd: cwd, expectedSideParentId: parent.id }]);
  expect(writes).toEqual([]);
});

for (const [locale, theme, width, height] of [['fr', 'light', 320, 640], ['en', 'dark', 1440, 900]] as const) {
  test.describe(`native late side history ${locale}/${width}`, () => {
    const phone = width === 320, fr = locale === 'fr';
    test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone, colorScheme: theme });
    test('retires the held anchor on side tab A/B/A without replacing either draft', async ({ page }, testInfo) => {
      const parent = await create(page, 'Side history ownership');
      const manager = await getSessionManager();
      await manager.addMessage(parent.id, { role: 'user', content: 'Shared parent note.' });
      const createSide = async (title: string) => {
        const response = await page.request.post(`${base}/api/sessions/${parent.id}/side-chats`, { data: {} });
        expect(response.status()).toBe(201);
        const { id } = await response.json();
        await manager.update(id, { title });
        return id as string;
      };
      const a = await createSide('Review A'), b = await createSide('Review B');
      const marker = 'Retired anchor — été';
      const old = await manager.addMessageWithId(a, { role: 'assistant', content: marker });
      expect(old).toBeTruthy();
      for (let i = 0; i < 80; i++) await manager.addMessage(a, { role: 'assistant', content: `History A ${i}` });
      await manager.addMessage(b, { role: 'assistant', content: 'Only in B — été' });
      const address = `${base}/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}`;
      const sideAddress = (id: string) => `${address}&side=${encodeURIComponent(id)}`;
      const held = Promise.withResolvers<void>();
      const reads: Record<string, string>[] = [], mutations: string[] = [];
      let received = false, delivered = false;
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) && /^\/api\/(agent\/(runs|commands)|sessions)(\/|$)/.test(path)
          && path !== '/api/sessions/ui-state/read') mutations.push(`${request.method()} ${path}`);
      });
      await page.route(`**/api/sessions/${a}/messages?*`, async route => {
        const query = new URL(route.request().url()).searchParams;
        if (!query.has('around')) { await route.continue(); return; }
        reads.push(Object.fromEntries(query));
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        expect((await response.json()).messages).toContainEqual(expect.objectContaining({ id: old, content: marker }));
        received = true;
        await held.promise;
        try { await route.fulfill({ response }); } catch { /* The retired fetch may have been aborted. */ }
        delivered = true;
      });
      try {
        await page.goto(`${sideAddress(a)}&sideMessage=${encodeURIComponent(old!)}`);
        if (fr) await selectLiveLocale(page, locale);
        const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
        const log = pane.getByRole('log');
        const editor = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
        const tab = (name: string) => pane.getByRole('group').getByRole('button', { name, exact: true });
        const select = async (name: string) => { if (phone) await tab(name).tap(); else await tab(name).press('Enter'); };
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect.poll(() => received).toBe(true);
        await editor.fill('Parked A — été');
        await expect(log).not.toContainText(marker);
        await select('Review B');
        await expect(page).toHaveURL(sideAddress(b));
        await expect(log).toContainText('Only in B — été');
        await expect(editor).toHaveValue('');
        await editor.fill('Parked B — été');
        await select('Review A');
        await expect(page).toHaveURL(sideAddress(a));
        await expect(log).toContainText('History A 79');
        await expect(editor).toHaveValue('Parked A — été');
        await editor.focus();
        held.resolve();
        await expect.poll(() => delivered).toBe(true);
        await expect(log).not.toContainText(marker);
        await expect(log).not.toContainText('Only in B');
        await expect(editor).toHaveValue('Parked A — été');
        await expect(editor).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath('side-a-returned.png'), animations: 'disabled', caret: 'hide' });
        await select('Review B');
        await expect(page).toHaveURL(sideAddress(b));
        await expect(editor).toHaveValue('Parked B — été');
        await expect(log).toContainText('Only in B — été');
        expect(reads).toEqual([{ limit: '80', around: old, expectedCwd: cwd, expectedSideParentId: parent.id }]);
        expect(mutations).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('side-b-returned.png'), animations: 'disabled', caret: 'hide' });
      } finally { held.resolve(); await page.unrouteAll({ behavior: 'wait' }); }
    });
  });
}

for (const [locale, theme, width, height] of [['fr', 'light', 320, 640], ['en', 'dark', 1440, 900]] as const) {
  test.describe(`native side background settlement ${locale}/${width}`, () => {
    const phone = width === 320, fr = locale === 'fr';
    test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone, colorScheme: theme });
    test('settles A behind streaming B and preserves both drafts and Stop ownership', async ({ page }, testInfo) => {
      await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
      const manager = await getSessionManager();
      const parent = await manager.create({ cwd, title: 'Side run ownership', model: 'reading-model',
        providerConfig: { type: 'reading-upstream' } });
      await manager.addMessage(parent.id, { role: 'user', content: 'Shared parent note.' });
      const createSide = async (title: string) => {
        const response = await page.request.post(`${base}/api/sessions/${parent.id}/side-chats`, { data: {} });
        expect(response.status()).toBe(201);
        const { id } = await response.json();
        await manager.update(id, { title });
        return id as string;
      };
      const a = await createSide('Review A'), b = await createSide('Review B');
      const aKey = `background-a-${parent.id}`, bKey = `foreground-b-${parent.id}`;
      const sideAddress = (id: string) => `${base}/chat/${parent.id}?cwd=${encodeURIComponent(cwd)}&side=${encodeURIComponent(id)}`;
      const writes: string[] = [], readIds: string[] = [], sideLeases: string[] = [];
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (request.method() === 'POST' && path === '/api/sessions/ui-state/read') readIds.push(request.postDataJSON().sessionId);
        if ([a, b].some(id => path === `/api/agent/sessions/${id}/lease`)) sideLeases.push(path);
        if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) && /^\/api\/(agent\/(runs|commands)|sessions)(\/|$)/.test(path)
          && path !== '/api/sessions/ui-state/read') writes.push(`${request.method()} ${path}`);
      });
      try {
        await page.goto(sideAddress(a));
        const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
        const log = pane.getByRole('log');
        const editor = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
        const send = pane.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
        const stop = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
        const select = async (name: string) => {
          const tab = pane.getByRole('group').getByRole('button', { name, exact: true });
          if (phone) await tab.tap(); else await tab.press('Enter');
          await expect(tab).toHaveAttribute('aria-pressed', 'true');
        };
        const startSide = async (id: string, key: string, draft: string) => {
          await editor.fill(`side:${key}`);
          if (phone) await send.tap(); else await send.click();
          await expect(log).toContainText('Live side prefix.');
          const { run } = await state(page, id);
          expect(run.phase).toBe('streaming');
          await editor.fill(draft);
          return run.id as string;
        };
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const aRun = await startSide(a, aKey, 'Draft A — à relire');
        await select('Review B');
        await expect(page).toHaveURL(sideAddress(b));
        await expect(editor).toHaveValue('');
        const bRun = await startSide(b, bKey, 'Draft B — à garder');
        expect(aRun).not.toBe(bRun);
        expect((await state(page, a)).run).toMatchObject({ id: aRun, phase: 'streaming' });
        await gate(`${aKey}-finish`);
        await expect.poll(async () => (await state(page, a)).run.phase).toBe('completed');
        await expect(log).not.toContainText('Canonical side reply.');
        await expect(log).toContainText(`side:${bKey}`);
        await expect(editor).toHaveValue('Draft B — à garder');
        await expect(editor).toBeFocused();
        await expect(stop).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: testInfo.outputPath('side-b-streaming.png'), animations: 'disabled', caret: 'hide' });
        const family = page.getByRole('button', { name: fr ? /^Famille de conversations ·/ : /^Conversation family ·/ });
        const menu = page.getByRole('complementary', { name: fr ? 'Famille de conversations' : 'Conversation family', exact: true });
        const members = menu.getByRole('navigation', { name: fr ? 'Conversations de la famille' : 'Family conversations' });
        const reviewA = members.getByRole('link', { name: /Review A/ });
        const reviewB = members.getByRole('link', { name: /Review B/ });
        const unreadA = reviewA.getByRole('img', { name: fr ? 'Activité non lue' : 'Unread activity', exact: true });
        const openFamily = async () => { await family.press('Enter'); await expect(menu).toBeVisible(); };
        const closeFamily = async () => { await menu.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true }).press('Enter'); };
        await openFamily();
        await expect(unreadA).toBeVisible();
        await expect(reviewB.getByRole('img', { name: fr ? 'Agent en cours' : 'Agent running', exact: true })).toBeVisible();
        await expect(reviewB).toHaveAttribute('aria-current', 'true');
        expect(readIds).not.toContain(a);
        await page.screenshot({ path: testInfo.outputPath('family-side-unread.png'), animations: 'disabled', caret: 'hide' });
        const settled = await state(page, a);
        const earlier = settled.session.messages.find(message => message.content === `side:${aKey}`)!;
        const anchoredAddress = `${sideAddress(a)}&sideMessage=${encodeURIComponent(earlier.id)}`;
        await page.goto(anchoredAddress);
        await expect(log.locator('article[aria-current="location"]')).toContainText(`side:${aKey}`);
        await openFamily(); await expect(unreadA).toBeVisible(); expect(readIds).not.toContain(a);
        await closeFamily();
        const acknowledged = page.waitForResponse(response => response.url().endsWith('/api/sessions/ui-state/read')
          && response.request().postDataJSON().sessionId === a);
        await pane.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages', exact: true }).press('Enter');
        const receipt = await acknowledged; expect(receipt.status()).toBe(200);
        expect(await receipt.json()).toMatchObject({ sessionId: a, messageId: settled.session.messages.at(-1)?.id });
        await expect(page).toHaveURL(anchoredAddress);
        await openFamily(); await expect(reviewA).toBeVisible(); await expect(unreadA).toHaveCount(0);
        await closeFamily();
        await expect(log).toContainText('Live side prefix. Canonical side reply.');
        await expect(log).not.toContainText(bKey);
        await expect(editor).toHaveValue('Draft A — à relire');
        await expect(stop).toHaveCount(0);
        await page.screenshot({ path: testInfo.outputPath('side-a-settled.png'), animations: 'disabled', caret: 'hide' });
        await select('Review B');
        await expect(page).toHaveURL(sideAddress(b));
        await expect(log).toContainText('Live side prefix.');
        await expect(log).not.toContainText('Canonical side reply.');
        await expect(editor).toHaveValue('Draft B — à garder');
        expect((await state(page, b)).run).toMatchObject({ id: bRun, phase: 'streaming' });
        if (phone) await stop.tap(); else await stop.press('Enter');
        await expect(stop).toHaveCount(0);
        expect((await state(page, b)).run).toMatchObject({ id: bRun, phase: 'stopped' });
        expect((await state(page, a)).run).toMatchObject({ id: aRun, phase: 'completed' });
        expect((await state(page, parent.id)).run).toBeFalsy();
        expect(sideLeases).toEqual([]);
        expect(writes).toEqual(['POST /api/agent/runs', 'POST /api/agent/runs', `POST /api/agent/runs/${bRun}/stop`]);
        expect([calls.get(aKey), calls.get(bKey)]).toEqual([1, 1]);
      } finally { await Promise.all([gate(`${aKey}-finish`), gate(`${bKey}-finish`)]); }
    });
  });
}

test('native /side stays beside a live parent, resumes after reconnect and opens a side search hit', async ({ page }) => {
  const { id, key } = await begin(page, 'sideparent');
  const parent = page.locator('.chat-view'), composer = parent.getByRole('textbox', { name: 'Message composer', exact: true });
  const sideKey = `side-${key}`, stopKey = `stop-side-${key}`;
  const panel = page.getByRole('complementary', { name: 'Side chats' });
  try {
    await expect(parent.getByRole('log')).toContainText('Live reading prefix.');
    const address = page.url();
    const admitted = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === `/api/sessions/${id}/side-chats`);
    await composer.fill(`/side side:${sideKey}`);
    await parent.getByRole('button', { name: 'Queue', exact: true }).click();
    const created = await admitted; expect(created.status(), await created.text()).toBe(201); const side = await created.json();
    await expect(page).toHaveURL(address);
    const sideComposer = panel.getByRole('textbox', { name: 'Side chat message' });
    await expect(sideComposer).toHaveValue(`side:${sideKey}`); expect(calls.has(sideKey)).toBe(false);
    await composer.fill('A separate main draft');
    await panel.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(panel.getByRole('log')).toContainText('Live side prefix.');
    await expect(panel.getByText('Side chat starts here')).toBeVisible();
    expect(promptBodies.get(sideKey)).toContain('This side chat starts here.');
    expect(promptBodies.get(sideKey)).toContain(`sideparent:${key}`);
    const initialViewport = page.viewportSize()!;
    await sideComposer.fill('Unsent through reconnect');
    await page.context().setOffline(true);
    try {
      const notice = page.locator('.pwa-status');
      await expect(notice).toContainText('Offline');
      for (const viewport of [initialViewport, { width: 820, height: 640 }, { width: 390, height: 640 }]) {
        await page.setViewportSize(viewport);
        const box = (await panel.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
        await panel.getByRole('button', { name: 'Stop side chat', exact: true }).click({ trial: true });
        await expect(sideComposer).toBeFocused();
      }
      await gate(sideKey + '-finish');
    } finally { await page.context().setOffline(false); }
    await expect(panel.getByRole('log')).toContainText('Canonical side reply.');
    await expect(sideComposer).toHaveValue('Unsent through reconnect');
    await expect(sideComposer).toBeFocused();
    await page.setViewportSize(initialViewport);
    await expect(composer).toHaveValue('A separate main draft');
    expect((await state(page, id)).run.phase).toBe('streaming');
    await sideComposer.fill(`side:${stopKey}`); await panel.getByRole('button', { name: 'Send', exact: true }).click();
    // The completed first reply contains the same prefix. Wait for the new stream only.
    await expect(panel.getByRole('log').locator('.side-chat-partial')).toContainText('Live side prefix.');
    expect(calls.get(stopKey)).toBe(1);
    await sideComposer.fill('Parked side draft');
    await panel.getByRole('button', { name: 'Close this side tab', exact: true }).click();
    await expect(panel).toBeVisible(); await expect(sideComposer).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'New side chat', exact: true })).toBeFocused();
    const hints = await page.evaluate(prefix => Object.fromEntries(Object.entries(sessionStorage).filter(([key]) => key.startsWith(prefix))),
      `aih-side-view:${JSON.stringify([cwd, id])}`);
    expect(Object.values(hints).sort()).toEqual([JSON.stringify([side.id]), 'open'].sort());
    expect((await state(page, side.id)).run.phase).toBe('streaming');
    await page.reload(); await expect(panel).toContainText('No open side tabs'); await expect(sideComposer).toHaveCount(0);
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    const familyButton = panel.getByRole('button', { name: 'Conversation family · Child agents: 0', exact: true });
    await expect(familyButton).toBeVisible();
    await expect(page.locator('.subagent-toggle')).toHaveCount(1);
    await familyButton.press('Enter');
    const family = page.getByRole('navigation', { name: 'Family conversations' });
    await expect(family).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(familyButton).toBeFocused();
    await expect(family).toHaveCount(0);
    await familyButton.click();
    const parentLink = family.getByRole('link', { name: /^Main conversation/ });
    const sideLink = family.getByRole('link').filter({ hasNotText: 'Main conversation' });
    await expect(parentLink.getByRole('img', { name: 'Agent running' })).toBeVisible();
    await expect(sideLink.getByRole('img', { name: 'Agent running' })).toBeVisible();
    await expect(sideLink).toHaveAttribute('href', `/chat/${id}?cwd=${encodeURIComponent(cwd)}&side=${side.id}`);
    await sideLink.click(); await expect(sideComposer).toHaveValue('Parked side draft');
    await page.setViewportSize({ width: 820, height: 640 });
    expect(calls.get(stopKey)).toBe(1);
    const closeTablet = panel.getByRole('button', { name: 'Close side chat panel', exact: true });
    await closeTablet.click({ trial: true });
    await closeTablet.press('Enter');
    await expect(panel).toHaveCount(0); await expect(composer).toBeFocused();
    await expect(page).toHaveURL(address);
    await expect(composer).toHaveValue('A separate main draft');
    expect((await state(page, side.id)).run.phase).toBe('streaming');
    expect((await state(page, id)).run.phase).toBe('streaming');
    await page.setViewportSize(desktop);
    await page.getByRole('button', { name: 'Side chats', exact: true }).click();
    await expect(sideComposer).toHaveValue('Parked side draft');
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 640 });
    const touch = await page.context().newCDPSession(page);
    await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    try {
      const sideFamily = panel.getByRole('button', { name: 'Conversation family · Child agents: 0', exact: true });
      await expect(sideFamily).toBeVisible();
      await expect(page.locator('.subagent-toggle')).toHaveCount(1);
      await sideFamily.click();
      await expect(parentLink.getByRole('img', { name: 'Agent running' })).toBeVisible();
      await expect(sideLink).toHaveAttribute('aria-current', 'true');
      await expect(sideLink.getByRole('img', { name: 'Agent running' })).toBeVisible();
      await sideFamily.focus(); await page.keyboard.press('Escape');
      await expect(sideFamily).toBeFocused(); await expect(family).toHaveCount(0);
      await expect(sideComposer).toHaveValue('Parked side draft');
      expect((await state(page, side.id)).run.phase).toBe('streaming');
      expect((await state(page, id)).run.phase).toBe('streaming');
      const stop = panel.getByRole('button', { name: 'Stop side chat', exact: true });
      await expect(stop).toBeInViewport({ ratio: 1 });
      const bounds = await stop.boundingBox();
      expect(bounds!.width).toBeGreaterThanOrEqual(44); expect(bounds!.height).toBeGreaterThanOrEqual(44);
      await stop.click({ trial: true });
      await stop.focus(); await page.keyboard.press('Enter');
      await expect(stop).not.toBeVisible();
      await expect(sideComposer).toHaveValue('Parked side draft');
    } finally {
      await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await touch.detach();
      await page.setViewportSize(viewport);
    }
    expect((await state(page, side.id)).run.phase).toBe('stopped');
    expect((await state(page, id)).run.phase).toBe('streaming');
    await page.locator('.subagent-toggle').click();
    await expect(parentLink.getByRole('img', { name: 'Agent running' })).toBeVisible();
    await expect(sideLink).toBeVisible();
    await expect(sideLink.getByRole('img', { name: 'Agent running' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await gate(key + '-finish'); await expect(parent.getByRole('log')).toContainText('Canonical reading complete.');
    await page.reload();
    await expect(parent.getByRole('button', { name: 'Side chats', exact: true })).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('log')).toContainText('Canonical side reply.');
    await panel.getByRole('button', { name: 'Close side chat panel', exact: true }).click();
    await openNavigation(page);
    await page.getByRole('button', { name: 'Search conversations', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search conversations', exact: true }).fill(`"Canonical side reply" ${sideKey}`);
    const result = page.locator('.search-results .session-search-link');
    await expect(result.locator('mark')).toHaveText('Canonical side reply');
    await result.click();
    await expect(page).toHaveURL(new RegExp(`/chat/${id}\\?[^#]*side=${side.id}`));
    await expect(panel.getByRole('log')).toContainText('Canonical side reply.');
  } finally { await Promise.all([key, sideKey, stopKey].map(value => gate(value + '-finish'))); }
});

test('native side output limit remains visible after reload without compaction or another run', async ({ page }) => {
  const { id, key } = await begin(page, 'sideparent');
  const address = page.url(), sideKey = `length-${key}`;
  try {
    await expect(page.getByRole('log')).toContainText('Live reading prefix.');
    const created = await page.request.post(`${base}/api/sessions/${id}/side-chats`, { data: {} });
    expect(created.status()).toBe(201); const side = await created.json();
    await page.goto(`${address}&side=${encodeURIComponent(side.id)}`);
    const pane = page.getByRole('complementary', { name: 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: 'Side chat message' });
    await draft.fill(`lengthside:${sideKey}`);
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(pane.getByRole('log')).toContainText('Live reading prefix.');
    await gate(`${sideKey}-finish`);
    const note = pane.getByRole('note').filter({ hasText: 'Output limit reached. Ask to continue.' });
    await expect(note).toBeVisible();
    expect((await state(page, side.id)).session.messages.filter(message => message.metadata?.stopReason === 'length')).toHaveLength(1);
    await draft.fill('Follow-up is not sent');
    await page.reload(); await expect(note).toBeVisible(); await expect(draft).toHaveValue('Follow-up is not sent');
    await expect(pane.getByRole('button', { name: 'Compact context' })).toHaveCount(0);
    expect(calls.get(sideKey)).toBe(1); expect((await state(page, id)).run.phase).toBe('streaming');
  } finally { await Promise.all([key, sideKey].map(value => gate(value + '-finish'))); }
});

test('native side partial error stays with its saved reply after a later turn', async ({ page }) => {
  const { id, key } = await begin(page, 'sideparent');
  const address = page.url(), failure = `error-${key}`, success = `after-error-${key}`;
  try {
    await expect(page.getByRole('log')).toContainText('Live reading prefix.');
    const created = await page.request.post(`${base}/api/sessions/${id}/side-chats`, { data: {} });
    expect(created.status()).toBe(201); const side = await created.json();
    await page.goto(`${address}&side=${encodeURIComponent(side.id)}`);
    const pane = page.getByRole('complementary', { name: 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: 'Side chat message' });
    const send = async (input: string) => {
      await draft.fill(input); await pane.getByRole('button', { name: 'Send', exact: true }).click();
    };
    await send(`error:${failure}`);
    await expect(pane.getByRole('log')).toContainText('Durable partial answer.');
    await gate(`${failure}-finish`);
    await expect.poll(async () => (await state(page, side.id)).run.phase).toBe('failed');
    const saved = (await state(page, side.id)).session.messages.filter(message => typeof message.metadata?.outputError === 'string');
    expect(saved).toHaveLength(1);
    const diagnostic = saved[0]!.metadata!.outputError as string;
    expect(diagnostic).not.toBe('');
    const reply = pane.getByRole('article').filter({ hasText: 'Durable partial answer.' });
    const note = reply.getByRole('note');
    await expect(note).toHaveText(diagnostic);
    await expect(pane.getByText(diagnostic, { exact: true })).toHaveCount(1);
    await send(`side:${success}`); await gate(`${success}-finish`);
    await expect(pane.getByRole('log')).toContainText('Canonical side reply.');
    await draft.fill('Unsent after side error');
    await page.reload(); await expect(note).toHaveText(diagnostic); await expect(draft).toHaveValue('Unsent after side error');
    expect(calls.get(failure)).toBe(1); expect(calls.get(success)).toBe(1);
    expect((await state(page, id)).run.phase).toBe('streaming');
  } finally { await Promise.all([key, failure, success].map(value => gate(value + '-finish'))); }
});

for (const [locale, theme, width, height] of [['fr', 'light', 320, 640], ['en', 'dark', 1440, 900]] as const) {
  const fr = locale === 'fr';
  test.describe(`native side tool status and progress ${locale}/${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: fr, isMobile: fr, colorScheme: theme });
    test('binds live progress, reconnect and terminal history to the side tool', async ({ page }, testInfo) => {
      await rm(path.join(cwd, 'side-read-release'), { force: true });
      await page.addInitScript(({ locale, theme }) => {
        localStorage.setItem('ai-harness-locale', locale);
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
      }, { locale, theme });
      const composerName = fr ? 'Zone de rédaction' : 'Message composer';
      const { id, key } = await begin(page, 'sideparent', composerName);
      const sideKey = `reading-${key}`;
      try {
        await expect(page.getByRole('log')).toContainText('Live reading prefix.');
        const parentRun = (await state(page, id)).run;
        const parentDraft = page.getByRole('textbox', { name: composerName, exact: true });
        await parentDraft.fill('Parent stays here — été');
        const created = await page.request.post(`${base}/api/sessions/${id}/side-chats`, { data: {} });
        expect(created.status()).toBe(201); const side = await created.json();
        const address = `${page.url()}&side=${encodeURIComponent(side.id)}`;
        await page.goto(address);
        const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
        const log = pane.getByRole('log');
        const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
        const progress = log.getByRole('region', { name: fr ? 'Progression de l’outil: read' : 'Tool progress: read', exact: true });
        await draft.fill(`readside:${sideKey}`);
        await pane.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
        await expect(log).toContainText('Preparing the side read.');
        await draft.fill('Parked during the read');
        await gate(`${sideKey}-read`);
        await expect(progress).toHaveAttribute('data-status', 'running');
        await expect(progress).toContainText('Requested lines prepared.');
        await expect(progress).not.toContainText('Disposable side read marker.');
        await expect(progress).not.toContainText('side-read-fixture.txt');
        await expect(draft).toBeFocused();
        const call = (await state(page, side.id)).run;
        expect(call.activeTool).toMatchObject({ name: 'read', id: 'side-read-call', progress: {
          version: 1, toolCallId: 'side-read-call', toolName: 'read', status: 'running', details: { lines: 2 },
        } });
        const activity = pane.getByRole('status').filter({ hasText: fr ? 'Exécution de l’outil : read' : 'Running tool: read' });
        await expect(activity).toBeVisible();
        const queue = pane.getByRole('status', { name: fr ? 'Messages en attente' : 'Pending agent messages', exact: true });
        await expect(queue).toHaveCount(0);
        const endpoint = `${base}/api/agent/runs/${call.id}/queue`;
        for (const kind of ['steer', 'follow-up']) {
          expect((await page.request.post(endpoint, { data: { kind, content: 'Private queue fixture' } })).status()).toBe(202);
        }
        const steering = fr ? 'Orientations: 1' : 'Steering: 1', followUps = fr ? 'Messages suivants: 1' : 'Follow-ups: 1';
        await expect(queue).toContainText(steering); await expect(queue).toContainText(followUps);
        await expect(pane).not.toContainText('Private queue fixture');
        await expect(page.locator('.agent-queues')).toHaveCount(0);
        await page.reload();
        await expect(activity).toBeVisible(); await expect(draft).toHaveValue('Parked during the read');
        await expect(queue).toContainText(steering); await expect(queue).toContainText(followUps);
        await expect(progress).toHaveAttribute('data-status', 'running');
        expect((await state(page, side.id)).run.id).toBe(call.id);
        const stop = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
        await expect(stop).toBeInViewport({ ratio: 1 });
        expect((await page.request.delete(endpoint)).status()).toBe(200);
        await expect(queue).toHaveCount(0);
        await progress.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('side-progress.png'), animations: 'disabled', caret: 'hide' });
        if (fr) {
          const stopped = page.waitForResponse(response => response.request().method() === 'POST' && response.url() === `${base}/api/agent/runs/${call.id}/stop`);
          await stop.tap(); expect((await stopped).status()).toBe(202);
          await expect(progress).toHaveAttribute('data-status', 'cancelled');
          expect(calls.get(sideKey)).toBe(1);
        } else {
          await gate('side-read-release');
          await expect.poll(() => calls.get(sideKey)).toBe(2);
          await gate(`${sideKey}-finish`);
          await expect(log).toContainText('Canonical reading complete.');
          await expect(progress).toHaveAttribute('data-status', 'completed');
          expect((await state(page, side.id)).session.messages.filter(message => message.role === 'tool' && message.content.includes('Disposable side read marker.'))).toHaveLength(1);
        }
        await expect(activity).toHaveCount(0);
        await expect(progress).toHaveCount(1);
        const settled = await state(page, side.id);
        const results = settled.session.messages.filter(message => message.role === 'tool' && message.toolCallId === 'side-read-call');
        expect(results).toHaveLength(1);
        expect(results[0].metadata?.toolProgress).toMatchObject({ toolCallId: 'side-read-call', status: fr ? 'cancelled' : 'completed', details: { lines: 2 } });
        expect((await state(page, id)).run).toMatchObject({ id: parentRun.id, phase: 'streaming' });
        await expect(page).toHaveURL(address);
        await expect(draft).toHaveValue('Parked during the read');
        await expect(parentDraft).toHaveValue('Parent stays here — été');
      } finally { await Promise.all(['side-read-release', `${sideKey}-read`, `${sideKey}-finish`, `${key}-finish`].map(gate)); }
    });
  });
}

test('native side reasoning resumes from the active snapshot without duplicating text', async ({ page }) => {
  const { id, key } = await begin(page, 'sideparent');
  const sideKey = `thinking-${key}`, first = 'Side reasoning first.', both = `${first} Side reasoning second.`;
  try {
    await expect(page.getByRole('log')).toContainText('Live reading prefix.');
    const created = await page.request.post(`${base}/api/sessions/${id}/side-chats`, { data: {} });
    expect(created.status()).toBe(201); const side = await created.json();
    await page.goto(`${page.url()}&side=${encodeURIComponent(side.id)}`);
    const pane = page.getByRole('complementary', { name: 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: 'Side chat message' });
    await draft.fill(`thinkside:${sideKey}`);
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    const active = pane.locator('.side-chat-partial details');
    const open = async () => { const summary = active.locator('summary'); await summary.focus(); await page.keyboard.press('Enter'); };
    await open(); await expect(active.locator('pre')).toHaveText(first);
    const before = await state(page, side.id); expect(before.run.partialMessage.reasoning).toBe(first);
    await draft.fill('Parked while reading'); await page.reload();
    await open(); await expect(active.locator('pre')).toHaveText(first);
    await gate(`${sideKey}-advance`); await expect(active.locator('pre')).toHaveText(both);
    await expect(active.locator('summary')).toBeFocused();
    await expect(pane.getByRole('button', { name: 'Stop side chat', exact: true })).toBeVisible();
    await gate(`${sideKey}-finish`);
    await expect(active).toHaveCount(0);
    await expect(pane.getByRole('log')).toContainText('Canonical reading complete.');
    await expect(pane.locator('details.reasoning-block pre')).toHaveText(both);
    const userOutput = pane.getByRole('article').filter({ hasText: `thinkside:${sideKey}` }).locator('.message-output');
    await expect(userOutput).toHaveCSS('border-top-style', 'solid');
    await expect(pane.getByRole('article').filter({ hasText: 'Canonical reading complete.' }).locator('.message-output')).toHaveCSS('border-top-style', 'none');
    await expect(draft).toHaveValue('Parked while reading');
    expect(calls.get(sideKey)).toBe(1); expect((await state(page, id)).run.phase).toBe('streaming');
  } finally { await Promise.all([`${key}-finish`, `${sideKey}-advance`, `${sideKey}-finish`].map(gate)); }
});

test('native side retry is visible and survives reload without submitting the draft', async ({ page }) => {
  const { id, key } = await begin(page, 'sideparent');
  const address = page.url(), sideKey = `retry-side-${key}`;
  try {
    await expect(page.getByRole('log')).toContainText('Live reading prefix.');
    const created = await page.request.post(`${base}/api/sessions/${id}/side-chats`, { data: {} });
    expect(created.status()).toBe(201); const side = await created.json();
    const linked = `${address}&side=${encodeURIComponent(side.id)}`;
    await page.goto(linked);
    const pane = page.getByRole('complementary', { name: 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: 'Side chat message' });
    await draft.fill(`retryside:${sideKey}`);
    await pane.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => calls.get(sideKey)).toBe(1);
    await gate(`${sideKey}-fail`);
    const retryNotice = pane.getByRole('status').filter({ hasText: /Retry \d+\/\d+/ });
    await expect(retryNotice).toBeVisible();
    const stop = pane.getByRole('button', { name: 'Stop side chat', exact: true });
    await expect(stop).toBeVisible();
    const before = await state(page, side.id); expect(before.run.retry).toBeTruthy();
    await draft.fill('Parked during retry'); await page.reload();
    await expect(retryNotice).toBeVisible(); await expect(stop).toBeVisible();
    await expect(draft).toHaveValue('Parked during retry');
    expect((await state(page, side.id)).run.id).toBe(before.run.id);
    await gate(`${sideKey}-finish`);
    await expect(retryNotice).toHaveCount(0);
    await expect(pane.getByRole('log')).toContainText('Canonical reading complete.');
    expect(calls.get(sideKey)).toBe(2); expect((await state(page, id)).run.phase).toBe('streaming');
  } finally { await Promise.all([`${key}-finish`, `${sideKey}-fail`, `${sideKey}-finish`].map(gate)); }
});

for (const phase of ['model', 'tool', 'dialog', 'retry']) test(`native offline/reconnect during ${phase} preserves draft, focus and exactly-once history`, async ({ page }) => {
  const { id, key, connections } = await begin(page, phase);
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  if (phase === 'tool') await expect(page.locator('.generic-tool-progress')).toContainText('Native tool in progress');
  else if (phase === 'dialog') await expect(page.getByRole('dialog', { name: 'Native reading approval' })).toBeVisible();
  else if (phase === 'model') await expect(page.getByRole('log')).toContainText('Live reading prefix.');
  else await expect.poll(() => calls.get(key)).toBe(1);
  if (phase !== 'dialog') { await composer.fill('Unsent reading draft'); await composer.focus(); }
  else await page.getByRole('dialog').getByRole('textbox').fill('Approval draft');
  const before = await state(page, id); await expect.poll(() => connections.length).toBeGreaterThan(0);
  const connected = connections.length;
  await page.context().setOffline(true);
  try {
    if (phase === 'retry') {
      await gate(key + '-fail');
      await expect.poll(async () => Boolean((await state(page, id)).run.retry)).toBe(true);
    } else if (phase === 'model') await gate(key + '-finish');
    else if (phase === 'tool') { await gate(key + '-tool'); await gate(key + '-finish'); }
    if (phase === 'model' || phase === 'tool') await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
  } finally { await page.context().setOffline(false); }
  if (phase === 'dialog') {
    const dialog = page.getByRole('dialog', { name: 'Native reading approval' });
    await expect(dialog.getByRole('textbox')).toHaveValue('Approval draft');
    await dialog.getByRole('button', { name: 'Submit', exact: true }).click();
    await gate(key + '-tool'); await gate(key + '-finish');
  } else if (phase === 'retry') await gate(key + '-finish');
  await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
  await expect.poll(() => connections.length).toBeGreaterThan(connected);
  await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
  const canonical = await state(page, id); expect(canonical.lastSequence).toBeGreaterThan(before.lastSequence);
  expect(canonical.session.messages.filter(message => message.role === 'user')).toHaveLength(1);
  expect(canonical.session.messages.filter(message => message.role === 'assistant' && message.content.includes('Canonical reading complete.'))).toHaveLength(1);
  await expect(page.locator('.message.assistant').filter({ hasText: 'Canonical reading complete.' })).toHaveCount(1);
  if (phase !== 'dialog') { await expect(composer).toHaveValue('Unsent reading draft'); await expect(composer).toBeFocused(); }
  expect(calls.get(key)).toBe(phase === 'model' ? 1 : 2);
  await page.reload(); await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
  await expect(page.locator('.message.assistant').filter({ hasText: 'Canonical reading complete.' })).toHaveCount(1);
});

test('native composer uses the Server default of three agent retries and accounts only the successful reply', async ({ page }) => {
  // Seed a real journal with a prior provider choice before Server loads it.
  const manager = new SessionManager({ store: new JsonlSessionStore(path.join(root, 'data', 'sessions')) });
  const { id } = await manager.create({ cwd, title: 'Default retry policy',
    providerConfig: { type: 'reading-upstream', model: 'reading-model' }, model: 'reading-model', autoCompaction: false });
  await gate(id + '-finish');
  await page.goto(`${base}/chat/${id}`);
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await expect(composer).toBeEnabled();
  await expect(page.getByLabel('Select the model', { exact: true })).toHaveValue('reading-model');
  const admission = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/agent/runs' && reply.request().method() === 'POST');
  await composer.fill(`retrydefault:${id}`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const reply = await admission;
  expect(reply.status()).toBe(202);
  const submitted = reply.request().postDataJSON();
  expect(submitted).toMatchObject({ provider: 'reading-upstream' });
  expect(submitted).not.toHaveProperty('maxRetries');
  await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
  expect(calls.get(id)).toBe(4);
  await expect(page.locator('.message.assistant').filter({ hasText: 'Canonical reading complete.' })).toHaveCount(1);
  const messages = (await state(page, id)).session.messages;
  expect(messages.map(message => message.role)).toEqual(['user', 'assistant']);
  expect(messages[1]?.usage?.totalTokens).toBe(6);
});

test('native expired SSE cursor restores one partial, closes the old dialog and retires the replaced view', async ({ page }) => {
  const other = await create(page, 'Replacement SSE source');
  expect((await page.request.post(`${base}/api/sessions/${other.id}/messages`, {
    data: { role: 'assistant', content: 'Independent conversation marker.' },
  })).status()).toBe(201);
  const { id, key } = await begin(page, 'reconnect');
  const dialog = page.getByRole('dialog', { name: 'Native reading approval' });
  await expect(dialog).toBeVisible();
  const initial = await state(page, id);
  const requestId = initial.run.extensionRequests![0]!.id;
  const deferred = Promise.withResolvers<void>();
  let cursor = 0;
  const pattern = `**/api/agent/sessions/${id}/events?*`;
  // Delay transport admission only. Keep the browser's actual captured cursor
  // and stream the unchanged Express response after the run has advanced.
  await page.route(pattern, async route => {
    cursor = Number(new URL(route.request().url()).searchParams.get('after'));
    await deferred.promise;
    await route.continue();
  }, { times: 1 });
  try {
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await expect.poll(() => cursor).toBeGreaterThan(0);
    await expect(dialog).toBeVisible();
    const answered = await page.request.post(`${base}/api/agent/sessions/${id}/interactions/${requestId}`, {
      data: { cancelled: false, value: 'Resolved on a separate connection' },
    });
    expect(answered.status()).toBe(200);
    await gate(key + '-tool');
    await expect.poll(async () => (await state(page, id)).run.partialMessage?.content).toContain('Held reconnect checkpoint.');
    const checkpoint = await state(page, id);
    expect(checkpoint.lastSequence - cursor).toBeGreaterThan(2_000);
    expect(checkpoint.run.extensionRequests).toEqual([]);
    const reconnected = page.waitForResponse(response => new URL(response.url()).pathname === `/api/agent/sessions/${id}/events`
      && Number(new URL(response.url()).searchParams.get('after')) === cursor);
    deferred.resolve();
    expect((await reconnected).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
    const partial = page.locator('.message.assistant').filter({ hasText: 'Held reconnect checkpoint.' });
    const content = partial.locator('.message-content');
    const expected = checkpoint.run.partialMessage!.content;
    await expect(content).toHaveText(expected.trim());
    await expect(partial).toHaveCount(1);
    await gate(key + '-advance');
    await expect(content).toHaveText(`${expected}One new live delta.`.trim());

    await openNavigation(page);
    await page.locator(`.sidebar-nav a.session-main[href^="/chat/${other.id}?"]`).click();
    await expect(page.getByRole('log')).toContainText('Independent conversation marker.');
    await gate(key + '-finish');
    await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
    await expect(page.getByRole('log')).not.toContainText('Held reconnect checkpoint.');
    await expect(dialog).toHaveCount(0);
    await page.locator(`.sidebar-nav a.session-main[href^="/chat/${id}?"]`).click();
    await expect(content).toHaveText(`${expected}One new live delta. Canonical reading complete.`.trim());
    await expect(partial).toHaveCount(1);
    expect(calls.get(key)).toBe(2);

    const replacement = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: id, cwd,
      provider: 'reading-upstream', model: 'reading-model', input: `source:${key}-next`, autoCompaction: false, maxRetries: 0 } });
    expect(replacement.status()).toBe(202);
    const fresh = page.locator('.message.assistant .message-content').filter({ hasText: 'New run prefix.' });
    await expect(fresh).toHaveText('New run prefix.');
    const oldCallback = await page.request.post(`${base}/api/agent/sessions/${id}/commands/reading-retired-notice`, { data: { args: key } });
    expect(oldCallback.status()).toBe(200);
    expect(await oldCallback.json()).toMatchObject({ output: 'Previous callback invoked' });
    await gate(key + '-next-finish');
    await expect(fresh).toHaveText('New run prefix. Canonical reading complete.');
    await expect(page.getByText('Retired run notice must stay hidden.', { exact: true })).toHaveCount(0);
    await expect(partial).toHaveCount(1);
  } finally {
    deferred.resolve();
    await gate(key + '-tool'); await gate(key + '-advance'); await gate(key + '-finish'); await gate(key + '-next-finish');
    await page.unroute(pattern);
  }
});

for (const mobile of [false, true]) for (const theme of ['light', 'dark']) test(`native rich reading ${mobile ? 'mobile' : 'desktop'} ${theme}`, async ({ page }, testInfo) => {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 });
  const { id, key } = await begin(page, 'rich'); await gate(key + '-tool'); await gate(key + '-finish');
  await expect(page.getByRole('heading', { name: 'Durable answer', exact: true })).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, '__executed'))).toBeUndefined();
  await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Durable answer', exact: true })).toBeVisible();
  await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
  const image = page.getByAltText('reading.png'); await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBe(1);
  await expect(page.getByRole('table')).toContainText('Ready');
  await expect(page.locator('.message.assistant pre.code-block')).toContainText('"verified": true');
  await expect(page.locator('.message.tool')).toContainText('[Structured result]');
  await expect(page.locator('.message.tool')).toContainText('"verified":true');
  await expect(page.locator('.generic-tool-progress[data-status="completed"]')).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, '__executed'))).toBeUndefined();
  // A shorter tail crop must not hide the earlier request or tool history.
  const reading = page.locator('.messages-container');
  await reading.hover({ position: { x: 5, y: 5 } });
  await page.mouse.wheel(0, -10_000);
  await expect.poll(() => reading.evaluate(element => element.scrollTop)).toBe(0);
  await expect(reading.locator('.message.user .message-content').first()).toBeInViewport({ ratio: 1 });
  await testInfo.attach('reader-start', { body: await reading.screenshot({ path: testInfo.outputPath('reader-start.png'), animations: 'disabled', caret: 'hide' }), contentType: 'image/png' });
  await page.mouse.wheel(0, 10_000);
  await expect.poll(() => reading.evaluate(element => Math.abs(element.scrollHeight - element.scrollTop - element.clientHeight))).toBeLessThan(1);
  await expect(reading).toHaveScreenshot(`reading-${mobile ? 'mobile' : 'desktop'}-${theme}.png`, { animations: 'disabled', caret: 'hide',
    mask: [page.locator('time'), page.locator('.process-summary')], maxDiffPixelRatio: 0.02 });
  await reading.screenshot({ path: testInfo.outputPath('reader-tail.png'), animations: 'disabled', caret: 'hide' });
  expect((await new AxeBuilder({ page }).include('.messages-container').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(mobile ? 390 : 1280);
  const paragraph = page.locator('.message.assistant p').filter({ hasText: 'Owned selection survives' });
  await paragraph.scrollIntoViewIfNeeded();
  await paragraph.evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.closest('.messages-container')!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  const toolbar = page.getByRole('toolbar', { name: 'Selected text actions' }); await expect(toolbar).toBeVisible();
  const ask = toolbar.getByRole('button', { name: 'Ask here', exact: true }); await ask.focus();
  // Genuine canonical reconnect must not replace equivalent reading nodes/ranges.
  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === `/api/agent/sessions/${id}/state`);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const refreshedReply = await refreshed; expect(refreshedReply.status()).toBe(200); await refreshedReply.finished();
  await expect(ask).toBeFocused(); expect(await page.evaluate(() => getSelection()!.toString())).toBe('Owned selection survives live updates.');
  await ask.click(); await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toHaveValue('> Owned selection survives live updates.\n\n');
  expect((await state(page, id)).session.messages.some(message => message.blocks?.some(block => block.type === 'image'))).toBe(true);
});

test('native partial provider error remains durable after reconnect and reload', async ({ page }, testInfo) => {
  const { id, key } = await begin(page, 'error'); await expect(page.getByRole('log')).toContainText('Durable partial answer.');
  await page.context().setOffline(true); await gate(key + '-finish');
  try { await expect.poll(async () => (await state(page, id)).run.phase).toBe('failed'); }
  finally { await page.context().setOffline(false); }
  await expect(page.locator('.reply-evidence.error')).toBeVisible();
  await page.reload(); await expect(page.getByRole('log')).toContainText('Durable partial answer.'); await expect(page.locator('.reply-evidence.error')).toBeVisible();
  expect((await state(page, id)).session.messages.filter(message => message.metadata?.outputError)).toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath('reader-saved-error.png'), animations: 'disabled', caret: 'hide' });
});

test('native large stream stays responsive and converges without duplicate output', async ({ page }, testInfo) => {
  const { id, key } = await begin(page, 'large');
  await expect(page.getByRole('log')).toContainText('Live reading prefix.');
  await page.screenshot({ path: testInfo.outputPath('reader-streaming.png'), animations: 'disabled', caret: 'hide' });
  await page.evaluate(() => {
    Reflect.set(window, '__longTasks', []); Reflect.set(window, '__readingCommits', 0);
    new MutationObserver(() => Reflect.set(window, '__readingCommits', Reflect.get(window, '__readingCommits') + 1))
      .observe(document.querySelector('.messages-container')!, { subtree: true, childList: true, characterData: true });
    new PerformanceObserver(list => Reflect.get(window, '__longTasks').push(...list.getEntries().map(entry => entry.duration))).observe({ type: 'longtask', buffered: false });
  });
  const started = Date.now(); await gate(key + '-finish');
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true }); await composer.fill('Typing during a large stream');
  await expect(page.getByRole('log')).toContainText('Stream 1999:', { timeout: 15_000 });
  await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
  await expect(composer).toHaveValue('Typing during a large stream');
  const durations = await page.evaluate(() => Reflect.get(window, '__longTasks') as number[]);
  const commits = await page.evaluate(() => Reflect.get(window, '__readingCommits') as number);
  await testInfo.attach('native-stream-performance', { body: JSON.stringify({ chunks: 2000, elapsedMs: Date.now() - started, longTasks: durations, commits }), contentType: 'application/json' });
  expect(Math.max(0, ...durations)).toBeLessThan(2_000); expect(commits).toBeLessThan(100);
  await expect.poll(async () => (await state(page, id)).run.phase).toBe('completed');
  const snapshot = await state(page, id); expect(snapshot.run.phase).toBe('completed');
  expect(snapshot.session.messages.filter(message => message.role === 'assistant')).toHaveLength(1);
  await expect(page.locator('.message.assistant')).toHaveCount(1);
});

async function seedHistory() {
  // Public Core journal owner, before Server loads the session. No DTO fixture.
  const manager = new SessionManager({ store: new JsonlSessionStore(path.join(root, 'data', 'sessions')) });
  const source = await manager.create({ cwd, title: 'Searchable history' });
  for (let index = 0; index < 180; index++) await manager.addMessage(source.id, { role: index % 2 ? 'assistant' : 'user', content: `History row ${index} ${index === 12 ? 'UNIQUE_READING_TARGET' : 'native bounded history'}` });
  const target = manager.get(source.id)!.messages[12]!;
  const file = path.join(root, 'data', 'sessions', source.id + '.jsonl');
  return { source, target, file, original: await readFile(file, 'utf8') };
}

test('native history search, branch and cold anchor restoration preserve the source journal', async ({ page }, testInfo) => {
  const { source, target, file, original } = await seedHistory();
  await page.goto(`${base}/chat/${source.id}?cwd=${encodeURIComponent(cwd)}`);
  await openNavigation(page);
  await page.getByRole('button', { name: 'Search conversations', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search conversations', exact: true }).fill('UNIQUE_READING_TARGET');
  await page.locator('.search-results .session-search-link').click();
  const row = page.locator(`[id="${target.id}"]`); await expect(row).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#' + encodeURIComponent(target.id));
  const address = page.url();
  await page.reload(); await expect(row).toBeVisible();
  const writes: string[] = [];
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'POST' && (/^\/api\/agent\/runs(?:\/|$)/.test(pathname) || pathname.startsWith(`/api/sessions/${source.id}/`))) writes.push(pathname);
  });
  let independentId: string;
  // Staging is passive; explicit Fork is still a separate related session.
  const viewport = page.viewportSize()!;
  const touch = await page.context().newCDPSession(page);
  await page.setViewportSize({ width: 320, height: 844 });
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  try {
    const edit = row.getByRole('button', { name: 'Edit from here', exact: true });
    await edit.scrollIntoViewIfNeeded();
    for (const name of ['Copy', 'Edit from here', 'New chat from here']) {
      const control = row.getByRole('button', { name, exact: true });
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = (await control.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      await control.click({ trial: true });
    }
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const copy = row.getByRole('button', { name: 'Copy', exact: true });
    await copy.press('Enter');
    await expect(row.locator('.message-meta').getByRole('status')).toHaveText('Message copied.');
    await expect(copy).toBeFocused();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(target.content);
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    const parked = 'Do not replace this draft — été';
    await composer.fill(parked);
    await edit.click();
    await expect(composer).toHaveValue(target.content);
    await expect(page).toHaveURL(address);
    expect(await readFile(file, 'utf8')).toBe(original);
    expect(writes).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('reader-staged-edit.png'), animations: 'disabled', caret: 'hide' });
    await page.getByRole('button', { name: 'Cancel history edit', exact: true }).click();
    await expect(composer).toHaveValue(parked);

    const clone = row.getByRole('button', { name: 'New chat from here', exact: true });
    const cloned = page.waitForResponse(response => new URL(response.url()).pathname === `/api/sessions/${source.id}/clone`
      && response.request().method() === 'POST');
    await clone.click();
    const created = await cloned;
    expect(created.status(), await created.text()).toBe(201);
    expect(created.request().postDataJSON()).toMatchObject({ messageId: target.id });
    const independent = await created.json();
    independentId = independent.id;
    expect(independentId).not.toBe(source.id);
    expect(independent.parentId).toBeUndefined();
    await expect(page).toHaveURL(`${base}/chat/${independentId}?cwd=${encodeURIComponent(cwd)}`);
    const log = page.getByRole('log');
    await expect(log).toContainText(target.content);
    await expect(log).not.toContainText('History row 13 native bounded history');
    await expect(composer).toHaveValue('');
    await page.screenshot({ path: testInfo.outputPath('reader-independent-copy.png'), animations: 'disabled', caret: 'hide' });
    await page.goBack();
    await expect(page).toHaveURL(address);
    await expect(composer).toHaveValue(parked);
    expect(writes).toEqual([`/api/sessions/${source.id}/clone`]);
  } finally {
    await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await touch.detach();
    await page.setViewportSize(viewport);
  }
  const fork = await page.request.post(`${base}/api/sessions/${source.id}/fork`, { data: { messageId: target.id, title: 'Reading branch' } });
  expect(fork.status(), await fork.text()).toBe(201); const branch = await fork.json() as { id: string; parentId?: string };
  expect(branch.id).not.toBe(independentId);
  expect(branch.parentId).toBe(source.id);
  await page.goto(`${base}/chat/${branch.id}?cwd=${encodeURIComponent(cwd)}`); await expect(page.getByRole('log')).toContainText('UNIQUE_READING_TARGET');
  await page.reload(); await expect(page.getByRole('log')).toContainText('UNIQUE_READING_TARGET');
  expect(await readFile(file, 'utf8')).toBe(original);
});

for (const atRoot of [true, false]) test(`native history edit resends ${atRoot ? 'at root' : 'below a retained turn'} in the same journal`, async ({ page }) => {
  const store = new JsonlSessionStore(path.join(root, 'data', 'sessions'));
  const manager = new SessionManager({ store });
  const source = await manager.create({ cwd, title: 'Original history', providerConfig: { type: 'reading-upstream' }, model: 'previous-model' });
  if (!atRoot) {
    await manager.addMessage(source.id, { role: 'user', content: 'Retained question' });
    await manager.addMessage(source.id, { role: 'assistant', content: 'Retained answer' });
  }
  const previous = source.messages.at(-1)?.id;
  await manager.addMessage(source.id, { role: 'user', content: 'Original image question', blocks: [
    { type: 'text', text: 'Original image question' }, { type: 'image', url: png, mediaType: 'image/png', name: 'original.png' },
  ] });
  const selected = source.messages.at(-1)!.id;
  await manager.addMessage(source.id, { role: 'assistant', content: 'Original answer', usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } });
  const originalLeaf = source.activeLeafId;
  if (!atRoot) await manager.appendCustomEntry(source.id, 'history:private', { fixture: 'PRIVATE_HISTORY_POSITION' });
  const initialLeaf = source.activeLeafId;
  const original = (await store.getRawEntries(source.id)).filter(entry => entry.type !== 'metadata');
  const url = `${base}/chat/${source.id}?cwd=${encodeURIComponent(cwd)}`;
  await page.goto(url);
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const edit = page.locator(`[id="${selected}"]`).getByRole('button', { name: 'Edit from here', exact: true });
  const branches = page.getByRole('button', { name: 'Branches', exact: true });
  await branches.click();
  const chooser = page.locator('.branch-panel');
  const historyResponse = page.waitForResponse(response => response.url().includes(`/sessions/${source.id}/history?`) && response.ok());
  await chooser.getByText('Conversation history', { exact: true }).click();
  const loaded = await historyResponse;
  expect(await loaded.text()).not.toContain('PRIVATE_HISTORY_POSITION');
  if (!atRoot) await expect(chooser.getByText('Current position is not a message.', { exact: true })).toBeVisible();
  const question = chooser.getByRole('button', { name: /Original image question/ });
  await expect(question).toContainText('Active branch');
  if (atRoot) await expect(chooser.getByRole('button', { name: /Original answer/ })).toHaveAttribute('aria-current', 'true');
  await branches.click();
  await composer.fill('Earlier unsent draft');
  await edit.click();
  await expect(composer).toHaveValue('Original image question');
  await expect(page.locator('.attachment-previews img')).toHaveAttribute('src', png);
  expect((await store.loadSession(source.id))!.activeLeafId).toBe(initialLeaf);
  await page.getByRole('button', { name: 'Cancel history edit' }).click();
  await expect(composer).toHaveValue('Earlier unsent draft');
  await expect(page.locator('.attachment-previews img')).toHaveCount(0);
  const chosen = await page.request.patch(`${base}/api/sessions/${source.id}`, { data: { model: 'reading-model' } });
  expect(chosen.ok(), await chosen.text()).toBe(true);
  await page.reload();
  await edit.click();
  const key = `history-${source.id}`;
  await composer.fill(`history:${key}`);
  await gate(key + '-finish');
  const navigation = page.waitForResponse(response => response.url().endsWith(`/sessions/${source.id}/history`) && response.request().method() === 'POST');
  const resend = page.waitForResponse(response => response.url().endsWith('/api/agent/runs') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const moved = await navigation;
  expect(moved.status(), await moved.text()).toBe(200);
  expect((await moved.json()).session.activeLeafId ?? null).toBe(previous ?? null);
  const started = await resend;
  expect(started.status(), await started.text()).toBe(202);
  await expect.poll(async () => (await state(page, source.id)).run?.phase).toBe('completed');
  await expect(page).toHaveURL(url);
  await expect(page.getByRole('log')).not.toContainText('Original answer');
  const wire = JSON.parse(promptBodies.get(key)!);
  expect(wire.model).toBe('reading-model');
  expect(JSON.stringify(wire.messages)).toContain(png);
  expect(JSON.stringify(wire.messages)).not.toContain('Original image question');
  expect(JSON.stringify(wire.messages).includes('Retained answer')).toBe(!atRoot);
  expect(calls.get(key)).toBe(1);
  const journal = (await store.getRawEntries(source.id)).filter(entry => entry.type !== 'metadata');
  expect(journal.slice(0, original.length)).toEqual(original);
  expect(journal.filter(entry => entry.type === 'message' && entry.role === 'assistant').at(-1)).toMatchObject({ usage: { totalTokens: 6 } });

  await page.getByRole('button', { name: 'Branches', exact: true }).click();
  await page.getByText('Conversation history', { exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search conversation branches' }).fill('Original answer');
  const abandonedAnswer = chooser.getByRole('button', { name: /Assistant: Original answer/ });
  await expect(abandonedAnswer).toContainText('Other branch'); await abandonedAnswer.click();
  await expect(chooser).toHaveCount(0); await expect(branches).toBeFocused();
  await branches.click(); await chooser.getByText('Conversation history', { exact: true }).click();
  await expect(chooser.getByRole('button', { name: /Assistant: Original answer/ })).toHaveAttribute('aria-current', 'true');
  await expect(chooser.getByRole('button', { name: /Assistant: Original answer/ })).toBeDisabled();
  await expect(page.getByRole('log')).toContainText('Original answer');
  await expect(page).toHaveURL(url);
  await page.reload();
  await expect(page.getByRole('log')).toContainText('Original answer');
  const reopened = (await store.loadSession(source.id))!;
  expect(reopened.activeLeafId).toBe(originalLeaf);
  expect(reopened.usage?.totalTokens).toBe(9);
  if (!atRoot) {
    await branches.click(); await chooser.getByText('Conversation history', { exact: true }).click();
    const user = chooser.getByRole('button', { name: /Original image question/ });
    await user.click(); await expect(chooser).toHaveCount(0);
    await branches.click(); await chooser.getByText('Conversation history', { exact: true }).click();
    await expect(user).toHaveAttribute('aria-current', 'true'); await expect(user).toBeDisabled();
    expect((await store.loadSession(source.id))!.activeLeafId).toBe(selected);
  }
  if (atRoot) {
    const beforeCopy = await store.getRawEntries(source.id);
    const copied = page.waitForResponse(response => response.url().endsWith(`/sessions/${source.id}/clone`) && response.request().method() === 'POST');
    await page.locator(`[id="${selected}"]`).getByRole('button', { name: 'New chat from here' }).click();
    const copy = await copied;
    expect(copy.status(), await copy.text()).toBe(201);
    const destination = await copy.json();
    expect(destination.id).not.toBe(source.id);
    expect(destination.parentId).toBeUndefined();
    await expect(page).toHaveURL(new RegExp(`/chat/${destination.id}\\?`));
    expect(await store.getRawEntries(source.id)).toEqual(beforeCopy);
  }
});

test('native history edit preserves staging when busy and preserves navigation when resend is refused', async ({ page }) => {
  const store = new JsonlSessionStore(path.join(root, 'data', 'sessions'));
  const manager = new SessionManager({ store });
  const source = await manager.create({ cwd, title: 'Refused history resend', providerConfig: { type: 'reading-upstream' }, model: 'reading-model' });
  await manager.addMessage(source.id, { role: 'user', content: 'Prior question' });
  await manager.addMessage(source.id, { role: 'assistant', content: 'Prior answer' });
  const branchPoint = source.activeLeafId!;
  await manager.addMessage(source.id, { role: 'user', content: 'Question selected for refusal' });
  const entryId = source.activeLeafId!;
  const history = `${base}/api/agent/sessions/${source.id}/history`;
  await page.goto(`${base}/chat/${source.id}?cwd=${encodeURIComponent(cwd)}`);
  await page.locator(`[id="${entryId}"]`).getByRole('button', { name: 'Edit from here' }).click();
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await composer.fill('history:refused');
  const key = `busy-edit-${source.id}`;
  const neighbor = await create(page, 'Independent run during history edit');
  const neighborKey = `neighbor-${source.id}`;
  const active = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: source.id, cwd, input: `plain:${key}` } });
  expect(active.status(), await active.text()).toBe(202);
  try {
    const otherRun = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: neighbor.id, cwd, provider: 'reading-upstream', model: 'reading-model', input: `plain:${neighborKey}` } });
    expect(otherRun.status(), await otherRun.text()).toBe(202);
    await expect.poll(() => calls.get(neighborKey)).toBe(1);
    await expect(page.getByRole('log')).toContainText('Live reading prefix.');
    await composer.press('Enter');
    const busyLeaf = (await store.loadSession(source.id))!.activeLeafId;
    const denied = await page.request.post(history, { data: { cwd, entryId, beforeUser: true, expectedActiveLeafId: busyLeaf } });
    expect(denied.status(), await denied.text()).toBe(409);
    expect(await denied.json()).toMatchObject({ code: 'SESSION_BUSY' });
    const before = (await state(page, neighbor.id)).run;
    expect(before.phase).toBe('streaming'); expect(calls.get(neighborKey)).toBe(1);
    const snapshot = await state(page, source.id);
    expect(snapshot.run.steerQueue).toEqual([]); expect(snapshot.run.followUpQueue).toEqual([]);
    await expect(page.getByRole('button', { name: 'Cancel history edit' })).toBeVisible();
    await expect(composer).toHaveValue('history:refused');
  } finally { await gate(key + '-finish'); await gate(neighborKey + '-finish'); }
  await expect.poll(async () => (await state(page, source.id)).run?.phase).toBe('completed');
  await expect.poll(async () => (await state(page, neighbor.id)).run?.phase).toBe('completed');
  expect(calls.get(neighborKey)).toBe(1);
  const stale = await page.request.post(history, { data: { cwd, entryId, beforeUser: true, expectedActiveLeafId: entryId } });
  expect(stale.status()).toBe(409);
  const vetoFile = path.join(cwd, source.id + '-veto');
  await writeFile(vetoFile, 'veto navigation');
  const veto = page.waitForResponse(response => response.url() === history && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  expect((await veto).ok()).toBe(false);
  await expect(page.getByRole('button', { name: 'Cancel history edit' })).toBeEnabled();
  await expect(composer).toHaveValue('history:refused');
  await expect(page.getByRole('log')).toContainText('Question selected for refusal');
  await rm(vetoFile);
  const accepted = page.waitForResponse(response => response.url() === history && response.request().method() === 'POST');
  const stopped = page.waitForResponse(response => response.url().endsWith('/api/agent/runs') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const receipt = await (await accepted).json() as { treeRevision: string };
  expect((await stopped).ok()).toBe(false);
  await expect(page.getByRole('button', { name: 'Cancel history edit' })).toHaveCount(0);
  await expect(composer).toHaveValue('history:refused');
  await expect(page.getByRole('log')).not.toContainText('Question selected for refusal');
  expect((await store.loadSession(source.id))!.activeLeafId).toBe(branchPoint);
  expect(calls.get('refused')).toBeUndefined();
  const away = await page.request.post(history, { data: { cwd, entryId, expectedActiveLeafId: branchPoint } });
  expect(away.status(), await away.text()).toBe(200);
  const back = await page.request.post(history, { data: { cwd, entryId: branchPoint, expectedActiveLeafId: entryId } });
  expect(back.status(), await back.text()).toBe(200);
  const retired = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: source.id, cwd,
    input: 'history:retired', expectedActiveLeafId: branchPoint, expectedTreeRevision: receipt.treeRevision } });
  expect(retired.status(), await retired.text()).toBe(409);
  expect(await retired.json()).toMatchObject({ code: 'SESSION_BRANCH_CHANGED' });
  expect(calls.get('retired')).toBeUndefined();
});

test('native history edit retires its late navigation response after leaving the view', async ({ page }) => {
  const store = new JsonlSessionStore(path.join(root, 'data', 'sessions'));
  const manager = new SessionManager({ store });
  const source = await manager.create({ cwd, title: 'History response source' });
  await manager.addMessage(source.id, { role: 'user', content: 'Source question' });
  const other = await create(page, 'Replacement history view');
  const history = `**/api/agent/sessions/${source.id}/history`;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let accepted = false, delivered = false, sent = false;
  page.on('request', request => {
    if (request.url().endsWith('/api/agent/runs') && request.postDataJSON()?.input === 'history:late-edit') sent = true;
  });
  await page.route(history, async route => {
    const response = await route.fetch(); accepted = response.ok();
    await held;
    try { await route.fulfill({ response }); } catch { /* Retired browser transport. */ }
    delivered = true;
  });
  try {
    await page.goto(`${base}/chat/${source.id}?cwd=${encodeURIComponent(cwd)}`);
    await page.getByRole('button', { name: 'Edit from here' }).click();
    const stagedEdit = page.getByRole('button', { name: 'Cancel history edit', exact: true });
    // Observe the stage without polling or repeating the click; never submit a known ordinary draft.
    expect(await stagedEdit.isVisible(), 'History edit was not staged after clicking Edit from here').toBe(true);
    const composer = page.getByRole('textbox', { name: 'Message composer' });
    await composer.fill('history:late-edit');
    expect(await stagedEdit.isVisible(), 'Staged history edit was lost before clicking Send').toBe(true);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => accepted).toBe(true);
    await openNavigation(page);
    await page.locator(`.sidebar-nav a.session-main[href^="/chat/${other.id}?"]`).click();
    await composer.fill('Replacement draft');
    release();
    await expect.poll(() => delivered).toBe(true);
    await expect(composer).toHaveValue('Replacement draft');
    expect(sent).toBe(false);
    expect((await store.loadSession(source.id))!.activeLeafId).toBeUndefined();
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }); }
});

for (const query of ['before', 'around']) test(`native late ${query} page is retired across an A/B/A view replacement`, async ({ page }) => {
  const { source, target } = await seedHistory(); const other = await create(page, 'Replacement conversation');
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let received = false, delivered = false;
  const pattern = `**/api/sessions/${source.id}/messages?*`;
  await page.route(pattern, async route => {
    if (!new URL(route.request().url()).searchParams.has(query)) { await route.continue(); return; }
    // Fetch genuine Express output, then delay only delivery. No invented body.
    const response = await route.fetch(); received = true; await held;
    try { await route.fulfill({ response }); } catch { /* The retired client may have aborted transport. */ }
    delivered = true;
  });
  try {
    await page.goto(`${base}/chat/${source.id}?cwd=${encodeURIComponent(cwd)}${query === 'around' ? '#' + target.id : ''}`);
    if (query === 'before') {
      const button = page.getByRole('button', { name: 'Load earlier messages', exact: true });
      await button.scrollIntoViewIfNeeded(); await button.click();
    }
    await expect.poll(() => received).toBe(true);
    await openNavigation(page);
    await page.locator(`.sidebar-nav a.session-main[href^="/chat/${other.id}?"]`).click();
    await expect(page).toHaveURL(new RegExp('/chat/' + other.id));
    await page.locator(`.sidebar-nav a.session-main[href^="/chat/${source.id}?"]`).click();
    await expect(page).toHaveURL(new RegExp('/chat/' + source.id + '\\?'));
    await page.getByRole('button', { name: 'More conversation actions', exact: true }).click();
    await page.getByRole('button', { name: 'Conversation map', exact: true }).click();
    const count = page.locator('.conversation-minimap header'); const before = await count.textContent();
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true }); await composer.fill('New view intent'); await composer.focus();
    release(); await expect.poll(() => delivered).toBe(true);
    await expect(count).toHaveText(before!); await expect(composer).toHaveValue('New view intent'); await expect(composer).toBeFocused();
    await expect(page.getByRole('button', { name: 'Load earlier messages', exact: true })).toBeEnabled();
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }); }
});

test('native failed rich-reader asset retains readable text, draft and Stop without a global crash', async ({ page }) => {
  await page.route(/\/assets\/MarkdownContentRenderer-[^/]+\.js$/u, route => route.abort('failed'));
  const { key } = await begin(page, 'model');
  await expect(page.getByRole('log')).toContainText('Live reading prefix.');
  await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeEnabled();
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true }); await composer.fill('Keep this unsent draft');
  await gate(key + '-finish'); await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
  await expect(composer).toHaveValue('Keep this unsent draft');
});

test('native historical selection and its focused action survive new live output', async ({ page }) => {
  const session = await create(page);
  const text = 'This historical selection belongs to the reader.';
  for (const [role, content] of [['user', 'Read this history'], ['assistant', text]]) {
    const added = await page.request.post(`${base}/api/sessions/${session.id}/messages`, { data: { role, content } }); expect(added.status()).toBe(201);
  }
  await page.goto(`${base}/chat/${session.id}?cwd=${encodeURIComponent(cwd)}`);
  const paragraph = page.locator('.message.assistant p').filter({ hasText: text }); await expect(paragraph).toBeVisible();
  const run = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: session.id, cwd,
    provider: 'reading-upstream', model: 'reading-model', input: `model:${session.id}`, autoCompaction: false, maxRetries: 0 } }); expect(run.status()).toBe(202);
  await expect(page.getByRole('log')).toContainText('Live reading prefix.');
  const select = () => paragraph.evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.closest('.messages-container')!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  const address = page.url();
  const model = (await state(page, session.id)).run;
  const stops: string[] = [];
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'POST' && /^\/api\/agent\/runs\/[^/]+\/stop$/.test(pathname)) stops.push(pathname);
  });
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await composer.fill('Separate unsent draft');
  const toolbar = page.getByRole('toolbar', { name: 'Selected text actions' });
  const action = toolbar.getByRole('button', { name: 'Ask here', exact: true });
  try {
    await select();
    await action.focus();
    await page.keyboard.press('Escape');
    await expect(toolbar).toHaveCount(0);
    await expect(page.getByRole('main')).toBeFocused();
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(text);
    await expect(composer).toHaveValue('Separate unsent draft');
    await expect(page).toHaveURL(address);
    expect((await state(page, session.id)).run).toMatchObject({ id: model.id, phase: 'streaming' });
    expect(stops).toEqual([]);
    await composer.fill('');
    await select();
    await action.focus();
  } finally { await gate(session.id + '-finish'); }
  await expect(page.getByRole('log')).toContainText('Canonical reading complete.');
  await expect(action).toBeFocused(); expect(await page.evaluate(() => getSelection()!.toString())).toBe(text);
  // Activate the retained keyboard focus, not a pointer coordinate moving with live scroll.
  await page.keyboard.press('Enter'); await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toHaveValue(`> ${text}\n\n`);
});
