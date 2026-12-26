import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as newStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as newContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { GitHubCopilotProvider, SessionManager, JsonlSessionStore, ExtensionRegistry, streamProviderTurn, closeProviderNetworkDispatchers,
  EncryptedCredentialStore, ProviderCredentialService } from '/app/packages/core/dist/index.js';

const api = 'anthropic-messages', provider = 'github-copilot', apiKey = 'disposable-copilot-messages-tools';
const owned = process.argv.includes('--owned');
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`))[api];
const before = catalogue('old'), released = Object.values(catalogue('new')).filter(row => row.compat.supportsMidConvoToolChanges);
assert.equal(released.length, 7);
assert(released.every(row => before[`chat:${row.id}`].compat.supportsMidConvoToolChanges !== true));
const oldTool = { name: 'retired_echo', description: 'SYNTHETIC_OLD_SCHEMA', parameters: { type: 'object', properties: { x: { type: 'string' } } } };
const newTool = { name: 'current_echo', description: 'Synthetic current declaration', parameters: { type: 'object', properties: { y: { type: 'number' } } } };
const user = content => ({ role: 'user', content, timestamp: 0 });
const { rows } = JSON.parse(readFileSync('/app/tests/fixtures/github-copilot-routing-reference.json'));
const events = rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user').responseEvents;
const posted = [], peer = async (target, init) => {
  assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/v1/messages?beta=true');
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
  posted.push({ body: JSON.parse(String(init.body)), beta: new Headers(init.headers).get('anthropic-beta') });
  return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
};
const root = await mkdtemp(join(tmpdir(), 'aih-owned-messages-history-')), extensionRegistry = new ExtensionRegistry();
const oracle = new Map();
try {
  for (const profile of released) {
    const transcript = [ { role: 'system', content: '', toolsAdded: [oldTool], timestamp: 0 }, user('Initial'),
      { role: 'assistant', content: [{ type: 'text', text: 'ok' }], timestamp: 0, model: profile.id, api, provider, stopReason: 'stop' },
      { role: 'system', content: '', toolsAdded: [newTool], toolsRemoved: [oldTool], timestamp: 0 }, user('Next') ];
    const opts = { apiKey, fetch: peer, cacheRetention: 'none', maxRetries: 0 };
    for (const [stream, normalize, selected] of [[oldStream, oldContext, before[`chat:${profile.id}`]], [newStream, newContext, profile]]) {
      const answer = await stream(selected, normalize({ messages: transcript }), opts).result();
      assert.equal(answer.stopReason, 'stop', answer.errorMessage);
    }
    const [old, pinned] = posted.slice(-2);
    assert.deepEqual(old.body.tools.map(tool => tool.name), [newTool.name]);
    assert.deepEqual(pinned.body.tools.map(tool => tool.name), [oldTool.name, '__pi_deferred_placeholder__']);
    assert.equal(pinned.body.tools[1].defer_loading, true);
    assert(pinned.beta.split(',').includes('inline-tools-2026-09-15'));
    const updates = pinned.body.messages.filter(item => item.role === 'system').flatMap(item => item.content);
    assert.deepEqual(updates.map(item => item.type), ['tool_removal', 'tool_addition']);
    assert.equal(updates[0].tool.name, oldTool.name);
    assert.equal(updates[1].tool.definition.name, newTool.name);
    oracle.set(profile.id, { initial: pinned.body.tools, updates });
  }
  globalThis.fetch = peer;
  const open = () => new ProviderCredentialService({ store: new EncryptedCredentialStore(join(root, 'credentials.enc'), 'synthetic-messages-history-master') });
  const nativeModels = owned ? released.map(row => row.id) : ['claude-fable-5.2'];
  let credentials = open(); await credentials.load(); await credentials.setOAuth(provider, { accessToken: apiKey, refreshToken: 'disposable-messages-history-grant',
    expiresAt: Date.now() + 60 * 60_000, subscription: { provider, availableModelIds: nativeModels } });
  for (const model of nativeModels) {
    const native = new GitHubCopilotProvider({ type: provider, model }, async signal => (await credentials.resolve(provider, { env: {}, subscriptionProvider: provider, signal }))?.credential);
    const manager = () => new SessionManager({ store: new JsonlSessionStore(join(root, 'sessions')) });
    let sessionManager = manager(); const { id } = await sessionManager.create({ cwd: root, model });
    const send = async (content, tool) => {
      await sessionManager.addMessage(id, { role: 'user', content });
      const reply = await streamProviderTurn({ provider: native, providerName: provider, model, routeReason: 'user', sessionManager, sessionId: id,
        messages: sessionManager.get(id).messages, tools: [tool], extensionRegistry, cacheWarming: 'off', cacheRetention: 'none', maxRetries: 0 });
      assert.equal(reply.content, 'ok');
      await sessionManager.addMessage(id, { role: 'assistant', content: reply.content, blocks: reply.blocks, provider, model, api });
    };
    await send('Initial', oldTool);
    sessionManager = manager(); await sessionManager.loadFromStore(id); credentials = open(); await credentials.load();
    await send('Next', newTool);
    const [first, cold] = posted.slice(-2);
    assert.deepEqual(first.body.tools.map(tool => tool.name), [oldTool.name]);
    if (!owned) {
      assert.deepEqual(cold.body.tools.map(tool => tool.name), [newTool.name]);
      assert(!JSON.stringify(cold.body).includes(oldTool.description));
      assert(!JSON.stringify(cold.body).includes('tool_addition'));
      assert(!JSON.stringify(cold.body).includes('tool_removal'));
      continue;
    }
    const pinned = oracle.get(model), updates = cold.body.messages.filter(item => item.role === 'system').flatMap(item => item.content);
    assert(cold.beta.split(',').includes('inline-tools-2026-09-15'));
    assert.deepEqual(cold.body.tools, [pinned.initial[0], { ...pinned.initial[1], name: '__aih_deferred_placeholder__' }]);
    assert.deepEqual(updates, pinned.updates);
    assert.match(sessionManager.getSessionLoadout(id).toolReplayWitness, /^[a-f0-9]{64}$/u);
  }
  console.log(JSON.stringify({ pinnedModelPairs: released.length, nativeRequests: nativeModels.length * 2, totalIntercepted: posted.length,
    nativeColdReplaysOfRetiredSchema: owned ? nativeModels.length : 0 }));
} finally { await extensionRegistry.unloadAll(); await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
