import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as newStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';
import { normalizeContext as newContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { githubCopilotModel } from '/app/packages/core/dist/providers/github-copilot.js';
import { GitHubCopilotProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const ids = ['gpt-5.3-codex', 'mai-code-1.1-flash', 'mai-code-2', 'mai-code-2-flash'];
const api = 'openai-responses', provider = 'github-copilot', apiKey = 'disposable-copilot-system-peer';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`, 'utf8'))[api];
const before = catalogue('old'), after = catalogue('new');
for (const id of ids) {
  const row = before[`chat:${id}`];
  assert.deepEqual(after[`chat:${id}`], { ...row, compat: { ...row.compat, supportsMidConvoSystemMessages: true } });
  if (id.startsWith('mai-code-2')) assert.deepEqual(githubCopilotModel(id), after[`chat:${id}`]);
}
const { finalEvents } = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json', 'utf8'));
const credential = availableModelIds => ({ version: 1, type: 'oauth', accessToken: apiKey, expiresAt: Date.now() + 3_600_000,
  subscription: { provider, availableModelIds } });
const user = text => ({ role: 'user', content: text, timestamp: 0 });
const system = text => ({ role: 'system', content: text, timestamp: 0 });
const project = request => request.input.map(item => {
  if (item.type !== 'function_call') return item;
  // Ordinary Responses tool-call status is a separate wire policy, not a system chronology change.
  const { status, ...call } = item;
  return call;
});
let calls = 0;
try {
  for (const id of ids) {
    const requests = [], options = { apiKey, maxRetries: 0, cacheRetention: 'none' };
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/responses');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      requests.push(JSON.parse(String(init.body))); calls++;
      return new Response(finalEvents.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    const name = 'echo', call = { id: 'call_system|fc_system', name, arguments: { x: 1 } };
    const tool = { role: 'toolResult', toolCallId: call.id, toolName: name, content: [{ type: 'text', text: 'result' }], timestamp: 0 };
    const transcript = [system('Initial instruction'), user('before tool'), { role: 'assistant', timestamp: 0, model: id, api, provider,
      stopReason: 'toolUse', content: [{ type: 'toolCall', ...call }] }, tool, system(''), system('Late instruction'), user('after tool')];
    for (const [stream, normalize, models] of [[oldStream, oldContext, before], [newStream, newContext, after]]) {
      const output = await stream(models[`chat:${id}`], normalize({ messages: transcript }), { ...options, fetch: peer }).result();
      assert.equal(output.stopReason, 'stop', output.errorMessage);
    }
    const native = new GitHubCopilotProvider({ type: provider, model: id }, async () => credential([id]));
    const stamp = new Date(0);
    const actual = await native.chat([ { id: 'first', role: 'user', content: 'before tool', timestamp: stamp },
      { id: 'call', role: 'assistant', provider, model: id, api, content: '', toolCalls: [{ id: call.id, name, input: call.arguments }], timestamp: stamp },
      { id: 'result', role: 'tool', name, toolCallId: call.id, content: 'result', timestamp: stamp },
      { id: 'empty', role: 'system', content: '', timestamp: stamp }, { id: 'late', role: 'system', content: 'Late instruction', timestamp: stamp },
      { id: 'next', role: 'user', content: 'after tool', timestamp: stamp } ], { systemPrompt: 'Initial instruction' });
    assert.equal(actual.content, 'ok');
    assert.equal(requests.length, 3);
    const [old, pinned, emitted] = requests.map(project);
    assert.deepEqual(old.filter(item => item.role === 'developer'), [{ role: 'developer', content: 'Initial instruction\n\nLate instruction' }]);
    assert.deepEqual(emitted, pinned, id);
    assert.deepEqual(emitted.map(item => item.type ?? item.role), ['developer', 'user', 'function_call', 'function_call_output', 'developer', 'user']);
    assert.deepEqual(emitted.filter(item => item.role === 'developer'), [{ role: 'developer', content: 'Initial instruction' }, { role: 'developer', content: 'Late instruction' }]);
  }
  assert.equal(calls, ids.length * 3);
  console.log(JSON.stringify({ cases: ids, comparisons: calls / 3, requests: calls }));
} finally { await closeProviderNetworkDispatchers(); }
