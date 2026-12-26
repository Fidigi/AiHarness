import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as piStream } from '/reference/package/dist/api/openai-responses.js';
import { normalizeContext } from '/reference/package/dist/utils/transcript.js';
import { OpenAiMixedProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const catalogue = JSON.parse(readFileSync('/catalogues/new/openai.json', 'utf8'))['openai-responses'];
const ids = ['gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol'];
const key = 'disposable-initial-tools-peer', baseUrl = 'https://owner.invalid/prefix%2Ftenant/v1';
const peer = new OpenAiMixedProvider({ type: 'operator-openai', apiKey: key, baseUrl, transport: 'sse' });
const parameters = { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] };
const tools = [{ name: 'echo', description: 'Echo a token.', parameters }, {
  name: 'format_token', description: 'Format a token.', parameters,
  constrainedSampling: { type: 'grammar', variants: { openai_regex: '[a-z]+' } },
}];
const messages = [{ id: 'public-user', role: 'user', content: 'probe', timestamp: new Date(0) }];
let pairs = 0;
try {
  for (const id of ids) for (const current of [[], tools]) {
    const model = catalogue[`chat:${id}`];
    assert(model.compat.supportsAdditionalTools && model.compat.supportsMidConvoSystemMessages);
    const requests = [];
    globalThis.fetch = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), `${baseUrl}/responses`);
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key}`);
      requests.push(JSON.parse(String(init.body)));
      const response = { id: 'resp_tool_carrier', status: 'completed', output: [], usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } };
      return new Response(`data: ${JSON.stringify({ type: 'response.completed', response })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    };
    const pinned = await piStream({ ...model, baseUrl }, normalizeContext({ messages: [{ role: 'user', content: 'probe', timestamp: 0 }], tools: current }),
      { apiKey: key, fetch: globalThis.fetch, maxRetries: 0 }).result();
    assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
    const native = await peer.chat(messages, { model: id, tools: current });
    assert.equal(native.model, id);
    assert.equal(native.usage.totalTokens, pinned.usage.totalTokens);
    assert.equal(requests.length, 2);
    const declarations = request => request.input.flatMap((item, index) => item.type === 'additional_tools' ? [{ index, item }] : []);
    for (const request of requests) {
      assert.equal(request.model, id);
      assert.equal(request.tools, undefined);
      assert.equal(request.input.findIndex(item => item.role === 'user'), current.length ? 1 : 0);
      assert.equal(declarations(request).length, current.length ? 1 : 0);
    }
    assert.deepEqual(declarations(requests[0]), declarations(requests[1]));
    pairs++;
  }
  assert.equal(pairs, 6);
  console.log(JSON.stringify({ models: ids, pairs, requests: pairs * 2, initialToolCarrierMismatches: 0 }));
} finally { await closeProviderNetworkDispatchers(); }
