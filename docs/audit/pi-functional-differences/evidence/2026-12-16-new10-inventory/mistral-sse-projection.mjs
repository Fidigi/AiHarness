import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/mistral-conversations.js';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/mistral-conversations.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { normalizeContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { isRetryableAssistantError as oldRetryable } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/retry.js';
import { isRetryableAssistantError } from './node_modules/@earendil-works/pi-ai/dist/utils/retry.js';
import { MistralProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const model = 'mistral-medium-latest', api = 'mistral-conversations';
const baseUrl = 'http://127.0.0.1:49123/prefix', apiKey = 'disposable-offline-mistral';
const read = async pin => JSON.parse(await readFile(`/catalogues/${pin}/mistral.json`, 'utf8'))[api][`chat:${model}`];
const old = await read('old'), current = await read('new');
const user = { role: 'user', content: 'probe', timestamp: 0 };
const provider = new MistralProvider({ type: 'mistral', model, apiKey, baseUrl });
let wire, requests = 0;
globalThis.fetch = async (target, options) => {
  assert.equal(String(target), baseUrl + '/v1/chat/completions');
  assert.equal(new Headers(options.headers).get('authorization'), `Bearer ${apiKey}`);
  assert.equal(JSON.parse(options.body).model, model);
  requests++;
  return new Response(new ReadableStream({ start(controller) {
    for (const byte of Buffer.from(wire)) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  } }), { headers: { 'content-type': 'text/event-stream' } });
};
const call = (stream, normalize, profile) => stream({ ...profile, baseUrl }, normalize({ messages: [user] }),
  { apiKey, cacheRetention: 'none', maxRetries: 0 }).result();
const native = () => provider.chat([{ ...user, id: 'user', timestamp: new Date(0) }]);
const data = (delta, finish, usage) => JSON.stringify({ model, choices: [{ delta, finish_reason: finish }], ...(usage ? { usage } : {}) });
const begin = data({ content: [{ type: 'thinking', thinking: [{ type: 'text', text: 'idée' }] }, { type: 'text', text: 'résumé' }] }, null);
const end = data({}, 'stop', { prompt_tokens: 10, completion_tokens: 2, num_cached_tokens: 3 });
let matches = 0, oldMatches = 0;
try {
  for (const [newline, separator, eof] of [['\n', '\n\n', false], ['\r\n', '\r\n\r\n', false], ['\r', '\r\r', false], ['\r\n', '\r\n\r', true], ['\n', '\n\r\n', true]]) {
    wire = `: test${newline}id: ignored${newline}data: ${begin}${separator}data: {${newline}data: ${end.slice(1)}` + (eof ? '' : `${separator}data: [DONE]${separator}`);
    const earlier = await call(oldStream, oldContext, old), later = await call(streamSimple, normalizeContext, current);
    const value = await native();
    for (const result of [earlier, later]) {
      assert.equal(result.stopReason, 'stop', result.errorMessage);
      assert.deepEqual(result.content.map(block => block.text ?? block.thinking), [value.reasoning, value.content]);
      assert.deepEqual([result.usage.input, result.usage.cacheRead, result.usage.output, result.usage.totalTokens],
        [value.usage.promptTokens, value.usage.cacheReadTokens, value.usage.completionTokens, value.usage.totalTokens]);
    }
    assert.deepEqual([value.reasoning, value.content, value.usage.totalTokens], ['idée', 'résumé', 12]);
    matches++; oldMatches++;
  }
  wire = `data: ${data({}, 'error')}\n\n`;
  const earlier = await call(oldStream, oldContext, old), later = await call(streamSimple, normalizeContext, current);
  assert.equal(earlier.errorMessage, 'Provider stopped with: error (server error)');
  assert.equal(later.errorMessage, 'Provider stopped with: error');
  assert(oldRetryable(earlier)); assert(isRetryableAssistantError(later));
  await assert.rejects(native, { message: 'The provider reported a streaming error.' });
  assert.deepEqual([requests, matches, oldMatches], [18, 5, 5]);
  console.log(JSON.stringify({ requests, matches, oldMatches, pinnedErrorRetryable: [true, true], network: 'none' }));
} finally { await closeProviderNetworkDispatchers(); }
