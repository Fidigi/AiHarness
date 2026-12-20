import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { getSupportedThinkingLevels as releasedLevels } from './node_modules/@earendil-works/pi-ai/dist/models.js';
import { TogetherProvider, NvidiaProvider, TOGETHER_MODELS, NVIDIA_MODELS, getSupportedThinkingLevels } from '/app/packages/core/dist/index.js';

const read = async (pin, owner) => Object.values(JSON.parse(await readFile(`/catalogues/${pin}/${owner}.json`, 'utf8'))['openai-completions']);
const calls = [], png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target), body = JSON.parse(init?.body ?? await target.text());
  const headers = new Headers(init?.headers ?? target.headers);
  calls.push({ url, auth: headers.get('authorization'), poll: headers.get('nvcf-poll-seconds'), body });
  const frame = { id: 'm', model: body.model, choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } };
  return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
for (const [owner, Adapter, raw, count] of [['together', TogetherProvider, TOGETHER_MODELS, 11], ['nvidia', NvidiaProvider, NVIDIA_MODELS, 3]]) {
  const old = await read('old', owner), current = await read('new', owner), apiKey = `synthetic-${owner}`;
  const additions = current.filter(row => !old.some(entry => entry.id === row.id));
  assert.equal(additions.length, count);
  const native = new Adapter({ type: owner, apiKey });
  for (const model of additions) {
    const row = raw.find(item => item.id === model.id), vision = model.input.includes('image');
    assert.deepEqual([row.name, row.api, row.declaredInput, row.contextWindow, row.maxOutputTokens, row.reasoning, row.declaredInputLimits],
      [model.name, model.api, model.input, model.contextWindow, model.maxTokens, model.reasoning, model.inputLimits]);
    assert.deepEqual(getSupportedThinkingLevels(owner, model.id, undefined, native), releasedLevels(model));
    if (owner === 'nvidia') { assert.equal(row.pricing, undefined); assert(!Object.values(model.cost).some(Boolean)); }
    else assert.deepEqual(row.pricing, { inputPerMillion: model.cost.input, outputPerMillion: model.cost.output,
      cacheReadPerMillion: model.cost.cacheRead, cacheWritePerMillion: model.cost.cacheWrite });
    for (const reasoning of [undefined, 'off', 'high', 'max']) {
      const user = { role: 'user', content: 'probe', timestamp: 0 };
      const reference = await streamSimple(model, { messages: [vision ? { ...user, content: [{ type: 'text', text: user.content },
        { type: 'image', data: png, mimeType: 'image/png' }] } : user] }, { apiKey, reasoning, maxTokens: 64, fetch: globalThis.fetch, maxRetries: 0 }).result();
      assert.equal(reference.stopReason, 'stop', reference.errorMessage);
      let answer;
      await native.streamChat([{ ...user, timestamp: new Date(0), id: 'u', ...(vision ? { blocks: [{ type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${png}` }] } : {}) }],
        () => {}, value => { answer = value; }, e => { throw e; }, { model: model.id, thinking: reasoning, maxTokens: 64 });
      const [pi, local] = calls.slice(-2);
      for (const wire of [pi, local]) {
        assert.equal(wire.auth, `Bearer ${apiKey}`); assert.equal(wire.url, `${model.baseUrl}/chat/completions`);
        assert.equal(wire.poll, owner === 'nvidia' ? '3600' : null);
      }
      for (const field of ['model', 'messages', 'thinking', 'max_tokens', 'reasoning', 'reasoning_effort', 'store']) assert.deepEqual(local.body[field], pi.body[field], `${model.id}/${reasoning}/${field}`);
      const usage = answer.usage;
      assert.deepEqual([usage.promptTokens, usage.completionTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.totalTokens],
        [reference.usage.input, reference.usage.output, reference.usage.cacheRead, reference.usage.cacheWrite, reference.usage.totalTokens]);
      if (row.pricing) assert(Math.abs(usage.costUsd - reference.usage.cost.total) < 1e-12);
      else { assert.equal(reference.usage.cost.total, 0); assert.equal(usage.costUsd, undefined); }
    }
    console.log(JSON.stringify({ owner, model: model.id, vision, pairs: 4 }));
  }
}
assert.equal(calls.length, 112);
console.log(JSON.stringify({ pairs: calls.length / 2, requests: calls.length }));
