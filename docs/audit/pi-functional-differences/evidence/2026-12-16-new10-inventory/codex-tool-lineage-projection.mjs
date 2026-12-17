import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeOpenAICodexWebSocketSessions, stream as piStream } from '/reference/package/dist/api/openai-codex-responses.js';
import { normalizeContext } from '/reference/package/dist/utils/transcript.js';
import { EncryptedCredentialStore, ProviderCredentialService, JsonlSessionStore, SessionManager, OpenAICodexProvider,
  ExtensionRegistry, streamProviderTurn, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const model = 'gpt-6.2-sol', api = 'openai-codex-responses', providerName = 'openai-codex';
const profiles = JSON.parse(readFileSync('/catalogues/new/openai-codex.json', 'utf8'))[api];
const { finalEvents } = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json', 'utf8'));
const accountId = 'synthetic-tool-lineage-peer';
const key = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: accountId } })).toString('base64url') + '.fixture';
const seen = { pi: [], core: [] }, connections = { pi: 0, core: 0 };
class Socket extends EventTarget {
  readyState = 0;
  constructor(side, target, init) {
    super(); this.side = side; connections[side]++;
    assert.equal(target, 'wss://chatgpt.com/backend-api/codex/responses');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${key}`);
    assert.equal(headers.get('chatgpt-account-id'), accountId);
    queueMicrotask(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); });
  }
  send(text) {
    const seq = seen[this.side].push(JSON.parse(text));
    queueMicrotask(() => { for (const event of finalEvents) this.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify(event).replaceAll('resp_final', `resp_fixture_${seq}`).replaceAll('msg_final', `msg_fixture_${seq}`),
    })); });
  }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}
globalThis.WebSocket = class extends Socket { constructor(target, init) { super('pi', target, init); } };
globalThis.fetch = async (target, init) => {
  assert.equal(String(target), 'https://chatgpt.com/backend-api/codex/models?client_version=0.167.2');
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key}`);
  return Response.json({ models: [{ slug: model, visibility: 'list' }] });
};
const root = await mkdtemp(join(tmpdir(), 'aih-cx-tool-lineage-'));
try {
  const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(join(root, 'credentials.enc'), 'synthetic-cx-tool-lineage') });
  await credentials.load(); await credentials.setOAuth(providerName, { accessToken: key, refreshToken: 'disposable-cx-grant', expiresAt: Date.now() + 3_600_000,
    subscription: { provider: providerName, accountId } });
  const provider = new OpenAICodexProvider({ type: providerName, model, transport: 'websocket-cached', webSocketFactory: (url, init) => new Socket('core', url, init) },
    async signal => (await credentials.resolve(providerName, { env: {}, subscriptionProvider: providerName, signal })).credential);
  const manager = new SessionManager({ store: new JsonlSessionStore(join(root, 'sessions')) }), { id } = await manager.create();
  const extensionRegistry = new ExtensionRegistry();
  const parameters = { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] };
  const echo = { name: 'echo', description: 'First definition', parameters };
  const grammar = { name: 'format_token', description: 'First grammar', parameters,
    constrainedSampling: { type: 'grammar', variants: { openai_regex: '[a-z]+' } } };
  const replacement = { ...grammar, description: 'Changed grammar', constrainedSampling: { type: 'grammar', variants: { openai_regex: '[0-9]+' } } };
  const stages = [[echo], [], [grammar], [echo, replacement]], changes = [{ content: 'Guard', toolsAdded: [echo] },
    { toolsRemoved: [{ name: 'echo' }] }, { toolsAdded: [grammar] }, { toolsAdded: [echo, replacement], toolsRemoved: [{ name: 'format_token' }] }];
  const transcript = [];
  for (const [index, tools] of stages.entries()) {
    const text = `turn-${index}`, user = { role: 'user', content: text, timestamp: index };
    const change = { role: 'system', content: '', ...changes[index], timestamp: index };
    transcript.push(...(index ? [user, change] : [change, user]));
    const pinned = await piStream(profiles[`chat:${model}`], normalizeContext({ messages: transcript }),
      { apiKey: key, transport: 'websocket-cached', sessionId: id, maxRetries: 0 }).result();
    assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
    await manager.addMessage(id, { role: 'user', content: text });
    const messages = manager.getEffectiveContext(id).filter(entry => entry.type === 'message').map(entry => ({ ...entry, timestamp: new Date(entry.timestamp) }));
    const reply = await streamProviderTurn({ provider, providerName, model, sessionId: id, sessionManager: manager, messages, tools,
      systemPrompt: 'Guard', extensionRegistry, maxRetries: 0, cacheWarming: 'off' });
    assert.equal(reply.content, 'ok');
    await manager.addMessage(id, { role: 'assistant', content: reply.content, blocks: reply.blocks, provider: reply.provider, api: reply.api, model: reply.model });
    transcript.push(pinned);
  }
  const project = frames => frames.map(({ model, input, instructions, tools, previous_response_id }) => ({ model, input, instructions, tools, previous_response_id }));
  assert.deepEqual(project(seen.core), project(seen.pi));
  assert.deepEqual(seen.core.map(frame => frame.previous_response_id), [undefined, 'resp_fixture_1', 'resp_fixture_2', 'resp_fixture_3']);
  assert.deepEqual(connections, { pi: 1, core: 1 });
  await credentials.setOAuth(providerName, { accessToken: key, refreshToken: 'replacement-cx-grant', expiresAt: Date.now() + 3_600_000,
    subscription: { provider: providerName, accountId } });
  await manager.addMessage(id, { role: 'user', content: 'Same token, new grant' });
  const messages = manager.getEffectiveContext(id).filter(entry => entry.type === 'message').map(entry => ({ ...entry, timestamp: new Date(entry.timestamp) }));
  const afterReplacement = await streamProviderTurn({ provider, providerName, model, sessionId: id, sessionManager: manager, messages, tools: [],
    systemPrompt: 'Guard', extensionRegistry, maxRetries: 0, cacheWarming: 'off' });
  assert.equal(afterReplacement.content, 'ok');
  assert.equal(seen.core.length, 5);
  assert.deepEqual(connections, { pi: 1, core: 2 });
  assert.equal(seen.core[4].previous_response_id, undefined);
  assert.doesNotMatch(JSON.stringify(seen.core[4]), /additional_tools|First definition|First grammar|Changed grammar/);
  console.log(JSON.stringify({ model, syntheticFramePairs: 4, cachedDeltas: 3, identicalTokenGrantReplacement: 1 }));
} finally { closeOpenAICodexWebSocketSessions(); await closeProviderNetworkDispatchers(); await rm(root, { recursive: true, force: true }); }
