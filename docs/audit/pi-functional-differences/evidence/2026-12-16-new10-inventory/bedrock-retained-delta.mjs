// Existing native IDs only. Compare the host clamp, then the selected raw ConverseStream requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { stream } from './package/dist/api/bedrock-converse-stream.js';
import { clampThinkingLevel, getSupportedThinkingLevels as levels } from './package/dist/models.js';
import { clampThinkingLevel as oldClamp, calculateCost as oldCost } from '/old/node_modules/@earendil-works/pi-ai/dist/models.js';
import { BedrockProvider, ExtensionRegistry, streamProviderTurn, clampPublishedThinkingLevel, getSupportedThinkingLevels, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';
import { bedrockText } from '/app/tests/fixtures/bedrock-event-stream.ts';
const before = process.argv.includes('--before'), api = 'bedrock-converse-stream';
const read = pin => JSON.parse(readFileSync(`/catalogues/${pin}/amazon-bedrock.json`, 'utf8'))[api];
const old = read('old'), current = read('new'), token = 'synthetic-only-bedrock';
const provider = new BedrockProvider({ type: 'bedrock', apiKey: token, region: 'us-east-1' });
const rows = provider.getPublishedModels(), user = { role: 'user', content: 'probe', timestamp: 0 };
let usage, aws = [], native = [], mandatory = 0, prices = 0;
BedrockRuntimeClient.prototype.send = async function (command) {
  assert.equal((await this.config.token()).token, token); aws.push(command.input);
  return { $metadata: { httpStatusCode: 200 }, stream: [{ messageStart: { role: 'assistant' } },
    { contentBlockDelta: { contentBlockIndex: 0, delta: { text: 'reply' } } }, { contentBlockStop: { contentBlockIndex: 0 } },
    { messageStop: { stopReason: 'end_turn' } }, { metadata: { usage } }] };
};
globalThis.fetch = async (target, init) => {
  const url = new URL(target); assert.equal(url.origin, 'https://bedrock-runtime.us-east-1.amazonaws.com');
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${token}`);
  const [, id] = /^\/model\/([^/]+)\/converse-stream$/u.exec(url.pathname);
  native.push({ modelId: decodeURIComponent(id), ...JSON.parse(init.body) });
  return new Response(bedrockText('reply', 'end_turn', usage), { headers: { 'content-type': 'application/vnd.amazon.eventstream' } });
};
const project = ({ modelId, inferenceConfig, additionalModelRequestFields }) => ({ modelId, inferenceConfig, additionalModelRequestFields });
try {
  for (const [key, profile] of Object.entries(current)) {
    const id = profile.id, previous = old[key], row = rows.find(row => row.id === id);
    if (!previous || !row) continue;
    const gpt = ['openai.gpt-5.4','openai.gpt-5.5'].includes(id);
    if (gpt) {
      assert.equal(previous.contextWindow, 1000000); assert.equal(profile.contextWindow, 1050000);
      assert.equal(row.contextWindow, before ? previous.contextWindow : profile.contextWindow); prices++;
    } else if (previous.thinkingLevelMap?.off !== null && profile.thinkingLevelMap?.off === null && id.endsWith('5-5')) {
      assert.equal(oldClamp(previous, 'off'), 'off'); assert.equal(clampThinkingLevel(profile, 'off'), 'minimal'); mandatory++;
    } else continue;
    const available = getSupportedThinkingLevels('bedrock', id, undefined, provider);
    assert.deepEqual(available, levels(before ? previous : profile));
    for (const [requested, gross] of gpt ? [['off',271999], ['high',272000], ['xhigh',272001]] : [[undefined,10], ['off',10], ['high',10], ['max',10]]) {
      usage = { inputTokens: gross - 4, cacheReadInputTokens: 3, cacheWriteInputTokens: 1, outputTokens: 2, totalTokens: gross + 2 };
      const level = requested && clampThinkingLevel(profile, requested);
      const pi = await stream(profile, { messages: [user] }, { apiKey: token, maxTokens: 64, cacheRetention: 'none', reasoning: level === 'off' ? undefined : level, env: {} }).result();
      assert.equal(pi.stopReason, 'stop', pi.errorMessage);
      let reply;
      await provider.streamChat([{ ...user, id: 'public', timestamp: new Date(0) }], () => {}, value => { reply = value; }, undefined,
        { model: id, maxTokens: 64, cacheRetention: 'none', thinking: requested && clampPublishedThinkingLevel(requested, available) });
      assert.equal(reply.usage.totalTokens, gross + 2);
      const prior = oldCost(previous, structuredClone(pi.usage)).total;
      // Only effort changed on Claude. The two unprefixed local tariffs predate both pins.
      const expected = id === 'anthropic.claude-opus-5-5' ? 0.0000696 : id === 'anthropic.claude-sonnet-5-5' ? 0.0000348
        : before ? prior : pi.usage.cost.total;
      assert.ok(Math.abs(reply.usage.costUsd - expected) < 1e-12, id);
      assert.equal(pi.usage.cost.total > prior + 1e-12, gpt && gross > 272000);
      if (before && !gpt && requested === 'off') {
        assert.equal(native.at(-1).additionalModelRequestFields, undefined);
        assert.equal(aws.at(-1).additionalModelRequestFields.output_config.effort, 'low');
      } else assert.deepEqual(project(native.at(-1)), project(aws.at(-1)));
    }
  }
  const pairs = before ? 46 : 50; // AU Sonnet existed on both pins; CA Sonnet only on 1.8.
  assert.equal(mandatory, before ? 10 : 11); assert.equal(prices, 2); assert.equal(aws.length, pairs); assert.equal(native.length, pairs);
  console.log({ before, mandatory, prices, pairs: aws.length, calls: aws.length + native.length });
  if (!before) {
    class Derived extends BedrockProvider {}
    const derived = new Derived({ type: 'bedrock', apiKey: token, region: 'us-east-1' });
    const messages = [{ ...user, id: 'public', timestamp: new Date(0) }];
    const models = rows.filter(row => row.id.endsWith('5-5') && row.thinkingLevelMap?.off === null);
    assert.equal(models.length, 12);
    for (const { id } of models) {
      for (const [source, thinking, contextBudget] of [[provider, 'off'], [provider, 'off', { contextWindow: 1000000, reserveTokens: 4096 }],
        [provider, undefined], [derived, 'off']]) {
        await streamProviderTurn({ provider: source, providerName: 'bedrock', model: id, messages, tools: [], extensionRegistry: new ExtensionRegistry(),
          thinking, contextBudget, maxTokens: 64, cacheRetention: 'none' });
        assert.equal(native.at(-1).additionalModelRequestFields?.output_config?.effort, source === provider && thinking === 'off' ? 'low' : undefined);
      }
      await provider.streamChat(messages, () => {}, undefined, undefined, { model: id, thinking: 'off', maxTokens: 64 });
      assert.equal(native.at(-1).additionalModelRequestFields, undefined);
    }
    assert.equal(native.length, 110); console.log({ hostAndRawControls: native.length - pairs });
  }
} finally { await closeProviderNetworkDispatchers(); }
