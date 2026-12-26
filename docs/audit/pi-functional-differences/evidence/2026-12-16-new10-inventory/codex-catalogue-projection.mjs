import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeOpenAICodexWebSocketSessions, stream as piStream } from '/reference/package/dist/api/openai-codex-responses.js';
import { normalizeContext } from '/reference/package/dist/utils/transcript.js';
import { OPENAI_CODEX_MODELS, OpenAICodexProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/openai-codex.json`, 'utf8'))['openai-codex-responses'];
const released = catalogue('new');
assert.deepEqual(released, catalogue('old'));
assert.equal(Object.keys(released).length, 10);
for (const row of Object.values(released)) {
  const native = OPENAI_CODEX_MODELS.find(item => item.id === row.id);
  for (const key of ['id', 'name', 'api', 'provider', 'contextWindow', 'maxTokens', 'input', 'thinkingLevelMap']) assert.deepEqual(native[key], row[key], `${row.id}:${key}`);
  for (const key of ['supportsMidConvoSystemMessages', 'supportsMidConvoEffort']) assert.equal(native[key] === true, row.compat[key] === true, `${row.id}:${key}`);
}
assert.deepEqual(OPENAI_CODEX_MODELS.filter(row => !released[`chat:${row.id}`]).map(row => row.id), ['gpt-5.3-codex-spark', 'gpt-5.5']);
const ids = ['gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol'];
const { finalEvents } = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json', 'utf8'));
const accountId = 'synthetic-cx-catalogue';
const apiKey = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: accountId } })).toString('base64url') + '.fixture';
const captures = { pi: [], native: [] };
class Socket extends EventTarget {
  readyState = 0;
  constructor(owner, url, init) {
    super(); this.owner = owner;
    assert.equal(url, 'wss://chatgpt.com/backend-api/codex/responses');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${apiKey}`);
    assert.equal(headers.get('chatgpt-account-id'), accountId);
    queueMicrotask(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); });
  }
  send(text) {
    captures[this.owner].push(JSON.parse(text));
    queueMicrotask(() => { for (const event of finalEvents) this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(event) })); });
  }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}
globalThis.WebSocket = class extends Socket { constructor(url, options) { super('pi', url, options); } };
let lists = 0;
globalThis.fetch = async (target, init) => {
  assert.equal(String(target), 'https://chatgpt.com/backend-api/codex/models?client_version=0.167.2');
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`); lists++;
  return Response.json({ models: ids.map(slug => ({ slug, visibility: 'list', context_window: 1 })) });
};
const provider = new OpenAICodexProvider({ type: 'openai-codex', model: ids[0], transport: 'websocket', webSocketFactory: (url, init) => new Socket('native', url, init) },
  async () => ({ version: 1, type: 'oauth', accessToken: apiKey, refreshToken: 'disposable-cx-catalogue', expiresAt: Date.now() + 60_000,
    subscription: { provider: 'openai-codex', accountId } }));
const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const user = { role: 'user', content: 'probe', timestamp: 0 };
const update = { role: 'system', content: 'Late instruction', timestamp: 1 };
const project = body => ({ model: body.model, instructions: body.instructions, input: body.input, max_output_tokens: body.max_output_tokens, effort: body.reasoning?.effort });
try {
  for (const id of ids) for (const thinking of ['high', 'off']) {
    const withPrompt = thinking === 'high';
    const sys = withPrompt ? { systemPrompt: 'Pinned guard' } : {};
    const pinned = await piStream(released[`chat:${id}`], normalizeContext({ ...sys, messages: withPrompt
      ? [{ ...user, content: [{ type: 'text', text: user.content }, { type: 'image', data, mimeType: 'image/png' }] }, update] : [user] }),
    { apiKey, transport: 'websocket', reasoningEffort: withPrompt ? 'high' : 'none', maxTokens: 64, maxRetries: 0, env: {} }).result();
    assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
    const native = await provider.chat([{ ...user, id: 'public-user', timestamp: new Date(0), ...(withPrompt ? {
      blocks: [{ type: 'image', mediaType: 'image/png', url: `data:image/png;base64,${data}` }],
    } : {}) }, ...(withPrompt ? [{ ...update, id: 'late', timestamp: new Date(1) }] : [])], { ...sys, model: id, thinking, maxTokens: 64 });
    assert.equal(native.content, 'ok'); assert.equal(native.usage.totalTokens, pinned.usage.totalTokens);
    assert.deepEqual(project(captures.native.at(-1)), project(captures.pi.at(-1)), `${id}/${thinking}`);
    assert.equal(captures.native.at(-1).instructions, undefined);
  }
  assert.deepEqual([captures.pi.length, captures.native.length, lists], [6, 6, 6]);
  console.log(JSON.stringify({ released: 10, retained: 2, nativeModels: ids, framePairs: 6, accountLists: lists }));
} finally { closeOpenAICodexWebSocketSessions(); await closeProviderNetworkDispatchers(); }
