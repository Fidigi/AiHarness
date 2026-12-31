import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { start, stop } from '../packages/server/dist/index.js';
import { expect, test } from './fixtures/test-budget';
import { closeSettings, selectModelSettings, selectProviderCredential } from './fixtures/settings-navigation';

for (const model of ['gemini-4-carbon', 'gemini-4-neon', 'vendor-gemini-4-argon']) test(`Settings explicitly saves a Vertex Cloud key and preserves the legacy Bearer choice without a credential-bearing discovery (${model})`, async ({ page }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-vertex-key-settings-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'data'), key = 'synthetic-stored-vertex-browser-key'; await mkdir(cwd);
  const names = ['HOME', 'AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR', 'AI_HARNESS_MASTER_KEY', 'GOOGLE_VERTEX_ACCESS_TOKEN', 'GOOGLE_CLOUD_API_KEY', 'GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION', 'GOOGLE_APPLICATION_CREDENTIALS', 'AI_HARNESS_VERTEX_API_KEY_COMMAND', 'VERTEX_BASE_URL', 'VERTEX_MODEL'] as const, previous = names.map(name => process.env[name]); for (const name of names) delete process.env[name]; Object.assign(process.env, { HOME: path.join(root, 'home'), AI_HARNESS_AUTH_TOKEN: 'stored-vertex-user', AI_HARNESS_ADMIN_TOKEN: 'stored-vertex-admin', AI_HARNESS_AGENT_DIR: path.join(root, 'agent'), AI_HARNESS_MASTER_KEY: 'synthetic-stored-vertex-browser-master' });
  const original = globalThis.fetch; let calls = 0, fixtureError: unknown;
  const alias = model === 'vendor-gemini-4-argon';
  if (alias) { process.env.VERTEX_MODEL = model; await writeFile(path.join(cwd, 'probe.txt'), 'alias-browser-read'); }
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://aiplatform.googleapis.com/')) return original(url, init);
    try {
      calls++;
      expect(String(url)).toBe(`https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:streamGenerateContent?alt=sse`);
      const body = JSON.parse(String(init?.body));
      if (!alias) expect(body.generationConfig).toMatchObject({ maxOutputTokens: 65536, thinkingConfig: { thinkingLevel: model === 'gemini-4-neon' ? 'XHIGH' : 'LOW' } });
      if (alias && calls === 2) {
        expect(body.contents.at(-2).parts[0].functionCall.id).toBe('browser-alias');
        expect(body.contents.at(-1).parts[0].functionResponse).toMatchObject({ id: 'browser-alias', response: { output: expect.stringContaining('alias-browser-read') } });
        expect(String(init?.body)).not.toContain('dG9vbA==');
      }
      const headers = new Headers(init?.headers); expect(headers.get('x-goog-api-key')).toBe(key); expect(headers.has('authorization')).toBe(false);
      const part = alias && calls === 1 ? { functionCall: { id: 'browser-alias', name: 'read', args: { path: 'probe.txt' } }, thoughtSignature: 'dG9vbA==' } : { text: 'browser-stored-vertex-ready ' + key };
      return new Response('data: ' + JSON.stringify({ candidates: [{ content: { role: 'model', parts: [part] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 2, totalTokenCount: 10 } }) + '\n\n', { headers: { 'content-type': 'text/event-stream' } });
    } catch (error) { fixtureError = error; return new Response('Synthetic Vertex browser fixture refused', { status: 500 }); }
  };
  try {
    const server = await start({ port: 0, host: '127.0.0.1', dataDir, defaultCwd: cwd, allowedRoots: [cwd], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true }), base = `http://127.0.0.1:${server.port}`; expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'stored-vertex-admin' } })).status()).toBe(200); expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200); await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'en')); await page.goto(`${base}/settings?cwd=${encodeURIComponent(cwd)}#providers`);
    await selectProviderCredential(page, 'Google Vertex AI');
    const selector = page.getByRole('combobox', { name: 'Vertex credential type to save', exact: true }); await expect(selector).toHaveValue('bearer'); await selector.selectOption('api-key'); const input = page.getByLabel('API Key for Google Vertex AI', { exact: true }); await input.fill(key);
    await selectProviderCredential(page, 'OpenAI');
    await selectProviderCredential(page, 'Google Vertex AI');
    await expect(selector).toHaveValue('api-key'); await expect(input).toHaveValue(key);
    const [saved] = await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/config') && response.request().method() === 'POST'), input.locator('..').getByRole('button', { name: 'Save', exact: true }).click()]); expect(saved.status()).toBe(200); expect(saved.request().postDataJSON()).toMatchObject({ type: 'vertex', vertexAuthMode: 'api-key' }); await expect(input).toHaveValue('••••••••'); expect(calls).toBe(0);
    expect((await page.request.patch(`${base}/api/configuration/scope`, { data: { scope: 'global', values: { provider: 'vertex', model, thinking: model === 'gemini-4-neon' ? 'xhigh' : 'off', toolPreset: alias ? 'read-only' : 'chat-only' } } })).status()).toBe(200); await page.reload(); await closeSettings(page); await page.getByRole('button', { name: 'New chat', exact: true }).click(); const composer = page.getByRole('textbox', { name: 'Message composer' }); await composer.fill('Stored Vertex browser probe'); await composer.press('Enter'); await expect(page.locator('.message.assistant').last()).toContainText('browser-stored-vertex-ready'); await expect(page.locator('.message.assistant').last()).not.toContainText(key); expect(calls).toBe(alias ? 2 : 1); await page.reload(); await expect(page.locator('.message.assistant').last()).toContainText('browser-stored-vertex-ready'); expect(calls).toBe(alias ? 2 : 1); expect(fixtureError).toBeUndefined(); expect(await readFile(path.join(dataDir, 'credentials.enc'), 'utf8')).not.toContain(key); expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(key);
  } finally { await page.goto('about:blank').catch(() => undefined); await stop(); globalThis.fetch = original; names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; }); await rm(root, { recursive: true, force: true }); }
});

test('new chats without a model use the current Baseten, Hugging Face and Z.ai Coding CN defaults', async ({ page }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-withdrawn-defaults-')), cwd = path.join(root, 'work');
  const names = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR', 'AI_HARNESS_MASTER_KEY'] as const;
  const previous = names.map(name => process.env[name]);
  process.env.AI_HARNESS_AUTH_TOKEN = 'default-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'default-admin';
  process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent'); process.env.AI_HARNESS_MASTER_KEY = 'synthetic-default-master';
  const calls: unknown[] = [];
  const wire = createServer(async (request, response) => {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const { model } = JSON.parse(raw); calls.push({ model, path: request.url, auth: request.headers.authorization });
    const frame = { model, choices: [{ index: 0, delta: { content: 'Selected ' + model }, finish_reason: 'stop' }] };
    response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`);
  });
  await mkdir(cwd); await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
  try {
    const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd, allowedRoots: [cwd], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true });
    const base = `http://127.0.0.1:${server.port}`;
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'default-admin' } })).status()).toBe(200);
    expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200);
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'en'));
    for (const [dialect, model] of [['baseten', 'zai-org/GLM-5.3'], ['huggingface', 'moonshotai/Kimi-K2.7-Code'], ['zai-coding-cn', 'glm-5.3']]) {
      const id = `native-${dialect}`, key = `synthetic-${dialect}`;
      expect((await page.request.post(`${base}/api/provider-registry/custom`, { data: { id, name: id, dialect, apiKey: key,
        baseUrl: `http://127.0.0.1:${(wire.address() as { port: number }).port}/${dialect}` } })).status()).toBe(201);
      expect((await page.request.patch(`${base}/api/configuration/scope`, { data: { scope: 'global', values: { provider: id, toolPreset: 'chat-only' } } })).status()).toBe(200);
      await page.goto(`${base}/?cwd=${encodeURIComponent(cwd)}`);
      await page.getByRole('button', { name: 'New chat', exact: true }).click();
      const composer = page.getByRole('textbox', { name: 'Message composer' });
      await composer.fill('Select the default'); await composer.press('Enter');
      await expect(page.locator('.message.assistant')).toContainText('Selected ' + model);
      expect(calls.at(-1)).toEqual({ model, path: `/${dialect}/chat/completions`, auth: `Bearer ${key}` });
    }
    expect(calls).toHaveLength(3);
  } finally {
    await page.goto('about:blank').catch(() => undefined); await stop(); wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve()));
    names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
    await rm(root, { recursive: true, force: true });
  }
});

for (const { title, id, dialect: nativeDialect, name, model, count } of [
  { title: 'Settings saves a native mixed dialect and sends its Google conversation without extension injection',
    id: 'native-zen', dialect: 'opencode', name: 'Native Zen', model: 'gemini-3.1-pro', count: 86 },
  { title: 'Settings saves native OpenCode Zen and sends Gemini Argon without an invented version',
    id: 'native-zen-argon', dialect: 'opencode', name: 'Native Zen Argon', model: 'gemini-4-argon', count: 86 },
  { title: 'Settings imports Baseten Nemotron VL and sends a PNG with template thinking',
    id: 'native-baseten', dialect: 'baseten', name: 'Native Baseten', model: 'nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B', count: 23 },
  { title: 'Settings imports Hugging Face Flash Next and sends a PNG with xhigh effort',
    id: 'native-hf', dialect: 'huggingface', name: 'Native Hugging Face', model: 'Qwen/Qwen3.8-Flash-Next', count: 93 },
  { title: 'Settings imports Together Qwen4 Max and sends a PNG with binary reasoning',
    id: 'native-together', dialect: 'together', name: 'Native Together', model: 'Qwen/Qwen4-Max', count: 24 },
  { title: 'Settings imports Ant Ling vision and sends a PNG with unknown pricing',
    id: 'native-ling', dialect: 'ant-ling', name: 'Native Ling', model: 'Ling-3.2-flash', count: 5 },
  { title: 'Settings sends a Kimi tool addition at the preset change and preserves its position after reload',
    id: 'native-zen-kimi', dialect: 'opencode', name: 'Native Zen Kimi', model: 'kimi-k3.1-pro', count: 86 },
  { title: 'Settings saves native OpenCode Zen and sends Seaglass without reporting a zero tariff',
    id: 'native-zen-seaglass', dialect: 'opencode', name: 'Native Zen Seaglass', model: 'seaglass-alpha-free', count: 86 },
  { title: 'Settings imports the Qwen CN Kimi cap and sends low effort on dated DeepSeek',
    id: 'native-qwen-cn', dialect: 'qwen-token-plan-cn', name: 'Native Qwen CN', model: 'deepseek-v4-pro-0813', count: 21 },
  { title: 'Settings imports Fireworks Inkling 2 Mini and clamps off to adaptive minimal',
    id: 'native-fw', dialect: 'fireworks', name: 'Native Fireworks', model: 'accounts/fireworks/models/inkling-2-mini', count: 38 },
  { title: 'Settings imports Vercel Gateway Sonnet Batch and clamps off to adaptive low',
    id: 'native-vercel', dialect: 'vercel-ai-gateway', name: 'Native Vercel Gateway', model: 'anthropic/claude-sonnet-5.5-batch', count: 262 },
  { title: 'Settings saves native Cloudflare AI Gateway and preserves indexed Completions after tenant rotation',
    id: 'native-cf', dialect: 'cloudflare-ai-gateway', name: 'Native Cloudflare Gateway', model: 'workers-ai/@cf/openai/gpt-oss-120b', count: 50 },
  { title: 'Settings saves native OpenCode Go and sends its Hy4 Flash conversation without extension injection',
    id: 'native-go', dialect: 'opencode-go', name: 'Native Go', model: 'hy4-flash', count: 33 },
  { title: 'Settings saves native OpenCode Go and sends its Gemini Argon conversation without extension injection',
    id: 'native-go-argon', dialect: 'opencode-go', name: 'Native Go Argon', model: 'gemini-4-argon', count: 33 },
]) test(title, async ({ page }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-native-settings-'));
  const cwd = path.join(root, 'work'), dataDir = path.join(root, 'data'), hy4 = model === 'hy4-flash', argon = model === 'gemini-4-argon';
  const key = 'synthetic-native-settings-key', gateway = nativeDialect === 'cloudflare-ai-gateway', qwen = nativeDialect === 'qwen-token-plan-cn';
  const seaglass = model === 'seaglass-alpha-free', fireworks = nativeDialect === 'fireworks', messages = fireworks || nativeDialect === 'vercel-ai-gateway';
  const ling = model === 'Ling-3.2-flash', png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
  const together = nativeDialect === 'together', baseten = nativeDialect === 'baseten';
  const kimi = model === 'kimi-k3.1-pro';
  const hf = nativeDialect === 'huggingface';
  const completions = hy4 || gateway || qwen || seaglass || ling || together || baseten || kimi || hf;
  const pair = [0, 1].map(index => ({ type: 'reasoning.text', index, signature: `private-web-gateway-${index}` }));
  const names = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR', 'AI_HARNESS_MASTER_KEY'] as const;
  const previous = names.map(name => process.env[name]);
  process.env.AI_HARNESS_AUTH_TOKEN = 'native-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'native-admin';
  process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent'); process.env.AI_HARNESS_MASTER_KEY = 'synthetic-native-settings-master';
  const calls: Array<{ url?: string; key: string | string[] | undefined; body: Record<string, unknown> }> = [];
  let fixtureError: unknown;
  const wire = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
      calls.push({ url: request.url, key: messages ? request.headers['x-api-key'] : gateway ? request.headers['cf-aig-authorization'] : completions ? request.headers.authorization : request.headers['x-goog-api-key'], body: JSON.parse(Buffer.concat(chunks).toString()) });
      if (gateway && calls.length === 2) expect(request.headers['x-tenant']).toBe('second');
      if (argon) { expect(request.headers.authorization).toBeUndefined(); expect(request.headers['x-api-key']).toBeUndefined(); }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      if (messages) {
        expect(request.headers.authorization).toBeUndefined();
        const events = [{ type: 'message_start', message: { id: 'answer', model, usage: { input_tokens: 4, output_tokens: 0 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Native mixed Settings reply.' } },
          { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' }];
        response.end(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('')); return;
      }
      if (gateway && calls.length === 1) for (const detail of pair) response.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_details: [detail] } }] })}\n\n`);
      const frame = completions ? { model, choices: [{ delta: { content: 'Native mixed Settings reply.' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 } }
        : { candidates: [{ content: { role: 'model', parts: [{ text: 'Native mixed Settings reply.' }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 1, totalTokenCount: 5 } };
      response.end(`data: ${JSON.stringify(frame)}\n\n` + (completions ? 'data: [DONE]\n\n' : ''));
    } catch (error) { fixtureError = error; response.statusCode = 500; response.end('Invalid native Settings fixture'); }
  });
  await mkdir(cwd); await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
  try {
    const server = await start({ port: 0, host: '127.0.0.1', dataDir, defaultCwd: cwd, allowedRoots: [cwd], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true });
    const base = `http://127.0.0.1:${server.port}`;
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'native-admin' } })).status()).toBe(200);
    expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200);
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'en'));
    await page.goto(`${base}/settings?cwd=${encodeURIComponent(cwd)}#provider-lifecycle`);
    const section = page.locator('#provider-lifecycle');
    if (await section.locator('details.custom-resource-editor').getAttribute('open') === null)
      await section.getByText('Create or edit a compatible provider', { exact: true }).click();
    const form = section.locator('form');
    await form.getByLabel('ID', { exact: true }).fill(id); await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByLabel('Base URL', { exact: true }).fill(`http://127.0.0.1:${(wire.address() as { port: number }).port}/owned`);
    const dialect = form.getByRole('combobox', { name: 'API dialect', exact: true });
    for (const value of ['ant-ling', 'baseten', 'fireworks', 'huggingface', 'kimi-coding', 'meta', 'minimax', 'minimax-cn', 'opencode-go', 'opencode', 'together', 'xai', 'xiaomi', 'moonshot-cn'])
      await expect(dialect.locator(`option[value="${value}"]`)).toHaveCount(1);
    await dialect.selectOption(nativeDialect); await form.getByLabel('API key', { exact: true }).fill(key);
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    const card = section.locator(`[data-settings-selection="${id}"]`);
    await expect(card).toContainText(nativeDialect); expect(calls).toEqual([]);
    await page.reload(); await expect(card).toContainText(nativeDialect);
    if (await section.locator('details.custom-resource-editor').getAttribute('open') === null)
      await section.getByText('Create or edit a compatible provider', { exact: true }).click();
    const [connection] = await Promise.all([page.waitForResponse(response => response.url().endsWith(`/api/provider-registry/auth/${id}/test`)),
      card.getByRole('button', { name: 'Test connection', exact: true }).click()]);
    expect(connection.status()).toBe(409); expect(calls).toEqual([]);
    const [imported] = await Promise.all([page.waitForResponse(response => response.url().endsWith(`/api/provider-registry/custom/${id}/import-models`)),
      card.getByRole('button', { name: 'Import models', exact: true }).click()]);
    expect(imported.status()).toBe(200); const models = await imported.json(); expect(models).toHaveLength(count); expect(calls).toEqual([]);
    if (gateway) expect(models).toContainEqual(expect.objectContaining({ id: 'workers-ai/@cf/daily-co/phonellm-mini-alpha-2', contextWindow: 262140,
      maxOutputTokens: 262140, pricing: { inputPerMillion: 0.06, outputPerMillion: 0.24, cacheReadPerMillion: 0, cacheWritePerMillion: 0 } }));
    if (seaglass || ling) {
      const row = models.find((entry: { id: string }) => entry.id === model);
      expect(row).toMatchObject(ling ? { contextWindow: 1000000, maxOutputTokens: 32768, capabilities: { imageInput: true } }
        : { contextWindow: 1048576, maxOutputTokens: 131072, capabilities: { imageInput: false } });
      expect(row).not.toHaveProperty('pricing');
    }
    if (hy4 || argon) expect(models).toContainEqual(expect.objectContaining({ id: model, contextWindow: 1048576, maxOutputTokens: 65536 }));
    if (qwen) expect(models).toContainEqual(expect.objectContaining({ id: 'kimi-k2.7-code', contextWindow: 262144, maxOutputTokens: 16384 }));
    expect((await page.request.patch(`${base}/api/configuration/scope`, { data: { scope: 'global', values: { provider: id, model, thinking: messages ? 'off' : qwen ? 'low' : 'high', toolPreset: 'chat-only' } } })).status()).toBe(200);
    await page.reload(); await closeSettings(page); await page.getByRole('button', { name: 'New chat', exact: true }).click();
    const composer = page.getByRole('textbox', { name: 'Message composer' });
    if (ling || together || baseten || hf) await page.locator('input[type="file"][accept*="image"]').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await composer.fill('Native mixed request'); await composer.press('Enter');
    await expect(page.locator('.message.assistant')).toContainText('Native mixed Settings reply.');
    if (ling || together || baseten || hf) expect(JSON.stringify(calls[0].body.messages)).toContain(`data:image/png;base64,${png}`);
    expect(calls).toHaveLength(1); expect(calls[0]).toMatchObject(ling ? { key: `Bearer ${key}`, url: '/owned/chat/completions', body: { model, thinking: { type: 'enabled' } } }
      : messages ? { key, url: '/owned/v1/messages', body: { model, thinking: { type: 'adaptive' }, output_config: { effort: fireworks ? 'minimal' : 'low' } } }
      : baseten ? { key: `Bearer ${key}`, url: '/owned/chat/completions', body: { model, chat_template_args: { enable_thinking: true } } }
      : hf ? { key: `Bearer ${key}`, url: '/owned/chat/completions', body: { model, store: false, reasoning_effort: 'xhigh' } }
      : together ? { key: `Bearer ${key}`, url: '/owned/chat/completions', body: { model, reasoning: { enabled: true } } }
      : qwen ? { key: `Bearer ${key}`, url: '/owned/chat/completions', body: { model, enable_thinking: true, reasoning_effort: 'low' } }
      : gateway ? { key: `Bearer ${key}`, url: '/owned/compat/chat/completions', body: { model } } : hy4 || seaglass || kimi ? { key: `Bearer ${key}`, url: '/owned/v1/chat/completions', body: { model, reasoning_effort: 'high' } }
      : { key, url: `${argon ? '/owned' : '/owned/v1'}/models/${model}:streamGenerateContent?alt=sse`,
        body: { generationConfig: { thinkingConfig: { thinkingLevel: 'HIGH', includeThoughts: true }, ...(argon ? { maxOutputTokens: 65536 } : {}) } } });
    await page.reload(); await expect(page.locator('.message.assistant')).toContainText('Native mixed Settings reply.'); expect(calls).toHaveLength(1);
    const selectAgain = async () => {
      await page.locator('.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
      await selectModelSettings(page, 'providers'); await page.getByLabel('Select the AI Provider').selectOption(id);
      await selectModelSettings(page, 'model'); await page.locator('#model').getByLabel('Select the model', { exact: true }).selectOption(model);
      await closeSettings(page);
    };
    if (kimi) {
      for (const count of [2, 3]) {
        await selectAgain();
        await page.getByLabel('Tool preset', { exact: true }).selectOption('read-only');
        await composer.fill('Continue'); await composer.press('Enter');
        await expect(page.locator('.message.assistant')).toHaveCount(count);
        await expect(page.locator('.message.assistant').last()).toContainText('Native mixed Settings reply.');
        const body = calls[count - 1].body, rows = body.messages as Array<{ tools?: unknown }>;
        expect(body.tools).toBeUndefined(); expect(rows.filter(row => row.tools)).toHaveLength(1);
        expect(rows.at(count === 2 ? -1 : -3)).toMatchObject({ role: 'system', tools: expect.arrayContaining([
          expect.objectContaining({ function: expect.objectContaining({ name: 'read' }) }),
        ]) });
        if (count === 2) await page.reload();
      }
    }
    if (gateway) {
      await expect(page.locator('.message.assistant')).not.toContainText('private-web-gateway-');
      expect((await page.request.put(`${base}/api/provider-registry/custom/${id}`, { data: { headers: { 'x-tenant': 'second' } } })).status()).toBe(200);
      await selectAgain(); await composer.fill('Continue'); await composer.press('Enter');
      await expect(page.locator('.message.assistant')).toHaveCount(2);
      await expect(page.locator('.message.assistant').last()).toContainText('Native mixed Settings reply.');
      expect(calls).toHaveLength(2); expect(calls[1]?.key).toBe(`Bearer ${key}`);
      expect(calls[1]?.body.messages).toContainEqual(expect.objectContaining({ role: 'assistant', reasoning_details: pair.map(detail => ({ ...detail, text: '' })) }));
    }
    expect(fixtureError).toBeUndefined();
    for (const file of ['providers.json', 'provider-secrets.enc']) expect(await readFile(path.join(dataDir, file), 'utf8')).not.toContain(key);
    expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(key);
  } finally {
    await page.goto('about:blank').catch(() => undefined); await stop(); wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve()));
    names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
    await rm(root, { recursive: true, force: true });
  }
});
