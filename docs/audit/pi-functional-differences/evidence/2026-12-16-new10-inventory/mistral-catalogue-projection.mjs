import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/mistral-conversations.js';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/mistral-conversations.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { normalizeContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { MistralProvider } from '/app/packages/core/dist/index.js';

const read = async version => JSON.parse(await readFile(`/catalogues/${version}/mistral.json`, 'utf8'))['mistral-conversations'];
const before = await read('old'), after = await read('new');
const added = Object.keys(after).filter(key => !before[key]);
const changed = Object.keys(after).filter(key => before[key] && JSON.stringify(before[key]) !== JSON.stringify(after[key]));
const removed = Object.keys(before).filter(key => !after[key]);
assert.deepEqual([Object.keys(before).length, Object.keys(after).length, removed.length], [34, 22, 14]);
assert.deepEqual(added, ['chat:ministral-14b-latest', 'chat:zai-glm-5-4']);
assert.deepEqual(changed, ['chat:magistral-medium-latest', 'chat:ministral-3b-latest', 'chat:ministral-8b-latest', 'chat:voxtral-small-2507', 'chat:voxtral-small-latest']);

const baseUrl = 'http://127.0.0.1:49123/prefix', apiKey = 'disposable-mistral-catalogue';
const provider = new MistralProvider({ type: 'operator-mistral', baseUrl, apiKey });
const native = new Map(provider.getPublishedModels().map(row => [row.id, row]));
assert.equal(native.size, 42);
assert.equal(provider.getConfiguredModel(), 'mistral-medium-latest');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
let requests = 0, wire;
globalThis.fetch = async (endpoint, init) => {
  assert.equal(String(endpoint), `${baseUrl}/v1/chat/completions`);
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
  wire = JSON.parse(init.body); requests++;
  const frame = { model: wire.model, choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, num_cached_tokens: 3, total_tokens: 12 } };
  return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};

async function piCall(stream, context, model, thinking, illustrated) {
  const result = await stream({ ...model, baseUrl }, context({ messages: [{ role: 'user', timestamp: 0,
    content: illustrated ? [{ type: 'text', text: 'Probe' }, { type: 'image', data: png, mimeType: 'image/png' }] : 'Probe' }], tools: [] }),
  { apiKey, reasoning: thinking, maxTokens: 64, cacheRetention: 'none' }).result();
  assert.equal(result.stopReason, 'stop');
  assert.deepEqual([result.usage.input, result.usage.output, result.usage.cacheRead, result.usage.totalTokens], [7, 2, 3, 12]);
  return { body: wire, cost: result.usage.cost.total };
}

let matches = 0, oldPriceChanges = 0;
for (const key of [...added, ...changed]) {
  const model = after[key], { id, cost } = model, row = native.get(id);
  const vision = model.input.includes('image');
  assert.deepEqual([row.id, row.name, row.api, row.contextWindow, row.maxOutputTokens, row.capabilities.imageInput, row.capabilities.reasoning, row.thinkingLevelMap],
    [id, model.name, model.api, model.contextWindow, model.maxTokens, vision, model.reasoning, model.thinkingLevelMap ?? null]);
  assert.deepEqual(row.pricing, { inputPerMillion: cost.input, outputPerMillion: cost.output, cacheReadPerMillion: cost.cacheRead, cacheWritePerMillion: cost.cacheWrite });
  const modes = id === 'zai-glm-5-4' ? [undefined, 'off', 'high', 'max'] : [model.reasoning ? 'high' : undefined];
  for (const thinking of modes) {
    const pi = await piCall(streamSimple, normalizeContext, model, thinking, vision);
    if (before[key]) {
      const earlier = await piCall(oldStream, oldContext, before[key], thinking, vision);
      if (Math.abs(earlier.cost - pi.cost) > 1e-12) oldPriceChanges++;
    }
    const ours = await provider.chat([{ id: 'user', role: 'user', content: 'Probe', timestamp: new Date(0),
      ...(vision ? { blocks: [{ type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${png}` }] } : {}) }],
    { model: id, thinking, maxTokens: 64, cacheRetention: 'none' });
    for (const field of ['model', 'stream', 'reasoning_effort', 'prompt_mode', 'max_tokens', 'messages']) assert.deepEqual(wire[field], pi.body[field], `${id}: ${field}`);
    assert.deepEqual([ours.model, ours.api, ours.content], [id, model.api, 'ok']);
    assert.deepEqual([ours.usage.promptTokens, ours.usage.completionTokens, ours.usage.cacheReadTokens, ours.usage.totalTokens], [7, 2, 3, 12]);
    assert(Math.abs(ours.usage.costUsd - pi.cost) < 1e-12);
    matches++;
  }
}
assert.deepEqual([matches, oldPriceChanges, requests], [10, 3, 25]);
console.log(JSON.stringify({ added, changed, removed, matches, oldPriceChanges, requests, network: 'none' }));
