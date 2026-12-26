import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { AnthropicProvider } from '/app/packages/core/dist/index.js';

const model = 'claude-sonnet-4-6', apiKey = 'synthetic-stream-only';
const native = new AnthropicProvider({ type: 'anthropic', model, apiKey });
const user = { role: 'user', content: 'probe', timestamp: 0 };
const events = [
  { type: 'message_start', message: { id: 'm1', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 4, output_tokens: 0 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'réponse' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
  { type: 'message_stop' },
];
let calls = 0;
const cases = [];
for (const [label, eol, multiline] of [['lf', '\n', false], ['split-crlf', '\r\n', true], ['cr', '\r', true]]) {
  const wire = Buffer.from(events.map(event => {
    const text = JSON.stringify(event);
    return `: comment${eol}event: ${event.type}${eol}data: ${multiline ? text.replace(',', `,${eol}data:`) : text}${eol}${eol}`;
  }).join(''));
  globalThis.fetch = async (target, init) => {
    assert.equal(new URL(String(target)).hostname, 'api.anthropic.com');
    assert.equal(new Headers(init.headers).get('x-api-key'), apiKey);
    assert.equal(JSON.parse(init.body).model, model);
    calls++;
    let i = 0;
    return new Response(new ReadableStream({ pull(controller) {
      if (i === wire.length) controller.close(); else controller.enqueue(wire.subarray(i, ++i));
    } }), { headers: { 'content-type': 'text/event-stream' } });
  };
  const project = async (version, execute, context) => {
    const profile = JSON.parse(readFileSync(`/catalogues/${version}/anthropic.json`))['anthropic-messages'][`chat:${model}`];
    const reply = await execute(profile, context({ messages: [user] }), { apiKey, maxTokens: 64, maxRetries: 0, fetch: globalThis.fetch }).result();
    return [reply.stopReason, reply.content.map(block => block.text).join(''), reply.usage.input, reply.usage.output];
  };
  const before = await project('old', oldStream, oldContext), after = await project('new', stream, normalizeContext);
  assert.deepEqual(after, ['stop', 'réponse', 4, 2]);
  let result;
  await native.streamChat([{ ...user, id: 'u', timestamp: new Date(0) }], () => {}, value => { result = value; }, error => { throw error; }, { maxTokens: 64 });
  assert.deepEqual([result.content, result.usage.promptTokens, result.usage.completionTokens], after.slice(1));
  cases.push({ label, before, after });
}
assert.equal(calls, 9);
console.log(JSON.stringify({ cases, calls, network: 'none' }));
