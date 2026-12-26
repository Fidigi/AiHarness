import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as piStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';
import { normalizeContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { GitHubCopilotProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const api = 'openai-responses', provider = 'github-copilot', apiKey = 'disposable-copilot-effort-peer';
const catalogue = version => Object.values(JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`, 'utf8'))[api]);
assert.equal(catalogue('old').filter(model => model.compat?.supportsMidConvoEffort).length, 0);
const models = catalogue('new').filter(model => model.compat?.supportsMidConvoEffort);
assert.equal(models.length, 7);
const { finalEvents } = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json', 'utf8'));
const adapter = new GitHubCopilotProvider({ type: provider, model: 'gpt-6.1-sol' }, async () => ({ version: 1, type: 'oauth', accessToken: apiKey,
  expiresAt: Date.now() + 3_600_000, subscription: { provider, availableModelIds: models.map(model => model.id) } }));
const admitted = new Set(adapter.getPublishedModels().map(row => row.id));
const selected = models.filter(model => admitted.has(model.id));
assert.deepEqual(selected.map(row => row.id), ['gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol', 'gpt-6.1-sol']);
const user = { role: 'user', content: 'hello', timestamp: 0 };
const project = ({ input, reasoning, include }) => ({ reasoning, include, controls: input.flatMap((item, index) => item.type === 'configuration_update'
  ? [{ effort: item.reasoning.effort, next: input[index + 1]?.role ?? input[index + 1]?.type ?? 'end', index }] : []) });
let pairs = 0;
try {
  for (const model of selected) for (const [hasHistory, thinking] of [[false, 'low'], [true, 'xhigh'], [true, undefined], [true, 'off']]) {
    const requests = [];
    globalThis.fetch = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/responses');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      requests.push(JSON.parse(String(init.body)));
      return new Response(finalEvents.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    const owned = { role: 'assistant', timestamp: 0, model: model.id, api, provider, providerThinkingLevel: 'low',
      stopReason: 'stop', content: [{ type: 'text', text: 'first answer' }] };
    const effort = thinking === 'off' ? undefined : thinking;
    const pinned = await piStream(model, normalizeContext({ messages: hasHistory ? [user, owned, user] : [user] }),
      { apiKey, fetch: globalThis.fetch, maxRetries: 0, reasoningEffort: effort }).result();
    assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
    const input = { ...user, id: 'first', timestamp: new Date(0) };
    const native = await adapter.chat(hasHistory ? [input, { id: 'answer', role: 'assistant', timestamp: new Date(0),
      model: model.id, api, provider, content: 'first answer', blocks: owned.content, metadata: { providerThinkingLevel: 'low' } },
    { ...input, id: 'next' }] : [input], { model: model.id, thinking });
    assert.equal(requests.length, 2);
    assert.deepEqual(project(requests[1]), project(requests[0]), `${model.id}/${thinking}`);
    assert.equal(native.model, model.id);
    assert.equal(native.providerThinkingLevel, pinned.providerThinkingLevel);
    assert.equal(native.providerThinkingLevel, effort);
    assert.equal(native.usage.totalTokens, pinned.usage.totalTokens);
    pairs++;
  }
  assert.equal(pairs, 16);
  console.log(JSON.stringify({ cases: selected.map(row => row.id), pairs, requests: 2 * pairs }));
} finally { await closeProviderNetworkDispatchers(); }
