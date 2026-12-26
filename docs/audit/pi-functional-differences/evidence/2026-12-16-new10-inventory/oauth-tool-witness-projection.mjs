import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EncryptedCredentialStore, ProviderCredentialService, SessionManager, JsonlSessionStore } from '/app/packages/core/dist/index.js';
import { subscriptionToolWitness } from '/app/packages/core/dist/providers/credentials.js';
import { buildProviderToolHistory } from '/app/packages/core/dist/providers/provider-tool-history.js';
import { serializeSessionForExport } from '/app/packages/core/dist/sessions/serialization.js';

const root = await mkdtemp(join(tmpdir(), 'aih-oauth-witness-'));
const token = (account, signature) => 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: account } })).toString('base64url') + '.' + signature;
const fake = [
  { provider: 'openai-codex', api: 'openai-codex-responses', model: 'gpt-6.2-sol',
    subscription: { provider: 'openai-codex', accountId: 'witness-fixture-account' }, accessToken: token('witness-fixture-account', 'YQ') },
  { provider: 'github-copilot', api: 'openai-responses', model: 'gpt-6-luna',
    subscription: { provider: 'github-copilot', availableModelIds: ['gpt-6-luna'] }, accessToken: 'disposable-copilot-token' },
];
let refreshRequests = 0;
try {
  for (const { provider, api, model, subscription, accessToken } of fake) {
    const open = () => new ProviderCredentialService({ store: new EncryptedCredentialStore(join(root, provider + '.enc'), 'disposable-witness-codec') });
    const credential = { accessToken, refreshToken: `disposable-${provider}-refresh`, expiresAt: 160_000, subscription };
    const service = open(); await service.load(); await service.setOAuth(provider, credential);
    const resolver = { env: {}, now: 0, subscriptionProvider: provider };
    const store = new JsonlSessionStore(join(root, `${provider}-sessions`));
    const manager = new SessionManager({ store }), { id } = await manager.create();
    const granted = (await service.resolve(provider, resolver)).credential;
    const first = subscriptionToolWitness(granted, id);
    assert.match(first, /^[a-f0-9]{64}$/u);
    assert.equal(subscriptionToolWitness(structuredClone(granted), id), undefined);
    const tools = [{ name: 'synthetic_tool', description: 'Historical schema', parameters: { type: 'object' } }];
    await manager.addMessage(id, { role: 'user', content: 'First' });
    await manager.recordSessionLoadout(id, { provider, model, tools, systemPrompt: '', thinking: null, toolReplayWitness: first });
    await manager.addMessage(id, { role: 'assistant', content: 'Observed', provider, model, api });
    const cold = new SessionManager({ store }); await cold.loadFromStore(id);
    const reader = open(); await reader.load();
    assert.equal(subscriptionToolWitness((await reader.resolve(provider, resolver)).credential, id), first);
    assert(!JSON.stringify(serializeSessionForExport(cold.get(id), { includeOpaqueContinuations: true })).includes(first));
    const fetcher = async url => {
      refreshRequests++;
      if (provider === 'openai-codex') {
        assert.equal(String(url), 'https://auth.openai.com/oauth/token');
        return Response.json({ access_token: token('witness-fixture-account', 'Yg'), refresh_token: 'disposable-rotated-token', expires_in: 3600 });
      }
      if (String(url) === 'https://api.github.com/copilot_internal/v2/token') return Response.json({ token: 'tid=fixture;proxy-ep=proxy.business.githubcopilot.com', expires_at: 3000 });
      assert.equal(String(url), 'https://api.business.githubcopilot.com/models');
      return Response.json({ data: [{ id: model, model_picker_enabled: true }] });
    };
    const after = await reader.resolve(provider, { ...resolver, now: 200_000, fetcher });
    assert.equal(subscriptionToolWitness(after.credential, id), first);
    const path = await cold.getActiveBranchEntries(id);
    const messages = cold.getEffectiveContext(id).filter(entry => entry.type === 'message').map(entry => ({ ...entry, timestamp: new Date(entry.timestamp) }));
    const project = witness => buildProviderToolHistory(provider, model, messages, path, [], api, { witness });
    assert.deepEqual(project(first).initial, tools);
    await reader.delete(provider);
    const publish = await reader.prepareOAuthLogin(provider); await publish(credential);
    const next = subscriptionToolWitness((await reader.resolve(provider, resolver)).credential, id);
    assert.notEqual(next, first);
    assert.deepEqual(project(next), { current: [], initial: [], updates: [] });
    assert.deepEqual(project(undefined), project(next));
  }
  assert.equal(refreshRequests, 3);
  console.log(JSON.stringify({ issuers: 2, encryptedReloads: 2, syntheticRefreshRequests: refreshRequests, misplacedHistoricalDeclarations: 0, inferenceRequests: 0 }));
} finally { await rm(root, { recursive: true, force: true }); }
