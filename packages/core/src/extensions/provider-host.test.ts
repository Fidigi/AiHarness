import { describe, expect, it, vi } from 'vitest';
import type { ProviderConfig } from '../types/index.js';
import { MockProvider, ProviderFactory } from '../providers/index.js';
import { getProviderPublishedModels, getProviderPublication, readPublishedProviderApi } from '../providers/provider-model-metadata.js';
import { ExtensionRegistry, type ExtensionAPI } from './extension-registry.js';
import { bindExtensionProviderHost } from './provider-host.js';
import { streamProviderTurn } from '../agent/provider-turn.js';
import { collectProviderModelCatalog } from '../providers/model-catalog.js';

const base = () => new MockProvider({ type: 'mock', model: 'original' });
const bind = (registry: ExtensionRegistry, providers: Map<string, MockProvider>, signal?: AbortSignal) => bindExtensionProviderHost({
  registry, providers, signal, configure: (type, definition) => ({ ...definition.defaultConfig, type }),
}).dispose;

describe('owned native provider publication', () => {
  it('publishes post-load builtin overlays only to its explicitly bound host and restores exact instances', async () => {
    const registry = new ExtensionRegistry(), other = new ExtensionRegistry();
    const original = base(), unrelated = base();
    const providers = new Map([['mock', original]]), peers = new Map([['mock', unrelated]]);
    const dispose = bind(registry, providers), disposePeer = bind(other, peers);
    let api!: ExtensionAPI;
    await registry.load('owner', value => { api = value; });
    try {
      expect(() => api.registerProvider('mock', { create: config => new MockProvider(config) })).toThrow('reserved');
      expect(() => ProviderFactory.register('mock', config => new MockProvider(config))).toThrow('reserved');
      const create = vi.fn((config: ProviderConfig, inherited?: import('../providers/index.js').AiProvider) => { expect(inherited).toBe(original); return new MockProvider({ ...config, model: 'overlay' }); });
      const remove = api.registerProvider('mock', { overlay: true, create });
      const instance = providers.get('mock')!;
      expect(instance.getConfiguredModel()).toBe('overlay');
      expect(create).toHaveBeenCalledTimes(1);
      expect(peers.get('mock')).toBe(unrelated);
      expect(ProviderFactory.create({ type: 'mock', model: 'global' }).getConfiguredModel()).toBe('global');
      registry.assertProviderActive(instance);
      remove(); remove();
      expect(providers.get('mock')).toBe(original);
      expect(() => registry.assertProviderActive(instance)).toThrow('no longer active');
      expect(registry.getProviderDefinitions()).toEqual([]);
      const alias = api.registerProvider('provider-base-peer', { create: () => original });
      registry.assertProviderActive(original); alias();
      registry.assertProviderActive(original);
      expect(providers.get('mock')).toBe(original);
      expect(getProviderPublication(original)).toBeUndefined();
    } finally { dispose(); disposePeer(); await registry.unloadAll(); await other.unloadAll(); }
  });

  it('restores shadowed definitions with fresh instances and retires stale generations and disposers', async () => {
    const registry = new ExtensionRegistry(), providers = new Map([['mock', base()]]);
    const original = providers.get('mock'), dispose = bind(registry, providers);
    let first!: ExtensionAPI, second!: ExtensionAPI;
    await registry.load('first', api => { first = api; });
    await registry.load('second', api => { second = api; });
    try {
      const create = vi.fn((config: ProviderConfig) => new MockProvider({ ...config, model: 'first' }));
      const removeFirst = first.registerProvider('mock', { overlay: true, create });
      const one = providers.get('mock')!;
      const removeSecond = second.registerProvider('mock', { overlay: true, create: config => new MockProvider({ ...config, model: 'second' }) });
      expect(providers.get('mock')?.getConfiguredModel()).toBe('second');
      expect(() => registry.assertProviderActive(one)).toThrow('no longer active');
      removeSecond();
      expect(providers.get('mock')).not.toBe(one);
      expect(providers.get('mock')?.getConfiguredModel()).toBe('first');
      expect(() => registry.assertProviderActive(one)).toThrow('no longer active');
      registry.assertProviderActive(providers.get('mock')!);
      expect(create).toHaveBeenCalledTimes(2);
      await registry.unload('first');
      expect(providers.get('mock')).toBe(original);
      const replacement = second.registerProvider('mock', { overlay: true, create: config => new MockProvider({ ...config, model: 'replacement' }) });
      removeFirst(); removeSecond();
      expect(providers.get('mock')?.getConfiguredModel()).toBe('replacement');
      replacement();
      expect(providers.get('mock')).toBe(original);
    } finally { dispose(); await registry.unloadAll(); }
  });

  it('fences old instances on ordinary base replacement and leaves a failing replacement unavailable', async () => {
    const registry = new ExtensionRegistry(), original = base(), providers = new Map([['mock', original]]);
    const host = bindExtensionProviderHost({ registry, providers, configure: type => ({ type }) });
    let api!: ExtensionAPI, fail = false;
    await registry.load('owner', value => { api = value; });
    try {
      const remove = api.registerProvider('mock', { overlay: true, create: config => { if (fail) throw new Error('replacement failed'); return new MockProvider(config); } });
      const first = providers.get('mock')!, next = base();
      providers.set('mock', next); host.refresh();
      const second = providers.get('mock')!;
      expect(second).not.toBe(first); expect(second).not.toBe(next);
      expect(() => registry.assertProviderActive(first)).toThrow('no longer active');
      registry.assertProviderActive(second);
      const latest = base(); fail = true; providers.set('mock', latest);
      expect(() => host.refresh()).toThrow('replacement failed');
      expect(providers.has('mock')).toBe(false);
      expect(() => registry.assertProviderActive(second)).toThrow('no longer active');
      remove(); expect(providers.get('mock')).toBe(latest);
    } finally { host.dispose(); await registry.unloadAll(); }
  });

  it('captures detached validated catalogue metadata on registration, never from passive reads', async () => {
    const registry = new ExtensionRegistry(), providers = new Map([['mock', base()]]), dispose = bind(registry, providers);
    let api!: ExtensionAPI;
    await registry.load('owner', value => { api = value; });
    try {
      const list = vi.fn(() => [{ id: 'live-model', name: 'Live', api: 'mock', capabilities: { reasoning: false, imageInput: true, toolCalls: false } }]);
      const modelApi = vi.fn(() => 'mock');
      let readCalls = () => [] as number[];
      const remove = api.registerProvider('mock', { overlay: true, create: config => {
        const provider = new MockProvider(config); provider.getPublishedModels = list; provider.getModelApi = modelApi;
        const validate = vi.spyOn(provider, 'validateConfig'), cached = vi.spyOn(provider, 'getCachedAvailableModelIds'), configured = vi.spyOn(provider, 'getConfiguredModel');
        readCalls = () => [list.mock.calls.length, modelApi.mock.calls.length, validate.mock.calls.length, cached.mock.calls.length, configured.mock.calls.length];
        return provider;
      } });
      const provider = providers.get('mock')!, calls = readCalls();
      const rows = getProviderPublishedModels(provider)!;
      expect(rows.map(row => row.id)).toEqual(['live-model']);
      rows[0].name = 'changed'; rows[0].capabilities.imageInput = false;
      expect(getProviderPublishedModels(provider)?.[0]).toMatchObject({ name: 'Live', capabilities: { imageInput: true } });
      expect(readPublishedProviderApi(provider, 'live-model')).toBe('mock');
      expect(readPublishedProviderApi(provider, 'missing')).toBeUndefined();
      expect(readPublishedProviderApi(provider, '__proto__')).toBeUndefined();
      expect(readPublishedProviderApi(provider, 'constructor')).toBeUndefined();
      await collectProviderModelCatalog(providers, { discover: false });
      provider.setConfiguredModel('selected-model');
      expect(getProviderPublication(provider)?.configuredModel).toBe('selected-model');
      expect(readCalls()).toEqual(calls);
      remove();
    } finally { dispose(); await registry.unloadAll(); }
  });

  it('retires a provider before an ignored asynchronous owner cleanup finishes', async () => {
    const registry = new ExtensionRegistry(), original = base(), providers = new Map([['mock', original]]), dispose = bind(registry, providers);
    let finish!: () => void;
    const held = new Promise<void>(resolve => { finish = resolve; });
    await registry.load('owner', api => {
      api.registerProvider('mock', { overlay: true, create: config => new MockProvider(config) });
      return async () => { await held; };
    });
    const retained = providers.get('mock')!, unloading = registry.unload('owner');
    try {
      expect(providers.get('mock')).toBe(original);
      expect(registry.getProviderDefinitions()).toEqual([]);
      expect(() => registry.assertProviderActive(retained)).toThrow('no longer active');
    } finally { finish(); await unloading; dispose(); }
  });

  it('fences physical dispatch after an awaited hook without undoing accepted transport work', async () => {
    const registry = new ExtensionRegistry(), providers = new Map([['mock', base()]]), dispose = bind(registry, providers);
    let api!: ExtensionAPI;
    await registry.load('owner', value => { api = value; });
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const remove = api.registerProvider('mock', { overlay: true, create: config => new MockProvider(config) });
    const provider = providers.get('mock')!, stream = vi.spyOn(provider, 'streamChat');
    const hook = api.before('before:provider', async () => { enter(); await held; });
    const peer = api.registerProvider('provider-lease-peer', { create: () => provider });
    try {
      const pending = streamProviderTurn({ provider, providerName: 'mock', messages: [], tools: [], extensionRegistry: registry, maxRetries: 0 });
      await entered; remove();
      const regrant = api.registerProvider('mock', { overlay: true, create: () => provider });
      expect(providers.get('mock')).toBe(provider);
      registry.assertProviderActive(provider); // Current regrant is valid, but not the earlier admission.
      release();
      await expect(pending).rejects.toThrow('no longer active');
      expect(stream).not.toHaveBeenCalled();
      regrant(); peer(); hook();
      const next = api.registerProvider('mock', { overlay: true, create: config => new MockProvider(config) });
      const accepted = providers.get('mock')!;
      let start!: () => void, finish!: () => void;
      const started = new Promise<void>(resolve => { start = resolve; });
      const transport = new Promise<void>(resolve => { finish = resolve; });
      vi.spyOn(accepted, 'streamChat').mockImplementation(async (_messages, chunk, complete) => {
        start(); await transport; await chunk('accepted'); complete?.({ content: 'accepted', model: 'mock-model-v1' });
      });
      const request = streamProviderTurn({ provider: accepted, providerName: 'mock', messages: [], tools: [], extensionRegistry: registry, maxRetries: 0 });
      await started; next(); finish();
      expect((await request).content).toBe('accepted');
      await expect(streamProviderTurn({ provider: accepted, providerName: 'mock', messages: [], tools: [], extensionRegistry: registry })).rejects.toThrow('no longer active');
    } finally { release(); hook(); dispose(); await registry.unloadAll(); }
  });

  it('rolls back a failed factory and withdraws native host dispatch on binding cancellation', async () => {
    const registry = new ExtensionRegistry(), original = base(), providers = new Map([['mock', original]]);
    const owner = new AbortController(), dispose = bind(registry, providers, owner.signal);
    let api!: ExtensionAPI;
    await registry.load('owner', value => { api = value; });
    try {
      expect(() => api.registerProvider('mock', { overlay: true, create: () => { throw new Error('factory failed'); } })).toThrow('factory failed');
      expect(providers.get('mock')).toBe(original);
      expect(registry.getProviderDefinitions()).toEqual([]);
      api.registerProvider('mock', { overlay: true, create: config => new MockProvider(config) });
      const retained = providers.get('mock')!;
      owner.abort();
      expect(providers.get('mock')).toBe(original);
      expect(() => registry.assertProviderActive(retained)).toThrow('no longer active');
      expect(registry.getProviderDefinitions()).toHaveLength(1);
      dispose();
    } finally { dispose(); await registry.unloadAll(); }
  });
});
