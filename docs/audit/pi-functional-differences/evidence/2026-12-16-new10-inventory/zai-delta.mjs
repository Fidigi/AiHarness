import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { ZaiProvider, ZaiCodingCnProvider, ZAI_MODELS, TOKEN_PLAN_MODELS } from '/app/packages/core/dist/index.js';
const read = async (version, plan) => JSON.parse(await readFile(`/catalogues/${version}/${plan}.json`, 'utf8'))['openai-completions'];
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
const tool = { name: 'probe', description: 'Probe', parameters: { type: 'object', properties: {} } };
const user = { role: 'user', content: 'probe', timestamp: 0 };
const calls = [];
let pairs = 0;
for (const [plan, Adapter] of [['zai', ZaiProvider], ['zai-coding-cn', ZaiCodingCnProvider]]) {
  const previous = await read('old', plan), latest = await read('new', plan);
  const apiKey = `synthetic-${plan}`;
  const provider = new Adapter({ type: plan, apiKey });
  for (const model of plan === 'zai' ? ['glm-4.7', 'glm-5-turbo', 'glm-5.4'] : ['glm-5.4']) {
    const before = previous[`chat:${model}`], after = latest[`chat:${model}`], added = model === 'glm-5.4';
    if (added) assert.equal(before, undefined);
    else assert.deepEqual({ ...before, contextWindow: 202752 }, after);
    const row = provider.getPublishedModels().find(entry => entry.id === model);
    const raw = (plan === 'zai' ? ZAI_MODELS : TOKEN_PLAN_MODELS[plan]).find(entry => entry.id === model);
    console.log(JSON.stringify({ plan, model, declared: after.contextWindow, native: row?.contextWindow }));
    if (!process.argv.includes('--before')) {
      assert.deepEqual([row.name, row.contextWindow, row.maxOutputTokens, row.thinkingLevelMap, raw.declaredInput, raw.declaredInputLimits],
        [after.name, after.contextWindow, after.maxTokens, after.thinkingLevelMap, after.input, after.inputLimits]);
      assert.deepEqual(row.pricing, { inputPerMillion: after.cost.input, outputPerMillion: after.cost.output,
        cacheReadPerMillion: after.cost.cacheRead, cacheWritePerMillion: after.cost.cacheWrite });
    }
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), `${after.baseUrl}/chat/completions`);
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      const { model, thinking, reasoning_effort, max_tokens, max_completion_tokens, store, tool_stream, tools, messages } = JSON.parse(init.body);
      calls.push({ model, thinking, reasoning_effort, max_tokens, max_completion_tokens, store, tool_stream, strict: tools?.[0]?.function?.strict,
        image: messages.at(-1)?.content?.[1]?.image_url?.url });
      const frame = { choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 } } };
      return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    };
    for (const thinking of added ? [undefined, 'off', 'low', 'high', 'max'] : ['high']) {
      const tools = thinking === 'high' ? [tool] : undefined, maxTokens = thinking === 'low' ? 64 : undefined;
      const message = added ? { ...user, content: [{ type: 'text', text: user.content }, { type: 'image', data: png, mimeType: 'image/png' }] } : user;
      const pi = await streamSimple(after, normalizeContext({ messages: [message], tools }), { apiKey, reasoning: thinking, maxTokens, fetch: globalThis.fetch, maxRetries: 0 }).result();
      assert.equal(pi.stopReason, 'stop', pi.errorMessage);
      if (process.argv.includes('--before')) { console.log(JSON.stringify({ ...calls.at(-1), image: !!calls.at(-1).image })); continue; }
      let answer;
      const native = { ...user, id: 'u', timestamp: new Date(0), ...(added ? { blocks: [{ type: 'text', text: user.content }, { type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${png}` }] } : {}) };
      await provider.streamChat([native], () => {}, value => { answer = value; }, error => { throw error; }, { model, thinking, maxTokens, tools });
      assert.equal(answer.content, 'ok'); assert.deepEqual(calls.at(-1), calls.at(-2), `${plan}/${model}/${thinking}`);
      assert(Math.abs(answer.usage.costUsd - pi.usage.cost.total) < 1e-12, `${answer.usage.costUsd} vs ${pi.usage.cost.total}`);
      pairs++;
    }
  }
}
if (!process.argv.includes('--before')) { assert.equal(pairs, 12); assert.equal(calls.length, 24); }
console.log(JSON.stringify({ pairs, requests: calls.length }));
