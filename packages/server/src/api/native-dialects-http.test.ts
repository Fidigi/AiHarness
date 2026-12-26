import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { managedSystemOneAuxiliaryPrompt, managedSystemOnePeer, managedSystemOnePeers } from '../../../../tests/fixtures/managed-system-one-peer.js';

it('runs selected Zen, Go, Baseten and auxiliary Zen classifiers after an authenticated encrypted registry restart', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-system-one-http-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'private');
  const wire = await managedSystemOnePeer();
  const keys = managedSystemOnePeers.map(({ dialect }) => `disposable-${dialect}-http`);
  vi.stubEnv('AI_HARNESS_MASTER_KEY', 'disposable-managed-classifiers-master');
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'classifier-http-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'classifier-http-admin');
  try {
    await mkdir(cwd);
    for (const restart of [false, true]) {
      const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
      const base = `http://127.0.0.1:${server.port}`, headers = { 'content-type': 'application/json', authorization: 'Bearer classifier-http-admin' };
      const post = (route: string, value: unknown, method = 'POST') => fetch(base + route, { method, headers, body: JSON.stringify(value) });
      if (restart) {
        expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
        expect((await post('/api/tools', { enabledTools: ['codemode'], toolPreset: 'default', powershellEnabled: false, codemodeEnabled: true, codemodeMode: 'only' }, 'PATCH')).status).toBe(200);
      }
      const cases = managedSystemOnePeers.map((row, i) => ({ ...row, key: keys[i], auxiliary: false }));
      if (restart) cases.push({ ...cases[1], auxiliary: true });
      const sessions = new Set<string>();
      for (const { dialect, chat, decision, cost, key, auxiliary } of cases) {
        const provider = `native-${dialect}`;
        if (!restart) {
          expect((await post('/api/provider-registry/custom', { id: provider, name: provider, dialect, apiKey: key, baseUrl: `${wire.origin}/${dialect}/v1` })).status).toBe(201);
          continue;
        }
        const imported = await post(`/api/provider-registry/custom/${provider}/import-models`, {});
        expect(imported.status).toBe(200);
        expect(await imported.text()).not.toContain(decision);
        expect((await post('/api/provider-registry/models', { provider, id: decision })).status).toBe(400);
        const result = await post('/api/agent/runs', { cwd, provider, model: chat, input: auxiliary ? managedSystemOneAuxiliaryPrompt : 'probe', autoCompaction: false });
        expect(result.status).toBe(202);
        const { run } = await result.json() as { run: { id: string; sessionId: string } };
        expect(sessions.has(run.sessionId)).toBe(false); sessions.add(run.sessionId);
        await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(response => response.json())).toMatchObject({ phase: 'completed' }));
        const { session } = await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers }).then(response => response.json());
        const tool = session.messages.find((row: { role: string }) => row.role === 'tool');
        expect(tool).toMatchObject({ metadata: { codemode: { store: { answer: { value: true } } } },
          usage: { inputTokens: 5, outputTokens: 2, cacheReadTokens: 4, cacheWriteTokens: 1, totalTokens: 12 } });
        const zen = managedSystemOnePeers[0];
        expect(tool.usage.costUsd).toBeCloseTo(auxiliary ? zen.cost : cost, 14);
        expect(session.usage.totalTokens).toBe(22);
        const journal = await readFile(path.join(dataDir, 'sessions', `${run.sessionId}.jsonl`), 'utf8');
        for (const secret of keys) expect(JSON.stringify(session) + journal).not.toContain(secret);
        expect(wire.calls.slice(-3)).toEqual([
          { path: `/${dialect}/v1/chat/completions`, key: `Bearer ${key}`, model: chat },
          { path: `/${auxiliary ? zen.dialect : dialect}/v1/systemone`, key: `Bearer ${auxiliary ? keys[0] : key}`, model: auxiliary ? zen.decision : decision,
            ...(dialect !== 'baseten' ? { affinity: run.sessionId } : {}) },
          { path: `/${dialect}/v1/chat/completions`, key: `Bearer ${key}`, model: chat },
        ]);
      }
      if (!restart) expect(wire.calls).toEqual([]);
      await stop();
    }
    expect(wire.failure).toBeUndefined(); expect(wire.calls).toHaveLength(12);
  } finally { await stop(); await wire.close(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30000);

it.each(['A/G/C/R', 'Token plans and AI gateways', 'Cloudflare PhoneLLM', 'Fireworks', 'Kimi', 'Hugging Face'])('uses newly composed %s dialects through authenticated HTTP, rotation and encrypted restart', async group => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-native-dialects-http-'));
  const cwd = path.join(root, 'work'), dataDir = path.join(root, 'data');
  const gatewayChat = 'workers-ai/@cf/openai/gpt-oss-120b';
  const phone = group === 'Cloudflare PhoneLLM';
  const fireworks = group === 'Fireworks';
  const kimi = group === 'Kimi';
  const hf = group === 'Hugging Face';
  const profiles = hf ? [
    { dialect: 'huggingface', name: 'hf-flash-next', model: 'Qwen/Qwen3.8-Flash-Next', api: 'c', count: 93 },
    { dialect: 'huggingface', name: 'hf-hy4', model: 'tencent/Hy4', api: 'c', count: 93 },
  ] : kimi ? [
    { dialect: 'opencode', name: 'zen-kimi', model: 'kimi-k3.1-pro', api: 'c', count: 86 },
    { dialect: 'fireworks', name: 'fw-kimi', model: 'accounts/fireworks/routers/kimi-k3p1-pro-us', api: 'c', count: 38 },
  ] : fireworks ? [
    { dialect: 'fireworks', name: 'fw-mini', model: 'accounts/fireworks/models/inkling-2-mini', api: 'a', count: 38 },
    { dialect: 'fireworks', name: 'fw-glm', model: 'accounts/fireworks/routers/glm-5p3-flex', api: 'c', count: 38 },
  ] : phone ? [
    { dialect: 'cloudflare-ai-gateway', name: 'cf-phone', model: 'workers-ai/@cf/daily-co/phonellm-mini-alpha-2', api: 'c', count: 50 },
    { dialect: 'cloudflare-workers-ai', name: 'workers-phone', model: '@cf/daily-co/phonellm-mini-alpha-2', api: 'c', count: 11 },
  ] : group === 'A/G/C/R' ? [
    { dialect: 'minimax', model: 'MiniMax-M2.7', api: 'a', count: 3 },
    { dialect: 'ant-ling', model: 'Ling-3.2-flash', api: 'c', count: 5 },
    { dialect: 'nvidia', model: 'nvidia/nemotron-3.5-bolt-e4b', api: 'c', count: 20 },
    { dialect: 'together', model: 'Qwen/Qwen4-Max', api: 'c', count: 24 },
    { dialect: 'baseten', model: 'reflection/Beam-1.0', api: 'c', count: 23 },
    { dialect: 'opencode', model: 'gemini-3.1-pro', api: 'g', count: 86 },
    { dialect: 'opencode', name: 'zen-carbon', model: 'gemini-4-carbon', api: 'g', count: 86 },
    { dialect: 'opencode', name: 'zen-sonnet', model: 'claude-sonnet-4-6', api: 'a', count: 86 },
    { dialect: 'opencode', name: 'zen-seaglass', model: 'seaglass-alpha-free', api: 'c', count: 86 },
    { dialect: 'opencode', name: 'zen-flash', model: 'deepseek-v4.1-flash', api: 'c', count: 86 },
    { dialect: 'opencode-go', model: 'hy4-flash', api: 'c', count: 33 },
    { dialect: 'opencode-go', name: 'go-argon', model: 'gemini-4-argon', api: 'g', count: 33 },
    { dialect: 'huggingface', model: 'Qwen/Qwen3.8-2.4T-A95B', api: 'c', count: 93 },
    { dialect: 'meta', model: 'muse-spark-1.3', api: 'r', count: 6 },
  ] : [
    { dialect: 'qwen-token-plan', model: 'qwen3.8-flash', api: 'c', count: 21 },
    { dialect: 'qwen-token-plan-cn', model: 'deepseek-v4-flash-0731', api: 'c', count: 21 },
    { dialect: 'qwen-token-plan', name: 'qwen-kimi', model: 'kimi-k2.7-code', api: 'c', count: 21 },
    { dialect: 'qwen-token-plan-individual', model: 'qwen4-max', api: 'c', count: 10 },
    { dialect: 'xiaomi-token-plan-cn', model: 'mimo-v2.5', api: 'c', count: 4 },
    { dialect: 'zai-coding-cn', model: 'glm-5.3', api: 'c', count: 3 },
    { dialect: 'zai-coding-cn', name: 'cn-glm54', model: 'glm-5.4', api: 'c', count: 3 },
    { dialect: 'cloudflare-ai-gateway', model: 'claude-fable-5', api: 'a', count: 50 },
    { dialect: 'cloudflare-ai-gateway', name: 'cf-completions', model: gatewayChat, api: 'c', count: 50 },
    { dialect: 'vercel-ai-gateway', model: 'alibaba/qwen-3-14b', api: 'a', count: 262 },
    { dialect: 'cloudflare-ai-gateway', name: 'cf-opus', model: 'claude-opus-5-5', api: 'a', count: 50 },
    { dialect: 'vercel-ai-gateway', name: 'vercel-sonnet', model: 'anthropic/claude-sonnet-5.5-batch', api: 'a', count: 262 },
  ];
  const calls: Array<{ model: string; key: string | undefined; url: string | undefined }> = [];
  const signatures = (model: string) => [0, 1].map(index => ({ type: 'reasoning.text', index, signature: `private-http-${model}-${index}` }));
  const sessions = new Map<string, string>();
  let fixtureError: unknown;
  const wire = createServer(async (request, response) => {
    try {
      expect(request.method).toBe('POST');
      let text = ''; for await (const chunk of request) { text += chunk; expect(text.length).toBeLessThan(2_000_000); }
      const body = JSON.parse(text), google = request.url?.includes(':streamGenerateContent');
      const model = google ? decodeURIComponent(request.url!.split('/models/')[1]!.split(':streamGenerateContent')[0]!) : body.model;
      const profile = profiles.find(row => row.model === model)!; expect(profile).toBeDefined();
      if (profile.dialect === 'qwen-token-plan-cn') expect(body).toMatchObject({ enable_thinking: true, reasoning_effort: 'low' });
      if (model === 'kimi-k2.7-code') {
        expect(body).toMatchObject({ model, enable_thinking: false, max_completion_tokens: 16384 });
        expect(body).not.toHaveProperty('reasoning_effort');
      } else if (profile.dialect === 'qwen-token-plan') expect(body).toMatchObject({ enable_thinking: true, reasoning_effort: 'low' });
      if (profile.dialect === 'huggingface') {
        expect(body).toMatchObject({ store: false, reasoning_effort: model === 'tencent/Hy4' ? 'none' : 'low' });
        expect(body).not.toHaveProperty('max_completion_tokens');
      }
      if (profile.dialect === 'nvidia') {
        expect(request.headers['nvcf-poll-seconds']).toBe('3600'); expect(body.max_tokens).toBe(65536);
        expect(body).not.toHaveProperty('thinking'); expect(body).not.toHaveProperty('reasoning_effort');
      }
      if (profile.dialect === 'baseten') {
        expect(body.reasoning_effort).toBe('minimal'); expect(body).not.toHaveProperty('max_tokens'); expect(body).not.toHaveProperty('chat_template_args');
      }
      if (profile.dialect === 'together') {
        expect(body.reasoning).toEqual({ enabled: false }); expect(body).not.toHaveProperty('reasoning_effort'); expect(body).not.toHaveProperty('max_tokens');
      }
      if (model === 'Ling-3.2-flash') { expect(body.thinking).toEqual({ type: 'disabled' }); expect(body).not.toHaveProperty('max_tokens'); }
      if (model === 'claude-sonnet-4-6') expect(body.max_tokens).toBe(128000);
      if (kimi) {
        const prior = calls.filter(call => call.model === model).length;
        expect(request.url).toBe(`/${prior ? 'replacement' : 'owned'}/v1/chat/completions`);
        expect(body.tools).toBeUndefined();
        const additions = body.messages.filter((row: { tools?: unknown }) => row.tools);
        expect(additions).toHaveLength(prior ? 1 : 0);
        if (prior) {
          expect(additions[0]).toMatchObject({ role: 'system', tools: expect.arrayContaining([expect.objectContaining({ function: expect.objectContaining({ name: 'read' }) })]) });
          expect(body.messages.indexOf(additions[0])).toBe(body.messages.length - (prior === 1 ? 1 : 3));
        }
      }
      if (fireworks) {
        if (profile.api === 'a') {
          expect(request.url).toBe('/owned/v1/messages'); expect(request.headers.authorization).toBeUndefined();
          expect(body).toMatchObject({ max_tokens: 65536, thinking: { type: 'adaptive' }, output_config: { effort: 'minimal' } });
        } else {
          expect(request.url).toBe('/owned/v1/chat/completions'); expect(request.headers['x-api-key']).toBeUndefined();
          expect(body).toMatchObject({ max_completion_tokens: 262144, reasoning_effort: 'low' });
        }
      }
      if (phone) {
        const gateway = profile.name === 'cf-phone';
        expect(request.url).toBe(gateway ? '/owned/compat/chat/completions' : '/owned/v1/chat/completions');
        expect(body[gateway ? 'max_tokens' : 'max_completion_tokens']).toBeGreaterThan(0);
        expect(body).not.toHaveProperty('reasoning_effort');
      }
      if (profile.name === 'cf-opus' || profile.name === 'vercel-sonnet') {
        expect(body).toMatchObject({ max_tokens: 128000, thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: 'low' } });
      }
      if (model === 'seaglass-alpha-free') expect(body.reasoning_effort).toBe('minimal');
      if (profile.model === 'hy4-flash') {
        expect(request.url).toBe('/owned/v1/chat/completions');
        expect(body).toMatchObject({ reasoning_effort: 'none' }); expect(body).not.toHaveProperty('store');
      }
      if (profile.model === 'gemini-4-argon' || profile.model === 'gemini-4-carbon') {
        expect(request.url).toBe(`/owned/models/${profile.model}:streamGenerateContent?alt=sse`);
        expect(body.generationConfig).toEqual({ maxOutputTokens: 65536, thinkingConfig: { includeThoughts: true, thinkingLevel: 'LOW' } });
        expect(request.headers.authorization).toBeUndefined(); expect(request.headers['x-api-key']).toBeUndefined();
      }
      if (model === 'qwen4-max' || model === gatewayChat) {
        const prior = calls.filter(call => call.model === model).length;
        expect(request.url).toBe(`/${prior ? 'replacement' : 'owned'}${model === gatewayChat ? '/compat' : ''}/chat/completions`);
        if (model === gatewayChat) expect(request.headers['x-tenant']).toBe(prior ? 'tenant-b' : 'tenant-a');
        const history = body.messages.filter((message: { role: string }) => message.role === 'assistant');
        expect(history).toHaveLength(prior);
        if (prior) expect(history[0].reasoning_details).toEqual(signatures(model).map(detail => ({ ...detail, text: '' })));
        if (model === 'qwen4-max') expect(body).toMatchObject({ enable_thinking: true, reasoning_effort: 'high' });
        expect(body).not.toHaveProperty('store');
      }
      if (profile.dialect === 'xiaomi-token-plan-cn') expect(body).toMatchObject({ thinking: { type: 'disabled' }, store: false });
      if (profile.dialect === 'zai-coding-cn') {
        expect(body).toMatchObject({ thinking: { type: 'enabled', clear_thinking: false }, reasoning_effort: 'low' });
        if (model === 'glm-5.4') { expect(body.max_tokens).toBe(131072); expect(body).not.toHaveProperty('tool_stream'); }
        else expect(body.tool_stream).toBe(true);
      }
      const header = profile.dialect === 'cloudflare-ai-gateway' ? request.headers['cf-aig-authorization'] : profile.api === 'a' ? request.headers['x-api-key'] : profile.api === 'g' ? request.headers['x-goog-api-key'] : request.headers.authorization;
      expect(typeof header).toBe('string');
      if (profile.dialect === 'cloudflare-ai-gateway') { expect(request.headers.authorization).toBeUndefined(); expect(request.headers['x-api-key']).toBeUndefined(); }
      calls.push({ model, key: String(header).replace(/^Bearer /, ''), url: request.url });
      const a = [{ type: 'message_start', message: { id: 'answer', model, usage: { input_tokens: 4, output_tokens: 0 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'native-http-ok' } },
        { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' }];
      const g = [{ candidates: [{ content: { role: 'model', parts: [{ text: 'native-http-ok' }] }, finishReason: 'STOP' }],
        usageMetadata: model === 'gemini-4-argon' || model === 'gemini-4-carbon' ? { promptTokenCount: 9, candidatesTokenCount: 2, cachedContentTokenCount: 4, totalTokenCount: 11 }
          : { promptTokenCount: 4, candidatesTokenCount: 1, totalTokenCount: 5 } }];
      const r = [{ type: 'response.output_text.delta', delta: 'native-http-ok' }, { type: 'response.completed', response: { id: 'answer', model, usage: { input_tokens: 4, output_tokens: 1 } } }];
      const usage = { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 };
      const c = [...((model === 'qwen4-max' || model === gatewayChat) && !sessions.has(model) ? signatures(model).map(detail => ({ choices: [{ delta: { reasoning_details: [detail] } }] })) : []),
        { model, choices: [{ delta: { content: 'native-http-ok' }, finish_reason: 'stop' }], ...(model === 'qwen4-max' ? {} : { usage }) },
        ...(model === 'qwen4-max' ? [{ model, choices: [], usage }] : [])];
      const events = profile.api === 'a' ? a : profile.api === 'g' ? g : profile.api === 'r' ? r : c;
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + (profile.api === 'c' ? 'data: [DONE]\n\n' : ''));
    } catch (error) { fixtureError = error; response.statusCode = 500; response.end('Invalid native HTTP fixture'); }
  });
  await mkdir(cwd); await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('AI_HARNESS_MASTER_KEY', 'synthetic-native-http-master-key');
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'native-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'native-admin');
  const secrets = profiles.flatMap(profile => [`synthetic-${profile.dialect}-first`, `synthetic-${profile.dialect}-rotated`]);
  try {
    for (const restart of [false, true]) {
      const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
      const base = `http://127.0.0.1:${server.port}`, headers = { 'content-type': 'application/json', authorization: 'Bearer native-admin' };
      const post = (route: string, body: unknown) => fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
      expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
      for (const profile of profiles) {
        const id = `native-${profile.name ?? profile.dialect}`, definition = { id, name: id, dialect: profile.dialect,
          ...(profile.model === gatewayChat ? { headers: { 'x-tenant': 'tenant-a' } } : {}),
          apiKey: `synthetic-${profile.dialect}-first`, baseUrl: `http://127.0.0.1:${(wire.address() as { port: number }).port}/owned` };
        if (!restart) {
          expect((await fetch(base + '/api/provider-registry/custom', { method: 'POST', headers: { ...headers, authorization: 'Bearer native-user' }, body: JSON.stringify(definition) })).status).toBe(403);
          expect((await post('/api/provider-registry/custom', definition)).status).toBe(201);
        }
        const before = calls.length;
        const imported = await post(`/api/provider-registry/custom/${id}/import-models`, {});
        expect(imported.status).toBe(200); const models = await imported.json(); expect(models).toHaveLength(profile.count);
        if (profile.dialect === 'ant-ling') {
          expect(models).toContainEqual(expect.objectContaining({ id: 'Ling-3.0-flash-VL', pricing: expect.objectContaining({ inputPerMillion: 0.075 }), capabilities: expect.objectContaining({ imageInput: true }) }));
          expect(models).toContainEqual(expect.objectContaining({ id: 'Ling-3.0-tiny', contextWindow: 131072, capabilities: expect.objectContaining({ imageInput: false }) }));
        }
        if (profile.dialect === 'opencode-go') expect(models).toContainEqual(expect.objectContaining({ id: 'hy4-flash', contextWindow: 1048576, maxOutputTokens: 65536,
          capabilities: expect.objectContaining({ imageInput: true }), pricing: expect.objectContaining({ inputPerMillion: 0.07, outputPerMillion: 0.281, cacheReadPerMillion: 0.003 }) }));
        if (profile.model === 'gemini-4-argon' || profile.model === 'gemini-4-carbon') expect(models).toContainEqual(expect.objectContaining({ id: profile.model, contextWindow: 1048576, maxOutputTokens: 65536,
          capabilities: expect.objectContaining({ imageInput: true }), pricing: expect.objectContaining({ inputPerMillion: 4, outputPerMillion: 20, cacheReadPerMillion: 0.2 }) }));
        if (profile.dialect === 'qwen-token-plan' || profile.dialect === 'qwen-token-plan-cn') {
          expect(models).toContainEqual(expect.objectContaining({ id: 'kimi-k2.7-code', contextWindow: 262144, maxOutputTokens: 16384 }));
        }
        if (profile.model === 'qwen4-max') expect((await post('/api/provider-registry/models', { provider: id, id: 'qwen4-max-preview' })).status).toBe(400);
        expect((await post(`/api/provider-registry/auth/${id}/test`, {})).status).toBe(409);
        expect((await post('/api/provider-registry/models', { provider: id, id: 'future/private' })).status).toBe(400);
        expect(calls).toHaveLength(before);
        const chat = async () => {
          // The retired raw maxTokens option is not an agent HTTP capability.
          const result = await post('/api/agent/runs', { cwd, provider: id, model: profile.model,
            sessionId: sessions.get(profile.model), input: 'Native probe', thinking: profile.model === 'qwen4-max' ? 'high' : 'off',
            toolPreset: kimi && sessions.has(profile.model) ? 'read-only' : 'chat-only', autoCompaction: false });
          expect(result.status).toBe(202);
          const { run } = await result.json() as { run: { id: string; sessionId: string } };
          await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(response => response.json()))
            .toMatchObject({ phase: 'completed' }));
          const state = await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers }).then(response => response.json());
          const message = state.session.messages.at(-1);
          expect(message).toMatchObject({ content: 'native-http-ok', provider: id, model: profile.model });
          if (fireworks) expect(message.usage.costUsd).toBeCloseTo(profile.api === 'a' ? 0.0000011 : 0.000005, 14);
          if (profile.dialect === 'huggingface') expect(message.usage.costUsd).toBeCloseTo(
            (profile.name === 'hf-hy4' ? 5.837 : profile.name === 'hf-flash-next' ? 1.1 : 14) / 1e6, 14);
          if (phone) expect(message.usage.costUsd).toBeCloseTo(0.00000048, 14);
          if (profile.name === 'cf-opus') expect(message.usage.costUsd).toBeCloseTo(0.000036, 12);
          if (profile.name === 'vercel-sonnet') expect(message.usage.costUsd).toBeCloseTo(0.000009, 12);
          if (profile.dialect === 'baseten') expect(message.usage.costUsd).toBeCloseTo(0.0000028, 12);
          if (profile.dialect === 'together') expect(message.usage.costUsd).toBeCloseTo(0.0000105, 12);
          if (profile.model === 'seaglass-alpha-free' || profile.model === 'Ling-3.2-flash' || profile.dialect === 'nvidia') { expect(message.usage.totalTokens).toBe(5); expect(message.usage).not.toHaveProperty('costUsd'); }
          if (profile.model === 'deepseek-v4.1-flash') expect(message.usage.costUsd).toBeCloseTo(0.00000096, 12);
          if (profile.model === 'glm-5.4') expect(message.usage).toMatchObject({ totalTokens: 5, costUsd: expect.closeTo((4 * 1.4 + 4.4) / 1e6, 12) });
          if (profile.model === 'hy4-flash') expect(message.usage).toMatchObject({ totalTokens: 5, costUsd: expect.closeTo((4 * 0.07 + 0.281) / 1e6, 12) });
          if (profile.model === 'gemini-4-argon' || profile.model === 'gemini-4-carbon') expect(message.usage).toMatchObject({ inputTokens: 5, cacheReadTokens: 4, outputTokens: 2, totalTokens: 11, costUsd: expect.closeTo(0.0000608, 12) });
          if (kimi || profile.model === 'qwen4-max' || profile.model === gatewayChat) {
            if (!sessions.has(profile.model)) sessions.set(profile.model, run.sessionId);
            expect(run.sessionId).toBe(sessions.get(profile.model)); expect(message.usage).toMatchObject({ totalTokens: 5 });
            if (profile.model === 'qwen4-max') expect(message.usage).not.toHaveProperty('costUsd');
            expect(state.session.messages.filter((item: { role: string }) => item.role === 'assistant')).toHaveLength(calls.filter(call => call.model === profile.model).length);
          }
        };
        await chat();
        expect(calls.at(-1)).toMatchObject({ model: profile.model, key: `synthetic-${profile.dialect}-${restart ? 'rotated' : 'first'}` });
        if (!restart) {
          expect((await fetch(`${base}/api/provider-registry/custom/${id}`, { method: 'PUT', headers, body: JSON.stringify({ apiKey: `synthetic-${profile.dialect}-rotated`,
            ...(profile.model === gatewayChat ? { headers: { 'x-tenant': 'tenant-b' } } : {}),
            ...(sessions.has(profile.model) ? { baseUrl: definition.baseUrl.replace('/owned', '/replacement') } : {}) }) })).status).toBe(200);
          await chat(); expect(calls.at(-1)?.key).toBe(`synthetic-${profile.dialect}-rotated`);
        }
      }
      await stop();
    }
    expect(fixtureError).toBeUndefined();
    const mixed = group === 'A/G/C/R';
    expect(calls).toHaveLength(phone || fireworks || kimi || hf ? 6 : mixed ? 42 : 36);
    for (const profile of profiles) expect(calls.filter(call => call.model === profile.model)).toHaveLength(3);
    if (mixed || group === 'Token plans and AI gateways') {
      expect(calls.some(call => call.url?.endsWith('/v1/messages'))).toBe(true);
      expect(calls.some(call => call.url?.endsWith('/chat/completions'))).toBe(true);
    }
    if (mixed) {
      expect(calls.some(call => call.url?.includes(':streamGenerateContent?alt=sse'))).toBe(true);
      expect(calls.some(call => call.url?.endsWith('/responses'))).toBe(true);
    }
    for (const file of ['providers.json', 'provider-secrets.enc']) for (const secret of secrets) expect(await readFile(path.join(dataDir, file), 'utf8')).not.toContain(secret);
  } finally {
    await stop(); wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve()));
    vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true });
  }
}, 30_000);
