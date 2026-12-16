import path from 'node:path';
import { resolveVirtualModelFallback } from '@ai-harness/core';
import os from 'node:os';
import type { Readable } from 'node:stream';
import {
  agentToolExposure,
  bindExtensionProviderHost,
  collectToolSearchLoadedNames,
  createAgentToolLoadout,
  createMcpOAuthProviderFactory,
  CredentialRedactor,
  DEFAULT_CODING_TOOL_NAMES,
  EncryptedCredentialStore,
  ExtensionRegistry,
  JsonlSessionStore,
  loadAgentSettings,
  McpOAuthCredentialManager,
  McpSessionHost,
  PluginService,
  ProjectTrustManager,
  SessionManager,
  WorkspaceManager,
  readMcpServerTestTarget,
  registerWorkspaceTools,
  resolveInstructionPrompt,
  resolvePreTrustAgentDirectory,
  resolveProjectTrust,
  resolveAgentCompactionSettings,
  resolveAgentDefaultTools,
  resolveAgentResourceSelectors,
  resolveAgentThinkingLevel,
  selectRegisteredTools,
  isDeclaredToolExposure,
  toChatToolDefinitions,
  type ResolvedAgentSettings,
  type ThinkingLevel,
} from '@ai-harness/core';
import { reserveProcessStdoutForJsonLines } from '../cli/json-output.js';
import { resolvePackageNpmOptions } from '../cli/package-command.js';
import { configuredBuiltinExtensions, configuredExtensionSelectors, explicitExtensionFiles, temporaryPackageSources, ExtensionLoader } from '../extensions/extension-loader.js';
import {
  applyAgentModelSettings,
  createConfiguredProviders,
  getConfiguredSpecializedProviders,
  resolveStartupProvider,
} from '../providers/configured-providers.js';
import { createCliProviderRuntime } from '../providers/provider-runtime.js';
import { resolveOfflineMode } from '../cli/offline-mode.js';
import { cliToolsDisabled, cliToolSelectionOptions, unknownCliToolNames } from '../cli/tool-selection.js';
import { resolveStartupSession, resolveStartupSessionDirectory, resolveStartupSessionFile } from '../sessions/startup-session.js';
import { ResourceManager } from '../resources/resource-manager.js';
import { RpcExtensionUiBridge } from './rpc-extension-ui.js';
import { isRpcCommandRequest, RpcController, rpcParseError } from './rpc-controller.js';
import { readRpcFrames } from './rpc-input.js';

const MAX_PENDING_RPC_REQUESTS = 256;

export interface RpcStartupOptions {
  /** Explicit snapshot overrides the process environment for embedded hosts. */
  offline?: boolean;
  noSession?: boolean;
  sessionDir?: string;
  provider?: string;
  model?: string;
  models?: string[];
  apiKey?: string;
  thinking?: ThinkingLevel;
  systemPrompt?: string;
  appendSystemPrompts?: string[];
  noContextFiles?: boolean;
  continueSession?: boolean;
  session?: string;
  sessionId?: string;
  fork?: string;
  name?: string;
  extensions?: string[];
  noExtensions?: boolean;
  noMcp?: boolean;
  /** Internal, already-loaded startup generation. Supply registry and loader together. */
  extensionRegistry?: ExtensionRegistry;
  extensionLoader?: ExtensionLoader;
  packageService?: PluginService;
  skills?: string[];
  promptTemplates?: string[];
  noSkills?: boolean;
  noPromptTemplates?: boolean;
  tools?: string[];
  excludeTools?: string[];
  noBuiltinTools?: boolean;
  noTools?: boolean;
  projectTrust?: boolean;
  input?: Readable;
  output?: (record: Record<string, unknown>) => void | Promise<void>;
  /** Internal process-local redactor shared with the CLI composition root. */
  credentialRedactor?: CredentialRedactor;
}

function reportSettingsDiagnostics(
  settings: ResolvedAgentSettings,
  redact: (value: string) => string,
): void {
  for (const diagnostic of settings.diagnostics) {
    const field = diagnostic.setting ? ` [${diagnostic.setting}]` : '';
    process.stderr.write(`${redact(`Warning: Settings ignored (${diagnostic.path})${field}: ${diagnostic.message}`)}\n`);
  }
}

/**
 * JSONL stdin/stdout composition root for headless integrations. This module
 * owns framing and startup; RpcController owns stateful command execution.
 */
export async function runRpcMode(options: RpcStartupOptions = {}): Promise<'SIGINT' | 'SIGTERM' | undefined> {
  const contextReloadTrustOverride = options.projectTrust;
  const contextReloadIncludeContextFiles = !options.noContextFiles;
  const contextReloadHomeDir = os.homedir();
  const offline = options.offline ?? resolveOfflineMode();
  const redactor = options.credentialRedactor ?? new CredentialRedactor();
  redactor.add(options.apiKey);
  redactor.addEnvironment(process.env);
  const reservedOutput = options.output ? undefined : reserveProcessStdoutForJsonLines(
    () => redactor.createStream(),
    value => redactor.redact(value),
  );
  const outputSink = options.output ?? reservedOutput!.write;
  let outputTail: Promise<void> = Promise.resolve();
  let outputFailure: unknown;
  const output = (record: Record<string, unknown>): Promise<void> => {
    const operation = outputTail.then(async () => {
      if (outputFailure) throw outputFailure;
      await outputSink(redactor.redactJson(record));
    });
    outputTail = operation.then(
      () => undefined,
      error => { outputFailure ??= error ?? new Error('RPC output delivery failed.'); },
    );
    void operation.catch(() => undefined);
    return operation;
  };
  const input = options.input ?? process.stdin;
  const extensionUi = new RpcExtensionUiBridge(
    output,
    value => redactor.redact(value),
    value => redactor.redactJson(value),
  );
  const sessionManager = new SessionManager({
    redactText: value => redactor.redact(value),
    redactJson: value => redactor.redactJson(value),
  });
  const extensionRegistry = options.extensionRegistry ?? new ExtensionRegistry();
  let controller: RpcController | undefined;
  let sessionReady = false;
  let providerRuntime: Awaited<ReturnType<typeof createCliProviderRuntime>> | undefined;
  const providerHost = new AbortController();
  let mcpHost: McpSessionHost | undefined;
  let interrupted: 'SIGINT' | 'SIGTERM' | undefined;
  let signalClosedInput = false;
  const stopForSignal = (signal: 'SIGINT' | 'SIGTERM'): void => {
    if (interrupted) return;
    interrupted = signal;
    providerHost.abort();
    providerRuntime?.close();
    process.exitCode = signal === 'SIGINT' ? 130 : 143;
    extensionUi.close();
    if (controller) void controller.close().catch(() => undefined);
    if (!input.destroyed) {
      signalClosedInput = true;
      input.destroy();
    }
  };
  const interrupt = (): void => stopForSignal('SIGINT');
  const terminate = (): void => stopForSignal('SIGTERM');
  if (input === process.stdin) {
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
  }

  let runError: unknown;
  const pending = new Set<Promise<void>>();
  try {
    if (!!options.extensionRegistry !== !!options.extensionLoader) {
      throw new Error('Prepared RPC extensions require both registry and loader.');
    }
    const cwd = process.cwd();
    const workspaceManager = new WorkspaceManager({ allowedRoots: [cwd], defaultCwd: cwd });
    await workspaceManager.initialize();
    const canonicalCwd = await workspaceManager.getDefaultCwd();
    const trustFilePath = path.join(resolvePreTrustAgentDirectory(canonicalCwd), 'trust.json');
    const trustManager = new ProjectTrustManager(trustFilePath);
    await trustManager.load();
    const bootstrapSettings = await loadAgentSettings({ cwd: canonicalCwd, projectTrusted: false });
    const projectTrust = await resolveProjectTrust({
      cwd: canonicalCwd,
      trustManager,
      override: options.projectTrust,
      defaultProjectTrust: bootstrapSettings.settings.defaultProjectTrust,
      includeContextFiles: !options.noContextFiles,
    });
    const projectTrusted = projectTrust.trusted;
    const projectResourcesTrusted = projectTrust.resourceTrusted;
    const settingsResolution = await loadAgentSettings({
      cwd: canonicalCwd,
      projectTrusted: projectResourcesTrusted,
    });
    const checkProjectTrust = async (cwd:string) => (await resolveProjectTrust({
      cwd, trustManager, override: contextReloadTrustOverride,
      defaultProjectTrust: settingsResolution.settings.defaultProjectTrust,
      includeContextFiles: contextReloadIncludeContextFiles,
    })).trusted;
    extensionRegistry.attachSessionManager(sessionManager, async cwd =>
      await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd));
    let contextSettings = settingsResolution.settings;
    const contextSettingsSources = {
      cwd: canonicalCwd, agentDir: settingsResolution.agentDir, homeDir: contextReloadHomeDir,
      projectSettingsPath: settingsResolution.paths.project,
    };
    const builtinExtensions = configuredBuiltinExtensions(settingsResolution, options);
    const mcpOAuth = process.env.AI_HARNESS_MASTER_KEY && settingsResolution.agentDirTrusted
      ? new McpOAuthCredentialManager(
        new EncryptedCredentialStore(
          path.join(settingsResolution.agentDir, 'credentials.enc'),
          process.env.AI_HARNESS_MASTER_KEY,
        ),
        redactor,
      )
      : undefined;
    mcpHost = new McpSessionHost({
      agentDir: settingsResolution.agentDir,
      registeredServers: extensionRegistry.mcpServers,
      redactText: value => redactor.redact(value),
      trustManager,
      resolveWorkingDirectory: (configured, base) => workspaceManager.resolve(configured, {
        base,
        kind: 'directory',
      }),
      ...(mcpOAuth ? {
        oauthProviderFactory: createMcpOAuthProviderFactory({
          manager: mcpOAuth,
          resolveTarget: target => target.registration
            ? mcpHost!.readServerTarget(target.scope, target.name, canonicalCwd)
            : readMcpServerTestTarget({
            agentDir: settingsResolution.agentDir,
            scope: target.scope,
            name: target.name,
            cwd: target.cwd,
            defaultCwd: target.cwd,
            trustManager,
            resolveWorkingDirectory: (configured, base) => workspaceManager.resolve(configured, {
              base,
              kind: 'directory',
            }),
          }),
        }),
      } : {}),
    });
    await mcpHost.setEnabled(builtinExtensions.mcp);
    reportSettingsDiagnostics(settingsResolution, value => redactor.redact(value));
    const workspaceDescriptor = await workspaceManager.describe(canonicalCwd, projectTrusted);
    const pluginService = new PluginService(
      workspaceManager,
      trustManager,
      path.join(settingsResolution.agentDir, 'plugins.json'),
      settingsResolution.agentDir,
      undefined,resolvePackageNpmOptions(settingsResolution,canonicalCwd,options.projectTrust),
    );
    if (settingsResolution.agentDirTrusted) {
      await pluginService.load();
      if(options.packageService) pluginService.adoptRuntimePackages(options.packageService);
      else {
        const warnings=await pluginService.resolveRuntimePackages(settingsResolution,{offline:options.offline,projectTrusted:options.projectTrust,
          temporarySources:temporaryPackageSources(options.extensions)});
        for(const warning of warnings) process.stderr.write(redactor.redact(`Warning: Package ${warning.source}: ${warning.reason}\n`));
      }
    }
    const packageContext = {
      cwd: canonicalCwd,
      projectId: workspaceDescriptor.id,
      projectTrusted: projectResourcesTrusted,
    };
    let packageSkills: Awaited<ReturnType<PluginService['getEnabledResourceLocations']>> = [];
    let packagePrompts: Awaited<ReturnType<PluginService['getEnabledResourceLocations']>> = [];
    let packageExtensions: Awaited<ReturnType<PluginService['getEnabledExtensionFiles']>> = [];
    if (settingsResolution.agentDirTrusted) {
      try {
        [packageSkills, packagePrompts, packageExtensions] = await Promise.all([
          pluginService.getEnabledResourceLocations('skill', packageContext),
          pluginService.getEnabledResourceLocations('prompt', packageContext),
          pluginService.getEnabledExtensionFiles(packageContext,{onlyTemporary:options.noExtensions}),
        ]);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`${redactor.redact(`Warning: Package resources ignored: ${message}`)}\n`);
      }
    }
    const sessionDirectory = resolveStartupSessionDirectory(
      options,
      canonicalCwd,
      process.env,
      undefined,
      settingsResolution.settings.sessionDir,
    );
    const sourceSessionFile = options.fork ? undefined : resolveStartupSessionFile(options.session, canonicalCwd);
    const store = new JsonlSessionStore(sessionDirectory, !options.noSession, sourceSessionFile);
    if (!options.noSession) {
      sessionManager.setStore(store);
      // Defer hydration until credential discovery; controller/session selection is later.
    }

    const instructions = await resolveInstructionPrompt({
      cwd: canonicalCwd,
      agentDir: settingsResolution.agentDir,
      agentDirTrusted: settingsResolution.agentDirTrusted,
      projectTrusted: projectResourcesTrusted,
      noContextFiles: options.noContextFiles,
      systemPromptInput: options.systemPrompt,
      appendSystemPromptInputs: options.appendSystemPrompts,
    });
    for (const diagnostic of instructions.diagnostics) {
      process.stderr.write(`${redactor.redact(`Warning: Instruction ignored (${diagnostic.path}): ${diagnostic.message}`)}\n`);
    }
    const resourceManager = new ResourceManager({
      cwd: canonicalCwd,
      agentDir: settingsResolution.agentDir,
      agentDirTrusted: settingsResolution.agentDirTrusted,
      projectTrusted: projectResourcesTrusted,
      strictSkills: true,
      globalSkillSelectors: resolveAgentResourceSelectors(settingsResolution, 'skills', undefined, 'global'),
      projectSkillSelectors: resolveAgentResourceSelectors(settingsResolution, 'skills', undefined, 'project'),
      globalPromptSelectors: resolveAgentResourceSelectors(settingsResolution, 'prompts', undefined, 'global'),
      projectPromptSelectors: resolveAgentResourceSelectors(settingsResolution, 'prompts', undefined, 'project'),
      temporaryPackageSkillPaths: packageSkills.filter(item=>item.temporary).map(item=>item.path),
      temporaryPackagePromptPaths: packagePrompts.filter(item=>item.temporary).map(item=>item.path),
      globalPackageSkillPaths: packageSkills.filter(item => !item.temporary&&item.scope === 'global').map(item => item.path),
      projectPackageSkillPaths: packageSkills.filter(item => !item.temporary&&item.scope === 'project').map(item => item.path),
      globalPackagePromptPaths: packagePrompts.filter(item => !item.temporary&&item.scope === 'global').map(item => item.path),
      projectPackagePromptPaths: packagePrompts.filter(item => !item.temporary&&item.scope === 'project').map(item => item.path),
      skillPaths: options.skills,
      promptPaths: options.promptTemplates,
      discoverSkills: !options.noSkills,
      discoverPrompts: !options.noPromptTemplates,
    });
    const resourceLoadResult = await resourceManager.loadAll();
    for (const failure of resourceLoadResult.errors) {
      process.stderr.write(`${redactor.redact(`Resource: ${failure.message}`)}\n`);
    }
    await registerWorkspaceTools(extensionRegistry, workspaceManager, {
      shellPath: settingsResolution.settings.shellPath,
      shellCommandPrefix: settingsResolution.settings.shellCommandPrefix,
    });
    // Startup parsing already imported and ran these factories, with final owned values.
    // Reusing that generation is essential: a second load would reset values to defaults.
    const extensionLoader = options.extensionLoader ?? new ExtensionLoader(extensionRegistry, {
      cwd,
      includeGlobalLocation: false,
      includeProjectLocation: !options.noExtensions,
      includeEnvironmentPaths: !options.noExtensions,
      isolatedPackageFiles: () => packageExtensions,
      paths: [
        ...packageExtensions,
        ...(settingsResolution.agentDirTrusted && !options.noExtensions ? [path.join(settingsResolution.agentDir, 'extensions') + path.sep] : []),
        ...explicitExtensionFiles(options.extensions),
      ],
      selectors: () => configuredExtensionSelectors(settingsResolution, options.noExtensions),
      isProjectTrusted: () => projectResourcesTrusted,
    });
    if (!options.extensionLoader) {
      const extensionLoadResult = await extensionLoader.loadAll();
      for (const failure of extensionLoadResult.errors) {
        process.stderr.write(`${redactor.redact(`Extension ${failure.path}: ${failure.error.message}`)}\n`);
      }
    }
    providerRuntime = await createCliProviderRuntime(
      settingsResolution.agentDir,
      settingsResolution.settings,
      process.env,
      undefined,
      settingsResolution.agentDirTrusted,
      extensionRegistry.getProviderDefinitions(),
      redactor,
      offline,
      providerHost.signal,
    );
    // Keep the full locked scrub after all startup credentials have been enrolled.
    if (!options.noSession) await sessionManager.loadAllSessions();
    const providers = createConfiguredProviders(process.env, {
      credentials: providerRuntime.values,
      githubCopilot: providerRuntime.githubCopilot,
      openaiCodex: providerRuntime.openaiCodex,
      kimiCodingAuthMode: providerRuntime.kimiCodingAuthMode,
      anthropicAuthMode: providerRuntime.anthropicAuthMode,
      anthropicOAuth: providerRuntime.anthropicOAuth,
      anthropicFederation: providerRuntime.anthropicFederation,
      vertexAdc: providerRuntime.vertexAdc,
      bedrockProfile: providerRuntime.bedrockProfile,
      kimiOAuth: providerRuntime.kimiOAuth,
      metaOAuth: providerRuntime.metaOAuth,
      xaiOAuth: providerRuntime.xaiOAuth,
      network: providerRuntime.network,
    });
    const configuredRuntime = providerRuntime;
    bindExtensionProviderHost({ registry: extensionRegistry, providers, signal: providerHost.signal,
      configure: (type, definition) => {
        const secret = definition.defaultConfig?.apiKey;
        if (typeof secret === 'string') redactor.add(secret);
        const network = configuredRuntime.network, credential = configuredRuntime.values.get(type);
        return { ...definition.defaultConfig, ...(credential ? { apiKey: credential } : {}),
          transport: network.transport, ...(network.httpProxy ? { httpProxy: network.httpProxy } : {}),
          httpIdleTimeoutMs: network.httpIdleTimeoutMs, websocketConnectTimeoutMs: network.websocketConnectTimeoutMs,
          requestTimeoutMs: network.requestTimeoutMs, providerMaxRetries: network.maxRetries,
          providerMaxRetryDelayMs: network.maxRetryDelayMs, type };
      },
      changed: (_type, previous, current) => controller?.replaceConfiguredProvider(previous, current),
    });
    extensionRegistry.addVirtualProviders(providers);
    const effectiveModels = applyAgentModelSettings({
      provider: options.provider,
      model: options.model,
      models: options.models,
      apiKey: options.apiKey,
    }, settingsResolution.settings);
    const startupSession = await resolveStartupSession({
      sessionManager, args: { continueSession: options.continueSession ?? false, resume: false,
        session: options.session, sessionId: options.sessionId, fork: options.fork, sessionDir: sessionDirectory,
        name: options.name, noSession: options.noSession ?? false }, cwd: canonicalCwd, interactive: false,
    });
    let resumedThinking: ThinkingLevel | undefined;
    if (!options.model && !options.provider) {
      const fallback = await resolveVirtualModelFallback(sessionManager, startupSession.id, extensionRegistry.virtualModels, name => providers.get(name));
      if (fallback) {
        await sessionManager.update(startupSession.id, { model: fallback.selection.id, providerConfig: { type: fallback.selection.provider } });
        resumedThinking = fallback.selection.thinkingLevel;
        process.stderr.write('Warning: Saved virtual router unavailable; resuming its last physical model.\n');
      }
      if (startupSession.model && startupSession.providerConfig?.type) effectiveModels.selection = {
        ...effectiveModels.selection, provider: startupSession.providerConfig.type, model: startupSession.model,
      };
    }
    const startup = await resolveStartupProvider(providers, { ...effectiveModels.selection, offline }, process.env, extensionRegistry.virtualModels, providerRuntime);
    startup.scopeDiagnostics?.forEach(() => process.stderr.write('Warning: A model scope entry could not be resolved.\n'));
    const startupModel = startup.model ?? startup.provider.getConfiguredModel();
    const startupThinking = options.thinking ?? resumedThinking
      ?? startup.thinkingLevel
      ?? resolveAgentThinkingLevel(settingsResolution.settings, startup.providerName, startupModel);
    sessionManager.setCompactionSettings(resolveAgentCompactionSettings(
      settingsResolution.settings,
      startup.providerName,
      startupModel,
    ));
    const registeredTools = extensionRegistry.getTools();
    const unknownTools = unknownCliToolNames(registeredTools, options);
    if (unknownTools.length) throw new Error(`Unknown tool name(s): ${unknownTools.join(', ')}.`);
    const configuredDefaults = resolveAgentDefaultTools(
      settingsResolution.settings.defaultTools,
      DEFAULT_CODING_TOOL_NAMES,
    );
    const toolSelectionOptions = {
      tools: options.tools,
      excludeTools: options.excludeTools,
      codemodeConfigured: Boolean(settingsResolution.settings.codemode),
      defaultTools: configuredDefaults ?? DEFAULT_CODING_TOOL_NAMES,
      builtInExtensionId: 'builtin:workspace-tools',
      includeNonBuiltInByDefault: true,
      noBuiltInTools: options.noBuiltinTools,
      noTools: options.noTools,
    };
    const selectedStaticTools = selectRegisteredTools(registeredTools,
      cliToolSelectionOptions(() => extensionRegistry.getTools(), toolSelectionOptions));
    const selectedTools = selectedStaticTools.filter(tool => isDeclaredToolExposure(agentToolExposure(tool)));
    const admittedToolDeclarations = (sessionId: string) => {
      const session = sessionManager.get(sessionId);
      const tools = () => extensionRegistry.getTools({projectCwd:session?.cwd});
      return selectRegisteredTools(tools(),cliToolSelectionOptions(tools,{...toolSelectionOptions,preset:session?.toolPreset}))
        .filter(tool=>agentToolExposure(tool)!=='hidden');
    };

    controller = new RpcController({
      resolveHostControlCwd: cwd => workspaceManager.resolve(cwd, {kind:'directory'}),
      offline,
      provider: startup.provider,
      providers,
      sessionManager,
      sessionId: startupSession.id,
      sessionFile: id => store.getSessionFilePath(id),
      extensionRegistry,
      resourceManager,
      providerName: startup.providerName,
      model: startupModel,
      systemPrompt: instructions.systemPrompt,
      agentSettings: () => contextSettings,
      prepareContextSettingsReload: async signal => {
        const ensureActive = (): void => {
          if (signal.aborted) throw new DOMException('Context settings reload cancelled.', 'AbortError');
        };
        ensureActive();
        const freshTrustManager = new ProjectTrustManager(trustFilePath);
        await freshTrustManager.load(); ensureActive();
        const bootstrap = await loadAgentSettings({ ...contextSettingsSources, projectTrusted: false });
        ensureActive();
        if (bootstrap.diagnostics.length) throw new Error('Context settings could not be reloaded.');
        const trust = await resolveProjectTrust({
          cwd: canonicalCwd, trustManager: freshTrustManager, override: contextReloadTrustOverride,
          defaultProjectTrust: bootstrap.settings.defaultProjectTrust,
          includeContextFiles: contextReloadIncludeContextFiles,
        });
        ensureActive();
        const fresh = await loadAgentSettings({ ...contextSettingsSources, projectTrusted: trust.resourceTrusted });
        ensureActive();
        if (fresh.diagnostics.length) throw new Error('Context settings could not be reloaded.');
        const next = { ...contextSettings, compaction: fresh.settings.compaction, branchSummary: fresh.settings.branchSummary };
        return () => { contextSettings = next; };
      },
      tools: toChatToolDefinitions(selectedTools),
      availableToolNames: sessionId => admittedToolDeclarations(sessionId).map(tool=>tool.name),
      admittedToolDeclarations,
      readMcpContent: (sessionId, reference) => mcpHost!.readRetainedContent(sessionId, reference),
      ...(builtinExtensions.mcp?{refreshMcp:async(sessionId:string,signal:AbortSignal)=>{
        const session=sessionManager.get(sessionId);if(!session?.cwd||cliToolsDisabled(options)||session.toolPreset==='chat-only')return false;
        await mcpHost!.prepareForPrompt({sessionId,cwd:session.cwd,preset:session.toolPreset,signal});return true;
      }}:{}),
      prepareDynamicTools: async (sessionId, signal) => {
        try {
          const session = sessionManager.get(sessionId);
          const suppressAllTools = cliToolsDisabled(options);
          const prepared = session?.toolPreset === 'chat-only' || suppressAllTools
            ? mcpHost!.getPreparedTools(sessionId, 'chat-only')
            : await mcpHost!.prepareForPrompt({
                sessionId,
                cwd: session?.cwd ?? canonicalCwd,
                preset: session?.toolPreset,
                signal,
              });
          const loadout = createAgentToolLoadout({
            staticTools: registeredTools,
            currentStaticTools: () => extensionRegistry.getTools(),
            codemode: builtinExtensions.codemode ? settingsResolution.settings.codemode : { enabled: false },
            toolSearchEnabled: builtinExtensions['tool-search'],
            redactText: value => redactor.redact(value),
            dynamicSource: {
              directTools: prepared.tools,
              hasPotentialSearchableTools: prepared.hasPotentialDiscoverableTools ?? false,
              currentSearchableTools: () => prepared.currentDiscoverableTools?.()
                ?? prepared.discoverableTools ?? [],
              waitForSearchableTools: searchSignal => prepared.waitForDiscoverableTools?.(searchSignal)
                ?? Promise.resolve(prepared.discoverableTools ?? []),
              has: name => prepared.has(name),
            },
            selection: cliToolSelectionOptions(() => [
              ...extensionRegistry.getTools(), ...prepared.tools,
              ...(prepared.currentDiscoverableTools?.() ?? prepared.discoverableTools ?? []),
            ], { ...toolSelectionOptions, preset: session?.toolPreset,
              hasPotentialSearchableTools: prepared.hasPotentialDiscoverableTools }),
            initialLoadedTools: collectToolSearchLoadedNames(
              await sessionManager.getRawEntries(sessionId),
              session?.activeLeafId,
            ),
          });
          const execute = (name: string, input: unknown, context: Parameters<typeof extensionRegistry.executeTool>[2], executionSignal?: AbortSignal): ReturnType<typeof extensionRegistry.executeTool> => {
              if (loadout.isCodemode(name)) return loadout.executeCodemode(input, context,
                (nestedName, nestedInput, nestedContext, nestedSignal) => loadout.isDynamicTool(nestedName)
                  ? extensionRegistry.executeHostedTool(nestedName, nestedInput, nestedContext,
                    () => execute(nestedName, nestedInput, nestedContext, nestedSignal), nestedSignal)
                  : execute(nestedName, nestedInput, nestedContext, nestedSignal), executionSignal);
              if (loadout.isToolSearch(name)) {
                return loadout.executeToolSearch(input, context, executionSignal);
              }
              if (loadout.isDynamicTool(name)) {
                return prepared.execute(name, input, context, executionSignal);
              }
              return extensionRegistry.executeTool(name, input, context, executionSignal);
          };
          return {
            tools: toChatToolDefinitions(loadout.getTools()),
            resolveTools: () => toChatToolDefinitions(loadout.getTools()),
            availableTools: () => loadout.getAvailableTools().map(tool=>tool.name),
            toolCatalogue: () => ({admitted:loadout.getAvailableTools(), declared:loadout.getTools(false).map(tool=>tool.name)}),
            activateTools: names => loadout.activateTools(names),
            execute,
            isHosted: name => loadout.isCodemode(name) || loadout.isToolSearch(name) || loadout.isDynamicTool(name),
            getToolResultMetadata: (name, result) => loadout.resultMetadata(name, result),
            getActivatedTools: (name, result) => loadout.activatedTools(name, result),
            release: () => signal.aborted
              ? mcpHost!.releaseSession(sessionId)
              : mcpHost!.finishPrompt(sessionId),
          };
        } catch (error) {
          if (signal.aborted) await mcpHost!.releaseSession(sessionId);
          else mcpHost!.finishPrompt(sessionId);
          throw error;
        }
      },
      thinking: startupThinking,
      scopedModelPatterns: effectiveModels.modelPatterns,
      redactText: value => redactor.redact(value),
      redactJson: value => redactor.redactJson(value),
      createTextRedactor: () => redactor.createStream(),
      enrollProviderCredential: value => redactor.add(value),
      steeringMode: settingsResolution.settings.steeringMode,
      followUpMode: settingsResolution.settings.followUpMode,
      retryEnabled: settingsResolution.settings.retry?.enabled,
      retryMaxRetries: settingsResolution.settings.retry?.maxRetries,
      retryDelayMs: settingsResolution.settings.retry?.baseDelayMs,
      retryMaxDelayMs: settingsResolution.settings.retry?.maxAgentDelayMs,
      enableSkillCommands: settingsResolution.settings.enableSkillCommands,
      summarizationRetryDelayMs: settingsResolution.settings.retry?.baseDelayMs,
      toolContext: {
        sessionManager,
        provider: startup.provider,
        specializedProviders: () => getConfiguredSpecializedProviders(providers),
        providerName: startup.providerName,
        currentSessionId: '',
        cwd: canonicalCwd,
        projectTrusted,
        isProjectTrusted: checkProjectTrust,
        notify: (message, level = 'info') => extensionUi.notify(message, level),
        requestInteraction: request => extensionUi.request(request),
        ui: extensionUi.ui,
      },
    }, output);
    await controller.initialize();
    sessionReady = true;

    const handleLine = async (line: string): Promise<void> => {
      if (!line.trim()) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch (error) {
        await output(rpcParseError(error) as unknown as Record<string, unknown>);
        return;
      }

      // Retired envelopes must not enter either canonical commands or UI replies,
      // including hybrid requests carrying both type and method/params.
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        && ('method' in parsed || 'params' in parsed)) {
        await output({ error: { code: 'INVALID_REQUEST', message: 'Legacy method/params RPC is not supported. Use type commands.' } });
        return;
      }
      if (extensionUi.handleResponse(parsed)) return;

      if (isRpcCommandRequest(parsed)) {
        if (parsed.type === 'get_extension_ui') {
          const valid = (parsed.id === undefined || typeof parsed.id === 'string')
            && Object.keys(parsed).every(key => key === 'type' || key === 'id');
          await output({
            ...(typeof parsed.id === 'string' ? { id: parsed.id } : {}),
            type: 'response', command: parsed.type, success: valid,
            ...(valid ? { data: extensionUi.snapshot() } : { error: 'get_extension_ui accepts only type and an optional string id.' }),
          });
          return;
        }
        if (parsed.type === 'abort') extensionUi.cancelPending();
        const response = await controller!.handle(parsed);
        const selection = response?.success && response.data && typeof response.data === 'object'
          ? response.data as Record<string, unknown> : undefined;
        if (response?.success && ['new_session', 'switch_session', 'fork', 'clone', 'navigate_tree'].includes(parsed.type)
          && selection?.cancelled !== true && (parsed.type !== 'navigate_tree' || selection?.cancelled === false && selection?.stale === false)) {
          extensionUi.cancelPending('session-changed');
        }
        if (response) await output(response as unknown as Record<string, unknown>);
        return;
      }

      await output({ error: { code: 'INVALID_REQUEST', message: 'The type field is required.' } });
    };

    let taskFailure: unknown;
    for await (const frame of readRpcFrames(input, () => signalClosedInput)) {
      if (taskFailure) throw taskFailure;
      while (pending.size >= MAX_PENDING_RPC_REQUESTS) {
        await Promise.race([...pending].map(task => task.catch(() => undefined)));
        if (taskFailure) throw taskFailure;
      }
      const task = handleLine(frame.line).finally(frame.release);
      pending.add(task);
      void task.then(
        () => pending.delete(task),
        error => {
          pending.delete(task);
          taskFailure ??= error ?? new Error('RPC request task failed.');
        },
      );
    }
    // No further replies can arrive after EOF. Retire dialogs, unpublished context
    // reloads and optional branch generation before joining their handlers.
    extensionUi.close();
    controller?.abortNavigation();
    await Promise.allSettled([...pending]);
    if (taskFailure) throw taskFailure;
    await controller.drain();
  } catch (error) {
    // Only our own startup cancellation is an admitted signal shutdown. Other
    // initialization errors still fail, even when a signal arrived concurrently.
    if (!interrupted || error !== providerHost.signal.reason) runError = error ?? new Error('RPC mode failed.');
  }

  providerHost.abort();
  providerRuntime?.close();
  let cleanupError: unknown;
  try { extensionUi.close(); } catch (error) { cleanupError = error ?? new Error('RPC UI cleanup failed.'); }
  try { await controller?.close(); } catch (error) { cleanupError ??= error ?? new Error('RPC controller cleanup failed.'); }
  // Fatal framing/input errors still join admitted handlers and output deliveries.
  await Promise.allSettled([...pending]);
  try { await mcpHost?.shutdown(); } catch (error) { cleanupError ??= error ?? new Error('MCP shutdown failed.'); }
  try { if (sessionReady) await controller?.observeSessionQuit(); } catch (error) { cleanupError ??= error ?? new Error('Session observation failed.'); }
  try { await extensionRegistry.shutdown(); } catch (error) { cleanupError ??= error ?? new Error('Extension shutdown failed.'); }
  try {
    await outputTail;
    if (outputFailure) throw outputFailure;
    await reservedOutput?.flush();
  } catch (error) {
    cleanupError ??= error ?? new Error('RPC output flush failed.');
  }
  try { reservedOutput?.restore(); }
  finally {
    if (input === process.stdin) {
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', terminate);
    }
  }
  if (runError && cleanupError && runError !== cleanupError) {
    const runMessage = runError instanceof Error ? runError.message : String(runError);
    const cleanupMessage = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
    throw new AggregateError(
      [runError, cleanupError],
      `RPC mode failed: ${runMessage}; cleanup failed: ${cleanupMessage}`,
    );
  }
  if (runError) throw runError;
  if (cleanupError) throw cleanupError;
  return interrupted;
}
