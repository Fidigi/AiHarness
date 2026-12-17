import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { streamSimple } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { githubCopilotModel } from '/app/packages/core/dist/providers/github-copilot.js';
import { GitHubCopilotProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const api = 'openai-completions', owner = 'github-copilot', apiKey = 'disposable-copilot-completions-peer';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`, 'utf8'))[api];
const old = catalogue('old'), current = catalogue('new');
const ids = ['gemini-3.8-flash', 'gemini-4-argon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon', 'kimi-k3'];
for (const id of ids) {
  const previous = old[`chat:${id}`], now = current[`chat:${id}`], native = githubCopilotModel(id);
  assert.deepEqual(now, id === 'gemini-4-argon' || id === 'gemini-4-carbon' ? { ...previous, cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 0 } } : previous);
  assert.deepEqual(native, id === 'gemini-3.8-flash' || id === 'kimi-k3' ? { ...now,
    compat: { ...now.compat, supportsDeveloperRole: false }, ...(id === 'kimi-k3' ? { maxTokens: 131072 } : {}),
  } : now);
}
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=';
const input = [{ id: 'user', role: 'user', content: 'probe', timestamp: new Date(0), blocks: [{ type: 'image', url: `data:image/png;base64,${png}`, mediaType: 'image/png' }] }];
const messages = [{ role: 'system', content: 'Guard', timestamp: 0 }, { role: 'user', content: [{ type: 'text', text: 'probe' }, { type: 'image', data: png, mimeType: 'image/png' }], timestamp: 0 }];
const project = ({ model, messages: wire, reasoning_effort, max_completion_tokens, store }) => ({ model, messages: wire, reasoning_effort, max_completion_tokens, store });
let calls = 0;
try {
  for (const id of ids) {
    const model = current[`chat:${id}`], requests = [];
    const adapter = new GitHubCopilotProvider({ type: owner, model: id }, async () => ({ version: 1, type: 'oauth', accessToken: apiKey,
      expiresAt: Date.now() + 3_600_000, subscription: { provider: owner, availableModelIds: [id] } }));
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/chat/completions');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      requests.push(JSON.parse(String(init.body))); calls++;
      const events = [{ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: null }] },
        { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } }];
      return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    for (const reasoning of ['xhigh', 'off', undefined]) {
      const opts = { apiKey, fetch: peer, maxTokens: 4096, maxRetries: 0, cacheRetention: 'none' };
      if (reasoning === 'off') {
        // Pi's high-level selector clamps unavailable off upward. Compare the native raw off below with omitted wire effort.
        const selected = await streamSimple(model, normalizeContext({ messages }), { ...opts, reasoning }).result();
        assert.equal(selected.stopReason, 'stop', selected.errorMessage);
        assert.equal(requests.at(-1).reasoning_effort, 'low');
      }
      const pinned = await streamSimple(model, normalizeContext({ messages }), { ...opts, reasoning: reasoning === 'off' ? undefined : reasoning }).result();
      assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
      const native = await adapter.chat(input, { systemPrompt: 'Guard', thinking: reasoning, maxTokens: 4096 });
      assert.equal(native.content, 'ok');
      assert.deepEqual(project(requests.at(-1)), project(requests.at(-2)), `${id}/${reasoning}`);
      assert.equal(native.usage.totalTokens, pinned.usage.totalTokens);
    }
  }
  assert.equal(calls, ids.length * 7);
  console.log(JSON.stringify({ cases: ids, comparisons: ids.length * 3, piOffSelectorControls: ids.length, requests: calls }));
} finally { await closeProviderNetworkDispatchers(); }
