import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from './old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as oldContext } from './old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as newStream } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as newContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { CloudflareWorkersAiChatProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const ids = ['@cf/ibm-granite/granite-4.0-h-micro', '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/openai/gpt-oss-120b', '@cf/openai/gpt-oss-20b', '@cf/zai-org/glm-5.3'];
const read = (pin, name) => JSON.parse(readFileSync(`/catalogues/${pin}/${name}.json`, 'utf8'))['openai-completions'];
const keys = Object.fromEntries(['old', 'new'].map(pin => [pin, read(pin, 'cloudflare-workers-ai')]));
for (const pin of ['old', 'new']) assert.ok(Object.values(read(pin, 'cloudflare-ai-gateway'))
  .every(model => model.compat?.requiresNonNullAssistantContent !== true));
const accountId = 'synthetic-workers-account', apiKey = 'disposable-workers-textless-peer';
const posts = [];
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  assert.equal(url, `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  assert.equal(headers.get('authorization'), `Bearer ${apiKey}`);
  const body = JSON.parse(String(init?.body ?? (input instanceof Request ? await input.text() : '')));
  posts.push(body);
  const event = { model: body.model, choices: [{ index: 0, delta: { content: 'Ready' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } };
  return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
const piUser = { role: 'user', content: 'probe', timestamp: 0 };
const user = { ...piUser, id: 'public-user', timestamp: new Date(0) };
const api = 'openai-completions', provider = 'cloudflare-workers-ai';
try {
  for (const [index, id] of ids.entries()) {
    const expected = index < 4 ? '' : null;
    for (const [pin, stream, normalize] of [['old', oldStream, oldContext], ['new', newStream, newContext]]) {
      const declared = keys[pin][`chat:${id}`];
      const model = { ...declared, baseUrl: declared.baseUrl.replace('{CLOUDFLARE_ACCOUNT_ID}', accountId) };
      assert.equal(model.compat.requiresNonNullAssistantContent === true, pin === 'new' && index < 4);
      const context = normalize({ messages: [piUser, { role: 'assistant', content: [{ type: 'toolCall', id: 'tool', name: 'echo', arguments: { x: 1 } }],
        api, provider, model: id, stopReason: 'toolUse', timestamp: 1,
      }, { role: 'toolResult', toolCallId: 'tool', toolName: 'echo', content: [{ type: 'text', text: 'result' }], isError: false, timestamp: 2 },
      { ...piUser, content: 'continue' }] });
      const result = await stream(model, context, { apiKey, env: { CLOUDFLARE_ACCOUNT_ID: accountId }, cacheRetention: 'none', maxRetries: 0 }).result();
      assert.equal(result.stopReason, 'stop', result.errorMessage);
      assert.equal(posts.at(-1).messages[1].content, pin === 'new' ? expected : null);
    }
    const native = new CloudflareWorkersAiChatProvider({ type: provider, model: id, apiKey, accountId });
    let reply;
    await native.streamChat([user, { role: 'assistant', id: 'public-tool-call', content: '', api, provider, model: id, timestamp: new Date(1),
      toolCalls: [{ id: 'tool', name: 'echo', input: { x: 1 } }],
    }, { role: 'tool', id: 'public-result', toolCallId: 'tool', name: 'echo', content: 'result', timestamp: new Date(2) },
    { ...user, id: 'next', content: 'continue' }], () => {}, value => { reply = value; }, undefined, { cacheRetention: 'none' });
    assert.equal(reply.content, 'Ready');
    assert.deepEqual(posts.at(-1).messages, posts.at(-2).messages, id);
    assert.deepEqual(posts.at(-1).messages.map(message => message.role), ['user', 'assistant', 'tool', 'user']);
  }
  assert.equal(posts.length, 15);
  console.log(JSON.stringify({ cases: ids, releasedPins: ['1.6.0', '1.8.0'], triples: 5, requests: posts.length }));
} finally { await closeProviderNetworkDispatchers(); }
