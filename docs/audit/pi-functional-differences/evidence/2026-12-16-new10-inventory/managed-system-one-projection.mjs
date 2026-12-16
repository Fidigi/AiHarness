import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify } from '/reference/package/dist/api/typesafe-system-one.js';
import { BasetenProvider, OpenCodeGoProvider, OpenCodeProvider } from '/app/packages/core/dist/index.js';

const profiles = (release, provider) => Object.values(JSON.parse(readFileSync(`/catalogues/${release}/${provider}.json`, 'utf8')))
  .flatMap(Object.values).filter(row => row.type === 'classifier');
const shapes = [
  ['opencode', OpenCodeProvider, 2, 5, 'https://opencode.ai/inference/systemone/v1/systemone'],
  ['opencode-go', OpenCodeGoProvider, 0, 3, 'https://opencode.ai/inference/go/systemone/v1/systemone'],
  ['baseten', BasetenProvider, 0, 5, 'https://inference.baseten.co/v1/systemone'],
];
const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=';
const apiKey = 'disposable-managed-classifiers';
let pairs = 0;
for (const [provider, Adapter, oldCount, newCount, url] of shapes) {
  const old = profiles('old', provider), current = profiles('new', provider);
  assert.equal(old.length, oldCount);
  assert.equal(current.length, newCount);
  const adapter = new Adapter({ type: provider, apiKey });
  const descriptors = adapter.getSpecializedModels().filter(row => !row.virtual);
  assert.deepEqual(descriptors.map(row => row.id), current.map(row => row.id));
  const chats = await adapter.getAvailableModels();
  for (const [index, original] of current.entries()) {
    const descriptor = descriptors[index];
    const model = original.id, hasPrice = ['input', 'output', 'cacheRead', 'cacheWrite'].some(key => original.cost[key] !== 0);
    assert(!chats.includes(model));
    assert.equal(original.baseUrl + '/systemone', url);
    for (const key of ['id', 'type', 'name', 'provider', 'api', 'contextWindow']) assert.equal(descriptor[key], original[key]);
    assert.equal(descriptor.imageInput, original.input.includes('image'));
    if (hasPrice) for (const key of ['input', 'output', 'cacheRead', 'cacheWrite']) assert.equal(descriptor.pricing[`${key}PerMillion`], original.cost[key]);
    else assert.equal(descriptor.pricing, undefined);
    const prompt = 'Approved?', state = ['probe', 42];
    for (const images of [false, true]) {
      const requests = [];
      globalThis.fetch = async (target, init) => {
        const headers = new Headers(init.headers);
        assert.equal(String(target), url);
        assert.equal(init.method, 'POST');
        assert.equal(headers.get('authorization'), `Bearer ${apiKey}`);
        for (const key of ['typesafe-danger-zone-images', 'x-opencode-session', 'x-session-affinity']) assert.equal(headers.get(key), null);
        requests.push(JSON.parse(String(init.body)));
        return Response.json({ answers: { yes: { type: 'noul', noul: 0.75 } }, usage: {
          input_tokens: images ? 272001 : 272000, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 },
        } });
      };
      const upstream = await classify(original, { state,
        questions: { yes: { type: 'bool', instructions: prompt, criteria: { true: 'true', false: 'false' } } },
        ...(images ? { images: [{ type: 'image', data, mimeType: 'image/png' }] } : {}),
      }, { apiKey, fetch: globalThis.fetch });
      const native = await adapter.classifyQuestions({ model, state, questions: { yes: { type: 'boolean', prompt } },
        ...(images ? { images: [{ data, mediaType: 'image/png' }] } : {}) });
      assert.equal(requests.length, 2);
      assert.deepEqual(requests[0], requests[1]);
      assert.equal(upstream.stopReason, 'stop');
      assert.equal(upstream.answers.yes.probability, native.answers.yes.probabilities[0].probability);
      for (const [ours, theirs] of Object.entries({ inputTokens: 'input', outputTokens: 'output', cacheReadTokens: 'cacheRead', cacheWriteTokens: 'cacheWrite', totalTokens: 'totalTokens' })) assert.equal(native.usage[ours], upstream.usage[theirs]);
      if (hasPrice) assert(Math.abs(native.usage.costUsd - upstream.usage.cost.total) < 1e-14);
      else assert.equal(native.usage.costUsd, undefined);
      pairs++;
    }
  }
}
console.log(JSON.stringify({ descriptors: 13, pairs, requests: pairs * 2, mismatches: 0 }));
