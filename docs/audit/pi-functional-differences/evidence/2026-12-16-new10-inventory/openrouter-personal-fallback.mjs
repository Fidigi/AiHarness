// An authoritative account list, no explicit model or scope. No network or real account.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { findInitialModel, defaultModelPerProvider } from './node_modules/@earendil-works/pi-coding-agent/dist/core/model-resolver.js';
import { createConfiguredProviders, resolveStartupProvider } from '/app/packages/cli/dist/providers/configured-providers.js';
const key = 'synthetic-fallback-token', previous = 'google/gemma-4-26b-a4b-it:free', added = 'amazon/ergo-1.0';
const user = { role: 'user', content: 'synthetic user text', timestamp: 0 };
let offers, requested;
const calls = [];
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target);
  assert.equal(new Headers(init?.headers ?? target.headers).get('authorization'), `Bearer ${key}`);
  if (url === 'https://openrouter.ai/api/v1/models/user') {
    calls.push('list'); return Response.json({ data: offers.map(id => ({ id })) });
  }
  assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
  const body = JSON.parse(init?.body ?? await target.text());
  assert.equal(body.model, requested); assert.equal(body.messages.at(-1).content, user.content);
  calls.push(body.model);
  const frame = { id: 'm', model: body.model, choices: [{ index: 0, delta: { content: 'done' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 } };
  return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
// Same function text and OpenRouter preference on both pins; pass only the respective personalized chat snapshot.
let resolver;
for (const [pin, root] of [['old','/old'], ['new','/reference']]) {
  const source = await readFile(`/resolver-${pin}.ts`, 'utf8');
  assert(source.includes(`openrouter: "${defaultModelPerProvider.openrouter}"`));
  const code = source.slice(source.indexOf('export async function findInitialModel('));
  assert(code.length > 1000); resolver ??= code; assert.equal(code, resolver);
  const path = `${root}/node_modules/@earendil-works/pi-ai/dist`;
  const { openrouterProvider, personalizeOpenRouterCatalog } = await import(`${path}/providers/openrouter.js`);
  const { streamSimple } = await import(`${path}/api/openai-completions.js`);
  for (offers of [[previous, added], [added, previous]]) {
    const models = await personalizeOpenRouterCatalog(openrouterProvider().getModels(), {
      credential: { type: 'api_key', key }, signal: new AbortController().signal });
    const { model } = await findInitialModel({ scopedModels: [], isContinuing: false, modelRuntime: { getAvailableSnapshot: () => models } });
    requested = pin === 'old' ? previous : added;
    assert.equal(model.id, requested); assert.equal(model.api, 'openai-completions');
    const result = await streamSimple(model, { messages: [user] }, { apiKey: key, fetch: globalThis.fetch, maxRetries: 0, maxTokens: 64 }).result();
    assert.equal(result.stopReason, 'stop', result.errorMessage);
    console.log({ pin, offers, selected: model.id, input: model.cost.input, output: model.cost.output });
  }
}
for (offers of [[previous, added], [added, previous]]) for (const explicit of [false, true]) {
  const providers = createConfiguredProviders({ OPENROUTER_API_KEY: key });
  const { provider } = await resolveStartupProvider(providers, explicit ? { provider: 'openrouter', model: previous } : {},
    { AI_HARNESS_DEFAULT_PROVIDER: 'openrouter' });
  requested = process.argv.includes('--approved') && !explicit ? added : previous;
  assert.equal(provider.getConfiguredModel(), requested);
  let result;
  await provider.streamChat([{ ...user, id: 'u', timestamp: new Date(0) }], () => {}, value => { result = value; }, e => { throw e; }, { maxTokens: 64 });
  assert.equal(result.model, requested); assert.equal(result.content, 'done');
  console.log({ pin: 'native', offers, explicit, selected: result.model });
}
assert.equal(calls.length, 16); assert.equal(calls.filter(item => item === 'list').length, 8);
console.log({ requests: calls.length });
