import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stream as piStream } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { appendOpenAIReasoningDetail, parseOpenAIReasoningDetail } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions-reasoning.js';
import { OpenRouterCompletionsProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const archive = read('/app/tests/fixtures/openrouter-continuation-reference-completions.json');
const indexed = read('/app/tests/fixtures/openrouter-indexed-reasoning.json');
const models = read('/catalogues/new/openrouter.json')['openai-completions'];
const historic = archive.rows[0].seedResponseEvents;
const rawDetails = events => events.flatMap(event => event.choices[0]?.delta?.reasoning_details ?? []);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
for (const row of archive.rows) assert.equal(hash(rawDetails(row.seedResponseEvents)), indexed.archiveSeedSha256);
const incoming = indexed.deltas.map(reasoning_details => ({ choices: [{ index: 0, delta: { reasoning_details } }] }));
const terminal = { choices: [{ index: 0, delta: { content: 'Ready' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } };
const seeds = [[historic, indexed.archiveStream], [[...incoming, terminal], indexed.stream]];
for (const [seed, expected] of seeds) {
  const actual = [];
  for (const raw of rawDetails(seed)) {
    const detail = parseOpenAIReasoningDetail(raw);
    if (detail) appendOpenAIReasoningDetail(actual, detail);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
}
const token = 'disposable-openrouter-indexed-peer';
let frames, captures = [];
globalThis.fetch = async (input, init) => {
  const target = new URL(input instanceof Request ? input.url : input);
  assert.equal(target.href, 'https://openrouter.ai/api/v1/chat/completions');
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  assert.equal(headers.get('authorization'), `Bearer ${token}`);
  const body = JSON.parse(String(init?.body ?? (input instanceof Request ? await input.text() : '')));
  assert.equal(body.stream, true);
  captures.push(body);
  return new Response(frames.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream' },
  });
};
const piUser = { role: 'user', content: 'probe', timestamp: 0 };
const user = { ...piUser, id: 'public-user', timestamp: new Date(0) };
const cases = ['openrouter/auto', 'deepseek/deepseek-v4-pro'];
try {
  for (const id of cases) {
    const model = models[`chat:${id}`];
    const native = new OpenRouterCompletionsProvider({ type: 'openrouter', model: id, apiKey: token });
    const pi = messages => piStream(model, normalizeContext({ messages, tools: archive.tools }), { apiKey: token, maxRetries: 0, env: {} }).result();
    const local = async messages => {
      let reply;
      await native.streamChat(messages, () => {}, value => { reply = value; }, undefined, { tools: archive.tools });
      return reply;
    };
    for (const [seed, expected] of seeds) {
      frames = seed;
      const p = await pi([piUser]), n = await local([user]);
      assert.notEqual(p.stopReason, 'error', p.errorMessage);
      assert.deepEqual(JSON.parse(p.content.find(block => block.type === 'thinking').thinkingSignature), expected);
      assert.deepEqual(JSON.parse(n.blocks.find(block => block.type === 'reasoning').thinkingSignature), expected);
      const pResults = p.content.filter(block => block.type === 'toolCall').map(block => ({ role: 'toolResult', toolCallId: block.id,
        toolName: block.name, content: [{ type: 'text', text: 'result' }], isError: false, timestamp: 2 }));
      const nResults = (n.toolCalls ?? []).map(call => ({ role: 'tool', id: call.id, toolCallId: call.id, name: call.name, content: 'result', timestamp: new Date(2) }));
      frames = [terminal];
      const pNext = await pi([piUser, p, ...pResults, { ...piUser, content: 'Continue' }]);
      const nNext = await local([user, { ...n, role: 'assistant', id: 'owned', timestamp: new Date(1) }, ...nResults, { ...user, id: 'next', content: 'Continue' }]);
      assert.equal(pNext.stopReason, 'stop', pNext.errorMessage);
      assert.equal(nNext.content, 'Ready');
      for (const body of captures.slice(-2)) {
        assert.equal(body.model, id);
        assert.deepEqual(body.messages.find(message => message.role === 'assistant').reasoning_details, expected);
      }
    }
  }
  assert.equal(captures.length, 16);
  console.log(JSON.stringify({ cases, archiveSeedMatches: archive.rows.length, pairedCaptures: 4, pairedReplays: 4, requests: captures.length }));
} finally { await closeProviderNetworkDispatchers(); }
