import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as releasedStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as releasedContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { GitHubCopilotProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const owner = 'github-copilot', api = 'anthropic-messages', key = 'disposable-copilot-messages-effort-probe';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`))[api];
const old = catalogue('old'), released = catalogue('new');
const rows = Object.values(released).filter(row => row.compat.supportsMidConvoEffort);
assert.equal(rows.length, 5);
assert(rows.every(row => old[`chat:${row.id}`].compat.supportsMidConvoEffort !== true));
const { rows: archived } = JSON.parse(readFileSync('/app/tests/fixtures/github-copilot-routing-reference.json'));
const seed = archived.find(row => row.model === 'claude-fable-5.1' && row.case === 'user').responseEvents;
const beta = 'mid-conversation-output-config-2026-07-01,thinking-binding-controls-2026-08-01';
const marker = effort => ({ role: 'system', content: [], output_config: { effort } });
let total = 0;
try {
  for (const model of rows) {
    const user = { role: 'user', content: 'first', timestamp: 0 }, next = { role: 'user', content: 'next', timestamp: 3 };
    const earlier = { role: 'assistant', content: [{ type: 'text', text: 'Previous' }], timestamp: 1,
      api, provider: owner, model: model.id, providerThinkingLevel: 'medium', stopReason: 'stop',
      usage: { input: 2, output: 1, totalTokens: 3, cacheRead: 0, cacheWrite: 0 } };
    const apiHistory = [user, earlier, next], coreHistory = [user, { ...earlier, blocks: earlier.content, content: 'Previous',
      metadata: { providerThinkingLevel: 'medium' } }, next].map((row, i) => ({ ...row, id: `m${i}`, timestamp: new Date(i) }));
    const posted = [];
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/v1/messages?beta=true');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), `Bearer ${key}`);
      posted.push({ body: JSON.parse(String(init.body)), beta: headers.get('anthropic-beta') }); total++;
      return new Response(seed.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    const native = new GitHubCopilotProvider({ type: owner, model: model.id }, async () => ({ version: 1, type: 'oauth', accessToken: key,
      expiresAt: Date.now() + 60_000, subscription: { provider: owner, availableModelIds: [model.id] } }));
    for (const thinking of ['low', 'xhigh', undefined, 'off']) {
      const opt = { apiKey: key, fetch: peer, cacheRetention: 'none', maxRetries: 0, maxTokens: 4096,
        ...(thinking === 'off' ? { thinkingEnabled: false } : thinking ? { thinkingEnabled: true, effort: thinking } : {}) };
      const before = await oldStream(old[`chat:${model.id}`], oldContext({ messages: apiHistory }), opt).result();
      assert.equal(before.stopReason, 'stop', before.errorMessage);
      const reference = await releasedStream(model, releasedContext({ messages: apiHistory }), opt).result();
      assert.equal(reference.stopReason, 'stop', reference.errorMessage);
      const reply = await native.chat(coreHistory, { thinking, cacheRetention: 'none', maxTokens: 4096 });
      const [oldRequest, updated, actual] = posted.slice(-3);
      const project = ({ body, beta }) => ({ model: body.model, max_tokens: body.max_tokens, thinking: body.thinking,
        output_config: body.output_config, beta, skeleton: body.messages.map(row => row.role === 'system' ? row : row.role) });
      assert.deepEqual(project(actual), project(updated), `${model.id}/${thinking}`);
      assert.equal(actual.beta, beta);
      assert.equal(oldRequest.body.messages.some(row => row.output_config), false);
      const requested = thinking === 'off' && model.thinkingLevelMap?.off !== null ? undefined : thinking === undefined || thinking === 'off' ? 'high' : thinking;
      assert.equal(reply.providerThinkingLevel, requested);
      assert.equal(reference.providerThinkingLevel, requested);
      assert.deepEqual(actual.body.messages.filter(row => row.role === 'system'), requested ? [marker('medium'), marker(requested)] : []);
    }
  }
  assert.equal(total, 60);
  console.log(JSON.stringify({ models: rows.map(row => row.id), triples: total / 3, requests: total, matchedManagedBodies: total / 3 }));
} finally { await closeProviderNetworkDispatchers(); }
