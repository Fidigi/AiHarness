import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { getProxy, start, stop } from '../index.js';
import { bedrockFrame as frame, bedrockText } from '../../../../tests/fixtures/bedrock-event-stream.js';

it.each([['sigv4', 'fixture:0'], ['bearer', 'fixture:0'], ['bearer', 'in.moonshotai.kimi-k3.1'], ['bearer', 'us.zai.glm-5.3'],
  ['bearer', 'openai.gpt-5.5'], ['bearer', 'anthropic.claude-opus-5-5'], ['bearer', 'ca.anthropic.claude-haiku-5-5'], ['bearer', 'us.amazon.ergo-1.0']] as const)(
  'routes built-in Bedrock %s/%s settings through actual binary HTTP and reloads encrypted credentials and native history', async (auth, model) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-bedrock-http-'));
  const cwd = path.join(root, 'work'), dataDir = path.join(root, 'private');
  const kimi = model === 'in.moonshotai.kimi-k3.1', nativeProfile = model !== 'fixture:0';
  const gpt = model === 'openai.gpt-5.5', opus = model === 'anthropic.claude-opus-5-5';
  const haiku = model === 'ca.anthropic.claude-haiku-5-5', rotate = haiku || model === 'us.amazon.ergo-1.0';
  const signature = rotate ? 'synthetic-bedrock-http' : 'synthetic-kimi-http', replacement = 'synthetic-rotated-bearer';
  const calls: Array<{ url?: string; authorization?: string; token?: string; authHeaders: string[]; body: unknown }> = [];
  const keyFile = path.join(root, 'loopback.key'), certFile = path.join(root, 'loopback.crt');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', keyFile, '-out', certFile], { stdio: 'ignore', timeout: 10_000 });
  const authorities = getCACertificates();
  const cert = await readFile(certFile, 'utf8'); setDefaultCACertificates([...authorities, cert]);
  let fixtureError: unknown;
  const upstream = createServer({ key: await readFile(keyFile), cert }, async (request, response) => {
    try {
      let text = ''; for await (const chunk of request) { text += chunk; expect(text.length).toBeLessThan(2_000_000); }
      calls.push({ url: request.url, authorization: request.headers.authorization, token: request.headers['x-amz-security-token'] as string, authHeaders: Object.keys(request.headers).filter(name => name.startsWith('x-amz-')), body: JSON.parse(text) });
      response.writeHead(200, { 'content-type': 'application/vnd.amazon.eventstream' });
      response.end(auth === 'sigv4' && calls.length === 1
        ? frame('throttlingException', { message: 'Too many tokens, please wait before trying again. private-bedrock-throttle' }, 'exception')
        : kimi || rotate ? Buffer.concat([
          frame('messageStart', { role: 'assistant' }),
          frame('contentBlockDelta', { contentBlockIndex: 0, delta: { reasoningContent: { text: 'consider' } } }),
          frame('contentBlockDelta', { contentBlockIndex: 0, delta: { reasoningContent: { signature } } }),
          frame('contentBlockStop', { contentBlockIndex: 0 }),
          frame('contentBlockDelta', { contentBlockIndex: 1, delta: { reasoningContent: { redactedContent: 'AP8B' } } }),
          frame('contentBlockStop', { contentBlockIndex: 1 }),
          frame('contentBlockDelta', { contentBlockIndex: 2, delta: { text: 'native-bedrock-http-ok' } }),
          frame('contentBlockStop', { contentBlockIndex: 2 }), frame('messageStop', { stopReason: 'end_turn' }),
          frame('metadata', { usage: { inputTokens: 7, outputTokens: 2, cacheReadInputTokens: 3, totalTokens: 12 } }),
        ]) : bedrockText('native-bedrock-http-ok', 'end_turn', gpt
          ? { inputTokens: 271996 + calls.length, outputTokens: 2, cacheReadInputTokens: 3, totalTokens: 272001 + calls.length }
          : { inputTokens: 7, outputTokens: 2, cacheReadInputTokens: 3, totalTokens: 12 }));
    } catch (error) { fixtureError = error; response.writeHead(500); response.end('Invalid Bedrock fixture'); }
  });
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const transport = globalThis.fetch;
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('Non-loopback Bedrock fixture transport refused.');
    return transport(input, init);
  });
  vi.stubEnv('AI_HARNESS_MASTER_KEY', 'disposable-bedrock-http-master');
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'bedrock-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'bedrock-admin');
  const privateValue = auth === 'sigv4' ? 'disposablehttpsecret' : 'disposablehttp:opaque:bearer';
  const credential = auth === 'sigv4' ? 'DISPOSABLEHTTP:disposablehttpsecret:disposablehttpsession' : JSON.stringify({ bearerToken: privateValue });
  let sessionId: string | undefined;
  if (auth === 'bearer') vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', privateValue);
  try {
    await mkdir(cwd);
    for (let index = 0; index < 2; index++) {
      const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
      const base = `http://127.0.0.1:${server.port}`, headers = { 'Content-Type': 'application/json', Authorization: 'Bearer bedrock-admin' };
      if (auth === 'bearer') {
        expect((await fetch(`${base}/api/providers`, { headers })).status).toBe(200);
        const restored = getProxy().getAgentProvider('bedrock');
        expect(restored?.validateConfig()).toBe(true);
        expect((restored as unknown as { config: { apiKey: string } }).config.apiKey).toBe(privateValue);
      }
      const post = (route: string, body: unknown, token = 'bedrock-admin') => fetch(`${base}${route}`, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      const rotated = rotate && index === 1;
      const definition = { type: 'bedrock', apiKey: rotated ? replacement : credential, model,
        baseUrl: `https://127.0.0.1:${(upstream.address() as { port: number }).port}/${rotated ? 'replacement' : 'proxy'}` };
      if (!index) {
        expect((await post('/api/config', definition, 'bedrock-user')).status).toBe(403);
        expect((await post('/api/config', { ...definition, baseUrl: definition.baseUrl.replace('https:', 'http:') })).status).toBe(400);
        expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
      }
      // Built-in credential reload does not restore a runtime-only endpoint override.
      if (!index || nativeProfile) {
        const saved = await post('/api/config', definition); const savedText = await saved.text();
        expect(saved.status, savedText).toBe(200); expect(savedText).not.toContain(privateValue);
        expect(await readFile(path.join(dataDir, 'credentials.enc'), 'utf8')).not.toContain(privateValue);
      }
      if (!index || nativeProfile) {
        const response = await post('/api/agent/runs', { cwd, provider: 'bedrock', model, input: 'hello', ...(sessionId ? { sessionId } : {}),
          ...(nativeProfile ? { thinking: (kimi || opus) && !index ? 'off' : index ? 'max' : 'xhigh', autoCompaction: false, maxRetries: 0 } : {}),
          ...(auth === 'sigv4' ? { maxRetries: 1 } : {}) });
        expect(response.status).toBe(202);
        const { run } = await response.json() as { run: { id: string; sessionId: string } }; sessionId = run.sessionId;
        await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(result => result.json())).toMatchObject({ phase: 'completed' }));
      }
      const catalog = await fetch(`${base}/api/models`, { headers }).then(result => result.json());
      const models = catalog.providers.find((provider: { provider: string }) => provider.provider === 'bedrock')?.models;
      if (!index) expect(models).toContainEqual(expect.objectContaining({ id: model, api: 'bedrock-converse-stream', available: true }));
      else expect(models.some((item: { available: boolean; api: string }) => item.available && item.api === 'bedrock-converse-stream')).toBe(true);
      const text = await fetch(`${base}/api/agent/sessions/${sessionId}/state`, { headers }).then(result => result.text());
      expect(text).toContain('native-bedrock-http-ok'); expect(text).toContain('"api":"bedrock-converse-stream"');
      const journal = await readFile(path.join(dataDir, 'sessions', `${sessionId}.jsonl`), 'utf8');
      const entries = journal.trim().split('\n').map(line => JSON.parse(line));
      expect(entries.some(entry => entry.type === 'compaction')).toBe(false);
      if (gpt) {
        expect(models).toContainEqual(expect.objectContaining({ id: model, contextWindow: 1050000, maxOutputTokens: 128000 }));
        const replies = entries.filter(entry => entry.type === 'message' && entry.role === 'assistant');
        expect(replies).toHaveLength(index + 1);
        expect(replies[0].usage).toMatchObject({ totalTokens: 272002, costUsd: expect.closeTo((271997 * 5.5 + 2 * 33 + 3 * 0.55) / 1e6, 12) });
        if (index) expect(replies[1].usage).toMatchObject({ totalTokens: 272003, costUsd: expect.closeTo((271998 * 11 + 2 * 49.5 + 3 * 1.1) / 1e6, 12) });
      } else expect(entries).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider: 'bedrock', api: 'bedrock-converse-stream',
        usage: expect.objectContaining({ inputTokens: 7, outputTokens: 2, cacheReadTokens: 3, totalTokens: 12 }) }));
      expect(text + journal + JSON.stringify(catalog)).not.toContain(privateValue);
      expect(text + journal).not.toContain('private-bedrock-throttle');
      if (rotate) expect(text + journal + JSON.stringify(catalog) + await readFile(path.join(dataDir, 'credentials.enc'), 'utf8')).not.toContain(replacement);
      if (kimi || rotate) {
        // Authenticated state is the native history; ordinary JSON export is not.
        expect((await fetch(`${base}/api/agent/sessions/${sessionId}/state`)).status).toBe(401);
        const exported = await fetch(`${base}/api/sessions/${sessionId}/export?format=json`, { headers });
        expect(exported.status).toBe(200); const ordinary = await exported.text();
        for (const value of [signature, 'AP8B']) {
          expect(text).toContain(value); expect(journal).toContain(value); expect(ordinary).not.toContain(value);
        }
      }
      await stop();
      if (auth === 'bearer') vi.stubEnv('AWS_BEARER_TOKEN_BEDROCK', undefined);
    }
    expect(fixtureError).toBeUndefined(); expect(calls).toHaveLength(auth === 'sigv4' || nativeProfile ? 2 : 1);
    if (auth === 'sigv4') expect(calls[1]).toMatchObject({ body: calls[0].body, url: calls[0].url, authorization: expect.stringContaining('Credential=DISPOSABLEHTTP/') });
    expect(calls[0]).toMatchObject({ url: `/proxy/model/${encodeURIComponent(model)}/converse-stream`, authorization: auth === 'sigv4' ? expect.stringContaining('Credential=DISPOSABLEHTTP/') : `Bearer ${privateValue}`, token: auth === 'sigv4' ? 'disposablehttpsession' : undefined, body: { messages: expect.any(Array) } });
    if (auth === 'bearer') expect(calls[0].authHeaders).toEqual([]);
    if (rotate) {
      expect(calls[1]).toMatchObject({ authorization: `Bearer ${replacement}`, url: `/replacement/model/${model}/converse-stream`,
        body: { messages: expect.arrayContaining([{ role: 'assistant', content: [
          { reasoningContent: { reasoningText: { text: 'consider', ...(haiku ? { signature } : {}) } } },
          { reasoningContent: { redactedContent: 'AP8B' } }, { text: 'native-bedrock-http-ok' },
        ] }]) } });
      expect(JSON.stringify(calls[1])).not.toContain(privateValue);
      if (haiku) expect(calls[1].body).toMatchObject({ additionalModelRequestFields: { output_config: { effort: 'max' } } });
      else expect(calls[1].body).not.toHaveProperty('additionalModelRequestFields');
    } else if (nativeProfile) {
      expect(calls[0].body).toMatchObject({ additionalModelRequestFields: opus ? { output_config: { effort: 'low' } }
        : gpt ? { reasoning: { effort: 'xhigh' } } : { reasoning_effort: kimi ? 'none' : 'xhigh' } });
      expect(calls[1].body).toMatchObject({ additionalModelRequestFields: opus ? { output_config: { effort: 'max' } }
        : gpt ? { reasoning: { effort: 'max' } } : { reasoning_effort: 'max' }, messages: expect.arrayContaining([
        { role: 'assistant', content: [{ text: 'native-bedrock-http-ok' }] },
      ]) });
    }
  } finally {
    await stop(); upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve())); vi.unstubAllEnvs(); vi.unstubAllGlobals(); setDefaultCACertificates(authorities); await rm(root, { recursive: true, force: true });
  }
}, 30_000);
