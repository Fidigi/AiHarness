import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as piStream } from './node_modules/@earendil-works/pi-ai/dist/api/openai-codex-responses.js';
import { normalizeContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { OpenAICodexProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const frames = JSON.parse(readFileSync('/app/tests/fixtures/openai-codex-reference.json')).responseEvents;
const model = JSON.parse(readFileSync('/catalogues/new/openai-codex.json'))['openai-codex-responses']['chat:gpt-6.1-sol'];
const account = 'synthetic-sse-account';
const apiKey = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: account } })).toString('base64url') + '.fixture';
const modelUrl = 'https://chatgpt.com/backend-api/codex/models?client_version=0.167.2';
const responsesUrl = 'https://chatgpt.com/backend-api/codex/responses';
let sends = 0, bytes;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  assert.equal(headers.get('authorization'), `Bearer ${apiKey}`);
  assert.equal(headers.get('chatgpt-account-id'), account);
  if (url === modelUrl) return Response.json({ models: [{ slug: model.id, visibility: 'list' }] });
  assert.equal(url, responsesUrl);
  sends++;
  return new Response(new ReadableStream({
    start(controller) { for (const byte of bytes) controller.enqueue(Uint8Array.of(byte)); controller.close(); },
  }), { headers: { 'content-type': 'text/event-stream' } });
};
const native = new OpenAICodexProvider({ type: 'openai-codex', model: model.id }, async () => ({ version: 1, type: 'oauth', accessToken: apiKey,
  refreshToken: 'disposable-sse-refresh', expiresAt: Date.now() + 60000, subscription: { provider: 'openai-codex', accountId: account },
}));
const content = 'Réponse 🧭';
const events = JSON.parse(JSON.stringify(frames).replaceAll('"ok"', JSON.stringify(content)));
const variants = [['LF/complete', '\n', false, true], ['CRLF/multiline', '\r\n', true, true],
  ['CR/multiline', '\r', true, true], ['mixed/EOF', '\r\n', true, false]];
try {
  for (const [label, separator, multiline, done] of variants) {
    bytes = Buffer.from(events.map(event => [': synthetic peer', `event: ${event.type}`,
      ...JSON.stringify(event, null, multiline ? 2 : 0).split('\n').map(line => 'data: ' + line),
    ].join(separator)).concat(done ? ['data: [DONE]', ''] : []).join(separator.repeat(2)));
    if (label === 'mixed/EOF') bytes = Buffer.from(bytes.toString().replace(/\r\n/g, (_line, index) => index % 3 === 0 ? '\n' : '\r\n'));
    const user = { role: 'user', content: 'probe', timestamp: 0 };
    const p = await piStream(model, normalizeContext({ messages: [user] }),
      { apiKey, transport: 'sse', maxRetries: 0, env: {} }).result();
    assert.equal(p.stopReason, 'stop', p.errorMessage);
    const n = await native.chat([{ ...user, id: 'public-user', timestamp: new Date(0) }]);
    assert.equal(n.content, content);
    assert.deepEqual({ content: n.content, total: n.usage.totalTokens }, {
      content: p.content.map(block => block.text).join(''), total: p.usage.totalTokens,
    });
  }
  assert.equal(sends, 8);
  console.log(JSON.stringify({ variants: variants.map(([label]) => label), pairs: 4, requests: sends }));
} finally { await closeProviderNetworkDispatchers(); }
