import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';

it('reloads encrypted mixed OpenRouter configuration and executes native A/C plus guest T/I without metadata connection claims', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-router-http-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'private');
  const a = 'anthropic/claude-sonnet-4.6', c = 'google/gemini-3-pro-image', glm = '~z-ai/glm-latest', t = '~typesafe/jev-latest', i = 'black-forest-labs/flux-3-image';
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
  const keys = ['disposable-router-http-one', 'disposable-router-http-two'];
  const indexed = JSON.parse(await readFile(new URL('../../../../tests/fixtures/openrouter-indexed-reasoning.json', import.meta.url), 'utf8'));
  const code = (imageModel: string) => `if ((await models.getModelsOfType('classifier')).some(row=>row.id==='liquid/d1') || (await models.getAvailableOfType('image')).some(row=>row.id==='microsoft/mai-image-2.5')) throw Error('Retired operation');
    const q=await models.classifyQuestions({model:${JSON.stringify(t)},state:{context:"probe"},questions:{approved:{type:"boolean",prompt:"Approved?"}},images:[{mediaType:"image/png",data:${JSON.stringify(png)}}]}); if(q.responseId!==['gen','private','http','classifier'].join('-')) throw Error('Missing classifier ID'); const result=await models.generateImages({model:${JSON.stringify(imageModel)},prompt:"Generate",aspectRatio:"1:1",resolution:"1K"}); text("routed native T/I"); await image(result.images[0]); store("approved",q.answers.approved.value); return q.answers.approved.value;`;
  const calls: Array<{ url?: string; headers: import('node:http').IncomingHttpHeaders; body: Record<string, any> }> = [];
  let fixtureError: unknown;
  const malformedByCredential = new Set<string | undefined>();
  const wire = createServer(async (request, response) => {
    try {
      expect(request.method).toBe('POST');
      let text = ''; for await (const chunk of request) { text += chunk; expect(text.length).toBeLessThan(2_000_000); }
      const body = JSON.parse(text); calls.push({ url: request.url, headers: request.headers, body });
      if (request.url?.endsWith('/systemone')) {
        expect(body).toMatchObject({ model: t, state: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + png } }, { context: 'probe' }] });
        expect(request.headers['typesafe-danger-zone-images']).toBeUndefined();
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ id: 'gen-private-http-classifier', answers: { approved: { type: 'noul', noul: 0.8 } }, usage: {
          input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 }, cost: 0.003,
          ...(request.headers.authorization === `Bearer ${keys[1]}` ? { is_byok: true, cost_details: { upstream_inference_cost: 0.002 } } : { is_byok: false }),
        } })); return;
      }
      const usage = { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } };
      const imageUsage = { ...usage, completion_tokens_details: { reasoning_tokens: 1, image_tokens: 1 } };
      if (request.url === '/proxy/api/v1/images') {
        expect(body).toEqual({ model: i, prompt: 'Generate', response_format: 'b64_json', aspect_ratio: '1:1', resolution: '1K' });
        expect(request.headers['x-session-id']).toBeUndefined();
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ data: [{ b64_json: `data:image/png;base64,${png}` }], usage: { ...imageUsage, cost: 0.042 } })); return;
      }
      if (body.modalities) {
        expect(body).toMatchObject({ model: c, image_config: { aspect_ratio: '1:1', image_size: '1K' } });
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${png}` } }] } }], usage: imageUsage })); return;
      }
      const finished = body.messages.some((message: Record<string, any>) => message.role === 'tool'
        || Array.isArray(message.content) && message.content.some((part: Record<string, unknown>) => part.type === 'tool_result'));
      response.setHeader('content-type', 'text/event-stream');
      if (request.url?.endsWith('/chat/completions') && !malformedByCredential.has(request.headers.authorization)) {
        malformedByCredential.add(request.headers.authorization);
        const split = malformedByCredential.size === 2;
        if (split) response.write(`data: ${JSON.stringify({ choices: [{ native_finish_reason: 'malformed_response', delta: {} }] })}\n\n`);
        response.end(`data: ${JSON.stringify({ choices: [{ finish_reason: 'stop', native_finish_reason: split ? null : 'MALFORMED_RESPONSE', delta: {} }] })}\n\ndata: [DONE]\n\n`);
        return;
      }
      if (request.url?.endsWith('/messages')) {
        const events: unknown[] = [{ type: 'message_start', message: { model: body.model, usage: { input_tokens: 5, output_tokens: 2,
          cache_read_input_tokens: 4, cache_creation_input_tokens: 1, cache_creation: { ephemeral_1h_input_tokens: 1 } } } }];
        if (finished) events.push({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'native-router-http-ok' } });
        else events.push({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'script-1', name: 'codemode', input: {} } },
          { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ code: code(c) }) } });
        events.push({ type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: finished ? 'end_turn' : 'tool_use' }, usage: { output_tokens: 2 } }, { type: 'message_stop' });
        response.end(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''));
      } else {
        if (!finished) for (const reasoning_details of indexed.deltas) response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { reasoning_details } }] })}\n\n`);
        response.end([{ model: body.model, choices: [{ index: 0, delta: finished ? { content: 'native-router-http-ok' }
          : { tool_calls: [{ index: 0, id: 'script-1', type: 'function', function: { name: 'codemode', arguments: JSON.stringify({ code: code(i) }) } }] } }] },
          { choices: [{ index: 0, delta: {}, finish_reason: finished ? 'stop' : 'tool_calls', native_finish_reason: finished ? 'VENDOR_CODE_9' : 'TOOL_STOP' }], usage },
        ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n');
      }
    } catch (error) { fixtureError = error; response.statusCode = 500; response.end('Invalid OpenRouter fixture'); }
  });
  await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('AI_HARNESS_MASTER_KEY', 'disposable-router-http-master');
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'router-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'router-admin');
  try {
    await mkdir(cwd);
    for (const [index, key] of keys.entries()) {
      const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
      const base = `http://127.0.0.1:${server.port}`, headers = { 'Content-Type': 'application/json', Authorization: 'Bearer router-admin' };
      const post = (route: string, body: unknown, token = 'router-admin') => fetch(`${base}${route}`, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      const definition = { id: 'router-native', name: 'Native router', dialect: 'openrouter', apiKey: key,
        baseUrl: `http://127.0.0.1:${(wire.address() as { port: number }).port}/proxy/api/v1` };
      expect((await post('/api/provider-registry/custom', definition, 'router-user')).status).toBe(403);
      if (index) expect(await fetch(`${base}/api/provider-registry/custom`, { headers }).then(result => result.json()))
        .toContainEqual(expect.objectContaining({ id: 'router-native', dialect: 'openrouter', configured: true }));
      const saved = index ? await fetch(`${base}/api/provider-registry/custom/router-native`, { method: 'PUT', headers, body: JSON.stringify(definition) })
        : await post('/api/provider-registry/custom', definition);
      expect(saved.status).toBe(index ? 200 : 201); expect(await saved.text()).not.toContain(key);
      if (!index) {
        const fresh = await fetch(`${base}/api/models`, { headers }).then(result => result.json());
        const profiles = fresh.providers.find((provider: { provider: string }) => provider.provider === 'router-native').models;
        expect(profiles).toHaveLength(405); expect(profiles).toContainEqual(expect.objectContaining({ id: a, api: 'anthropic-messages', name: 'Anthropic: Claude Sonnet 4.6', contextWindow: 1000000, maxOutputTokens: 128000 }));
        expect(calls).toHaveLength(0);
      }
      for (const id of ['future/private', t, 'baseten/bison-1']) {
        expect((await post('/api/provider-registry/models', { provider: 'router-native', id })).status).toBe(400);
      }
      for (const model of [a, c]) expect((await post('/api/provider-registry/models', { provider: 'router-native', id: model,
        capabilities: { reasoning: true, imageInput: true, toolCalls: true }, contextWindow: 128000, maxOutputTokens: 2048 })).status).toBe(201);
      const before = calls.length;
      expect((await post('/api/provider-registry/auth/router-native/test', {})).status).toBe(409); expect(calls).toHaveLength(before);
      const imported = await post('/api/provider-registry/custom/router-native/import-models', {}); expect(imported.status).toBe(200);
      const importedModels = await imported.json(); expect(importedModels).toHaveLength(405);
      expect(importedModels).toContainEqual(expect.objectContaining({ id: 'amazon/ergo-1.0', contextWindow: 1048568, maxOutputTokens: 131072,
        capabilities: { reasoning: true, imageInput: false, toolCalls: true }, pricing: { inputPerMillion: 1, outputPerMillion: 3, cacheReadPerMillion: 0.03, cacheWritePerMillion: 0 } }));
      expect(importedModels).toContainEqual(expect.objectContaining({ id: glm, capabilities: expect.objectContaining({ imageInput: true }),
        pricing: { inputPerMillion: 0.7, outputPerMillion: 2.2, cacheReadPerMillion: 0.13, cacheWritePerMillion: 0 } }));
      expect(importedModels).toContainEqual(expect.objectContaining({ id: 'openai/gpt-4o', name: 'OpenAI: GPT-4o', contextWindow: 128000, maxOutputTokens: 16384,
        capabilities: { reasoning: false, imageInput: true, toolCalls: true }, pricing: { inputPerMillion: 2.5, outputPerMillion: 10, cacheReadPerMillion: 1.25, cacheWritePerMillion: 0 } }));
      for (const id of [a, c]) expect(importedModels).toContainEqual(expect.objectContaining({ id, contextWindow: 128000, maxOutputTokens: 2048 }));
      expect(importedModels.find((model: { id: string }) => model.id === 'openrouter/auto').pricing).toBeUndefined(); expect(calls).toHaveLength(before);
      const catalog = await fetch(`${base}/api/models`, { headers }).then(result => result.json());
      const models = catalog.providers.find((provider: { provider: string }) => provider.provider === 'router-native').models;
      expect(models).toContainEqual(expect.objectContaining({ id: a, api: 'anthropic-messages', available: true }));
      expect(models).toContainEqual(expect.objectContaining({ id: c, api: 'openai-completions', available: true }));
      expect(JSON.stringify(catalog)).not.toContain(key);
      expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
      expect((await fetch(`${base}/api/tools`, { method: 'PATCH', headers, body: JSON.stringify({ enabledTools: ['codemode'], toolPreset: 'default',
        powershellEnabled: false, codemodeEnabled: true, codemodeMode: 'only' }) })).status).toBe(200);
      for (const model of [a, c, glm]) {
        const attemptStart = calls.length;
        const response = await post('/api/agent/runs', { cwd, provider: 'router-native', model, input: 'Exercise native operations', autoCompaction: false,
          ...(model === c ? { maxRetries: 1 } : {}) });
        expect(response.status).toBe(202);
        const { run } = await response.json() as { run: { id: string; sessionId: string } };
        await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(result => result.json())).toMatchObject({ phase: 'completed' }));
        const state = await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers }).then(result => result.json());
        const tool = state.session.messages.find((message: { role: string }) => message.role === 'tool');
        expect(tool.isError).not.toBe(true); expect(tool.usage.totalTokens).toBe(24);
        expect(tool.metadata.codemode.store).toEqual({ approved: true });
        expect(tool.metadata.codemode.nestedCalls.map((call: { kind: string }) => call.kind)).toEqual(['classifier', 'image']);
        expect(tool.metadata.codemode.nestedCalls[0]).toMatchObject({ state: 'completed', usage: {
          totalTokens: 12, inputTokens: 5, cacheReadTokens: 4, cacheWriteTokens: 1, costUsd: index ? 0.005 : 0.003,
        } });
        expect(tool.metadata.codemode.nestedCalls[1]).toMatchObject({ state: 'completed', usage: { outputTokens: 2, reasoningTokens: 1, imageOutputTokens: 1, totalTokens: 12 } });
        expect(tool.metadata.codemode.usage).toMatchObject({ outputTokens: 4, reasoningTokens: 1, imageOutputTokens: 1, totalTokens: 24 });
        expect(JSON.stringify(state)).not.toContain('gen-private-http-classifier');
        expect(state.session.usage.totalTokens).toBe(48);
        if (model === glm) {
          expect(calls.slice(attemptStart).map(call => call.url)).toEqual([
            '/proxy/api/v1/chat/completions', '/proxy/api/v1/systemone', '/proxy/api/v1/images', '/proxy/api/v1/chat/completions',
          ]);
          expect(JSON.stringify(calls.at(-1)?.body.messages).split('data:image/png;base64,' + png)).toHaveLength(2);
          expect(state.session.messages.at(-1).usage.costUsd).toBeCloseTo(0.00000842, 12);
        }
        if (model === c) {
          expect(calls.slice(attemptStart).map(call => call.url)).toEqual([
            '/proxy/api/v1/chat/completions', '/proxy/api/v1/chat/completions', '/proxy/api/v1/systemone',
            '/proxy/api/v1/images', '/proxy/api/v1/chat/completions',
          ]);
          expect(calls[attemptStart + 1]?.body).toEqual(calls[attemptStart]?.body);
          expect(state.session.messages.at(-1).metadata.rawStopReason).toBe('stop.VENDOR_CODE_9');
          expect(JSON.stringify(calls[attemptStart + 4]?.body)).not.toContain('TOOL_STOP');
          expect(calls[attemptStart + 4]?.body.messages.find((message: { role: string }) => message.role === 'assistant')?.reasoning_details).toEqual(indexed.stream);
          const captured = state.session.messages.find((message: { role: string; toolCalls?: unknown[] }) => message.role === 'assistant' && message.toolCalls?.length);
          expect(JSON.parse(captured.blocks.find((block: { type: string }) => block.type === 'reasoning').thinkingSignature)).toEqual(indexed.stream);
          const exported = await fetch(`${base}/api/sessions/${run.sessionId}/export?format=json`, { headers });
          expect(exported.status).toBe(200); expect(await exported.text()).not.toMatch(/synthetic-indexed|Indexed internal text/);
          expect(tool.metadata.codemode.nestedCalls[1]).toMatchObject({ state: 'completed', usage: { totalTokens: 12, costUsd: 0.042 } });
        }
        const journal = await readFile(path.join(dataDir, 'sessions', `${run.sessionId}.jsonl`), 'utf8');
        expect(journal).not.toContain('gen-private-http-classifier');
        expect(journal.trim().split('\n').map(line => JSON.parse(line))).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider: 'router-native', model,
          api: model === a ? 'anthropic-messages' : 'openai-completions', content: 'native-router-http-ok', usage: expect.objectContaining({ inputTokens: 5, outputTokens: 2, cacheReadTokens: 4, cacheWriteTokens: 1, totalTokens: 12 }) }));
        for (const secret of keys) { expect(JSON.stringify(state)).not.toContain(secret); expect(journal).not.toContain(secret); }
      }
      await stop();
    }
    expect(fixtureError).toBeUndefined(); expect(calls).toHaveLength(26);
    for (const [index, key] of keys.entries()) for (const call of calls.slice(index * 13, (index + 1) * 13)) {
      if (call.url?.endsWith('/messages')) { expect(call.headers['x-api-key']).toBe(key); expect(call.headers.authorization).toBeUndefined(); }
      else { expect(call.headers.authorization).toBe(`Bearer ${key}`); expect(call.headers['x-api-key']).toBeUndefined(); }
    }
    for (const file of ['providers.json', 'provider-secrets.enc']) for (const key of keys) expect(await readFile(path.join(dataDir, file), 'utf8')).not.toContain(key);
  } finally {
    await stop(); wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve())); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true });
  }
}, 30_000);
