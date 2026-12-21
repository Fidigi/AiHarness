// Compare opaque replay before admission or with --approved. No AWS transport.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { stream, streamSimple } from './package/dist/api/bedrock-converse-stream.js';
import { clampThinkingLevel, getSupportedThinkingLevels as levels } from './package/dist/models.js';
import { getSupportedThinkingLevels, streamProviderTurn, ExtensionRegistry } from '/app/packages/core/dist/index.js';
const approved = process.argv.includes('--approved');
import { BedrockProvider, JsonlSessionStore, SessionManager, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';
import { bedrockFrame as frame } from '/app/tests/fixtures/bedrock-event-stream.ts';
const api = 'bedrock-converse-stream', slots = ['original','key','endpoint'];
const catalogue = JSON.parse(await readFile('/catalogues/new/amazon-bedrock.json', 'utf8'))[api];
const added = ['au.anthropic.claude-sonnet-5-5', 'ca.anthropic.claude-sonnet-5-5', 'ca.anthropic.claude-haiku-5-5', 'global.amazon.ergo-1.0', 'us.amazon.ergo-1.0'];
const host = slot => `synthetic-${slot === 'endpoint' ? 'b' : 'a'}.invalid`;
const key = slot => `synthetic-only-${slot === 'key' ? 'b' : 'a'}`;
const signature = 'synthetic-reasoning-signature', opaque = Uint8Array.of(0,255,1);
const delta = (contentBlockIndex, delta) => ({ contentBlockDelta: { contentBlockIndex, delta } });
const stop = contentBlockIndex => ({ contentBlockStop: { contentBlockIndex } });
const events = [{ messageStart: { role: 'assistant' } }, delta(0, { reasoningContent: { text: 'consider' } }),
  delta(0, { reasoningContent: { signature } }), stop(0), delta(1, { reasoningContent: { redactedContent: opaque } }), stop(1),
  delta(2, { text: 'done' }), stop(2), { messageStop: { stopReason: 'end_turn' } }, { metadata: { usage: { inputTokens: 7, outputTokens: 2, totalTokens: 9 } } }];
const bytes = Buffer.concat(events.map(event => {
  const [name, data] = Object.entries(event)[0];
  return frame(name, JSON.parse(JSON.stringify(data, (_, value) => value instanceof Uint8Array ? Buffer.from(value).toString('base64') : value)));
}));
const pi = [], native = [], commands = [], bodies = [];
let selected;
BedrockRuntimeClient.prototype.send = async function (command) {
  assert.equal((await this.config.token()).token, key(selected));
  assert.equal((await this.config.endpoint()).hostname, host(selected));
  commands.push(command.input); pi.push(command.input.messages); return { $metadata: { httpStatusCode: 200 }, stream: events };
};
globalThis.fetch = async (target, init) => {
  assert.equal(new URL(target).hostname, host(selected));
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key(selected)}`);
  bodies.push({ modelId: decodeURIComponent(new URL(target).pathname.split('/')[2]), ...JSON.parse(init.body) });
  native.push(bodies.at(-1).messages);
  return new Response(bytes, { headers: { 'content-type': 'application/vnd.amazon.eventstream' } });
};
const root = await mkdtemp('/tmp/bedrock-replay-'), store = new JsonlSessionStore(root);
try {
  for (const id of [...added, 'us.anthropic.claude-sonnet-5-5', 'amazon.nova-2-lite-v1:0']) {
    const model = catalogue[`chat:${id}`], claude = id.includes('anthropic.claude');
    const user = { role: 'user', content: 'hello', timestamp: 0 }, admitted = approved || !added.includes(id);
    const send = async (slot, assistant, nativeMessages) => {
      selected = slot;
      const config = { apiKey: key(slot), baseUrl: `https://${host(slot)}` };
      const result = await stream({ ...model, baseUrl: config.baseUrl }, { messages: assistant ? [user, assistant, user] : [user] },
        { apiKey: config.apiKey, env: {}, maxTokens: 64, cacheRetention: 'none' }).result();
      assert.equal(result.stopReason, 'stop', result.errorMessage);
      let answer;
      const owner = new BedrockProvider({ type: 'bedrock', model: id, region: 'us-east-1', ...config });
      assert.equal(owner.getPublishedModels().some(row => row.id === id), admitted);
      await owner.streamChat(nativeMessages, () => {}, value => { answer = value; }, undefined, { maxTokens: 64, cacheRetention: 'none' });
      assert.equal(answer.content, 'done');
      return { result, answer };
    };
    let manager = new SessionManager({ store }); const session = await manager.create();
    await manager.addMessage(session.id, { role: 'user', content: 'hello' });
    const { result, answer } = await send('original', undefined, session.messages);
    await manager.addMessage(session.id, { role: 'assistant', content: answer.content, provider: 'bedrock', api, model: id, blocks: answer.blocks });
    manager = new SessionManager({ store }); await manager.loadFromStore(session.id);
    await manager.addMessage(session.id, { role: 'user', content: 'hello' });
    const journal = await readFile(`${root}/${session.id}.jsonl`, 'utf8');
    assert(!journal.includes('synthetic-only-'));
    assert.equal(journal.includes('AP8B'), admitted);
    for (const slot of slots) {
      await send(slot, JSON.parse(JSON.stringify(result)), manager.get(session.id).messages);
      const reference = pi.at(-1)[1].content, local = native.at(-1)[1].content;
      assert.equal(reference[0].reasoningContent.reasoningText.signature, claude ? signature : undefined);
      assert.deepEqual([...reference[1].reasoningContent.redactedContent], [...opaque]);
      if (!admitted) assert.deepEqual(local, [{ text: 'done' }]);
      else {
        assert.equal(local[0].reasoningContent.reasoningText.signature, claude ? signature : undefined);
        assert.deepEqual(local, [{ reasoningContent: { reasoningText: { text: 'consider', ...(claude ? { signature } : {}) } } },
          { reasoningContent: { redactedContent: 'AP8B' } }, { text: 'done' }]);
      }
    }
    console.log({ id, piSignature: claude, piOpaque: true, nativeOpaque: admitted });
  }
  assert.equal(pi.length, 28); assert.equal(native.length, 28);
  console.log({ requests: pi.length + native.length, slots });
  if (approved) {
    selected = 'endpoint';
    const config = { type: 'bedrock', apiKey: key(selected), region: 'us-east-1', baseUrl: `https://${host(selected)}` };
    const extensionRegistry = new ExtensionRegistry(), user = { role: 'user', content: 'probe', timestamp: 0 };
    const project = ({ modelId, inferenceConfig, additionalModelRequestFields, messages }) => ({ modelId, inferenceConfig, additionalModelRequestFields, messages });
    for (const id of added) {
      const model = catalogue[`chat:${id}`], provider = new BedrockProvider({ ...config, model: id });
      const row = provider.getPublishedModels().find(row => row.id === id);
      assert.deepEqual([row.name, row.capabilities.imageInput, row.contextWindow, row.maxOutputTokens],
        [model.name, model.input.includes('image'), model.contextWindow, model.maxTokens]);
      assert.deepEqual(getSupportedThinkingLevels('bedrock', id, undefined, provider), levels(model));
      assert.equal(provider.getSpecializedModels().some(row => row.imageInput), false);
      for (const thinking of [undefined, 'off', 'high', 'max']) {
        const cacheRetention = thinking === 'high' ? 'long' : 'short';
        const level = thinking && clampThinkingLevel(model, thinking);
        const result = await streamSimple({ ...model, baseUrl: config.baseUrl }, { messages: [user] }, {
          apiKey: config.apiKey, env: {}, reasoning: level === 'off' ? undefined : level, cacheRetention }).result();
        assert.equal(result.stopReason, 'stop', result.errorMessage);
        await streamProviderTurn({ provider, providerName: 'bedrock', model: id, messages: [{ ...user, id: 'public', timestamp: new Date(0) }],
          extensionRegistry, tools: [], thinking, cacheRetention, maxRetries: 0 });
        assert.deepEqual(JSON.parse(JSON.stringify(project(bodies.at(-1)))), JSON.parse(JSON.stringify(project(commands.at(-1)))));
      }
    }
    assert.equal(pi.length, 48); assert.equal(native.length, 48);
    console.log({ hostPairs: 20, totalRequests: pi.length + native.length });
  }
} finally { await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
