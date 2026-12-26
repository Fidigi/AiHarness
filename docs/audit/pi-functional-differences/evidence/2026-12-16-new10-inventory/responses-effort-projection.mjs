import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as piStream } from '/reference/package/dist/api/openai-responses.js';
import { normalizeContext } from '/reference/package/dist/utils/transcript.js';
import { OpenAiMixedProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const catalogue = version => Object.values(JSON.parse(readFileSync(`/catalogues/${version}/openai.json`, 'utf8'))['openai-responses']);
const supporting = models => models.filter(model => model.compat?.supportsMidConvoEffort);
const models = supporting(catalogue('new'));
assert.deepEqual(models.map(row => row.id), supporting(catalogue('old')).map(row => row.id));
assert.equal(models.length, 7);
const baseUrl = 'https://owner.invalid/prefix%2Ftenant/v1', apiKey = 'disposable-effort-peer';
const adapter = new OpenAiMixedProvider({ type: 'operator-openai', apiKey, baseUrl, transport: 'sse' });
const user = { role: 'user', content: 'hello', timestamp: 0 }, api = 'openai-responses';
const project = ({ input, reasoning, include }) => ({ reasoning, include, positions: input.flatMap((item, index) => item.type === 'configuration_update'
  ? [{ effort: item.reasoning.effort, next: input[index + 1]?.role ?? input[index + 1]?.type ?? 'end' }] : []) });
let pairs = 0;
try {
  for (const model of models) for (const [history, effort] of [[false, 'low'], [true, 'xhigh'], [true, undefined]]) {
    const requests = [];
    globalThis.fetch = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), `${baseUrl}/responses`);
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      requests.push(JSON.parse(String(init.body)));
      const response = { id: 'resp_effort', model: 'not-logical', status: 'completed', output: [],
        usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
      };
      return new Response(`data: ${JSON.stringify({ type: 'response.completed', response })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    };
    const owned = { role: 'assistant', timestamp: 0, model: model.id, api, provider: 'openai', providerThinkingLevel: 'low',
      stopReason: 'stop', content: [{ type: 'text', text: 'first answer' }],
    };
    const pinned = await piStream({ ...model, baseUrl }, normalizeContext({ messages: history ? [user, owned, user] : [user] }),
      { apiKey, fetch: globalThis.fetch, maxRetries: 0, reasoningEffort: effort }).result();
    assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
    const input = { ...user, id: 'first', timestamp: new Date(0) };
    const native = await adapter.chat(history ? [input, { id: 'answer', role: 'assistant', timestamp: new Date(0),
      model: model.id, api, provider: 'operator-openai', content: 'first answer', blocks: owned.content,
      metadata: { providerThinkingLevel: 'low' },
    }, { ...input, id: 'next' }] : [input], { model: model.id, thinking: effort });
    assert.equal(requests.length, 2);
    assert.deepEqual(project(requests[0]), project(requests[1]));
    assert.deepEqual(project(requests[1]).positions, effort === undefined ? [] : [
      ...(history ? [{ effort: 'low', next: 'assistant' }] : []), { effort, next: 'end' },
    ]);
    assert.equal(native.model, model.id);
    assert.equal(native.providerThinkingLevel, pinned.providerThinkingLevel);
    assert.equal(native.providerThinkingLevel, effort);
    assert.equal(native.usage.totalTokens, pinned.usage.totalTokens);
    pairs++;
  }
  assert.equal(pairs, 21);
  console.log(JSON.stringify({ models: models.map(row => row.id), pairs, requests: 2 * pairs, mismatches: 0 }));
} finally { await closeProviderNetworkDispatchers(); }
