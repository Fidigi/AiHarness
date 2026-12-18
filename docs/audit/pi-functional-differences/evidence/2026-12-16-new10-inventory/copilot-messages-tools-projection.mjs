import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as releasedStream } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { normalizeContext as releasedContext } from '/reference/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { GitHubCopilotProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';
import { githubCopilotModel } from '/app/packages/core/dist/providers/github-copilot.js';

const owner = 'github-copilot', api = 'anthropic-messages', token = 'disposable-copilot-messages-peer';
const catalogue = version => JSON.parse(readFileSync(`/catalogues/${version}/github-copilot.json`))[api];
const before = catalogue('old'), released = catalogue('new');
const fable = 'claude-fable-5.2', sonnet = 'claude-sonnet-5.5';
const { compat: _future, promptCache: _cache, ...referenceFable } = released[`chat:${fable}`];
assert.deepEqual(githubCopilotModel(fable), { ...referenceFable, compat: { supportsMidConvoSystemMessages: true, forceAdaptiveThinking: true } });
assert.equal(released[`chat:${sonnet}`].thinkingLevelMap.off, null);
assert.equal(before[`chat:${sonnet}`].thinkingLevelMap?.off, undefined);
const { rows } = JSON.parse(readFileSync('/app/tests/fixtures/github-copilot-routing-reference.json'));
const seed = rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user').responseEvents;
const strict = { name: 'strict_echo', description: 'Echo a value', parameters: { type: 'object', properties: { value: { type: 'string' } } },
  constrainedSampling: { type: 'json_schema', strict: 'require' } };
const prefer = { name: 'legacy_echo', description: 'Keep JSON references intact', parameters: { type: 'object', $schema: 'http://json-schema.org/draft-07/schema#',
  properties: { first: { $ref: '#/$defs/tag' }, last: { $ref: '#/definitions/value' } }, $defs: { tag: { type: 'string' } },
  definitions: { value: { type: 'number' } }, required: ['last'], additionalProperties: false, allOf: [{ type: 'object' }] },
  constrainedSampling: { type: 'json_schema', strict: 'prefer' } };
const turns = Object.values(released).map(row => row.id);
assert.equal(turns.length, 10);
const reports = [];
try {
  for (const id of turns) {
    const user = { role: 'user', content: 'probe', timestamp: 0 }, posted = [];
    const peer = async (target, init) => {
      const url = target instanceof Request ? target.url : String(target), headers = new Headers(init.headers);
      assert.equal(url, 'https://api.individual.githubcopilot.com/v1/messages?beta=true');
      assert.equal(headers.get('authorization'), `Bearer ${token}`);
      assert.equal(headers.get('x-api-key'), null);
      posted.push(JSON.parse(String(init.body)));
      return new Response(seed.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    const credential = { version: 1, type: 'oauth', accessToken: token, expiresAt: Date.now() + 60_000,
      subscription: { provider: owner, availableModelIds: ['gpt-5-mini'] } };
    const native = new GitHubCopilotProvider({ type: owner, model: id }, async () => credential);
    await assert.rejects(() => native.chat([]), /GitHub Copilot request failed/);
    assert.equal(posted.length, 0);
    credential.subscription.availableModelIds.push(id);
    const options = { apiKey: token, fetch: peer, cacheRetention: 'none', maxRetries: 0, maxTokens: 4096,
      ...(id === sonnet ? { thinkingEnabled: false } : {}) };
    // Put the current declaration after the user instead of activating historical inline tools in this slice.
    const transcript = { messages: [user, { role: 'system', content: '', toolsAdded: [strict, prefer], timestamp: 1 }] };
    for (const [stream, normalize, catalogue] of [[oldStream, oldContext, before], [releasedStream, releasedContext, released]]) {
      const result = await stream(catalogue[`chat:${id}`], normalize(transcript), options).result();
      assert.equal(result.stopReason, 'stop', result.errorMessage);
    }
    const answer = await native.chat([{ ...user, id: 'probe', timestamp: new Date(0) }], { tools: [strict, prefer], cacheRetention: 'none',
      maxTokens: 4096, ...(id === sonnet ? { thinking: 'off' } : {}) });
    assert.equal(answer.content, 'ok');
    assert.equal(answer.model, id);
    const [old, pinned, actual] = posted;
    assert.equal(posted.length, 3);
    const project = ({ model, max_tokens, stream, tools }) => ({ model, max_tokens, stream, tools });
    assert.deepEqual(project(actual), project(pinned));
    if (id === sonnet) {
      assert.equal(old.thinking?.type, 'disabled');
      assert.notEqual(pinned.thinking?.type, 'disabled');
      assert.equal(actual.thinking, undefined);
    }
    assert.equal(actual.tools[0].strict, true);
    assert.equal(actual.tools[1].strict, undefined);
    assert.equal(actual.tools[1].input_schema.$schema, prefer.parameters.$schema);
    assert.equal(actual.tools[1].input_schema.allOf, undefined);
    const requiredUnsupported = { ...prefer, constrainedSampling: strict.constrainedSampling };
    await assert.rejects(() => native.chat([{ ...user, id: 'probe', timestamp: new Date(0) }], { tools: [requiredUnsupported] }), /GitHub Copilot request failed/);
    assert.equal(posted.length, 3);
    reports.push({ id, oldStrict: old.tools[0].strict === true, oldLegacyKeys: Object.keys(old.tools[1].input_schema).sort(),
      newStrict: pinned.tools[0].strict === true, currentToolsMatch: true });
  }
  console.log(JSON.stringify({ cases: reports, requests: turns.length * 3, predispatchRefusals: turns.length * 2 }));
} finally { await closeProviderNetworkDispatchers(); }
