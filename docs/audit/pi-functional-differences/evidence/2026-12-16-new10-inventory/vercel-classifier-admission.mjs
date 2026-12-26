import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelRuntime } from './node_modules/@earendil-works/pi-coding-agent/dist/core/model-runtime.js';
import { executeCodemode } from './node_modules/@earendil-works/pi-coding-agent/dist/extensions/codemode/execute.js';
import { SpecializedModels, VercelAiGatewayProvider, closeProviderNetworkDispatchers, runCodemode } from '/app/packages/core/dist/index.js';
import { createConfiguredProviders, getConfiguredSpecializedProviders } from '/app/packages/cli/dist/providers/configured-providers.js';

const approved = process.argv.includes('--approved');
const gateway = 'vercel-ai-gateway', key = 'synthetic-auxiliary-vercel', chatKey = 'synthetic-chat-deepseek';
const rows = async pin => Object.values(JSON.parse(await readFile(`/catalogues/${pin}/${gateway}.json`, 'utf8')))
  .flatMap(group => Object.values(group)).filter(row => row.type === 'classifier');
const old = await rows('old'), current = await rows('new');
const additions = current.filter(row => !old.some(item => item.id === row.id));
assert.equal(additions.length, 5);
const root = await mkdtemp(join(tmpdir(), 'aih-gateway-classifiers-'));
const calls = [], state = { scope: 'synthetic-review' };
const question = { type: 'bool', instructions: 'Approve?', criteria: { true: 'true', false: 'false' } };
globalThis.fetch = async (target, init) => {
  const url = String(target instanceof Request ? target.url : target);
  assert.equal(url, 'https://ai-gateway.vercel.sh/typesafe/v1/systemone');
  const headers = new Headers(init.headers), body = JSON.parse(init.body);
  assert.equal(headers.get('authorization'), `Bearer ${key}`); assert(!headers.has('x-api-key'));
  assert.deepEqual(body.state, state); assert.equal(body.questions.approved.type, 'noul');
  calls.push(body.model);
  const details = approved && body.model !== 'typesafe-ai/jev' ? { input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } : {};
  return Response.json({ answers: { approved: { type: 'noul', noul: 0.75 } }, usage: { input_tokens: 10, output_tokens: 2, ...details } });
};
try {
  const runtime = await ModelRuntime.create({ authPath: join(root, 'auth.json'), modelsPath: null, allowModelNetwork: false });
  await runtime.setRuntimeApiKey('deepseek', chatKey);
  await runtime.setRuntimeApiKey(gateway, key);
  const chat = runtime.getModelOfType('chat', 'deepseek', 'deepseek-v4-pro');
  assert(chat);
  const ids = additions.map(x => x.id);
  const code = `const list = await models.getAvailableOfType('classifier', '${gateway}');
    for (const id of ${JSON.stringify(ids)}) {
      const model = list.find(m => m.id === id);
      if (!model) throw Error('Missing ' + id);
      const result = await models.classify(model, ${JSON.stringify({ state, questions: { approved: question } })});
      if (result.stopReason !== 'stop' || result.answers.approved.probability !== 0.75) throw Error('Unexpected answer');
      if (${approved} && (result.usage.input !== 5 || result.usage.cacheRead !== 4 || result.usage.cacheWrite !== 1 || result.usage.totalTokens !== 12
        || Math.abs(result.usage.cost.total - 5 * model.cost.input / 1e6) > 1e-12)) throw Error('Unexpected Pi usage');
    }`;
  const result = await executeCodemode('synthetic-call', { code }, undefined, undefined, { tools: [], model: chat, modelRegistry: runtime,
    sessionManager: { getSessionId: () => 'synthetic-session', getBranch: () => [] } }, { models: true });
  assert(!result.isError, JSON.stringify(result)); assert.deepEqual(calls, ids);
  const providers = createConfiguredProviders({ AI_GATEWAY_API_KEY: key, DEEPSEEK_API_KEY: chatKey });
  const selected = providers.get(gateway), auxiliary = () => getConfiguredSpecializedProviders(providers);
  assert(selected instanceof VercelAiGatewayProvider); assert.equal(auxiliary().get(gateway), selected);
  if (approved) {
    for (const row of additions) {
      const descriptor = selected.getSpecializedModels().find(model => model.id === row.id);
      assert(descriptor, `Missing direct descriptor: ${row.id}`);
      assert.deepEqual([descriptor.name, descriptor.api, descriptor.contextWindow, descriptor.imageInput], [row.name, row.api, row.contextWindow, false]);
      assert.deepEqual(descriptor.pricing, { inputPerMillion: row.cost.input, outputPerMillion: row.cost.output,
        cacheReadPerMillion: row.cost.cacheRead, cacheWritePerMillion: row.cost.cacheWrite });
      const answer = await selected.classifyNativeQuestions({ model: row.id, state, questions: { approved: question } });
      assert.equal(answer.stopReason, 'stop'); assert.equal(answer.answers.approved.probability, 0.75);
      assert.deepEqual(answer.usage, { inputTokens: 5, cacheReadTokens: 4, cacheWriteTokens: 1, outputTokens: 2, totalTokens: 12, costUsd: 5 * row.cost.input / 1e6 });
    }
  }
  for (const isAux of [false, true]) {
    const provider = isAux ? providers.get('deepseek') : selected;
    assert(provider); const source = isAux ? auxiliary : undefined;
    const available = new SpecializedModels(provider, undefined, undefined, source).getAvailableOfType('classifier');
    for (const id of [...ids, 'typesafe-ai/jev']) {
      const model = isAux ? `${gateway}::${id}` : id, admitted = approved || id === 'typesafe-ai/jev';
      assert.equal(available.some(x => x.id === model), admitted);
      const request = { model, state, questions: { approved: { type: 'boolean', prompt: question.instructions } } };
      const guest = await runCodemode({ code: `const result = await models.classifyQuestions(${JSON.stringify(request)}); return result.answers.approved.value;`,
        context: { provider, specializedProviders: source }, tools: () => [], execute: async () => { throw Error('Unexpected tool'); } });
      assert.equal(guest.isError, !admitted, guest.content);
      if (!admitted) assert.match(guest.content, /not available/);
      else {
        assert.match(guest.content, /true$/);
        assert.equal(guest.details.nestedCalls.length, 1);
        assert.equal(guest.details.usage.totalTokens, 12);
        if (id !== 'typesafe-ai/jev') assert.equal(guest.details.usage.costUsd, 5 * additions.find(row => row.id === id).cost.input / 1e6);
      }
    }
  }
  const nativeIds = approved ? ids : [];
  assert.deepEqual(calls, [...ids, ...nativeIds, ...nativeIds, 'typesafe-ai/jev', ...nativeIds, 'typesafe-ai/jev']);
  console.log(JSON.stringify({ ids, piGuestRequests: ids.length, nativeGuestRefusals: approved ? 0 : ids.length * 2, nativeControls: 2, calls }));
} finally { await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
