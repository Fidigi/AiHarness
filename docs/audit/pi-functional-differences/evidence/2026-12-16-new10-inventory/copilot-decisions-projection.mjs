import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify as systemOne } from '/reference/package/dist/api/typesafe-system-one.js';
import { classify as decisions } from '/reference/package/dist/api/openai-decisions.js';
import { GitHubCopilotProvider } from '/app/packages/core/dist/index.js';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const profiles = release => Object.values(read(`/catalogues/${release}/github-copilot.json`)).flatMap(Object.values).filter(row => row.type === 'classifier');
const old = profiles('old'), current = profiles('new');
assert.deepEqual(old.map(row => row.id), ['microsoft-decision-1']);
assert.deepEqual(current.map(row => row.id), ['gpt-6-luna-decisions', 'microsoft-decision-1']);
assert.deepEqual(old[0], current[1]);
const fixture = read('/app/tests/fixtures/github-copilot-decisions.json');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=';
const results = [];
for (const tier of ['individual', 'business', 'enterprise']) {
  const accessToken = `tid=disposable;proxy-ep=proxy.${tier}.githubcopilot.com`;
  const origin = `https://api.${tier}.githubcopilot.com`;
  for (const profile of current) {
    const model = profile.id, luna = profile.api === 'openai-decisions';
    const provider = new GitHubCopilotProvider({ type: 'github-copilot', model: 'gpt-5-mini' }, async () => ({ version: 1, type: 'oauth', accessToken,
      refreshToken: 'disposable-grant', expiresAt: Date.now() + 60000,
      subscription: { provider: 'github-copilot', availableModelIds: ['gpt-5-mini'], availableClassifierModelIds: [model, 'not-pinned'] } }));
    assert.deepEqual(await provider.getAvailableModels(), ['gpt-5-mini']);
    const descriptors = provider.getSpecializedModels();
    assert.equal(descriptors.length, 1);
    const [descriptor] = descriptors;
    for (const key of ['id', 'name', 'api', 'provider', 'contextWindow']) assert.equal(descriptor[key], profile[key]);
    assert.equal(descriptor.imageInput, profile.input.includes('image'));
    for (const key of ['input', 'output', 'cacheRead', 'cacheWrite']) assert.equal(descriptor.pricing[`${key}PerMillion`], profile.cost[key]);
    const payload = structuredClone(luna ? fixture.decisions : fixture.systemOne);
    if (tier !== 'individual') payload.usage.input_tokens = tier === 'business' ? 272000 : 272001;
    const values = [];
    globalThis.fetch = async (target, init) => {
      assert.equal(String(target), origin + (luna ? '/v1/decisions' : '/v1/systemone'));
      const headers = new Headers(init.headers);
      assert.equal(init.method, 'POST');
      assert.equal(headers.get('authorization'), `Bearer ${accessToken}`);
      for (const [key, value] of Object.entries(profile.headers)) assert.equal(headers.get(key), value);
      assert.equal(headers.get('x-api-key'), null);
      values.push(JSON.parse(String(init.body)));
      return Response.json(payload);
    };
    const state = { probe: true }, prompt = 'Approved?';
    const pi = await (luna ? decisions : systemOne)({ ...profile, baseUrl: origin + '/v1' }, {
      state, questions: { approved: { type: 'bool', instructions: prompt, criteria: { true: 'true', false: 'false' } } },
      ...(luna ? { images: [{ type: 'image', data: png, mimeType: 'image/png' }] } : {}),
    }, { apiKey: accessToken, fetch: globalThis.fetch });
    const native = await provider.classifyQuestions({ model, state, questions: { approved: { type: 'boolean', prompt } },
      ...(luna ? { images: [{ mediaType: 'image/png', data: png }] } : {}) });
    assert.equal(values.length, 2);
    assert.deepEqual(values[0], values[1]);
    assert.equal(pi.stopReason, 'stop');
    assert.equal(native.answers.approved.probabilities[0].probability, pi.answers.approved.probability);
    for (const [ours, theirs] of Object.entries({ inputTokens: 'input', outputTokens: 'output', cacheReadTokens: 'cacheRead', cacheWriteTokens: 'cacheWrite', totalTokens: 'totalTokens' })) {
      assert.equal(native.usage[ours], pi.usage[theirs]);
    }
    assert(Math.abs(native.usage.costUsd - pi.usage.cost.total) < 1e-14);
    results.push({ tier, model, input: payload.usage.input_tokens, cost: native.usage.costUsd });
  }
}
console.log(JSON.stringify({ results, requests: results.length * 2, mismatches: 0 }, null, 2));
