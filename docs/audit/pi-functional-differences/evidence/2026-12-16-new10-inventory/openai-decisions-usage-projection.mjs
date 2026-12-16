import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify } from '/reference/package/dist/api/openai-decisions.js';
import { OpenAiDecisionsProvider, OPENAI_DECISIONS_MODEL } from '/app/packages/core/dist/index.js';

const modelFrom = release => Object.values(JSON.parse(readFileSync(`/catalogues/${release}/openai.json`, 'utf8')))
  .flatMap(Object.values).find(row => row.type === 'classifier' && row.id === 'gpt-6-luna');
const old = modelFrom('old'), pinned = modelFrom('new');
assert.equal(old.cost.cacheRead, 0);
assert.equal(old.cost.cacheWrite, 0);
const { id: model } = pinned;
const apiKey = 'disposable-decisions-usage-reference';
const provider = new OpenAiDecisionsProvider({ type: 'openai', apiKey });
for (const [actual, released] of [[OPENAI_DECISIONS_MODEL.pricing, pinned.cost], [OPENAI_DECISIONS_MODEL.pricingTiers[0], pinned.cost.tiers[0]]]) {
  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite']) assert.equal(actual[`${key}PerMillion`], released[key]);
}
const state = { probe: true }, questions = { yes: { type: 'bool', instructions: 'Approved?', criteria: { true: 'Yes', false: 'No' } } };
let pairs = 0;
for (const gross of [272000, 272001]) for (const refused of [false, true]) {
  const requests = [];
  globalThis.fetch = async (target, init) => {
    assert.equal(String(target), 'https://api.openai.com/v1/decisions');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
    requests.push(JSON.parse(String(init.body)));
    return Response.json({ answers: refused ? [] : [{ name: 'yes', type: 'predicate', probability: 0.75 }],
      usage: { input_tokens: gross, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } },
    });
  };
  const source = await classify(pinned, { state, questions }, { apiKey, fetch: globalThis.fetch });
  const native = await provider.classifyNativeQuestions({ model, state, questions });
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(native.stopReason, source.stopReason);
  assert.deepEqual(native.answers, source.answers);
  for (const [ours, theirs] of Object.entries({ inputTokens: 'input', outputTokens: 'output', cacheReadTokens: 'cacheRead', cacheWriteTokens: 'cacheWrite', totalTokens: 'totalTokens' })) assert.equal(native.usage[ours], source.usage[theirs]);
  assert(Math.abs(native.usage.costUsd - source.usage.cost.total) < 1e-14);
  pairs++;
}
console.log(JSON.stringify({ pairs, requests: 2 * pairs, mismatches: 0 }));
