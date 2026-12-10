import {
  buildProviderModelCatalog,
  discoverProviderModelIds,
  getPublishedModelMetadata,
  getProviderPublishedModels,
  getProviderPublication,
  readPublishedProviderApi,
  inferModelCapabilities,
  type PublishedModelMetadata,
  type ProviderModelState,
  type AiProvider,
  type ExtensionRegistry,
  type VirtualModelRegistry,
} from '@ai-harness/core';
import type {
  ModelCapabilities,
  ModelPricing,
  ProviderModelCatalog,
  CustomModelDefinition,
} from '@ai-harness/core';
import type { AiProxyServer } from '../api/proxy.js';

export {
  PUBLISHED_MODEL_METADATA_VERSION,
  getPublishedModelMetadata,
} from '@ai-harness/core';
export type PublishedModel = PublishedModelMetadata;

/** Cached, non-secret catalogue assembled from published metadata and live provider discovery. */
export class ModelCatalogService {
  private readonly discovered = new Map<string, string[]>();
  private readonly discoverySources = new Map<string, AiProvider>();
  private readonly nativeDeclarations = new WeakMap<AiProvider, Pick<ProviderModelState,'configuredModel'|'discoveryAuthoritative'|'publishedModels'>>();
  private updatedAt?: string;
  private lastCatalog?: ProviderModelCatalog[];
  private publicationRevision=0;
  private refreshedAt = 0;
  private refreshPromise?: Promise<void>;

  constructor(
    private readonly proxy: AiProxyServer,
    private readonly customModels: () => CustomModelDefinition[] = () => [],
    private readonly cacheTtlMs = 5 * 60_000,
    private readonly virtualModels?: () => VirtualModelRegistry,
  ) {}

  async getCatalog(refresh = false): Promise<ProviderModelCatalog[]> {
    const changedSource = this.proxy.getProviders().some(({ type }) => {
      const provider = this.proxy.getAgentProvider(type);
      if (provider && getProviderPublication(provider)) return false;
      return provider?.isModelDiscoveryAuthoritative?.() || provider?.canDiscoverModels() && this.discoverySources.get(type) !== provider;
    });
    if (refresh || changedSource || !this.updatedAt || Date.now() - this.refreshedAt >= this.cacheTtlMs) await this.refresh(refresh);
    const revision=this.publicationRevision,catalog=this.buildCatalog();if(revision===this.publicationRevision)this.lastCatalog=structuredClone(catalog);return catalog;
  }

  /** Configured/published models and previous discovery results; never refresh or contact a provider. */
  readLocalCatalog(): ProviderModelCatalog[] { return this.buildCatalog(); }

  /** Last ordinarily assembled catalogue only: no provider methods, credentials, discovery or callbacks. */
  readCached(): ProviderModelCatalog[] | undefined { return this.lastCatalog?structuredClone(this.lastCatalog):undefined; }

  getUpdatedAt(): string {
    return this.updatedAt ?? new Date(0).toISOString();
  }

  getCapabilities(provider: string, model: string | undefined,registry?:ExtensionRegistry): ModelCapabilities | undefined {
    if (!model) return undefined;
    if(registry)return this.readSessionCatalog(registry).find(group=>group.provider===provider)?.models
      .find(row=>row.id===model)?.capabilities ?? inferModelCapabilities(provider,model);
    const custom = this.customModels().find(candidate => candidate.provider === provider && candidate.id === model);
    if (custom) return { ...custom.capabilities };
    const published = this.publishedModel(provider, model);
    return published ? { ...published.capabilities } : inferModelCapabilities(provider, model);
  }

  getPricing(provider: string, model: string | undefined): ModelPricing | undefined {
    if (!model) return undefined;
    const custom = this.customModels().find(candidate => candidate.provider === provider && candidate.id === model);
    if (custom?.pricing) return { ...custom.pricing };
    const published = this.publishedModel(provider, model);
    return published?.pricing ? { ...published.pricing } : undefined;
  }

  private publishedModel(provider: string, model: string): PublishedModelMetadata | undefined {
    const instance = this.proxy.getAgentProvider(provider);
    const models = instance ? getProviderPublishedModels(instance) : undefined;
    return models === undefined ? getPublishedModelMetadata(provider, model) : models.find(candidate => candidate.id === model);
  }

  /** Drop source-bound discovery after provider replacement/removal/rename. */
  invalidateProvider(provider: string): void {
    this.publicationRevision++;this.lastCatalog=undefined;
    this.discovered.delete(provider);
    this.discoverySources.delete(provider);
    this.refreshedAt = 0;
    this.updatedAt = undefined;
  }

  async refresh(includeExtensions = true): Promise<void> {
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = (async () => {
      for (const [type, source] of this.discoverySources) {
        if (this.proxy.getAgentProvider(type) !== source) {
          this.discoverySources.delete(type);
          this.discovered.delete(type);
        }
      }
      const configuredProviders = this.proxy.getProviders().filter(({ type }) => {
        const provider = this.proxy.getAgentProvider(type);
        if (!provider) return false;
        const publication = getProviderPublication(provider);
        return publication ? includeExtensions && publication.canDiscover : provider.canDiscoverModels();
      });
      await Promise.all(configuredProviders.map(async ({ type }) => {
        const provider = this.proxy.getAgentProvider(type);
        if (!provider) return;
        if (this.discoverySources.get(type) !== provider) this.discovered.delete(type);
        this.discoverySources.set(type, provider);
        try {
          const models = await discoverProviderModelIds(provider);
          if (this.proxy.getAgentProvider(type) === provider) this.discovered.set(type, models);
        } catch {
          // Account access cannot fall back to a stale successful discovery.
          if (provider.isModelDiscoveryAuthoritative?.()) this.discovered.delete(type);
          // Ordinary discovery retains its last successful bounded cache.
        }
      }));
      this.updatedAt = new Date().toISOString();
      this.refreshedAt = Date.now();
    })().finally(() => {
      this.refreshPromise = undefined;
    });
    return this.refreshPromise;
  }

  /** Read captured declarations and exact-instance cached discovery only, never invoke a provider. */
  readSessionCatalog(registry?:ExtensionRegistry): ProviderModelCatalog[] {
    return this.buildCatalog(registry,true);
  }

  private buildCatalog(registry?:ExtensionRegistry,passive=false): ProviderModelCatalog[] {
    const providerStates = new Map(this.proxy.getProviders(registry).map(provider => [provider.type, provider.configured]));
    const custom=this.customModels();
    for (const model of custom) {
      if (!providerStates.has(model.provider)) providerStates.set(model.provider,
        registry ? !!this.proxy.getSessionProvider(registry,model.provider) : !passive && this.proxy.isConfigured(model.provider));
    }
    const catalog = buildProviderModelCatalog([...providerStates].map(([provider, configured]) => {
      const instance = registry?this.proxy.getSessionProvider(registry,provider):this.proxy.getAgentProvider(provider);
      const publication = instance ? getProviderPublication(instance) : undefined;
      const native=instance && !publication ? passive?this.nativeDeclarations.get(instance):{
        configuredModel:instance.getConfiguredModel(),discoveryAuthoritative:instance.isModelDiscoveryAuthoritative?.()===true,
        publishedModels:getProviderPublishedModels(instance),
      } : undefined;
      if(instance && native && !passive)this.nativeDeclarations.set(instance,native);
      return { provider, configured: configured && (!passive || !!publication || !!native),
        configuredModel: publication?.configuredModel ?? native?.configuredModel,
        discoveryAuthoritative: publication?.discoveryAuthoritative ?? native?.discoveryAuthoritative,
        publishedModels: instance && publication ? getProviderPublishedModels(instance) : native?.publishedModels,
        getModelApi: (model: string) => instance && (!passive || publication) ? readPublishedProviderApi(instance, model) : undefined,
        discoveredModels: instance && this.discoverySources.get(provider) === instance ? this.discovered.get(provider) : publication?.cachedModels,
      };
    }), custom);
    return (registry?.virtualModels ?? this.virtualModels?.())?.overlayCatalog(catalog) ?? catalog;
  }
}
