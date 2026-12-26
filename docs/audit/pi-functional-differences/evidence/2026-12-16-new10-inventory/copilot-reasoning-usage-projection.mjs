import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as newStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as newContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { GitHubCopilotProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const api = 'openai-completions', owner = 'github-copilot', model = 'gemini-4-neon', apiKey = 'disposable-copilot-usage-peer';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`, 'utf8'))[api][`chat:${model}`];
const credential = { version: 1, type: 'oauth', accessToken: apiKey, expiresAt: Date.now() + 3_600_000,
  subscription: { provider: owner, availableModelIds: [model] } };
const adapter = new GitHubCopilotProvider({ type: owner, model }, async () => credential);
const user = { role: 'user', content: 'probe', timestamp: 0 };
const counters = [10, 5, 4, 1, 15];
const vectors = [
  [{ completion_tokens_details: { reasoning_tokens: 3 }, reasoning_tokens: 2 }, 3],
  [{ completion_tokens_details: { reasoning_tokens: 0 }, reasoning_tokens: 2 }, 2],
  [{ reasoning_tokens: 1 }, 1],
  [{ reasoning_tokens: 0 }, 0],
  [{}, undefined],
];
let calls = 0;
try {
  for (const [fields, reasoning] of vectors) {
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/chat/completions');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      calls++;
      const events = [{ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] },
        { choices: [], usage: { prompt_tokens: counters[0], completion_tokens: counters[1],
          prompt_tokens_details: { cached_tokens: counters[2], cache_write_tokens: counters[3] }, total_tokens: counters[4], ...fields } }];
      return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    for (const [stream, normalize, version] of [[oldStream, oldContext, 'old'], [newStream, newContext, 'new']]) {
      const pinned = await stream(catalogue(version), normalize({ messages: [user] }), { apiKey, fetch: peer, maxRetries: 0, cacheRetention: 'none' }).result();
      assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
      assert.deepEqual([pinned.usage.input, pinned.usage.output, pinned.usage.cacheRead, pinned.usage.cacheWrite, pinned.usage.totalTokens], [5, 5, 4, 1, 15]);
      assert.equal(pinned.usage.reasoning, reasoning ?? 0);
    }
    const native = await adapter.chat([{ ...user, id: 'user', timestamp: new Date(0) }]);
    assert.equal(native.content, 'ok');
    assert.deepEqual(native.usage, { promptTokens: 5, completionTokens: 5, cacheReadTokens: 4, cacheWriteTokens: 1, totalTokens: 15,
      ...(reasoning === undefined ? {} : { reasoningTokens: reasoning }) });
  }
  assert.equal(calls, vectors.length * 3);
  console.log(JSON.stringify({ cases: vectors.length, pairedPinComparisons: vectors.length * 2, requests: calls }));
} finally { await closeProviderNetworkDispatchers(); }
