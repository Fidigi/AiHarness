import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as piStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';
import { normalizeContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { OpenAiMixedProvider, SessionManager, ExtensionRegistry, streamProviderTurn, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const catalogue = JSON.parse(readFileSync('/catalogues/new/openai.json', 'utf8'))['openai-responses'];
const ids = Object.values(catalogue).filter(m => m.compat?.supportsAdditionalTools && m.compat?.supportsMidConvoSystemMessages).map(m => m.id);
assert.equal(ids.length, 10);
const key = 'disposable-tool-transition-peer', baseUrl = 'https://owner.invalid/prefix/v1';
const owner = 'synthetic-openai';
const parameters = { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] };
const initial = { name: 'echo', description: 'First definition.', parameters };
const later = { name: 'format_token', description: 'First grammar.', parameters,
  constrainedSampling: { type: 'grammar', variants: { openai_regex: '[a-z]+' } } };
const replacement = { ...later, description: 'Replacement grammar.', constrainedSampling: { type: 'grammar', variants: { openai_regex: '[0-9]+' } } };
const stages = [[initial], [], [later], [initial, replacement]];
const updates = [{ toolsAdded: [initial], content: 'guard' }, { toolsRemoved: [{ name: 'echo' }] },
  { toolsAdded: [later] }, { toolsAdded: [initial, replacement], toolsRemoved: [{ name: 'format_token' }] }];
let calls = 0;
try {
  for (const id of ids) {
    const model = catalogue[`chat:${id}`], bodies = [], piMessages = [];
    const provider = new OpenAiMixedProvider({ type: owner, apiKey: key, baseUrl, model: id, transport: 'sse' });
    const manager = new SessionManager(), extensionRegistry = new ExtensionRegistry(), session = await manager.create();
    globalThis.fetch = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), `${baseUrl}/responses`);
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key}`);
      bodies.push(JSON.parse(String(init.body))); calls++;
      const output = [{ type: 'message', id: 'msg_reply', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Ready', annotations: [] }] }];
      const response = { id: 'resp_tool_transition', status: 'completed', output, usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } };
      const events = [{ type: 'response.output_item.added', output_index: 0, item: { ...output[0], content: [], status: 'in_progress' } },
        { type: 'response.content_part.added', output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } },
        { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: 'Ready' },
        { type: 'response.output_item.done', output_index: 0, item: output[0] }, { type: 'response.completed', response }];
      return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    for (const [index, tools] of stages.entries()) {
      const text = `turn-${index}`, user = { role: 'user', content: text, timestamp: index };
      const change = { role: 'system', content: '', ...updates[index], timestamp: index };
      piMessages.push(...(index ? [user, change] : [change, user]));
      const pinned = await piStream({ ...model, baseUrl }, normalizeContext({ messages: piMessages }),
        { apiKey: key, fetch: globalThis.fetch, maxRetries: 0 }).result();
      assert.equal(pinned.stopReason, 'stop', pinned.errorMessage);
      assert.equal(pinned.content[0]?.text, 'Ready');
      await manager.addMessage(session.id, { role: 'user', content: text });
      const messages = manager.getEffectiveContext(session.id).flatMap(entry => entry.type === 'message' ? [{ ...entry, timestamp: new Date(entry.timestamp) }] : []);
      const actual = await streamProviderTurn({ provider, providerName: owner, model: id, messages, tools, sessionManager: manager, sessionId: session.id,
        extensionRegistry, systemPrompt: 'guard', maxTokens: 64, cacheWarming: 'off' });
      assert.equal(actual.content, 'Ready');
      const [reference, native] = bodies.slice(-2);
      assert.equal(reference.tools, undefined);
      assert.equal(native.tools, undefined);
      const projection = request => request.input.flatMap((item, at) => item.type === 'additional_tools' || item.role === 'developer'
        ? [{ at, item }] : []);
      assert.deepEqual(projection(native), projection(reference), `${id} transition ${index}`);
      await manager.addMessage(session.id, { role: 'assistant', content: actual.content, blocks: actual.blocks, provider: actual.provider, api: actual.api, model: actual.model });
      piMessages.push(pinned);
    }
  }
  assert.equal(calls, ids.length * 8);
  console.log(JSON.stringify({ cases: ids, pairs: calls / 2, calls }));
} finally { await closeProviderNetworkDispatchers(); }
