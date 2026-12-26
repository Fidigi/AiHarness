import { processExtensionInput } from '../extensions/input-hooks.js';
import type { InputMessageBlock } from '../sessions/message-blocks.js';
import { AgentRuntime } from '../agent/runtime.js';
import { AgentAbortError } from '../agent/tool-loop.js';
import { AGENT_EVENT_PROTOCOL_VERSION, type AgentRunSnapshot } from '../agent/events.js';
import { ExtensionRegistry, type ExtensionLogLevel } from '../extensions/extension-registry.js';
import { disposeSessionCacheWarmers } from '../providers/cache-warmer.js';
import { CredentialRedactor } from '../providers/credentials.js';
import { normalizeProviderUsage, ProviderFactory, type AiProvider } from '../providers/index.js';
import { getWithdrawnChatModel } from '../providers/provider-model-metadata.js';
import { closeProviderNetworkDispatchers, createProviderNetworkScope, PROVIDER_NETWORK_SCOPE } from '../providers/provider-network.js';
import { AI_HARNESS_CORE_API_VERSION } from '../public-api-version.js';
import { parseResourceCommandLine, readBoundedResourceText } from '../resources/resource-manager.js';
import { WorkspaceManager } from '../security/workspace-manager.js';
import { SessionManager } from '../sessions/session-manager.js';
import { readSideChat } from '../sessions/side-chat.js';
import { assertCompactionTranscript, copyCompactionResponse } from '../sessions/compaction-generation.js';
import { compactionMessagesFromEntries } from '../sessions/compaction-model-messages.js';
import { getSummaryModelMessages } from '../sessions/summary-model-messages.js';
import { copyContextEdit } from '../sessions/session-context-state.js';
import { serializeSession } from '../sessions/serialization.js';
import type { Session } from '../types/index.js';
import type { LoadedAgentResources } from './resource-loader.js';
import { SessionStoreAdapter } from './session-store.js';
import type { ConfiguredSessionComposition } from './configured-session.js';
import type {
  AgentSession, AgentSessionCapabilities, AgentSessionOwnership, ConfiguredAgentModel, ConfiguredAgentSession, CreateAgentSessionOptions,
} from './types.js';

const BUILTINS = new Set(['openai', 'anthropic', 'google', 'cerebras', 'mistral-conversations', 'azure', 'vertex', 'bedrock', 'local', 'mock']);
const terminal = (run: AgentRunSnapshot): boolean => ['completed', 'failed', 'stopped'].includes(run.phase);

/** With options, compose only caller-declared resources. With no arguments,
 * compose the local configured agent, including trusted executable resources. */
export function createAgentSession(): Promise<ConfiguredAgentSession>;
export function createAgentSession(options: CreateAgentSessionOptions): Promise<AgentSession>;
export async function createAgentSession(options?: CreateAgentSessionOptions): Promise<AgentSession | ConfiguredAgentSession> {
  if (options !== undefined) return createOwnedSession(options);
  const cwd = process.cwd(), environment = { ...process.env };
  const { composeConfiguredSession } = await import('./configured-session.js');
  const configured = await composeConfiguredSession(cwd, environment);
  try { return configuredView(await createOwnedSession(configured.options, configured), configured); }
  catch (error) { await configured.close(); throw error; }
}

function configuredView(session: AgentSession, configured: ConfiguredSessionComposition): ConfiguredAgentSession {
  return { ...session, ...configured.controls.get(session)!,
    capabilities: Object.freeze({ ...session.capabilities, persistence: 'sdk-store', resources: 'configured-loader',
      executableLoading: true, modelDiscovery: 'configured-catalog' }),
    ownership: Object.freeze({ ...session.ownership, provider: 'sdk', store: 'sdk', registry: 'sdk', resourceLoader: 'sdk' }),
    fork: async (...args) => configuredView(await session.fork(...args), configured),
    clone: async title => configuredView(await session.clone(title), configured),
  };
}

async function createOwnedSession(options: CreateAgentSessionOptions, configured?: ConfiguredSessionComposition): Promise<AgentSession> {
  // Capture value options and borrowed identities before the first await. A caller
  // must not be able to change the group's ownership or accepted configuration.
  options = {
    ...options,
    allowedRoots: options.allowedRoots ? [...options.allowedRoots] : undefined,
    provider: options.provider.kind === 'config'
      ? { kind: 'config', config: structuredClone(options.provider.config) }
      : { ...options.provider },
    auth: options.auth ? { ...options.auth, secrets: options.auth.secrets ? [...options.auth.secrets] : undefined } : undefined,
    session: options.session ? structuredClone(options.session) : undefined,
    runDefaults: options.runDefaults ? structuredClone(options.runDefaults) : undefined,
    compaction: options.compaction ? {
      ...options.compaction,
      settings: options.compaction.settings ? structuredClone(options.compaction.settings) : undefined,
    } : undefined,
  };
  const workspace = new WorkspaceManager({ defaultCwd: options.cwd, allowedRoots: options.allowedRoots });
  await workspace.initialize();
  const cwd = await workspace.getDefaultCwd();
  const redactor = options.auth?.redactor ?? new CredentialRedactor();
  redactor.addAll(options.auth?.secrets ?? []);
  // Registration only: no environment credential resolution/commands/store access.
  // Existing cloud providers may use ambient credentials when explicitly prompted.
  redactor.addEnvironment(process.env);
  const scope = createProviderNetworkScope();
  let provider: AiProvider | undefined;
  let providerName: string;
  // Snapshot configs without constructing a provider (cloud adapters may initialize SDKs).
  const binding = options.provider;
  const config = binding.kind === 'config' ? binding.config : undefined;
  if (config) {
    if (!BUILTINS.has(config.type)) throw new Error('SDK config requires a built-in provider. Supply an instance for custom providers.');
    providerName = config.type;
    redactor.add(config.apiKey);
    redactor.addEnvironment({
      AWS_ACCESS_KEY_ID: typeof config.accessKeyId === 'string' ? config.accessKeyId : undefined,
      AWS_SECRET_ACCESS_KEY: typeof config.secretAccessKey === 'string' ? config.secretAccessKey : undefined,
      AWS_SESSION_TOKEN: typeof config.sessionToken === 'string' ? config.sessionToken : undefined,
    });
    if (typeof config.httpProxy === 'string') redactor.addEnvironment({ HTTP_PROXY: config.httpProxy });
    if (config.headers && typeof config.headers === 'object') {
      redactor.addAll(Object.values(config.headers).filter((value): value is string => typeof value === 'string'));
    }
  } else if (binding.kind === 'instance' || binding.kind === 'host') {
    providerName = binding.name;
    if (!providerName.trim()) throw new Error('Provider name is required.');
    if (binding.kind === 'instance') provider = binding.provider;
  } else {
    throw new Error('Invalid provider binding.');
  }
  const safe = <T>(value: T): T => redactor.redactJson(structuredClone(value));
  const manager = new SessionManager({
    ...(configured ? { store: configured.store } : options.store ? { store: new SessionStoreAdapter(options.store) } : {}),
    redactText: value => redactor.redact(value),
    redactJson: value => redactor.redactJson(value),
  });
  if (options.compaction?.settings) manager.setCompactionSettings(options.compaction.settings);
  const summarize = options.compaction?.summarize;
  if (summarize) manager.setAutoCompactionCallback(async (...args) => {
    const result = await summarize(args[0], safe(args[1]), safe(args[2]), args[3]);
    if (args[3]?.aborted) throw new DOMException('Compaction cancelled', 'AbortError');
    return safe(result);
  });
  const policy = options.compaction?.policy;
  if (policy) manager.setAutoCompactionPolicy(session => policy(safe(session)));
  const providerFor = (session: Session): string => configured ? session.providerConfig?.type ?? providerName : providerName;
  const registry = options.extensionRegistry ?? new ExtensionRegistry();
  const trust = options.isProjectTrusted ?? (() => false);
  const onUsage = options.onUsage;
  const runtime = new AgentRuntime({
    sessionManager: manager,
    extensionRegistry: registry,
    resolveImageOptions: configured ? () => configured.imageOptions ?? {} : undefined,
    isProjectTrusted: async candidate => trust(await workspace.resolve(candidate, { kind: 'directory' })),
    resolveProvider: name => {
      // Explicit callers keep the same single-provider authority.
      if (configured) return configured.authorizeProvider(name);
      if (name !== providerName) return undefined;
      if (binding.kind === 'host') return binding.providers.get(providerName);
      if (!provider && config) provider = ProviderFactory.create({ ...config, [PROVIDER_NETWORK_SCOPE]: scope });
      return provider;
    },
    onUsage: onUsage ? (name, model, usage) => onUsage(
      redactor.redact(name), model === undefined ? undefined : redactor.redact(model), safe(usage),
    ) : undefined,
    redactText: value => redactor.redact(value),
    redactJson: value => redactor.redactJson(value),
    createTextRedactor: () => redactor.createStream(),
    enrollProviderCredential: value => redactor.add(value),
  });
  if (configured) manager.setAutoCompactionCallback(async (sessionId, toCompact, _kept, signal) => {
    const session = manager.get(sessionId), run = runtime.getSessionRun(sessionId);
    if (!session || !run || !signal) throw new Error('Configured SDK compaction requires an owned run.');
    const name = run.provider, model = run.model ?? session.model;
    const owns = () => !signal.aborted && manager.get(sessionId) === session && runtime.getSessionRun(sessionId)?.id === run.id;
    const authorize = async () => owns() && await trust(cwd) && owns();
    const adapter = await configured.authorizeProvider(name, signal);
    if (!adapter || !await authorize()) throw new Error('Configured SDK compaction was retired.');
    assertCompactionTranscript(toCompact);
    const messages = getSummaryModelMessages(compactionMessagesFromEntries(toCompact));
    assertCompactionTranscript(messages);
    const response = copyCompactionResponse(await registry.chat(adapter, messages, {
      sessionId, signal, model, thinking: session.thinking,
      systemPrompt: 'Summarize this conversation while preserving decisions and unresolved tasks.', tools: [], maxTokens: 4096,
    }, name => configured.authorizeProvider(name, signal), { sessionManager: manager, selectionProvider: name, authorize,
      enroll: value => redactor.add(value) }));
    if (!await authorize()) throw new Error('Configured SDK compaction was retired.');
    return safe({ summary: response.content, provider: response.provider ?? name, model: response.model ?? model,
      usage: normalizeProviderUsage(response.usage) });
  });
  // Reuse Core's existing compaction lifecycle and event protocol.
  manager.on('compaction:start', event => { runtime.publishSessionEvent(event.sessionId, 'compaction.started', event); });
  manager.on('compaction:end', event => { if (event.automatic) runtime.publishSessionEvent(event.sessionId, 'compaction.completed', event); });
  manager.on('compaction:error', event => { runtime.publishSessionEvent(event.sessionId, 'compaction.failed', event); });
  const defaults = structuredClone(options.runDefaults ?? {});
  const capabilities: Readonly<AgentSessionCapabilities> = Object.freeze({
    coreApiVersion: AI_HARNESS_CORE_API_VERSION,
    persistence: options.store ? 'caller-store' : 'memory',
    conversation: true,
    eventProtocolVersion: AGENT_EVENT_PROTOCOL_VERSION,
    stop: 'acknowledge-then-wait', history: 'active-and-raw', fork: 'copy-user-entry',
    branch: 'before-user-entry', clone: 'active-projection', compaction: 'caller-summary',
    automaticCompaction: configured ? options.compaction?.settings?.enabled !== false : Boolean(options.compaction?.summarize),
    resources: options.resourceLoader ? 'explicit-loader' : 'none',
    executableLoading: false, modelDiscovery: false, oauthLogin: false, mcpHosting: false,
  });
  const ownership: Readonly<AgentSessionOwnership> = Object.freeze({
    runtime: 'sdk', manager: 'sdk', provider: config ? 'sdk' : 'caller',
    store: options.store ? 'caller' : 'none', registry: options.extensionRegistry ? 'caller' : 'sdk',
    resourceLoader: options.resourceLoader ? 'caller' : 'none', cleanup: 'last-handle',
  });
  let handles = 0;
  const liveSessions = new Set<string>();
  const openingSessions = new Set<string>();
  let detachBranchHooks: () => void = () => undefined;
  const safeError = (value: unknown): Error => {
    const error = new Error(redactor.redact(value instanceof Error ? value.message : 'SDK operation failed.'));
    if (value instanceof Error) {
      error.name = value.name;
      const details = value as Error & { code?: unknown; status?: unknown };
      if (typeof details.code === 'string') Object.assign(error, { code: redactor.redact(details.code) });
      if (typeof details.status === 'number') Object.assign(error, { status: details.status });
    }
    return error;
  };

  const lifecycleScope = (source: Session, owns: () => boolean) => {
    const { id, activeLeafId, workspaceId } = source;
    const current = () => owns() && manager.get(id) === source && source.cwd === cwd
      && source.activeLeafId === activeLeafId && source.workspaceId === workspaceId;
    return { cwd, current, authorize: () => trust(cwd), requireAuthorization: true };
  };

  const configureCompaction = (session: Session, model?: string): void => {
    if (!configured) return;
    const name = providerFor(session);
    const selected = model ?? session.model ?? defaults.model;
    manager.setCompactionContextWindow(configured.contextWindow(name, selected), session.id);
    manager.setCompactionSettings(configured.compactionSettings(name, selected), session.id);
  };

  function handle(sessionId: string, activated = false): AgentSession {
    if (configured) configureCompaction(manager.get(sessionId)!);
    handles++;
    if (configured) liveSessions.add(sessionId);
    let disposed = false, replaced = false;
    const branchLifetime = new AbortController();
    let disposal: Promise<void> | undefined;
    let tail: Promise<unknown> = Promise.resolve();
    let settlement: Promise<AgentRunSnapshot | undefined> | undefined;
    let busy = false;
    let promptController: AbortController | undefined;
    let pendingStart: { prior: Promise<unknown>; run: Promise<AgentRunSnapshot> } | undefined;
    let loaded: LoadedAgentResources | undefined = configured?.resources;
    const subscriptions = new Set<() => void>();
    const open = (): void => { if (disposed) throw new Error('Agent session is disposed.'); };
    const idle = (): void => { if (busy) throw new Error('Agent session is busy; await wait() before changing history/settings.'); };
    const current = (): Session => {
      open();
      const session = manager.get(sessionId);
      if (!session) throw new Error('Session not found.');
      return session;
    };
    const serial = <T>(operation: () => Promise<T>): Promise<T> => {
      open();
      const next = tail.catch(() => undefined).then(() => {
        if (replaced) open();
        return operation();
      }).catch(error => { throw safeError(error); });
      tail = next;
      return next;
    };
    const serialInput = <A, T>(input: A, operation: (snapshot: A) => Promise<T>): Promise<T> => {
      open();
      const snapshot = structuredClone(input);
      return serial(() => operation(snapshot));
    };
    const active = (): AgentRunSnapshot => {
      open();
      const run = runtime.getSessionRun(sessionId);
      if (!run || terminal(run)) throw new Error('No active agent run.');
      return run;
    };
    const loadResources = async (): Promise<LoadedAgentResources> => {
      if (!options.resourceLoader) throw new Error('No resource loader configured.');
      const canonical = await workspace.resolve(cwd, { kind: 'directory' });
      // Never serve cached project bodies after trust revocation.
      loaded = undefined;
      const candidate = await options.resourceLoader.load({ cwd: canonical, projectTrusted: await trust(canonical) });
      loaded = candidate;
      return candidate;
    };
    const preflight = async (content:string,blocks:InputMessageBlock[]|undefined,signal:AbortSignal,delivery?:'steer'|'followUp') => {
      const captured=current();
      const owns = () => !signal.aborted && !disposed && manager.get(sessionId) === captured;
      const authorized = async () => owns() && await workspace.resolve(cwd, { kind: 'directory' }) === cwd && await trust(cwd) === true && owns();
      if (configured && !delivery) {
        const intent = /^\/([\w:-]+)(?:\s+([\s\S]*))?$/u.exec(content.trim());
        const command = intent && registry.getCommand(intent[1]!);
        if (command && intent) {
          if (!await authorized()) throw new Error('Configured SDK command workspace is no longer authorized.');
          const name = providerFor(captured), provider = await configured.authorizeProvider(name, signal);
          if (!await authorized() || registry.getCommand(intent[1]!) !== command) throw new Error('Configured SDK command was retired.');
          const notify = (message: string, level: ExtensionLogLevel = 'info') => {
            void authorized().then(valid => {
              if (valid && owns()) runtime.publishSessionEvent(sessionId, 'notice', { message: redactor.redact(message), level });
            }).catch(() => {});
          };
          const result = await command.handler(intent[2] ?? '', {
            sessionManager: manager, currentSessionId: sessionId, cwd, projectTrusted: true,
            isProjectTrusted: directory => directory === cwd && authorized(), provider, providerName: name, notify,
          });
          if (typeof result === 'string' && await authorized()) runtime.publishSessionEvent(sessionId, 'notice', { message: redactor.redact(result), level: 'info' });
          return { status: 'handled' as const };
        }
      }
      const processed = await processExtensionInput(registry,{sessionId,cwd,source:'sdk',signal,...(delivery?{delivery}:{}),input:{content,...(blocks?{blocks}:{})},
        context:{sessionManager:manager,currentSessionId:sessionId,cwd,notify:()=>{}}},authorized);
      if (!configured || delivery || processed.status === 'handled' || !processed.input.content.startsWith('/')) return processed;
      const [name = '', ...args] = parseResourceCommandLine(processed.input.content.slice(1));
      const skill = name.startsWith('skill:');
      if (!skill && !loaded?.inventory().some(item => item.kind === 'prompt' && item.name === name)) return processed;
      if (skill && !configured.skillCommands) throw new Error('Configured SDK skill commands are disabled.');
      if (!await authorized()) throw new Error('Configured SDK resource workspace is no longer authorized.');
      const resources = await loadResources();
      if (!await authorized()) throw new Error('Configured SDK resource workspace is no longer authorized.');
      const expanded = skill ? resources.invokeSkill(name.slice(6), args.join(' ')) : resources.expandPrompt(name, args);
      let replaced = false;
      const expandedBlocks = processed.input.blocks?.flatMap((block): InputMessageBlock[] => {
        if (block.type !== 'text') return [block];
        if (replaced) return [];
        replaced = true;
        return [{ type: 'text', text: expanded }];
      });
      return { ...processed, input: { content: expanded, ...(expandedBlocks ? { blocks: expandedBlocks } : {}) } };
    };
    const api: AgentSession = {
      id: sessionId, cwd, capabilities, ownership,
      snapshot: () => safe(current()),
      state: () => { open(); return safe(runtime.snapshot(sessionId)); },
      messages: () => safe(current().messages),
      effectiveContext: () => { open(); return safe(manager.getEffectiveContext(sessionId)); },
      history: async () => {
        open();
        try { return safe(await manager.getRawEntries(sessionId)); }
        catch (error) { throw safeError(error); }
      },
      exportSession: () => safe(serializeSession(current())),
      prompt: (input, promptOptions = {}) => {
        open();
        const capturedOptions = structuredClone(promptOptions);
        if (promptController) {
          const refusal = Promise.reject<AgentRunSnapshot>(safeError(new Error('Agent session is busy; await wait() before changing history/settings.')));
          // A caller may await the first start before handling this refusal.
          // Observe it now without changing the rejection returned to the caller.
          void refusal.catch(() => undefined);
          return refusal;
        }
        const controller = new AbortController();
        promptController = controller;
        const retire = (): void => {
          if (promptController !== controller) return;
          promptController = undefined;
          busy = false;
        };
        const prior = tail;
        const starting = serial(async () => {
          // Earlier accepted mutations keep their serial order. Once this turn
          // begins, history/settings are busy even while trust/hooks await.
          idle();
          busy = true;
          if (disposed || controller.signal.aborted) throw new AgentAbortError();
          const promptBlocks=capturedOptions.blocks??defaults.blocks;
          const processed=(capturedOptions.trigger??defaults.trigger)?.kind==='custom'
            ? {status:'accepted' as const,input:{content:input,...(promptBlocks?{blocks:promptBlocks as InputMessageBlock[]}:{})}}
            : await preflight(input,promptBlocks as InputMessageBlock[]|undefined,controller.signal);
          if(processed.status==='handled')throw Object.assign(new Error('Input handled by an extension.'),{code:'AGENT_INPUT_HANDLED'});
          if (configured) configureCompaction(current(), capturedOptions.model);
          const run = await runtime.start({
            ...defaults, ...capturedOptions,
            sessionId, cwd, provider: providerFor(current()), input:processed.input.content,
            blocks:processed.input.blocks?[...processed.input.blocks]:undefined,persistSettings: false,
            signal: controller.signal,
            model: capturedOptions.model ?? current().model ?? defaults.model,
            thinking: capturedOptions.thinking ?? current().thinking ?? (configured ? undefined : defaults.thinking),
            toolPreset: capturedOptions.toolPreset ?? current().toolPreset ?? defaults.toolPreset,
          });
          return safe(run);
        }).catch(error => { retire(); throw error; });
        // Admit synchronous companions only. A later hook must not wait on its own start.
        pendingStart = { prior, run: starting };
        queueMicrotask(() => { pendingStart = undefined; });
        // Bind completion at admission, including starts that publish no run.
        settlement = starting.then(run => runtime.wait(run.id).finally(retire), () => undefined);
        return starting;
      },
      async submit(input,promptOptions={}) {
        const {delivery,...request}=structuredClone(promptOptions);
        if(!delivery){
          try{return{disposition:'started',run:await api.prompt(input,request)};}
          catch(error){if((error as {code?:string})?.code==='AGENT_INPUT_HANDLED')return{disposition:'handled'};throw error;}
        }
        if(Object.keys(request).some(key=>key!=='blocks'))throw new Error('Queued input accepts blocks only, not run-setting overrides.');
        const pending = pendingStart, target = pending?.run ?? active();
        const signal = AbortSignal.any([branchLifetime.signal, ...(promptController ? [promptController.signal] : [])]);
        if (pending) await pending.prior.catch(() => undefined);
        const [captured, processed] = await Promise.all([target,
          preflight(input, request.blocks as InputMessageBlock[] | undefined, signal, delivery)]);
        if (processed.status === 'handled') return { disposition: 'handled' };
        if (signal.aborted || active().id !== captured.id) throw new Error('Agent run changed while admitting input.');
        return{disposition:'queued',run:safe(runtime.enqueue(captured.id,delivery==='steer'?'steer':'follow-up',processed.input.content,processed.input.blocks?[...processed.input.blocks]:undefined))};
      },
      async promptAndWait(input, promptOptions) {
        const run = await api.prompt(input, promptOptions);
        // Use this exact run, not a later prompt that another caller could start.
        const result = await runtime.wait(run.id);
        if (!result) throw new Error('Agent run not found.');
        return safe(result);
      },
      wait: () => {
        open();
        // Wait behind accepted starts, but do not occupy the mutation queue:
        // stop/dispose must still be able to cancel the run being awaited.
        const completion = settlement;
        return tail.catch(() => undefined).then(async () => safe(await completion));
      },
      stop: () => {
        // Publish the queued acknowledgement before synchronous abort reentry.
        const stopping = serial(async () => {
          const run = runtime.getSessionRun(sessionId);
          return run && !terminal(run) ? safe(runtime.stop(run.id)) : safe(run);
        });
        promptController?.abort();
        return stopping;
      },
      steer: (content, blocks) => safe(runtime.enqueue(active().id, 'steer', content, blocks)),
      followUp: (content, blocks) => safe(runtime.enqueue(active().id, 'follow-up', content, blocks)),
      clearQueue: kind => safe(runtime.clearQueue(active().id, kind)),
      respondToInteraction: (id, response) => { open(); return safe(runtime.respondToInteraction(sessionId, id, response)); },
      subscribe(listener) {
        open();
        let attached = true;
        const unsubscribe = runtime.journal.subscribe(sessionId, event => {
          try { void Promise.resolve(listener(safe(event))).catch(() => undefined); }
          catch { /* A consumer observer cannot abort the shared Core loop. */ }
        });
        const detach = (): void => {
          if (!attached) return;
          attached = false;
          unsubscribe();
          subscriptions.delete(detach);
        };
        subscriptions.add(detach);
        return detach;
      },
      events: (after = 0) => {
        open();
        if (!Number.isSafeInteger(after) || after < 0) throw new Error('Event cursor must be a non-negative integer.');
        return safe(runtime.journal.replay(sessionId, after));
      },
      rename: title => serial(async () => { idle(); await manager.update(sessionId, { title }); }),
      setModel: model => serial(async () => { idle(); await manager.update(sessionId, { model }); }),
      setThinking: thinking => serial(async () => { idle(); await manager.update(sessionId, { thinking }); }),
      editContext: edit => {
        const copied = copyContextEdit(edit);
        return serial(async () => { idle(); await manager.appendContextEdit(sessionId, copied, { signal: branchLifetime.signal }); });
      },
      fork: (id, forkOptions = {}) => serialInput(forkOptions, async forkOptions => {
        idle();
        const session = await manager.forkSessionAtEntry(sessionId, id, forkOptions.title,
          { before: forkOptions.before, signal: branchLifetime.signal });
        if (!session) throw new Error('Fork requires a durable user entry.');
        return handle(session.id);
      }),
      branchBefore: id => serial(async () => {
        idle();
        const message = await manager.branchBeforeEntry(sessionId, id, { signal: branchLifetime.signal });
        if (!message) throw new Error('Branch requires a durable user entry.');
        return safe(message);
      }),
      clone: title => serial(async () => {
        idle();
        const session = await manager.cloneSession(sessionId, title, undefined, { signal: branchLifetime.signal });
        if (!session) throw new Error('Session cannot be cloned.');
        return handle(session.id);
      }),
      compactionTarget: () => {
        open(); idle();
        if (configured) configureCompaction(current());
        return safe(manager.requestCompaction(sessionId));
      },
      applyCompaction: (summary, firstKeptEntryId, details) => serialInput(details, async details => {
        idle();
        if (!current().messages.some(message => message.id === firstKeptEntryId)
          && manager.getEffectiveContext(sessionId).filter(entry => entry.type === 'message'
            && entry.role === 'user' && entry.id === firstKeptEntryId).length !== 1) {
          throw new Error('Compaction boundary is not an active message.');
        }
        const source = manager.captureCompactionSource(sessionId);
        if (!source) throw new Error('Session no longer exists.');
        runtime.publishSessionEvent(sessionId, 'compaction.started', { automatic: false });
        try {
          await manager.applyCompaction(sessionId, summary, firstKeptEntryId, details, { signal: branchLifetime.signal, source });
          const appliedSummary = manager.get(sessionId)?.metadata?.compactionSummary;
          runtime.publishSessionEvent(sessionId, 'compaction.completed', { automatic: false,
            summaryLength: typeof appliedSummary === 'string' ? appliedSummary.length : redactor.redact(summary).trim().length });
        } catch (error) {
          runtime.publishSessionEvent(sessionId, 'compaction.failed', { automatic: false, error: redactor.redact(error instanceof Error ? error.message : 'Compaction failed.') });
          throw error;
        }
      }),
      reloadResources: () => serial(async () => safe((await loadResources()).inventory())),
      resources: () => { open(); return safe(loaded?.inventory() ?? []); },
      resourceDiagnostics: () => { open(); return safe([...(loaded?.diagnostics ?? [])]); },
      expandPrompt: (name, args) => serialInput(args, async args => redactor.redact((await loadResources()).expandPrompt(name, args))),
      invokeSkill: (name, request) => serial(async () => redactor.redact((await loadResources()).invokeSkill(name, request))),
      dispose() {
        if (disposal) return disposal;
        disposed = true;
        disposal = tail.catch(() => undefined).then(async () => {
          const run = runtime.getSessionRun(sessionId);
          if (run && !terminal(run)) runtime.stop(run.id);
          await settlement;
          const source = manager.get(sessionId);
          if (configured && activated && !replaced && source) {
            await registry.emitScoped('session:deactivate', lifecycleScope(source, () => liveSessions.has(sessionId)),
              { sessionId, reason: 'quit' });
          }
          for (const detach of [...subscriptions]) detach();
          loaded = undefined;
          runtime.journal.clear(sessionId);
          liveSessions.delete(sessionId);
          handles--;
          if (handles === 0) {
            await disposeSessionCacheWarmers(manager);
            detachBranchHooks();
            manager.removeAllListeners();
            if (configured) await configured.close();
            else if (!options.extensionRegistry) await registry.unloadAll();
            await closeProviderNetworkDispatchers(scope, { permanent: true });
          }
        });
        // Abort listeners may synchronously reenter dispose: publish the sole promise first.
        promptController?.abort();
        branchLifetime.abort();
        return disposal;
      },
    };
    if (configured) {
      const modifiers = configured;
      async function replace(reason: 'new' | 'switch' | 'fork',
        prepare: (host: NonNullable<Parameters<SessionManager['create']>[1]>) => Promise<Session | null>, targetSessionId?: string) {
        let cleanup: Promise<void> | undefined;
        const next = await serial(async () => {
          const source = current(), signal = branchLifetime.signal;
          const owns = () => !signal.aborted && manager.get(sessionId) === source;
          const allowed = async () => owns() && await trust(cwd) && owns();
          if (!await allowed()) throw new Error('Configured SDK session selection was retired.');
          const gate = reason === 'fork' ? undefined : registry.captureSessionSelection({ cwd, current: owns, authorize: allowed }, signal);
          if (gate && reason !== 'fork' && !await gate.authorize({ sessionId, reason, targetSessionId })) return undefined;
          const host = { signal, current: () => owns() && gate?.current() !== false, authorize: allowed };
          if (!await host.authorize() || !host.current()) throw new Error('Configured SDK session selection was retired.');
          if (targetSessionId && (liveSessions.has(targetSessionId) || openingSessions.has(targetSessionId))) {
            throw new Error('Session already has a live SDK handle.');
          }
          if (targetSessionId) openingSessions.add(targetSessionId);
          try {
            const target = await prepare(host);
            if (!target || readSideChat(target) !== undefined || target.cwd !== cwd) throw new Error('Session is not available in SDK cwd.');
            if (!await host.authorize() || !host.current()) throw new Error('Configured SDK session selection was retired.');
            const name = providerFor(target), model = target.model;
            let notice: string | undefined;
            if (reason === 'switch' && model && !await modifiers.authorizeProvider(name, signal, { model })) {
              const fallback = options.session?.kind === 'new' ? options.session.options : undefined;
              const provider = fallback?.providerConfig?.type;
              const available = provider && fallback?.model && await modifiers.authorizeProvider(provider, signal, { model: fallback.model });
              if (!await host.authorize() || !host.current()) throw new Error('Configured SDK session selection was retired.');
              notice = `Could not restore model ${name}/${model}.`;
              if (available) {
                await manager.update(target.id, { providerConfig: { type: provider }, model: fallback.model, thinking: defaults.thinking ?? null });
                notice += ` Using ${provider}/${fallback.model}.`;
              }
            }
            if (!await host.authorize() || !host.current()) throw new Error('Configured SDK session selection was retired.');
            const incoming = configuredView(handle(target.id, true), modifiers);
            if (notice) runtime.publishSessionEvent(target.id, 'notice', { message: redactor.redact(notice), level: 'warning' });
            replaced = true;
            cleanup = api.dispose();
            return incoming;
          } finally {
            if (targetSessionId) openingSessions.delete(targetSessionId);
          }
        });
        await cleanup;
        if (next) {
          const target = manager.get(next.id)!, source = manager.get(sessionId);
          const scope = lifecycleScope(target, () => liveSessions.has(next.id));
          if (source) await registry.emitScoped('session:deactivate', lifecycleScope(source, scope.current),
            { sessionId, reason, nextSessionId: next.id });
          await registry.emitScoped('session:activate', scope, { sessionId: next.id, reason, previousSessionId: sessionId });
        }
        return next;
      }
      async function select(model: ConfiguredAgentModel, persist: boolean): Promise<void> {
        idle();
        const source = current();
        if (!model.provider || !model.id || model.id.trim() !== model.id || Buffer.byteLength(model.id) > 500
          || /[\p{Cc}\p{Cf}]/u.test(model.id) || redactor.redact(model.id) !== model.id) {
          throw new Error('Configured SDK model selection is invalid.');
        }
        const signal = branchLifetime.signal;
        const adapter = await modifiers.authorizeProvider(model.provider, signal, { model: model.id, refresh: true });
        if (!adapter) throw new Error('Configured SDK provider is unavailable.');
        const admitted = async (): Promise<void> => {
          if (signal.aborted || manager.get(sessionId) !== source || !await trust(cwd) || signal.aborted) {
            throw new Error('Configured SDK model selection was retired.');
          }
        };
        await admitted();
        const previousProvider = providerFor(source), previousModel = source.model ?? null;
        const level = modifiers.thinking(model);
        const emitting = () => !signal.aborted && manager.get(sessionId) === source
          && providerFor(source) === model.provider && source.model === model.id;
        const emit = registry.captureSelectionObservers({ cwd, current: emitting, authorize: () => trust(cwd) });
        if (!await manager.update(sessionId, { providerConfig: { type: model.provider }, model: model.id, thinking: level ?? null })) {
          throw new Error('Session no longer exists.');
        }
        if (previousProvider !== model.provider || previousModel !== model.id) {
          await emit('selection:model', safe({ sessionId, provider: model.provider, model: model.id, previousProvider, previousModel }));
        }
        if (persist) await modifiers.persistDefault(model, admitted);
      }
      configured.controls.set(api, {
        newSession: () => replace('new', host => manager.create({ ...(options.session?.kind === 'new' ? options.session.options : undefined),
          cwd, thinking: defaults.thinking }, host)),
        switchSession: id => replace('switch', () => manager.loadFromStore(id), id),
        importSession: file => replace('switch', async host => {
          const source = await workspace.resolve(file, { kind: 'file' });
          if (!source.endsWith('.jsonl')) throw new Error('A native JSONL session file is required.');
          if (!await host.authorize() || !host.current()) throw new Error('Configured SDK session selection was retired.');
          const content = await readBoundedResourceText(source, 64 * 1024 * 1024);
          if (!await host.authorize() || !host.current()) throw new Error('Configured SDK session selection was retired.');
          return manager.importNativeSession(content, cwd, host);
        }),
        forkSession: (id, options = {}) => {
          const { title, before = true } = structuredClone(options);
          return replace('fork', host => manager.forkSessionAtEntry(sessionId, id, title, { before },
            { ...host, acceptText: text => redactor.redact(text) === text }));
        },
        models: () => { open(); return safe(modifiers.models()); },
        theme: () => { open(); return safe(modifiers.theme); },
        themes: () => { open(); return safe(modifiers.themes); },
        setModel: (model, selection) => serialInput({ model, persist: selection?.persist === true }, async request => {
          const input = request.model;
          const matches = modifiers.models();
          if (typeof input === 'string' && input.startsWith('github-copilot/') && options.provider.kind === 'host') {
            const adapter = options.provider.providers.get('github-copilot');
            const row = adapter && getWithdrawnChatModel(adapter, input.slice('github-copilot/'.length));
            if (row) matches.push({ provider: 'github-copilot', id: row.id, name: row.name });
          }
          const candidate = typeof input === 'string' ? matches.find(row => `${row.provider}/${row.id}` === input)
            ?? matches.find(row => row.provider === providerFor(current()) && row.id === input)
            ?? { provider: providerFor(current()), id: input, name: input }
            : matches.find(row => row.provider === input.provider && row.id === input.id) ?? { ...input, name: input.id };
          await select(candidate, request.persist);
        }),
        cycleModel: (direction = 'forward', selection) => serialInput({ direction, persist: selection?.persist === true }, async request => {
          idle();
          const state = current(), models = modifiers.models();
          const old = models.findIndex(row => row.provider === providerFor(state) && row.id === state.model);
          if (!models.length || models.length === 1 && old === 0) return undefined;
          const index = old < 0 ? (request.direction === 'backward' ? models.length - 1 : 0)
            : (old + (request.direction === 'backward' ? -1 : 1) + models.length) % models.length;
          const chosen = models[index]!;
          await select(chosen, request.persist);
          return safe(chosen);
        }),
      });
    }
    return api;
  }

  try {
    detachBranchHooks = registry.attachSessionBranchHooks(manager);
    let session: Session | null;
    if (options.session?.kind === 'resume') {
      if (!options.store) throw new Error('Resume requires a caller SessionStore.');
      session = await manager.loadFromStore(options.session.id);
      if (!session || readSideChat(session) !== undefined) throw new Error('Session not found.');
      // Do not silently move a resumed conversation to a different workspace.
      if (session.cwd && await workspace.resolve(session.cwd, { kind: 'directory' }) !== cwd) throw new Error('Session workspace differs from SDK cwd.');
    } else {
      session = await manager.create({
        ...options.session?.options,
        cwd,
        model: options.session?.options?.model ?? defaults.model ?? config?.model,
        thinking: options.session?.options?.thinking ?? defaults.thinking,
      }, configured ? { signal: new AbortController().signal, current: () => true, authorize: async () => await trust(cwd) } : undefined);
    }
    const initial = handle(session.id, configured !== undefined);
    if (configured) await registry.emitScoped('session:activate', lifecycleScope(session, () => liveSessions.has(session.id)),
      { sessionId: session.id, reason: 'startup' });
    return initial;
  } catch (error) {
    detachBranchHooks();
    await closeProviderNetworkDispatchers(scope, { permanent: true });
    throw new Error(redactor.redact(error instanceof Error ? error.message : 'Agent session creation failed.'));
  }
}
