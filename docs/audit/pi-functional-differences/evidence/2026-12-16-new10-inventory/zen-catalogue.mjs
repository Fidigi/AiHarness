import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { OpenCodeProvider } from '/app/packages/core/dist/index.js';

const before = process.argv.includes('--before'), apiKey = 'synthetic-zen-only';
const read = async pin => Object.fromEntries(Object.values(JSON.parse(await readFile(`/catalogues/${pin}/opencode.json`, 'utf8')))
  .flatMap(group => Object.values(group)).filter(model => model.type === 'chat').map(row => [row.id, row]));
const old = await read('old'), current = await read('new');
const sonnet = 'claude-sonnet-4-6', deepseek = 'deepseek-v4.1-flash', glm = 'glm-5.3', free = 'seaglass-alpha-free';
assert.deepEqual(Object.keys(current).filter(id => !old[id]).sort(), ['kimi-k3.1-pro', free]);
assert.deepEqual(Object.keys(current).filter(id => old[id] && !isDeepStrictEqual(old[id], current[id])).sort(),
  [sonnet, deepseek, 'gemini-4-argon', 'gemini-4-carbon', glm]);
assert.deepEqual(old[sonnet], { ...current[sonnet], maxTokens: 64000 });
for (const id of [glm, deepseek]) assert.deepEqual(old[id], { ...current[id], cost: old[id].cost });
const native = new OpenCodeProvider({ type: 'opencode', apiKey }), user = { role: 'user', content: 'probe', timestamp: 0 };
const calls = [];
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target), headers = new Headers(init?.headers ?? target.headers);
  const body = JSON.parse(init?.body ?? await target.text()), model = body.model;
  assert.equal(headers.get(model === sonnet ? 'x-api-key' : 'authorization'), model === sonnet ? apiKey : `Bearer ${apiKey}`);
  calls.push({ url, model, cap: body.max_tokens, effort: body.reasoning_effort });
  const events = model === sonnet ? [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 5, cache_read_input_tokens: 4, cache_creation_input_tokens: 1, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Ready' } }, { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }, { type: 'message_stop' },
  ] : [{ id: 'm', model, choices: [{ index: 0, delta: { content: 'Ready' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } }];
  return new Response(events.map(event => `${event.type ? `event: ${event.type}\n` : ''}data: ${JSON.stringify(event)}\n\n`).join('') + (model === sonnet ? '' : 'data: [DONE]\n\n'), { headers: { 'content-type': 'text/event-stream' } });
};
let pairs = 0;
for (const id of [sonnet, deepseek, glm, free]) {
  const model = current[id], row = native.getPublishedModels().find(entry => entry.id === id);
  console.log(JSON.stringify({ id, native: row?.pricing, cap: row?.maxOutputTokens, listed: !!row }));
  if (!before) {
    assert.deepEqual([row.contextWindow, row.maxOutputTokens, row.capabilities.imageInput], [model.contextWindow, model.maxTokens, model.input.includes('image')]);
    if (id === free) { assert.equal(row.pricing, undefined); assert.deepEqual(row.thinkingLevelMap, model.thinkingLevelMap); }
    else assert.deepEqual(row.pricing, { inputPerMillion: model.cost.input, outputPerMillion: model.cost.output, cacheReadPerMillion: model.cost.cacheRead, cacheWritePerMillion: model.cost.cacheWrite });
  }
  for (const reasoning of id === free ? [undefined, 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] : ['high']) {
    const maxTokens = id === sonnet ? undefined : 64;
    let expected;
    for (const [dir, profile] of [['old', old[id]], ['reference', model]]) {
      if (!profile) continue;
      const { streamSimple } = await import(`/${dir}/node_modules/@earendil-works/pi-ai/dist/api/${profile.api}.js`);
      const result = await streamSimple(profile, { messages: [user] }, { apiKey, reasoning, maxTokens, cacheRetention: 'none', maxRetries: 0, fetch: globalThis.fetch }).result();
      assert.equal(result.stopReason, 'stop', result.errorMessage);
      const wire = calls.at(-1);
      if (id === sonnet) assert.equal(wire.cap, profile.maxTokens);
      expected = { ...wire, cost: result.usage.cost.total };
      console.log(JSON.stringify({ dir, reasoning, ...expected }));
    }
    if (before) continue;
    let reply;
    await native.streamChat([{ ...user, id: 'u', timestamp: new Date(0) }], () => {}, value => { reply = value; }, e => { throw e; }, { model: id, thinking: reasoning, maxTokens, cacheRetention: 'none' });
    const wire = calls.at(-1);
    assert.equal(wire.url, id === free ? expected.url : `https://opencode.ai/zen/v1/${id === sonnet ? 'messages' : 'chat/completions'}`);
    assert.deepEqual([wire.model, wire.cap, wire.effort], [id, expected.cap, expected.effort]);
    assert.equal(reply.content, 'Ready');
    assert.deepEqual([reply.usage.promptTokens, reply.usage.completionTokens, reply.usage.cacheReadTokens, reply.usage.cacheWriteTokens], [5, 2, 4, 1]);
    if (id === free) { assert.equal(expected.cost, 0); assert.equal(reply.usage.costUsd, undefined); }
    else assert(Math.abs(reply.usage.costUsd - expected.cost) < 1e-12);
    pairs++;
  }
}
assert.equal(pairs, before ? 0 : 11); assert.equal(calls.length, 14 + pairs);
console.log(JSON.stringify({ pairs, requests: calls.length }));
