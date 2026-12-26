import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple as oldStream } from '/old/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js';
import { OpenCodeGoProvider, OpenCodeProvider } from '/app/packages/core/dist/index.js';

const id = 'gemini-4-argon', api = 'google-generative-ai';
const read = async (version, provider) => JSON.parse(await readFile(`/catalogues/${version}/${provider}.json`, 'utf8'))[api][`chat:${id}`];
const [before, after, zen] = await Promise.all([read('old', 'opencode-go'), read('new', 'opencode-go'), read('new', 'opencode')]);
assert.deepEqual(before, { ...after, cost: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 0 } });
assert.deepEqual(after.cost, { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 0 });
assert.equal(after.baseUrl, 'https://opencode.ai/inference/go/google/v1beta');
assert.equal(zen.baseUrl, 'https://opencode.ai/inference/google/v1beta');

const captured = [], key = 'disposable-go-google-key';
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target);
  const headers = new Headers(init?.headers ?? (target instanceof Request ? target.headers : undefined));
  assert.equal(headers.get('x-goog-api-key'), key);
  assert.equal(headers.has('authorization'), false);
  assert.equal(headers.has('x-api-key'), false);
  const body = JSON.parse(init?.body ?? await target.text());
  captured.push({ url, body });
  return new Response(`data: ${JSON.stringify({ candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'Ready' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 9, cachedContentTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 11 } })}\n\n`,
  { headers: { 'content-type': 'text/event-stream' } });
};

async function run(stream, model, options = { reasoning: 'high', maxTokens: 64 }) {
  const result = await stream(model, { messages: [{ role: 'user', timestamp: 0, content: 'Probe' }] },
    { apiKey: key, ...options, fetch: globalThis.fetch }).result();
  assert.equal(result.stopReason, 'stop', result.errorMessage);
  const { url, body } = captured.at(-1);
  assert.equal(url, `${model.baseUrl}/models/${id}:streamGenerateContent?alt=sse`);
  if (options.reasoning === 'high' && options.maxTokens === 64)
    assert.deepEqual(body.generationConfig, { maxOutputTokens: 64, thinkingConfig: { includeThoughts: true, thinkingLevel: 'HIGH' } });
  const usage = result.usage;
  assert.deepEqual([usage.input, usage.output, usage.cacheRead, usage.cacheWrite, usage.totalTokens], [5, 2, 4, 0, 11]);
  assert(Math.abs(usage.cost.total - (5 * model.cost.input + 2 * model.cost.output + 4 * model.cost.cacheRead) / 1e6) < 1e-12);
  return usage.cost.total;
}

const oldUsd = await run(oldStream, before), newUsd = await run(streamSimple, after);
assert.equal(await run(streamSimple, zen), newUsd);
const proxy = 'http://127.0.0.1:49123/owned/v1beta';
assert.equal(await run(streamSimple, { ...after, baseUrl: proxy }), newUsd);
const admitted = process.argv.includes('--admitted');
let nativeRefusals = 0;
for (const Provider of admitted ? [OpenCodeProvider] : [OpenCodeGoProvider, OpenCodeProvider]) for (const baseUrl of [undefined, proxy]) {
  const provider = new Provider({ type: 'operator-opencode', apiKey: key, baseUrl });
  assert(!provider.getPublishedModels().some(row => row.id === id));
  await assert.rejects(provider.chat([{ id: 'user', role: 'user', timestamp: new Date(0), content: 'Probe' }], { model: id }),
    /OpenCode (?:Go )?chat model is not supported\./);
  nativeRefusals++;
}
let nativeMatches = 0;
if (admitted) {
  const user = { id: 'user', role: 'user', content: 'Probe', timestamp: new Date(0) };
  for (const baseUrl of [undefined, proxy]) {
    const go = new OpenCodeGoProvider({ type: 'operator-go', apiKey: key, baseUrl });
    assert.equal(go.getConfiguredModel(), 'claude-haiku-5-5');
    assert.equal(go.getModelApi(id), api);
    assert.equal(go.getPublishedModels().filter(row => row.api === api).length, 1);
    for (const reasoning of [undefined, 'off', 'low', 'medium', 'high', 'max']) {
      const maxTokens = reasoning === undefined ? undefined : 64;
      const piUsd = await run(streamSimple, baseUrl === undefined ? after : { ...after, baseUrl }, { reasoning, maxTokens });
      const expected = captured.at(-1);
      const response = await go.chat([user], { model: id, thinking: reasoning, maxTokens });
      assert.deepEqual([response.provider, response.model, response.api, response.content], ['operator-go', id, api, 'Ready']);
      const { costUsd, ...measured } = response.usage;
      assert.deepEqual(measured, { promptTokens: 5, cacheReadTokens: 4, completionTokens: 2, totalTokens: 11 });
      assert(Math.abs(costUsd - piUsd) < 1e-12);
      assert.deepEqual(captured.at(-1), expected, `${baseUrl ?? 'official'}/${reasoning ?? 'omitted'}`);
      nativeMatches++;
    }
  }
}
assert.equal(captured.length, 4 + 2 * nativeMatches);
console.log(JSON.stringify({ oldUsd, newUsd, requests: captured.length, urls: [...new Set(captured.map(request => request.url))],
  keyHeader: 'x-goog-api-key', nativeMatches, nativeRefusals, network: 'none' }));
