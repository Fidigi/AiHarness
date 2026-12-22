import { lstat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { resolveModelScope } from '../providers/model-catalog.js';
import { getProviderPublishedModels, getWithdrawnChatModel } from '../providers/provider-model-metadata.js';
import type { AiProvider } from '../providers/index.js';
import { readBoundedResourceText } from '../resources/resource-manager.js';
import { atomicWriteStableFile } from '../security/stable-file.js';
import type { ConfiguredAgentModel } from './types.js';

export function configuredModels(providers: ReadonlyMap<string, AiProvider>, preferred: ConfiguredAgentModel | undefined,
  patterns?: readonly string[], allowed: (provider: string, id: string) => boolean = () => true): ConfiguredAgentModel[] {
  const items = new Map<string, ConfiguredAgentModel>();
  const add = (model: ConfiguredAgentModel): void => {
    if (allowed(model.provider, model.id)) items.set(`${model.provider}/${model.id}`, model);
  };
  for (const [provider, adapter] of providers) {
    const id = adapter.getConfiguredModel();
    if (id) add({ provider, id, name: id });
    for (const row of getProviderPublishedModels(adapter) ?? []) add({ provider, id: row.id, name: row.name });
  }
  if (preferred && providers.has(preferred.provider) && !items.has(`${preferred.provider}/${preferred.id}`)
    && ((!patterns?.length && preferred.provider !== 'github-copilot') || !getWithdrawnChatModel(providers.get(preferred.provider)!, preferred.id))) add(preferred);
  const all = [...items.values()];
  if (!patterns?.length) return all;
  return resolveModelScope(patterns, all, reference => {
    const raw = reference.replace(/:(off|minimal|low|medium|high|xhigh|max)$/iu, '');
    const candidates = [...all];
    for (const [provider, adapter] of providers) {
      const row = getWithdrawnChatModel(adapter, raw.toLowerCase().startsWith(`${provider.toLowerCase()}/`) ? raw.slice(provider.length + 1) : raw);
      if (row && !items.has(`${provider}/${row.id}`) && allowed(provider, row.id)) candidates.push({ provider, id: row.id, name: row.name });
    }
    return candidates;
  }).models.map(({ model, thinkingLevel }) => ({ ...model, ...(thinkingLevel ? { thinkingLevel } : {}) }));
}

/** Explicit global default publication only. Read exact original bytes and refuse intervening edits. */
export async function persistConfiguredModel(file: string, model: ConfiguredAgentModel, admit: () => Promise<void>): Promise<void> {
  const limit = 256 * 1024;
  const read = async (): Promise<string | undefined> => {
    const exists = await lstat(file).catch(error => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (!exists) return undefined;
    return readBoundedResourceText(file, limit);
  };
  await admit();
  const previous = await read();
  const value: unknown = previous === undefined ? {} : JSON.parse(previous.replace(/^\uFEFF/u, ''));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Configured SDK settings are invalid.');
  if (previous === undefined) await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await atomicWriteStableFile(file, JSON.stringify({ ...value, defaultProvider: model.provider, defaultModel: model.id }, null, 2) + '\n', {
    maxBytes: limit, overwrite: previous !== undefined, beforeCommit: async () => {
      await admit();
      if (await read() !== previous) throw new Error('Configured SDK settings changed before saving the default model.');
      await admit();
    },
  });
}
