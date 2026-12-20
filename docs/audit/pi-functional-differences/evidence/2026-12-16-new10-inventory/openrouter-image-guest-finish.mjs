// With a DeepSeek chat, does the SDK error also reach a script using another configured provider?
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { ModelRuntime } from './node_modules/@earendil-works/pi-coding-agent/dist/core/model-runtime.js';
import { executeCodemode } from './node_modules/@earendil-works/pi-coding-agent/dist/extensions/codemode/execute.js';
import { closeProviderNetworkDispatchers, runCodemode } from '/app/packages/core/dist/index.js';
import { createConfiguredProviders, getConfiguredSpecializedProviders } from '/app/packages/cli/dist/providers/configured-providers.js';
const root = await mkdtemp('/tmp/aih-finish-guest-'), key = 'synthetic-only-router', chatKey = 'synthetic-only-deepseek';
const approved = process.argv.includes('--approved');
const id = 'google/gemini-2.5-flash-image';
let calls = 0, reason;
globalThis.fetch = async (target, init) => {
  assert.equal(String(target), 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key}`); assert.equal(JSON.parse(init.body).model, id); calls++;
  return Response.json({ choices: [{ finish_reason: 'error', native_finish_reason: reason, message: {} }], usage: { prompt_tokens: 4, completion_tokens: 1 } });
};
try {
  const runtime = await ModelRuntime.create({ authPath: `${root}/auth.json`, modelsPath: null, allowModelNetwork: false });
  await runtime.setRuntimeApiKey('deepseek', chatKey); await runtime.setRuntimeApiKey('openrouter', key);
  const current = runtime.getModelOfType('chat', 'deepseek', 'deepseek-v4-pro'); assert(current);
  const providers = createConfiguredProviders({ OPENROUTER_API_KEY: key, DEEPSEEK_API_KEY: chatKey });
  const sources = () => getConfiguredSpecializedProviders(providers);
  for (reason of ['IMAGE_SAFETY', 'VENDOR_CODE_9', 'private peer note']) {
    const code = `const r = await models.generateImages({ provider: 'openrouter', id: '${id}' }, {input:[{type:'text',text:'pixel'}]});return r.errorMessage;`;
    const reference = await executeCodemode('synthetic-call', { code }, undefined, undefined, { tools: [], model: current, modelRegistry: runtime,
      sessionManager: { getSessionId: () => 'synthetic-session', getBranch: () => [] } }, { models: true });
    assert(!reference.isError, JSON.stringify(reference)); assert(JSON.stringify(reference.content).includes(reason), JSON.stringify(reference));
    for (const owner of ['openrouter', 'deepseek']) {
      const model = owner === 'deepseek' ? `openrouter::${id}` : id;
      const guest = await runCodemode({ code: `try {await models.generateImages({model:'${model}',prompt:'pixel'});}catch(e){return e.message;}`,
        context: { provider: providers.get(owner), specializedProviders: sources }, tools: () => [], execute: async () => { throw Error('unexpected tool'); } });
      assert(!guest.isError, guest.content);
      if (approved && reason !== 'private peer note') assert(guest.content.endsWith(`Provider finish_reason: error (native_finish_reason: ${reason})`), guest.content);
      else { assert.match(guest.content, /Specialized model operation failed or was cancelled/); assert(!guest.content.includes(reason)); }
      assert(!JSON.stringify(guest.details).includes(reason)); assert.equal(guest.details.usage.totalTokens, 5);
      assert.equal(guest.details.nestedCalls.length, 1); assert.equal(guest.details.nestedCalls[0].state, 'failed'); assert.equal(guest.blocks, undefined);
    }
  }
  assert.equal(calls, 9); console.log({ calls, piAuxiliaryCodes: 3, nativeSelectedCodes: approved ? 2 : 0, nativeAuxiliaryCodes: approved ? 2 : 0 });
} finally { await closeProviderNetworkDispatchers(); await rm(root, { recursive: true, force: true }); }
