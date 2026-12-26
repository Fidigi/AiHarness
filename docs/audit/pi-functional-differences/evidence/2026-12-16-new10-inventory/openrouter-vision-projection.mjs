import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify } from '/reference/package/dist/api/typesafe-system-one.js';
import { OpenRouterClassifiersProvider, OpenRouterProvider, SpecializedModels, OPENROUTER_CLASSIFIER_MODELS } from '/app/packages/core/dist/index.js';

const released = version => Object.values(JSON.parse(readFileSync(`/catalogues/${version}/openrouter.json`, 'utf8')))
  .flatMap(Object.values).filter(row => row.type === 'classifier');
const old = released('old'), current = released('new');
assert.equal(old.length, 44);
assert.equal(current.length, 48);
const added = current.filter(row => !old.some(entry => entry.id === row.id));
const removed = old.filter(row => !current.some(entry => entry.id === row.id));
assert.equal(added.length, 6);
assert.deepEqual(removed.map(row => row.id), ['liquid/d1', 'liquid/d1.1']);
const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=';
const apiKey = 'disposable-openrouter-classifier', baseUrl = 'https://owner.invalid/prefix%2Ftenant/v1';
const adapter = new OpenRouterClassifiersProvider({ type: 'openrouter', apiKey, baseUrl });
const mixed = new OpenRouterProvider({ type: 'openrouter', apiKey, baseUrl });
const sdk = new SpecializedModels(mixed), catalogue = sdk.getAvailableOfType('classifier');
assert.equal(mixed.getSpecializedModels().length, 98);
assert.equal(sdk.getAvailableOfType('image').length, 76);
assert.equal(catalogue.length, 54);
assert.equal(OPENROUTER_CLASSIFIER_MODELS.length, 53);
assert.equal(OPENROUTER_CLASSIFIER_MODELS.filter(row => row.imageInput).length, 36);
const chats = await mixed.getAvailableModels();
const state = { fixture: true }, questions = { yes: { type: 'bool', instructions: 'Approved?', criteria: { true: 'Yes', false: 'No' } } };
let pairs = 0;
for (const model of current) {
  const row = OPENROUTER_CLASSIFIER_MODELS.find(row => row.id === model.id);
  assert.deepEqual(row.declaredInput, model.input);
  assert.equal(row.imageInput, model.input.includes('image'));
  for (const key of ['name', 'api', 'contextWindow']) assert.equal(row[key], model[key]);
  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite']) assert.equal(row.declaredPricing[`${key}PerMillion`], model.cost[key]);
  assert.equal(catalogue.find(descriptor => descriptor.id === model.id)?.imageInput === true, row.imageInput);
  assert(!chats.includes(model.id));
  for (const images of row.imageInput ? [false, true] : [false]) {
    const requests = [];
    globalThis.fetch = async (target, init) => {
      assert.equal(String(target), baseUrl + '/systemone');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), `Bearer ${apiKey}`);
      assert.equal(headers.get('typesafe-danger-zone-images'), null);
      assert.equal(init.method, 'POST');
      requests.push(JSON.parse(String(init.body)));
      return Response.json({ id: 'gen-disposable-classifier', answers: { yes: { type: 'noul', noul: 0.8 } },
        usage: { input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } },
      });
    };
    const pi = await classify({ ...model, baseUrl }, { state, questions,
      ...(images ? { images: [{ type: 'image', data, mimeType: 'image/png' }] } : {}),
    }, { apiKey, fetch: globalThis.fetch });
    const native = await adapter.classifyNativeQuestions({ model: model.id, state, questions,
      ...(images ? { images: [{ data, mediaType: 'image/png' }] } : {}),
    });
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0], requests[1]);
    assert.equal(native.stopReason, 'stop');
    assert.equal(native.responseId, pi.responseId);
    assert.deepEqual(native.answers, pi.answers);
    for (const [ours, theirs] of Object.entries({ inputTokens: 'input', outputTokens: 'output', cacheReadTokens: 'cacheRead', cacheWriteTokens: 'cacheWrite', totalTokens: 'totalTokens' })) assert.equal(native.usage[ours], pi.usage[theirs]);
    if (row.pricing) assert(Math.abs(native.usage.costUsd - pi.usage.cost.total) < 1e-14);
    else assert.equal(native.usage.costUsd, undefined);
    pairs++;
  }
}
assert.equal(pairs, 84);
console.log(JSON.stringify({ old: old.length, released: current.length, added: added.map(row => row.id), removed: removed.map(row => row.id), pairs, requests: pairs * 2, mismatches: 0 }));
