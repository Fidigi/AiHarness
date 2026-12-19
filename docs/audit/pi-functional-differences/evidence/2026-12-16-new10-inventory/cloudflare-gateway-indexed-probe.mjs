import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stream as pi16 } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as context16 } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as pi18 } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as context18 } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { CloudflareAiGatewayProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

const model = 'workers-ai/@cf/openai/gpt-oss-120b', provider = 'cloudflare-ai-gateway', api = 'openai-completions';
const user = { role: 'user', content: 'hello', timestamp: 0 };
const pair = [{ type: 'reasoning.text', index: 0, text: 'first', signature: 'synthetic-zero' },
  { type: 'reasoning.text', index: 1, signature: 'synthetic-one' }];
const normalized = [pair[0], { ...pair[1], text: '' }];
const original = { key: 'dummy-gateway-a', port: 49121, tenant: 'dummy-tenant-a' };
const scopes = { same: original, key: { ...original, key: 'dummy-gateway-b' },
  endpoint: { ...original, port: 49122 }, tenant: { ...original, tenant: 'dummy-tenant-b' } };
const base = scope => `http://127.0.0.1:${scope.port}/gateway`;
const headers = scope => ({ 'x-tenant': scope.tenant, 'cf-aig-authorization': `Bearer ${scope.key}` });
const calls = [];
globalThis.fetch = async (target, init) => {
  const request = JSON.parse(String(init.body)), history = request.messages.filter(row => row.role === 'assistant');
  const h = new Headers(init.headers);
  assert.equal(request.model, model);
  calls.push({ url: String(target), tenant: h.get('x-tenant'), key: h.get('cf-aig-authorization'), history });
  const events = [...(history.length ? [] : pair.map(detail => ({ choices: [{ index: 0, delta: { reasoning_details: [detail] } }] }))),
    { choices: [{ index: 0, delta: { content: 'public' }, finish_reason: 'stop' }] }];
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
};
const record = {}, indexed = process.argv.includes('--indexed');
try {
  for (const [pin, stream, context] of [['old', pi16, context16], ['new', pi18, context18], ['native']]) {
    const profile = stream && JSON.parse(await readFile(`/catalogues/${pin}/${provider}.json`, 'utf8'))[api][`chat:${model}`];
    const send = async (scope, previous) => {
      const messages = previous ? [user, previous, user] : [user];
      const result = stream ? await stream({ ...profile, baseUrl: base(scope) + '/compat' }, context({ messages }),
        { headers: headers(scope), maxRetries: 0, fetch: globalThis.fetch, cacheRetention: 'none', maxTokens: 64 }).result()
        : await new CloudflareAiGatewayProvider({ type: provider, model, baseUrl: base(scope), apiKey: scope.key,
          customHeaders: { 'x-tenant': scope.tenant } }).chat(messages.map((row, i) => ({ ...row, id: String(i), timestamp: new Date(0) })), { maxTokens: 64 });
      if (stream) assert.equal(result.stopReason, 'stop', result.errorMessage);
      else assert.equal(result.content, 'public');
      const { history, ...receipt } = calls.at(-1);
      assert.deepEqual(receipt, { url: base(scope) + '/compat/chat/completions', tenant: scope.tenant, key: `Bearer ${scope.key}` });
      assert.equal(history.length, previous ? 1 : 0);
      return JSON.parse(JSON.stringify(stream ? result : { role: 'assistant', ...result }));
    };
    const seed = await send(original);
    record[pin] = {};
    for (const [name, scope] of Object.entries(scopes)) {
      await send(scope, seed);
      const row = calls.at(-1).history[0];
      assert.equal(row.content, 'public');
      const wanted = pin === 'old' ? [pair[0]] : pin === 'new' || indexed ? normalized : name === 'same' ? [pair[0]] : undefined;
      assert.deepEqual(row.reasoning_details, wanted);
      record[pin][name] = row.reasoning_details?.map(detail => detail.index) ?? [];
    }
  }
  assert.equal(calls.length, 15);
  console.log(JSON.stringify({ requests: calls.length, model, indexes: record }));
} finally { await closeProviderNetworkDispatchers(); }
