// Released Messages adapters, synthetic SSE only. The API-key header scheme of the native gateways is checked independently.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { streamSimple as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { streamSimple as newStream } from './node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { clampThinkingLevel as oldClamp } from '/old/node_modules/@earendil-works/pi-ai/dist/models.js';
import { clampThinkingLevel as newClamp, getSupportedThinkingLevels as levels } from './node_modules/@earendil-works/pi-ai/dist/models.js';
import { CloudflareAiGatewayProvider, VercelAiGatewayProvider, getSupportedThinkingLevels } from '/app/packages/core/dist/index.js';
const before = process.argv.includes('--before'), api = 'anthropic-messages';
const read = (pin, owner) => Object.values(JSON.parse(readFileSync(`/catalogues/${pin}/${owner}.json`, 'utf8'))[api]);
const root = 'https://gateway.invalid/prefix', apiKey = 'synthetic-only-gateway', user = { role: 'user', content: 'probe', timestamp: 0 };
const calls = [];
globalThis.fetch = async (target, init) => {
  const url = new URL(target instanceof Request ? target.url : target), body = JSON.parse(String(init.body)), headers = new Headers(init.headers);
  assert.equal(url.origin, 'https://gateway.invalid'); assert.equal(init.method, 'POST');
  calls.push({ body, headers, path: url.pathname });
  const frames = [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [],
    usage: { input_tokens: 8, output_tokens: 0, cache_read_input_tokens: 1, cache_creation_input_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } }, { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }, { type: 'message_stop' }];
  return new Response(frames.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
};
let missing = 0, pairs = 0, updated = 0, mandatory = 0, oldCalls = 0;
for (const [owner, Adapter] of [['cloudflare-ai-gateway', CloudflareAiGatewayProvider], ['vercel-ai-gateway', VercelAiGatewayProvider]]) {
  const old = read('old', owner), current = read('new', owner), cloud = owner.startsWith('cloudflare');
  const delta = current.filter(row => !old.some(item => isDeepStrictEqual(row, item)));
  assert.equal(delta.length, cloud ? 2 : 27);
  const adapter = new Adapter({ type: owner, apiKey, baseUrl: root });
  for (const model of delta) {
    const prior = old.find(row => row.id === model.id), forced = model.thinkingLevelMap?.off === null;
    if (forced) mandatory++;
    const row = adapter.getPublishedModels().find(row => row.id === model.id);
    if (!row) missing++;
    if (!before) {
      assert.deepEqual([row.name, row.api, row.contextWindow, row.maxOutputTokens, row.capabilities.imageInput, row.capabilities.reasoning],
        [model.name, model.api, model.contextWindow, model.maxTokens, model.input.includes('image'), model.reasoning]);
      assert.deepEqual(getSupportedThinkingLevels(owner, model.id, undefined, adapter), levels(model));
      const prices = model.cost;
      assert.deepEqual(row.pricing, Object.values(prices).some(Boolean) ? { inputPerMillion: prices.input, outputPerMillion: prices.output,
        cacheReadPerMillion: prices.cacheRead, cacheWritePerMillion: prices.cacheWrite } : undefined);
    }
    const baseUrl = cloud ? `${root}/anthropic` : root;
    for (const thinking of forced ? [undefined, 'off', 'high', 'xhigh', 'max'] : ['off', 'high']) {
      const pinned = async (stream, clamp, profile) => {
        const level = thinking && clamp(profile, thinking);
        const answer = await stream({ ...profile, baseUrl }, { messages: [user] }, { apiKey, maxRetries: 0, cacheRetention: 'none',
          ...(thinking === undefined ? {} : { maxTokens: 4096 }), reasoning: level === 'off' ? undefined : level, fetch: globalThis.fetch }).result();
        assert.equal(answer.stopReason, 'stop', answer.errorMessage); return { wire: calls.at(-1), cost: answer.usage.cost.total };
      };
      const previous = prior && await pinned(oldStream, oldClamp, prior); if (prior) oldCalls++;
      const current = await pinned(newStream, newClamp, model);
      if (forced && thinking === 'off') {
        assert.equal(previous.wire.body.thinking.type, 'disabled'); assert.equal(current.wire.body.output_config.effort, 'low'); updated++;
      }
      if (before && (!row || !forced || thinking !== 'off')) continue;
      const result = await adapter.chat([{ ...user, timestamp: new Date(0), id: 'u' }], { model: model.id, thinking, cacheRetention: 'none',
        ...(thinking === undefined ? {} : { maxTokens: 4096 }) });
      const local = calls.at(-1);
      if (before) { assert.equal(local.body.thinking.type, 'disabled'); continue; }
      assert.equal(local.path, current.wire.path); assert.equal(local.headers.get(cloud ? 'cf-aig-authorization' : 'x-api-key'), cloud ? `Bearer ${apiKey}` : apiKey);
      assert.equal(local.headers.get('authorization'), null);
      for (const field of ['model', 'thinking', 'output_config', 'max_tokens']) assert.deepEqual(local.body[field], current.wire.body[field], `${model.id}/${thinking}/${field}`);
      assert.equal(result.usage.totalTokens, 12);
      if (row.pricing) assert(Math.abs(result.usage.costUsd - current.cost) < 1e-12, model.id); else assert.equal(result.usage.costUsd, undefined);
      pairs++;
    }
  }
}
assert.equal(mandatory, 7); assert.equal(updated, 7); assert.equal(missing, before ? 18 : 0); assert.equal(pairs, before ? 0 : 79);
assert.equal(calls.length, oldCalls + 79 + (before ? 5 : pairs));
console.log(JSON.stringify({ oldCalls, mandatory, missing, updated, pairs, calls: calls.length }));
