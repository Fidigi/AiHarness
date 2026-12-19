import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stream as pi16 } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as context16 } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as pi18 } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as context18 } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { appendOpenAIReasoningDetail, parseOpenAIReasoningDetail } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions-reasoning.js';
import * as core from '/app/packages/core/dist/index.js';

const indexed = process.argv.includes('--indexed');

// Synthetic streamed details only. No configuration, auth store or journal is taken from the caller.
const api = 'openai-completions', first = 'synthetic-index-zero', second = 'synthetic-index-one';
const details = [{ type: 'reasoning.text', index: 0, text: 'first', signature: first },
  { type: 'reasoning.text', index: 1, signature: second }];
const normalized = [details[0], { ...details[1], text: '' }];
const base = port => `http://127.0.0.1:${port}/owned/v1`, key = slot => `synthetic-indexed-key-${slot}`;
const cases = [[49121, 'a'], [49121, 'b'], [49122, 'b']];
const user = content => ({ role: 'user', content, timestamp: 0 });
let receipts = [];
const delta = (fields, finish_reason = null) => ({ choices: [{ index: 0, delta: fields, finish_reason }] });
globalThis.fetch = async (target, init) => {
  const url = new URL(target instanceof Request ? target.url : String(target));
  assert.equal(url.hostname, '127.0.0.1'); assert(url.pathname.endsWith('/chat/completions'));
  const body = JSON.parse(String(init.body)), assistant = body.messages.find(row => row.role === 'assistant');
  receipts.push({ port: Number(url.port), bearer: new Headers(init.headers).get('authorization'), model: body.model, details: assistant?.reasoning_details });
  const events = [...(assistant ? [] : details.map(detail => delta({ reasoning_details: [detail] }))), delta({ content: 'ok' }, 'stop')];
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
};
function check(model, port, slot, expected) {
  assert.deepEqual(receipts.at(-1), { model, port, bearer: `Bearer ${key(slot)}`, details: expected });
}
const shared = 'deepseek-v4-pro';
for (const provider of ['deepseek', 'opencode', 'opencode-go', 'qwen-token-plan']) {
  for (const [pin, stream, context] of [['old', pi16, context16], ['new', pi18, context18]]) {
    const profile = JSON.parse(await readFile(`/catalogues/${pin}/${provider}.json`, 'utf8'))[api][`chat:${shared}`];
    const invoke = async (messages, port, slot) => {
      const answer = await stream({ ...profile, baseUrl: base(port) }, context({ messages }),
        { apiKey: key(slot), fetch: globalThis.fetch, cacheRetention: 'none', maxTokens: 64, maxRetries: 0 }).result();
      assert.equal(answer.stopReason, 'stop', answer.errorMessage);
      return JSON.parse(JSON.stringify(answer));
    };
    const original = await invoke([user('initial')], 49121, 'a'); check(shared, 49121, 'a', undefined);
    for (const [port, slot] of cases) {
      await invoke([user('initial'), original, user('next')], port, slot);
      check(shared, port, slot, pin === 'new' ? normalized : [details[0]]);
    }
  }
}
assert.equal(receipts.length, 32);
const adapters = {
  'ant-ling': core.AntLingProvider, azure: core.AzureCompletionsProvider, baseten: core.BasetenProvider,
  cerebras: core.CerebrasProvider, 'cloudflare-workers-ai': core.CloudflareWorkersAiChatProvider, deepseek: core.DeepSeekProvider,
  fireworks: core.FireworksProvider, groq: core.GroqProvider, huggingface: core.HuggingFaceProvider,
  'moonshot-cn': core.MoonshotCnProvider, moonshot: core.MoonshotProvider, nvidia: core.NvidiaProvider,
  opencode: core.OpenCodeProvider, 'opencode-go': core.OpenCodeGoProvider, together: core.TogetherProvider,
  xiaomi: core.XiaomiProvider, zai: core.ZaiProvider,
};
const plans = {
  'qwen-token-plan': core.QwenTokenPlanProvider, 'qwen-token-plan-cn': core.QwenTokenPlanCnProvider,
  'qwen-token-plan-individual': core.QwenTokenPlanIndividualProvider, 'xiaomi-token-plan-ams': core.XiaomiTokenPlanAmsProvider,
  'xiaomi-token-plan-cn': core.XiaomiTokenPlanCnProvider, 'xiaomi-token-plan-sgp': core.XiaomiTokenPlanSgpProvider,
  'zai-coding-cn': core.ZaiCodingCnProvider,
};
let archives = 0;
const root = await mkdtemp(join(tmpdir(), 'aih-indexed-'));
try {
  const store = new core.JsonlSessionStore(root);
  const results = [];
  for (const [provider, Adapter] of Object.entries(indexed ? { ...adapters, ...plans } : adapters)) {
    const rows = plans[provider] ? core.TOKEN_PLAN_MODELS[provider].map(row => ({ model: row.id }))
      : JSON.parse(await readFile(`/app/tests/fixtures/${provider}-continuation-reference-completions.json`, 'utf8')).rows;
    if (indexed && !plans[provider]) {
      const { indexedCapture } = await import('/app/tests/fixtures/indexed-completion-capture.mjs');
      for (const row of rows) {
        const pinned = [];
        for (const event of row.seedResponseEvents) for (const raw of event.choices[0].delta.reasoning_details ?? []) {
          const parsed = parseOpenAIReasoningDetail(raw);
          if (parsed) appendOpenAIReasoningDetail(pinned, parsed);
        }
        const projected = indexedCapture(row, 'stream').expectedBlocks.find(block => block.type === 'reasoning');
        assert.deepEqual(JSON.parse(projected.thinkingSignature), JSON.parse(JSON.stringify(pinned)));
        archives++;
      }
    }
    const model = rows.find(row => row.model === shared)?.model ?? rows[0].model;
    const invoke = async (messages, port, slot, type = provider) => {
      const instance = new Adapter({ type, model, baseUrl: base(port), apiKey: key(slot) });
      let answer;
      await instance.streamChat(messages, () => {}, value => { answer = value; }, error => { throw error; },
        { model, maxTokens: 64, thinking: 'high', cacheRetention: 'none' });
      assert.equal(answer.content, 'ok'); return answer;
    };
    const manager = new core.SessionManager({ store }), { id } = await manager.create();
    await manager.addMessage(id, { role: 'user', content: 'initial' });
    const original = await invoke(manager.get(id).messages, 49121, 'a'); check(model, 49121, 'a', undefined);
    assert.deepEqual([original.provider, original.api, original.model], [provider, api, model]);
    await manager.addMessage(id, { role: 'assistant', ...original });
    const cold = new core.SessionManager({ store }); await cold.loadFromStore(id);
    const session = cold.get(id), ordinary = JSON.stringify(core.serializeSessionForExport(session));
    assert(!ordinary.includes(first) && !ordinary.includes(second));
    const history = [...session.messages, { ...user('next'), id: 'next', timestamp: new Date(0) }];
    for (const [port, slot] of cases) {
      await invoke(history, port, slot); check(model, port, slot, indexed ? normalized : [details[0]]);
    }
    await invoke(history, 49122, 'b', 'foreign'); check(model, 49122, 'b', undefined);
    if (indexed) {
      const privateExport = JSON.stringify(core.serializeSessionForExport(session, { includeOpaqueContinuations: true }));
      assert(privateExport.includes(first) && privateExport.includes(second));
      for (const change of [{ api: 'openai-responses' }, { model: 'other' }, { metadata: { outputError: 'failed' } }]) {
        await invoke([history[0], { ...history[1], ...change }, history[2]], 49122, 'b'); check(model, 49122, 'b', undefined);
      }
    } else {
      // Predecessor counterfactual only: supply the pinned pair on a detached copy.
      const copy = structuredClone(history);
      copy[1].blocks.find(block => block.type === 'reasoning').thinkingSignature = JSON.stringify(normalized);
      await invoke(copy, 49122, 'b'); check(model, 49122, 'b', normalized);
    }
    results.push({ provider, model });
  }
  if (indexed) {
    assert.equal(archives, 250); assert.equal(results.length, 24); assert.equal(receipts.length, 224);
    console.log(JSON.stringify({ requests: receipts.length, results, archives, oldIndexes: [0], newIndexes: [0, 1],
      nativeCold: [0, 1], changedProxy: [0, 1], foreign: [], failed: [], ordinaryExport: [] }));
  } else {
    assert.equal(receipts.length, 32 + results.length * 6);
    const plan = new core.QwenTokenPlanProvider({ type: 'qwen-token-plan', model: shared, apiKey: key('a'), baseUrl: base(49121) });
    await assert.rejects(plan.streamChat([{ ...user('initial'), id: 'u', timestamp: new Date(0) }], () => {}, undefined,
      error => { throw error; }, { maxTokens: 64 }), /token.plan/i);
    assert.equal(receipts.length, 135);
    console.log(JSON.stringify({ requests: receipts.length, results, oldIndexes: [0], newIndexes: [0, 1], nativeCold: [0],
      changedProxyWithPinnedPair: [0, 1], foreign: [], ordinaryExport: [], tokenPlan: 'refused' }));
  }
} finally { await core.closeProviderNetworkDispatchers(); await rm(root, { recursive: true, force: true }); }
