import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeOpenAICodexWebSocketSessions, stream as piStream } from '/reference/package/dist/api/openai-codex-responses.js';
import { normalizeContext } from '/reference/package/dist/utils/transcript.js';
import { OpenAICodexProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/openai-codex.json`, 'utf8'))['openai-codex-responses'];
const model = catalogue('new')['chat:gpt-6.1-sol'];
assert.deepEqual(model, catalogue('old')['chat:gpt-6.1-sol']);
const fixture = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json', 'utf8'));
const apiKey = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'synthetic-cap-peer' } })).toString('base64url') + '.fixture';
const postUrl = 'wss://chatgpt.com/backend-api/codex/responses';
const captures = { pi: [], native: [] }, connections = { pi: 0, native: 0 };
class Socket extends EventTarget {
  readyState = 0;
  constructor(owner, url, init) {
    super();
    this.owner = owner;
    assert.equal(url, postUrl);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${apiKey}`);
    assert.equal(headers.get('chatgpt-account-id'), 'synthetic-cap-peer');
    connections[owner]++;
    queueMicrotask(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); });
  }
  send(text) {
    captures[this.owner].push(JSON.parse(text));
    const events = captures[this.owner].length === 1 ? fixture.events : fixture.finalEvents;
    queueMicrotask(() => { for (const event of events) this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(event) })); });
  }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}
globalThis.WebSocket = class extends Socket { constructor(url, init) { super('pi', url, init); } };
globalThis.fetch = async url => {
  assert.equal(String(url), 'https://chatgpt.com/backend-api/codex/models?client_version=0.167.2');
  return Response.json({ models: [{ slug: model.id, visibility: 'list' }] });
};
const native = new OpenAICodexProvider({ type: 'openai-codex', model: model.id, transport: 'websocket-cached',
  webSocketFactory: (url, init) => new Socket('native', url, init),
}, async () => ({ version: 1, type: 'oauth', accessToken: apiKey, refreshToken: 'disposable-cap-refresh', expiresAt: Date.now() + 60000,
  subscription: { provider: 'openai-codex', accountId: 'synthetic-cap-peer' },
}));
const pi = (messages, maxTokens, sessionId) => piStream(model, normalizeContext({ messages, tools: fixture.tools }),
  { apiKey, transport: 'websocket-cached', maxTokens, sessionId, maxRetries: 0, env: {} }).result();
const local = (messages, maxTokens, sessionId) => native.chat(messages, { tools: fixture.tools, maxTokens, sessionId });
try {
  const question = { role: 'user', content: 'probe', timestamp: 0 };
  const user = { ...question, id: 'public-user', timestamp: new Date(0) };
  const a = await pi([question], 256, 'synthetic-chain');
  assert.equal(a.stopReason, 'toolUse', a.errorMessage);
  const b = await local([user], 256, 'synthetic-chain');
  const old = [question, a, { role: 'toolResult', toolCallId: a.content.find(item => item.type === 'toolCall').id,
    toolName: 'echo', content: [{ type: 'text', text: 'result' }], isError: false, timestamp: 0 }];
  const history = [user, { ...b, role: 'assistant', id: 'public-assistant', timestamp: new Date(1) }, {
    role: 'tool', id: 'public-result', toolCallId: b.toolCalls[0].id, name: 'echo', content: 'result', timestamp: new Date(2),
  }];
  for (const [cap, session] of [[64, 'synthetic-chain'], [1, 'synthetic-cold']]) {
    const pinned = await pi(old, cap, session);
    assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
    assert.equal((await local(history, cap, session)).usage.totalTokens, pinned.usage.totalTokens);
  }
  assert.deepEqual(connections, { pi: 2, native: 2 });
  const project = requests => requests.map(body => ({ model: body.model, type: body.type, store: body.store,
    max_output_tokens: body.max_output_tokens, previous_response_id: body.previous_response_id,
    toolItems: body.input.filter(item => item.type === 'function_call' || item.type === 'function_call_output'),
  }));
  const selected = project(captures.native);
  assert.deepEqual(selected, project(captures.pi));
  assert.deepEqual(selected.map(item => item.max_output_tokens), [256, 64, 16]);
  assert.deepEqual(selected.map(item => item.previous_response_id), [undefined, 'resp_native', undefined]);
  assert.deepEqual(selected[1].toolItems.map(item => item.type), ['function_call_output']);
  assert.equal(selected[2].toolItems.find(item => item.type === 'function_call').status, 'completed');
  console.log(JSON.stringify({ pairs: selected.length, frames: captures.pi.length + captures.native.length, connections, projectedMismatches: 0 }));
} finally { closeOpenAICodexWebSocketSessions(); await closeProviderNetworkDispatchers(); }
