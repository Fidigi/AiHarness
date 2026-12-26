// Real released and native guests. No real credentials, discovery or provider traffic.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { classify as oldTypesafe } from '/old/node_modules/@earendil-works/pi-ai/dist/api/typesafe-system-one.js';
import { classify as oldWorkers } from '/old/node_modules/@earendil-works/pi-ai/dist/api/cloudflare-workers-ai-system-one.js';
import { ModelRuntime } from './node_modules/@earendil-works/pi-coding-agent/dist/core/model-runtime.js';
import { executeCodemode } from './node_modules/@earendil-works/pi-coding-agent/dist/extensions/codemode/execute.js';
import { BasetenProvider, CloudflareWorkersAiProvider, OpenCodeGoProvider, OpenCodeProvider, OpenRouterClassifiersProvider,
  TypesafeProvider, VercelAiGatewayProvider, SpecializedModels, closeProviderNetworkDispatchers, runCodemode } from '/app/packages/core/dist/index.js';
import { createConfiguredProviders, getConfiguredSpecializedProviders } from '/app/packages/cli/dist/providers/configured-providers.js';

const approved = process.argv.includes('--approved');
const targets = [
  ['openrouter', '~typesafe/jev-latest', OpenRouterClassifiersProvider],
  ['typesafe', 'jev-latest', TypesafeProvider],
  ['opencode', 'jev-1.13', OpenCodeProvider],
  ['opencode-go', 'jev-1.14', OpenCodeGoProvider],
  ['baseten', 'decision-models/baseten-bison-latest', BasetenProvider],
  ['vercel-ai-gateway', 'baseten/bison-1', VercelAiGatewayProvider],
  ['cloudflare-workers-ai', 'typesafe/jev', CloudflareWorkersAiProvider],
];
const key = provider => `synthetic-only-${provider}`, root = await mkdtemp('/tmp/aih-generation-id-');
process.env.CLOUDFLARE_ACCOUNT_ID = 'syntheticaccount';
const context = { state: { sample: true }, questions: { approved: { type: 'bool', instructions: 'Approved?', criteria: { true: 'Yes', false: 'No' } } } };
const providerKey = 'openrouter', model = targets[0][1];
const calls = [];
let source, generation, malformed = false;
globalThis.fetch = async (target, init) => {
  const url = target instanceof Request ? target.url : String(target), headers = new Headers(init?.headers ?? target.headers);
  assert.equal(headers.get('authorization'), `Bearer ${key(source)}`);
  const request = JSON.parse(init?.body ?? await target.text());
  assert.equal(request.model, targets.find(([owner]) => owner === source)[1]);
  assert.match(url, /\/(systemone|run)$/);
  calls.push({ source, url });
  const label = request.questions?.label;
  const result = { id: generation, answers: label ? { label: { type: 'choice', choice: 'safe', confidence: 1, probabilities: { safe: 1, review: 0 } } }
    : { approved: { type: 'noul', noul: 0.75 } }, usage: { input_tokens: 10, output_tokens: 2 } };
  if (malformed) result.answers = {};
  return Response.json(source === 'cloudflare-workers-ai' ? { success: true, id: 'outer-not-authorized', result } : result);
};
try {
  const runtime = await ModelRuntime.create({ authPath: `${root}/auth.json`, modelsPath: null, allowModelNetwork: false });
  await runtime.setRuntimeApiKey('deepseek', key('deepseek'));
  const currentChat = runtime.getModelOfType('chat', 'deepseek', 'deepseek-v4-pro'); assert(currentChat);
  const runPi = code => executeCodemode('synthetic-comparison', { code }, undefined, undefined, { tools: [], model: currentChat, modelRegistry: runtime,
    sessionManager: { getSessionId: () => 'synthetic-session', getBranch: () => [] } }, { models: true });
  const native = (code, provider, specializedProviders) => runCodemode({ code, context: { provider, specializedProviders }, tools: () => [],
    execute: async () => { throw new Error('Unexpected tool'); } });
  for (const declaration of ['const', 'let']) {
    const code = `${declaration} tools = 'local', console = '-value'; return tools + console;`;
    for (const result of [await runPi(code), await native(code)]) {
      assert(!result.isError, JSON.stringify(result)); assert(JSON.stringify(result.content).includes('local-value'));
    }
  }
  assert.equal(calls.length, 0); console.log('Both guests: const and let shadow tools and console without calls');
  for (const [provider, id, Adapter] of targets) {
    source = provider; generation = `gen-synthetic-${source}`;
    const prior = Object.values(JSON.parse(await readFile(`/catalogues/old/${provider}.json`, 'utf8'))).flatMap(Object.values)
      .find(row => row.type === 'classifier' && row.id === id);
    if (prior) {
      const classify = provider === 'cloudflare-workers-ai' ? oldWorkers : oldTypesafe;
      const result = await classify({ ...prior, baseUrl: prior.baseUrl.replace('{CLOUDFLARE_ACCOUNT_ID}', process.env.CLOUDFLARE_ACCOUNT_ID) },
        context, { apiKey: key(provider), fetch: globalThis.fetch });
      assert.equal(result.stopReason, 'stop', result.errorMessage); assert.equal(result.responseId, undefined);
    }
    await runtime.setRuntimeApiKey(provider, key(provider));
    const code = `const result = await models.classify(${JSON.stringify({ provider, id })}, ${JSON.stringify(context)});
      if (result.stopReason !== 'stop' || result.answers.approved.probability !== 0.75) throw Error(result.errorMessage ?? 'answer');
      return result.responseId ?? 'no-id';`;
    const result = await runPi(code); assert(!result.isError, JSON.stringify(result));
    assert(JSON.stringify(result.content).includes(generation), JSON.stringify(result.content));
    const adapter = new Adapter({ type: provider, apiKey: key(provider), accountId: process.env.CLOUDFLARE_ACCOUNT_ID });
    const direct = await adapter.classifyNativeQuestions({ model: id, ...context });
    assert.equal(direct.stopReason, 'stop', direct.errorMessage); assert.equal(direct.responseId, approved || provider === providerKey ? generation : undefined);
    const finite = { model: id, state: context.state, questions: { approved: { type: 'boolean', prompt: 'Approved?' } } };
    const host = await new SpecializedModels(adapter).classifyQuestions(finite);
    assert.equal(host.answers.approved.value, true); assert.equal(host.responseId, approved ? generation : undefined);
    const guest = await native(`const r = await models.classifyQuestions(${JSON.stringify(finite)}); return r.answers.approved.value && (r.responseId ?? 'no-id');`, adapter);
    assert(!guest.isError, guest.content); assert(guest.content.endsWith(approved ? generation : 'no-id'), guest.content);
    assert(!JSON.stringify(guest.details).includes(generation));
    console.log(JSON.stringify({ provider, oldControl: !!prior, piGuest: true, direct: !!direct.responseId, finite: !!host.responseId, guest: guest.content.endsWith(generation) }));
  }
  source = providerKey; generation = 'gen-auxiliary-synthetic';
  const providers = createConfiguredProviders({ OPENROUTER_API_KEY: key(source), DEEPSEEK_API_KEY: key('deepseek') });
  const sources = () => getConfiguredSpecializedProviders(providers);
  for (const selected of [source, 'deepseek']) {
    const ref = selected === source ? model : `openrouter::${model}`;
    const code = `const r = await models.classify(${JSON.stringify({ model: ref, input: 'probe', labels: ['safe', 'review'] })});
      if (r.label !== 'safe') throw Error('label'); return r.responseId ?? 'no-id';`;
    const guest = await native(code, providers.get(selected), sources);
    assert(!guest.isError, guest.content); assert(guest.content.endsWith(approved ? generation : 'no-id'), guest.content);
    assert(!JSON.stringify(guest.details).includes(generation));
  }
  malformed = true; generation = 'gen-answered-invalid';
  const failure = await runPi(`const r = await models.classify(${JSON.stringify({ provider: source, id: model })}, ${JSON.stringify(context)});
    return r.stopReason + ':' + r.responseId;`);
  assert(!failure.isError); assert(JSON.stringify(failure.content).includes(`error:${generation}`));
  const rejected = await native(`store('before', true); await models.classify(${JSON.stringify({ model: `openrouter::${model}`, input: 'probe', labels: ['safe', 'review'] })});`, providers.get('deepseek'), sources);
  assert(rejected.isError); assert(!JSON.stringify(rejected).includes(generation)); assert.equal(rejected.details.store, undefined);
  if (approved) {
    const caught = await native(`try { await models.classify(${JSON.stringify({ model: `openrouter::${model}`, input: 'probe', labels: ['safe', 'review'] })}); }
      catch (error) { return error.responseId; }`, providers.get('deepseek'), sources);
    assert(!caught.isError, caught.content); assert(caught.content.endsWith(generation));
    assert(!JSON.stringify(caught.details).includes(generation)); assert.equal(caught.details.usage.totalTokens, 12);
  }
  assert.equal(calls.length, approved ? 37 : 36);
  console.log(JSON.stringify({ requests: calls.length, selectedAndAuxiliaryLabelControls: 2, malformedControls: approved ? 3 : 2 }));
} finally { await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
