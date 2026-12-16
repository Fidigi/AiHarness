import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { generateImages as dedicated } from './package/dist/api/openrouter-images.js';
import { generateImages as chat } from './package/dist/api/openrouter-chat-images.js';
import { OpenRouterImagesProvider } from '/app/packages/core/dist/index.js';

const data = JSON.parse(await readFile(new URL('./package/dist/providers/data/openrouter.json', import.meta.url)));
const baseUrl = 'http://127.0.0.1:49123/prefix%2Fowner/v1';
const apiKey = 'synthetic-offline-image-key';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
const url = `data:image/png;base64,${png}`;
const provider = new OpenRouterImagesProvider({ type: 'offline-image-peer', baseUrl, apiKey });
let active;
let requests = 0;
const fetchImage = async (endpoint, init) => {
  assert(active);
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
  active.push({ url: String(endpoint), body: JSON.parse(init.body), session: new Headers(init.headers).get('x-session-id') });
  ++requests;
  return Response.json(active.response);
};
globalThis.fetch = fetchImage;
const counts = {};
for (const [api, generate] of [['openrouter-images', dedicated], ['openrouter-chat-images', chat]]) {
  counts[api] = 0;
  const isDedicated = api === 'openrouter-images';
  for (const model of Object.values(data[api])) {
    const input = [{ type: 'text', text: ' A pixel ' }, ...(model.input.includes('image') ? [{ type: 'image', data: png, mimeType: 'image/png' }] : []), { type: 'text', text: 'Then a square' }];
    const usage = { prompt_tokens: 100, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 30, cache_write_tokens: 10 },
      completion_tokens_details: { reasoning_tokens: 2, image_tokens: 4 }, total_tokens: 109, cost: 0.042, ...(isDedicated ? {} : { is_byok: false }) };
    const response = isDedicated ? { data: [{ b64_json: png, media_type: 'image/png' }], usage }
      : { id: 'oracle-caption', choices: [{ finish_reason: 'stop', message: { content: 'Pixel.', images: [{ image_url: { url } }] } }], usage };
    active = Object.assign([], { response });
    const pi = await generate({ ...model, baseUrl }, { input }, { apiKey, fetch: fetchImage, aspectRatio: '16:9', size: '2K', sessionId: 'private-test-session' });
    const ours = await provider.generateNativeImages({ model: model.id, aspectRatio: '16:9', resolution: '2K',
      input: input.map(p => p.type === 'text' ? p : { type: 'image', data: p.data, mediaType: p.mimeType }) });
    assert.equal(active.length, 2);
    assert.deepEqual(active[0], active[1]);
    assert.equal(active[0].url, `${baseUrl}/${isDedicated ? 'images' : 'chat/completions'}`);
    assert.equal(active[0].session, null);
    assert.equal(pi.stopReason, 'stop'); assert.equal(ours.stopReason, pi.stopReason, model.id);
    assert.equal(ours.api, isDedicated ? 'openrouter-image-endpoint' : 'openrouter-images');
    assert.deepEqual(ours.output, pi.output.map(p => p.type === 'text' ? p : { type: 'image', data: p.data, mediaType: p.mimeType }));
    assert.equal(ours.responseId, pi.responseId);
    assert.deepEqual(ours.usage, { inputTokens: pi.usage.input, outputTokens: pi.usage.output, totalTokens: pi.usage.totalTokens,
      cacheReadTokens: pi.usage.cacheRead, cacheWriteTokens: pi.usage.cacheWrite, reasoningTokens: pi.usage.reasoning, imageOutputTokens: pi.usage.imageOutput, costUsd: pi.usage.cost.total });
    ++counts[api];
  }
}
assert.equal(provider.getSpecializedModels().filter(m => m.api === 'openrouter-image-endpoint').length, 56);
assert.equal(provider.getSpecializedModels().filter(m => m.api === 'openrouter-images').length, 20);
console.log(JSON.stringify({ counts, requests, network: 'none', mismatches: 0 }));
