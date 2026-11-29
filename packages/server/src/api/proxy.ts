// ============================================================
// AI Provider API Proxy - Proxies requests to real AI APIs with SSE streaming
// ============================================================

import type { Request, Response } from 'express';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  AnthropicProvider as CoreAnthropicProvider,
  azureEnvironmentConfig,
  bedrockCredentialConfig,
  atomicWriteStableFile,
  readCompactionSummary,
  copyCompactionResponse,
  BedrockProvider,
  bindExtensionProviderHost,
  getProviderPublication,
  closeProviderNetworkDispatchers,
  createProviderNetworkScope,
  CredentialRedactor,
  GeminiProvider,
  GitHubCopilotProvider,
  OpenAICodexProvider,
  LocalProvider,
  MockProvider,
  normalizeProviderUsage,
  OpenAiProvider as CoreOpenAiProvider,
  PROVIDER_NETWORK_SCOPE,
  ProviderType,
  ProviderFactory,
  streamProviderTurn,
  readBoundedResourceText,
  VertexGeminiProvider,
  vertexEnvironmentConfig,
} from '@ai-harness/core';
import type {
  AgentProviderNetworkSettings,
  AnthropicFederationConfig,
  AiProvider,
  ChatOptions,
  ExtensionRegistry,
  ExtensionProvider,
  Message,
  ModelPricing,
  ProviderConfig,
  ProviderOAuthCredential,
  ProviderNetworkScope,
  VertexProviderConfig,
  BedrockProviderConfig,
} from '@ai-harness/core';

/** Configuration for the proxy server */
export interface ProxyServerConfig {
  /** Default timeout in milliseconds */
  timeout?: number;
  /** Explicit opt-in for the deterministic, credential-free test/demo provider. */
  enableMockProvider?: boolean;
  /** Shared provider network policy; URLs and proxy credentials are never exposed. */
  network?: AgentProviderNetworkSettings;
  /** Shared process-local scrubber for HTTP, WebSocket and log boundaries. */
  redactor?: CredentialRedactor;
}

export type ProxyChatOptions = ChatOptions & { stream?: boolean };

const UNSAFE_OPTION_IDENTIFIER = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/u;

const DEFAULT_TIMEOUT = 120_000; // 2 minutes default
const MAX_SSE_TRANSPORT_CHUNK_BYTES = 16 * 1024 * 1024;
const MAX_PROXY_STREAM_EVENTS = 100_000;
const MAX_FINAL_CONTENT_JSON_BYTES = MAX_SSE_TRANSPORT_CHUNK_BYTES - 8 * 1024;
const MAX_USAGE_PROVIDERS = 512;
const MAX_USAGE_FILE_BYTES = 1024 * 1024;

function providerNetworkConfig(
  network: AgentProviderNetworkSettings | undefined,
  scope: ProviderNetworkScope,
): Partial<ProviderConfig> & { [PROVIDER_NETWORK_SCOPE]: ProviderNetworkScope } {
  return {
    [PROVIDER_NETWORK_SCOPE]: scope,
    ...(network ? {
      transport: network.transport,
      ...(network.httpProxy ? { httpProxy: network.httpProxy } : {}),
      httpIdleTimeoutMs: network.httpIdleTimeoutMs,
      websocketConnectTimeoutMs: network.websocketConnectTimeoutMs,
      requestTimeoutMs: network.requestTimeoutMs,
      providerMaxRetries: network.maxRetries,
      providerMaxRetryDelayMs: network.maxRetryDelayMs,
    } : {}),
  };
}

// Every built-in and custom adapter below uses the shared Core network path.

interface ProxyChatResult {
  content: string;
  provider?: string;
  model?: string;
  usage?: Record<string, number>;
  /** Internal completion evidence; never part of ordinary legacy chat output. */
  compactionSummaryValid?: boolean;
}

type ProxyStreamChunk = { content: string; usage?: Record<string, number>; provider?: string; model?: string };
interface ProviderProxy {
  stream(messages: Message[], options?: ChatOptions): AsyncGenerator<ProxyStreamChunk, void, unknown>;
  chat(messages: Message[], options?: ChatOptions): Promise<ProxyChatResult>;
}

class CoreProviderProxy implements ProviderProxy {
  constructor(
    private readonly provider: AiProvider,
    private readonly legacyUsage = false,
    private readonly routing?: { registry: ExtensionRegistry; resolve(name: string): AiProvider | undefined },
  ) {}

  private usage(value: Awaited<ReturnType<AiProvider['chat']>>['usage']): Record<string, number> | undefined {
    const normalized = normalizeProviderUsage(value);
    if (!normalized) return undefined;
    if (this.legacyUsage) {
      return {
        prompt_tokens: normalized.inputTokens ?? 0,
        completion_tokens: normalized.outputTokens ?? 0,
        total_tokens: normalized.totalTokens ?? 0,
        ...(normalized.cacheReadTokens !== undefined ? { cache_read_tokens: normalized.cacheReadTokens } : {}),
        ...(normalized.cacheWriteTokens !== undefined ? { cache_write_tokens: normalized.cacheWriteTokens } : {}),
      };
    }
    return {
      promptTokens: normalized.inputTokens ?? 0,
      completionTokens: normalized.outputTokens ?? 0,
      totalTokens: normalized.totalTokens ?? 0,
      ...(normalized.cacheReadTokens !== undefined ? { cacheReadTokens: normalized.cacheReadTokens } : {}),
      ...(normalized.cacheWriteTokens !== undefined ? { cacheWriteTokens: normalized.cacheWriteTokens } : {}),
      ...(normalized.costUsd !== undefined ? { costUsd: normalized.costUsd } : {}),
    };
  }

  async chat(messages: Message[], options?: ChatOptions): Promise<ProxyChatResult> {
    const result = this.routing
      ? await this.routing.registry.chat(this.provider, messages, options, name => this.routing!.resolve(name))
      : await this.provider.chat(messages, options);
    if (!result || typeof result !== 'object') throw new Error('Provider response was invalid.');
    const own = (key: 'content' | 'model' | 'usage' | 'provider'): unknown => {
      try {
        const descriptor = Object.getOwnPropertyDescriptor(result, key);
        return descriptor && 'value' in descriptor ? descriptor.value : undefined;
      } catch { throw new Error('Provider response was invalid.'); }
    };
    const content = own('content');
    const model = own('model');
    if (typeof content !== 'string' || Buffer.byteLength(content) > 16 * 1024 * 1024
      || (model !== undefined && (typeof model !== 'string' || Buffer.byteLength(model) > 500
        || UNSAFE_OPTION_IDENTIFIER.test(model)))) {
      throw new Error('Provider response was invalid.');
    }
    const usage = this.usage(own('usage') as Awaited<ReturnType<AiProvider['chat']>>['usage']);
    const physicalProvider = own('provider');
    let compactionSummaryValid = true;
    try { copyCompactionResponse(result); } catch { compactionSummaryValid = false; }
    return { content, ...(this.routing && typeof physicalProvider === 'string' ? { provider: physicalProvider } : {}),
      ...(model === undefined ? {} : { model }), ...(usage ? { usage } : {}), compactionSummaryValid };
  }

  async *stream(
    messages: Message[],
    options?: ChatOptions,
  ): AsyncGenerator<ProxyStreamChunk, void, unknown> {
    const queue: Array<ProxyStreamChunk & { bytes: number }> = [];
    const controller = new AbortController();
    const signal = options?.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
    let queuedBytes = 0;
    let wake: (() => void) | undefined;
    let finished = false;
    let failure: Error | undefined;
    const notify = (): void => { wake?.(); wake = undefined; };
    const enqueue = (item: ProxyStreamChunk): void => {
      if (finished) return;
      if (typeof item.content !== 'string') {
        failure = new Error('Provider stream was invalid.');
        finished = true;
        controller.abort(failure);
        notify();
        return;
      }
      const bytes = Buffer.byteLength(item.content);
      if (queue.length >= 1_024 || bytes > 1024 * 1024 || queuedBytes + bytes > 4 * 1024 * 1024) {
        failure = new Error('The provider streaming queue exceeded its output limit.');
        finished = true;
        controller.abort(failure);
        notify();
        return;
      }
      queue.push({ ...item, bytes });
      queuedBytes += bytes;
      notify();
    };

    const streamChat: AiProvider['streamChat'] = this.routing
      ? async (input, chunk, complete, _error, request) => {
        const result = await streamProviderTurn({ ...request, provider: this.provider,
          providerName: this.provider.getProviderType(), model: request?.model ?? this.provider.getConfiguredModel(),
          messages: input, tools: request?.tools ?? [], routeReason: 'direct',
          extensionRegistry: this.routing!.registry, resolveProvider: name => this.routing!.resolve(name),
          onTextDelta: text => chunk(text), maxRetries: 0 });
        complete?.(result);
      } : this.provider.streamChat.bind(this.provider);
    void streamChat(
      messages,
      content => {
        if (typeof content !== 'string') enqueue({ content: content as string });
        else if (content) enqueue({ content });
      },
      response => {
        let rawUsage: unknown;
        try {
          if (response && typeof response === 'object') {
            const descriptor = Object.getOwnPropertyDescriptor(response, 'usage');
            rawUsage = descriptor && 'value' in descriptor ? descriptor.value : undefined;
          }
        } catch {
          failure = new Error('Provider stream was invalid.');
        }
        const usage = failure ? undefined
          : this.usage(rawUsage as Awaited<ReturnType<AiProvider['chat']>>['usage']);
        if (usage || this.routing) enqueue({ content: '', ...(usage ? { usage } : {}),
          ...(this.routing ? { provider: response?.provider, model: response?.model } : {}) });
        finished = true;
        notify();
      },
      error => {
        failure = error;
        finished = true;
        notify();
      },
      { ...options, signal },
    ).catch(error => {
      if (!finished) failure = error instanceof Error ? error : new Error(String(error));
      finished = true;
      notify();
    });

    try {
      while (!finished || queue.length > 0) {
        if (queue.length > 0) {
          const item = queue.shift()!;
          queuedBytes -= item.bytes;
          yield {
            content: item.content,
            ...(item.usage ? { usage: item.usage } : {}),
            ...(item.provider ? { provider: item.provider, model: item.model } : {}),
          };
        } else {
          await new Promise<void>(resolve => { wake = resolve; });
        }
      }
      if (failure) throw failure;
    } finally {
      controller.abort();
      queue.length = 0;
      queuedBytes = 0;
    }
  }
}

// ===================================================================
// Proxy Server - Main controller
// ===================================================================

type ProviderUsageMetrics = {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  costUsd: number;
};

type RecordedUsage = {
  promptTokens?: number;
  completionTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalTokens?: number;
  costUsd?: number;
};

function safeMetric(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(Number.MAX_SAFE_INTEGER, value)
    : 0;
}

function addMetric(left: number, right: number): number {
  return Math.min(Number.MAX_SAFE_INTEGER, safeMetric(left) + safeMetric(right));
}

export class AiProxyServer {
  private openaiProxy?: ProviderProxy;
  private anthropicProxy?: ProviderProxy;
  private anthropicWorkload?: AbortController;
  private localProxy?: ProviderProxy;
  private googleProxy?: CoreProviderProxy;
  private azureProxy?: CoreProviderProxy;
  private vertexProxy?: CoreProviderProxy;
  private vertexWorkload?: AbortController;
  private bedrockProxy?: CoreProviderProxy;
  private bedrockProfileLifetime?: AbortController;
  private bedrockCredentialEnvironment?: string;
  private mockProxy?: CoreProviderProxy;
  private githubCopilotProxy?: CoreProviderProxy;
  private openaiCodexProxy?: CoreProviderProxy;
  private readonly customProxies = new Map<string, CoreProviderProxy>();
  private readonly agentProviders = new Map<string, AiProvider>();
  private extensionProviders?: Map<string, AiProvider>;
  private extensionProviderHost?: ReturnType<typeof bindExtensionProviderHost>;
  private readonly extensionProviderNames = new Set<string>();
  private readonly sessionProviders = new Map<ExtensionRegistry, { providers: Map<string,AiProvider>; host: ReturnType<typeof bindExtensionProviderHost> }>();

  private publishAgentProvider(type: string, provider?: AiProvider): void {
    if (provider) this.agentProviders.set(type, provider); else this.agentProviders.delete(type);
    if (this.extensionProviders) {
      if (provider) this.extensionProviders.set(type, provider); else this.extensionProviders.delete(type);
      this.extensionProviderHost?.refresh();
    }
    for (const {providers,host} of this.sessionProviders.values()) {
      if (provider) providers.set(type,provider); else providers.delete(type);
      try { host.refresh(); } catch { /* A failed local overlay must not block native publication. */ }
    }
  }

  private configureExtensionProvider(type:string, definition:ExtensionProvider, original?:AiProvider):ProviderConfig {
    const config = original ? (original as unknown as { config: ProviderConfig }).config : {};
    const secret = definition.defaultConfig?.apiKey;
    if (typeof secret === 'string') this.redactor.add(secret);
    return { ...config, ...definition.defaultConfig, ...providerNetworkConfig(this.network, this.networkScope), type };
  }

  bindSessionProviders(registry: ExtensionRegistry): void {
    const providers = new Map(this.agentProviders);
    const host = bindExtensionProviderHost({registry,providers,configure:(...args)=>this.configureExtensionProvider(...args)});
    this.sessionProviders.set(registry,{providers,host});
  }

  releaseSessionProviders(registry: ExtensionRegistry): void {
    const binding=this.sessionProviders.get(registry);
    this.sessionProviders.delete(registry);
    binding?.host.dispose();
  }

  getSessionProvider(registry:ExtensionRegistry,type:string):AiProvider|undefined {
    const binding=this.sessionProviders.get(registry);
    const provider=(binding?.providers ?? this.agentProviders).get(type.toLowerCase());
    if (provider) { try { registry.assertProviderActive(provider); } catch { return undefined; } }
    return provider;
  }

  /** Explicit native composition; provider factories never run from a catalogue read. */
  bindExtensionProviders(registry: ExtensionRegistry, changed: (type: string) => void): void {
    this.extensionProviderHost?.dispose();
    const providers = this.extensionProviders = new Map(this.agentProviders);
    this.extensionProviderHost = bindExtensionProviderHost({ registry, providers,
      configure: (...args) => this.configureExtensionProvider(...args),
      changed: type => {
        this.extensionProviderNames.clear();
        for (const row of registry.getProviderDefinitions()) this.extensionProviderNames.add(row.type);
        changed(type);
      },
    });
  }
  private readonly usage = new Map<string, ProviderUsageMetrics>();
  private usageFile?: string;
  private usageWrite: Promise<void> = Promise.resolve();
  private pricingFor?: (provider: string, model: string | undefined) => ModelPricing | undefined;
  private readonly config: { timeout: number; enableMockProvider: boolean };
  private network?: AgentProviderNetworkSettings;
  private networkScope: ProviderNetworkScope = createProviderNetworkScope();
  private redactor: CredentialRedactor;

  constructor(config?: ProxyServerConfig) {
    this.config = {
      timeout: config?.timeout ?? DEFAULT_TIMEOUT,
      enableMockProvider: config?.enableMockProvider
        ?? process.env.AI_HARNESS_ENABLE_MOCK_PROVIDER === '1',
    };
    this.network = config?.network;
    this.redactor = config?.redactor ?? new CredentialRedactor();
    this.redactor.addEnvironment(process.env);
    this.redactor.add(this.network?.httpProxy);
    const network = providerNetworkConfig(this.network, this.networkScope);

    // Initialize proxies from environment variables if available
    const openaiKey = process.env.OPENAI_API_KEY;
    if (openaiKey) {
      try {
        const provider = new CoreOpenAiProvider({
          ...network,
          type: ProviderType.OPENAI,
          apiKey: openaiKey,
          model: process.env.OPENAI_MODEL || 'gpt-4o',
        });
        this.openaiProxy = new CoreProviderProxy(provider, true);
        this.publishAgentProvider('openai', provider);
      } catch { /* Skip initialization */ }
    }

    const anthropicKey = process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_OAUTH_TOKEN;
    if (anthropicKey) {
      try {
        const provider = new CoreAnthropicProvider({
          ...network,
          type: ProviderType.ANTHROPIC,
          apiKey: anthropicKey,
          anthropicAuthMode: process.env.ANTHROPIC_API_KEY ? 'api-key' : 'oauth',
          baseUrl: process.env.ANTHROPIC_BASE_URL,
          model: process.env.ANTHROPIC_MODEL || 'claude-3-haiku-20240307',
        });
        this.anthropicProxy = new CoreProviderProxy(provider, true);
        this.publishAgentProvider('anthropic', provider);
      } catch { /* Skip initialization */ }
    }

    const googleKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (googleKey) {
      const provider = new GeminiProvider({
        ...network,
        type: ProviderType.GOOGLE,
        apiKey: googleKey,
        model: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
      });
      this.googleProxy = new CoreProviderProxy(provider);
      this.publishAgentProvider('google', provider);
    }

    const azure = azureEnvironmentConfig(process.env);
    if (azure) {
      const provider = ProviderFactory.create({ ...network, ...azure });
      this.azureProxy = new CoreProviderProxy(provider);
      this.publishAgentProvider('azure', provider);
    }
    const vertex = vertexEnvironmentConfig(process.env);
    if (vertex) {
      const provider = new VertexGeminiProvider({ ...network, ...vertex });
      this.vertexProxy = new CoreProviderProxy(provider);
      this.publishAgentProvider('vertex', provider);
    }
    if (process.env.AWS_BEARER_TOKEN_BEDROCK || process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
      const provider = new BedrockProvider({
        ...network,
        type: ProviderType.BEDROCK,
        ...(process.env.AWS_BEARER_TOKEN_BEDROCK ? { apiKey: process.env.AWS_BEARER_TOKEN_BEDROCK } : {}),
        region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION,
        baseUrl: process.env.BEDROCK_BASE_URL,
        model: process.env.BEDROCK_MODEL,
      });
      this.bedrockProxy = new CoreProviderProxy(provider);
      this.publishAgentProvider('bedrock', provider);
    }

    const localBaseUrl = process.env.LOCAL_BASE_URL || process.env.LLAMA_BASE_URL;
    if (localBaseUrl) {
      try {
        const apiKey = process.env.LOCAL_API_KEY || process.env.LLAMA_API_KEY;
        const baseUrl = normalizeLocalBaseUrl(localBaseUrl);
        const model = process.env.LOCAL_MODEL || process.env.LLAMA_MODEL || 'local-model';
        const provider = new LocalProvider({
          ...network,
          type: ProviderType.LOCAL,
          ...(apiKey ? { apiKey } : {}),
          baseUrl,
          model,
        });
        this.localProxy = new CoreProviderProxy(provider, true);
        this.publishAgentProvider('local', provider);
      } catch { /* Skip initialization */ }
    }

    if (this.config.enableMockProvider) {
      const provider = new MockProvider({ type: ProviderType.MOCK });
      this.mockProxy = new CoreProviderProxy(provider);
      this.publishAgentProvider('mock', provider);
    }
  }

  /** Subscription composition never enters the API-key or custom-dialect paths. */
  setGitHubCopilotSubscription(model: string, credentialSource: (signal?: AbortSignal) => Promise<ProviderOAuthCredential | undefined>): void {
    const provider = new GitHubCopilotProvider({ ...providerNetworkConfig(this.network, this.networkScope), type: 'github-copilot', model }, async signal => {
      const credential = await credentialSource(signal);
      this.redactor.add(credential?.accessToken); this.redactor.add(credential?.refreshToken);
      return credential;
    });
    this.publishAgentProvider('github-copilot', provider);
    this.githubCopilotProxy = new CoreProviderProxy(provider);
  }

  setOpenAICodexSubscription(model: string, credentialSource: (signal?: AbortSignal) => Promise<ProviderOAuthCredential | undefined>): void {
    const provider = new OpenAICodexProvider({ ...providerNetworkConfig(this.network, this.networkScope), type: 'openai-codex', model }, async signal => {
      const credential = await credentialSource(signal);
      this.redactor.add(credential?.accessToken); this.redactor.add(credential?.refreshToken);
      return credential;
    });
    this.publishAgentProvider('openai-codex', provider);
    this.openaiCodexProxy = new CoreProviderProxy(provider);
  }

  /** Trusted startup fallback only; no workload path is admitted from API configuration DTOs. */
  setAnthropicFederation(config: AnthropicFederationConfig, baseUrl?: string, model?: string): void {
    const controller = new AbortController();
    const provider = new CoreAnthropicProvider({ ...providerNetworkConfig(this.network, this.networkScope), type: 'anthropic', baseUrl, model,
      anthropicFederation: { ...config, signal: config.signal ? AbortSignal.any([config.signal, controller.signal]) : controller.signal, redactor: this.redactor } });
    this.anthropicWorkload?.abort(); this.anthropicWorkload = controller;
    this.anthropicProxy = new CoreProviderProxy(provider, true); this.publishAgentProvider('anthropic', provider);
  }

  hasAnthropicFederation(): boolean { return !!this.anthropicWorkload; }

  /** Trusted startup fallback only; file authority never comes from an HTTP configuration DTO. */
  setVertexAdc(config: VertexProviderConfig): void {
    if (!config.vertexAdc) throw new Error('Invalid Vertex ADC configuration.');
    const controller = new AbortController(), lifetime = config.vertexAdc.signal;
    const provider = new VertexGeminiProvider({ ...providerNetworkConfig(this.network, this.networkScope), type: 'vertex',
      project: config.project, location: config.location, baseUrl: config.baseUrl, model: config.model,
      vertexAdc: { ...config.vertexAdc, signal: lifetime ? AbortSignal.any([lifetime, controller.signal]) : controller.signal, redactor: this.redactor } });
    this.vertexWorkload?.abort(); this.vertexWorkload = controller;
    this.vertexProxy = new CoreProviderProxy(provider); this.publishAgentProvider('vertex', provider);
  }

  hasVertexAdc(): boolean { return !!this.vertexWorkload; }

  /** Trusted profile fallback only; HTTP configuration cannot choose credential files. */
  setBedrockProfile(config: BedrockProviderConfig): void {
    if (!config.bedrockProfile) throw new Error('Invalid Bedrock profile configuration.');
    this.setBedrockCredentials(config);
  }

  /** Trusted native AWS source only; no credential endpoint/file authority comes from HTTP DTOs. */
  setBedrockCredentials(config: BedrockProviderConfig): void {
    if ([config.bedrockProfile, config.bedrockEcs, config.bedrockWebIdentity].filter(Boolean).length !== 1) throw new Error('Invalid Bedrock credential configuration.');
    const source = config.bedrockProfile ?? config.bedrockEcs ?? config.bedrockWebIdentity!, controller = new AbortController(), lifetime = source.signal;
    lifetime?.throwIfAborted(); const signal = lifetime ? AbortSignal.any([lifetime, controller.signal]) : controller.signal;
    const provider = new BedrockProvider({ ...providerNetworkConfig(this.network, this.networkScope), type: 'bedrock',
      region: config.region, baseUrl: config.baseUrl, model: config.model, ...(config.bedrockProfile
        ? { bedrockProfile: { ...config.bedrockProfile, signal, redactor: this.redactor } }
        : config.bedrockEcs ? { bedrockEcs: { relativeUri: config.bedrockEcs.relativeUri, fullUri: config.bedrockEcs.fullUri,
          authorizationToken: config.bedrockEcs.authorizationToken, authorizationTokenFile: config.bedrockEcs.authorizationTokenFile, signal, redactor: this.redactor } }
        : { bedrockWebIdentity: { roleArn: config.bedrockWebIdentity!.roleArn, tokenFile: config.bedrockWebIdentity!.tokenFile,
          roleSessionName: config.bedrockWebIdentity!.roleSessionName, durationSeconds: config.bedrockWebIdentity!.durationSeconds,
          region: config.bedrockWebIdentity!.region, signal, redactor: this.redactor } }) });
    this.bedrockProfileLifetime?.abort(); this.bedrockProfileLifetime = controller;
    this.bedrockCredentialEnvironment = config.bedrockProfile ? 'AWS_PROFILE' : config.bedrockWebIdentity ? 'AWS_WEB_IDENTITY_TOKEN_FILE' : config.bedrockEcs!.relativeUri ? 'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI' : 'AWS_CONTAINER_CREDENTIALS_FULL_URI';
    this.bedrockProxy = new CoreProviderProxy(provider); this.publishAgentProvider('bedrock', provider);
  }

  getBedrockCredentialEnvironmentVariable(): string | undefined { return this.bedrockProfileLifetime ? this.bedrockCredentialEnvironment : undefined; }
  hasBedrockProfile(): boolean { return this.getBedrockCredentialEnvironmentVariable() === 'AWS_PROFILE'; }

  /** Set provider API keys dynamically and refresh both chat and agent adapters. */
  setApiKey(type: 'openai' | 'anthropic' | 'google' | 'azure' | 'vertex' | 'bedrock' | 'local', apiKey: string, baseUrl?: string, model?: string, anthropicAuthMode: 'api-key' | 'oauth' = 'api-key', vertexAuthMode: 'api-key' | 'bearer' = 'bearer'): void {
    if (apiKey) this.redactor.add(apiKey);
    const bedrockCredential = type === 'bedrock' ? bedrockCredentialConfig(apiKey) : undefined;
    if (type === 'bedrock' && !bedrockCredential) throw new Error('Invalid provider credential.');
    if (bedrockCredential) this.redactor.addAll(Object.values(bedrockCredential));
    let provider: AiProvider;
    const network = providerNetworkConfig(this.network, this.networkScope);
    if (type === 'openai') {
      provider = new CoreOpenAiProvider({ ...network, type: ProviderType.OPENAI, apiKey, baseUrl, model });
      this.openaiProxy = new CoreProviderProxy(provider, true);
    } else if (type === 'anthropic') {
      provider = new CoreAnthropicProvider({ ...network, type: ProviderType.ANTHROPIC, apiKey, baseUrl, model, anthropicAuthMode });
      this.anthropicWorkload?.abort(); this.anthropicWorkload = undefined;
      this.anthropicProxy = new CoreProviderProxy(provider, true);
    } else if (type === 'google') {
      provider = new GeminiProvider({
        ...network,
        type: ProviderType.GOOGLE,
        apiKey,
        baseUrl,
        model: model || 'gemini-2.0-flash',
      });
      this.googleProxy = new CoreProviderProxy(provider);
    } else if (type === 'azure') {
      const azure = baseUrl ? undefined : azureEnvironmentConfig(process.env, apiKey);
      provider = ProviderFactory.create({
        ...network, ...azure, type: ProviderType.AZURE, apiKey,
        ...(baseUrl ? { baseUrl } : {}),
        model: model || azure?.model || 'gpt-4o',
        ...(model ? { deployment: model } : {}),
      });
      this.azureProxy = new CoreProviderProxy(provider);
    } else if (type === 'vertex') {
      provider = new VertexGeminiProvider({
        ...network, type: ProviderType.VERTEX, apiKey, baseUrl, model: model || 'gemini-2.0-flash', vertexAuthMode,
      });
      this.vertexWorkload?.abort(); this.vertexWorkload = undefined;
      this.vertexProxy = new CoreProviderProxy(provider);
    } else if (type === 'bedrock') {
      const config: ProviderConfig = {
        ...network,
        ...bedrockCredential,
        type: ProviderType.BEDROCK,
        ...(baseUrl ? { baseUrl } : {}),
        model,
      };
      provider = new BedrockProvider(config);
      this.bedrockProfileLifetime?.abort(); this.bedrockProfileLifetime = undefined;
      this.bedrockProxy = new CoreProviderProxy(provider);
    } else {
      const normalizedBaseUrl = normalizeLocalBaseUrl(baseUrl || 'http://localhost:11434/v1');
      const selectedModel = model || 'local-model';
      provider = new LocalProvider({
        ...network,
        type: ProviderType.LOCAL,
        ...(apiKey ? { apiKey } : {}),
        baseUrl: normalizedBaseUrl,
        model: selectedModel,
      });
      this.localProxy = new CoreProviderProxy(provider, true);
    }
    this.publishAgentProvider(type, provider);
  }

  /** Drop this runtime's cached transports after credentials or endpoints change. */
  resetNetworkDispatchers(): Promise<void> {
    return closeProviderNetworkDispatchers(this.networkScope);
  }

  /** Permanently close transports owned by this proxy generation. */
  closeNetworkDispatchers(): Promise<void> {
    this.extensionProviderHost?.dispose(); this.extensionProviderHost = undefined;
    this.extensionProviders = undefined; this.extensionProviderNames.clear();
    return closeProviderNetworkDispatchers(this.networkScope, { permanent: true });
  }

  /** Start a fresh transport generation when an explicitly supplied proxy is reused. */
  async rotateNetworkScope(): Promise<void> {
    const previous = this.networkScope;
    this.networkScope = createProviderNetworkScope();
    const config = providerNetworkConfig(this.network, this.networkScope);
    for (const provider of new Set([...this.agentProviders.values(), ...(this.extensionProviders?.values() ?? [])])) {
      Object.assign((provider as unknown as { config: ProviderConfig }).config, config);
    }
    await closeProviderNetworkDispatchers(previous, { permanent: true });
  }

  /** Apply one policy to built-ins and extension/custom adapters without recreating secrets. */
  setNetworkSettings(network: AgentProviderNetworkSettings): void {
    this.network = { ...network };
    this.redactor.add(network.httpProxy);
    const config = providerNetworkConfig(network, this.networkScope);
    for (const provider of new Set([...this.agentProviders.values(), ...(this.extensionProviders?.values() ?? [])])) {
      Object.assign((provider as unknown as { config: ProviderConfig }).config, config);
    }
  }

  setCredentialRedactor(redactor: CredentialRedactor): void {
    this.redactor = redactor;
    this.redactor.addEnvironment(process.env);
    this.redactor.add(this.network?.httpProxy);
  }

  getCredentialRedactor(): CredentialRedactor {
    return this.redactor;
  }

  redactText(value: string): string {
    return this.redactor.redact(value);
  }

  redactJson<T>(value: T): T {
    return this.redactor.redactJson(value);
  }

  getNetworkSettings(): Omit<AgentProviderNetworkSettings, 'httpProxy'> & { proxyConfigured: boolean } | undefined {
    if (!this.network) return undefined;
    const { httpProxy, ...settings } = this.network;
    return { ...settings, proxyConfigured: Boolean(httpProxy) };
  }

  /** Register or atomically replace an operator-defined provider adapter. */
  setCustomProvider(type: string, provider: AiProvider): void {
    const normalized = type.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_-]{1,63}$/.test(normalized)
      || ['openai', 'anthropic', 'google', 'azure', 'vertex', 'bedrock', 'local', 'mock', 'github-copilot', 'openai-codex'].includes(normalized)) {
      throw new Error(`Invalid custom provider id: ${type}`);
    }
    const providerConfig = (provider as unknown as { config: ProviderConfig }).config;
    this.redactor.add(typeof providerConfig.apiKey === 'string' ? providerConfig.apiKey : undefined);
    for (const value of Object.values(providerConfig.customHeaders ?? {})) {
      if (typeof value === 'string') this.redactor.add(value);
    }
    Object.assign(providerConfig, providerNetworkConfig(this.network, this.networkScope));
    this.customProxies.set(normalized, new CoreProviderProxy(provider));
    this.publishAgentProvider(normalized, provider);
  }

  removeProvider(type: string): boolean {
    const normalized = type.toLowerCase();
    const custom = this.customProxies.delete(normalized);
    this.publishAgentProvider(normalized);
    if (custom) return true;
    switch (normalized) {
      case 'openai': this.openaiProxy = undefined; break;
      case 'anthropic': this.anthropicWorkload?.abort(); this.anthropicWorkload = undefined; this.anthropicProxy = undefined; break;
      case 'google': this.googleProxy = undefined; break;
      case 'azure': this.azureProxy = undefined; break;
      case 'vertex': this.vertexWorkload?.abort(); this.vertexWorkload = undefined; this.vertexProxy = undefined; break;
      case 'bedrock': this.bedrockProfileLifetime?.abort(); this.bedrockProfileLifetime = undefined; this.bedrockProxy = undefined; break;
      case 'local': this.localProxy = undefined; break;
      case 'github-copilot': this.githubCopilotProxy = undefined; break;
      case 'openai-codex': this.openaiCodexProxy = undefined; break;
      default: return false;
    }
    return true;
  }

  /** Provider instance used by the detached multi-turn runtime. */
  getAgentProvider(type: string): AiProvider | undefined {
    const provider = (this.extensionProviders ?? this.agentProviders).get(type.toLowerCase());
    if (provider && this.virtualRegistry) { try { this.virtualRegistry.assertProviderActive(provider); } catch { return undefined; } }
    return provider;
  }

  /** Restore process-independent provider metrics and configure model-price lookup. */
  async initializeUsage(
    filePath: string,
    pricingFor: (provider: string, model: string | undefined) => ModelPricing | undefined,
  ): Promise<void> {
    this.usageFile = filePath;
    this.pricingFor = pricingFor;
    this.usage.clear();
    try {
      const parsed = JSON.parse(await readBoundedResourceText(filePath, MAX_USAGE_FILE_BYTES)) as {
        providers?: Record<string, Partial<ProviderUsageMetrics>>;
      };
      const providers = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        && parsed.providers && typeof parsed.providers === 'object' && !Array.isArray(parsed.providers)
        ? Object.entries(parsed.providers).slice(0, MAX_USAGE_PROVIDERS)
        : [];
      for (const [provider, value] of providers) {
        if (!/^[a-z][a-z0-9_-]{1,63}$/.test(provider) || !value || typeof value !== 'object'
          || Array.isArray(value)) continue;
        this.usage.set(provider, {
          requests: safeMetric(value.requests),
          inputTokens: safeMetric(value.inputTokens),
          outputTokens: safeMetric(value.outputTokens),
          cacheReadTokens: safeMetric(value.cacheReadTokens),
          cacheWriteTokens: safeMetric(value.cacheWriteTokens),
          totalTokens: safeMetric(value.totalTokens),
          costUsd: safeMetric(value.costUsd),
        });
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('[UsageMetrics] Unable to load usage data.');
      }
    }
  }

  /** Record every provider turn, including intermediate tool-call turns, and return its calculated cost. */
  recordUsage(type: string, model: string | undefined, usage: RecordedUsage): number | undefined {
    const key = type.toLowerCase();
    const inputTokens = safeMetric(usage.promptTokens);
    const outputTokens = safeMetric(usage.completionTokens);
    const cacheReadTokens = safeMetric(usage.cacheReadTokens);
    const cacheWriteTokens = safeMetric(usage.cacheWriteTokens);
    const totalTokens = safeMetric(usage.totalTokens) || inputTokens + outputTokens;
    const pricing = this.pricingFor?.(key, model);
    const uncachedInputTokens = Math.max(0, inputTokens - cacheReadTokens - cacheWriteTokens);
    const calculatedCost = pricing ? (
      uncachedInputTokens * safeMetric(pricing.inputPerMillion)
      + outputTokens * safeMetric(pricing.outputPerMillion)
      + cacheReadTokens * safeMetric(pricing.cacheReadPerMillion ?? pricing.inputPerMillion)
      + cacheWriteTokens * safeMetric(pricing.cacheWritePerMillion ?? pricing.inputPerMillion)
    ) / 1_000_000 : undefined;
    const costUsd = typeof usage.costUsd === 'number' && Number.isFinite(usage.costUsd) && usage.costUsd >= 0
      ? usage.costUsd : calculatedCost;
    const current = this.usage.get(key) ?? {
      requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0,
      cacheWriteTokens: 0, totalTokens: 0, costUsd: 0,
    };
    current.requests = addMetric(current.requests, 1);
    current.inputTokens = addMetric(current.inputTokens, inputTokens);
    current.outputTokens = addMetric(current.outputTokens, outputTokens);
    current.cacheReadTokens = addMetric(current.cacheReadTokens, cacheReadTokens);
    current.cacheWriteTokens = addMetric(current.cacheWriteTokens, cacheWriteTokens);
    current.totalTokens = addMetric(current.totalTokens, totalTokens);
    current.costUsd = addMetric(current.costUsd, costUsd ?? 0);
    if (this.usage.has(key) || (/^[a-z][a-z0-9_-]{1,63}$/.test(key) && this.usage.size < MAX_USAGE_PROVIDERS)) {
      this.usage.set(key, current);
    }
    this.queueUsageWrite();
    return costUsd;
  }

  getUsage(type: string): ProviderUsageMetrics | undefined {
    const usage = this.usage.get(type.toLowerCase());
    return usage ? { ...usage } : undefined;
  }

  async flushUsage(): Promise<void> {
    await this.usageWrite;
  }

  private queueUsageWrite(): void {
    if (!this.usageFile) return;
    this.usageWrite = this.usageWrite.catch(() => undefined).then(async () => {
      const filePath = this.usageFile!;
      await mkdir(path.dirname(filePath), { recursive: true });
      const providers = Object.fromEntries([...this.usage].sort(([left], [right]) => left.localeCompare(right)));
      await atomicWriteStableFile(filePath, `${JSON.stringify({ version: 1, providers }, null, 2)}\n`, {
        overwrite: true,
        maxBytes: MAX_USAGE_FILE_BYTES,
        mode: 0o600,
      });
    }).catch(() => {
      console.error('[UsageMetrics] Unable to persist metrics.');
    });
  }

  /** Check if a provider is configured */
  isConfigured(type: string): boolean {
    if (this.extensionProviderNames.has(type.toLowerCase())) {
      const provider = this.getAgentProvider(type);
      return provider ? getProviderPublication(provider)?.available === true : false;
    }
    if (this.virtualRegistry?.getVirtualProvider(type)) return true;
    switch (type.toLowerCase()) {
      case 'openai': return !!this.openaiProxy;
      case 'anthropic': return !!this.anthropicProxy;
      case 'google': return !!this.googleProxy;
      case 'azure': return !!this.azureProxy;
      case 'vertex': return !!this.vertexProxy;
      case 'bedrock': return !!this.bedrockProxy;
      case 'local': return !!this.localProxy;
      case 'github-copilot': return !!this.githubCopilotProxy;
      case 'openai-codex': return !!this.openaiCodexProxy;
      case 'mock': return !!this.mockProxy;
      default: return this.customProxies.has(type.toLowerCase());
    }
  }

  /** Get configured providers list without exposing credentials. */
  getProviders(registry?:ExtensionRegistry): Array<{ type: string; configured: boolean }> {
    const providers = [
      { type: 'openai', configured: !!this.openaiProxy },
      { type: 'anthropic', configured: !!this.anthropicProxy },
      { type: 'google', configured: !!this.googleProxy },
      { type: 'azure', configured: !!this.azureProxy },
      { type: 'vertex', configured: !!this.vertexProxy },
      { type: 'bedrock', configured: !!this.bedrockProxy },
      { type: 'local', configured: !!this.localProxy },
      { type: 'github-copilot', configured: !!this.githubCopilotProxy },
      { type: 'openai-codex', configured: !!this.openaiCodexProxy },
      ...(this.config.enableMockProvider ? [{ type: 'mock', configured: true }] : []),
      ...[...this.customProxies.keys()].sort().map(type => ({ type, configured: true })),
    ];
    if (registry) {
      const names=new Set([...providers.map(row=>row.type),...(this.sessionProviders.get(registry)?.providers.keys() ?? [])]);
      return [...names].map(type=>{
        const provider=this.getSessionProvider(registry,type);
        return {type,configured:!!provider && (getProviderPublication(provider)?.available ?? true)};
      });
    }
    for (const type of this.extensionProviderNames) {
      const existing = providers.find(row => row.type === type), configured = this.isConfigured(type);
      if (existing) existing.configured = configured; else providers.push({ type, configured });
    }
    return providers;
  }

  /** Expose the configured timeout for route/integration layers. */
  getTimeoutMs(): number {
    return this.config.timeout;
  }

  /** Send a chat request (streaming or non-streaming) */
  async sendChat(
    providerType: string,
    messages: Message[],
    options?: ProxyChatOptions,
    onChunk?: (chunk: { content: string; usage?: Record<string, number> }) => void,
    forCompaction = false,
  ): Promise<{ content: string; provider?: string; model?: string; usage?: Record<string, number> }> {
    const provider = this.getProxy(providerType, options?.model);

    if (!provider) {
      throw new Error(`Provider "${providerType}" is not configured. Set API key via environment variable or /api/config endpoint.`);
    }

    let finalUsage: Record<string, number> | undefined;

    // Streaming mode (preferred for web UI)
    const safeMessages = this.redactJson(messages);
    const safeOptions = options ? this.redactJson(options) : undefined;
    if (!forCompaction && safeOptions?.stream !== false && onChunk) {
      const stream = provider.stream(safeMessages, safeOptions);
      const contentRedactor = this.redactor.createStream();
      const contentParts: string[] = [];
      let fullContentBytes = 0;
      let streamEvents = 0;
      let physical: { provider?: string; model?: string } = {};
      for await (const chunk of stream) {
        if (chunk.provider) physical = { provider: chunk.provider, model: chunk.model };
        if (++streamEvents > MAX_PROXY_STREAM_EVENTS || typeof chunk.content !== 'string') {
          throw new Error('Provider response is invalid.');
        }
        const content = contentRedactor.push(chunk.content);
        fullContentBytes += Buffer.byteLength(content);
        if (fullContentBytes > 16 * 1024 * 1024) throw new Error('Provider response exceeded its output limit.');
        if (content) contentParts.push(content);
        finalUsage = chunk.usage ?? finalUsage;
        if (content || chunk.usage) onChunk({ ...chunk, content });
      }
      const finalContent = contentRedactor.flush();
      if (finalContent) {
        fullContentBytes += Buffer.byteLength(finalContent);
        if (fullContentBytes > 16 * 1024 * 1024) throw new Error('Provider response exceeded its output limit.');
        contentParts.push(finalContent);
        onChunk({ content: finalContent });
      }

      if (finalUsage) this.recordProxyUsage(physical.provider ?? providerType, physical.model ?? safeOptions?.model, finalUsage);
      return this.redactJson({ content: contentParts.join(''), model: safeOptions?.model, usage: finalUsage, ...physical });
    }

    // Non-streaming mode
    const rawResult = await provider.chat(safeMessages, safeOptions);
    const compactionSummaryValid = rawResult.compactionSummaryValid;
    const result = this.redactJson(rawResult);
    if (result.usage) this.recordProxyUsage(result.provider ?? providerType, result.model ?? safeOptions?.model, result.usage);
    if (forCompaction) {
      if (compactionSummaryValid === false) throw new Error('Compaction did not produce a complete bounded text summary.');
      readCompactionSummary(result);
    }
    return { content: result.content, ...(result.provider ? { provider: result.provider } : {}),
      ...(result.model === undefined ? {} : { model: result.model }), ...(result.usage ? { usage: result.usage } : {}) };
  }

  private recordProxyUsage(provider: string, model: string | undefined, usage: Record<string, number>): void {
    this.recordUsage(provider, model, {
      promptTokens: usage.promptTokens ?? usage.prompt_tokens ?? usage.input_tokens,
      completionTokens: usage.completionTokens ?? usage.completion_tokens ?? usage.output_tokens,
      cacheReadTokens: usage.cacheReadTokens ?? usage.cache_read_tokens,
      cacheWriteTokens: usage.cacheWriteTokens ?? usage.cache_write_tokens,
      totalTokens: usage.totalTokens ?? usage.total_tokens,
      costUsd: usage.costUsd ?? usage.cost_usd,
    });
  }

  /** Send a chat request with SSE streaming (returns ReadableStream for SSE) */
  async sendChatSSE(
    providerType: string,
    messages: Message[],
    options?: ProxyChatOptions,
  ): Promise<{ stream: ReadableStream<Uint8Array>; error?: Error }> {
    const proxy = this.getProxy(providerType, options?.model);

    if (!proxy) {
      return {
        stream: createSSEError('Provider request failed.'),
      };
    }

    try {
      const operation = new AbortController();
      let chatStream: AsyncGenerator<ProxyStreamChunk, void, unknown> | undefined;
      let cancelled = false;
      let resumeDemand: (() => void) | undefined;
      const stream = new ReadableStream<Uint8Array>({
        start: controller => {
          void (async () => {
          const contentParts: string[] = [];
          let fullContentBytes = 0;
          let fullContentJsonBytes = 0;
          let streamEvents = 0;
          let finalUsage: Record<string, number> | undefined;
          let physical: { provider?: string; model?: string } = {};
          const contentRedactor = this.redactor.createStream();
          const waitForDemand = async (): Promise<void> => {
            while (!cancelled && (controller.desiredSize ?? 0) <= 0) {
              await new Promise<void>(resolve => { resumeDemand = resolve; });
              resumeDemand = undefined;
            }
          };
          const enqueue = async (event: string, data: Record<string, unknown>): Promise<void> => {
            await waitForDemand();
            if (!cancelled) controller.enqueue(textToSSE(event, data));
          };
          await enqueue('message_start', { provider: this.redactText(providerType) });

          try {
            const safeMessages = this.redactJson(messages);
            const safeOptions = options ? this.redactJson(options) : undefined;
            const signal = safeOptions?.signal
              ? AbortSignal.any([safeOptions.signal, operation.signal])
              : operation.signal;
            chatStream = proxy.stream(safeMessages, { ...safeOptions, signal });
            for await (const chunk of chatStream) {
              if (cancelled) break;
              if (chunk.provider) physical = { provider: chunk.provider, model: chunk.model };
              if (++streamEvents > MAX_PROXY_STREAM_EVENTS) {
                throw new Error('The provider response exceeded its event limit.');
              }
              const content = contentRedactor.push(chunk.content);
              fullContentBytes += Buffer.byteLength(content);
              const encodedContent = JSON.stringify(content);
              fullContentJsonBytes += Buffer.byteLength(encodedContent) - 2;
              if (fullContentBytes > 16 * 1024 * 1024
                || fullContentJsonBytes > MAX_FINAL_CONTENT_JSON_BYTES) {
                throw new Error('The provider response exceeded the output limit.');
              }
              if (content) contentParts.push(content);
              finalUsage = chunk.usage ?? finalUsage;
              if (content) await enqueue('text_delta', { content });
            }
            const finalContent = contentRedactor.flush();
            if (finalContent && !cancelled) {
              fullContentBytes += Buffer.byteLength(finalContent);
              fullContentJsonBytes += Buffer.byteLength(JSON.stringify(finalContent)) - 2;
              if (fullContentBytes > 16 * 1024 * 1024
                || fullContentJsonBytes > MAX_FINAL_CONTENT_JSON_BYTES) {
                throw new Error('The provider response exceeded the output limit.');
              }
              contentParts.push(finalContent);
              await enqueue('text_delta', { content: finalContent });
            }
            if (!cancelled) {
              if (finalUsage) this.recordProxyUsage(physical.provider ?? providerType, physical.model ?? safeOptions?.model, finalUsage);
              await enqueue('message_end', {
                content: contentParts.join(''), ...physical,
                ...(finalUsage ? { usage: finalUsage } : {}),
              });
            }
          } catch {
            const suffix = contentRedactor.flush();
            if (suffix && !cancelled) await enqueue('text_delta', { content: suffix });
            if (!cancelled) await enqueue('error', { message: 'Provider request failed.' });
          } finally {
            if (!cancelled) controller.close();
          }
          })().catch(() => {
            if (!cancelled) {
              try { controller.error(new Error('Provider request failed.')); }
              catch { /* The stream may already be closed. */ }
            }
          });
        },
        pull() {
          resumeDemand?.();
        },
        cancel(reason) {
          cancelled = true;
          operation.abort(reason);
          resumeDemand?.();
          void chatStream?.return?.().catch(() => undefined);
        },
      });

      return { stream };
    } catch {
      return { stream: createSSEError('Provider request failed.') };
    }
  }

  private virtualRegistry?: ExtensionRegistry;
  setVirtualModelRegistry(registry: ExtensionRegistry): void { this.virtualRegistry = registry; }

  private getProxy(type: string, model?: string): ProviderProxy | null {
    if (this.extensionProviderNames.has(type.toLowerCase())) {
      const provider = this.getAgentProvider(type);
      return provider && getProviderPublication(provider)?.available && this.virtualRegistry
        ? new CoreProviderProxy(provider, false, { registry: this.virtualRegistry, resolve: name => this.getAgentProvider(name) }) : null;
    }
    const virtual = this.virtualRegistry?.getVirtualProvider(type);
    if (virtual && this.virtualRegistry?.virtualModels.get(type, model ?? virtual.getConfiguredModel())) {
      return new CoreProviderProxy(virtual, false, { registry: this.virtualRegistry, resolve: name => this.getAgentProvider(name) });
    }
    switch (type.toLowerCase()) {
      case 'openai': return this.openaiProxy ?? null;
      case 'anthropic': return this.anthropicProxy ?? null;
      case 'google': return this.googleProxy ?? null;
      case 'azure': return this.azureProxy ?? null;
      case 'vertex': return this.vertexProxy ?? null;
      case 'bedrock': return this.bedrockProxy ?? null;
      case 'local': return this.localProxy ?? null;
      case 'github-copilot': return this.githubCopilotProxy ?? null;
      case 'openai-codex': return this.openaiCodexProxy ?? null;
      case 'mock': return this.mockProxy ?? null;
      default: return this.customProxies.get(type.toLowerCase()) ?? null;
    }
  }
}

// ===================================================================
// SSE Helpers
// ===================================================================

function normalizeLocalBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, '');
  return normalized.endsWith('/v1') ? normalized : `${normalized}/v1`;
}

function textToSSE(eventType: string, data: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`);
}

function createSSEError(message: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(textToSSE('error', { message }));
      controller.close();
    },
  });
}

// ===================================================================
// Express Route Handlers
// ===================================================================

export function createProxyRoutes(
  proxy: AiProxyServer,
  options: {
    persistApiKey?: (provider: string, apiKey: string, vertexAuthMode?: 'api-key' | 'bearer') => Promise<void>;
  } = {},
) {
  /** GET /api/providers - List configured providers */
  const providersHandler = (_req: Request, res: Response): void => {
    res.json(proxy.getProviders());
  };

  /** POST /api/config - Set API keys dynamically */
  const configHandler = async (req: Request, res: Response): Promise<void> => {
    try {
      const { type, apiKey, baseUrl, model, vertexAuthMode } = (req.body ?? {}) as {
        type: string;
        apiKey?: string;
        baseUrl?: string;
        model?: string;
        vertexAuthMode?: 'api-key' | 'bearer';
      };

      if (typeof type !== 'string' || (type !== 'local' && (typeof apiKey !== 'string' || !apiKey))
        || (apiKey !== undefined && (typeof apiKey !== 'string' || !apiKey
          || Buffer.byteLength(apiKey) > 64 * 1024
          || /[\u0000-\u001f\u007f-\u009f]/u.test(apiKey)))
        || (model !== undefined && (typeof model !== 'string' || !model.trim()
          || Buffer.byteLength(model) > 500 || UNSAFE_OPTION_IDENTIFIER.test(model)))) {
        res.status(400).json({ error: 'Missing or invalid provider configuration' });
        return;
      }

      const providerType = (['openai', 'anthropic', 'google', 'azure', 'vertex', 'bedrock', 'local'] as const).find(candidate => candidate === type) ?? null;
      if (vertexAuthMode !== undefined && (providerType !== 'vertex' || vertexAuthMode !== 'api-key' && vertexAuthMode !== 'bearer')) {
        res.status(400).json({ error: 'Invalid Vertex authentication mode' }); return;
      }
      if (!providerType) {
        res.status(400).json({ error: 'Invalid provider type' });
        return;
      }
      if (providerType === 'bedrock' && (!apiKey || !bedrockCredentialConfig(apiKey))) {
        res.status(400).json({ error: 'Invalid provider credential' });
        return;
      }

      let normalizedBaseUrl: string | undefined;
      if (baseUrl !== undefined) {
        if (typeof baseUrl !== 'string' || Buffer.byteLength(baseUrl) > 2_048) {
          res.status(400).json({ error: 'Invalid provider endpoint' });
          return;
        }
        try {
          const parsed = new URL(baseUrl);
          if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
            || parsed.search || parsed.hash
            || (providerType !== 'local' && parsed.protocol !== 'https:')) throw new Error('invalid');
          normalizedBaseUrl = parsed.toString().replace(/\/$/u, '');
        } catch {
          res.status(400).json({ error: 'Invalid provider endpoint' });
          return;
        }
      }

      if (apiKey) {
        if (!options.persistApiKey) throw new Error('Credential storage is unavailable.');
        await options.persistApiKey(providerType, apiKey, vertexAuthMode);
      }
      proxy.setApiKey(providerType, apiKey || '', normalizedBaseUrl, model?.trim(), 'api-key', vertexAuthMode);

      res.json({ success: true, message: `Provider "${type}" configured` });
    } catch {
      if (!res.headersSent) {
        res.status(400).json({ error: 'Provider configuration is invalid.' });
      }
    }
  };

  return { providersHandler, configHandler };
}
