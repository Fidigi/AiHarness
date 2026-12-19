import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelRuntime } from './node_modules/@earendil-works/pi-coding-agent/dist/core/model-runtime.js';
import { executeCodemode } from './node_modules/@earendil-works/pi-coding-agent/dist/extensions/codemode/execute.js';
import { BasetenProvider, OpenCodeGoProvider, OpenCodeProvider, SessionManager, closeProviderNetworkDispatchers, runCodemode } from '/app/packages/core/dist/index.js';

const owned = process.argv.includes('--owned');

const targets = [
  { provider: 'opencode', model: 'jev-1.13', url: 'https://opencode.ai/inference/systemone/v1/systemone', Adapter: OpenCodeProvider },
  { provider: 'opencode-go', model: 'gpt-6-luna-decision', url: 'https://opencode.ai/inference/go/systemone/v1/systemone', Adapter: OpenCodeGoProvider },
  { provider: 'baseten', model: 'decision-models/baseten-bison-latest', url: 'https://inference.baseten.co/v1/systemone', Adapter: BasetenProvider },
];
const key = provider => `disposable-affinity-${provider}`;
const sessions = ['synthetic-session-finance-a', 'synthetic-session-finance-b'];
const forged = 'synthetic-untrusted-guest-session';
const explicit = 'synthetic-operator-selected-header';
const ctx = { state: { sample: true }, questions: { approved: { type: 'bool', instructions: 'Approved?', criteria: { true: 'true', false: 'false' } } } };
const root = await mkdtemp(join(tmpdir(), 'aih-classifier-affinity-'));
const calls = [];
globalThis.fetch = async (target, init) => {
  const url = String(target instanceof Request ? target.url : target), row = targets.find(item => item.url === url);
  assert(row, 'unexpected synthetic endpoint');
  assert.equal(init?.method, 'POST');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('authorization'), `Bearer ${key(row.provider)}`);
  assert.deepEqual(JSON.parse(String(init.body)), { model: row.model, state: ctx.state,
    questions: { approved: { ...ctx.questions.approved, type: 'noul' } } });
  const sessionHeader = headers.get('x-opencode-session');
  assert.notEqual(sessionHeader, forged);
  calls.push({ provider: row.provider, sessionHeader });
  return Response.json({ answers: { approved: { type: 'noul', noul: 0.75 } }, usage: { input_tokens: 10, output_tokens: 2 } });
};

try {
  const runtime = await ModelRuntime.create({ authPath: join(root, 'auth.json'), modelsPath: null, allowModelNetwork: false });
  for (const { provider } of targets) await runtime.setRuntimeApiKey(provider, key(provider));
  for (const row of targets) {
    const model = runtime.getModelOfType('classifier', row.provider, row.model);
    assert(model, `missing pinned ${row.provider} classifier`);
    const direct = await runtime.classify(model, ctx);
    assert.equal(direct.stopReason, 'stop', direct.errorMessage);
    assert.equal(direct.answers.approved.probability, 0.75);
    assert.deepEqual(calls.at(-1), { provider: row.provider, sessionHeader: null });
    const native = new row.Adapter({ type: row.provider, apiKey: key(row.provider) });
    const noGenerated = await native.classifyNativeQuestions({ model: row.model, ...ctx });
    assert.equal(noGenerated.stopReason, 'stop', noGenerated.errorMessage);
    assert.deepEqual(calls.at(-1), { provider: row.provider, sessionHeader: null });
    if (row.provider === 'baseten') continue;
    const configured = new row.Adapter({ type: row.provider, apiKey: key(row.provider), customHeaders: { 'X-OpenCode-Session': explicit } });
    const configuredResult = await configured.classifyNativeQuestions({ model: row.model, ...ctx });
    assert.equal(configuredResult.stopReason, 'stop', configuredResult.errorMessage);
    assert.deepEqual(calls.at(-1), { provider: row.provider, sessionHeader: explicit });
  }
  for (const id of sessions) {
    const before = calls.length;
    const code = targets.map(row => {
      const descriptor = { provider: row.provider, id: row.model, baseUrl: 'https://untrusted.invalid', sessionId: forged,
        headers: { 'x-opencode-session': forged } };
      return `{ const result = await models.classify(${JSON.stringify(descriptor)}, ${JSON.stringify(ctx)});
        if (result.stopReason !== 'stop' || result.answers.approved.probability !== 0.75) throw Error(result.errorMessage ?? 'invalid result'); }`;
    }).join('\n');
    const result = await executeCodemode('synthetic-affinity-call', { code }, undefined, undefined, {
      tools: [], modelRegistry: runtime, sessionManager: { getSessionId: () => id, getBranch: () => [] },
    }, { models: true });
    assert(!result.isError, JSON.stringify(result));
    assert.deepEqual(calls.slice(before), targets.map(row => ({ provider: row.provider,
      sessionHeader: row.provider === 'baseten' ? null : id })));
  }
  assert.equal(calls.length, 14);
  if (owned) {
    const manager = new SessionManager();
    const [zen, go, baseten] = targets.map(row => new row.Adapter({ type: row.provider, apiKey: key(row.provider) }));
    for (const id of sessions) {
      assert.equal((await manager.create({ id })).id, id);
      const invoke = async (provider, models, additional) => {
        const code = models.map(model => `{ const result = await models.classifyQuestions(${JSON.stringify({ model,
          state: ctx.state, questions: { approved: { type: 'boolean', prompt: ctx.questions.approved.instructions } } })});
          if (result.answers.approved.probabilities[0].probability !== 0.75) throw Error('invalid native result'); }`).join('\n');
        const result = await runCodemode({ code, context: { provider, sessionManager: manager, currentSessionId: id,
          specializedProviders: additional, notify() {} }, tools: () => [], execute: async () => { throw Error('unexpected tool'); } });
        assert(!result.isError, JSON.stringify(result));
        assert(!JSON.stringify(result).includes(id));
      };
      const before = calls.length;
      await invoke(go, [`aux-zen::${targets[0].model}`, targets[1].model], () => new Map([['aux-zen', zen]]));
      await invoke(baseten, [targets[2].model]);
      assert.deepEqual(calls.slice(before), targets.map(row => ({ provider: row.provider,
        sessionHeader: row.provider === 'baseten' ? null : id })));
    }
    assert.equal(calls.length, 20);
  }
  console.log(JSON.stringify({ requests: calls.length, piDirectWithoutSession: 3, piCodemodeWithHostSession: 6,
    piGeneratedOpenCodeHeaders: 4, piGeneratedBasetenHeaders: 0, nativeGeneratedHeaders: owned ? 4 : 0,
    nativeExplicitHeaderControls: 2, rejectedGuestOverrides: 6, network: 'none' }));
} finally { await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
