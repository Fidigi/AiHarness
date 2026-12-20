import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { streamSimple as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { BasetenProvider, BASETEN_MODELS } from '/app/packages/core/dist/index.js';
const read = async pin => Object.values(JSON.parse(await readFile(`/catalogues/${pin}/baseten.json`, 'utf8'))['openai-completions']);
const old = await read('old'), current = await read('new'), before = process.argv.includes('--before');
const delta = current.filter(row => !old.some(entry => isDeepStrictEqual(row, entry)));
assert.equal(delta.length, 7); assert.equal(delta.filter(row => old.some(entry => entry.id === row.id)).length, 3);
const calls = [], sessionId = 'synthetic-chat', apiKey = 'synthetic-baseten', native = new BasetenProvider({ type: 'baseten', apiKey });
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target), body = JSON.parse(init?.body ?? await target.text());
  const headers = new Headers(init?.headers ?? target.headers);
  assert.equal(headers.get('authorization'), `Bearer ${apiKey}`); assert.equal(url, 'https://inference.baseten.co/v1/chat/completions');
  const affinity = ['session_id', 'x-client-request-id', 'x-session-affinity'].map(name => headers.get(name));
  calls.push({ model: body.model, messages: body.messages, effort: body.reasoning_effort, template: body.chat_template_args, cap: body.max_tokens, affinity });
  const frame = { id: 'm', model: body.model, choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } };
  return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
let pairs = 0;
for (const model of delta) {
  const prior = old.find(entry => entry.id === model.id), row = BASETEN_MODELS.find(item => item.id === model.id), vision = model.input.includes('image');
  if (before) assert(!row);
  else {
    assert.deepEqual([row.name, row.api, row.declaredInput, row.contextWindow, row.maxOutputTokens, row.thinkingLevelMap, row.declaredInputLimits],
      [model.name, model.api, model.input, model.contextWindow, model.maxTokens, model.thinkingLevelMap, model.inputLimits]);
    assert.deepEqual(row.pricing, { inputPerMillion: model.cost.input, outputPerMillion: model.cost.output,
      cacheReadPerMillion: model.cost.cacheRead, cacheWritePerMillion: model.cost.cacheWrite });
  }
  for (const reasoning of [undefined, 'off', 'medium', 'xhigh', 'max']) {
    const user = { role: 'user', content: 'probe', timestamp: 0 }, cacheRetention = reasoning === 'max' ? 'none' : 'short';
    const context = { messages: [vision ? { ...user, content: [{ type: 'text', text: user.content }, { type: 'image', data: png, mimeType: 'image/png' }] } : user] };
    const options = { apiKey, reasoning, maxTokens: 64, sessionId, cacheRetention, fetch: globalThis.fetch, maxRetries: 0 };
    const previous = prior && await oldStream(prior, context, options).result();
    if (previous) assert.equal(previous.stopReason, 'stop', previous.errorMessage);
    const reference = await streamSimple(model, context, options).result();
    assert.equal(reference.stopReason, 'stop', reference.errorMessage);
    const wire = calls.at(-1);
    console.log(JSON.stringify({ id: model.id, reasoning, old: prior && calls.at(-2).effort, current: wire.effort, template: wire.template, affinity: wire.affinity }));
    if (before) continue;
    let answer;
    await native.streamChat([{ ...user, timestamp: new Date(0), id: 'u', ...(vision ? { blocks: [{ type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${png}` }] } : {}) }],
      () => {}, value => { answer = value; }, e => { throw e; }, { model: model.id, thinking: reasoning, maxTokens: 64, sessionId, cacheRetention });
    assert.deepEqual(calls.at(-1), wire);
    const usage = answer.usage;
    assert.deepEqual([usage.promptTokens, usage.completionTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.totalTokens], [5, 2, 4, 1, 12]);
    assert(Math.abs(usage.costUsd - reference.usage.cost.total) < 1e-12); pairs++;
  }
}
assert.equal(pairs, before ? 0 : 35); assert.equal(calls.length, 50 + pairs);
console.log(JSON.stringify({ pairs, requests: calls.length }));
