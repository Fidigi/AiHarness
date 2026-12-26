// Released C models and intercepted inference only. No account or real service required.
import assert from 'node:assert/strict';
import { isDeepStrictEqual as same } from 'node:util';
import { openrouterProvider } from './node_modules/@earendil-works/pi-ai/dist/providers/openrouter.js';
import { openrouterProvider as earlier } from '/old/node_modules/@earendil-works/pi-ai/dist/providers/openrouter.js';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { streamSimple as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { getSupportedThinkingLevels as levels } from './node_modules/@earendil-works/pi-ai/dist/models.js';
import { OpenRouterProvider, OpenRouterCompletionsProvider, OPENROUTER_COMPLETION_MODELS, getSupportedThinkingLevels } from '/app/packages/core/dist/index.js';
const old = earlier().getModels(), current = openrouterProvider().getModels();
const changes = current.filter(row => !old.some(other => same(row, other)));
assert.equal(changes.length, 81); assert(changes.every(model => model.api === 'openai-completions'));
const apiKey = 'synthetic-only', sessionId = 'synthetic-session', owner = new OpenRouterProvider({ type: 'openrouter', apiKey });
const direct = new OpenRouterCompletionsProvider({ type: 'openrouter', apiKey });
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
const rates = t => ({ inputPerMillion: t.input, outputPerMillion: t.output, cacheReadPerMillion: t.cacheRead, cacheWritePerMillion: t.cacheWrite });
const calls = [], exceptions = [], clamps = [];
let prompt = 10;
globalThis.fetch = async (target, init) => {
  const body = JSON.parse(init?.body ?? await target.text()), headers = new Headers(init?.headers ?? target.headers);
  assert.equal(headers.get('authorization'), `Bearer ${apiKey}`); assert.equal(headers.get('x-session-id'), sessionId);
  assert.equal(target instanceof Request ? target.url : String(target), 'https://openrouter.ai/api/v1/chat/completions');
  calls.push(body);
  const frame = { id: 'm', model: body.model, choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: prompt, completion_tokens: 2, total_tokens: prompt + 2, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } };
  return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
let additions = 0, pairs = 0;
for (const model of changes) {
  const row = OPENROUTER_COMPLETION_MODELS.find(item => item.id === model.id), prior = old.find(item => item.id === model.id);
  const pricing = { ...rates(model.cost), ...(model.cost.tiers ? { tiers: model.cost.tiers.map(t => ({ ...rates(t), inputTokensAbove: t.inputTokensAbove })) } : {}) };
  assert.deepEqual([row.name, row.api, row.declaredInput, row.reasoning, row.declaredInputLimits, row.declaredPricing, row.thinkingLevelMap],
    [model.name, model.api, model.input, model.reasoning, model.inputLimits, pricing, model.thinkingLevelMap], model.id);
  if (row.chatOnly) { additions++; assert.deepEqual(row.compat, model.compat); }
  for (const [field, value] of [['contextWindow',row.contextWindow],['maxTokens',row.maxOutputTokens]]) if (value !== model[field]) {
    assert.equal(prior?.[field], model[field], `${model.id}/${field}`); exceptions.push(`${model.id}/${field}`);
  }
  assert.deepEqual(getSupportedThinkingLevels('openrouter', model.id, undefined, owner), levels(model));
  const user = { role: 'user', content: 'probe', timestamp: 0 }, vision = model.input.includes('image');
  const opts = { apiKey, sessionId, maxTokens: 64, fetch: globalThis.fetch, maxRetries: 0 };
  for (const [reasoning, count] of [[undefined,10], ['off',10], ['high',10], ['max',10], ...(model.cost.tiers ? [['high',272000],['high',272001]] : [])]) {
    prompt = count;
    const retainedClamp = reasoning === undefined && !row.chatOnly && model.thinkingLevelMap?.off === null;
    if (retainedClamp) {
      assert.deepEqual(prior.thinkingLevelMap, model.thinkingLevelMap);
      const earlier = await oldStream(prior, { messages: [user] }, opts).result();
      assert.equal(earlier.stopReason, 'stop', earlier.errorMessage); assert.equal(calls.at(-1).reasoning, undefined); clamps.push(model.id);
    }
    const result = await streamSimple(model, { messages: [vision ? { ...user, content: [{ type: 'text', text: user.content },
      { type: 'image', data: png, mimeType: 'image/png' }] } : user] }, { ...opts, reasoning }).result();
    assert.equal(result.stopReason, 'stop', result.errorMessage);
    const pi = calls.at(-1);
    for (const provider of [owner, direct]) {
      let answer;
      await provider.streamChat([{ ...user, id: 'u', timestamp: new Date(0), ...(vision ? { blocks: [{ type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${png}` }] } : {}) }],
        () => {}, value => { answer = value; }, e => { throw e; }, { model: model.id, thinking: reasoning, maxTokens: 64, sessionId });
      const native = calls.at(-1);
      for (const field of ['model','messages','store','stream_options','reasoning_effort','reasoning','max_tokens','max_completion_tokens']) {
        if (field === 'reasoning' && retainedClamp) { assert.equal(pi[field], undefined); assert.deepEqual(native[field], { effort: levels(model)[0] }); }
        else assert.deepEqual(native[field], pi[field], `${model.id}/${reasoning}/${field}`);
      }
      const usage = answer.usage;
      assert.deepEqual([usage.promptTokens, usage.completionTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.totalTokens],
        [result.usage.input, result.usage.output, result.usage.cacheRead, result.usage.cacheWrite, result.usage.totalTokens]);
      if (row.pricing) assert(Math.abs(usage.costUsd - result.usage.cost.total) < 1e-12, `${model.id}/${count}: ${usage.costUsd} vs ${result.usage.cost.total}`);
      else { assert.equal(result.usage.cost.total, 0); assert.equal(usage.costUsd, undefined); }
    }
    pairs++;
  }
}
assert.equal(additions, 34); assert.equal(pairs, 332); assert.equal(clamps.length, 14); assert.equal(calls.length, 1010);
console.log({ changed: changes.length, additions, exceptions, clamps, triples: pairs, requests: calls.length });
