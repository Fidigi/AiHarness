import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { streamSimple } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { cloudflareAIGatewayAuth, cloudflareWorkersAIAuth } from './node_modules/@earendil-works/pi-ai/dist/providers/cloudflare-auth.js';
import { CloudflareAiGatewayProvider, CloudflareWorkersAiMixedProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const before = process.argv.includes('--before'), api = 'openai-completions';
const accountId = 'synthetic-account', gatewayId = 'synthetic-gateway', sessionId = 'synthetic-affinity';
const calls = [];
globalThis.fetch = async (target, init) => {
  const headers = new Headers(init.headers), body = JSON.parse(init.body);
  calls.push({ url: String(target), auth: headers.get('authorization'), gateway: headers.get('cf-aig-authorization'),
    affinity: ['session_id', 'x-client-request-id', 'x-session-affinity'].map(name => headers.get(name)), body });
  const event = { model: body.model, choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 4 } } };
  return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
try {
  for (const gateway of [false, true]) {
    const type = gateway ? 'cloudflare-ai-gateway' : 'cloudflare-workers-ai', apiKey = `synthetic-${type}`;
    const id = (gateway ? 'workers-ai/' : '') + '@cf/daily-co/phonellm-mini-alpha-2';
    const row = pin => JSON.parse(readFileSync(`/catalogues/${pin}/${type}.json`, 'utf8'))[api][`chat:${id}`];
    assert.equal(row('old'), undefined);
    const model = row('new');
    model.baseUrl = model.baseUrl.replace('{CLOUDFLARE_ACCOUNT_ID}', accountId).replace('{CLOUDFLARE_GATEWAY_ID}', gatewayId);
    const { auth } = await (gateway ? cloudflareAIGatewayAuth() : cloudflareWorkersAIAuth()).resolve({
      credential: { type: 'api_key', key: apiKey, env: { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_GATEWAY_ID: gatewayId } },
      ctx: { env: () => assert.fail('Unexpected environment lookup') }, signal: new AbortController().signal,
    });
    const Provider = gateway ? CloudflareAiGatewayProvider : CloudflareWorkersAiMixedProvider;
    const native = new Provider({ type, accountId, gatewayId, apiKey });
    assert.equal((await native.getAvailableModels()).includes(id), !before);
    if (before) assert.throws(() => native.setConfiguredModel(id), /not supported/);
    else {
      native.setConfiguredModel(id);
      assert.equal(native.getSpecializedModels().some(m => m.virtual), false);
      const metadata = native.getPublishedModels().find(m => m.id === id);
      assert.deepEqual([metadata.name, metadata.contextWindow, metadata.maxOutputTokens, metadata.capabilities.reasoning, metadata.capabilities.imageInput],
        [model.name, model.contextWindow, model.maxTokens, model.reasoning, model.input.includes('image')]);
    }
    for (const [size, maxTokens, tool, cacheRetention] of [[5], [5, 64, true, 'long'], [5, 262140, false, 'none'], [140000], [735000], [875000]]) {
      const user = { role: 'user', content: 'x'.repeat(size), timestamp: 0 };
      const tools = tool ? [{ name: 'echo', description: 'echo', parameters: { type: 'object', properties: {}, required: [] } }] : undefined;
      const systemPrompt = tool ? 'guard' : undefined;
      const result = await streamSimple(model, normalizeContext({ messages: [user], tools, systemPrompt }), {
        ...auth,
        maxTokens, sessionId, cacheRetention, maxRetries: 0,
      }).result();
      assert.equal(result.stopReason, 'stop', result.errorMessage);
      const expected = calls.at(-1);
      assert.equal(expected.url, `${model.baseUrl}/chat/completions`);
      if (before) { console.log(type, size, expected.affinity, { ...expected.body, messages: tool ? expected.body.messages : undefined, tools: expected.body.tools?.[0]?.function }); continue; }
      let reply;
      await native.streamChat([{ ...user, id: 'public', timestamp: new Date(0) }], () => {}, value => { reply = value; }, undefined,
        { sessionId, cacheRetention, maxTokens, systemPrompt, tools, thinking: 'max' });
      assert.equal(reply.content, 'ok');
      assert.equal(reply.usage.totalTokens, 12);
      assert.ok(Math.abs(reply.usage.costUsd - result.usage.cost.total) < 1e-14);
      const actual = calls.at(-1);
      assert.equal(actual.auth, gateway ? null : `Bearer ${apiKey}`);
      assert.equal(actual.gateway, gateway ? `Bearer ${apiKey}` : null);
      assert.deepEqual(actual, expected);
    }
  }
  assert.equal(calls.length, before ? 12 : 24);
  console.log({ before, requests: calls.length });
} finally { await closeProviderNetworkDispatchers(); }
