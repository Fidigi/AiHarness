import { lstat, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadAgentSettings, resolveAgentCompactionContextWindow, resolveAgentCompactionSettings, resolveAgentDefaultTools, resolveAgentProviderNetworkSettings, resolveAgentResourceSelectors, resolveAgentSettingsPath } from '../config/agent-settings.js';
import { ExtensionRegistry } from '../extensions/extension-registry.js';
import { ExtensionModuleLoader } from '../extensions/module-loader.js';
import { bindExtensionProviderHost } from '../extensions/provider-host.js';
import { PluginService } from '../plugins/plugin-service.js';
import { resolveAgentDirectory, resolveInstructionPrompt } from '../prompts/instruction-context.js';
import { CredentialRedactor, ProviderCredentialService, providerCredentialEnvironmentKeys } from '../providers/credentials.js';
import { azureEnvironmentConfig } from '../providers/azure-config.js';
import { configuredNativeAdapters } from '../providers/configured-native.js';
import { resolveBedrockCredentialsEnvironment } from '../providers/bedrock-config.js';
import { bedrockCredentialConfig, GitHubCopilotProvider, LocalProvider, ProviderFactory, type AiProvider } from '../providers/index.js';
import { closeProviderNetworkDispatchers, createProviderNetworkScope, PROVIDER_NETWORK_SCOPE } from '../providers/provider-network.js';
import { resolveVertexAdcEnvironment, vertexEnvironmentConfig } from '../providers/vertex-config.js';
import { EncryptedCredentialStore } from '../security/credential-store.js';
import { ProjectTrustManager } from '../security/project-trust.js';
import { WorkspaceManager } from '../security/workspace-manager.js';
import { JsonlSessionStore, type CompactionSettings } from '../sessions/session-manager.js';
import { DEFAULT_CODING_TOOL_NAMES } from '../tools/workspace-tools.js';
import { ThemeManager, type TerminalTheme, type ThemeInventoryItem } from '../themes/theme-manager.js';
import { discoverThemeSources, type ThemeSourceSelector } from '../themes/theme-sources.js';
import type { ProviderConfig, ProviderType } from '../types/index.js';
import { createAgentResourceLoader, type LoadedAgentResources } from './resource-loader.js';
import { configuredModels, persistConfiguredModel } from './configured-models.js';
import { configuredSubscription, subscriptionProviders } from './configured-subscriptions.js';
import type { AgentSession, ConfiguredAgentModel, ConfiguredAgentSession, CreateAgentSessionOptions } from './types.js';

const builtins = ['openai', 'anthropic', 'google', 'cerebras', 'mistral-conversations', 'azure', 'vertex', 'bedrock', 'local'];

export interface ConfiguredSessionComposition {
  options: CreateAgentSessionOptions;
  store: JsonlSessionStore;
  resources: LoadedAgentResources;
  skillCommands: boolean;
  imageOptions: { autoResize?: boolean; blockImages?: boolean } | undefined;
  theme: TerminalTheme;
  themes: ThemeInventoryItem[];
  controls: WeakMap<AgentSession, Pick<ConfiguredAgentSession,
    'models' | 'setModel' | 'cycleModel' | 'theme' | 'themes' | 'newSession' | 'switchSession' | 'importSession' | 'forkSession'>>;
  models(): ConfiguredAgentModel[];
  authorizeProvider(name: string, signal?: AbortSignal, selection?: { model: string; refresh?: boolean }): Promise<AiProvider | undefined>;
  thinking(model: ConfiguredAgentModel): ConfiguredAgentModel['thinkingLevel'];
  contextWindow(provider: string, model?: string): number | undefined;
  compactionSettings(provider: string, model?: string): CompactionSettings;
  persistDefault(model: ConfiguredAgentModel, admit: () => Promise<void>): Promise<void>;
  close(): Promise<void>;
}

/** Zero-argument composition only. The cwd grant belongs to this one SDK group. */
export async function composeConfiguredSession(initialCwd: string, env: NodeJS.ProcessEnv): Promise<ConfiguredSessionComposition> {
  const homeDir = os.homedir(), cwd = await realpath(initialCwd), directory = await lstat(cwd);
  if (!directory.isDirectory()) throw new Error('SDK cwd is not a directory.');
  const trusted = async (candidate = cwd): Promise<boolean> => {
    if (candidate !== cwd) return false;
    const current = await lstat(cwd).catch(() => undefined);
    return current?.isDirectory() === true && current.dev === directory.dev && current.ino === directory.ino && await realpath(cwd) === cwd;
  };
  const check = async (): Promise<void> => { if (!await trusted()) throw new Error('Configured SDK workspace changed.'); };
  const resolved = await loadAgentSettings({ cwd, agentDir: resolveAgentDirectory(env.AI_HARNESS_AGENT_DIR, homeDir), homeDir, projectTrusted: true });
  const { settings, agentDir } = resolved;
  const offline = env.AI_HARNESS_OFFLINE === '1';
  const workspace = new WorkspaceManager({ defaultCwd: cwd, allowedRoots: [cwd] });
  await workspace.initialize();
  const plugins = new PluginService(workspace, new ProjectTrustManager(path.join(agentDir, 'trust.json')),
    path.join(agentDir, 'plugins.json'), agentDir, undefined, PluginService.resolveNpmCommand(resolved));
  const scope = createProviderNetworkScope();
  const registry = new ExtensionRegistry({ providerFactories: 'local' });
  const redactor = new CredentialRedactor();
  redactor.addEnvironment(env);
  redactor.add(settings.httpProxy);
  const lifetime = new AbortController();
  let providerHost: ReturnType<typeof bindExtensionProviderHost> | undefined;
  const close = async (): Promise<void> => {
    lifetime.abort();
    providerHost?.dispose();
    try { await registry.unloadAll(); }
    finally { await closeProviderNetworkDispatchers(scope, { permanent: true }); }
  };
  try {
    const context = { cwd, projectTrusted: true };
    await check();
    await plugins.resolveRuntimePackages(resolved, { offline, projectTrusted: true });
    const [extensionPaths, skills, prompts, instructions, themePaths] = await Promise.all([
      plugins.getEnabledResourceLocations('extension', context), plugins.getEnabledResourceLocations('skill', context),
      plugins.getEnabledResourceLocations('prompt', context), resolveInstructionPrompt({ cwd, agentDir, projectTrusted: true }),
      plugins.getEnabledResourceLocations('theme', context),
    ]);
    const loader = createAgentResourceLoader({ homeDir, agentDir, agentDirTrusted: resolved.agentDirTrusted,
      globalSkillSelectors: resolveAgentResourceSelectors(resolved, 'skills', undefined, 'global'),
      projectSkillSelectors: resolveAgentResourceSelectors(resolved, 'skills', undefined, 'project'),
      globalPromptSelectors: resolveAgentResourceSelectors(resolved, 'prompts', undefined, 'global'),
      projectPromptSelectors: resolveAgentResourceSelectors(resolved, 'prompts', undefined, 'project'),
      globalPackageSkillPaths: skills.filter(item => item.scope === 'global').map(item => item.path),
      projectPackageSkillPaths: skills.filter(item => item.scope === 'project').map(item => item.path),
      globalPackagePromptPaths: prompts.filter(item => item.scope === 'global').map(item => item.path),
      projectPackagePromptPaths: prompts.filter(item => item.scope === 'project').map(item => item.path),
    });
    const resources = await loader.load(context);
    const selectors = (values: string[] = [], baseDir: string): Array<{ pattern: string; baseDir: string }> => values
      .filter(pattern => !/^[+!-]?builtin:/u.test(pattern)).map(pattern => {
        const [, marker, target] = /^([+!-]?)(.*)$/u.exec(pattern)!;
        return target === '~' || target?.startsWith('~/') ? { baseDir: homeDir, pattern: `${marker}${target.slice(2) || '.'}` } : { baseDir, pattern };
      });
    const projectDir = path.dirname(resolved.paths.project);
    const themeSelectors: ThemeSourceSelector[] = [];
    for (const layer of ['user', 'project'] as const) {
      const baseDir = layer === 'user' ? agentDir : projectDir;
      themeSelectors.push({ pattern: `+${path.join(baseDir, 'themes')}${path.sep}`, baseDir, scope: layer, source: 'auto', trusted: true });
      for (const item of themePaths) if (item.scope === (layer === 'user' ? 'global' : 'project')) {
        themeSelectors.push({ pattern: `+${item.path}`, baseDir, scope: layer, source: 'package', trusted: true });
      }
      for (const item of selectors((layer === 'user' ? resolved.globalSettings : resolved.projectSettings).themes, baseDir)) {
        themeSelectors.push({ pattern: item.pattern, baseDir: item.baseDir, scope: layer, source: 'settings', trusted: true });
      }
    }
    await check();
    const themeSources = await discoverThemeSources(themeSelectors, context);
    const configuredTheme = env.AI_HARNESS_THEME || settings.theme || 'auto';
    const selectedTheme = /[\\/]/u.test(configuredTheme) ? resolveAgentSettingsPath(configuredTheme,
      env.AI_HARNESS_THEME ? cwd : resolved.projectSettings.theme !== undefined ? projectDir : agentDir, homeDir) : configuredTheme;
    const theme = await ThemeManager.load(selectedTheme, themeSources, env, context)
      .catch(() => ThemeManager.load('auto', [], env));
    const themes = await ThemeManager.inventory(themeSources, theme.provenance.path, context);
    await check();
    const executable = new ExtensionModuleLoader(registry, { cwd, homeDir, isProjectTrusted: trusted,
      includeGlobalLocation: false, paths: [`${path.join(agentDir, 'extensions')}${path.sep}`], isolatedPackageFiles: () => extensionPaths,
      selectors: [...selectors(resolved.globalSettings.extensions, agentDir),
        ...selectors(resolved.projectSettings.extensions, path.dirname(resolved.paths.project))],
    });
    const credentials = new ProviderCredentialService({ redactor, ...(env.AI_HARNESS_MASTER_KEY ? {
      store: new EncryptedCredentialStore(path.join(agentDir, 'credentials.enc'), env.AI_HARNESS_MASTER_KEY),
    } : {}) });
    await credentials.load();
    await check();
    const extensions = await executable.reload(cwd, check);
    if (!extensions.committed) throw new Error('Configured SDK extensions could not be loaded.');
    const providers = new Map<string, AiProvider>();
    const configs = new Map<string, ProviderConfig>();
    const credentialValues = new Map<string, string>();
    const subscriptions = new Map<string, NonNullable<ReturnType<typeof configuredSubscription>>>();
    const network = resolveAgentProviderNetworkSettings(settings);
    const commandEnv = { ...env };
    for (const [name, command] of Object.entries(settings.providerApiKeyCommands ?? {})) {
      commandEnv[`AI_HARNESS_${name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY_COMMAND`] = command;
    }
    const local = env.LOCAL_BASE_URL || env.LLAMA_BASE_URL;
    const loaded = new Set(credentials.list().map(item => item.provider));
    const configuredNames = new Set([...builtins, ...Object.keys(configuredNativeAdapters), ...subscriptionProviders,
      ...registry.getProviderDefinitions().map(row => row.type), ...(settings.defaultProvider === 'mock' ? ['mock'] : [])]);
    for (const name of configuredNames) {
      const prefix = name.toUpperCase().replace(/[^A-Z0-9]/g, '_');
      const override = providerCredentialEnvironmentKeys(name).some(key => commandEnv[key])
        || commandEnv[`AI_HARNESS_${prefix}_API_KEY_COMMAND`];
      const authorization = loaded.has(name) || override ? await credentials.resolve(name, {
        env: commandEnv, cwd, signal: lifetime.signal, allowCommands: !offline, allowRefresh: false,
      }) : undefined;
      await check();
      const grant = authorization?.credential;
      const apiKey = grant?.type === 'api-key' ? grant.apiKey : undefined;
      if (apiKey) credentialValues.set(name, apiKey);
      const base: ProviderConfig = { type: name, [PROVIDER_NETWORK_SCOPE]: scope, ...network,
        providerMaxRetries: network.maxRetries, providerMaxRetryDelayMs: network.maxRetryDelayMs,
        ...(apiKey ? { apiKey } : {}),
        ...(env[`${prefix}_MODEL`] ? { model: env[`${prefix}_MODEL`] } : {}),
        ...(env[`${prefix}_BASE_URL`] ? { baseUrl: env[`${prefix}_BASE_URL`] } : {}),
      };
      const specific = name === 'azure' ? azureEnvironmentConfig(env, apiKey) : name === 'vertex'
        ? vertexEnvironmentConfig(env, apiKey, grant?.type === 'api-key' && authorization?.descriptor.source !== 'environment' ? grant.vertexAuthMode : undefined)
          ?? (!offline && !loaded.has(name) && !override ? await resolveVertexAdcEnvironment(env, lifetime.signal) : undefined)
        : name === 'bedrock' ? { region: env.AWS_REGION || env.AWS_DEFAULT_REGION,
          ...(apiKey ? (env.AWS_BEARER_TOKEN_BEDROCK ? { apiKey } : bedrockCredentialConfig(apiKey))
            : env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY ? { accessKeyId: env.AWS_ACCESS_KEY_ID,
              secretAccessKey: env.AWS_SECRET_ACCESS_KEY, sessionToken: env.AWS_SESSION_TOKEN }
              : !loaded.has(name) && !override ? await resolveBedrockCredentialsEnvironment(env, lifetime.signal, !offline) : undefined) }
        : name === 'local' ? { ...(local ? { baseUrl: local } : {}), model: env.LOCAL_MODEL || env.LLAMA_MODEL,
          llamaCppRouter: !env.LOCAL_BASE_URL && Boolean(env.LLAMA_BASE_URL) }
        : name === 'anthropic' && env.ANTHROPIC_API_KEY === undefined && (env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_OAUTH_TOKEN)
          ? { anthropicAuthMode: 'oauth' as const }
        : name === 'google' && env.GEMINI_MODEL ? { model: env.GEMINI_MODEL }
        : name === 'cloudflare-workers-ai' || name === 'cloudflare-ai-gateway' ? { accountId: env.CLOUDFLARE_ACCOUNT_ID,
          ...(name === 'cloudflare-ai-gateway' ? { gatewayId: env.CLOUDFLARE_GATEWAY_ID } : {}) } : undefined;
      await check();
      const config = { ...base, ...specific };
      configs.set(name, config);
      try {
        const subscription = !override && !apiKey && loaded.has(name)
          ? configuredSubscription(config, commandEnv, cwd, credentials, trusted, lifetime.signal, offline) : undefined;
        if (subscription) { subscriptions.set(name, subscription); providers.set(name, subscription.adapter); continue; }
        if (!apiKey && !(name === 'local' && (local || settings.defaultProvider === name))
          && !(name === 'vertex' && specific && 'vertexAdc' in specific)
          && !(name === 'bedrock' && specific && ['accessKeyId', 'bedrockProfile', 'bedrockWebIdentity', 'bedrockEcs'].some(key => key in specific))
          && name !== 'mock') continue;
        const Adapter = Object.hasOwn(configuredNativeAdapters, name) ? configuredNativeAdapters[name as keyof typeof configuredNativeAdapters] : undefined;
        const provider = ProviderFactory.isBuiltin(name) ? ProviderFactory.create(config) : Adapter ? new Adapter(config) : undefined;
        if (provider?.validateConfig()) providers.set(name, provider);
      } catch { /* A single incomplete adapter must not disable other configured providers. */ }
    }
    providerHost = bindExtensionProviderHost({ registry, providers, configure(name, definition) {
      if (typeof definition.defaultConfig?.apiKey === 'string') redactor.add(definition.defaultConfig.apiKey);
      return { ...definition.defaultConfig, ...configs.get(name), type: name, [PROVIDER_NETWORK_SCOPE]: scope };
    } });
    registry.addVirtualProviders(providers);
    const preferred = settings.defaultProvider;
    const fallbackName = preferred && providers.has(preferred) ? preferred : providers.keys().next().value ?? 'unconfigured';
    const fallbackAdapter = providers.get(fallbackName);
    if (!offline && fallbackAdapter instanceof LocalProvider) {
      await fallbackAdapter.refreshLlamaCppModels(lifetime.signal).catch(() => undefined);
      await check();
    }
    const fallbackId = settings.defaultModel && (preferred === fallbackName || !preferred) ? settings.defaultModel
      : providers.get(fallbackName)?.getConfiguredModel() ?? (ProviderFactory.isBuiltin(fallbackName)
        ? ProviderFactory.getDefaultModel(fallbackName as ProviderType) : undefined);
    const fallback = fallbackId ? { provider: fallbackName, id: fallbackId, name: fallbackId } : undefined;
    const models = () => configuredModels(providers, fallback, settings.enabledModels, (provider, id) => {
      const subscription = subscriptions.get(provider);
      return !subscription || (subscription.modelIds()?.includes(id) ?? true);
    });
    const scoped = settings.enabledModels?.length ? models() : [];
    if (settings.enabledModels?.length && !scoped.length) throw new Error('No models match the active model scope.');
    const selected = scoped.find(item => item.provider === fallbackName && item.id === fallbackId) ?? scoped[0] ?? fallback;
    const name = selected?.provider ?? fallbackName, model = selected?.id;
    if (providers.get(name) instanceof GitHubCopilotProvider) {
      if (!model) throw new Error('GitHub Copilot requires an explicit model.');
      if (!subscriptions.get(name)?.modelIds()?.includes(model)) throw new Error('GitHub Copilot subscription or model is unavailable.');
    }
    const thinking = (candidate: ConfiguredAgentModel) => candidate.thinkingLevel
      ?? settings.modelThinkingLevels?.[`${candidate.provider}/${candidate.id}`] ?? settings.defaultThinkingLevel;
    const sessionDirectory = env.AI_HARNESS_SESSIONS_DIR ? resolveAgentSettingsPath(env.AI_HARNESS_SESSIONS_DIR, cwd, homeDir)
      : settings.sessionDir ? resolveAgentSettingsPath(settings.sessionDir,
        resolved.projectSettings.sessionDir !== undefined ? path.dirname(resolved.paths.project) : agentDir, homeDir) : path.join(agentDir, 'sessions');
    const store = new JsonlSessionStore(sessionDirectory);
    return { store, resources, close, models, thinking, theme, themes, skillCommands: settings.enableSkillCommands !== false,
      imageOptions: settings.images, controls: new WeakMap(),
      async authorizeProvider(name, signal, selection) {
        if (signal?.aborted || !await trusted()) return undefined;
        const adapter = providers.get(name);
        if (!adapter?.validateConfig()) return undefined;
        const subscription = subscriptions.get(name);
        if (subscription && (!await subscription.authorize(signal, selection?.refresh === true)
          || selection && subscription.modelIds()?.includes(selection.model) === false)) return undefined;
        const expected = credentialValues.get(name);
        if (expected !== undefined) {
          const current = await credentials.resolve(name, { env: commandEnv, cwd, signal, allowCommands: !offline, allowRefresh: false });
          if (current?.credential.type !== 'api-key' || current.credential.apiKey !== expected) return undefined;
        }
        return !signal?.aborted && providers.get(name) === adapter && await trusted() ? adapter : undefined;
      },
      contextWindow: (provider, model) => resolveAgentCompactionContextWindow(provider, model, providers.get(provider)),
      compactionSettings: (provider, model) => resolveAgentCompactionSettings(settings, provider, model),
      persistDefault: (model, admit) => persistConfiguredModel(resolved.paths.global, model, admit),
      options: { cwd, allowedRoots: [cwd], provider: { kind: 'host', name, providers },
      extensionRegistry: registry, resourceLoader: loader, isProjectTrusted: trusted, auth: { redactor },
      session: { kind: 'new', options: { ...(name === 'unconfigured' ? {} : { providerConfig: { type: name } }), model } },
      runDefaults: { model, systemPrompt: instructions.systemPrompt, thinking: selected ? thinking(selected) : settings.defaultThinkingLevel,
        thinkingBudgets: settings.thinkingBudgets, steeringMode: settings.steeringMode, followUpMode: settings.followUpMode,
        cacheWarming: settings.cacheWarming, allowedTools: [...(resolveAgentDefaultTools(settings.defaultTools, DEFAULT_CODING_TOOL_NAMES) ?? DEFAULT_CODING_TOOL_NAMES),
          ...registry.getTools({ projectCwd: cwd }).map(tool => tool.name)],
        maxRetries: settings.retry?.enabled === false ? 0 : settings.retry?.maxRetries },
      compaction: { settings: resolveAgentCompactionSettings(settings, name, model) },
    } };
  } catch (error) {
    await close();
    throw new Error(redactor.redact(error instanceof Error ? error.message : 'Configured SDK startup failed.'));
  }
}
