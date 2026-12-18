import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPromptCacheTtlMs as oldTtl } from '/old/node_modules/@earendil-works/pi-ai/dist/cache-warming.js';
import { getPromptCacheTtlMs, getCacheWarmingDelayMs, isCacheWarmingReplayable, evaluateCacheWarming } from '/reference/node_modules/@earendil-works/pi-ai/dist/cache-warming.js';
import { GitHubCopilotProvider, SessionManager, ExtensionRegistry, streamProviderTurn, getSessionCacheWarmingStatus,
  closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const owner = 'github-copilot', api = 'anthropic-messages', model = 'claude-fable-5.2', key = 'disposable-cache-policy-probe';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`))[api];
const old = catalogue('old'), released = catalogue('new'), rows = Object.values(released);
assert.equal(rows.length, 10);
for (const row of rows) {
  assert.equal(oldTtl(old[`chat:${row.id}`], { cacheRetention: 'short' }), undefined);
  for (const [tier, ttl] of [['short', 300_000], ['long', 3_600_000]]) assert.equal(getPromptCacheTtlMs(row, { cacheRetention: tier }), ttl);
}
const profile = released[`chat:${model}`];
assert.equal(isCacheWarmingReplayable(profile, { reasoning: 'low' }), true);
assert.equal(getCacheWarmingDelayMs(getPromptCacheTtlMs(profile, { cacheRetention: 'short' })), 270_000);
const decision = evaluateCacheWarming(profile, 300_000, 'idle');
assert.equal(decision.economicsAvailable, true);
assert.equal(decision.action, 'warm'); // Catalogue economics only, not a quoted Copilot subscription tariff.
const provider = new GitHubCopilotProvider({ type: owner, model }, async () => ({ version: 1, type: 'oauth', accessToken: key,
  expiresAt: Date.now() + 60_000, subscription: { provider: owner, availableModelIds: [model] } }));
const metadata = provider.getPublishedModels().find(row => row.id === model);
assert.equal(metadata.pricing, undefined);
assert.equal(metadata.promptCache, undefined);
const { rows: archive } = JSON.parse(readFileSync('/app/tests/fixtures/github-copilot-routing-reference.json'));
const events = archive.find(row => row.model === 'claude-fable-5.1' && row.case === 'user').responseEvents;
const posted = [];
globalThis.fetch = async (target, init) => {
  assert.equal(String(target), 'https://api.individual.githubcopilot.com/v1/messages?beta=true');
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key}`);
  posted.push(JSON.parse(String(init.body)));
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
};
const registry = new ExtensionRegistry();
const manager = new SessionManager(), { id } = await manager.create();
try {
  const statuses = [];
  for (const retention of ['short', 'long']) {
    await manager.addMessage(id, { role: 'user', content: `Ordinary ${retention} request` });
    const reply = await streamProviderTurn({ provider, providerName: owner, model, routeReason: 'user', sessionManager: manager, sessionId: id,
      messages: manager.get(id).messages, tools: [], extensionRegistry: registry, cacheWarming: 'idle', cacheRetention: retention, thinking: 'low', maxRetries: 0 });
    assert.equal(reply.content, 'ok');
    const row = posted.at(-1).messages.findLast(item => item.role === 'user');
    assert.deepEqual(row.content.at(-1).cache_control, { type: 'ephemeral', ...(retention === 'long' ? { ttl: '1h' } : {}) });
    statuses.push(getSessionCacheWarmingStatus(manager, id));
  }
  assert.deepEqual(statuses, Array(2).fill({ state: 'inactive', reason: 'cache lifetime unavailable or unsafe replay' }));
  assert.equal(posted.length, 2);
  console.log(JSON.stringify({ releasedProfilesWith5MinuteAnd1HourTtl: rows.length, syntheticPromptTokensForDecision: 300_000,
    pinnedCatalogueDecision: decision.action, nativeOrdinaryRequests: posted.length, nativeWarmingScheduled: 0 }));
} finally { await registry.unloadAll(); await closeProviderNetworkDispatchers(); }
