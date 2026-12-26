import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { streamSimple as old } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as oldContext } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { streamSimple as current } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as currentContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { QwenTokenPlanProvider, QwenTokenPlanCnProvider, QwenTokenPlanIndividualProvider } from '/app/packages/core/dist/index.js';

const read = async (version, plan) => JSON.parse(await readFile(`/catalogues/${version}/${plan}.json`, 'utf8'))['openai-completions'];
const baseUrl = 'http://127.0.0.1:49121/owned/v1', apiKey = 'synthetic-plan-probe';
const user = { role: 'user', content: 'probe', timestamp: 0 };
const calls = [];
globalThis.fetch = async (url, init) => {
  assert.equal(String(url), `${baseUrl}/chat/completions`);
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
  const { model, enable_thinking, reasoning_effort, max_completion_tokens, max_tokens, store } = JSON.parse(init.body);
  calls.push({ model, enable_thinking, reasoning_effort, max_completion_tokens, max_tokens, store });
  const frame = { choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 2 } };
  return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
const plans = { 'qwen-token-plan': QwenTokenPlanProvider, 'qwen-token-plan-cn': QwenTokenPlanCnProvider,
  'qwen-token-plan-individual': QwenTokenPlanIndividualProvider };
let triples = 0;
for (const [plan, Adapter] of Object.entries(plans)) {
  const previous = await read('old', plan), latest = await read('new', plan);
  const provider = new Adapter({ type: plan, baseUrl, apiKey });
  const models = ['deepseek-v4-flash-0731', 'deepseek-v4-pro-0813'];
  if (plan !== 'qwen-token-plan-individual') models.push('kimi-k2.7-code');
  else assert.throws(() => provider.setConfiguredModel('kimi-k2.7-code'));
  for (const model of models) {
    const before = previous[`chat:${model}`], after = latest[`chat:${model}`], kimi = model === 'kimi-k2.7-code';
    const row = provider.getPublishedModels().find(entry => entry.id === model);
    assert.deepEqual([row.contextWindow, row.maxOutputTokens, row.thinkingLevelMap, row.pricing], [after.contextWindow, after.maxTokens, after.thinkingLevelMap, undefined]);
    assert.equal(before.baseUrl, after.baseUrl);
    for (const thinking of kimi ? ['high'] : ['low', 'off', 'max']) {
      for (const [profile, stream, context] of [[before, old, oldContext], [after, current, currentContext]]) {
        const answer = await stream({ ...profile, baseUrl }, context({ messages: [user] }),
          { apiKey, reasoning: thinking, maxTokens: kimi ? undefined : 64, fetch: globalThis.fetch, maxRetries: 0 }).result();
        assert.equal(answer.stopReason, 'stop', answer.errorMessage);
      }
      let reply;
      await provider.streamChat([{ ...user, id: 'user', timestamp: new Date(0) }], () => {}, answer => { reply = answer; }, error => { throw error; },
        { model, maxTokens: kimi ? undefined : 64, thinking });
      assert.equal(reply.content, 'ok'); assert.equal(reply.usage.costUsd, undefined);
      const [a, b, native] = calls.slice(-3);
      assert.deepEqual(native, b, `${plan}/${model}/${thinking}`);
      if (kimi) {
        assert.deepEqual([before.maxTokens, after.maxTokens], [262144, 16384]);
        // Pi's simple facade reserves 4096 tokens plus two estimated input tokens for 'probe'.
        assert.deepEqual([a.max_completion_tokens, b.max_completion_tokens], [262144 - 4096 - 2, 16384]);
      }
      else assert.deepEqual([a.reasoning_effort, b.reasoning_effort], thinking === 'max' ? ['max', 'max'] : ['high', 'low']);
      triples++;
    }
  }
}
// Do not dispatch or alias a fourth credential namespace: check the released rows separately.
for (const pin of ['old', 'new']) {
  const cn = await read(pin, 'qwen-token-plan-cn'), individual = await read(pin, 'qwen-token-plan-individual-cn');
  assert.equal(Object.keys(individual).length, 13);
  for (const [id, row] of Object.entries(individual)) assert.deepEqual({ ...row, provider: 'qwen-token-plan-cn' }, cn[id]);
}
assert.equal(triples, 20); assert.equal(calls.length, 60);
console.log(JSON.stringify({ plans: Object.keys(plans), triples, requests: calls.length, individualCnDeclarationsOnly: 26 }));
