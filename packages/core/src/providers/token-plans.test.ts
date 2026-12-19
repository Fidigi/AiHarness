import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QwenTokenPlanProvider, QwenTokenPlanCnProvider, QwenTokenPlanIndividualProvider,
  XiaomiTokenPlanAmsProvider, XiaomiTokenPlanCnProvider, XiaomiTokenPlanSgpProvider, ZaiCodingCnProvider, ZaiProvider,
  TOKEN_PLAN_MODELS, TOKEN_PLAN_BASE_URLS, type Message } from '../index.js';
import type { AiProvider, ChatResponse } from './index.js';

const adapters = [
  ['qwen-token-plan', QwenTokenPlanProvider], ['qwen-token-plan-cn', QwenTokenPlanCnProvider],
  ['qwen-token-plan-individual', QwenTokenPlanIndividualProvider], ['xiaomi-token-plan-ams', XiaomiTokenPlanAmsProvider],
  ['xiaomi-token-plan-cn', XiaomiTokenPlanCnProvider], ['xiaomi-token-plan-sgp', XiaomiTokenPlanSgpProvider],
  ['zai-coding-cn', ZaiCodingCnProvider],
] as const;
const user: Message = { id: 'user', role: 'user', content: 'Hello', timestamp: new Date(0) };
const tool = { name: 'read', description: 'Read', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } };
const usage = { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 } };
afterEach(() => vi.restoreAllMocks());

function reply(stream: boolean, tools = false, usageOnly = false): Response {
  const message = { content: tools ? 'working' : 'done', reasoning_content: 'consider',
    ...(tools ? { tool_calls: [{ id: 'read-1', type: 'function', function: { name: 'read', arguments: '{"path":"file"}' } }] } : {}) };
  return stream ? new Response([
    { choices: [{ index: 0, delta: { ...message, ...(tools ? { tool_calls: message.tool_calls!.map(call => ({ ...call, index: 0 })) } : {}) } }] },
    { choices: [{ index: 0, delta: {}, finish_reason: tools ? 'tool_calls' : 'stop' }], ...(usageOnly ? {} : { usage }) },
    ...(usageOnly ? [{ choices: [], usage }] : []),
  ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
    : Response.json({ choices: [{ message, finish_reason: tools ? 'tool_calls' : 'stop' }], usage });
}
async function invoke(provider: AiProvider, stream: boolean, messages: Message[], options = {}) {
  if (!stream) return provider.chat(messages, options);
  let result: ChatResponse | undefined;
  await provider.streamChat(messages, () => {}, response => { result = response; }, error => { throw error; }, options);
  expect(result).toBeDefined(); return result!;
}

describe('explicit native regional/token-plan C integrations', () => {
  it.each(adapters)('%s matches its independently pinned catalogue without free-price or vendor policy inference', async (plan, Adapter) => {
    const reference = JSON.parse(await readFile(new URL(`../../../../tests/fixtures/token-plans/${plan}.json`, import.meta.url), 'utf8')) as Record<string, Record<string, {
      id: string; name: string; api: string; provider: string; baseUrl: string; contextWindow: number; maxTokens: number;
      input: string[]; reasoning: boolean; thinkingLevelMap?: object; inputLimits?: object; cost: Record<string, number>;
    }>>;
    const rows = Object.values(reference['openai-completions']!), provider = new Adapter({ type: 'operator-owned', apiKey: 'synthetic-plan' });
    if (plan === 'zai-coding-cn') {
      expect(provider.getConfiguredModel()).toBe('glm-5.3');
      const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Must not send'));
      await expect(provider.chat([{ ...user, blocks: [{ type: 'image', mediaType: 'image/png', url: 'data:image/png;base64,AA==' }] }]))
        .rejects.toThrow('Token-plan model does not support images.');
      expect(fetch).not.toHaveBeenCalled();
    }
    const added = plan.startsWith('qwen-') ? ['qwen4-max'] : plan === 'zai-coding-cn' ? ['glm-5.4'] : [];
    expect(await provider.getAvailableModels()).toEqual(plan === 'zai-coding-cn' ? ['glm-5.3', 'glm-5.3-flash', 'glm-5.4'] : [...rows.map(row => row.id), ...added]);
    expect(provider.canDiscoverModels()).toBe(false); expect(provider.getModelApi()).toBe('openai-completions');
    expect(TOKEN_PLAN_BASE_URLS[plan]).toBe(rows[0]!.baseUrl);
    expect(provider.getPublishedModels().filter(row => !added.includes(row.id))).toEqual(rows.map(row => ({ id: row.id, name: row.name, api: row.api,
      contextWindow: row.contextWindow, maxOutputTokens: row.id === 'kimi-k2.7-code' ? 16384 : row.maxTokens,
      ...(row.thinkingLevelMap ? { thinkingLevelMap: ['deepseek-v4-flash-0731', 'deepseek-v4-pro-0813'].includes(row.id)
        ? { ...row.thinkingLevelMap, low: 'low' } : row.thinkingLevelMap } : {}),
      ...(Object.values(row.cost).some(value => value > 0) ? { pricing: { inputPerMillion: row.cost.input, outputPerMillion: row.cost.output,
        cacheReadPerMillion: row.cost.cacheRead, cacheWritePerMillion: row.cost.cacheWrite } } : {}),
      capabilities: { reasoning: row.reasoning, imageInput: row.input.includes('image'), toolCalls: true } })));
    for (const row of rows) {
      expect(row.provider).toBe(plan);
      expect(TOKEN_PLAN_MODELS[plan].find(profile => profile.id === row.id)).toMatchObject({ declaredInput: row.input });
      expect(TOKEN_PLAN_MODELS[plan].find(profile => profile.id === row.id)?.declaredInputLimits).toEqual(row.inputLimits);
    }
    expect(provider.getPublishedModels().filter(row => row.pricing)).toHaveLength(plan === 'zai-coding-cn' ? 4 : 0);
    expect(() => provider.setConfiguredModel('future/private')).toThrow('Token-plan chat model is not supported.');
  });

  it.each([
    ['https://api.z.ai/api/coding/paas/v4', ZaiProvider], ['https://open.bigmodel.cn/api/coding/paas/v4', ZaiCodingCnProvider],
  ] as const)('keeps GLM-5.4 on its own %s route and distinguishes omitted effort from off', async (base, Adapter) => {
    const model = 'glm-5.4', provider = new Adapter({ type: 'operator', apiKey: 'synthetic-only' });
    const calls: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      expect(String(url)).toBe(`${base}/chat/completions`);
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer synthetic-only');
      const body = JSON.parse(String(init?.body)); calls.push(body); return reply(body.stream === true);
    });
    expect(provider.getPublishedModels().find(row => row.id === model)).toMatchObject({ name: 'GLM-5.4', contextWindow: 1000000, maxOutputTokens: 131072,
      capabilities: { imageInput: true, reasoning: true, toolCalls: true }, pricing: { inputPerMillion: 1.4, outputPerMillion: 4.4, cacheReadPerMillion: 0.26, cacheWritePerMillion: 0 } });
    for (const stream of [false, true]) {
      await expect(invoke(provider, stream, [user], { model, maxTokens: 131073 })).rejects.toThrow('output limit');
      const result = await invoke(provider, stream, [user], { model });
      expect(result.usage?.costUsd).toBeCloseTo((6 * 1.4 + 2 * 4.4 + 4 * 0.26) / 1e6, 12);
      expect(calls.at(-1)).toMatchObject({ model, thinking: { type: 'disabled' }, max_tokens: 131072 });
      for (const key of ['tool_stream', 'reasoning_effort', 'max_completion_tokens', 'store']) expect(calls.at(-1)).not.toHaveProperty(key);
      await invoke(provider, stream, [user], { model, maxTokens: 64, thinking: 'off', tools: [tool] });
      expect(calls.at(-1)).toMatchObject({ thinking: { type: 'enabled', clear_thinking: false }, reasoning_effort: 'low', max_tokens: 64,
        tools: [{ function: { strict: false } }], tool_stream: true });
    }
    expect(calls).toHaveLength(4);
  });

  it.each(adapters.filter(([plan]) => plan.startsWith('qwen-')))('%s supports the released Qwen4 Max without aliasing the preview', async (plan, Adapter) => {
    const calls: Array<{ url: string; auth: string | null; body: Record<string, unknown> }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const body = JSON.parse(String(init?.body)); calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), body });
      return reply(body.stream === true, false, true);
    });
    const provider = new Adapter({ type: 'operator-owned', apiKey: 'synthetic-plan' });
    const defaultModel = provider.getConfiguredModel();
    expect(() => provider.setConfiguredModel('qwen4-max-preview')).toThrow('Token-plan chat model is not supported.');
    await expect(provider.chat([user], { model: 'qwen4-max-preview' })).rejects.toThrow('Token-plan chat model is not supported.');
    expect(calls).toEqual([]);
    expect(provider.getPublishedModels().find(model => model.id === 'qwen4-max')).toEqual({ id: 'qwen4-max', name: 'Qwen4 Max', api: 'openai-completions',
      contextWindow: 1_000_000, maxOutputTokens: 262_144, thinkingLevelMap: { off: 'none', minimal: null, low: 'low', medium: null, high: 'high', xhigh: 'xhigh', max: null },
      capabilities: { reasoning: true, imageInput: true, toolCalls: true } });
    const url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT6sAAAAASUVORK5CYII=';
    const illustrated: Message = { ...user, blocks: [{ type: 'image', url, mediaType: 'image/png' }] };
    for (const stream of [false, true]) {
      const result = await invoke(provider, stream, [illustrated], { model: 'qwen4-max', thinking: stream ? 'off' : 'high', maxTokens: 64 });
      expect(result).toMatchObject({ model: 'qwen4-max', usage: { totalTokens: 12 } });
      expect(result.usage).not.toHaveProperty('costUsd');
      expect(calls.at(-1)).toMatchObject({ url: `${TOKEN_PLAN_BASE_URLS[plan]}/chat/completions`, auth: 'Bearer synthetic-plan',
        body: { model: 'qwen4-max', stream, max_completion_tokens: 64, enable_thinking: !stream,
          messages: [{ role: 'user', content: expect.arrayContaining([{ type: 'image_url', image_url: { url } }]) }] } });
      if (stream) expect(calls.at(-1)?.body).not.toHaveProperty('reasoning_effort');
      else expect(calls.at(-1)?.body.reasoning_effort).toBe('high');
    }
    expect(provider.getConfiguredModel()).toBe(defaultModel);
    expect(calls).toHaveLength(2);
  });

  it.each(adapters.filter(([plan]) => plan.startsWith('qwen-')))('%s respects the narrower Kimi output limit without adding Individual access', async (plan, Adapter) => {
    const provider = new Adapter({ type: 'operator', apiKey: 'synthetic-plan' }), model = 'kimi-k2.7-code';
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => reply(JSON.parse(String(init?.body)).stream === true));
    for (const stream of [false, true]) {
      if (plan === 'qwen-token-plan-individual') {
        await expect(invoke(provider, stream, [user], { model })).rejects.toThrow('Token-plan chat model is not supported.');
      } else {
        await expect(invoke(provider, stream, [user], { model, maxTokens: 16385 })).rejects.toThrow('Invalid token-plan output limit.');
        for (const maxTokens of [undefined, 16384, 128]) {
          await invoke(provider, stream, [user], { model, thinking: 'high', maxTokens });
          const body = JSON.parse(String(fetch.mock.calls.at(-1)![1]?.body));
          expect(body).toMatchObject({ model, enable_thinking: true, max_completion_tokens: maxTokens ?? 16384 });
          expect(body).not.toHaveProperty('reasoning_effort');
        }
      }
    }
    expect(fetch).toHaveBeenCalledTimes(plan === 'qwen-token-plan-individual' ? 0 : 6);
  });

  it.each(adapters)('%s uses exact plan endpoints, useful tools/plain replay and unknown pricing through both facades', async (plan, Adapter) => {
    const calls: Array<{ url: string; headers: Headers; body: Record<string, any> }> = [];
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const body = JSON.parse(String(init?.body)); calls.push({ url: String(url), headers: new Headers(init?.headers), body });
      return reply(body.stream === true, calls.length % 2 === 1);
    });
    const provider = new Adapter({ type: 'operator-owned', apiKey: 'synthetic-plan', model: plan === 'zai-coding-cn' ? 'glm-4.6v' : undefined }), model = provider.getConfiguredModel()!;
    const options = { model, maxTokens: 64, thinking: 'high' as const, systemPrompt: 'Follow instructions', cacheRetention: 'none' as const, tools: [tool] };
    const original = structuredClone({ user, options });
    for (const stream of [false, true]) {
      const first = await invoke(provider, stream, [user], options);
      expect(first).toMatchObject({ content: 'working', provider: 'operator-owned', api: 'openai-completions', model,
        toolCalls: [{ id: 'read-1', name: 'read', input: { path: 'file' } }], usage: { promptTokens: 6, completionTokens: 2, cacheReadTokens: 4, totalTokens: 12 } });
      const pricing = TOKEN_PLAN_MODELS[plan].find(row => row.id === model)!.pricing;
      if (pricing) expect(first.usage?.costUsd).toBe((6 * pricing.inputPerMillion + 2 * pricing.outputPerMillion + 4 * pricing.cacheReadPerMillion) / 1000000);
      else expect(first.usage).not.toHaveProperty('costUsd');
      expect(first.blocks).toContainEqual({ type: 'reasoning', text: 'consider', thinkingSignature: 'reasoning_content' });
      const assistant: Message = { id: 'assistant', role: 'assistant', timestamp: new Date(0), content: first.content,
        provider: first.provider, model: first.model, api: first.api, blocks: first.blocks, toolCalls: first.toolCalls };
      await invoke(provider, stream, [user, assistant, { id: 'result', role: 'tool', timestamp: new Date(0), content: 'output', toolCallId: 'read-1', name: 'read' }], options);
      const replay = calls.at(-1)!.body.messages;
      expect(replay).toContainEqual({ role: 'assistant', content: 'working', reasoning_content: 'consider',
        tool_calls: [{ id: 'read-1', type: 'function', function: { name: 'read', arguments: '{"path":"file"}' } }] });
      expect(replay).toContainEqual({ role: 'tool', tool_call_id: 'read-1', content: 'output' });
    }
    expect(fetch).toHaveBeenCalledTimes(4);
    for (const call of calls) {
      expect(call.url).toBe(TOKEN_PLAN_BASE_URLS[plan] + '/chat/completions');
      expect(call.headers.get('authorization')).toBe('Bearer synthetic-plan'); expect(call.headers.has('x-api-key')).toBe(false);
      expect(call.body.model).toBe(model); expect(call.body.tools[0].function.strict).toBe(false);
      expect(call.body).not.toHaveProperty('prompt_cache_key'); expect(call.body).not.toHaveProperty('prompt_cache_retention');
      if (plan.startsWith('qwen-')) {
        expect(call.body.enable_thinking).toBe(true); expect(call.body).not.toHaveProperty('thinking'); expect(call.body).not.toHaveProperty('store');
        expect(call.body.max_completion_tokens).toBe(64); expect(call.body.messages[0].role).toBe('system');
      } else if (plan.startsWith('xiaomi-')) {
        expect(call.body).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'high', store: false, max_completion_tokens: 64 });
        expect(call.body.messages[0].role).toBe('developer');
      } else {
        expect(call.body).toMatchObject({ thinking: { type: 'enabled', clear_thinking: false }, tool_stream: true, max_tokens: 64 });
        expect(call.body).not.toHaveProperty('reasoning_effort'); expect(call.body.messages[0].role).toBe('system');
      }
    }
    expect({ user, options }).toEqual(original);
  });

  it.each([
    ['qwen-token-plan', 'qwen3.8-flash', 'high', 'xhigh'],
    ['qwen-token-plan-cn', 'deepseek-v4-flash', 'off', 'high'],
    ['qwen-token-plan-cn', 'deepseek-v4-flash-0731', 'off', 'low'],
    ['qwen-token-plan', 'deepseek-v4-pro-0813', 'low', 'low'],
    ['qwen-token-plan-individual', 'deepseek-v4-pro-0813', 'off', 'low'],
    ['qwen-token-plan-individual', 'glm-5.2', 'off', 'high'],
    ['xiaomi-token-plan-cn', 'mimo-v2.5', 'off', undefined],
    ['zai-coding-cn', 'glm-5.3', 'off', 'low'],
  ] as const)('%s/%s keeps its effort/off exceptions and explicit long cache', async (plan, model, thinking, effort) => {
    const Adapter = adapters.find(([id]) => id === plan)![1];
    const provider = new Adapter({ type: 'operator', apiKey: 'synthetic', model, baseUrl: 'http://127.0.0.1/owned' });
    let body: Record<string, unknown> = {};
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => { body = JSON.parse(String(init?.body)); return reply(false); });
    await provider.chat([user], { thinking, cacheRetention: 'long', sessionId: 'é'.repeat(70) });
    expect(body.reasoning_effort).toBe(effort); expect(body.prompt_cache_key).toBe('é'.repeat(64)); expect(body.prompt_cache_retention).toBe('24h');
    expect(body).not.toHaveProperty('max_tokens'); expect(body).not.toHaveProperty('max_completion_tokens');
    if (plan.startsWith('qwen-')) expect(body.enable_thinking).toBe(true);
    else expect(body.thinking).toMatchObject({ type: effort ? 'enabled' : 'disabled' });
  });

  it.each(adapters)('%s replays both indexed signatures only for surviving same-owner history after key and proxy replacement', async (plan, Adapter) => {
    const model = TOKEN_PLAN_MODELS[plan][0]!.id, type = 'operator-plan';
    const details = [{ type: 'reasoning.text', index: 0, text: 'first', signature: 'private-zero' },
      { type: 'reasoning.text', index: 1, text: '', signature: 'private-one' }];
    const events = [details[0], { type: 'reasoning.text', index: 1, text: null, signature: 'private-one' }]
      .map(detail => ({ choices: [{ index: 0, delta: { reasoning_details: [detail] } }] }));
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response([
      ...events, { choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }], usage },
    ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n'))
      .mockImplementation(async (_url, init) => reply(JSON.parse(String(init?.body)).stream === true));
    const first = new Adapter({ type, model, baseUrl: 'http://127.0.0.1:49121/first', apiKey: 'synthetic-plan-a' });
    const captured = await invoke(first, true, [user]);
    expect(captured.blocks).toContainEqual({ type: 'reasoning', text: '', thinkingSignature: JSON.stringify(details) });
    const assistant: Message = { id: 'a', role: 'assistant', timestamp: new Date(0), provider: type, model, api: 'openai-completions',
      content: 'ok', blocks: captured.blocks };
    const replacement = new Adapter({ type, model, baseUrl: 'http://127.0.0.1:49122/next', apiKey: 'synthetic-plan-b' });
    for (const stream of [false, true]) {
      await invoke(replacement, stream, [user, assistant, user]);
      const [url, init] = fetch.mock.calls.at(-1)!;
      expect(String(url)).toBe('http://127.0.0.1:49122/next/chat/completions');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer synthetic-plan-b');
      expect(JSON.parse(String(init?.body)).messages[1]).toEqual({ role: 'assistant', content: 'ok', reasoning_details: details,
        ...(plan.startsWith('xiaomi-') ? { reasoning_content: '' } : {}) });
    }
    for (const change of [{ provider: 'foreign' }, { api: 'openai-responses' }, { model: 'other' }, { metadata: { outputError: 'failed' } }]) {
      await invoke(replacement, true, [user, { ...assistant, ...change }, user]);
      expect(String(fetch.mock.calls.at(-1)![1]?.body)).not.toMatch(/private-zero|private-one|reasoning_details/);
    }
    expect(fetch).toHaveBeenCalledTimes(7);
  });

  it.each(adapters)('%s refuses invalid models/caps/unsupported images and opaque replay before transport', async (plan, Adapter) => {
    const provider = new Adapter({ type: 'operator', apiKey: 'synthetic' });
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Must not send'));
    await expect(provider.chat([user], { model: 'future/private' })).rejects.toThrow('Token-plan chat model is not supported.');
    for (const maxTokens of [0, -1, NaN, Number.MAX_SAFE_INTEGER]) await expect(provider.chat([user], { maxTokens })).rejects.toThrow('Invalid token-plan output limit.');
    const text = TOKEN_PLAN_MODELS[plan].find(row => !row.declaredInput.includes('image'))!;
    await expect(provider.chat([{ ...user, blocks: [{ type: 'image', mediaType: 'image/png', url: 'data:image/png;base64,AA==' }] }], { model: text.id }))
      .rejects.toThrow('Token-plan model does not support images.');
    await expect(provider.chat([{ id: 'opaque', timestamp: new Date(0), role: 'assistant', content: 'visible', provider: 'operator', model: provider.getConfiguredModel(),
      api: 'openai-completions', blocks: [{ type: 'reasoning', text: 'thought', thinkingSignature: 'opaque' }] }])).rejects.toThrow('Opaque token-plan replay is not supported.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not admit a derived constructor into private replay and does not replay foreign opaque fields', async () => {
    class Derived extends QwenTokenPlanProvider {}
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => reply(JSON.parse(String(init?.body)).stream === true));
    const derived = await new Derived({ type: 'operator', apiKey: 'synthetic' }).chat([user]);
    expect(derived.blocks?.some(block => block.type === 'reasoning' && block.thinkingSignature)).not.toBe(true);
    let body: Record<string, any> = {};
    vi.mocked(fetch).mockImplementation(async (_url, init) => { body = JSON.parse(String(init?.body)); return reply(false); });
    const provider = new QwenTokenPlanProvider({ type: 'operator', apiKey: 'synthetic' });
    await provider.chat([{ id: 'foreign', timestamp: new Date(0), role: 'assistant', provider: 'foreign', api: 'openai-completions', model: provider.getConfiguredModel(), content: 'visible',
      blocks: [{ type: 'reasoning', text: 'foreign thought', thinkingSignature: 'opaque' }, { type: 'text', text: 'visible' }] }]);
    expect(JSON.stringify(body.messages)).not.toContain('opaque'); expect(JSON.stringify(body.messages)).toContain('foreign thought');
  });

  it('requires successful terminal authority and awaits completion without exposing remote errors', async () => {
    const provider = new QwenTokenPlanProvider({ type: 'operator', apiKey: 'synthetic', providerMaxRetries: 0 });
    const done = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('data: {"choices":[{"delta":{"content":"prefix"}}]}\n\n', { headers: { 'content-type': 'text/event-stream' } }));
    await expect(provider.streamChat([user], () => {}, done)).rejects.toThrow('Invalid token-plan response.'); expect(done).not.toHaveBeenCalled();
    for (const delta of [{ refusal: 'private-refusal', content: 'must-not-publish' }, { content: { private: 'not-text' } }, { reasoning: {} },
      { reasoning_details: 'invalid' }, { reasoning_details: [{ type: 'reasoning.text', text: null, signature: 9 }] }]) {
      vi.mocked(fetch).mockResolvedValue(new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: 'stop' }] })}\n\n`, { headers: { 'content-type': 'text/event-stream' } }));
      const chunk = vi.fn();
      await expect(provider.streamChat([user], chunk, done)).rejects.toThrow('Invalid token-plan response.');
      expect(chunk).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
    }
    vi.mocked(fetch).mockResolvedValue(reply(true));
    await expect(provider.streamChat([user], () => {}, async () => { throw new Error('private-completion'); })).rejects.toThrow('Token-plan request failed.');
    vi.mocked(fetch).mockResolvedValue(Response.json({ error: { message: 'private-remote' } }, { status: 400 }));
    await expect(provider.chat([user])).rejects.toThrow('Token-plan request failed.');
  });

  it('cancels the common C stream before terminal publication', async () => {
    const provider = new QwenTokenPlanProvider({ type: 'operator', apiKey: 'synthetic' }), controller = new AbortController(), done = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(true));
    await expect(provider.streamChat([user], () => { controller.abort(); }, done, undefined, { signal: controller.signal })).rejects.toThrow('Token-plan request aborted.');
    expect(done).not.toHaveBeenCalled();
  });
});
