import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { getSupportedThinkingLevels } from './node_modules/@earendil-works/pi-ai/dist/models.js';
import { OpenCodeGoProvider, OPENCODE_GO_MODELS } from '/app/packages/core/dist/index.js';

const read = async version => Object.fromEntries(Object.values(JSON.parse(await readFile(`/catalogues/${version}/opencode-go.json`, 'utf8')))
  .flatMap(group => Object.values(group)).filter(model => model.type === 'chat').map(model => [model.id, model]));
const before = await read('old'), after = await read('new');
const added = Object.keys(after).filter(id => !before[id]).sort();
const removed = Object.keys(before).filter(id => !after[id]).sort();
const changed = Object.keys(after).filter(id => before[id] && JSON.stringify(before[id]) !== JSON.stringify(after[id])).sort();
assert.deepEqual([Object.keys(before).length, Object.keys(after).length, removed.length], [33, 30, 8]);
assert.deepEqual(added, ['beam-contributor', 'glm-5.4', 'hy4-flash', 'longcat-2.5', 'step-5']);
assert.deepEqual(changed, ['gemini-4-argon', 'hy4-preview']);
assert.equal(OPENCODE_GO_MODELS.length, 36);
const apiKey = 'disposable-go-catalogue';
const provider = new OpenCodeGoProvider({ type: 'operator-go', apiKey });
const proxy = new OpenCodeGoProvider({ type: 'operator-go', apiKey, baseUrl: 'http://127.0.0.1:49123/owned' });
const metadata = new Map(provider.getPublishedModels().map(model => [model.id, model]));
const user = { id: 'user', role: 'user', content: 'Probe', timestamp: new Date(0) };
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
let requests = 0, wire;
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target);
  const raw = target instanceof Request && init?.body == null ? await target.text() : init.body;
  assert.equal(new Headers(init?.headers ?? target.headers).get('authorization'), `Bearer ${apiKey}`);
  const body = JSON.parse(raw); wire = { url, body }; requests++;
  const frame = { id: 'go-catalogue', model: body.model, choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } };
  return body.stream ? new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } })
    : Response.json({ ...frame, choices: [{ index: 0, message: { content: 'ok' }, finish_reason: 'stop' }] });
};

async function piCall(stream, model, thinking, illustrated, cap = 64) {
  const result = await stream(model, { messages: [{ role: 'user', timestamp: 0, content: illustrated
    ? [{ type: 'text', text: 'Probe' }, { type: 'image', data: png, mimeType: 'image/png' }] : 'Probe' }] },
    { apiKey, reasoning: thinking, maxTokens: cap, cacheRetention: 'none', fetch: globalThis.fetch }).result();
  assert.equal(result.stopReason, 'stop', result.errorMessage);
  assert.equal(wire.url, `${model.baseUrl}/chat/completions`);
  return { body: wire.body, usage: result.usage };
}

let matches = 0;
for (const id of added) {
  const model = after[id], row = metadata.get(id), vision = model.input.includes('image');
  assert.deepEqual([row.id, row.name, row.api, row.contextWindow, row.maxOutputTokens, row.capabilities.imageInput, row.capabilities.reasoning],
    [id, model.name, model.api, model.contextWindow, model.maxTokens, vision, model.reasoning]);
  assert.deepEqual(Object.keys(row.thinkingLevelMap).filter(level => row.thinkingLevelMap[level] !== null), getSupportedThinkingLevels(model));
  for (const thinking of [undefined, 'off', 'high', 'max']) {
    const pi = await piCall(streamSimple, model, thinking, vision);
    const response = await provider.chat([vision ? { ...user, blocks: [{ type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${png}` }] } : user],
      { model: id, thinking, maxTokens: 64, cacheRetention: 'none' });
    assert.equal(wire.url, `${model.baseUrl}/chat/completions`);
    for (const field of ['model', 'reasoning_effort', 'max_tokens', 'store', 'messages']) assert.deepEqual(wire.body[field], pi.body[field], `${id}/${thinking}: ${field}`);
    const usage = response.usage;
    assert.deepEqual([usage.promptTokens, usage.completionTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.totalTokens],
      [pi.usage.input, pi.usage.output, pi.usage.cacheRead, pi.usage.cacheWrite, pi.usage.totalTokens]);
    if (id === 'beam-contributor') { assert.equal(pi.usage.cost.total, 0); assert.equal(usage.costUsd, undefined); }
    else assert(Math.abs(usage.costUsd - pi.usage.cost.total) < 1e-12);
    matches++;
  }
}
const hy4 = 'hy4-preview';
assert.deepEqual([before[hy4].contextWindow, before[hy4].maxTokens, after[hy4].contextWindow, after[hy4].maxTokens], [1024000, 64000, 1048576, 65536]);
await piCall(oldStream, before[hy4], 'off', false, 64000);
assert.equal(wire.body.max_tokens, 64000);
await piCall(streamSimple, after[hy4], 'off', false, 65536);
assert.equal(wire.body.max_tokens, 65536);
await proxy.chat([user], { model: hy4, thinking: 'off', maxTokens: 65536 });
assert.equal(wire.body.max_tokens, 65536); assert.equal(wire.url, 'http://127.0.0.1:49123/owned/v1/chat/completions');
await proxy.chat([user], { model: 'hy4-flash', thinking: 'high' });
assert.equal(wire.body.max_tokens, undefined); assert.equal(wire.url, 'http://127.0.0.1:49123/owned/v1/chat/completions');
assert.deepEqual([matches, requests], [20, 44]);
console.log(JSON.stringify({ added, removed, changed, matches, requests, network: 'none' }));
