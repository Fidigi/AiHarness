import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as piStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';
import { normalizeContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { githubCopilotModel } from '/app/packages/core/dist/providers/github-copilot.js';
import { GitHubCopilotProvider, ProviderCredentialService, SessionManager, ExtensionRegistry, streamProviderTurn,
  closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const ids = ['gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol'];
const api = 'openai-responses', providerName = 'github-copilot', apiKey = 'disposable-copilot-model-peer';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`, 'utf8'))[api];
const before = catalogue('old'), after = catalogue('new');
for (const id of ids) {
  const row = before[`chat:${id}`];
  assert.deepEqual(after[`chat:${id}`], { ...row, compat: { ...row.compat, supportsMidConvoEffort: true } });
  assert.deepEqual(githubCopilotModel(id), after[`chat:${id}`]);
}
const credentials = new ProviderCredentialService();
const publish = availableModelIds => credentials.setOAuth(providerName, { accessToken: apiKey, refreshToken: 'disposable-github-grant', expiresAt: Date.now() + 3_600_000,
  subscription: { provider: providerName, availableModelIds } }, false);
const { finalEvents } = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json', 'utf8'));
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=';
const echo = { name: 'echo', description: 'Echo a string', parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] } };
const stages = [['low', [echo], { content: 'Guard', toolsAdded: [echo] }], ['xhigh', [], { toolsRemoved: [{ name: 'echo' }] }], ['off', [], undefined]];
const project = ({ model, reasoning, include, max_output_tokens, input, tools }) => ({ model, reasoning, include, max_output_tokens, tools,
  input: input.map(item => item.role === 'assistant' ? { role: item.role, content: item.content } : item) });
let calls = 0;
try {
  for (const id of ids) {
    const model = after[`chat:${id}`], requests = [], transcript = [];
    await publish(['gpt-5-mini']);
    const provider = new GitHubCopilotProvider({ type: providerName, model: id },
      async signal => (await credentials.resolve(providerName, { env: {}, subscriptionProvider: providerName, signal })).credential);
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/responses');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      requests.push(JSON.parse(String(init.body))); calls++;
      return new Response(finalEvents.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    assert.deepEqual(await provider.getAvailableModels(), ['gpt-5-mini']);
    await assert.rejects(() => provider.chat([]), /GitHub Copilot request failed/);
    assert.equal(requests.length, 0);
    await publish([id]);
    assert.deepEqual(await provider.getAvailableModels(), [id]);
    const manager = new SessionManager(), extensionRegistry = new ExtensionRegistry(), session = await manager.create();
    for (const [index, [thinking, tools, change]] of stages.entries()) {
      const text = `Turn ${index}`;
      const user = { role: 'user', content: index ? text : [{ type: 'text', text }, { type: 'image', data: png, mimeType: 'image/png' }], timestamp: index };
      const update = change && { role: 'system', content: '', ...change, timestamp: index };
      transcript.push(...(index ? [user, ...(update ? [update] : [])] : [update, user]));
      const pinned = await piStream(model, normalizeContext({ messages: transcript }), { apiKey, fetch: peer, maxRetries: 0,
        maxTokens: model.maxTokens, reasoningEffort: thinking === 'off' ? undefined : thinking }).result();
      assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
      await manager.addMessage(session.id, { role: 'user', content: text, ...(index ? {} : { blocks: [{ type: 'image', url: `data:image/png;base64,${png}`, mediaType: 'image/png' }] }) });
      const messages = manager.getEffectiveContext(session.id).flatMap(entry => entry.type === 'message' ? [{ ...entry, timestamp: new Date(entry.timestamp) }] : []);
      const actual = await streamProviderTurn({ provider, providerName, model: id, messages, tools, thinking, maxTokens: model.maxTokens,
        sessionId: session.id, sessionManager: manager, extensionRegistry, systemPrompt: 'Guard', cacheWarming: 'off', maxRetries: 0 });
      const [reference, native] = requests.slice(-2);
      assert.deepEqual(project(native), project(reference), `${id} ${thinking}`);
      assert.equal(actual.providerThinkingLevel, pinned.providerThinkingLevel);
      assert.equal(actual.usage.totalTokens, pinned.usage.totalTokens);
      await manager.addMessage(session.id, { role: 'assistant', content: actual.content, blocks: actual.blocks, provider: actual.provider, api: actual.api,
        model: actual.model, ...(actual.providerThinkingLevel ? { metadata: { providerThinkingLevel: actual.providerThinkingLevel } } : {}) });
      transcript.push(pinned);
    }
  }
  assert.equal(calls, ids.length * 6);
  console.log(JSON.stringify({ cases: ids, pinnedProfiles: ids.length, pairedRequests: calls / 2, requests: calls, deniedBeforeFetch: ids.length }));
} finally { await closeProviderNetworkDispatchers(); }
