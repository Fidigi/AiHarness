import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from './old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as oldContext } from './old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as newStream } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as newContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { DeepSeekProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const ids = ['deepseek-flash', 'deepseek-v4-pro'];
const apiKey = 'disposable-deepseek-systems', baseUrl = 'https://api.deepseek.com';
const calls = [];
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target);
  assert.equal(url, `${baseUrl}/chat/completions`);
  assert.equal(new Headers(init?.headers ?? (target instanceof Request ? target.headers : undefined)).get('authorization'), `Bearer ${apiKey}`);
  const body = JSON.parse(String(init?.body ?? (target instanceof Request ? await target.text() : '')));
  calls.push(body);
  const event = { model: body.model, choices: [{ index: 0, delta: { content: 'Ready' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } };
  return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
const history = [{ role: 'user', content: 'First', timestamp: 0 }, { role: 'system', content: '', timestamp: 1 },
  { role: 'system', content: 'Late instruction', timestamp: 2 }, { role: 'user', content: 'Continue', timestamp: 3 }];
const systemPrompt = 'Guard';
const expected = inline => inline ? [{ role: 'system', content: 'Guard' }, { role: 'user', content: 'First' },
  { role: 'system', content: 'Late instruction' }, { role: 'user', content: 'Continue' }]
  : [{ role: 'system', content: 'Guard\n\nLate instruction' }, { role: 'user', content: 'First' }, { role: 'user', content: 'Continue' }];
try {
  for (const id of ids) {
    for (const [pin, stream, normalize] of [['old', oldStream, oldContext], ['new', newStream, newContext]]) {
      const model = JSON.parse(readFileSync(`/catalogues/${pin}/deepseek.json`, 'utf8'))['openai-completions'][`chat:${id}`];
      const inline = id === (pin === 'old' ? 'deepseek-v4-pro' : 'deepseek-flash');
      assert.equal(model.compat.supportsMidConvoSystemMessages === true, inline);
      const reply = await stream(model, normalize({ messages: history, systemPrompt }), { apiKey, fetch: globalThis.fetch, maxRetries: 0 }).result();
      assert.equal(reply.stopReason, 'stop', reply.errorMessage);
      assert.deepEqual(calls.at(-1).messages, expected(inline));
    }
    const provider = new DeepSeekProvider({ type: 'deepseek', model: id, apiKey, baseUrl });
    let reply;
    await provider.streamChat(history.map(message => ({ ...message, id: `m-${message.timestamp}`, timestamp: new Date(message.timestamp) })), () => {},
      value => { reply = value; }, undefined, { systemPrompt });
    assert.equal(reply.content, 'Ready');
    assert.deepEqual(calls.at(-1).messages, calls.at(-2).messages, id);
  }
  assert.equal(calls.length, 6);
  console.log(JSON.stringify({ cases: ids, triples: ids.length, requests: calls.length }));
} finally { await closeProviderNetworkDispatchers(); }
