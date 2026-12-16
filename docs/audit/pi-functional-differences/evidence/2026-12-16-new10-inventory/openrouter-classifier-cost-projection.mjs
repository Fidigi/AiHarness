import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify } from '/reference/package/dist/api/typesafe-system-one.js';
import { OpenRouterClassifiersProvider } from '/app/packages/core/dist/index.js';

const model = '~typesafe/jev-latest', apiKey = 'disposable-openrouter-oracle';
const baseUrl = 'https://owner.invalid/proxy%2Ftenant/v1';
const pinned = Object.values(JSON.parse(readFileSync('/catalogues/new/openrouter.json', 'utf8'))).flatMap(Object.values)
  .find(row => row.type === 'classifier' && row.id === model);
assert.equal(pinned.cost.input, 0.042);
const provider = new OpenRouterClassifiersProvider({ type: 'operator', apiKey, baseUrl });
const state = { probe: true }, questions = { yes: { type: 'bool', instructions: 'Approved?', criteria: { true: 'Yes', false: 'No' } } };
const cases = [
  { cost: 0.004, is_byok: false }, { cost: 0, is_byok: false },
  { cost: 0.004, is_byok: true, cost_details: { upstream_inference_cost: 0.006 } },
  { cost: 0.004, is_byok: true, cost_details: { upstream_inference_cost: null, upstream_inference_prompt_cost: 0.001, upstream_inference_completions_cost: 0.002 } },
  { cost: 0.004, is_byok: true, cost_details: { upstream_inference_cost: -1 } }, { cost: 0.004 },
];
let pairs = 0;
for (const charge of cases) for (const invalid of [false, true]) {
  const requests = [];
  globalThis.fetch = async (target, init) => {
    assert.equal(String(target), baseUrl + '/systemone');
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
    assert.equal(init.method, 'POST');
    requests.push(JSON.parse(String(init.body)));
    return Response.json({ id: 'gen-disposable-usage', answers: invalid ? {} : { yes: { type: 'noul', noul: 0.75 } },
      usage: { input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 }, ...charge },
    });
  };
  const source = await classify({ ...pinned, baseUrl }, { state, questions }, { apiKey, fetch: globalThis.fetch });
  const native = await provider.classifyNativeQuestions({ model, state, questions });
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(native.stopReason, source.stopReason);
  assert.equal(native.responseId, source.responseId);
  assert.deepEqual(native.answers, source.answers);
  for (const [ours, theirs] of Object.entries({ inputTokens: 'input', outputTokens: 'output', cacheReadTokens: 'cacheRead', cacheWriteTokens: 'cacheWrite', totalTokens: 'totalTokens' })) assert.equal(native.usage[ours], source.usage[theirs]);
  assert(Math.abs(native.usage.costUsd - source.usage.cost.total) < 1e-14);
  pairs++;
}
console.log(JSON.stringify({ pairs, requests: 2 * pairs, mismatches: 0 }));
