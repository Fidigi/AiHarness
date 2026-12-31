import type { AiProvider } from './index.js';
import { getPublishedModelMetadata, type PublishedThinkingLevel, type PublishedModelMetadata } from './published-models.js';
import type { ModelPricing } from '../types/index.js';
import { readOwnedPublishedModel } from './published-model-reader.js';
import { chatCatalogueOwner, currentChatProfiles, withdrawnChatId } from './chat-withdrawals.js';

type Source = Pick<AiProvider, 'getPublishedModels' | 'getModelApi'>;
type Snapshot = {
  models: PublishedModelMetadata[] | undefined;
  apis: Readonly<Record<string, string | undefined>>;
  configuredModel?: string;
  available: boolean;
  discoveryAuthoritative: boolean;
  canDiscover: boolean;
  cachedModels: string[];
};
const snapshots = new WeakMap<Source, Array<{ value: Snapshot }>>();
const retiredSnapshots = new WeakMap<Source, { value: Snapshot }>();
function publishedSnapshot(provider: Source): { value: Snapshot } | undefined {
  return snapshots.get(provider)?.at(-1) ?? retiredSnapshots.get(provider);
}

/** Native composition captures guest metadata during an explicit registration, not a read. */
export function captureProviderMetadata(provider: AiProvider): Snapshot {
  const models = readPublishedModels(provider, undefined, true);
  const apis: Record<string, string | undefined> = Object.create(null);
  for (const model of models ?? []) {
    try { const api = provider.getModelApi?.(model.id); apis[model.id] = typeof api === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(api) ? api : undefined; }
    catch { apis[model.id] = undefined; }
  }
  const configuredModel = provider.getConfiguredModel();
  const cached = provider.getCachedAvailableModelIds?.(), cachedModels: string[] = [];
  if (Array.isArray(cached)) {
    const count = data(cached, 'length');
    for (let index = 0; index < Math.min(typeof count === 'number' ? count : 0, 500); index++) {
      const value = data(cached, String(index)); if (text(value)) cachedModels.push(value.trim());
    }
  }
  return { models, apis, cachedModels, ...(text(configuredModel) ? { configuredModel } : {}), available: provider.validateConfig() === true,
    discoveryAuthoritative: provider.isModelDiscoveryAuthoritative?.() === true, canDiscover: provider.canDiscoverModels() === true };
}

/** Exact snapshot retirement restores any independently owned earlier publication. */
export function publishProviderMetadata(provider: Source, value: Snapshot, retain = false): () => void {
  const entries = snapshots.get(provider) ?? [];
  const entry = { value: structuredClone(value) };
  entries.push(entry); snapshots.set(provider, entries);
  if (retain) retiredSnapshots.set(provider, entry);
  let retired = false;
  return () => {
    if (retired) return;
    retired = true;
    const index = entries.indexOf(entry);
    if (index >= 0) entries.splice(index, 1);
    if (!entries.length && snapshots.get(provider) === entries) snapshots.delete(provider);
  };
}

export function getProviderPublication(provider: Source): Omit<Snapshot, 'models' | 'apis'> | undefined {
  const value = publishedSnapshot(provider)?.value;
  if (!value) return undefined;
  return { ...(value.configuredModel ? { configuredModel: value.configuredModel } : {}), available: value.available,
    discoveryAuthoritative: value.discoveryAuthoritative, canDiscover: value.canDiscover, cachedModels: [...value.cachedModels] };
}

export function updatePublishedProviderModel(provider: Source, model: string): void {
  const entry = publishedSnapshot(provider);
  if (!entry) return;
  if (text(model)) entry.value.configuredModel = model.trim(); else delete entry.value.configuredModel;
}

export function readPublishedProviderApi(provider: Source, model: string): string | undefined {
  const snapshot = publishedSnapshot(provider);
  if (typeof model !== 'string') return undefined;
  if (!snapshot) return provider.getModelApi?.(model);
  const api = data(snapshot.value.apis, model);
  return typeof api === 'string' ? api : undefined;
}

function data(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined;
  try { return Object.getOwnPropertyDescriptor(value, key)?.value; } catch { return undefined; }
}
function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 500 && !/[\u0000-\u001f\u007f]/.test(value);
}
function positive(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }

/** Passive catalogue. Keep full declarations available to exact lookups and live discovery. */
export function getProviderPublishedModels(
  provider: Pick<AiProvider, 'getPublishedModels' | 'getModelApi'>,
): PublishedModelMetadata[] | undefined {
  const rows = readPublishedModels(provider), owner = chatCatalogueOwner(provider);
  if (!owner || !rows) return rows;
  const snapshot = publishedSnapshot(provider), native = provider as AiProvider;
  if (owner === 'openrouter' && (snapshot ? snapshot.value.discoveryAuthoritative : native.isModelDiscoveryAuthoritative?.())) return rows;
  return currentChatProfiles(owner, rows, snapshot ? snapshot.value.configuredModel : native.getConfiguredModel());
}

/** Resolve only a previously declared, exact retired ID. Never synthesize a model from a label. */
export function getWithdrawnChatModel(provider: AiProvider, reference: string): PublishedModelMetadata | undefined {
  const id = withdrawnChatId(provider, reference);
  return id ? readPublishedModels(provider, id)?.find(row => row.id === id) : undefined;
}

/** Internal targeted projection; undefined still means undeclared, not withdrawn. */
export function getDeclaredProviderPublishedModel(
  provider: Pick<AiProvider, 'getPublishedModels' | 'getModelApi'>, model: string,
): PublishedModelMetadata[] | undefined {
  return readPublishedModels(provider, model);
}

function readPublishedModels(
  provider: Pick<AiProvider, 'getPublishedModels' | 'getModelApi'>, model?: string, capture = false,
): PublishedModelMetadata[] | undefined {
  const snapshot = capture ? undefined : publishedSnapshot(provider);
  if (snapshot) return structuredClone(snapshot.value.models?.filter(row => model === undefined || row.id === model));
  let raw: unknown;
  try { raw = (model === undefined ? undefined : readOwnedPublishedModel(provider, model)) ?? provider.getPublishedModels?.(); } catch { return []; }
  if (raw === undefined) return undefined;
  return normalizePublishedModels(raw, model, provider);
}

/** Data projection shared with active generic OAuth sessions; no provider lookup on the data-only path. */
export function normalizePublishedModels(raw: unknown, model?: string, provider?: Source): PublishedModelMetadata[] {
  try { if (!Array.isArray(raw)) return []; } catch { return []; }
  const models: PublishedModelMetadata[] = [], seen = new Set<string>();
  const count = data(raw, 'length');
  if (!positive(count) && count !== 0) return [];
  for (let index = 0; index < Math.min(count as number, 500); index++) {
    const row = data(raw, String(index)), id = data(row, 'id');
    if (model !== undefined && (!text(id) || id.trim() !== model)) continue;
    const name = data(row, 'name'), capabilities = data(row, 'capabilities');
    const reasoning = data(capabilities, 'reasoning'), imageInput = data(capabilities, 'imageInput'), toolCalls = data(capabilities, 'toolCalls');
    if (!text(id) || !text(name) || seen.has(id.trim()) || typeof reasoning !== 'boolean' || typeof imageInput !== 'boolean' || typeof toolCalls !== 'boolean') continue;
    const rawApi = data(row, 'api'), api = typeof rawApi === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(rawApi) ? rawApi : undefined;
    try { const bound = provider?.getModelApi?.(id.trim()); if (api && typeof bound === 'string' && api !== bound) continue; } catch { continue; }
    const contextWindow = data(row, 'contextWindow'), maxOutputTokens = data(row, 'maxOutputTokens'), rawPricing = data(row, 'pricing');
    const pricing: ModelPricing = {};
    for (const key of ['inputPerMillion', 'outputPerMillion', 'cacheReadPerMillion', 'cacheWritePerMillion'] as const) {
      const value = data(rawPricing, key); if (typeof value === 'number' && Number.isFinite(value) && value >= 0) pricing[key] = value;
    }
    const rawCache = data(row, 'promptCache'), promptCache: { short?: number; long?: number } = {};
    for (const key of ['short', 'long'] as const) {
      const value = data(rawCache, key); if (positive(value) && value <= 86_400) promptCache[key] = value;
    }
    const rawThinking = data(row, 'thinkingLevelMap'), thinkingLevelMap: Partial<Record<PublishedThinkingLevel, string | null>> = {};
    for (const key of ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const) {
      const value = data(rawThinking, key); if (value === null || text(value)) thinkingLevelMap[key] = value;
    }
    const rawResize = data(data(data(row, 'inputLimits'), 'images'), 'resize');
    const maxWidth = data(rawResize, 'maxWidth'), maxHeight = data(rawResize, 'maxHeight'), maxBytes = data(rawResize, 'maxBytes'), jpegQuality = data(rawResize, 'jpegQuality');
    const resize = positive(maxWidth) && maxWidth <= 8192 && positive(maxHeight) && maxHeight <= 8192
      && positive(maxBytes) && maxBytes <= 16 * 1024 * 1024 && positive(jpegQuality) && jpegQuality <= 100
      ? { maxWidth, maxHeight, maxBytes, jpegQuality } : undefined;
    seen.add(id.trim());
    models.push({ id: id.trim(), name: name.trim(), capabilities: { reasoning, imageInput, toolCalls }, ...(api ? { api } : {}),
      ...(resize ? { inputLimits: { images: { resize } } } : {}),
      ...(positive(contextWindow) ? { contextWindow } : {}), ...(positive(maxOutputTokens) ? { maxOutputTokens } : {}),
      ...(Object.keys(pricing).length ? { pricing } : {}),
      ...(Object.keys(promptCache).length ? { promptCache } : {}),
      ...(rawThinking === null ? { thinkingLevelMap: null } : Object.keys(thinkingLevelMap).length ? { thinkingLevelMap } : {}) });
  }
  return models;
}

/** An adapter declaration is authoritative; only an undeclared source uses legacy aliases. */
export function getProviderPublishedModel(
  provider: string, model: string, source?: Pick<AiProvider, 'getPublishedModels' | 'getModelApi'>,
): PublishedModelMetadata | undefined {
  const models = source ? getDeclaredProviderPublishedModel(source, model) : undefined;
  return models === undefined ? getPublishedModelMetadata(provider, model) : models.find(row => row.id === model);
}
