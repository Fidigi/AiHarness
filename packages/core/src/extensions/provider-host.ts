import type { AiProvider } from '../providers/index.js';
import type { ProviderConfig } from '../types/index.js';
import { captureProviderMetadata, publishProviderMetadata } from '../providers/provider-model-metadata.js';
import type { ExtensionProvider, ExtensionRegistry } from './extension-registry.js';

/** Native composition starts with configured native instances, not already applied extension instances. */
export function bindExtensionProviderHost(options: {
  registry: ExtensionRegistry;
  providers: Map<string, AiProvider>;
  configure(type: string, definition: ExtensionProvider, original?: AiProvider): ProviderConfig;
  changed?(type: string, previous: AiProvider | undefined, current: AiProvider | undefined): void;
  signal?: AbortSignal;
}): { dispose(): void; refresh(): void } {
  const { registry, providers } = options;
  if (options.signal?.aborted) return { dispose() {}, refresh() {} };
  const bases = new Map(providers), lifetime = new AbortController();
  for (const provider of bases.values()) registry.trackProviderBase(provider);
  const applied = new Map<string, { definition: ExtensionProvider; instance: AiProvider; retire(): void }>();
  const pending = new Set<string>();
  let closed = false;
  const sync = (type: string) => {
    if (closed) return;
    const definition = registry.getProviderDefinitions().find(row => row.type === type)?.definition;
    const previous = providers.get(type), old = applied.get(type);
    const prior = pending.has(type) && old ? old.instance : previous;
    // Explicit ordinary authentication/configuration replacement supplies a new native base.
    if (old && !pending.has(type) && previous !== old.instance) {
      if (previous) bases.set(type, previous); else bases.delete(type);
      old.retire(); applied.delete(type);
    } else if (!pending.has(type) && old?.definition === definition) return;
    if (!old && !pending.has(type)) { if (previous) bases.set(type, previous); else bases.delete(type); }
    const original = bases.get(type);
    if (original) registry.trackProviderBase(original);
    old?.retire(); providers.delete(type); pending.add(type);
    let instance = original, retire: (() => void) | undefined;
    if (definition) {
      const scope = new AbortController(), abort = () => scope.abort();
      lifetime.signal.addEventListener('abort', abort, { once: true });
      const release = () => { scope.abort(); lifetime.signal.removeEventListener('abort', abort); };
      try {
        instance = registry.createProvider(options.configure(type, definition, original), original, scope.signal);
        const metadata = captureProviderMetadata(instance);
        if (closed) { release(); return; }
        if (registry.getProviderDefinitions().find(row => row.type === type)?.definition !== definition) throw new Error('Extension provider generation changed.');
        const unpublish = publishProviderMetadata(instance, metadata, !registry.isProviderBase(instance));
        retire = () => { release(); unpublish(); };
      } catch (error) { release(); throw error; }
    }
    applied.get(type)?.retire(); applied.delete(type); pending.delete(type);
    if (instance) providers.set(type, instance); else providers.delete(type);
    if (definition && instance && retire) applied.set(type, { definition, instance, retire });
    options.changed?.(type, prior, instance);
  };
  const detach = registry.onProviderChange(sync);
  const dispose = () => {
    if (closed) return;
    closed = true; lifetime.abort(); detach(); options.signal?.removeEventListener('abort', dispose);
    for (const [type, entry] of applied) {
      entry.retire();
      if (providers.get(type) !== entry.instance && !(pending.has(type) && !providers.has(type))) continue;
      const original = bases.get(type);
      if (original) providers.set(type, original); else providers.delete(type);
      options.changed?.(type, entry.instance, original);
    }
    for (const type of pending) {
      if (applied.has(type) || providers.has(type)) continue;
      const original = bases.get(type);
      if (original) providers.set(type, original);
      options.changed?.(type, undefined, original);
    }
    applied.clear(); pending.clear();
  };
  options.signal?.addEventListener('abort', dispose, { once: true });
  try { for (const { type } of registry.getProviderDefinitions()) sync(type); }
  catch (error) { dispose(); throw error; }
  return { dispose, refresh() {
    for (const type of new Set([...applied.keys(), ...registry.getProviderDefinitions().map(row => row.type)])) sync(type);
  } };
}
