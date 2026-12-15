import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AiProvider, type ChatOptions, type ChatResponse, type StreamChunkCallback } from '../providers/index.js';
import type { Message } from '../types/index.js';
import { ExtensionRegistry, type ExtensionAPI } from '../extensions/extension-registry.js';
import { bindExtensionProviderHost } from '../extensions/provider-host.js';
import { JsonlSessionStore } from '../sessions/session-manager.js';
import { createAgentSession } from './agent-session.js';
import type { AgentSession } from './types.js';

class Provider extends AiProvider {
  calls: Message[][] = [];
  constructor() { super({ type: 'mock' }); }
  validateConfig(): boolean { return true; }
  async chat(): Promise<ChatResponse> { throw new Error('stream only'); }
  async streamChat(messages: Message[], _chunk: StreamChunkCallback, complete?: (response?: ChatResponse) => void, _error?: (error: Error) => void, options?: ChatOptions): Promise<void> {
    if (options?.signal?.aborted) throw new Error('aborted');
    this.calls.push(structuredClone(messages));
    complete?.({ content: 'raw', model: 'physical', usage: { promptTokens: 2, completionTokens: 1, totalTokens: 3 } });
  }
}
const roots: string[] = [], handles: AgentSession[] = [];
afterEach(async () => {
  await Promise.all(handles.splice(0).map(handle => handle.dispose()));
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});
async function fixture() {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'aih-ext-hooks-')); roots.push(cwd);
  const registry = new ExtensionRegistry(), provider = new Provider();
  const options = { cwd, provider: { kind: 'instance' as const, name: 'mock', provider }, isProjectTrusted: () => true, extensionRegistry: registry };
  return { registry, provider, options };
}

it('uses an explicit caller-owned live provider graph without promoting borrowed registries or resolving passive/handled reads', async () => {
  const f = await fixture(), providers = new Map<string, AiProvider>([['mock', f.provider]]);
  const get = vi.spyOn(providers, 'get');
  const host = bindExtensionProviderHost({ registry: f.registry, providers, configure: (type, definition) => ({ ...definition.defaultConfig, type }) });
  let api!: ExtensionAPI, constructions = 0;
  await f.registry.load('providers', value => { api = value; value.before('before:input', event => event.input.content === 'handled' ? { handled: true } : undefined); });
  const sdk = await createAgentSession({ ...f.options, provider: { kind: 'host', name: 'mock', providers } }); handles.push(sdk);
  const borrowed = await createAgentSession(f.options); handles.push(borrowed);
  try {
    sdk.snapshot(); sdk.state(); sdk.messages(); await sdk.history();
    expect(sdk.ownership.provider).toBe('caller'); expect(get).not.toHaveBeenCalled();
    expect(await sdk.submit('handled')).toEqual({ disposition: 'handled' }); expect(get).not.toHaveBeenCalled();
    expect((await sdk.promptAndWait('base')).phase).toBe('completed');
    expect(f.provider.calls).toHaveLength(1);
    const remove = api.registerProvider('mock', { overlay: true, create: (_config, original) => {
      constructions++; expect(original).toBe(f.provider);
      const provider = new Provider();
      provider.streamChat = async (messages, _chunk, complete) => { provider.calls.push(structuredClone(messages)); complete?.({ content: 'SDK_LIVE_OVERLAY', model: 'physical-overlay' }); };
      return provider;
    } });
    const reads = get.mock.calls.length;
    sdk.snapshot(); sdk.state(); sdk.messages(); await sdk.history();
    expect(get.mock.calls.length).toBe(reads); expect(constructions).toBe(1);
    expect((await sdk.promptAndWait('overlay')).phase).toBe('completed');
    expect(sdk.messages().some(message => message.content === 'SDK_LIVE_OVERLAY')).toBe(true);
    expect((await borrowed.promptAndWait('borrowed stays original')).phase).toBe('completed');
    expect(borrowed.messages().some(message => message.content === 'SDK_LIVE_OVERLAY')).toBe(false);
    remove(); expect(providers.get('mock')).toBe(f.provider);
    expect((await sdk.promptAndWait('restored')).phase).toBe('completed');
    expect(f.provider.calls).toHaveLength(3); expect(constructions).toBe(1);
  } finally { host.dispose(); await f.registry.unloadAll(); }
});

it('submits source-aware handled input without a run and transforms the next physical prompt',async()=>{
  const f=await fixture(),sources:string[]=[];
  await f.registry.load('input',api=>{api.before('before:input',event=>{sources.push(event.source);return event.input.content==='HANDLE'?{handled:true}:{input:{content:'SDK_INPUT_REPLACED'}};});});
  const sdk=await createAgentSession(f.options);handles.push(sdk);
  expect(await sdk.submit('HANDLE')).toEqual({disposition:'handled'});expect(await sdk.wait()).toBeUndefined();expect(sdk.messages()).toEqual([]);expect(f.provider.calls).toEqual([]);
  const started=await sdk.submit('original');expect(started.disposition).toBe('started');await sdk.wait();
  expect(sdk.messages().find(message=>message.role==='user')?.content).toBe('SDK_INPUT_REPLACED');expect(f.provider.calls[0]?.some(message=>message.content==='SDK_INPUT_REPLACED')).toBe(true);expect(sources).toEqual(['sdk','sdk']);
});
it('handles SDK streaming input before queue admission and retains synchronous low-level queue APIs',async()=>{
  const f=await fixture();let entered!:()=>void,release!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;}),held=new Promise<void>(resolve=>{release=resolve;});
  f.provider.streamChat=async(messages,_chunk,complete)=>{f.provider.calls.push(structuredClone(messages));entered();await held;complete?.({content:'done'});};
  await f.registry.load('input',api=>{api.before('before:input',event=>event.delivery?{handled:true}:undefined);});
  const sdk=await createAgentSession(f.options);handles.push(sdk);await sdk.prompt('initial');await ready;
  try{expect(await sdk.submit('not queued',{delivery:'steer'})).toEqual({disposition:'handled'});}finally{release();}await sdk.wait();
  expect(sdk.messages().filter(message=>message.role==='user').map(message=>message.content)).toEqual(['initial']);expect(f.provider.calls).toHaveLength(1);
});

it('continues through typed custom context, conserves authentic usage and reconstructs state on resume/copy', async () => {
  const { registry, provider, options } = await fixture();
  const order: string[] = [];
  const restored: Array<{ sessionId: string; reviewed: boolean }> = [];
  const review = (api: ExtensionAPI) => {
    api.before('before:provider', data => ({ messages: data.messages.map(message => message.role === 'user'
      ? { ...message, content: `MODEL_ONLY:${message.content}` } : message) }));
    api.before('before:message', data => ({ content: `owned:${data.content}` }));
    api.before('before:turn:end', async data => {
      order.push(`turn:${data.round}:${data.trigger.kind}`);
      const manager = data.context.sessionManager;
      const entries = await manager.getActiveBranchEntries(data.sessionId);
      const reviewed = entries.some(entry => entry.type === 'custom' && entry.customType === 'review:state');
      restored.push({ sessionId: data.sessionId, reviewed });
      if (!reviewed) {
        await manager.appendCustomEntry(data.sessionId, 'review:state', { reviewed: true });
        return { continuation: { type: 'review:check', content: 'CHECK_AGAIN' } };
      }
      return undefined;
    });
    api.before('before:agent:settle', data => { order.push(`settle:${data.round}`); });
  };
  await registry.load('review', review);
  const store = new JsonlSessionStore(path.join(options.cwd, 'sessions'));
  const sdk = await createAgentSession({ ...options, store }); handles.push(sdk);
  expect((await sdk.promptAndWait('question')).phase).toBe('completed');
  expect(order).toEqual(['turn:0:user', 'settle:0', 'turn:1:custom', 'settle:1']);
  expect(provider.calls).toHaveLength(2);
  expect(JSON.stringify(provider.calls[1])).toContain('CHECK_AGAIN');
  expect(JSON.stringify(provider.calls[1])).not.toContain('reviewed');
  expect(provider.calls.every(messages => messages.some(message => message.role === 'user' && message.content === 'MODEL_ONLY:question'))).toBe(true);
  expect(JSON.stringify(await sdk.history())).not.toContain('MODEL_ONLY:');
  expect(restored).toEqual([{ sessionId: sdk.id, reviewed: false }, { sessionId: sdk.id, reviewed: true }]);
  expect(sdk.messages().filter(message => message.role === 'user').map(message => message.content)).toEqual(['question']);
  expect(sdk.messages().filter(message => message.role === 'assistant').map(message => message.content)).toEqual(['owned:raw', 'owned:raw']);
  expect(sdk.snapshot().usage.totalTokens).toBe(6);
  const clone = await sdk.clone(); handles.push(clone);
  expect((await clone.history()).some(entry => entry.type === 'custom' && entry.customType === 'review:state')).toBe(true);
  const source = await sdk.history();
  const branch = await sdk.fork(sdk.messages().find(message => message.role === 'user')!.id, { before: true }); handles.push(branch);
  expect((await branch.history()).some(entry => entry.type === 'custom' && entry.customType === 'review:state')).toBe(false);
  expect((await branch.promptAndWait('branch')).phase).toBe('completed');
  expect(restored.slice(-2)).toEqual([{ sessionId: branch.id, reviewed: false }, { sessionId: branch.id, reviewed: true }]);
  expect(await sdk.history()).toEqual(source);
  expect(provider.calls).toHaveLength(4);
  expect(JSON.stringify(provider.calls.slice(2))).not.toContain('question');
  expect(JSON.stringify(await branch.history())).not.toContain('MODEL_ONLY:');
  const id = sdk.id;
  await sdk.dispose();
  await clone.dispose(); await branch.dispose(); await registry.shutdown();
  // A new factory/registry/store cannot retain state through the old executable generation.
  const resumedRegistry = new ExtensionRegistry();
  await resumedRegistry.load('review', review);
  const resumed = await createAgentSession({ ...options, extensionRegistry: resumedRegistry,
    store: new JsonlSessionStore(path.join(options.cwd, 'sessions')), session: { kind: 'resume', id } }); handles.push(resumed);
  expect((await resumed.promptAndWait('resumed')).phase).toBe('completed');
  expect(provider.calls).toHaveLength(5);
  expect(restored.at(-1)).toEqual({ sessionId: id, reviewed: true });
  expect(provider.calls[4]?.filter(message => message.role === 'user').map(message => message.content)).toEqual(['MODEL_ONLY:question', 'MODEL_ONLY:[Custom Message: review:check]\nCHECK_AGAIN', 'MODEL_ONLY:resumed']);
  expect(JSON.stringify(await resumed.history())).not.toContain('MODEL_ONLY:');
  await resumed.dispose(); await resumedRegistry.shutdown();
});

it('conserves completed provider accounting when message publication is vetoed', async () => {
  const { registry, options } = await fixture();
  let charged = 0;
  await registry.load('veto', api => { api.before('before:message', () => false); });
  const sdk = await createAgentSession({ ...options, onUsage: (_provider, _model, usage) => { charged += usage.totalTokens; return undefined; } }); handles.push(sdk);
  expect((await sdk.promptAndWait('question')).phase).toBe('failed');
  expect(charged).toBe(3); expect(sdk.snapshot().usage.totalTokens).toBe(3);
  expect(sdk.messages().at(-1)).toMatchObject({ content: 'raw', metadata: { outputError: 'Extension message publication refused.' } });
});

it('admits a custom trigger without inventing a user message and bills an erased provider answer', async () => {
  const { registry, provider, options } = await fixture();
  const triggers: unknown[] = [];
  await registry.load('observe', api => {
    api.before('before:agent', data => { triggers.push(data.trigger); });
    api.before('before:message', () => ({ content: '' }));
  });
  const sdk = await createAgentSession(options); handles.push(sdk);
  expect((await sdk.promptAndWait('CUSTOM_INPUT', { trigger: { kind: 'custom', type: 'automation:review' } })).phase).toBe('completed');
  expect(triggers).toEqual([{ kind: 'custom', type: 'automation:review' }]);
  expect(sdk.messages().filter(message => message.role === 'user')).toEqual([]);
  expect((await sdk.history()).find(entry => entry.type === 'custom_message')).toMatchObject({ customType: 'automation:review', content: 'CUSTOM_INPUT' });
  expect(JSON.stringify(provider.calls[0])).toContain('CUSTOM_INPUT');
  expect(sdk.messages().filter(message => message.role === 'assistant')).toMatchObject([{ content: '', usage: { totalTokens: 3 } }]);
  expect(sdk.snapshot().usage.totalTokens).toBe(3);
});

it('bounds runaway continuations without persisting an unserviceable trigger', async () => {
  const { registry, provider, options } = await fixture();
  await registry.load('loop', api => { api.before('before:agent:settle', () => ({ continuation: { type: 'loop', content: 'again' } })); });
  const sdk = await createAgentSession(options); handles.push(sdk);
  expect((await sdk.promptAndWait('start', { maxToolRounds: 2 })).phase).toBe('failed');
  expect(provider.calls).toHaveLength(2);
  expect((await sdk.history()).filter(entry => entry.type === 'custom_message')).toHaveLength(1);
});

it('clears an earlier continuation explicitly and refuses reentrant admission while settlement is held', async () => {
  const { registry, options } = await fixture();
  let entered!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  await registry.load('first', api => { api.before('before:turn:end', () => ({ continuation: { type: 'review', content: 'again' } })); });
  await registry.load('second', api => {
    api.before('before:agent:settle', data => {
      expect(data.continuation?.content).toBe('again'); entered();
      return new Promise(() => undefined);
    });
  });
  const sdk = await createAgentSession(options); handles.push(sdk);
  await sdk.prompt('start'); await ready;
  await expect(sdk.prompt('reentrant')).rejects.toThrow('busy');
  await sdk.stop();
  expect((await sdk.wait())?.phase).toBe('stopped');
  expect((await sdk.history()).filter(entry => entry.type === 'custom_message')).toEqual([]);
  await registry.unload('second');
  await registry.load('clear', api => { api.before('before:agent:settle', () => ({ continuation: null })); });
  expect((await sdk.promptAndWait('next')).phase).toBe('completed');
});
