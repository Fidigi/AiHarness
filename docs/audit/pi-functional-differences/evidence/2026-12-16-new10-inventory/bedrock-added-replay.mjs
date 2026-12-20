// Compare opaque replay on exact model IDs before adding their native profiles. No AWS transport.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { stream } from './package/dist/api/bedrock-converse-stream.js';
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
const pi = [], native = [];
let selected;
BedrockRuntimeClient.prototype.send = async function (command) {
  assert.equal((await this.config.token()).token, key(selected));
  assert.equal((await this.config.endpoint()).hostname, host(selected));
  pi.push(command.input.messages); return { $metadata: { httpStatusCode: 200 }, stream: events };
};
globalThis.fetch = async (target, init) => {
  assert.equal(new URL(target).hostname, host(selected));
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key(selected)}`);
  native.push(JSON.parse(init.body).messages);
  return new Response(bytes, { headers: { 'content-type': 'application/vnd.amazon.eventstream' } });
};
const root = await mkdtemp('/tmp/bedrock-replay-'), store = new JsonlSessionStore(root);
try {
  for (const id of [...added, 'us.anthropic.claude-sonnet-5-5', 'amazon.nova-2-lite-v1:0']) {
    const model = catalogue[`chat:${id}`], claude = id.includes('anthropic.claude');
    const user = { role: 'user', content: 'hello', timestamp: 0 };
    const send = async (slot, assistant, nativeMessages) => {
      selected = slot;
      const config = { apiKey: key(slot), baseUrl: `https://${host(slot)}` };
      const result = await stream({ ...model, baseUrl: config.baseUrl }, { messages: assistant ? [user, assistant, user] : [user] },
        { apiKey: config.apiKey, env: {}, maxTokens: 64, cacheRetention: 'none' }).result();
      assert.equal(result.stopReason, 'stop', result.errorMessage);
      let answer;
      const owner = new BedrockProvider({ type: 'bedrock', model: id, region: 'us-east-1', ...config });
      assert.equal(owner.getPublishedModels().some(row => row.id === id), !added.includes(id));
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
    assert.equal(journal.includes('AP8B'), !added.includes(id));
    for (const slot of slots) {
      await send(slot, JSON.parse(JSON.stringify(result)), manager.get(session.id).messages);
      const reference = pi.at(-1)[1].content, local = native.at(-1)[1].content;
      assert.equal(reference[0].reasoningContent.reasoningText.signature, claude ? signature : undefined);
      assert.deepEqual([...reference[1].reasoningContent.redactedContent], [...opaque]);
      if (added.includes(id)) assert.deepEqual(local, [{ text: 'done' }]);
      else {
        assert.equal(local[0].reasoningContent.reasoningText.signature, claude ? signature : undefined);
        assert.equal(local[1].reasoningContent.redactedContent, 'AP8B');
      }
    }
    console.log({ id, piSignature: claude, piOpaque: true, nativeOpaque: !added.includes(id) });
  }
  assert.equal(pi.length, 28); assert.equal(native.length, 28);
  console.log({ requests: pi.length + native.length, slots });
} finally { await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
