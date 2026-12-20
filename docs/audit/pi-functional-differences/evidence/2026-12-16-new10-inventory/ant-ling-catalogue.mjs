import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { AntLingProvider, ANT_LING_CHAT_MODELS, ANT_LING_MODELS } from '/app/packages/core/dist/index.js';

const read = async pin => Object.values(JSON.parse(await readFile(`/catalogues/${pin}/ant-ling.json`, 'utf8'))['openai-completions']);
const old = await read('old'), current = await read('new');
const apiKey = 'synthetic-only', native = new AntLingProvider({ type: 'ant-ling', apiKey });
assert.deepEqual(old.map(row => row.id).sort(), ANT_LING_MODELS.slice(0, 3).map(row => row.id).sort());
assert.equal(native.getConfiguredModel(), 'Ling-3.1-flash');
assert.deepEqual((await native.getAvailableModels()).sort(), current.map(row => row.id).sort());
assert.equal(ANT_LING_CHAT_MODELS.length, 8);
const calls = [], png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target), body = JSON.parse(init?.body ?? await target.text());
  assert.equal(new Headers(init?.headers ?? target.headers).get('authorization'), `Bearer ${apiKey}`);
  assert.equal(url, 'https://api.ant-ling.com/v1/chat/completions');
  calls.push(body);
  const frame = { id: 'm', model: body.model, choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } };
  return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
for (const model of current) {
  const row = ANT_LING_CHAT_MODELS.find(item => item.id === model.id), vision = model.input.includes('image');
  assert.deepEqual([row.name, row.api, row.declaredInput, row.contextWindow, row.maxOutputTokens, row.thinkingLevelMap, row.declaredInputLimits],
    [model.name, model.api, model.input, model.contextWindow, model.maxTokens, model.thinkingLevelMap, model.inputLimits]);
  const known = Object.values(model.cost).some(value => value > 0);
  assert.deepEqual(row.pricing, known ? { inputPerMillion: model.cost.input, outputPerMillion: model.cost.output,
    cacheReadPerMillion: model.cost.cacheRead, cacheWritePerMillion: model.cost.cacheWrite } : undefined);
  for (const reasoning of [undefined, 'off', 'high', 'max']) {
    const user = { role: 'user', content: 'probe', timestamp: 0 };
    const reference = await streamSimple(model, { messages: [vision ? { ...user, content: [{ type: 'text', text: user.content },
      { type: 'image', data: png, mimeType: 'image/png' }] } : user] }, { apiKey, reasoning, maxTokens: 64, fetch: globalThis.fetch, maxRetries: 0 }).result();
    assert.equal(reference.stopReason, 'stop', reference.errorMessage);
    let answer;
    await native.streamChat([{ ...user, timestamp: new Date(0), id: 'u', ...(vision ? { blocks: [{ type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${png}` }] } : {}) }],
      () => {}, value => { answer = value; }, e => { throw e; }, { model: model.id, thinking: reasoning, maxTokens: 64 });
    const [pi, local] = calls.slice(-2);
    for (const field of ['model', 'messages', 'thinking', 'max_tokens', 'reasoning_effort', 'store']) assert.deepEqual(local[field], pi[field], `${model.id}/${reasoning}/${field}`);
    const usage = answer.usage;
    assert.deepEqual([usage.promptTokens, usage.completionTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.totalTokens],
      [reference.usage.input, reference.usage.output, reference.usage.cacheRead, reference.usage.cacheWrite, reference.usage.totalTokens]);
    if (known) assert(Math.abs(usage.costUsd - reference.usage.cost.total) < 1e-12);
    else { assert.equal(reference.usage.cost.total, 0); assert.equal(usage.costUsd, undefined); }
  }
}
assert.equal(calls.length, 40);
console.log(JSON.stringify({ pairs: calls.length / 2, requests: calls.length }));
