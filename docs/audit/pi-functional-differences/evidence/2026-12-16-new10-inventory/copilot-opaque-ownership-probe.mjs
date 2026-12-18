import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as newStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as newContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { EncryptedCredentialStore, ExtensionRegistry, GitHubCopilotProvider, JsonlSessionStore, ProviderCredentialService, SessionManager,
  closeProviderNetworkDispatchers, serializeSessionForExport } from '/app/packages/core/dist/index.js';
import { streamProviderTurn } from '/app/packages/core/dist/agent/provider-turn.js';
import { runToolLoop } from '/app/packages/core/dist/agent/tool-loop.js';
import { projectAssistantReplay } from '/app/packages/core/dist/providers/message-replay.js';

const provider = 'github-copilot', api = 'openai-completions', model = 'gemini-4-neon';
const endpoint = 'https://api.individual.githubcopilot.com/chat/completions';
const peerToken = owner => `disposable-copilot-opaque-${owner}`;
const profiles = pin => JSON.parse(readFileSync(`/catalogues/${pin}/github-copilot.json`, 'utf8'))[api][`chat:${model}`];
const root = await mkdtemp(join(tmpdir(), 'aih-copilot-opaque-probe-'));
const before = 'synthetic-opaque-first', latest = 'synthetic-opaque-latest';
const user = text => ({ role: 'user', content: text, timestamp: 0 });
const owned = process.argv.includes('--owned');
let calls = 0, ownedMatches = 0;
try {
  for (const withText of [false, true]) {
    const requests = [];
    const delta = (fields, finish_reason = null) => ({ choices: [{ index: 0, delta: fields, finish_reason }] });
    const events = [delta({ reasoning_opaque: before, ...(withText ? { reasoning_text: 'Visible ' } : {}) }),
      delta({ reasoning_opaque: latest, ...(withText ? { reasoning_text: 'thought' } : {}) }), delta({ content: 'ok' }, 'stop'),
      { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } }];
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), endpoint);
      const token = new Headers(init.headers).get('authorization');
      assert([peerToken('a'), peerToken('b')].some(key => token === `Bearer ${key}`));
      requests.push({ token, request: JSON.parse(String(init.body)) }); calls++;
      return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    const initial = user('Initial'), continuation = user('Next');
    const old = oldStream.bind(undefined, profiles('old')), current = newStream.bind(undefined, profiles('new'));
    const options = owner => ({ apiKey: peerToken(owner), fetch: peer, cacheRetention: 'none', maxRetries: 0 });
    const firstOld = await old(oldContext({ messages: [initial] }), options('a')).result();
    assert.equal(firstOld.stopReason, 'stop', firstOld.errorMessage);
    assert(!JSON.stringify(firstOld.content).includes(latest));
    const continuedOld = await old(oldContext({ messages: [initial, firstOld, continuation] }), options('a')).result();
    assert.equal(continuedOld.stopReason, 'stop', continuedOld.errorMessage);
    assert(!JSON.stringify(requests.at(-1).request).includes(latest));

    const firstNew = await current(newContext({ messages: [initial] }), options('a')).result();
    assert.equal(firstNew.stopReason, 'stop', firstNew.errorMessage);
    const thought = firstNew.content.find(item => item.type === 'thinking');
    assert.equal(thought?.thinking, withText ? 'Visible thought' : '');
    assert.deepEqual(JSON.parse(thought.thinkingSignature), { ...(withText ? { field: 'reasoning_text' } : {}), reasoning_opaque: latest });
    // Cold value roundtrip in the Pi SDK only; no Pi journal is passed to the native adapter.
    const reloadedPiReply = JSON.parse(JSON.stringify(firstNew));
    for (const next of ['a', 'b']) {
      const continued = await current(newContext({ messages: [initial, reloadedPiReply, continuation] }), options(next)).result();
      assert.equal(continued.stopReason, 'stop', continued.errorMessage);
      const { token, request } = requests.at(-1);
      assert.equal(token, `Bearer ${peerToken(next)}`);
      assert.deepEqual(request.messages.find(item => item.role === 'assistant'), { role: 'assistant', content: 'ok',
        ...(withText ? { reasoning_text: 'Visible thought' } : {}), reasoning_opaque: latest });
    }

    const dir = join(root, withText ? 'text' : 'textless');
    const store = new JsonlSessionStore(join(dir, 'sessions'));
    const open = () => new ProviderCredentialService({ store: new EncryptedCredentialStore(join(dir, 'credentials.enc'), 'synthetic-opaque-probe-master') });
    let credentials = open(); await credentials.load();
    const publish = owner => credentials.setOAuth(provider, { accessToken: peerToken(owner), refreshToken: `disposable-grant-${owner}`, expiresAt: Date.now() + 3_600_000,
      subscription: { provider, availableModelIds: [model] } });
    await publish('a');
    const native = new GitHubCopilotProvider({ type: provider, model }, async signal => (await credentials.resolve(provider, { env: {}, subscriptionProvider: provider, signal })).credential);
    const manager = new SessionManager({ store }), { id } = await manager.create();
    const messages = source => source.getEffectiveContext(id).flatMap(entry => entry.type === 'message' ? [{ ...entry, timestamp: new Date(entry.timestamp) }] : []);
    await manager.addMessage(id, { role: 'user', content: initial.content });
    const reply = await native.chat(messages(manager));
    assert.equal(reply.content, 'ok');
    assert(!JSON.stringify(reply.blocks).includes(latest));
    await manager.addMessage(id, { role: 'assistant', content: reply.content, blocks: reply.blocks, provider: reply.provider, api: reply.api, model: reply.model });
    assert(!((await readFile(store.getSessionFilePath(id), 'utf8')).includes(latest)));
    const cold = new SessionManager({ store }); await cold.loadFromStore(id); credentials = open(); await credentials.load();
    await cold.addMessage(id, { role: 'user', content: continuation.content });
    for (const next of ['a', 'b']) {
      if (next === 'b') await publish('b');
      assert.equal((await native.chat(messages(cold))).content, 'ok');
      const { token, request } = requests.at(-1);
      assert.equal(token, `Bearer ${peerToken(next)}`);
      assert(!JSON.stringify(request).includes('reasoning_opaque'));
      assert.equal(request.messages.find(item => item.role === 'assistant').reasoning_text, withText ? 'Visible thought' : undefined);
    }
    assert.equal(requests.length, 8);
    if (!owned) continue;

    const registry = new ExtensionRegistry();
    const { id: ownedId } = await cold.create();
    const dispatch = async (manager, content) => {
      await manager.addMessage(ownedId, { role: 'user', content });
      assert.equal(await runToolLoop({ sessionId: ownedId, sessionManager: manager, extensionRegistry: registry, tools: [],
        toolContext: { sessionManager: manager, currentSessionId: ownedId, notify() {} },
        streamTurn: messages => streamProviderTurn({ provider: native, providerName: provider, model, routeReason: 'user',
          sessionId: ownedId, sessionManager: manager, messages, tools: [], extensionRegistry: registry, maxRetries: 0, cacheWarming: 'off' }) }), 'ok');
    };
    await publish('a');
    await dispatch(cold, initial.content);
    const saved = await readFile(store.getSessionFilePath(ownedId), 'utf8');
    const capsule = saved.trim().split('\n').map(line => JSON.parse(line)).find(item => item.role === 'assistant').copilotOpaqueReplay;
    assert.match(capsule, /^[A-Za-z0-9_-]+$/u);
    assert(!saved.includes(latest));
    const reopened = new SessionManager({ store }); await reopened.loadFromStore(ownedId); credentials = open(); await credentials.load();
    await dispatch(reopened, continuation.content);
    const pi = requests[3].request.messages.find(item => item.role === 'assistant');
    const actual = requests.at(-1).request.messages.find(item => item.role === 'assistant');
    assert.deepEqual(actual, pi); ownedMatches++;
    const portable = serializeSessionForExport(reopened.get(ownedId), { includeOpaqueContinuations: true });
    assert(!JSON.stringify(portable).includes(latest)); assert(!JSON.stringify(portable).includes(capsule));
    await publish('b');
    await dispatch(reopened, continuation.content);
    assert.equal(requests.at(-1).token, `Bearer ${peerToken('b')}`);
    assert(requests.at(-1).request.messages.every(item => !Object.hasOwn(item, 'reasoning_opaque')));
    assert.equal(requests.length, 11);
  }
  // Same-provider projection does not authenticate a local grant. This synthetic
  // marker is never journaled or sent; it is not Pi's signature format.
  const localCandidate = { id: 'candidate', role: 'assistant', provider, api, model, content: 'ok', timestamp: new Date(0),
    blocks: [{ type: 'reasoning', text: '', thinkingSignature: 'synthetic-private-marker' }] };
  assert.equal(projectAssistantReplay(localCandidate, provider, model, api), localCandidate);
  assert(!JSON.stringify(projectAssistantReplay(localCandidate, 'unrelated', model, api)).includes('synthetic-private-marker'));
  assert.equal(calls, owned ? 22 : 16);
  assert.equal(ownedMatches, owned ? 2 : 0);
  console.log(JSON.stringify({ cases: 2, syntheticRequests: calls, Pi16OpaqueReplays: 0, Pi18SameCredentialReplays: 2,
    Pi18ReplacementCredentialReplays: 2, nativeDirectOpaqueReplaysAfterColdJournalReload: 0,
    ...(owned ? { nativeOwnedColdWireMatches: ownedMatches, nativeOwnedReplacementReplays: 0 } : {}), nativeDisclosures: 0 }));
} finally { await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
