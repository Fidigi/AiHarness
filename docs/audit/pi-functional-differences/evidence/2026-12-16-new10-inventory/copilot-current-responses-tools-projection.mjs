import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as releasedStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js';
import { normalizeContext as releasedContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { GitHubCopilotProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const owner = 'github-copilot', api = 'openai-responses', key = 'disposable-copilot-current-tool-peer';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`))[api];
const old = catalogue('old'), released = catalogue('new');
const rows = Object.values(released);
assert.equal(rows.length, 17);
assert.equal(rows.filter(row => row.compat.supportsStrictMode).length, 17);
assert.equal(rows.filter(row => row.compat.supportsOpenAIGrammarTools).length, 11);
const { finalEvents } = JSON.parse(readFileSync('/app/tests/fixtures/codex-continuation-reference.json'));
const parameters = { type: 'object', properties: { value: { type: 'string' } } };
const ordinary = { name: 'echo', description: 'Optional current argument', parameters };
const strict = { name: 'strict_echo', description: 'Strict current argument', parameters,
  constrainedSampling: { type: 'json_schema', strict: 'require' } };
const prefer = { name: 'prefer_echo', description: 'Outside strict subset', parameters: { type: 'object',
  properties: { value: { $ref: '#/$defs/value' } }, $defs: { value: { type: 'number' } } }, constrainedSampling: { type: 'json_schema', strict: 'prefer' } };
const grammar = { name: 'spell_word', description: 'Current grammar', parameters: { ...parameters, required: ['value'] },
  constrainedSampling: { type: 'grammar', variants: { openai_regex: '[a-z]+' } } };
const definitions = [ordinary, strict, prefer, grammar];
function currentTools(body) {
  const inline = body.input.filter(item => item.type === 'additional_tools');
  assert(inline.length <= 1);
  assert(!body.tools || !inline.length);
  return body.tools ?? inline[0]?.tools;
}
let total = 0, oldLoose = 0, inline = 0;
try {
  for (const model of rows) {
    const user = { role: 'user', content: 'Use only current tools', timestamp: 0 }, posted = [];
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), 'https://api.individual.githubcopilot.com/responses');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), `Bearer ${key}`);
      assert.equal(headers.get('x-api-key'), null);
      posted.push(JSON.parse(String(init.body))); total++;
      return new Response(finalEvents.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    const credential = { version: 1, type: 'oauth', accessToken: key, expiresAt: Date.now() + 60_000,
      subscription: { provider: owner, availableModelIds: ['claude-fable-5.2'] } };
    const adapter = new GitHubCopilotProvider({ type: owner, model: model.id }, async () => credential);
    await assert.rejects(() => adapter.chat([]), /GitHub Copilot request failed/);
    assert.equal(posted.length, 0);
    credential.subscription.availableModelIds.push(model.id);
    for (const [stream, normalize, selected] of [[oldStream, oldContext, old[`chat:${model.id}`]], [releasedStream, releasedContext, model]]) {
      const reply = await stream(selected, normalize({ messages: [user], tools: definitions }), { apiKey: key, fetch: peer, maxRetries: 0,
        cacheRetention: 'none', maxTokens: 64, toolChoice: 'auto' }).result();
      assert.equal(reply.stopReason, 'stop', reply.errorMessage);
    }
    const reply = await adapter.chat([{ ...user, id: 'probe', timestamp: new Date(0) }], { tools: definitions, cacheRetention: 'none', maxTokens: 64, toolChoice: 'auto' });
    assert(reply.content);
    const [before, reference, native] = posted;
    assert.equal(posted.length, 3);
    assert.equal(native.tool_choice, reference.tool_choice);
    assert.equal(native.max_output_tokens, reference.max_output_tokens);
    assert.deepEqual(native.tools, currentTools(reference), model.id);
    assert.equal(native.input.some(item => item.type === 'additional_tools'), false);
    assert.equal(native.tools[0].strict, false);
    assert.equal(native.tools[1].strict, true);
    assert.equal(native.tools[2].strict, false);
    assert.equal(native.tools[3].type, model.compat.supportsOpenAIGrammarTools ? 'custom' : 'function');
    oldLoose += currentTools(before)[0].strict === false ? 1 : 0;
    inline += reference.tools ? 0 : 1;
    await assert.rejects(() => adapter.chat([{ ...user, id: 'probe', timestamp: new Date(0) }], {
      tools: [{ ...prefer, constrainedSampling: strict.constrainedSampling }],
    }), /GitHub Copilot request failed/);
    assert.equal(posted.length, 3);
  }
  assert.equal(total, 51);
  console.log(JSON.stringify({ cases: rows.length, requests: total, predispatchRefusals: rows.length * 2,
    matchingCurrentDeclarations: rows.length, oldExplicitNonStrict: oldLoose, releasedInlineInitial: inline }));
} finally { await closeProviderNetworkDispatchers(); }
