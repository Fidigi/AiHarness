import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as openAi } from '/reference/package/dist/api/openai-responses.js';
import { stream as azure } from '/reference/package/dist/api/azure-openai-responses.js';
import { normalizeContext } from '/reference/package/dist/utils/transcript.js';
import { OpenAiMixedProvider, AzureProvider, OPENAI_RESPONSE_MODELS, getProviderPublishedModels,
  closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const read = (version, owner, api) => Object.values(JSON.parse(readFileSync(`/catalogues/${version}/${owner}.json`, 'utf8'))[api]);
const apiKey = 'disposable-healthcare-peer', png = 'iVBORw0KGgo=';
const image = `data:image/png;base64,${png}`;
const nativeMessages = [{ id: 'pixel', role: 'user', content: '', timestamp: new Date(0), blocks: [{ type: 'image', mediaType: 'image/png', url: image }] }];
const tools = [{ name: 'echo', description: 'Echo a token.', parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
  constrainedSampling: { type: 'grammar', variants: { openai_regex: '[a-z]+' } },
}];
const piContext = normalizeContext({ messages: [{ role: 'user', timestamp: 0, content: [{ type: 'image', mimeType: 'image/png', data: png }] }], tools });
const prices = ({ input, output, cacheRead, cacheWrite }) => ({ inputPerMillion: input, outputPerMillion: output, cacheReadPerMillion: cacheRead, cacheWritePerMillion: cacheWrite });
const ids = ['gpt-6-astra-healthcare', 'gpt-6.1-sol-healthcare', 'gpt-6.2-astra-healthcare', 'gpt-6.2-sol-healthcare'];
let pairs = 0;
try {
  for (const [owner, api, Adapter, stream] of [['openai', 'openai-responses', OpenAiMixedProvider, openAi], ['azure', 'azure-openai-responses', AzureProvider, azure]]) {
    const old = read('old', owner, api), current = read('new', owner, api);
    const added = current.filter(model => !old.some(row => row.id === model.id));
    assert.deepEqual(added.map(model => model.id).sort(), [...ids].sort());
    const azureOwner = owner === 'azure';
    const baseUrl = azureOwner ? 'https://owner.invalid/prefix%2Ftenant/openai/v1' : 'https://owner.invalid/prefix%2Ftenant/v1';
    const adapter = new Adapter({ type: owner, apiKey, baseUrl, azureApi: 'native', transport: 'sse', azureDeploymentMap: Object.fromEntries(ids.map(id => [id, 'owned-deployment'])) });
    const catalog = getProviderPublishedModels(adapter);
    assert.equal(catalog.filter(row => row.api === api).length, 38);
    assert(!catalog.some(row => row.id === 'gpt-4'));
    for (const model of added) {
      const row = catalog.find(row => row.id === model.id);
      assert.deepEqual(row, { id: model.id, name: model.name, api, contextWindow: model.contextWindow, maxOutputTokens: model.maxTokens,
        capabilities: { reasoning: model.reasoning, imageInput: true, toolCalls: true }, thinkingLevelMap: model.thinkingLevelMap, pricing: prices(model.cost) });
      if (!azureOwner) {
        const staticRow = OPENAI_RESPONSE_MODELS.find(row => row.id === model.id);
        assert.deepEqual(staticRow.compat, model.compat);
        assert.deepEqual(staticRow.declaredInputLimits, model.inputLimits);
        assert.deepEqual(staticRow.pricingTiers, model.cost.tiers.map(tier => ({ ...prices(tier), inputTokensAbove: tier.inputTokensAbove })));
      }
      for (const [input, retention, effort] of [[10, 'short', 'low'], [272000, 'none', undefined], [272001, 'long', 'max']]) {
        const calls = [];
        globalThis.fetch = async (target, init) => {
          assert.equal(init?.method, 'POST');
          const url = new URL(target instanceof Request ? target.url : target);
          assert.equal(url.origin + url.pathname, `${baseUrl}/responses`);
          assert.equal(url.searchParams.get('api-version'), azureOwner ? 'v1' : null);
          const headers = new Headers(init.headers);
          assert.equal(headers.get(azureOwner ? 'api-key' : 'authorization'), azureOwner ? apiKey : `Bearer ${apiKey}`);
          calls.push(JSON.parse(String(init.body)));
          const response = { id: 'resp_healthcare', model: 'ignored-alias', status: 'completed', output: [],
            usage: { input_tokens: input, output_tokens: 2, total_tokens: input + 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } },
          };
          return new Response(`data: ${JSON.stringify({ type: 'response.completed', response })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
        };
        const pi = await stream({ ...model, baseUrl }, piContext, { apiKey, fetch: globalThis.fetch, maxRetries: 0, maxTokens: model.maxTokens,
          reasoningEffort: effort, sessionId: 'owned-session', cacheRetention: retention, ...(azureOwner ? { azureDeploymentName: 'owned-deployment', azureApiVersion: 'v1' } : {}),
        }).result();
        assert.equal(pi.stopReason, 'stop', pi.errorMessage);
        let native;
        await adapter.streamChat(nativeMessages, () => {}, result => { native = result; }, error => { throw error; }, {
          model: model.id, maxTokens: model.maxTokens, thinking: effort, sessionId: 'owned-session', cacheRetention: retention, tools,
        });
        assert.equal(calls.length, 2);
        const project = ({ model, stream, store, max_output_tokens, input, tools, reasoning, include, prompt_cache_key, prompt_cache_options, prompt_cache_retention }) => ({
          model, stream, store, max_output_tokens, images: input.at(-1).content.filter(part => part.type === 'input_image').map(part => part.image_url),
          tools, reasoning, include, prompt_cache_key, prompt_cache_options, prompt_cache_retention,
        });
        assert.deepEqual(project(calls[0]), project(calls[1]));
        assert.deepEqual(project(calls[1]).images, [image]);
        assert.equal(calls[1].tools[0].type, 'custom');
        assert.equal(native.model, model.id);
        assert.equal(native.api, api);
        for (const [ours, theirs] of Object.entries({ promptTokens: 'input', completionTokens: 'output', cacheReadTokens: 'cacheRead', cacheWriteTokens: 'cacheWrite', totalTokens: 'totalTokens' })) assert.equal(native.usage[ours], pi.usage[theirs]);
        assert(Math.abs(native.usage.costUsd - pi.usage.cost.total) < 1e-12);
        pairs++;
      }
    }
  }
  assert.equal(pairs, 24);
  console.log(JSON.stringify({ models: ids, projections: 8, pairs, requests: 2 * pairs, mismatches: 0 }));
} finally { await closeProviderNetworkDispatchers(); }
