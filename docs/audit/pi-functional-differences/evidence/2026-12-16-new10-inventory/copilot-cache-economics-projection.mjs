import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateCacheWarming, getCacheWarmingDelayMs, getCacheWarmingRequestOptions, isCacheWarmingReplayable } from '/reference/node_modules/@earendil-works/pi-ai/dist/cache-warming.js';
import { EncryptedCredentialStore, GitHubCopilotProvider, ProviderCredentialService } from '/app/packages/core/dist/index.js';
import { evaluateCacheWarming as nativeDecision, getCacheWarmingDelayMs as nativeDelay } from '/app/packages/core/dist/providers/cache-warmer.js';
import { copilotCacheWarmAttempt, stageCopilotCacheWarm } from '/app/packages/core/dist/providers/copilot-cache-warming.js';
import { githubCopilotModel, githubCopilotRoute } from '/app/packages/core/dist/providers/github-copilot.js';

const owner = 'github-copilot', token = 'disposable-cache-economics-witness', root = await mkdtemp(join(tmpdir(), 'aih-cache-economics-'));
const rows = Object.values(JSON.parse(readFileSync('/catalogues/new/github-copilot.json'))['anthropic-messages']);
assert.equal(rows.length, 10);
let decisions = 0, admissions = 0;
try {
  const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(join(root, 'enc'), 'synthetic-economics-master') });
  await credentials.load(); await credentials.setOAuth(owner, { version: 1, type: 'oauth', accessToken: token,
    refreshToken: 'disposable-economics-grant', expiresAt: Date.now() + 3_600_000, subscription: { provider: owner, availableModelIds: rows.map(row => row.id) } });
  const credential = (await credentials.resolve(owner, { env: {}, subscriptionProvider: owner })).credential;
  for (const row of rows) {
    const profile = githubCopilotModel(row.id), { url } = githubCopilotRoute(credential, row.id);
    assert.deepEqual(profile.cost, row.cost);
    const provider = new GitHubCopilotProvider({ type: owner, model: row.id }, async () => credential);
    for (const thinking of ['off', 'low']) {
      let plan;
      const options = { model: row.id, thinking }, headers = { authorization: `Bearer ${token}` };
      const payload = { model: row.id, stream: true, messages: [{ role: 'user', content: [{ type: 'text', text: 'synthetic prefix', cache_control: { type: 'ephemeral' } }] }] };
      stageCopilotCacheWarm(provider, 'synthetic-native-session', profile, options, () => true, value => { plan = value; });
      const request = copilotCacheWarmAttempt(provider, options, credential, url, row.id);
      request?.check({ body: JSON.stringify({ ...payload, max_tokens: 64 }) }, headers);
      assert.equal(!!plan, isCacheWarmingReplayable(row, { reasoning: thinking === 'off' ? undefined : thinking }), row.id);
      if (!plan) continue;
      const signal = new AbortController().signal;
      const pinned = getCacheWarmingRequestOptions({ model: row.id, thinking }, signal);
      assert.equal(pinned.maxTokens, 1); assert.equal(pinned.maxRetries, 0); assert.equal(pinned.disableContinuation, true);
      const replay = { ...options, maxTokens: pinned.maxTokens, maxRetries: pinned.maxRetries, signal };
      plan.bindReplay(replay, () => true);
      copilotCacheWarmAttempt(provider, replay, credential, url, row.id).check({ body: JSON.stringify({ ...payload, max_tokens: replay.maxTokens }) }, headers);
      admissions++;
      for (const phase of ['streaming', 'idle']) for (const tokens of [0, 8, 100_000, 100_001, 300_000]) {
        const expected = evaluateCacheWarming(row, tokens, phase), actual = nativeDecision(tokens, plan.rates(tokens), phase);
        for (const key of ['phase', 'continuationProbability', 'economicsAvailable', 'action']) assert.equal(actual[key], expected[key], `${row.id}/${tokens}/${phase}/${key}`);
        for (const key of ['warmCost', 'missCost', 'expectedSavings']) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-12, `${row.id}/${tokens}/${phase}/${key}`);
        decisions++;
      }
    }
  }
  for (const ttl of [300_000, 3_600_000]) assert.equal(nativeDelay(ttl), getCacheWarmingDelayMs(ttl));
  assert.equal(decisions, 190);
  console.log(JSON.stringify({ releasedProfiles: rows.length, decisions, admittedReplayControls: admissions, networkRequests: 0 }));
} finally { await rm(root, { force: true, recursive: true }); }
