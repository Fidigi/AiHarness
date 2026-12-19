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
const calls = [];
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target), h = new Headers(init?.headers ?? target.headers);
  assert(!new URL(url).searchParams.has('key')); assert(!h.has('authorization')); assert(!h.has('x-api-key'));
  const body = JSON.parse(init?.body ?? await target.text());
  assert.equal(body.contents[0].parts[0].text, user.content);
  const key = h.get('x-goog-api-key');
  calls.push({ url, credential: key === apiKey ? 'zen' : key === proxyKey ? 'override' : 'other', session: h.get('x-opencode-session') });
  return new Response(`data: ${JSON.stringify({ candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'Ready' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 9, cachedContentTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 11 } })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
let refusals = 0;
for (const [pin, stream] of [['old', old], ['new', current], ['native', null]]) {
  const rows = stream && JSON.parse(await readFile(`/catalogues/${pin}/opencode.json`, 'utf8'))['google-generative-ai'];
  for (const id of ids) for (const baseUrl of [undefined, proxy, `${proxy}/v1beta`, `${proxy}/v1`]) {
    const customHeaders = baseUrl?.endsWith('/v1beta') ? { 'X-Goog-Api-Key': proxyKey } : undefined;
    const suffix = `/models/${id}:streamGenerateContent?alt=sse`, count = calls.length;
    let cost;
    if (stream) {
      const model = rows[`chat:${id}`];
      assert.equal(model.baseUrl, official);
      const response = await stream({ ...model, baseUrl: baseUrl ?? official, headers: customHeaders }, { messages: [user] },
        { apiKey, reasoning: 'high', maxTokens: 64, headers: { 'x-opencode-session': sessionId }, fetch: globalThis.fetch, maxRetries: 0 }).result();
      assert.equal(response.stopReason, 'stop', response.errorMessage);
      cost = response.usage.cost.total;
      if (['gemini-4-argon', 'gemini-4-carbon'].includes(id)) assert.equal(cost, pin === 'old' ? 0.0000304 : 0.0000608);
    } else {
      const zen = new OpenCodeProvider({ type: 'opencode', apiKey, baseUrl, customHeaders });
      const run = zen.chat([{ ...user, id: 'u', timestamp: new Date(0) }], { model: id, thinking: 'high', maxTokens: 64, sessionId });
      if (id.startsWith('gemini-4-')) {
        await assert.rejects(run, /OpenCode chat model is not supported/);
        assert.equal(calls.length, count); refusals++; continue;
      }
      const response = await run;
      assert.equal(response.content, 'Ready'); cost = response.usage.costUsd;
    }
    const prefix = stream ? baseUrl ?? official : !baseUrl ? 'https://opencode.ai/zen/v1' : baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`;
    assert.equal(calls.length, count + 1);
    assert.deepEqual(calls.at(-1), { url: prefix + suffix, credential: customHeaders ? 'override' : 'zen', session: sessionId });
    console.log(JSON.stringify({ pin, id, ...calls.at(-1), cost }));
  }
}
assert.equal(calls.length, 44); assert.equal(refusals, 16);
console.log(JSON.stringify({ requests: calls.length, refusals }));
