// Reconcile changed catalogue keys, not live service eligibility, prices or inferred wire behavior.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
import * as core from '/app/packages/core/dist/index.js';
import { getSupportedThinkingLevels, clampThinkingLevel } from '/reference/node_modules/@earendil-works/pi-ai/dist/models.js';
import { GITHUB_COPILOT_CLASSIFIERS, githubCopilotAccountSelection, githubCopilotPromptCache } from '/app/packages/core/dist/providers/github-copilot.js';
import { openRouterImageProfile } from '/app/packages/core/dist/providers/openrouter-images-metadata.js';
import { SpecializedModels } from '/app/packages/core/dist/providers/specialized-models.js';

const files = pin => readdirSync(`/catalogues/${pin}`).filter(f => f.endsWith('.json') && !f.startsWith('.') && f !== 'radius.json').sort();
const rows = (pin, file) => Object.values(JSON.parse(readFileSync(`/catalogues/${pin}/${file}`, 'utf8'))).flatMap(Object.values);
const adapters = { ...core.configuredNativeAdapters, 'amazon-bedrock': core.BedrockProvider, azure: core.AzureProvider,
  google: core.GeminiProvider, 'google-vertex': core.VertexGeminiProvider, mistral: core.MistralProvider, openai: core.OpenAiMixedProvider };
const individual = 'qwen-token-plan-individual-cn';
const cn = 'qwen-token-plan-cn';
assert(!adapters[individual]);
for (const pin of ['old', 'new']) {
  const plan = rows(pin, `${individual}.json`), reference = rows(pin, `${cn}.json`);
  assert.equal(plan.length, 13);
  for (const row of plan) assert(reference.some(r => same(r, { ...row, provider: cn })));
}
const rates = p => [p?.inputPerMillion, p?.outputPerMillion, p?.cacheReadPerMillion, p?.cacheWritePerMillion];
const key = r => `${r.type}/${r.api}/${r.id}`;
const totals = { chat: [0,0,0], classifier: [0,0,0], image: [0,0,0] };
let filesChanged = 0, moved = 0, clamps = 0;
const compatibility = {};
assert.deepEqual(files('old'), files('new'));
for (const file of files('new')) {
  const before = rows('old', file), after = rows('new', file);
  const index = list => new Map(list.map(r => [key(r), r]));
  const old = index(before), current = index(after);
  assert.equal(old.size, before.length); assert.equal(current.size, after.length);
  if (same(old, current)) continue;
  const provider = file.slice(0, -5), native = provider === individual ? cn : provider;
  const copilot = provider === 'github-copilot', Adapter = adapters[native];
  const owner = copilot ? undefined : new Adapter({ type: native, apiKey: 'synthetic-only', baseUrl: 'http://127.0.0.1:49121/proxy', region: 'us-east-1' });
  const chat = copilot ? core.GITHUB_COPILOT_MODELS : owner.getPublishedModels();
  const passive = copilot ? [] : core.flattenModelCatalog(await core.collectProviderModelCatalog(new Map([[native, owner]]), { discover: false, includePublishedProviders: false }));
  const counts = [0,0,0];
  for (const id of new Set([...old.keys(), ...current.keys()])) {
    const a = old.get(id), b = current.get(id);
    if (same(a, b)) continue;
    const row = b ?? a, k = !a ? 0 : !b ? 1 : 2;
    counts[k]++; totals[row.type][k]++;
    const label = `${provider}/${id}`;
    if (a && b) {
      const fields = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const field of fields) if (!same(a[field], b[field])) {
        assert(['name', 'thinkingLevelMap', 'contextWindow', 'maxTokens', 'cost', 'input', 'inputLimits', 'compat', 'promptCache'].includes(field), `${label}/${field}`);
        if (field === 'compat') for (const k of new Set([...Object.keys(a.compat ?? {}), ...Object.keys(b.compat ?? {})])) {
          if (!same(a.compat?.[k], b.compat?.[k])) (compatibility[provider] ??= new Set()).add(k);
        }
      }
    }
    if (!b) {
      if (row.type === 'chat') {
        if (copilot) assert.deepEqual(githubCopilotAccountSelection([row.id]), { model: undefined });
        else assert(!passive.some(m => m.id === row.id), label);
      } else {
        const transferred = after.some(x => x.type === row.type && x.id === row.id);
        assert.equal(new SpecializedModels(owner).getModelsOfType(row.type).some(m => !m.virtual && m.model === row.id), transferred, label);
        if (transferred) moved++;
      }
      continue;
    }
    const image = b.type === 'image', classifier = b.type === 'classifier';
    const found = image ? openRouterImageProfile(b.id) : (classifier ? (copilot ? GITHUB_COPILOT_CLASSIFIERS : owner.getSpecializedModels('classifier').filter(m => !m.virtual)) : chat).find(m => m.id === b.id);
    assert(found, label);
    const changed = field => !a || !same(a[field], b[field]);
    const check = (field, value) => { if (changed(field)) assert.deepEqual(value, b[field], `${label} ${field}`); };
    if (image && b.id === 'google/gemini-3.1-flash-lite-image') {
      assert.equal(before.find(x => x.type === 'image' && x.id === b.id).name, b.name);
      assert.equal(found.name, 'Google: Nano Banana 2 Lite (Gemini 3.1 Flash Image)');
    } else check('name', found.name);
    if (b.type === 'chat') {
      const available = core.getSupportedThinkingLevels(native, b.id, undefined, copilot ? new core.GitHubCopilotProvider({ type: native, model: b.id }, async () => undefined) : owner);
      assert.deepEqual(available, getSupportedThinkingLevels(b), label);
      assert.equal(found.api, b.api, label);
      for (const level of ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']) {
        assert.equal(core.clampPublishedThinkingLevel(level, available), clampThinkingLevel(b, level), `${label}/${level}`);
        clamps++;
      }
    }
    check('contextWindow', found.contextWindow);
    if (copilot && !classifier) {
      check('cost', found.cost); check('thinkingLevelMap', found.thinkingLevelMap); check('promptCache', githubCopilotPromptCache(found));
    } else {
      if (image) {
        assert.equal(found.api, b.api === 'openrouter-images' ? 'openrouter-image-endpoint' : 'openrouter-images');
        check('output', found.output); check('input', found.input); check('inputLimits', found.inputLimits);
        assert.equal(found.imageOutputPerMillion, b.cost.imageOutput, label);
      } else if (classifier) {
        check('api', found.api); if (changed('input')) assert.equal(found.imageInput, b.input.includes('image'), label);
      } else {
        check('maxTokens', found.maxOutputTokens);
        check('reasoning', found.capabilities.reasoning);
        if (changed('input')) assert.equal(found.capabilities.imageInput, b.input.includes('image'), label);
        if (a) check('thinkingLevelMap', found.thinkingLevelMap);
      }
      if (changed('cost')) {
        const c = b.cost, expected = [c.input, c.output, c.cacheRead, c.cacheWrite];
        if (expected.some(Boolean) || found.pricing) assert.deepEqual(rates(found.pricing), expected, label);
        if (c.tiers && (found.pricing?.tiers || found.pricingTiers)) for (const [i,t] of c.tiers.entries()) {
          const tier = (found.pricing?.tiers ?? found.pricingTiers)?.[i];
          assert.deepEqual([tier?.inputTokensAbove, ...rates(tier)], [t.inputTokensAbove,t.input,t.output,t.cacheRead,t.cacheWrite], label);
        }
      }
    }
  }
  console.log(provider, counts.join('/')); filesChanged++;
}
assert.deepEqual(totals, { chat: [135,168,225], classifier: [23,7,6], image: [12,18,56] });
assert.deepEqual([filesChanged, moved, clamps], [28, 12, 2520]);
console.log({ filesChanged, totals, moved, clamps, compatibility });
