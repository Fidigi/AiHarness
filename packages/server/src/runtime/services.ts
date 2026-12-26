import { lstat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AgentRuntime,
  assertCompactionTranscript,
  getSummaryModelMessages,
  compactionMessagesFromEntries,
  copyCompactionResponse,
  ExtensionModuleLoader,
  ExtensionRegistry,
  readExtensionCatalogue,
  readExtensionHostSettings,
  interceptExtensionShell,
  JsonlSessionStore,
  loadAgentSettings,
  McpSessionHost,
  normalizeProviderUsage,
  ProjectTrustManager,
  registerWorkspaceTools,
  resolveAgentProviderNetworkSettings,
  resolveInstructionPrompt,
  SessionManager,
  testCodemodeSandbox,
  type CodemodeSelfTest,
  type Session,
  WorkspaceManager,
  WorkspacePathError,
} from '@ai-harness/core';
import type {
  AiProvider,
  ChatResponse,
  CredentialRedactionStream,
  ExtensionDirectChatHost,
  ExtensionFactory,
  ResolvedAgentSettings,
} from '@ai-harness/core';
import type { AiProxyServer } from '../api/proxy.js';
import { ConfigurationStore } from '../config/config-store.js';
import { resolveAgentRunPolicy } from './agent-run-policy.js';
import { readAgentSelection, applyAgentSelection } from './agent-selection-policy.js';
import { resolveEffectiveConfiguration } from '../config/effective-configuration.js';
import { CommandRuntime } from './command-runtime.js';
import { createConfiguredPluginService, type ConfiguredPluginOperation } from './configured-plugin-service.js';
import { LinkedDirectoriesService } from './linked-directories-service.js';
import { McpInventoryService } from './mcp-inventory-service.js';
import { ModelCatalogService } from './model-catalog.js';
import { PluginService } from './plugin-service.js';
import { ProviderRegistryService } from './provider-registry.js';
import { ProviderAdministration, assertProviderAdministrationRoots, assertProviderReferenceOwners } from './provider-administration.js';
import { createRuntimeCloser } from './runtime-lifecycle.js';
import { PushService } from './push-service.js';
import { SkillCatalogService } from './skill-catalog.js';
import { SkillRegistryService } from './skill-registry.js';
import { SubagentRuntime } from './subagent-runtime.js';
import { SubagentService } from './subagent-service.js';
import { TerminalRuntime } from './terminal-runtime.js';

export interface RuntimeServiceOptions {
  dataDir?: string;
  sessionsDir?: string;
  allowedRoots?: string[];
  defaultCwd?: string;
  trustFile?: string;
  configurationFile?: string;
  /** Package resolution may use retained cache but never download when offline. */
  offline?: boolean;
  /** Temporary restricted SINGLE-WRITER administration; no shared CLI/server writers. */
  providerRenameExclusiveHost?: boolean;
}

export interface RuntimeServices {
  createDirectChatHost?(provider: AiProvider, name: string, sessionId: string): ExtensionDirectChatHost | undefined;
  captureExtensionWorkspace(cwd:string, projectId?:string):AbortSignal|undefined;
  captureSelectionChange?(session: Session, caller: AbortSignal): (() => Promise<void>) | undefined;
  reloadSessionExtensions?(source:Session, signal:AbortSignal, current:()=>boolean, commit:()=>void):Promise<boolean>;
  isSessionExtensionReloading?(sessionId:string):boolean;
  isSessionExtensionDormant?(source:Session):boolean;
  resumeSessionExtensions?(source:Session, signal:AbortSignal, current:()=>boolean):Promise<boolean>;
  retainSessionActivity?(source:Session):()=>void;
  readWorkspaceCommands(cwd?:string,projectId?:string,sessionId?:string):Promise<ReturnType<ExtensionRegistry['getCommands']>>;
  sessionManager: SessionManager;
  sessionStore: JsonlSessionStore;
  workspaceManager: WorkspaceManager;
  /** Descriptor-scoped explicit reads; never an allowed-root or execution grant. */
  linkedDirectories: LinkedDirectoriesService;
  trustManager: ProjectTrustManager;
  configurationStore: ConfigurationStore;
  providerAdministration: ProviderAdministration;
  agentSettings: ResolvedAgentSettings;
  codemodeSelfTest?: CodemodeSelfTest;
  extensionRegistry: ExtensionRegistry;
  agentRuntime: AgentRuntime;
  commandRuntime: CommandRuntime;
  mcpHost: McpSessionHost;
  /** Passive session visibility: renew existing resources, never open a connection. */
  renewSessionRetention?(session: Session, signal: AbortSignal): Promise<number | null>;
  mcpInventory: McpInventoryService;
  modelCatalog: ModelCatalogService;
  pluginService: PluginService;
  resolvePluginOperation(input?: { cwd?: string; projectId?: string }): Promise<ConfiguredPluginOperation>;
  providerRegistry: ProviderRegistryService;
  pushService: PushService;
  skillCatalog: SkillCatalogService;
  skillRegistry: SkillRegistryService;
  subagentService: SubagentService;
  subagentRuntime: SubagentRuntime;
  terminalRuntime: TerminalRuntime;
  resolvePackages(input?: {cwd?:string;projectId?:string}): Promise<Array<{source:string;reason:string}>>;
  reloadResources(input?: { cwd?: string; projectId?: string; packagesPrepared?: boolean }): Promise<{
    generation: number;
    loadedExtensions: string[];
    committed: boolean;
    packageWarnings: Array<{source:string;reason:string}>;
    errors: Array<{ path: string; message: string }>;
  }>;
  resolveProvider(provider: string, registry?: ExtensionRegistry): AiProvider | undefined;
  recordUsage(provider: string, model: string | undefined, usage: NonNullable<ChatResponse['usage']>): number | undefined;
  redactText(value: string): string;
  redactJson<T>(value: T): T;
  createTextRedactor(): CredentialRedactionStream;
  /** Idempotently abort process-local work and release runtime-owned resources. */
  close(): Promise<void>;
}

function environmentRoots(): string[] | undefined {
  const value = process.env.AI_HARNESS_ALLOWED_ROOTS;
  return value?.split(path.delimiter).map(item => item.trim()).filter(Boolean);
}

const DEFAULT_WEB_SESSION_IDLE_MS = 10 * 60_000;
function webSessionIdleMs(value: string | undefined): number {
  const timeout = value && /^\d+$/u.test(value) ? Number(value) : NaN;
  return timeout === 0 || Number.isSafeInteger(timeout) && timeout >= 1_000 && timeout <= 2_147_483_647
    ? timeout : DEFAULT_WEB_SESSION_IDLE_MS;
}

let codemodeSelfTestPromise: Promise<CodemodeSelfTest> | undefined;

export async function createRuntimeServices(
  proxy: AiProxyServer,
  options: RuntimeServiceOptions = {},
): Promise<RuntimeServices> {
  const dataDir = path.resolve(options.dataDir ?? process.env.AI_HARNESS_DATA_DIR
    ?? path.join(os.homedir(), '.ai-harness'));
  const requestedDefaultCwd = options.defaultCwd ?? process.env.AI_HARNESS_DEFAULT_CWD ?? process.cwd();
  const exclusiveHost = options.providerRenameExclusiveHost ?? process.env.AI_HARNESS_PROVIDER_RENAME_EXCLUSIVE_HOST === '1';
  const sessionsDir = options.sessionsDir ?? path.join(dataDir, 'sessions');
  const configurationStore = new ConfigurationStore(options.configurationFile ?? path.join(dataDir, 'config.json'));
  // ALL modes must fail before initializing any executable/provider generation.
  await configurationStore.load();
  const sessionStore = new JsonlSessionStore(sessionsDir);
  const sessionManager = new SessionManager({
    redactText: value => proxy.redactText(value),
    redactJson: value => proxy.redactJson(value),
  });
  sessionManager.setStore(sessionStore);

  const workspaceManager = new WorkspaceManager({
    allowedRoots: options.allowedRoots ?? environmentRoots(),
    defaultCwd: requestedDefaultCwd,
  });
  await workspaceManager.initialize();
  let defaultCwd: string | undefined;
  try { defaultCwd = await workspaceManager.getDefaultCwd(); }
  catch (error) {
    // Valid explicit roots may remain usable even when the default is unavailable.
    // Do not select another workspace or hide unrelated initialization failures.
    if (!(error instanceof WorkspacePathError)) throw error;
  }
  if (exclusiveHost) await assertProviderAdministrationRoots(workspaceManager.getAllowedRoots(), [
    dataDir, sessionsDir, options.configurationFile ?? path.join(dataDir, 'config.json'),
    options.trustFile ?? path.join(dataDir, 'trust.json'),
    // File tools must not be able to replace host/worker/dependency code that
    // a later operation would execute with access to private reference stores.
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'),
    path.resolve(path.dirname(fileURLToPath(import.meta.resolve('@ai-harness/core'))), '..'),
    path.resolve(path.dirname(fileURLToPath(import.meta.resolve('express'))), '..'),
  ]);
  // No session consumers are published until credential discovery and hydration below.
  const codemodeSelfTest = await (codemodeSelfTestPromise ??= testCodemodeSandbox());

  const trustManager = new ProjectTrustManager(options.trustFile ?? path.join(dataDir, 'trust.json'));
  await trustManager.load();
  const providerSettings = await loadAgentSettings({
    cwd: defaultCwd ?? dataDir,
    agentDir: dataDir,
    agentDirTrusted: true,
    projectTrusted: defaultCwd ? await trustManager.isTrusted(defaultCwd) : false,
  });
  proxy.setNetworkSettings(resolveAgentProviderNetworkSettings(providerSettings.settings));
  const extensionRegistry = new ExtensionRegistry();
  proxy.setVirtualModelRegistry(extensionRegistry);
  const idleMs = webSessionIdleMs(process.env.AI_HARNESS_WEB_SESSION_IDLE_TIMEOUT_MS);
  const mcpHost = new McpSessionHost({
    idleMs,
    canReleaseIdle: id => !agentRuntime.capturePendingAgentWork(id),
    registeredServers: extensionRegistry.mcpServers,
    agentDir: dataDir,
    redactText: value => proxy.redactText(value),
    trustManager,
    resolveWorkingDirectory: (configured, base) => workspaceManager.resolve(configured, {
      base,
      kind: 'directory',
    }),
  });
  const linkedDirectories = new LinkedDirectoriesService(workspaceManager, trustManager, {
    storeDirectory: dataDir,
    protectedPaths: [sessionsDir, path.dirname(options.trustFile ?? path.join(dataDir, 'trust.json'))],
  }, value => proxy.redactText(value));
  const mcpInventory = new McpInventoryService(dataDir, workspaceManager, trustManager, { host: mcpHost });
  const subagentService = new SubagentService(
    workspaceManager,
    trustManager,
    path.join(dataDir, 'subagents.json'),
    value => proxy.redactText(value),
    value => proxy.redactJson(value),
  );
  await subagentService.load();
  const pluginService = new PluginService(
    workspaceManager,
    trustManager,
    path.join(dataDir, 'plugins.json'),
    dataDir,
  );
  await pluginService.load();
  const providerRegistry = new ProviderRegistryService(
    path.join(dataDir, 'providers.json'),
    proxy,
    path.join(dataDir, 'provider-secrets.enc'),
  );
  await providerRegistry.load();
  // Hydrate once, after encrypted provider secrets join the full locked legacy scrub.
  await sessionManager.loadAllSessions();
  const modelCatalog = new ModelCatalogService(proxy, () => providerRegistry.getModels(), undefined, () => extensionRegistry.virtualModels);
  proxy.bindExtensionProviders(extensionRegistry, type => modelCatalog.invalidateProvider(type));
  await proxy.initializeUsage(
    path.join(dataDir, 'usage-metrics.json'),
    (provider, model) => modelCatalog.getPricing(provider, model),
  );
  const pushService = new PushService(path.join(dataDir, 'push.enc'));
  await pushService.load();

  const skillCatalog = new SkillCatalogService(
    workspaceManager,
    trustManager,
    configurationStore,
    dataDir,
    input => pluginService.getEnabledSkillRoots(input),
  );
  const skillRegistry = new SkillRegistryService(
    workspaceManager,
    trustManager,
    skillCatalog,
    dataDir,
  );
  type SessionGeneration = {
    registry: ExtensionRegistry; authorize(): Promise<boolean>; authorizeRoot(): Promise<boolean>;
    detachJournal(): void; retire(): Promise<void>; stopIdle?(): void; touch?(): void;
  };
  const sessionGenerations = new Map<Session, SessionGeneration>();
  const dormantGenerations = new Map<Session, { cwd: string; workspaceId: string; dev: number; ino: number;
    replay: ReturnType<ExtensionRegistry['captureFactoryReplay']> }>();
  const sessionActivity = new WeakMap<Session, number>();
  extensionRegistry.attachSessionManager(sessionManager, async cwd =>
    await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await trustManager.isTrusted(cwd),
    session => sessionGenerations.get(session));
  await registerWorkspaceTools(extensionRegistry, workspaceManager);
  if (exclusiveHost) await extensionRegistry.load('builtin:provider-administration-policy', api => {
    // Shell tools bypass the file-path boundary. Git-backed search tools can
    // invoke repository-controlled fsmonitor helpers too. Neither is sandboxed
    // to allowed roots with the server's OS identity.
    api.before('before:tool', data => ['bash', 'powershell', 'grep', 'find', 'codemode'].includes(data.tool) ? false : undefined);
  });
  const registerSkills:ExtensionFactory = api => {
    api.registerTool({
      name: 'load_skill',
      description: 'List model-enabled skills, or load the instructions for one enabled skill by name.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Enabled skill name. Omit it to list available skills.' },
        },
        additionalProperties: false,
      },
      execute: async (input, context) => {
        const requested = typeof (input as { name?: unknown }).name === 'string'
          ? String((input as { name: string }).name).trim().toLowerCase()
          : '';
        const workspace = {
          cwd: context.cwd,
          projectId: context.workspaceId,
          allowedSkills: context.allowedSkills,
        };
        if (!requested) {
          const skills = await skillCatalog.getModelInvocableSkills(workspace);
          return {
            content: skills.length
              ? skills.map(skill => `${skill.name} — ${skill.description}`).join('\n')
              : 'No skill is enabled for autonomous model invocation.',
            details: { count: skills.length },
          };
        }
        const skill = await skillCatalog.resolveModelInvocableSkill(requested, workspace);
        if (!skill) return { content: `Skill unavailable for model invocation: ${requested}`, isError: true };
        return {
          content: skill.instructions,
          details: { name: skill.name, filePath: skill.filePath },
        };
      },
    });
  };
  await extensionRegistry.load('builtin:skills',registerSkills);
  const resolvePhysical=(name:string,registry:ExtensionRegistry)=>registry===extensionRegistry
    ? proxy.getAgentProvider(name) : proxy.getSessionProvider(registry,name);
  const resolveProvider:RuntimeServices['resolveProvider']=(name,registry=extensionRegistry)=>
    resolvePhysical(name,registry)??registry.getVirtualProvider(name);
  const selectionServices=(registry:ExtensionRegistry)=>({configurationStore,modelCatalog,sessionManager,extensionRegistry:registry,workspaceManager,trustManager,
    isolated:registry!==extensionRegistry,resolveProvider:(name:string)=>resolveProvider(name,registry)});
  const selectionObservations = new WeakMap<Session, symbol>();
  function captureSelectionChange(session: Session, caller: AbortSignal, base?: {provider:string;model?:string}) {
    const {id, cwd, workspaceId, activeLeafId} = session;
    if (!cwd || caller.aborted || sessionManager.get(id) !== session) return;
    const registry = agentRuntime.getSessionExtensionRegistry(id), isolated = registry !== extensionRegistry;
    const lease = isolated ? agentRuntime.captureSessionExtensionLease(session, registry) : captureExtensionWorkspace(cwd,workspaceId);
    if (isolated && !lease) return;
    const tree = agentRuntime.captureTreeEpoch(session), revision = Symbol();
    selectionObservations.set(session,revision);
    const read = () => {
      const {values} = resolveEffectiveConfiguration({configurationStore},{projectId:workspaceId,session});
      return {provider:values.provider ?? 'mock', model:values.model, level:values.thinking ?? 'off'};
    };
    const previous = {...read(), ...base};
    const valid = () => !caller.aborted && !lease?.aborted && tree() && selectionObservations.get(session) === revision
      && sessionManager.get(id) === session && session.cwd === cwd && session.workspaceId === workspaceId
      && session.activeLeafId === activeLeafId && agentRuntime.getSessionExtensionRegistry(id) === registry;
    let published: ReturnType<typeof read> | undefined;
    const current = () => {
      if (!valid() || !published) return false;
      const actual = read();
      return actual.provider === published.provider && actual.model === published.model && actual.level === published.level;
    };
    const emit = registry.captureSelectionObservers({cwd:lease ? cwd : undefined,current,requireAuthorization:isolated,
      authorize:async()=>current() && await workspaceManager.resolve(cwd,{kind:'directory'}) === cwd && await trustManager.isTrusted(cwd) && current()});
    return async () => {
      if (!valid()) return;
      const next = published = read(), redact = (value:string) => proxy.redactText(value);
      if (next.model && (next.provider !== previous.provider || next.model !== previous.model)) await emit('selection:model',{
        sessionId:id,provider:redact(next.provider),model:redact(next.model),previousProvider:redact(previous.provider),
        previousModel:previous.model === undefined ? null : redact(previous.model),
      });
      if (next.level !== previous.level && current()) await emit('selection:thinking',{sessionId:id,level:next.level,previousLevel:previous.level});
    };
  }
  const retainCheckoutUse = (cwd: string) => workspaceManager.retainCheckoutUse(cwd);
  const agentRuntime:AgentRuntime = new AgentRuntime({
    retainCheckoutUse,
    ...(exclusiveHost ? {} : {
      enableMarkdownDisplay:true,
      authorizeSideChat: async (cwd: string) => await workspaceManager.resolve(cwd, { kind: 'directory' }) === cwd
        && await trustManager.isTrusted(cwd),
      resolveHostControlCwd: (cwd: string) => workspaceManager.resolve(cwd, { kind: 'directory' }),
      readHostCatalogue:session=>{
        const registry:ExtensionRegistry=agentRuntime.getSessionExtensionRegistry(session.id);
        const models=registry===extensionRegistry?modelCatalog.readCached():modelCatalog.readSessionCatalog(registry);
        return readExtensionCatalogue(registry,models?.flatMap(group=>group.models.map(model=>({provider:model.provider,id:model.id,name:model.name})))??null,[],
          registry.getCommands({projectCwd:session.cwd && (registry!==extensionRegistry || captureExtensionWorkspace(session.cwd,session.workspaceId))?session.cwd:undefined})
            .map(command=>({...command,source:'extension'})));
      },
      readHostSettings: session => {
        const { values } = resolveEffectiveConfiguration({configurationStore}, {projectId:session.workspaceId,session});
        return readExtensionHostSettings({toolPreset:values.toolPreset,
          autoCompaction:Object.getOwnPropertyDescriptor(sessionManager.getCompactionSettings(), 'enabled')?.value === true
            && (session.autoCompaction ?? values.autoCompaction) !== false,
          codemodeMode:values.codemodeMode, showCacheMissNotices:configurationStore.getNoticeSettings(session.workspaceId).cacheMisses});
      },
      resolveHostSelection: async (session,_signal,current) => readAgentSelection(selectionServices(agentRuntime.getSessionExtensionRegistry(session.id)),session,current),
      applyHostSelection: async (session,change,signal,current,isCurrent) => {
        const observe = change.kind !== 'tools' ? captureSelectionChange(session,signal,change.kind === 'model' ? current : undefined) : undefined;
        const accepted = await applyAgentSelection(selectionServices(agentRuntime.getSessionExtensionRegistry(session.id)),session,change,signal,current,isCurrent);
        if (accepted) await observe?.();
        return accepted;
      },
      resolveHostControlRequest: async (session: Session) => {
        const registry=agentRuntime.getSessionExtensionRegistry(session.id);
        return resolveAgentRunPolicy({ configurationStore, modelCatalog, agentSettings: providerSettings, codemodeSelfTest }, session,
          { cwd: session.cwd!, workspaceId: session.workspaceId, projectTrusted: await trustManager.isTrusted(session.cwd!),
            registry:registry===extensionRegistry?undefined:registry });
      },
    }),
    terminalComponents: true,
    resolveTerminalComponentCwd: cwd => workspaceManager.resolve(cwd, { kind: 'directory' }),
    sessionManager,
    extensionRegistry,
    resolveProvider:resolvePhysical,
    specializedProviders: () => new Map(providerRegistry.listProviders()
      .filter(provider => ['typesafe', 'openrouter', 'opencode', 'cloudflare-workers-ai', 'openai', 'vercel-ai-gateway'].includes(provider.dialect))
      .flatMap(provider => {
        const adapter = proxy.getAgentProvider(provider.id);
        return adapter ? [[provider.id, adapter] as const] : [];
      })),
    resolveImageOptions: async cwd => (await loadAgentSettings({ cwd, agentDir: providerSettings.agentDir,
      agentDirTrusted: true, projectTrusted: await trustManager.isTrusted(cwd) })).settings.images ?? {},
    resolveThinking: session => resolveEffectiveConfiguration({ configurationStore }, {
      projectId: session.workspaceId, sessionId: session.id, session,
    }).values.thinking,
    isProjectTrusted: cwd => trustManager.isTrusted(cwd),
    onUsage: (provider, model, usage) => proxy.recordUsage(provider, model, usage),
    redactText: value => proxy.redactText(value),
    redactJson: value => proxy.redactJson(value),
    createTextRedactor: () => proxy.getCredentialRedactor().createStream(),
    enrollProviderCredential: value => proxy.getCredentialRedactor().add(value),
    // Third-party MCP processes/tools are not sandboxed to allowed roots.
    ...(exclusiveHost ? {} : { mcpHost }),
    onNotification: (category, run) => {
      const session = sessionManager.get(run.sessionId);
      return pushService.notify(category, proxy.redactJson({
        title: session?.title || 'AiHarness',
        body: category === 'completion' ? 'Agent completed.' : run.extensionRequest?.message || run.error || 'Agent needs attention.',
        tag: `agent:${run.sessionId}:${category}`,
        url: `/chat/${encodeURIComponent(run.sessionId)}?cwd=${encodeURIComponent(run.cwd)}`,
      }));
    },
  });
  const subagentRuntime = new SubagentRuntime(
    subagentService,
    agentRuntime,
    sessionManager,
    async ({ cwd, basePrompt }) => (await resolveInstructionPrompt({
      cwd,
      agentDir: providerSettings.agentDir,
      agentDirTrusted: true,
      projectTrusted: await trustManager.isTrusted(cwd),
      systemPromptText: basePrompt,
    })).systemPrompt,
    value => proxy.redactText(value),
    value => proxy.redactJson(value),
    retainCheckoutUse,
  );
  const providerAdministration = new ProviderAdministration(configurationStore, oldId => assertProviderReferenceOwners({
    oldId,
    sessions: sessionManager.list(),
    running: [
      ...agentRuntime.listRunning(),
      ...subagentRuntime.list().filter(run => ['queued', 'running'].includes(run.status)),
      ...terminalRuntime.list().filter(terminal => terminal.status === 'running'),
    ],
    sessionsDir,
    subagentsFile: path.join(dataDir, 'subagents.json'),
    agentSettingsFile: path.join(providerSettings.agentDir, 'settings.json'),
    projectDirectories: [...(defaultCwd ? [defaultCwd] : []), ...sessionManager.list().flatMap(session => session.cwd ? [session.cwd] : [])],
    projectRoots: workspaceManager.getAllowedRoots(),
    extensionIds: extensionRegistry.list().map(extension => extension.id),
  }));
  const registerSubagents:ExtensionFactory = api => {
    api.registerTool({
      name: 'spawn_subagent',
      description: 'Delegate a focused task to an enabled child-agent profile. It can continue in the background.',
      parameters: {
        type: 'object',
        properties: {
          profile: { type: 'string', description: 'Profile id, such as explore, general, or plan.' },
          task: { type: 'string', description: 'The focused task to delegate.' },
          background: { type: 'boolean', description: 'Return immediately while the child continues.' },
        },
        required: ['profile', 'task'],
        additionalProperties: false,
      },
      execute: async (input, context, signal) => {
        if (!context.currentSessionId || !context.providerName) throw new Error('Parent agent context is unavailable.');
        const values = input as { profile?: unknown; task?: unknown; background?: unknown };
        if (typeof values.profile !== 'string' || typeof values.task !== 'string') {
          throw new Error('profile and task are required.');
        }
        const childInput = {
          parentSessionId: context.currentSessionId,
          profileId: values.profile,
          task: values.task,
          provider: context.providerName,
          parentToolPreset: context.toolPreset,
          signal,
          ...(typeof values.background === 'boolean' ? { background: values.background } : {}),
        };
        const run = await providerAdministration.withOperation(() => subagentRuntime.start(childInput));
        if (run.background) return {
          content: `Subagent ${run.profileName} started in the background.`,
          details: { runId: run.id, childSessionId: run.childSessionId, background: true },
        };
        const stop = () => {
          try { subagentRuntime.stop(run.id); } catch { /* Child already completed. */ }
        };
        signal?.addEventListener('abort', stop, { once: true });
        if (signal?.aborted) stop();
        try {
          const completed = await subagentRuntime.wait(run.id);
          if (!completed || completed.status !== 'completed') return {
            content: completed?.error || `Subagent ended with status ${completed?.status ?? 'unknown'}.`,
            isError: true,
            details: completed,
          };
          return {
            content: completed.output || 'Subagent completed without a textual result.',
            details: completed,
          };
        } finally {
          signal?.removeEventListener('abort', stop);
        }
      },
    });
  };
  await extensionRegistry.load('builtin:subagents',registerSubagents);
  const resolvePackages: RuntimeServices['resolvePackages'] = async (input = {}) => {
    if (exclusiveHost) return [];
    const cwd=await workspaceManager.resolve(input.cwd??await workspaceManager.getDefaultCwd(),{kind:'directory'});
    const projectTrusted=await trustManager.isTrusted(cwd);
    const descriptor=await workspaceManager.describe(cwd,projectTrusted);
    if(input.projectId&&input.projectId!==descriptor.id) throw Object.assign(new Error('Workspace identifier does not match cwd.'),{status:400,code:'WORKSPACE_MISMATCH'});
    const settings=await loadAgentSettings({cwd,agentDir:dataDir,agentDirTrusted:true,projectTrusted});
    const warnings=await pluginService.resolveRuntimePackages(settings,{offline:options.offline??process.env.AI_HARNESS_OFFLINE==='1',
      resolveNpmOptions:()=>PluginService.resolveNpmCommand(settings)});
    for(const warning of warnings) console.error(proxy.redactText(`[Packages] ${warning.source}: ${warning.reason}`));
    return warnings;
  };
  let extensionContext: { cwd?: string; projectId?: string; trusted: boolean } = { cwd: defaultCwd, trusted: false };
  let extensionLoader: ExtensionModuleLoader | undefined;
  let admittedExtensionWorkspace:{scope:typeof extensionContext;controller:AbortController}|undefined;
  let reloadingResources=false;
  const captureExtensionWorkspace:RuntimeServices['captureExtensionWorkspace']=(cwd,projectId)=>{
    const admitted=admittedExtensionWorkspace;
    if(!admitted || admitted.scope.cwd!==cwd || projectId!==undefined && projectId!==admitted.scope.projectId)return;
    return admitted.controller.signal;
  };
  const readWorkspaceCommands:RuntimeServices['readWorkspaceCommands']=async(cwd,projectId,sessionId)=>{
    const source=sessionId===undefined?undefined:sessionManager.get(sessionId), workspace=source?.workspaceId;
    if(sessionId!==undefined && (!source || source.cwd!==cwd || projectId!==undefined && workspace!==projectId))return [];
    const registry=source?agentRuntime.getSessionExtensionRegistry(source.id):extensionRegistry;
    const current=()=>!source || sessionManager.get(source.id)===source && source.cwd===cwd && source.workspaceId===workspace
      && agentRuntime.getSessionExtensionRegistry(source.id)===registry;
    const isolated=registry!==extensionRegistry;
    const lease=!isolated && cwd?captureExtensionWorkspace(cwd,projectId??workspace):undefined;
    const canonical=(isolated || lease) && cwd?await workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined):undefined;
    const projectCwd=canonical && canonical===cwd && await trustManager.isTrusted(canonical) && !lease?.aborted?canonical:undefined;
    if(!current() || isolated && !projectCwd)return [];
    return registry.getCommands({projectCwd,includeArgumentCompletion:!!source});
  };
  let rejectInvalidPackageExtensions = false;
  let packageFiles: Awaited<ReturnType<PluginService['getEnabledResourceLocations']>> = [];
  const reloadResources: RuntimeServices['reloadResources'] = async (input = {}) => {
    if(reloadingResources)throw Object.assign(new Error('Extension reload already in progress.'),{status:409,code:'EXTENSION_RELOAD_BUSY'});
    // Reserve before provider administration or discovery can yield. A refused request must not rebind the loader.
    reloadingResources=true;
    try{return await reloadResourcesOperation(input);}
    finally{reloadingResources=false;}
  };
  const reloadResourcesOperation = (input:NonNullable<Parameters<RuntimeServices['reloadResources']>[0]>) => providerAdministration.withOperation(async () => {
    const previous=admittedExtensionWorkspace;admittedExtensionWorkspace=undefined;
    previous?.controller.abort();
    const cwd = await workspaceManager.resolve(input.cwd ?? extensionContext.cwd ?? await workspaceManager.getDefaultCwd(), { kind: 'directory' });
    const identity=await lstat(cwd);
    const trusted = await trustManager.isTrusted(cwd);
    const descriptor = await workspaceManager.describe(cwd, trusted);
    if (input.projectId && input.projectId !== descriptor.id) {
      throw Object.assign(new Error('Workspace identifier does not match cwd.'), { status: 400, code: 'WORKSPACE_MISMATCH' });
    }
    const packageWarnings=input.packagesPrepared?[]:await resolvePackages({cwd,projectId:descriptor.id});
    const contextChanged = cwd !== extensionContext.cwd;
    const scope = extensionContext = { cwd, projectId: descriptor.id, trusted };
    // Bind discovery only after a real workspace has been validated; the private
    // data directory is never a substitute workspace for executable discovery.
    extensionLoader ??= new ExtensionModuleLoader(extensionRegistry, {
      cwd,
      includeGlobalLocation: false,
      includeProjectLocation: false,
      // Restricted hosts never execute an arbitrary Node generation.
      paths: async () => {
        packageFiles = exclusiveHost || !extensionContext.cwd ? [] : await pluginService.getEnabledResourceLocations('extension',
          {cwd:extensionContext.cwd,projectId:extensionContext.projectId},{rejectInvalid:rejectInvalidPackageExtensions});
        return exclusiveHost || !extensionContext.cwd ? [] : [
          ...packageFiles.map(file=>file.path),
          path.join(dataDir, 'extensions') + path.sep,
          ...(extensionContext.trusted ? [path.join(extensionContext.cwd, '.ai-harness', 'extensions') + path.sep] : []),
        ];
      },
      isolatedPackageFiles: () => packageFiles,
      isProjectTrusted: () => extensionContext.trusted,
    });
    let withdrawn=false;
    const admissionError=new Error('Extension reload admission changed.');
    const checkAdmission=async()=>{
      if(!withdrawn){
        try{
          const canonical=await workspaceManager.resolve(cwd,{kind:'directory'});
          const current=await lstat(cwd);
          if(canonical===cwd && current.isDirectory() && current.dev===identity.dev && current.ino===identity.ino
            && await trustManager.isTrusted(cwd)===trusted)return;
        }catch{ /* Unavailable workspace or trust is not authorization. */ }
        withdrawn=true;
      }
      throw admissionError;
    };
    let result = await extensionLoader.reload(cwd,checkAdmission);
    try{await checkAdmission();}catch{
      if(!result.errors.some(item=>item.error===admissionError))result.errors.push({path:'<generation>',error:admissionError});
    }
    // Do not restore a withdrawn source or retain handlers from a displaced root.
    if(withdrawn || contextChanged && !result.committed){
      const cleared=await extensionLoader.clear();
      agentRuntime.clearExtensionInteractions();
      result={...cleared,errors:result.errors,committed:false};
    }
    if (result.committed) {
      agentRuntime.clearExtensionInteractions();
      skillCatalog.invalidate(cwd);
      admittedExtensionWorkspace={scope,controller:new AbortController()};
    }
    return {
      generation: result.generation,
      loadedExtensions: result.loaded,
      committed: result.committed,
      packageWarnings,
      errors: result.errors.map(item => ({
        path: proxy.redactText(item.path),
        message: proxy.redactText(item.error.message),
      })),
    };
  });
  extensionRegistry.setReloadHandler(async () => { await reloadResources(); });
  // No executable generation is selected on behalf of an unavailable workspace.
  if (defaultCwd) {
    try {
      const initialExtensionLoad = await reloadResources();
      for (const error of initialExtensionLoad.errors) {
        console.error(proxy.redactText(`[ExtensionLoader] ${error.path}: ${error.message}`));
      }
    } catch (error) {
      // The default can also disappear during the preceding bootstrap awaits.
      if (!(error instanceof WorkspacePathError)) throw error;
      defaultCwd = undefined;
      extensionContext = { trusted: false };
      extensionLoader = undefined;
    }
  }

  rejectInvalidPackageExtensions = true;

  sessionManager.setAutoCompactionPolicy(session => {
    if (session.autoCompaction !== undefined) return session.autoCompaction;
    return resolveEffectiveConfiguration({ configurationStore }, {
      projectId: session.workspaceId,
      sessionId: session.id,
      session,
    }).values.autoCompaction !== false;
  });
  sessionManager.on('session:delete', async ({ sessionId }) => {
    const live = sessionManager.get(sessionId);
    for (const source of dormantGenerations.keys()) if (source.id === sessionId && source !== live) dormantGenerations.delete(source);
    if (!live) await mcpHost.releaseSession(sessionId);
  });
  sessionManager.on('compaction:start', event => {
    if (event.automatic) agentRuntime.publishSessionEvent(event.sessionId, 'compaction.started', event);
  });
  sessionManager.on('compaction:end', event => {
    if (event.automatic) agentRuntime.publishSessionEvent(event.sessionId, 'compaction.completed', event);
  });
  sessionManager.on('compaction:error', event => {
    if (event.automatic) agentRuntime.publishSessionEvent(event.sessionId, 'compaction.failed', {
      automatic: true,
      message: event.error,
      cancelled: event.cancelled,
    });
  });
  const createDirectChatHost: NonNullable<RuntimeServices['createDirectChatHost']> = (provider,name,sessionId) => {
    if(exclusiveHost)return undefined;
    const source=sessionManager.get(sessionId),cwd=source?.cwd;
    if(!source||!cwd)return undefined;
    const registry=agentRuntime.getSessionExtensionRegistry(sessionId),workspace=source.workspaceId;
    const current=()=>sessionManager.get(sessionId)===source&&source.cwd===cwd&&source.workspaceId===workspace
      &&agentRuntime.getSessionExtensionRegistry(sessionId)===registry&&resolveProvider(name,registry)===provider;
    return{sessionManager,selectionProvider:name,authorize:async()=>current()&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await trustManager.isTrusted(cwd)&&current(),enroll:value=>proxy.getCredentialRedactor().add(value)};
  };
  sessionManager.setAutoCompactionCallback(async (sessionId, toCompact, _keptEntries, signal) => {
    const session = sessionManager.get(sessionId);
    const effective = resolveEffectiveConfiguration({ configurationStore }, {
      projectId: session?.workspaceId,
      sessionId,
      session,
    });
    const activeRun = agentRuntime.getSessionRun(sessionId);
    const configuredProvider = effective.provenance.provider?.scope === 'default'
      ? undefined
      : effective.values.provider;
    const providerName = String(configuredProvider
      ?? activeRun?.provider
      ?? session?.providerConfig?.type
      ?? effective.values.provider
      ?? 'mock');
    const registry=agentRuntime.getSessionExtensionRegistry(sessionId);
    const provider = resolveProvider(providerName,registry);
    if (!provider) throw new Error(`Provider unavailable: ${providerName}`);
    const requestedModel = effective.values.model ?? activeRun?.model;
    assertCompactionTranscript(toCompact);
    const messages = getSummaryModelMessages(compactionMessagesFromEntries(toCompact));
    assertCompactionTranscript(messages);
    const recordUsage = proxy.recordUsage.bind(proxy);
    const rawResponse = await registry.chat(provider, messages, {
      sessionId, model: requestedModel,
      systemPrompt: 'Summarize this conversation while preserving decisions and unresolved tasks.',
      tools: [], maxTokens: 4096,
      signal,
    }, name => resolvePhysical(name,registry),signal?createDirectChatHost(provider,providerName,sessionId):undefined);
    const content = Object.getOwnPropertyDescriptor(rawResponse, 'content');
    if (content && 'value' in content && typeof content.value === 'string' && !content.value.trim()) {
      throw new Error('Automatic compaction produced an empty summary.');
    }
    const response = copyCompactionResponse(rawResponse);
    if (response.usage) recordUsage(response.provider ?? providerName, response.model ?? requestedModel, response.usage);
    return {
      summary: response.content,
      provider: response.provider ?? providerName,
      model: response.model ?? requestedModel,
      usage: normalizeProviderUsage(response.usage),
    };
  });

  const commandRuntime = new CommandRuntime(sessionManager, {
    retainCheckoutUse,
    intercept: operation => {
      const session = sessionManager.get(operation.sessionId), hostControl = agentRuntime.captureHostControl(operation.signal,session)(operation.sessionId);
      const registry=agentRuntime.getSessionExtensionRegistry(operation.sessionId);
      return interceptExtensionShell(registry, operation, {
        sessionManager, currentSessionId: operation.sessionId, cwd: operation.cwd,
        notify: (message, level = 'info') => agentRuntime.publishSessionEvent(operation.sessionId, 'notice', {message, level}),
        ...(hostControl ? {hostControl} : {}),
      }, async () => {
        const current = () => !!session && sessionManager.get(operation.sessionId) === session
          && agentRuntime.getSessionExtensionRegistry(operation.sessionId)===registry && (!session.cwd || session.cwd === operation.cwd);
        if (!current()) return false;
        try {
          const canonical = await workspaceManager.resolve(operation.cwd, {kind:'directory'});
          return canonical === operation.cwd && await trustManager.isTrusted(canonical) && current();
        } catch { return false; }
      });
    },
    redactText: value => proxy.redactText(value),
    redactJson: value => proxy.redactJson(value),
    createTextRedactor: () => proxy.getCredentialRedactor().createStream(),
  });
  const terminalRuntime = new TerminalRuntime({
    retainCheckoutUse,
    createRedactionStream: () => proxy.getCredentialRedactor().createStream(),
  });
  const disposeSessionRegistry=(registry:ExtensionRegistry)=>{
    proxy.releaseSessionProviders(registry);
    return registry.shutdown();
  };
  const pendingSessionReloads = new Map<string, Promise<boolean>>();
  const closing = new AbortController();
  const reloadSessionExtensions = (source: Session, caller: AbortSignal, current: () => boolean, commit: () => void, resume = false): Promise<boolean> => {
    const {id,cwd,workspaceId,activeLeafId}=source, previous=sessionGenerations.get(source);
    const dormant = dormantGenerations.get(source);
    if (resume && (!dormant || dormant.cwd !== cwd || dormant.workspaceId !== workspaceId)) return Promise.resolve(!dormant);
    if (exclusiveHost || closing.signal.aborted || caller.aborted || !cwd || !workspaceId || !current()
      || pendingSessionReloads.size>=16 || pendingSessionReloads.has(id) || commandRuntime.hasPendingSessionCommand(id)
      || !previous && !dormant && sessionGenerations.size+dormantGenerations.size+pendingSessionReloads.size>=128) return Promise.resolve(false);
    const reservation=agentRuntime.reserveSessionExtensionReload(source);
    if (!reservation) return Promise.resolve(false);
    const reload = async ():Promise<boolean> => {
      const signal=AbortSignal.any([caller,closing.signal]);
      const owns=()=>!signal.aborted && current() && sessionManager.get(id)===source
        && source.cwd===cwd && source.workspaceId===workspaceId && source.activeLeafId===activeLeafId
        && sessionGenerations.get(source)===previous && dormantGenerations.get(source)===dormant && !commandRuntime.hasPendingSessionCommand(id);
      const trusted=async()=>await workspaceManager.resolve(cwd,{kind:'directory'})===cwd && await trustManager.isTrusted(cwd);
      const candidate=new ExtensionRegistry({providerFactories:'local'});
      let published=false,detachJournal:(()=>void)|undefined;
      try {
        const identity=await lstat(cwd);
        if (resume && (identity.dev !== dormant?.dev || identity.ino !== dormant.ino)) return false;
        const check=async()=>{
          if (!owns() || !await trusted()) throw new Error('Session extension reload admission changed.');
          const root=await lstat(cwd);
          if (!identity.isDirectory() || !root.isDirectory() || root.dev!==identity.dev || root.ino!==identity.ino || !owns()) {
            throw new Error('Session extension reload admission changed.');
          }
        };
        await check();
        if ((await workspaceManager.describe(cwd,true)).id!==workspaceId) return false;
        if (resume && dormant) await dormant.replay(candidate, check);
        else {
          const packages=await pluginService.getEnabledResourceLocations('extension',{cwd,projectId:workspaceId},{rejectInvalid:true});
          await check();
          await registerWorkspaceTools(candidate,workspaceManager);
          await candidate.load('builtin:skills',registerSkills);
          await candidate.load('builtin:subagents',registerSubagents);
          const loader=new ExtensionModuleLoader(candidate,{
            cwd,includeGlobalLocation:false,includeProjectLocation:true,
            paths:[...packages.map(row=>row.path),path.join(dataDir,'extensions')+path.sep],
            isolatedPackageFiles:()=>packages,isProjectTrusted:trusted,
          });
          const result=await loader.reload(cwd,check);
          if (!result.committed || result.errors.length) return false;
        }
        await check();
        proxy.bindSessionProviders(candidate);
        await check();
        const matchesWorkspace=()=>source.cwd===cwd&&source.workspaceId===workspaceId;
        const currentGeneration=()=>!closing.signal.aborted&&matchesWorkspace()
          &&(!sessionManager.get(id)||agentRuntime.getSessionExtensionRegistry(id)===candidate);
        const authorizeRoot=async()=>{
          if (closing.signal.aborted || !matchesWorkspace() || !await trusted()) return false;
          const actual=await lstat(cwd);
          return actual.isDirectory()&&actual.dev===identity.dev&&actual.ino===identity.ino;
        };
        detachJournal=candidate.attachSessionBranchHooks(sessionManager,source,async()=>
          published&&sessionManager.get(id)===source&&currentGeneration()&&await authorizeRoot()&&currentGeneration());
        commit();
        if (!reservation.publish(candidate)) return false;
        published=true;
        dormantGenerations.delete(source);
        const generation: SessionGeneration={registry:candidate,detachJournal,authorizeRoot,
          authorize:async()=>currentGeneration()&&await authorizeRoot()&&currentGeneration(),retire:async()=>{
          if (sessionGenerations.get(source)!==generation) return;
          sessionGenerations.delete(source);
          generation.stopIdle?.();
          await Promise.all([disposeSessionRegistry(candidate),...(!sessionManager.get(id)?[mcpHost.releaseSession(id)]:[])]);
        }};
        sessionGenerations.set(source,generation);
        const lease=agentRuntime.captureSessionExtensionLease(source,candidate);
        const sameTree=agentRuntime.captureTreeEpoch(source);
        const currentPublication=()=>!!lease&&!lease.aborted&&sameTree()&&sessionGenerations.get(source)===generation
          &&sessionManager.get(id)===source&&currentGeneration()&&source.activeLeafId===activeLeafId;
        const retirePrevious=async()=>{
          if (!previous) return;
          try {
            previous.stopIdle?.();
            previous.detachJournal();
            await previous.registry.emitScoped('session:deactivate',{cwd,current:currentPublication,authorize:previous.authorizeRoot},
              {sessionId:id,reason:'reload'});
          } finally { await disposeSessionRegistry(previous.registry); }
        };
        await Promise.allSettled([mcpHost.releaseSession(id),retirePrevious()]);
        await candidate.emitScoped('session:activate',{
          cwd,requireAuthorization:true,authorize:generation.authorize,current:currentPublication,
        },{sessionId:id,reason:resume ? 'resume' : 'reload'});
        if (idleMs) armIsolatedIdle(source, generation, { cwd, workspaceId, dev: identity.dev, ino: identity.ino });
        return true;
      } catch { return false; }
      finally {
        if (!published) { detachJournal?.(); await disposeSessionRegistry(candidate); }
      }
    };
    const pending=Promise.resolve().then(reload).finally(()=>{reservation.release();pendingSessionReloads.delete(id);});
    pendingSessionReloads.set(id,pending);
    return pending;
  };
  function armIsolatedIdle(source: Session, generation: SessionGeneration, root: { cwd: string; workspaceId: string; dev: number; ino: number }): void {
    const { id } = source;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const owns = () => !closing.signal.aborted && sessionGenerations.get(source) === generation
      && sessionManager.get(id) === source && source.cwd === root.cwd && source.workspaceId === root.workspaceId;
    const touch = () => {
      if (timer) clearTimeout(timer);
      if (!owns()) return;
      timer = setTimeout(expire, idleMs);
      timer.unref?.();
    };
    function expire() {
      if (!owns()) return;
      if (sessionActivity.get(source) || pendingSessionReloads.has(id) || commandRuntime.hasPendingSessionCommand(id)) { touch(); return; }
      const reservation = agentRuntime.reserveSessionExtensionReload(source);
      if (!reservation) { touch(); return; }
      const empty = new ExtensionRegistry({ providerFactories: 'local' });
      const dormant = { ...root, replay: generation.registry.captureFactoryReplay() };
      if (!reservation.publish(empty, true)) { reservation.release(); touch(); return; }
      dormantGenerations.set(source, dormant);
      sessionGenerations.delete(source);
      generation.stopIdle?.();
      generation.detachJournal();
      const current = () => !closing.signal.aborted && dormantGenerations.get(source) === dormant
        && sessionManager.get(id) === source && agentRuntime.getSessionExtensionRegistry(id) === empty;
      const pending = Promise.resolve().then(async () => {
        try {
          await generation.registry.emitScoped('session:deactivate', { cwd: root.cwd, current, authorize: generation.authorizeRoot },
            { sessionId: id, reason: 'idle' });
        } finally {
          await Promise.allSettled([disposeSessionRegistry(generation.registry), mcpHost.releaseSession(id)]);
        }
        return true;
      }).catch(() => false).finally(() => { reservation.release(); pendingSessionReloads.delete(id); });
      pendingSessionReloads.set(id, pending);
    }
    const detach = agentRuntime.journal.subscribe(id, event => {
      if (event.type === 'run.completed' || event.type === 'run.stopped' || event.type === 'run.failed') touch();
    });
    generation.touch = touch;
    generation.stopIdle = () => { if (timer) clearTimeout(timer); detach(); };
    touch();
  }
  const close = createRuntimeCloser({
    terminal: terminalRuntime,
    subagents: subagentRuntime,
    mcp: mcpInventory,
    extensions: { shutdown:async()=>{
      closing.abort();
      await Promise.allSettled(pendingSessionReloads.values());
      await Promise.allSettled([...sessionGenerations.values()].map(({registry,stopIdle})=>{stopIdle?.();return disposeSessionRegistry(registry);}));
      sessionGenerations.clear();dormantGenerations.clear();await extensionRegistry.shutdown();
    } },
    agents: agentRuntime,
  });

  return {
    sessionManager,
    sessionStore,
    workspaceManager,
    linkedDirectories,
    trustManager,
    configurationStore,
    providerAdministration,
    agentSettings: providerSettings,
    codemodeSelfTest,
    extensionRegistry,
    agentRuntime,
    commandRuntime,
    mcpHost,
    async renewSessionRetention(session, signal) {
      if (exclusiveHost || !idleMs) return null;
      const { id, cwd, workspaceId } = session;
      const owns = () => !signal.aborted && !closing.signal.aborted && sessionManager.get(id) === session
        && session.cwd === cwd && session.workspaceId === workspaceId;
      if (cwd && owns() && await workspaceManager.resolve(cwd, { kind: 'directory' }).catch(() => undefined) === cwd
        && await trustManager.isTrusted(cwd) && owns()) {
        mcpHost.renewIdleRetention(id, cwd);
        sessionGenerations.get(session)?.touch?.();
      }
      return Math.min(60_000, Math.floor(idleMs / 3));
    },
    mcpInventory,
    modelCatalog,
    pluginService,
    resolvePluginOperation: async input => {
      const operation=await createConfiguredPluginService({workspaceManager,trustManager,dataDir,restricted:exclusiveHost},input);
      operation.service.adoptRuntimePackages(pluginService);
      return operation;
    },
    providerRegistry,
    pushService,
    skillCatalog,
    skillRegistry,
    subagentService,
    subagentRuntime,
    terminalRuntime,
    reloadResources,
    ...(!exclusiveHost?{captureSelectionChange,reloadSessionExtensions,isSessionExtensionReloading:(id:string)=>pendingSessionReloads.has(id),
      isSessionExtensionDormant: (source: Session) => dormantGenerations.has(source),
      resumeSessionExtensions: (source: Session, signal: AbortSignal, current: () => boolean) =>
        reloadSessionExtensions(source, signal, current, () => {}, true),
      retainSessionActivity(source: Session) {
        if (!idleMs || !sessionGenerations.has(source) && !dormantGenerations.has(source)) return () => {};
        sessionActivity.set(source, (sessionActivity.get(source) ?? 0) + 1);
        return () => {
          const count = sessionActivity.get(source) ?? 1;
          if (count > 1) sessionActivity.set(source, count - 1);
          else sessionActivity.delete(source);
          sessionGenerations.get(source)?.touch?.();
        };
      },
    }:{}),
    resolvePackages,
    createDirectChatHost,
    captureExtensionWorkspace,
    readWorkspaceCommands,
    resolveProvider,
    recordUsage: (provider, model, usage) => proxy.recordUsage(provider, model, usage),
    redactText: value => proxy.redactText(value),
    redactJson: value => proxy.redactJson(value),
    createTextRedactor: () => proxy.getCredentialRedactor().createStream(),
    close,
  };
}
