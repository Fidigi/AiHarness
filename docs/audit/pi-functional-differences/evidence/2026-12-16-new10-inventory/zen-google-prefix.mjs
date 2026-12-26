// Offline only. Compare the Zen Google traffic for a proxy with path-based routing.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple as old } from '/old/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js';
import { streamSimple as current } from './node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js';
import { OpenCodeProvider } from '/app/packages/core/dist/index.js';

const apiKey = 'synthetic-zen-key', proxyKey = 'synthetic-override-key', sessionId = 'synthetic-zen-session';
const proxy = 'http://127.0.0.1:49123/tenant%2Fowned', official = 'https://opencode.ai/inference/google/v1beta';
const user = { role: 'user', content: 'synthetic request', timestamp: 0 };
const ids = ['gemini-4-argon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.8-flash'];
const admitted = process.argv.includes('--admitted');
const calls = [], expected = new Map();
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target), h = new Headers(init?.headers ?? target.headers);
  assert(!new URL(url).searchParams.has('key')); assert(!h.has('authorization')); assert(!h.has('x-api-key'));
  const body = JSON.parse(init?.body ?? await target.text());
  assert.equal(body.contents[0].parts[0].text, user.content);
  const key = h.get('x-goog-api-key');
  calls.push({ url, generation: body.generationConfig, credential: key === apiKey ? 'zen' : key === proxyKey ? 'override' : 'other', session: h.get('x-opencode-session') });
  return new Response(`data: ${JSON.stringify({ candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'Ready' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 9, cachedContentTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 11 } })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
let refusals = 0;
for (const [pin, stream] of [['old', old], ['new', current], ['native', null]]) {
  const rows = JSON.parse(await readFile(`/catalogues/${stream ? pin : 'new'}/opencode.json`, 'utf8'))['google-generative-ai'];
  const levels = id => admitted && id.startsWith('gemini-4-') && pin !== 'old' ? [undefined, 'off', 'high', 'xhigh', 'max'] : ['high'];
  for (const id of ids) for (const baseUrl of [undefined, proxy, `${proxy}/v1beta`, `${proxy}/v1`]) for (const reasoning of levels(id)) {
    const gemini4 = id.startsWith('gemini-4-');
    const customHeaders = baseUrl?.endsWith('/v1beta') ? { 'X-Goog-Api-Key': proxyKey } : undefined;
    const model = rows[`chat:${id}`];
    const maxTokens = reasoning === undefined ? undefined : 64, match = JSON.stringify([id, baseUrl, reasoning]);
    const suffix = `/models/${id}:streamGenerateContent?alt=sse`, count = calls.length;
    let cost;
    if (stream) {
      assert.equal(model.baseUrl, official);
      const response = await stream({ ...model, baseUrl: baseUrl ?? official, headers: customHeaders }, { messages: [user] },
        { apiKey, reasoning, maxTokens, headers: { 'x-opencode-session': sessionId }, fetch: globalThis.fetch, maxRetries: 0 }).result();
      assert.equal(response.stopReason, 'stop', response.errorMessage);
      cost = response.usage.cost.total;
      if (['gemini-4-argon', 'gemini-4-carbon'].includes(id)) assert.equal(cost, pin === 'old' ? 0.0000304 : 0.0000608);
    } else {
      const zen = new OpenCodeProvider({ type: 'opencode', apiKey, baseUrl, customHeaders });
      if (admitted && gemini4) {
        const row = zen.getPublishedModels().find(entry => entry.id === id);
        assert.deepEqual([row.name, row.api, row.contextWindow, row.maxOutputTokens, row.thinkingLevelMap, row.capabilities.imageInput],
          [model.name, model.api, model.contextWindow, model.maxTokens, model.thinkingLevelMap, model.input.includes('image')]);
        assert.deepEqual(row.pricing, { inputPerMillion: model.cost.input, outputPerMillion: model.cost.output, cacheReadPerMillion: model.cost.cacheRead, cacheWritePerMillion: model.cost.cacheWrite });
      }
      const run = zen.chat([{ ...user, id: 'u', timestamp: new Date(0) }], { model: id, thinking: reasoning, maxTokens, sessionId });
      if (gemini4 && !admitted) {
        await assert.rejects(run, /OpenCode chat model is not supported/);
        assert.equal(calls.length, count); refusals++; continue;
      }
      const response = await run;
      assert.equal(response.content, 'Ready'); cost = response.usage.costUsd;
    }
    const prefix = stream || admitted && gemini4 ? baseUrl ?? official : !baseUrl ? 'https://opencode.ai/zen/v1' : baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`;
    assert.equal(calls.length, count + 1);
    const { generation, ...transport } = calls.at(-1);
    assert.deepEqual(transport, { url: prefix + suffix, credential: customHeaders ? 'override' : 'zen', session: sessionId });
    if (pin === 'new' && gemini4) expected.set(match, { generation, cost });
    if (pin === 'native' && admitted && gemini4) {
      assert.deepEqual(generation, expected.get(match).generation);
      assert(Math.abs(cost - expected.get(match).cost) < 1e-12);
      expected.delete(match);
    }
    console.log(JSON.stringify({ pin, id, reasoning, ...calls.at(-1), cost }));
  }
}
assert.equal(calls.length, admitted ? 188 : 44); assert.equal(refusals, admitted ? 0 : 16);
if (admitted) assert.equal(expected.size, 0);
console.log(JSON.stringify({ requests: calls.length, refusals }));
