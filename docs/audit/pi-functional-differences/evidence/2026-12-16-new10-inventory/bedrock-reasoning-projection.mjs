import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { stream as piStream } from './package/dist/api/bedrock-converse-stream.js';
import { normalizeContext } from './package/dist/utils/transcript.js';
import { BedrockProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';
import { bedrockText } from '/app/tests/fixtures/bedrock-event-stream.ts';

const catalogue = JSON.parse(readFileSync('/catalogues/new/amazon-bedrock.json', 'utf8'))['bedrock-converse-stream'];
const ids = [...['global', 'in', 'us'].flatMap(region => [`${region}.moonshotai.kimi-k3`, `${region}.moonshotai.kimi-k3.1`]),
  'global.zai.glm-5.3', 'us.zai.glm-5.3'];
const levels = [undefined, 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const token = 'disposable-bedrock-reasoning-peer';
const usage = { inputTokens: 7, outputTokens: 2, totalTokens: 12, cacheReadInputTokens: 3 };
const aws = [], native = [];
BedrockRuntimeClient.prototype.send = async function (command) {
  assert.equal((await this.config.token()).token, token);
  aws.push(command.input);
  return { $metadata: { httpStatusCode: 200 }, stream: [
    { messageStart: { role: 'assistant' } }, { contentBlockDelta: { contentBlockIndex: 0, delta: { text: 'reply' } } },
    { contentBlockStop: { contentBlockIndex: 0 } }, { messageStop: { stopReason: 'end_turn' } }, { metadata: { usage } },
  ] };
};
globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  assert.equal(url.origin, 'https://bedrock-runtime.us-east-1.amazonaws.com');
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${token}`);
  assert.equal(init.method, 'POST');
  const [, modelId] = /^\/model\/([^/]+)\/converse-stream$/u.exec(url.pathname);
  native.push({ modelId: decodeURIComponent(modelId), ...JSON.parse(init.body) });
  return new Response(bedrockText('reply', 'end_turn', usage), { headers: { 'content-type': 'application/vnd.amazon.eventstream' } });
};
const project = ({ modelId, messages, inferenceConfig, additionalModelRequestFields }) => ({ modelId,
  messages: JSON.parse(JSON.stringify(messages, (key, value) => key === 'redactedContent' && value instanceof Uint8Array
    ? Buffer.from(value).toString('base64') : value)), inferenceConfig, additionalModelRequestFields,
});
const tool = { name: 'echo', description: 'Echo', parameters: { type: 'object', properties: { value: { type: 'number' } }, required: ['value'] } };
try {
  for (const id of ids) {
    const model = catalogue[`chat:${id}`], provider = new BedrockProvider({ type: 'bedrock', apiKey: token, model: id, region: 'us-east-1' });
    const declared = provider.getPublishedModels().find(row => row.id === id);
    assert.deepEqual({ name: declared.name, context: declared.contextWindow, output: declared.maxOutputTokens,
      image: declared.capabilities.imageInput, effort: declared.thinkingLevelMap,
      price: Object.values(declared.pricing),
    }, { name: model.name, context: model.contextWindow, output: model.maxTokens, image: model.input.includes('image'),
      effort: model.thinkingLevelMap ?? {}, price: [model.cost.input, model.cost.output, model.cost.cacheRead, model.cost.cacheWrite],
    });
    const piUser = { role: 'user', content: 'probe', timestamp: 0 };
    const user = { ...piUser, id: 'public-user', timestamp: new Date(0) };
    const piOwner = { role: 'assistant', provider: 'amazon-bedrock', api: model.api, model: id, stopReason: 'toolUse', timestamp: 1 };
    const owner = { role: 'assistant', provider: 'bedrock', api: model.api, model: id, timestamp: new Date(1) };
    const piThoughts = [{ type: 'thinking', thinking: 'consider', thinkingSignature: 'synthetic-signature' },
      { type: 'thinking', thinking: '', redacted: true, thinkingSignature: 'AP8=' }];
    const nativeThoughts = [{ type: 'reasoning', text: 'consider', thinkingSignature: 'synthetic-signature' },
      { type: 'reasoning', text: '', redacted: true, thinkingSignature: 'AP8=' }];
    const piHistory = [piUser, { ...piOwner, content: piThoughts.slice(0, 1) }, { ...piOwner, content: [...piThoughts,
      { type: 'text', text: 'answer' }, { type: 'toolCall', id: 'call', name: 'echo', arguments: { value: 1 } },
    ] }, { role: 'toolResult', toolCallId: 'call', toolName: 'echo', content: [{ type: 'text', text: 'result' }], isError: false, timestamp: 2 }];
    const nativeHistory = [user, { ...owner, id: 'thought-only', content: '', blocks: nativeThoughts.slice(0, 1) },
      { ...owner, id: 'answer', content: 'answer', blocks: [...nativeThoughts, { type: 'text', text: 'answer' },
        { type: 'tool_call', id: 'call', name: 'echo', input: { value: 1 } },
      ] }, { role: 'tool', id: 'tool', toolCallId: 'call', name: 'echo', content: 'result', timestamp: new Date(2) }];
    for (const thinking of levels) {
      const p = await piStream(model, normalizeContext({ messages: piHistory, tools: [tool] }), { apiKey: token, maxTokens: 64,
        cacheRetention: 'none', reasoning: thinking === 'off' ? undefined : thinking, env: {} }).result();
      assert.equal(p.stopReason, 'stop', p.errorMessage);
      let n;
      await provider.streamChat(nativeHistory, () => {}, value => { n = value; }, undefined,
        { tools: [tool], maxTokens: 64, cacheRetention: 'none', thinking });
      assert.equal(n.content, p.content[0].text);
      assert.equal(n.usage.totalTokens, p.usage.totalTokens);
      assert.ok(Math.abs(n.usage.costUsd - p.usage.cost.total) < 1e-12);
      assert.deepEqual(project(native.at(-1)), project(aws.at(-1)), `${id}:${thinking}`);
      assert.equal(native.at(-1).messages.flatMap(message => message.content).some(block => block.reasoningContent), !id.includes('kimi-k3'));
    }
  }
  assert.equal(aws.length, 64);
  assert.equal(native.length, 64);
  console.log(JSON.stringify({ models: ids, pairs: aws.length, projectedMismatches: 0 }));
} finally { await closeProviderNetworkDispatchers(); }
