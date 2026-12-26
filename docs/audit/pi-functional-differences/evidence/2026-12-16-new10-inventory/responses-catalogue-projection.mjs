import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AzureProvider, AzureResponsesProvider, OpenAiMixedProvider, OpenAiProvider, getProviderPublishedModel, getProviderPublishedModels } from '/app/packages/core/dist/index.js';

const read = async (version, provider, api) => Object.values(JSON.parse(await readFile(new URL(`./${version}/${provider}.json`, import.meta.url)))[api]);
const config = { type: 'offline-responses-peer', apiKey: 'synthetic-only', baseUrl: 'http://127.0.0.1:49123/v1' };
const result = {};
globalThis.fetch = () => { throw new Error('No network is needed for catalogue comparisons.'); };
for (const [family, api, Adapter] of [['openai', 'openai-responses', OpenAiMixedProvider], ['azure', 'azure-openai-responses', AzureProvider]]) {
  const before = await read('old', family, api), after = await read('new', family, api);
  const afterIds = new Set(after.map(model => model.id));
  const removed = before.filter(model => !afterIds.has(model.id)).map(model => model.id);
  const added = after.filter(model => !before.some(row => row.id === model.id)).map(model => model.id);
  const adapter = new Adapter(config);
  const rows = adapter.getPublishedModels();
  const current = rows.filter(row => row.api === api).map(row => row.id);
  assert.equal(removed.length, 10);
  assert.equal(current.length, 34);
  for (const id of removed) {
    assert(!current.includes(id));
    const explicit = new Adapter({ ...config, model: id });
    assert.equal(explicit.getConfiguredModel(), id);
    assert.equal(explicit.getModelApi(id), api);
    assert.deepEqual(getProviderPublishedModels(explicit).find(row => row.id === id), getProviderPublishedModel(config.type, id, adapter));
    assert(explicit.getPublishedModels().some(row => row.id === id));
  }
  if (family === 'openai') assert.deepEqual(await adapter.getAvailableModels(), current);
  else {
    assert.deepEqual(await adapter.getAvailableModels(), []);
    assert.deepEqual(rows.filter(row => row.api === 'openai-completions').map(row => row.id), ['deepseek-v4-pro']);
    const responses = new AzureResponsesProvider({ ...config, azureDeploymentMap: { [removed[0]]: 'owned-deployment' } });
    assert.equal(responses.getPublishedModels().length, 35);
    assert(responses.getPublishedModels().some(row => row.id === removed[0]));
    assert(!responses.getPublishedModels().some(row => row.id === removed[1]));
  }
  result[family] = { removed, added, missingNative: after.filter(row => !current.includes(row.id)).map(row => row.id),
    retainedNativeOnly: current.filter(id => !afterIds.has(id)) };
}
assert.deepEqual(result.openai.removed, result.azure.removed);
assert.equal(new OpenAiProvider(config).getModelApi(), 'openai-completions');
console.log(JSON.stringify(result, null, 2));
