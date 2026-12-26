import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stream as openAi } from '/reference/package/dist/api/openai-responses.js';
import { stream as azure } from '/reference/package/dist/api/azure-openai-responses.js';
import { normalizeContext } from '/reference/package/dist/utils/transcript.js';
import { OpenAiMixedProvider, AzureProvider, OPENAI_RESPONSE_MODELS, getProviderPublishedModels,
  closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const read = (version, owner, api) => Object.values(JSON.parse(readFileSync(`/catalogues/${version}/${owner}.json`, 'utf8'))[api]);
const ids = ['chat-latest', 'gpt-5.6-cyber', 'gpt-6-cyber', 'gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol'];
const retained = ['gpt-5.2-chat-latest', 'gpt-5.3-chat-latest', 'gpt-realtime-2.1'];
const daybreak = 'gpt-daybreak-blue-latest';
const apiKey = 'disposable-responses-peer', png = 'iVBORw0KGgo=', image = `data:image/png;base64,${png}`;
const messages = [{ id: 'pixel', role: 'user', content: '', timestamp: new Date(0), blocks: [{ type: 'image', mediaType: 'image/png', url: image }] }];
const tools = [{ name: 'echo', description: 'Echo a token.', parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
  constrainedSampling: { type: 'grammar', variants: { openai_regex: '[a-z]+' } },
}];
const context = normalizeContext({ messages: [{ role: 'user', timestamp: 0, content: [{ type: 'image', mimeType: 'image/png', data: png }] }], tools });
const prices = ({ input, output, cacheRead, cacheWrite }) => ({ inputPerMillion: input, outputPerMillion: output, cacheReadPerMillion: cacheRead, cacheWritePerMillion: cacheWrite });
const project = ({ model, stream, store, max_output_tokens, input, tools, reasoning, include, prompt_cache_key, prompt_cache_options, prompt_cache_retention }) => ({
  model, stream, store, max_output_tokens, images: input.find(item => item.role === 'user').content.filter(part => part.type === 'input_image').map(part => part.image_url),
  tools, reasoning, include, prompt_cache_key, prompt_cache_options, prompt_cache_retention,
});
let pairs = 0, toolPlacementDifferences = 0;
const effortDifferences = [];
try {
  for (const [owner, api, Adapter, stream] of [['openai', 'openai-responses', OpenAiMixedProvider, openAi], ['azure', 'azure-openai-responses', AzureProvider, azure]]) {
    const old = read('old', owner, api), current = read('new', owner, api);
    assert(ids.every(id => old.some(row => row.id === id) && current.some(row => row.id === id)));
    const azureOwner = owner === 'azure';
    const baseUrl = azureOwner ? 'https://owner.invalid/prefix%2Ftenant/openai/v1' : 'https://owner.invalid/prefix%2Ftenant/v1';
    const adapter = new Adapter({ type: owner, apiKey, baseUrl, azureApi: 'native', transport: 'sse',
      azureDeploymentMap: Object.fromEntries([...ids, daybreak].map(id => [id, 'owned-deployment'])) });
    const catalog = getProviderPublishedModels(adapter).filter(row => row.api === api);
    assert.deepEqual(catalog.map(row => row.id).sort(), [...current.map(row => row.id), ...retained].sort());
    const costChanges = current.filter(row => {
      const earlier = old.find(entry => entry.id === row.id);
      return earlier && JSON.stringify(earlier.cost) !== JSON.stringify(row.cost);
    });
    assert.deepEqual(costChanges.map(row => row.id).sort(), ['gpt-6-cyber', daybreak]);
    for (const model of current.filter(row => ids.includes(row.id) || row.id === daybreak)) {
      assert.deepEqual(catalog.find(row => row.id === model.id), { id: model.id, name: model.name, api, contextWindow: model.contextWindow, maxOutputTokens: model.maxTokens,
        capabilities: { reasoning: model.reasoning, imageInput: true, toolCalls: true }, ...(model.thinkingLevelMap ? { thinkingLevelMap: model.thinkingLevelMap } : {}), pricing: prices(model.cost) });
      if (!azureOwner) {
        const staticRow = OPENAI_RESPONSE_MODELS.find(row => row.id === model.id);
        assert.deepEqual(staticRow.compat, model.compat);
        assert.deepEqual(staticRow.declaredInputLimits, model.inputLimits);
        assert.deepEqual(staticRow.pricingTiers, model.cost.tiers?.map(tier => ({ ...prices(tier), inputTokensAbove: tier.inputTokensAbove })));
      }
      for (const [gross, retention, effort] of [[10, 'short', undefined], [272000, 'none', undefined], [272001, 'long', 'high']]) {
        const calls = [];
        globalThis.fetch = async (target, init) => {
          assert.equal(init?.method, 'POST');
          const url = new URL(target instanceof Request ? target.url : target);
          assert.equal(url.origin + url.pathname, `${baseUrl}/responses`);
          assert.equal(url.searchParams.get('api-version'), azureOwner ? 'v1' : null);
          const headers = new Headers(init.headers);
          assert.equal(headers.get(azureOwner ? 'api-key' : 'authorization'), azureOwner ? apiKey : `Bearer ${apiKey}`);
          calls.push(JSON.parse(String(init.body)));
          const response = { id: 'resp_catalogue', model: 'ignored-alias', status: 'completed', output: [],
            usage: { input_tokens: gross, output_tokens: 2, total_tokens: gross + 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } },
          };
          return new Response(`data: ${JSON.stringify({ type: 'response.completed', response })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
        };
        const pi = await stream({ ...model, baseUrl }, context, { apiKey, fetch: globalThis.fetch, maxRetries: 0, maxTokens: model.maxTokens,
          reasoningEffort: effort, sessionId: 'owned-session', cacheRetention: retention, ...(azureOwner ? { azureDeploymentName: 'owned-deployment', azureApiVersion: 'v1' } : {}),
        }).result();
        assert.equal(pi.stopReason, 'stop', pi.errorMessage);
        let native;
        await adapter.streamChat(messages, () => {}, result => { native = result; }, error => { throw error; }, {
          model: model.id, maxTokens: model.maxTokens, thinking: effort, sessionId: 'owned-session', cacheRetention: retention, tools,
        });
        assert.equal(calls.length, 2);
        const [pinned, local] = calls.map(project);
        assert.deepEqual(local.images, [image]);
        assert.equal(local.tools[0].type, model.compat?.supportsOpenAIGrammarTools ? 'custom' : 'function');
        assert.deepEqual(calls[1].input.filter(item => ['configuration_update', 'additional_tools'].includes(item.type)), []);
        let pinnedProjection = pinned;
        if (!azureOwner && model.compat?.supportsAdditionalTools) {
          assert.equal(pinned.tools, undefined);
          assert.deepEqual(calls[0].input[0], { type: 'additional_tools', role: 'developer', tools: local.tools });
          assert.equal(calls[0].input.filter(item => item.type === 'additional_tools').length, 1);
          pinnedProjection = { ...pinned, tools: local.tools };
          toolPlacementDifferences++;
        } else assert.deepEqual(calls[0].input.filter(item => item.type === 'additional_tools'), []);
        if (!azureOwner && model.compat?.supportsMidConvoEffort && effort) {
          assert.deepEqual(calls[0].input.filter(item => item.type === 'configuration_update'), [{ type: 'configuration_update', reasoning: { effort } }]);
          assert.deepEqual(pinned.reasoning, { effort: 'medium', summary: 'auto' });
          assert.deepEqual(local.reasoning, { effort, summary: 'auto' });
          effortDifferences.push(model.id);
          assert.deepEqual({ ...pinnedProjection, reasoning: local.reasoning }, local);
        } else {
          assert.deepEqual(calls[0].input.filter(item => item.type === 'configuration_update'), []);
          assert.deepEqual(pinnedProjection, local);
        }
        assert.equal(native.model, model.id);
        assert.equal(native.api, api);
        for (const [ours, theirs] of Object.entries({ promptTokens: 'input', completionTokens: 'output', cacheReadTokens: 'cacheRead', cacheWriteTokens: 'cacheWrite', totalTokens: 'totalTokens' })) assert.equal(native.usage[ours], pi.usage[theirs]);
        assert(Math.abs(native.usage.costUsd - pi.usage.cost.total) < 1e-12);
        pairs++;
      }
    }
  }
  assert.equal(pairs, 42);
  assert.deepEqual(effortDifferences.sort(), ['gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol']);
  assert.equal(toolPlacementDifferences, 9);
  console.log(JSON.stringify({ matchingPairs: pairs - toolPlacementDifferences, pairs, requests: 2 * pairs,
    knownToolPlacementDifferences: toolPlacementDifferences, knownEffortDifferences: effortDifferences }));
} finally { await closeProviderNetworkDispatchers(); }
