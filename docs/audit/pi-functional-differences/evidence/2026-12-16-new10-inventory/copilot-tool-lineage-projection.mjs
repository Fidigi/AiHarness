import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as piStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';
import { normalizeContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { GitHubCopilotProvider, ProviderCredentialService, SessionManager, ExtensionRegistry, streamProviderTurn,
  closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const owner = 'github-copilot', api = 'openai-responses', key = 'disposable-copilot-tool-transition-peer';
const catalogue = JSON.parse(readFileSync('/catalogues/new/github-copilot.json', 'utf8'))[api];
const { finalEvents } = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json', 'utf8'));
const newProvider = (model, service) => new GitHubCopilotProvider({ type: owner, model },
  async signal => (await service.resolve(owner, { env: {}, subscriptionProvider: owner, signal }))?.credential);
const credentials = new ProviderCredentialService();
const published = new Set(newProvider('gpt-6.1-sol', credentials).getPublishedModels().map(row => row.id));
const released = Object.values(catalogue).filter(m => m.compat?.supportsAdditionalTools && m.compat?.supportsMidConvoSystemMessages);
const ids = released.filter(model => published.has(model.id)).map(model => model.id);
assert.equal(released.length, 9);
assert.deepEqual(ids, ['gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol', 'gpt-6.1-sol']);
await credentials.setOAuth(owner, { accessToken: key, refreshToken: 'disposable-github-grant', expiresAt: Date.now() + 3_600_000,
  subscription: { provider: owner, availableModelIds: ids } }, false);
const parameters = { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] };
const echo = { name: 'echo', description: 'First definition', parameters };
const grammar = { name: 'format_token', description: 'First grammar', parameters,
  constrainedSampling: { type: 'grammar', variants: { openai_regex: '[a-z]+' } } };
const replacement = { ...grammar, description: 'Replacement grammar', constrainedSampling: { type: 'grammar', variants: { openai_regex: '[0-9]+' } } };
const stages = [[echo], [], [grammar], [echo, replacement]], changes = [{ content: 'Guard', toolsAdded: [echo] },
  { toolsRemoved: [{ name: 'echo' }] }, { toolsAdded: [grammar] }, { toolsAdded: [echo, replacement], toolsRemoved: [{ name: 'format_token' }] }];
const projection = request => request.input.flatMap((item, at) => item.type === 'additional_tools' || item.role === 'developer' ? [{ at, item }] : []);
let calls = 0;
try {
  for (const id of ids) {
    const model = catalogue[`chat:${id}`], bodies = [], transcript = [];
    const provider = newProvider(id, credentials), manager = new SessionManager(), extensionRegistry = new ExtensionRegistry(), session = await manager.create();
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/responses');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key}`);
      bodies.push(JSON.parse(String(init.body))); calls++;
      return new Response(finalEvents.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    for (const [index, tools] of stages.entries()) {
      const text = `turn-${index}`, user = { role: 'user', content: text, timestamp: index };
      const change = { role: 'system', content: '', ...changes[index], timestamp: index };
      transcript.push(...(index ? [user, change] : [change, user]));
      const pinned = await piStream(model, normalizeContext({ messages: transcript }), { apiKey: key, fetch: peer, maxRetries: 0 }).result();
      assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
      await manager.addMessage(session.id, { role: 'user', content: text });
      const messages = manager.getEffectiveContext(session.id).flatMap(entry => entry.type === 'message' ? [{ ...entry, timestamp: new Date(entry.timestamp) }] : []);
      const reply = await streamProviderTurn({ provider, providerName: owner, model: id, messages, tools, sessionManager: manager,
        sessionId: session.id, extensionRegistry, systemPrompt: 'Guard', maxTokens: 64, maxRetries: 0, cacheWarming: 'off' });
      assert.equal(reply.content, 'ok');
      const [reference, native] = bodies.slice(-2);
      assert.equal(reference.tools, undefined);
      assert.equal(native.tools, undefined);
      assert.equal(native.tool_choice, reference.tool_choice);
      assert.deepEqual(projection(native), projection(reference), `${id} transition ${index}`);
      await manager.addMessage(session.id, { role: 'assistant', content: reply.content, blocks: reply.blocks, provider: reply.provider, api: reply.api, model: reply.model });
      transcript.push(pinned);
    }
  }
  assert.equal(calls, ids.length * 8);
  console.log(JSON.stringify({ cases: ids, pairs: calls / 2, calls }));
} finally { await closeProviderNetworkDispatchers(); }
