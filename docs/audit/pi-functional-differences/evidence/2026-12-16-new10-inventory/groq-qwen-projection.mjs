import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple } from './package/dist/api/openai-completions.js';
import { normalizeContext } from './package/dist/utils/transcript.js';
import { GroqProvider, QwenTokenPlanProvider, QwenTokenPlanCnProvider, QwenTokenPlanIndividualProvider } from '/app/packages/core/dist/index.js';

const read = async (version, provider) => Object.values(JSON.parse(await readFile(new URL(
  version === 'old' ? `./old/${provider}.json` : `./package/dist/providers/data/${provider}.json`, import.meta.url,
)))['openai-completions']);
const apiKey = 'synthetic-offline-model-key';
const baseUrl = 'http://127.0.0.1:49123/prefix%2Fowner/v1';
const nativeConfig = { type: 'offline-model-peer', apiKey, baseUrl };
const tool = { name: 'echo', description: 'Echo a value', parameters: { type: 'object', properties: {
  value: { type: 'string' }, optional: { type: 'string' },
}, required: ['value'] } };
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
const url = `data:image/png;base64,${png}`;
const systemPrompt = 'Keep tool arguments optional.';
let active;
let requests = 0;
const fetchPeer = async (endpoint, init) => {
  assert(active);
  assert.equal(String(endpoint), `${baseUrl}/chat/completions`);
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
  const body = JSON.parse(init.body);
  assert.equal(body.stream, true);
  active.push(body);
  ++requests;
  const groq = !body.model.startsWith('qwen4');
  const delta = groq ? { tool_calls: [{ index: 0, id: 'echo-1', type: 'function', function: { name: 'echo', arguments: '{"value":"ok"}' } }] } : { content: 'ok' };
  const usage = { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 } };
  return new Response([
    { model: body.model, choices: [{ index: 0, delta, finish_reason: groq ? 'tool_calls' : 'stop' }] },
    { model: body.model, choices: [], usage },
  ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
};
globalThis.fetch = fetchPeer;

function declared(provider, reference) {
  const actual = provider.getPublishedModels().find(model => model.id === reference.id);
  assert.deepEqual([actual.id, actual.name, actual.api, actual.contextWindow, actual.maxOutputTokens, actual.capabilities.reasoning, actual.capabilities.imageInput, actual.thinkingLevelMap],
    [reference.id, reference.name, reference.api, reference.contextWindow, reference.maxTokens, reference.reasoning, reference.input.includes('image'), reference.thinkingLevelMap]);
  return actual;
}

async function pair(provider, reference, thinking, illustrated, tools) {
  const text = { type: 'text', text: 'Probe' };
  active = [];
  const pi = await streamSimple({ ...reference, baseUrl }, normalizeContext({
    systemPrompt, messages: [{ role: 'user', content: [text, ...(illustrated ? [{ type: 'image', data: png, mimeType: 'image/png' }] : [])], timestamp: 0 }], tools,
  }), { apiKey, fetch: fetchPeer, reasoning: thinking, maxTokens: 64, cacheRetention: 'none' }).result();
  let ours;
  await provider.streamChat([{ id: 'user', role: 'user', content: 'Probe', timestamp: new Date(0),
    ...(illustrated ? { blocks: [text, { type: 'image', mediaType: 'image/png', url }] } : {}),
  }], () => {}, result => { ours = result; }, error => { throw error; }, { model: reference.id, systemPrompt, thinking, tools, maxTokens: 64, cacheRetention: 'none' });
  assert.equal(active.length, 2);
  const [piBody, nativeBody] = active;
  for (const field of ['model', 'max_completion_tokens', 'enable_thinking', 'reasoning_effort', 'store', 'tools']) assert.deepEqual(nativeBody[field], piBody[field], field);
  assert.deepEqual(piBody.messages[0], { role: 'system', content: systemPrompt });
  assert.deepEqual(nativeBody.messages[0], piBody.messages[0]);
  if (illustrated) {
    const image = body => body.messages[1].content.find(part => part.type === 'image_url').image_url.url;
    assert.equal(image(piBody), url);
    assert.equal(image(nativeBody), url);
  }
  assert.equal(ours.usage.totalTokens, pi.usage.totalTokens);
  return { pi, ours, nativeBody };
}

const groq = new GroqProvider(nativeConfig), old = await read('old', 'groq'), current = await read('new', 'groq');
assert.equal(groq.getConfiguredModel(), 'openai/gpt-oss-120b');
assert.deepEqual(await groq.getAvailableModels(), current.map(model => model.id));
assert.equal(groq.getPublishedModels().length, 7);
for (const reference of current) {
  const actual = declared(groq, reference), { input, output, cacheRead, cacheWrite } = reference.cost;
  assert.deepEqual(actual.pricing, { inputPerMillion: input, outputPerMillion: output, cacheReadPerMillion: cacheRead, cacheWritePerMillion: cacheWrite });
  assert.equal(reference.compat.supportsStrictMode, false);
  const { pi, ours, nativeBody } = await pair(groq, reference, 'high', false, [tool]);
  assert(!Object.hasOwn(nativeBody.tools[0].function, 'strict'));
  assert.deepEqual(nativeBody.tools[0].function.parameters.required, ['value']);
  assert.equal(pi.stopReason, 'toolUse');
  assert.deepEqual(pi.content.find(part => part.type === 'toolCall').arguments, { value: 'ok' });
  assert.deepEqual(ours.toolCalls[0].input, { value: 'ok' });
  assert(Math.abs(ours.usage.costUsd - pi.usage.cost.total) < 1e-12);
}
const retired = old.filter(model => !current.some(row => row.id === model.id)).map(model => model.id);
assert.equal(retired.length, 3);
for (const id of retired) { groq.setConfiguredModel(id); assert.equal(groq.getConfiguredModel(), id); }

const plans = { 'qwen-token-plan': QwenTokenPlanProvider, 'qwen-token-plan-cn': QwenTokenPlanCnProvider, 'qwen-token-plan-individual': QwenTokenPlanIndividualProvider };
for (const [plan, Adapter] of Object.entries(plans)) {
  const earlier = await read('old', plan), later = await read('new', plan);
  const provider = new Adapter(nativeConfig), target = later.find(model => model.id === 'qwen4-max');
  assert(earlier.some(model => model.id === 'qwen4-max-preview'));
  assert(!later.some(model => model.id === 'qwen4-max-preview'));
  assert.throws(() => provider.setConfiguredModel('qwen4-max-preview'));
  assert.equal(declared(provider, target).pricing, undefined);
  for (const thinking of ['off', 'high']) {
    const { pi, ours } = await pair(provider, target, thinking, true, [tool]);
    assert.equal(pi.stopReason, 'stop');
    assert.equal(ours.content, 'ok');
    assert.equal(ours.usage.costUsd, undefined);
  }
}
console.log(JSON.stringify({ groq: current.length, retired, plans: Object.keys(plans), requests, network: 'none', mismatches: 0 }));
