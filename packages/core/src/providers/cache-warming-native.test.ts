import { createServer, type Server } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { AnthropicProvider, MockProvider, type ChatResponse } from './index.js';
import { getPublishedModelMetadata } from './model-metadata.js';
import { getProviderPublishedModels } from './provider-model-metadata.js';
import { SessionManager } from '../sessions/session-manager.js';
import { ExtensionRegistry } from '../extensions/extension-registry.js';
import { streamProviderTurn } from '../agent/provider-turn.js';
import { AgentRuntime } from '../agent/runtime.js';
import { disposeSessionCacheWarmers, getSessionCacheWarmer, type CacheWarmingMode } from './cache-warmer.js';

const servers: Server[] = [], managers: SessionManager[] = [];
afterEach(async () => {
  await Promise.all(managers.splice(0).map(disposeSessionCacheWarmers));
  vi.restoreAllMocks(); vi.useRealTimers();
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => {
    server.closeAllConnections(); server.close(() => resolve());
  })));
});
async function fixture(failWarm = false, afterWarmSent?:()=>Promise<void>, registry = new ExtensionRegistry()) {
  const bodies: Array<Record<string, unknown>> = [];
  const keys:Array<string|undefined>=[];
  const usage = { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 20, cache_creation_input_tokens: 100,
    cache_creation: { ephemeral_5m_input_tokens: 25, ephemeral_1h_input_tokens: 75 } };
  const server = createServer(async (request, response) => {
    keys.push(request.headers['x-api-key'] as string|undefined);
    const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>; bodies.push(body);
    if(body.max_tokens===1)await afterWarmSent?.();
    if (failWarm && body.max_tokens === 1) { response.writeHead(503); response.end('unavailable'); return; }
    if (!body.stream) { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({
      model: body.model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage,
    })); return; }
    response.setHeader('Content-Type', 'text/event-stream');
    const events = [
      { type: 'message_start', message: { usage: { ...usage, cache_creation_input_tokens: 0,
        cache_creation: { ephemeral_1h_input_tokens: 0 } } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { ...usage, output_tokens: body.max_tokens === 1 ? 1 : 2 } },
      { type: 'message_stop' },
    ];
    response.end(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''));
  });
  servers.push(server); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const provider = new AnthropicProvider({ type: 'anthropic', model: 'claude-sonnet-4-6', apiKey: 'disposable',
    baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, providerMaxRetries: 2, providerMaxRetryDelayMs: 0 });
  const manager = new SessionManager(); managers.push(manager);
  const session = await manager.create({ cwd:'/synthetic-workspace',model: 'claude-sonnet-4-6' });
  await manager.addMessage(session.id, { role: 'assistant', content: 'prior', provider: 'anthropic', model: session.model,
    usage: { cacheReadTokens: 100_000, outputTokens: 1 } });
  await manager.addMessage(session.id, { role: 'user', content: 'x'.repeat(400_000) });
  const dispatch = (providerName = 'anthropic', cacheRetention: 'short' | 'long' | 'none' = 'short', thinking: 'off' | 'high' = 'off', authorizeProviderTransport?:()=>boolean) => streamProviderTurn({
    provider, providerName, model: session.model, messages: session.messages, tools: [], thinking, maxTokens: 64,
    cacheRetention, maxRetries: 0, sessionManager: manager, sessionId: session.id, extensionRegistry: registry,
    resolveProvider: () => provider,...(authorizeProviderTransport?{authorizeProviderTransport,signal:new AbortController().signal}:{}),
  });
  return { bodies, keys, usage, provider, manager, session, registry, dispatch };
}
function clock() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(Date, 'now').mockImplementation(() => vi.getMockedSystemTime()!.getTime());
}
it.each([
  { label: 'omitted', mode: undefined, expected: 1 },
  { label: 'explicit idle', mode: 'idle', expected: 1 },
  { label: 'explicit streaming', mode: 'streaming', expected: 0 },
  { label: 'explicit off', mode: 'off', expected: 0 },
  { label: 'unprofitable omitted', mode: undefined, expected: 0, lowSavings: true },
  { label: 'stopped omitted', mode: undefined, expected: 0, stop: true },
] satisfies Array<{ label: string; mode?: CacheWarmingMode; expected: number; lowSavings?: boolean; stop?: boolean }>)
  ('uses the correct cache policy after runtime settlement: $label', async ({ mode, expected, lowSavings, stop }) => {
    const f = await fixture();
    const row = getPublishedModelMetadata('anthropic', f.session.model!)!;
    if (!lowSavings) {
      f.usage.cache_read_input_tokens = 100_000;
      f.provider.getPublishedModels = () => [{ ...row, pricing: { ...row.pricing, cacheWritePerMillion: 10 } }];
    }
    await f.manager.update(f.session.id, { cwd: process.cwd() });
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    if (stop) await f.registry.load('hold-settlement', api => {
      api.before('before:agent:settle', async () => { enter(); await held; });
    });
    const onUsage = vi.fn();
    const runtime = new AgentRuntime({ sessionManager: f.manager, extensionRegistry: f.registry,
      resolveProvider: () => f.provider, isProjectTrusted: () => true, onUsage });
    clock();
    try {
      const run = await runtime.start({ sessionId: f.session.id, cwd: process.cwd(), provider: 'anthropic', model: row.id,
        input: 'cache policy witness', toolPreset: 'chat-only', maxRetries: 0, ...(mode ? { cacheWarming: mode } : {}) });
      if (stop) {
        await entered;
        expect(getSessionCacheWarmer(f.manager, f.session.id).status.state).toBe('scheduled');
        runtime.stop(run.id);
        release();
      }
      expect((await runtime.wait(run.id))?.phase).toBe(stop ? 'stopped' : 'completed');
      expect(f.bodies).toHaveLength(1);
      const warmer = getSessionCacheWarmer(f.manager, f.session.id);
      expect(warmer.mode).toBe(mode ?? 'idle');
      if (expected || lowSavings) expect(warmer.status).toMatchObject({ state: 'scheduled', decision: { phase: 'idle' } });
      else expect(warmer.status.state).toBe('inactive');
      const context = f.manager.getEffectiveContext(f.session.id);
      await vi.advanceTimersByTimeAsync(270_000);
      const receipts = async () => (await f.manager.getRawEntries(f.session.id))
        .filter(entry => entry.type === 'custom' && entry.customType === 'provider.cache_warm');
      if (expected) await vi.waitFor(async () => expect(await receipts()).toHaveLength(1));
      expect(f.bodies.filter(body => body.max_tokens === 1)).toHaveLength(expected);
      expect(await receipts()).toHaveLength(expected);
      if (expected) expect((await receipts())[0]).toMatchObject({ data: { usage: { outputTokens: 1, cacheReadTokens: 100_000 } } });
      if (lowSavings) expect(warmer.status).toMatchObject({ state: 'inactive', decision: { action: 'stop', phase: 'idle' } });
      expect(onUsage.mock.calls.filter(([, , usage]) => usage.completionTokens === 1)).toHaveLength(expected);
      expect(f.manager.getEffectiveContext(f.session.id)).toEqual(context);
    } finally { release(); }
  });

it('copies bounded declared cache lifetimes without evaluating accessors or borrowing missing declarations', () => {
  const provider = new MockProvider({ type: 'mock' });
  const getter = vi.fn(() => 3600), row = getPublishedModelMetadata('anthropic', 'claude-sonnet-4-6')!;
  provider.getPublishedModels = () => [{ ...row, promptCache: { short: 300, long: 3600 } }];
  const first = getProviderPublishedModels(provider)!;
  expect(first[0].promptCache).toEqual({ short: 300, long: 3600 });
  first[0].promptCache!.short = 1;
  expect(getProviderPublishedModels(provider)![0].promptCache!.short).toBe(300);
  provider.getPublishedModels = () => [{ ...row, promptCache: Object.defineProperty({ short: -1 }, 'long', { get: getter }) }];
  expect(getProviderPublishedModels(provider)![0].promptCache).toBeUndefined(); expect(getter).not.toHaveBeenCalled();
});
it('accounts mixed five-minute/one-hour writes from actual JSON and final SSE usage snapshots once', async () => {
  const f = await fixture();
  const direct = await f.provider.chat(f.session.messages, { maxTokens: 64, cacheRetention: 'long', thinking: 'off' });
  let streamed: ChatResponse | undefined;
  await f.provider.streamChat(f.session.messages, () => undefined, result => { streamed = result; }, undefined,
    { maxTokens: 64, cacheRetention: 'long', thinking: 'off' });
  for (const result of [direct, streamed]) {
    expect(result?.usage).toMatchObject({ promptTokens: 10, completionTokens: 2, cacheReadTokens: 20, cacheWriteTokens: 100, totalTokens: 132 });
    expect(result?.usage?.costUsd).toBeCloseTo(0.00060975, 12);
  }
});
it('honors an explicit zero one-hour breakdown over requested long retention in JSON, SSE and warming', async () => {
  const f = await fixture();
  f.usage.cache_creation = { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 0 };
  const direct = await f.provider.chat(f.session.messages, { maxTokens: 64, cacheRetention: 'long', thinking: 'off' });
  let streamed: ChatResponse | undefined;
  await f.provider.streamChat(f.session.messages, () => undefined, result => { streamed = result; }, undefined,
    { maxTokens: 64, cacheRetention: 'long', thinking: 'off' });
  for (const result of [direct, streamed]) {
    expect(result?.usage?.totalTokens).toBe(132);
    expect(result?.usage?.costUsd).toBeCloseTo(0.000441, 12);
  }
  clock(); await f.dispatch('anthropic', 'long');
  await vi.advanceTimersByTimeAsync(54 * 60_000);
  await vi.waitFor(async () => expect((await f.manager.getRawEntries(f.session.id)).at(-1)).toMatchObject({
    customType: 'provider.cache_warm', data: { usage: { costUsd: 0.000426 } },
  }));
  expect(f.bodies.at(-1)?.max_tokens).toBe(1);
});
it('uses declared physical account profiles and persists an authentic one-token refresh, not model context', async () => {
  const f = await fixture();
  f.provider.getPublishedModels = () => [{ ...getPublishedModelMetadata('anthropic', 'claude-sonnet-4-6')!, api: 'anthropic-messages' }];
  clock(); await f.dispatch('account-alias');
  const before = JSON.stringify(f.manager.getEffectiveContext(f.session.id));
  await vi.advanceTimersByTimeAsync(270_000);
  await vi.waitFor(() => expect(f.bodies).toHaveLength(2));
  await vi.waitFor(async () => expect((await f.manager.getRawEntries(f.session.id)).at(-1)).toMatchObject({
    customType: 'provider.cache_warm', data: { provider: 'account-alias', model: 'claude-sonnet-4-6',
      usage: { cacheWriteTokens: 100, costUsd: 0.00059475 } },
  }));
  expect(f.bodies[1].max_tokens).toBe(1); expect(JSON.stringify(f.manager.getEffectiveContext(f.session.id))).toBe(before);
});
it('supports one-hour streaming replay but immediately retires a timer outside the idle horizon', async () => {
  const f = await fixture(); clock(); await f.dispatch('anthropic', 'long');
  const warmer = getSessionCacheWarmer(f.manager, f.session.id);
  expect(warmer.status.state).toBe('scheduled');
  warmer.setMode('idle'); await warmer.settle(true);
  expect(warmer.status.state).toBe('inactive');
  await vi.advanceTimersByTimeAsync(60 * 60_000); expect(f.bodies).toHaveLength(1);
});
it('replays the native one-hour cache tier during streaming and retains actual mixed-tier billing', async () => {
  const f = await fixture(); clock(); await f.dispatch('anthropic', 'long');
  await vi.advanceTimersByTimeAsync(54 * 60_000);
  await vi.waitFor(async () => expect((await f.manager.getRawEntries(f.session.id)).at(-1)).toMatchObject({
    customType: 'provider.cache_warm', data: { usage: { costUsd: 0.00059475 } },
  }));
  expect(f.bodies).toHaveLength(2); expect(f.bodies[1].max_tokens).toBe(1);
  expect(JSON.stringify(f.bodies[1].messages)).toContain('"ttl":"1h"');
});
it('scopes each scheduled warm decision to the workspace of its own replay', async () => {
  const f = await fixture(), local = vi.fn(() => ({action:'stop' as const})), global = vi.fn();
  await f.registry.load('local-warm', api => { api.before('before:cache:warm',local); },
    {cwd:f.session.cwd!,project:true,isTrusted:()=>true});
  await f.registry.load('global-warm', api => { api.before('before:cache:warm',global); });
  const dispatch = () => f.dispatch('anthropic','short','off',()=>true);
  clock(); await dispatch(); await vi.advanceTimersByTimeAsync(270_000);
  expect(local).toHaveBeenCalledTimes(1); expect(global).toHaveBeenCalledTimes(1);
  expect(f.bodies).toHaveLength(1);
  await f.manager.update(f.session.id,{cwd:'/different-synthetic-workspace'});
  await dispatch(); await vi.advanceTimersByTimeAsync(270_000);
  expect(local).toHaveBeenCalledTimes(1); expect(global).toHaveBeenCalledTimes(2);
  await vi.waitFor(async () => expect((await f.manager.getRawEntries(f.session.id)).at(-1)).toMatchObject({
    customType:'provider.cache_warm', data:{usage:{outputTokens:1}},
  }));
  expect(f.bodies).toHaveLength(3); expect(f.bodies.at(-1)?.max_tokens).toBe(1);
});
it('retires only the addressed scheduled warm when a project extension unloads', async () => {
  const local = await fixture(), peer = await fixture(false, undefined, local.registry);
  await peer.manager.update(peer.session.id, {cwd:'/peer-workspace'});
  const decide = vi.fn();
  await local.registry.load('local-warm', api => { api.before('before:cache:warm', decide); },
    {cwd:local.session.cwd!,project:true,isTrusted:()=>true});
  try {
    clock();
    for (const f of [local, peer]) {
      await f.dispatch('anthropic','short','off',()=>true);
      expect(getSessionCacheWarmer(f.manager,f.session.id).status.state).toBe('scheduled');
    }
    await local.registry.unload('local-warm');
    expect(getSessionCacheWarmer(local.manager,local.session.id).status.state).toBe('inactive');
    expect(getSessionCacheWarmer(peer.manager,peer.session.id).status.state).toBe('scheduled');
    await vi.advanceTimersByTimeAsync(270_000);
    await vi.waitFor(async()=>expect((await peer.manager.getRawEntries(peer.session.id)).at(-1)).toMatchObject({
      customType:'provider.cache_warm',data:{usage:{outputTokens:1}},
    }));
    expect(decide).not.toHaveBeenCalled();
    expect(peer.bodies.map(body=>body.max_tokens)).toEqual([64,1]);
    expect(local.bodies.map(body=>body.max_tokens)).toEqual([64]);
    expect((await local.manager.getRawEntries(local.session.id)).at(-1)).not.toMatchObject({customType:'provider.cache_warm'});
  } finally {await local.registry.unloadAll();}
});
it('rechecks host authorization for a warm replay even without wire hooks', async () => {
  const f = await fixture(); let allowed = true;
  const decide = vi.fn(() => { allowed = false; return {action:'warm' as const}; });
  await f.registry.load('warm-policy', api => { api.before('before:cache:warm',decide); });
  clock(); await f.dispatch('anthropic','short','off',()=>allowed);
  await vi.advanceTimersByTimeAsync(270_000);
  const warmer = getSessionCacheWarmer(f.manager,f.session.id);
  await vi.waitFor(() => expect(warmer.status.state === 'inactive' || f.bodies.length > 1).toBe(true));
  expect(decide).toHaveBeenCalledOnce(); expect(f.bodies).toHaveLength(1);
  expect(warmer.status.state).toBe('inactive');
  expect((await f.manager.getRawEntries(f.session.id)).at(-1)).not.toMatchObject({customType:'provider.cache_warm'});
});
it.each(['accept','withdraw','ceiling'] as const)('binds scheduled warm transport to scoped native hooks: %s',async scenario=>{
  const f=await fixture();let allowed=true, responses=0, events=0;
  await f.registry.load('wire',api=>{
    api.before('before:provider:request',event=>{expect(event.sessionId).toBe(f.session.id);expect(event.cwd).toBe(f.session.cwd);return {payload:{...event.payload,metadata:{user_id:'synthetic'},...(scenario==='ceiling'&&event.payload.max_tokens===1?{max_tokens:2}:{})}};});
    api.before('before:provider:headers',event=>({headers:{...event.headers,'x-api-key':'synthetic-mapped'}}));
    api.on('provider:transport:response',()=>{responses++;});api.on('provider:transport:event',()=>{events++;});
  });
  clock();await f.dispatch('anthropic','short','off',()=>allowed);const foregroundEvents=events;expect(foregroundEvents).toBeGreaterThan(0);expect(responses).toBe(1);
  if(scenario==='withdraw')allowed=false;
  await vi.advanceTimersByTimeAsync(270_000);
  if(scenario==='accept'){
    await vi.waitFor(async()=>expect((await f.manager.getRawEntries(f.session.id)).at(-1)).toMatchObject({customType:'provider.cache_warm',data:{usage:{outputTokens:1}}}));
    expect(f.keys).toEqual(['synthetic-mapped','synthetic-mapped']);expect(f.bodies[1]).toMatchObject({max_tokens:1,metadata:{user_id:'synthetic'}});expect(responses).toBe(2);expect(events).toBe(2*foregroundEvents);
  }else{
    await vi.waitFor(()=>expect(getSessionCacheWarmer(f.manager,f.session.id).status.state).toBe('inactive'));expect(f.keys).toEqual(['synthetic-mapped']);expect(responses).toBe(1);expect(events).toBe(foregroundEvents);
    expect((await f.manager.getRawEntries(f.session.id)).some(entry=>entry.type==='custom'&&entry.customType==='provider.cache_warm')).toBe(false);
  }
});
it('withdraws observers but accounts accepted warm bytes when selection changes after network dispatch',async()=>{
  const f=await fixture(false,async():Promise<void>=>{await f.manager.update(f.session.id,{model:'replacement'});});
  const responses=vi.fn(),events=vi.fn();await f.registry.load('observe',api=>{api.on('provider:transport:response',responses);api.on('provider:transport:event',events);});
  clock();await f.dispatch('anthropic','short','off',()=>true);const priorEvents=events.mock.calls.length;
  await vi.advanceTimersByTimeAsync(270_000);
  await vi.waitFor(async()=>expect((await f.manager.getRawEntries(f.session.id)).at(-1)).toMatchObject({customType:'provider.cache_warm',data:{model:'claude-sonnet-4-6',usage:{outputTokens:1}}}));
  expect(f.bodies).toHaveLength(2);expect(responses).toHaveBeenCalledTimes(1);expect(events).toHaveBeenCalledTimes(priorEvents);expect(getSessionCacheWarmer(f.manager,f.session.id).status.state).toBe('inactive');
});
it('never retries a paid warm transport even when the physical provider config allows retries', async () => {
  const f = await fixture(true); clock(); await f.dispatch();
  await vi.advanceTimersByTimeAsync(270_000);
  await vi.waitFor(() => expect(getSessionCacheWarmer(f.manager, f.session.id).status.state).toBe('inactive'));
  expect(f.bodies).toHaveLength(2);
  expect((await f.manager.getRawEntries(f.session.id)).filter(entry => entry.type === 'custom' && entry.customType === 'provider.cache_warm')).toEqual([]);
});
it.each(['none', 'undeclared-alias', 'numeric-thinking', 'empty-declaration', 'unpriced'] as const)('refuses unsafe or ineligible %s warming', async scenario => {
  const f = await fixture();
  if (scenario === 'empty-declaration') f.provider.getPublishedModels = () => [];
  if (scenario === 'unpriced') f.provider.getPublishedModels = () => [{
    ...getPublishedModelMetadata('anthropic', 'claude-sonnet-4-6')!, api: 'anthropic-messages', pricing: {},
  }];
  if (scenario === 'numeric-thinking') {
    f.provider.getPublishedModels = () => [{ ...getPublishedModelMetadata('anthropic', 'claude-sonnet-4-6')!,
      id: 'numeric-source', api: 'anthropic-messages' }];
    f.session.model = 'numeric-source';
  }
  clock(); await f.dispatch(scenario === 'undeclared-alias' || scenario === 'numeric-thinking' ? 'account-alias' : 'anthropic', scenario === 'none' ? 'none' : 'short', scenario === 'numeric-thinking' ? 'high' : 'off');
  await vi.advanceTimersByTimeAsync(600_000); expect(f.bodies).toHaveLength(1);
});
