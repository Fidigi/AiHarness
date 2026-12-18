import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as newStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as newContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { GitHubCopilotProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const api = 'anthropic-messages', provider = 'github-copilot', apiKey = 'disposable-copilot-messages-systems';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`))[api];
const before = catalogue('old'), released = Object.values(catalogue('new'));
const { rows } = JSON.parse(readFileSync('/app/tests/fixtures/github-copilot-routing-reference.json'));
const events = rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user').responseEvents;
const text = value => ({ type: 'text', text: value });
const call = { type: 'toolCall', id: 'toolu_system', name: 'echo', arguments: { x: 1 } };
const sys = content => ({ role: 'system', content, timestamp: 0 });
const user = content => ({ role: 'user', content, timestamp: 0 });
const project = body => ({ system: (body.system ?? []).map(block => block.text).join('\n\n'), messages: body.messages
  .filter(row => !row.output_config).map(row => ({ role: row.role, content: (typeof row.content === 'string' ? [text(row.content)] : row.content).map(block => {
    if (block.type === 'tool_result') return { ...block, content: typeof block.content === 'string' ? [text(block.content)] : block.content, is_error: !!block.is_error };
    // Only the new inline system breakpoint belongs to this projection.
    if (row.role === 'system') return block;
    const { cache_control, ...content } = block;
    return content;
  }) })) });
let requests = 0, inline = 0, folded = 0;
try {
  for (const profile of released) {
    const model = profile.id, posted = [];
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/v1/messages?beta=true');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      posted.push(JSON.parse(String(init.body))); requests++;
      return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    const adapter = new GitHubCopilotProvider({ type: provider, model }, async () => ({ version: 1, type: 'oauth', accessToken: apiKey,
      expiresAt: Date.now() + 60_000, subscription: { provider, availableModelIds: [model] } }));
    const earlier = { role: 'assistant', timestamp: 0, provider, api, model, content: [call], stopReason: 'toolUse' };
    const result = { role: 'toolResult', timestamp: 0, toolCallId: call.id, toolName: call.name, isError: false, content: [text('result')] };
    const previous = { ...earlier, content: [text('done')], stopReason: 'stop', providerThinkingLevel: 'low' };
    const turns = [user('first'), earlier, sys('Update after tool'), result, sys(''), user('next'), previous, sys('Final instruction')];
    const nativeTurns = turns.map((row, i) => ({ ...row, ...(row === earlier ? { content: '', toolCalls: [{ id: call.id, name: call.name, input: call.arguments }] }
      : row === result ? { role: 'tool', name: call.name, content: 'result' } : row === previous ? { content: 'done', metadata: { providerThinkingLevel: 'low' } } : {}),
      id: `row-${i}`, timestamp: new Date(i) }));
    for (const cacheRetention of ['none', 'long']) {
      const opts = { apiKey, fetch: peer, cacheRetention, thinkingEnabled: true, effort: 'high', maxRetries: 0, maxTokens: 4096 };
      const input = { messages: [sys('Initial instruction'), ...turns] };
      for (const [stream, normalize, selected] of [[oldStream, oldContext, before[`chat:${model}`]], [newStream, newContext, profile]]) {
        const result = await stream(selected, normalize(input), opts).result();
        assert.equal(result.stopReason, 'stop', result.errorMessage);
      }
      assert.equal((await adapter.chat(nativeTurns, { systemPrompt: 'Initial instruction', cacheRetention, thinking: 'high', maxTokens: 4096 })).content, 'ok');
      const [old, pin, native] = posted.slice(-3).map(project);
      assert.deepEqual(native, pin, `${model}/${cacheRetention}`);
      assert.deepEqual(old, pin, `${model}/${cacheRetention}: plain system chronology predates the new historical tools`);
      const updates = native.messages.filter(row => row.role === 'system');
      if (profile.compat.supportsMidConvoSystemMessages) {
        inline++;
        for (const body of posted.slice(-3)) assert(!body.messages.some(row => row.role !== 'system' && Array.isArray(row.content)
          && row.content.some(block => block.cache_control)), `${model}/${cacheRetention}: duplicate conversation breakpoint`);
        assert.equal(native.system, 'Initial instruction');
        assert.deepEqual(native.messages.map(row => row.role), ['user', 'assistant', 'user', 'user', 'system', 'assistant', 'system']);
        assert.deepEqual(updates.map(row => row.content[0]), [text('Update after tool'), { ...text('Final instruction'),
          ...(cacheRetention === 'long' ? { cache_control: { type: 'ephemeral', ttl: '1h' } } : {}) }]);
      } else {
        folded++;
        assert.equal(updates.length, 0);
        assert.equal(native.system, 'Initial instruction\n\nUpdate after tool\n\nFinal instruction');
      }
    }
  }
  assert.deepEqual({ inline, folded, requests }, { inline: 14, folded: 6, requests: 60 });
  console.log(JSON.stringify({ inline, folded, requests }));
} finally { await closeProviderNetworkDispatchers(); }
