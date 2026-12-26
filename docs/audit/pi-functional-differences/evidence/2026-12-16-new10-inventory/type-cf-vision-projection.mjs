import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify as typeSafe } from '/reference/package/dist/api/typesafe-system-one.js';
import { classify as workers } from '/reference/package/dist/api/cloudflare-workers-ai-system-one.js';
import { TypesafeProvider, CloudflareWorkersAiProvider, CloudflareWorkersAiMixedProvider } from '/app/packages/core/dist/index.js';

const released = (version, owner) => Object.values(JSON.parse(readFileSync(`/catalogues/${version}/${owner}.json`, 'utf8')))
  .flatMap(Object.values).filter(row => row.type === 'classifier');
const apiKey = 'disposable-system-one-projection', baseUrl = 'https://owner.invalid/prefix%2Ftenant/v1';
const png = { mediaType: 'image/png', data: 'iVBORw0KGgo=' }, jpeg = { mediaType: 'image/jpeg', data: '/9j/' };
const webp = { mediaType: 'image/webp', data: 'UklGRgAAAABXRUJQ' };
const state = { fixture: true }, questions = { yes: { type: 'bool', instructions: 'Approved?', criteria: { true: 'Yes', false: 'No' } } };
let pairs = 0;
try {
  for (const [owner, Adapter, classify, operation, count] of [
    ['typesafe', TypesafeProvider, typeSafe, '/systemone', 1],
    ['cloudflare-workers-ai', CloudflareWorkersAiProvider, workers, '/run', 5],
  ]) {
    const models = released('new', owner);
    assert.deepEqual(released('old', owner), models);
    assert.equal(models.length, count);
    const adapter = new Adapter({ type: owner, apiKey, baseUrl });
    const local = adapter.getSpecializedModels();
    assert.equal(local.length, models.length);
    for (const model of models) {
      const descriptor = local.find(row => row.id === model.id);
      for (const field of ['name', 'api', 'contextWindow']) assert.equal(descriptor[field], model[field]);
      assert.equal(descriptor.imageInput, model.input.includes('image'));
      for (const key of ['input', 'output', 'cacheRead', 'cacheWrite']) assert.equal(descriptor.pricing[`${key}PerMillion`], model.cost[key]);
      for (const images of [[], [png, jpeg], ...(model.compat.imageInput === 'images' ? [[webp]] : [])]) {
        const requests = [];
        globalThis.fetch = async (target, init) => {
          assert.equal(String(target), baseUrl + operation);
          assert.equal(init.method, 'POST');
          const headers = new Headers(init.headers);
          assert.equal(headers.get('authorization'), `Bearer ${apiKey}`);
          assert.equal(headers.get('typesafe-danger-zone-images'), images.length && owner === 'typesafe' ? 'true' : null);
          requests.push(JSON.parse(String(init.body)));
          const result = { answers: { yes: { type: 'noul', noul: 0.8 } }, usage: { input_tokens: 10, output_tokens: 2 } };
          return Response.json(owner === 'typesafe' ? result : { success: true,
            result: model.id.startsWith('typesafe/') ? { state: 'Completed', result } : result,
          });
        };
        const pi = await classify({ ...model, baseUrl }, { state, questions,
          ...(images.length ? { images: images.map(({ mediaType, data }) => ({ type: 'image', data, mimeType: mediaType })) } : {}),
        }, { apiKey, fetch: globalThis.fetch });
        const native = await adapter.classifyNativeQuestions({ model: model.id, state, questions, ...(images.length ? { images } : {}) });
        assert.equal(requests.length, 2);
        assert.deepEqual(requests[0], requests[1]);
        assert.equal(pi.stopReason, 'stop');
        assert.equal(native.stopReason, 'stop');
        assert.deepEqual(native.answers, pi.answers);
        assert.equal(native.usage.inputTokens, pi.usage.input);
        assert.equal(native.usage.outputTokens, pi.usage.output);
        assert.equal(native.usage.totalTokens, pi.usage.totalTokens);
        assert(Math.abs(native.usage.costUsd - pi.usage.cost.total) < 1e-14);
        pairs++;
      }
    }
  }
  const mixed = new CloudflareWorkersAiMixedProvider({ type: 'cloudflare-workers-ai', apiKey, baseUrl });
  assert.equal((await mixed.getAvailableModels()).length, 18);
  assert.equal(mixed.getSpecializedModels().length, 6);
  assert.equal(mixed.getSpecializedModels().filter(row => row.virtual).length, 1);
  assert.equal(pairs, 15);
  console.log(JSON.stringify({ typeSafe: 1, workers: 5, pairs, requests: pairs * 2, mismatches: 0 }));
} finally { await (await import('/app/packages/core/dist/index.js')).closeProviderNetworkDispatchers(); }
