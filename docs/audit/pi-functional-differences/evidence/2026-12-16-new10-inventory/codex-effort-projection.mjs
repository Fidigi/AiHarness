import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeOpenAICodexWebSocketSessions, stream as piStream } from '/reference/package/dist/api/openai-codex-responses.js';
import { normalizeContext } from '/reference/package/dist/utils/transcript.js';
import { OpenAICodexProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/openai-codex.json`, 'utf8'))['openai-codex-responses'];
const ids = ['gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol', 'gpt-6.1-sol'];
const peer = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json', 'utf8'));
const apiKey = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'synthetic-effort-peer' } })).toString('base64url') + '.fixture';
const captures = { pi: [], native: [] }, connections = { pi: 0, native: 0 };
class Socket extends EventTarget {
  readyState = 0;
  constructor(owner, url, init) {
    super(); this.owner = owner;
    assert.equal(url, 'wss://chatgpt.com/backend-api/codex/responses');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${apiKey}`);
    assert.equal(headers.get('chatgpt-account-id'), 'synthetic-effort-peer');
    connections[owner]++;
    queueMicrotask(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); });
  }
  send(text) {
    captures[this.owner].push(JSON.parse(text));
    const events = captures[this.owner].length % 4 === 1 ? peer.events : peer.finalEvents;
    queueMicrotask(() => { for (const event of events) this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(event) })); });
  }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}
globalThis.WebSocket = class extends Socket { constructor(url, options) { super('pi', url, options); } };
globalThis.fetch = async url => {
  assert.equal(String(url), 'https://chatgpt.com/backend-api/codex/models?client_version=0.167.2');
  return Response.json({ models: ids.map(slug => ({ slug, visibility: 'list' })) });
};
const native = new OpenAICodexProvider({ type: 'openai-codex', model: ids[0], transport: 'websocket-cached',
  webSocketFactory: (url, init) => new Socket('native', url, init),
}, async () => ({ version: 1, type: 'oauth', accessToken: apiKey, refreshToken: 'disposable-effort-refresh', expiresAt: Date.now() + 60000,
  subscription: { provider: 'openai-codex', accountId: 'synthetic-effort-peer' },
}));
const piUser = { role: 'user', content: 'probe', timestamp: 0 };
const user = { ...piUser, id: 'public-user', timestamp: new Date(0) };
const assistant = (reply, id) => ({ ...reply, role: 'assistant', id, timestamp: new Date(1), metadata: { providerThinkingLevel: reply.providerThinkingLevel } });
const project = body => ({ model: body.model, reasoning: body.reasoning, include: body.include, previous_response_id: body.previous_response_id,
  controls: body.input.flatMap((item, index) => item.type === 'configuration_update'
    ? [{ effort: item.reasoning.effort, next: body.input[index + 1]?.type ?? body.input[index + 1]?.role ?? 'end' }] : []),
});
try {
  for (const id of ids) {
    const model = catalogue('new')[`chat:${id}`];
    assert.equal(model.compat.supportsMidConvoEffort, true);
    assert.equal(catalogue('old')[`chat:${id}`].compat.supportsMidConvoEffort, true);
    const pi = (messages, reasoningEffort, sessionId = id) => piStream(model, normalizeContext({ messages, tools: peer.tools }),
      { apiKey, transport: 'websocket-cached', sessionId, reasoningEffort, maxRetries: 0, env: {} }).result();
    const local = (messages, thinking, sessionId = id) => native.chat(messages, { model: id, tools: peer.tools, thinking, sessionId });
    const a = await pi([piUser], 'low');
    assert.equal(a.stopReason, 'toolUse', a.errorMessage);
    const b = await local([user], 'low');
    assert.equal(b.providerThinkingLevel, a.providerThinkingLevel);
    const left = [piUser, a, { role: 'toolResult', toolCallId: a.content.find(item => item.type === 'toolCall').id,
      toolName: 'echo', content: [{ type: 'text', text: 'result' }], isError: false, timestamp: 0 }];
    const right = [user, assistant(b, 'first'), { role: 'tool', id: 'public-result', toolCallId: b.toolCalls[0].id,
      name: 'echo', content: 'result', timestamp: new Date(2) }];
    const c = await pi(left, 'high'), d = await local(right, 'high');
    assert.equal(c.stopReason, 'stop', c.errorMessage);
    assert.equal(d.providerThinkingLevel, c.providerThinkingLevel);
    const pinnedHistory = [...left, c, { ...piUser, content: 'continue' }];
    const nativeHistory = [...right, assistant(d, 'final'), { ...user, id: 'next', content: 'continue' }];
    for (const [level, session] of [['high', id], ['xhigh', `${id}:cold`]]) {
      const p = await pi(pinnedHistory, level, session), n = await local(nativeHistory, level, session);
      assert.equal(p.stopReason, 'stop', p.errorMessage);
      assert.equal(n.providerThinkingLevel, p.providerThinkingLevel);
      assert.equal(n.usage.totalTokens, p.usage.totalTokens);
    }
    const frames = captures.native.slice(-4).map(project);
    assert.deepEqual(frames, captures.pi.slice(-4).map(project));
    assert.deepEqual(frames.map(frame => frame.reasoning), Array(4).fill({ effort: 'low', summary: 'auto' }));
    assert.deepEqual(frames.map(frame => frame.previous_response_id), [undefined, 'resp_native', 'resp_final', undefined]);
    assert.deepEqual(frames.map(frame => frame.controls), [[], [{ effort: 'high', next: 'end' }], [],
      [{ effort: 'high', next: 'message' }, { effort: 'xhigh', next: 'end' }],
    ]);
  }
  assert.deepEqual(connections, { pi: 8, native: 8 });
  console.log(JSON.stringify({ models: ids, pairs: 16, frames: 32, connections, projectedMismatches: 0 }));
} finally { closeOpenAICodexWebSocketSessions(); await closeProviderNetworkDispatchers(); }
