// Offline only. Compare the changed chat fields, not unchanged vendor defaults.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual as same } from 'node:util';
import { streamSimple as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { getSupportedThinkingLevels as levels } from './node_modules/@earendil-works/pi-ai/dist/models.js';
import { HuggingFaceProvider, HUGGINGFACE_MODELS, getSupportedThinkingLevels } from '/app/packages/core/dist/index.js';
const read = async pin => JSON.parse(await readFile(`/catalogues/${pin}/huggingface.json`, 'utf8'))['openai-completions'];
const old = await read('old'), current = await read('new'), before = process.argv.includes('--before');
const changes = Object.entries(current).filter(([key, row]) => !same(old[key], row));
assert.equal(changes.length, 88); assert.equal(changes.filter(([key]) => !old[key]).length, 31);
const apiKey = 'synthetic-huggingface', provider = new HuggingFaceProvider({ type: 'huggingface', apiKey });
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
const calls = [], missing = [], changedRates = [], exceptions = [], clamps = [];
globalThis.fetch = async (target, init) => {
  const body = JSON.parse(init?.body ?? await target.text());
  assert.equal(new Headers(init?.headers ?? target.headers).get('authorization'), `Bearer ${apiKey}`);
  assert.equal(target instanceof Request ? target.url : String(target), 'https://router.huggingface.co/v1/chat/completions');
  calls.push(body);
  const frame = { id: 'm', model: body.model, choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } };
  return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
for (const [key, model] of changes) {
  const row = HUGGINGFACE_MODELS.find(item => item.id === model.id), vision = model.input.includes('image');
  const pricing = { inputPerMillion: model.cost.input, outputPerMillion: model.cost.output, cacheReadPerMillion: model.cost.cacheRead, cacheWritePerMillion: model.cost.cacheWrite };
  if (!row) missing.push(model.id);
  else if (!same(pricing, row.pricing)) changedRates.push(model.id);
  if (!before) {
    assert.deepEqual([row.name, row.api, row.declaredInput, row.contextWindow, row.reasoning, row.declaredInputLimits, row.pricing, row.declaredPricing],
      [model.name, model.api, model.input, model.contextWindow, model.reasoning, model.inputLimits, pricing, pricing], model.id);
    if (row.maxOutputTokens !== model.maxTokens) { assert.equal(old[key].maxTokens, model.maxTokens); exceptions.push(model.id); }
    assert.deepEqual(getSupportedThinkingLevels('huggingface', model.id, undefined, provider), levels(model));
    provider.setConfiguredModel(model.id);
    if (row.chatOnly) {
      assert.deepEqual(provider.getSpecializedModels(), []);
      await assert.rejects(provider.classify({ model: model.id, input: 'probe', labels: ['safe','other'] }), /classifier is not supported/);
    }
  }
  const user = { role: 'user', content: 'probe', timestamp: 0 };
  for (const reasoning of [undefined, 'off', 'high', 'max']) {
    const result = await streamSimple(model, { messages: [vision ? { ...user, content: [{ type: 'text', text: user.content },
      { type: 'image', data: png, mimeType: 'image/png' }] } : user] }, { apiKey, reasoning, maxTokens: 64, fetch: globalThis.fetch, maxRetries: 0 }).result();
    assert.equal(result.stopReason, 'stop', result.errorMessage);
    const retainedClamp = reasoning === undefined && row && !row.chatOnly && model.thinkingLevelMap?.off === null;
    if (retainedClamp) {
      assert.deepEqual(old[key].thinkingLevelMap, model.thinkingLevelMap);
      assert.equal(calls.at(-1).reasoning_effort, undefined);
      const earlier = await oldStream(old[key], { messages: [user] }, { apiKey, maxTokens: 64, fetch: globalThis.fetch, maxRetries: 0 }).result();
      assert.equal(earlier.stopReason, 'stop', earlier.errorMessage);
      assert.equal(calls.pop().reasoning_effort, undefined);
      clamps.push(model.id);
    }
    if (before && !retainedClamp) continue;
    let answer;
    provider.setConfiguredModel(model.id);
    await provider.streamChat([{ ...user, id: 'user', timestamp: new Date(0), ...(vision ? { blocks: [{ type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${png}` }] } : {}) }],
      () => {}, value => { answer = value; }, e => { throw e; }, { thinking: reasoning, maxTokens: 64 });
    const [pi, native] = calls.slice(-2);
    for (const field of ['model','messages','store','stream_options','reasoning_effort','reasoning','max_tokens','max_completion_tokens']) {
      if (field === 'reasoning_effort' && retainedClamp) assert.equal(native[field], levels(model)[0]);
      else assert.deepEqual(native[field], pi[field], `${model.id}/${reasoning}/${field}`);
    }
    const usage = answer.usage;
    assert.deepEqual([usage.promptTokens, usage.completionTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.totalTokens],
      [result.usage.input, result.usage.output, result.usage.cacheRead, result.usage.cacheWrite, result.usage.totalTokens]);
    if (!before) assert(Math.abs(usage.costUsd - result.usage.cost.total) < 1e-12, model.id);
  }
}
assert.equal(missing.length, before ? 38 : 0); assert.equal(changedRates.length, before ? 49 : 0);
assert.equal(clamps.length, 12); assert.equal(calls.length, before ? 364 : 704);
if (!before) {
  assert.equal(HUGGINGFACE_MODELS.filter(row => row.chatOnly).length, 38);
  assert.deepEqual(exceptions, ['deepseek-ai/DeepSeek-R1-0528','openai/gpt-oss-120b','openai/gpt-oss-20b','Qwen/Qwen3-Coder-480B-A35B-Instruct','Qwen/Qwen3-Next-80B-A3B-Instruct','thinkingmachines/Inkling-Small']);
}
console.log({ before, missing: missing.length, changedRates: changedRates.length, exceptions, clamps, requests: calls.length + clamps.length });
