import { retireScheduledSessionWarm } from '../providers/cache-warmer.js';
import { TerminalComponentHost } from './terminal-component-host.js';
import type { TerminalComponentRequester, WebPanelRequester } from '../extensions/terminal-component.js';
import type { AiProvider, ChatResponse, ChatToolDefinition, ThinkingBudgets } from '../providers/index.js';
import { prepareMessageImages, resolveRoutedImageTarget } from '../media/message-images.js';
import { processExtensionInput } from '../extensions/input-hooks.js';
import { ownMessageBlocks, type InputMessageBlock } from '../sessions/message-blocks.js';
import { copyThinkingBudgets } from '../providers/thinking-budgets.js';
import type { CredentialRedactionStream } from '../providers/credentials.js';
import type { SpecializedProviderSource } from '../providers/specialized-models.js';
import type {
  ExtensionInteractionRequest,
  ExtensionInteractionHandle,
  ExtensionInteractionResponse,
  ExtensionRegistry,
  ExtensionRuntimeContext,
  ExtensionToolResult,
} from '../extensions/extension-registry.js';
import type { Message, MessageContentBlock, Session } from '../types/index.js';
import type { SessionManager } from '../sessions/session-manager.js';
import { readSideChat, readSideChatOwnEntries } from '../sessions/side-chat.js';
import { selectSideChatTools } from '../tools/workspace-tools.js';
import type { AgentQueueMode } from '../config/agent-settings.js';
import type { McpSessionHost, PreparedMcpTools } from '../mcp/session-host.js';
import { toChatToolDefinitions, type RegisteredAgentTool } from '../tools/tool-selection.js';
import {
  collectToolSearchLoadedNames,
  createAgentToolLoadout,
} from '../tools/tool-search.js';
import { streamProviderTurn } from './provider-turn.js';
import { resolveVirtualModelFallback } from '../providers/virtual-models.js';
import { captureManagerProviderBudget } from './provider-request-estimate.js';
import { awaitAgentAdmission } from './prestart-admission.js';
import { retainAgentWork } from './work-retention.js';
import { AgentAbortError, runToolLoop } from './tool-loop.js';
import {
  AgentMessageQueue,
  type AgentMessageQueueBatch,
  type AgentMessageQueueKind,
} from './message-queue.js';
import {
  AgentEventJournal,
  type AgentEvent,
  type AgentEventType,
  type AgentPhase,
  type ActiveToolSnapshot,
  type AgentRunSnapshot,
  type AgentStateSnapshot,
  type ExtensionInteractionSnapshot,
  type QueuedAgentMessage,
} from './events.js';

import { createExtensionHostActivity } from '../extensions/host-activity.js';
import { readExtensionCatalogue, type ExtensionHostCatalogueState } from '../extensions/extension-catalogue.js';
import { createExtensionHostContext, type ExtensionHostSettings } from '../extensions/host-context.js';
import { createExtensionHostSelection, readExtensionToolMetadata, type ExtensionHostSelectionState, type ExtensionHostSelectionChange } from '../extensions/host-selection.js';
import { createExtensionHostControl, type ExtensionHostControl, type ExtensionHostMessage, type ExtensionHostScope } from '../extensions/host-control.js';
import { createExtensionHostUsage } from '../extensions/host-usage.js';
import { copyAgentRunTrigger, type AgentRunTrigger } from '../extensions/execution-hooks.js';
import type { CodemodeSettings } from '../tools/codemode.js';
import { assertInteractionCapacity, interactionHandle, interactionTimeout } from './interaction-handle.js';

export interface StartAgentRunRequest {
  sessionId: string;
  /** Optional exact journal position required for a staged history resend. */
  expectedActiveLeafId?: string | null;
  expectedTreeRevision?: string | null;
  cwd: string;
  /** Caller-owned cancellation across pending admission and the admitted run. */
  signal?: AbortSignal;
  /** Trusted host control: caller owns admission only; accepted work transfers to the run. */
  admissionOnly?: boolean;
  workspaceId?: string;
  provider: string;
  input: string;
  /** Explicit model-visible custom context instead of a user journal message. */
  trigger?: AgentRunTrigger;
  blocks?: MessageContentBlock[];
  model?: string;
  thinking?: Session['thinking'];
  /** Trusted numeric-dialect overrides, copied at admission and never persisted as message context. */
  thinkingBudgets?: ThinkingBudgets;
  cacheWarming?: import('../providers/cache-warmer.js').CacheWarmingMode;
  toolPreset?: Session['toolPreset'];
  /** False when the transport already persisted explicit settings and only passes effective values. */
  persistSettings?: boolean;
  systemPrompt?: string;
  maxToolRounds?: number;
  maxRetries?: number;
  agentId?: string;
  allowedTools?: string[];
  excludedTools?: string[];
  codemode?: CodemodeSettings;
  allowedSkills?: string[];
  allowedExtensions?: string[];
  steeringMode?: AgentQueueMode;
  followUpMode?: AgentQueueMode;
  /** Optional host policy read at a delivery boundary, not from model input. */
  resolveQueueMode?: (kind: AgentMessageQueueKind) => AgentQueueMode;
}

export interface AgentRuntimeOptions {
  retainCheckoutUse?: (cwd: string) => () => void;
  /** Explicit host composition; no automatic SDK/provider/default discovery. */
  resolveHostControlRequest?(session: Session, signal: AbortSignal): Promise<Omit<StartAgentRunRequest, 'sessionId' | 'cwd' | 'input' | 'trigger' | 'signal' | 'admissionOnly'>>;
  resolveHostControlCwd?(cwd: string): Promise<string>;
  readHostCatalogue?(session: Session): ExtensionHostCatalogueState;
  readHostSettings?(session: Session): ExtensionHostSettings;
  /** Explicit native display composition; facade/default runtimes never invoke renderers. */
  enableMarkdownDisplay?:boolean;
  resolveHostSelection?(session: Session, signal: AbortSignal, current?: Pick<ExtensionHostSelectionState,'provider'|'model'>): Promise<ExtensionHostSelectionState & {supportsTools?:boolean}>;
  /** Recheck signal/isCurrent immediately before native publication after asynchronous lookup. */
  applyHostSelection?(session: Session, change: ExtensionHostSelectionChange, signal: AbortSignal, current?: Pick<ExtensionHostSelectionState,'provider'|'model'>, isCurrent?: () => boolean): Promise<boolean>;
  /** Explicit Node headless component host; SDK/CLI runtimes do not acquire it implicitly. */
  terminalComponents?: boolean;
  /** Host allowed-root/canonical workspace admission, independent of the saved trust decision. */
  resolveTerminalComponentCwd?(cwd: string): Promise<string>;
  sessionManager: SessionManager;
  extensionRegistry: ExtensionRegistry;
  resolveProvider(name: string, registry: ExtensionRegistry): AiProvider | undefined | Promise<AiProvider | undefined>;
  /** Explicit auxiliary model providers, separate from conversation selection. */
  specializedProviders?: SpecializedProviderSource;
  /** Resolve live reasoning immediately before each model turn; never mutates an in-flight request. */
  resolveThinking?(session: Session, initial: Session['thinking']): Session['thinking'];
  /** Trusted host media preparation/dispatch settings; no journal/body option authority. */
  resolveImageOptions?(cwd: string): { autoResize?: boolean; blockImages?: boolean } | Promise<{ autoResize?: boolean; blockImages?: boolean }>;
  journal?: AgentEventJournal;
  isProjectTrusted?(cwd: string): boolean | Promise<boolean>;
  onUsage?(provider: string, model: string | undefined, usage: NonNullable<ChatResponse['usage']>): number | undefined;
  onNotification?(category: 'completion' | 'attention', run: AgentRunSnapshot): void | Promise<void>;
  /** Scrub process-local credentials before errors or extension output reach memory, sessions, or APIs. */
  redactText?(value: string): string;
  redactJson?<T>(value: T): T;
  createTextRedactor?(): CredentialRedactionStream;
  enrollProviderCredential?(value: string): void;
  /** Explicit Web-only side-chat admission; check the canonical root and fresh trust. */
  authorizeSideChat?(cwd: string): Promise<boolean>;
  /** Optional shared persistent MCP host used by CLI/RPC/Web adapters. */
  mcpHost?: McpSessionHost;
}

type AgentDelegationPolicy = Pick<StartAgentRunRequest,
  'model' | 'thinking' | 'thinkingBudgets' | 'toolPreset' | 'allowedTools' | 'excludedTools' | 'allowedSkills' | 'allowedExtensions' | 'codemode'>;

type WidgetFrame={name:string;placement:'header'|'status';content:string;extensionId:string};
interface ActiveRun {
  registry: ExtensionRegistry;
  componentLifetime?: AbortController;
  snapshot: AgentRunSnapshot;
  delegationPolicy: AgentDelegationPolicy;
  controller: AbortController;
  completion: Promise<void>;
  resolveCompletion(): void;
  settled: boolean;
  preparedTools?: PreparedRunTools;
  sideChat?: { tools: string[]; authorize: () => Promise<boolean> };
  queue: AgentMessageQueue<NativeQueuedMessage>;
  resolveQueueMode?: StartAgentRunRequest['resolveQueueMode'];
}

interface PendingInteraction {
  runId: string;
  sessionId: string;
  request: ExtensionInteractionSnapshot;
  settle(response: ExtensionInteractionResponse): boolean;
}

type NativeCustomPresentation = { display?: boolean; details?: unknown };
type NativeQueuedMessage = QueuedAgentMessage & { customPresentation?: NativeCustomPresentation };

interface PreparedRunTools {
  definitions(selected?: Iterable<string>): ChatToolDefinition[];
  availableTools(): string[];
  toolCatalogue(): { admitted: RegisteredAgentTool[]; declared: string[] };
  canExecuteInParallel(name: string): boolean;
  execute(
    name: string,
    input: unknown,
    context: ExtensionRuntimeContext,
    signal?: AbortSignal,
  ): Promise<ExtensionToolResult>;
  activatedTools(name: string, result: ExtensionToolResult): string[] | undefined;
  resultMetadata(name: string, result: ExtensionToolResult): Record<string, unknown> | undefined;
}

function invalidInteractionResponse(message: string): never {
  throw Object.assign(new Error(message), { status: 400, code: 'INVALID_EXTENSION_INTERACTION_RESPONSE' });
}

function validateInteractionResponse(
  request: ExtensionInteractionSnapshot,
  response: ExtensionInteractionResponse,
): ExtensionInteractionResponse {
  if (!response || typeof response !== 'object' || typeof response.cancelled !== 'boolean') {
    invalidInteractionResponse('Interaction response must contain a boolean cancelled flag.');
  }
  if (response.cancelled === true) return { cancelled: true };
  const value = response.value;
  if (request.kind === 'confirm') {
    if (typeof value !== 'boolean') invalidInteractionResponse('Confirmation response must be a boolean.');
  } else if (request.kind === 'input' || request.kind === 'editor') {
    if (typeof value !== 'string') invalidInteractionResponse('Text interaction response must be a string.');
  } else if (request.kind === 'select') {
    if (typeof value !== 'string' || !request.options?.some(option => option.value === value)) {
      invalidInteractionResponse('Select interaction response is not an available option.');
    }
  } else {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      invalidInteractionResponse('Custom interaction response must be an object.');
    }
    const record = value as Record<string, unknown>;
    const fields = new Map((request.fields ?? []).map(field => [field.name, field]));
    if (Object.keys(record).some(name => !fields.has(name))) invalidInteractionResponse('Custom interaction response contains an unknown field.');
    for (const field of fields.values()) {
      const fieldValue = record[field.name];
      if (field.required && (fieldValue === undefined || fieldValue === '')) {
        invalidInteractionResponse(`Custom interaction field is required: ${field.name}`);
      }
      if (fieldValue === undefined) continue;
      if (field.type === 'checkbox' && typeof fieldValue !== 'boolean') {
        invalidInteractionResponse(`Custom checkbox field must be boolean: ${field.name}`);
      }
      if (field.type !== 'checkbox' && typeof fieldValue !== 'string') {
        invalidInteractionResponse(`Custom text field must be a string: ${field.name}`);
      }
      if (field.type === 'select' && !field.options?.some(option => option.value === fieldValue)) {
        invalidInteractionResponse(`Custom select field is not an available option: ${field.name}`);
      }
    }
  }
  return { cancelled: false, value: structuredClone(value) };
}

function interactionRequest(
  value: ExtensionInteractionRequest,
  redactText: (value: string) => string,
): ExtensionInteractionRequest {
  const redact = (input: unknown, limit: number): string => redactText(String(input ?? '').slice(0, limit));
  const title = redact(value.title, 200).trim();
  if (!title) throw new Error('Extension interaction title is required.');
  if (!['confirm', 'input', 'select', 'editor', 'custom'].includes(value.kind)) {
    throw new Error('Unsupported extension interaction kind.');
  }
  const boundedOptions = value.options?.slice(0, 100).map(option => ({
    value: redact(option.value, 500),
    label: redact(option.label, 500),
    ...(option.description ? { description: redact(option.description, 2_000) } : {}),
  }));
  const fieldNames = new Set<string>();
  const boundedFields = value.fields?.slice(0, 50).map(field => {
    const name = redact(field.name, 100);
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,99}$/.test(name) || fieldNames.has(name)) {
      throw new Error('Extension interaction field names must be unique identifiers.');
    }
    if (!['text', 'textarea', 'select', 'checkbox'].includes(field.type)) {
      throw new Error('Unsupported extension interaction field type.');
    }
    fieldNames.add(name);
    return {
      name,
      label: redact(field.label, 500),
      type: field.type,
      ...(field.required ? { required: true } : {}),
      ...(field.placeholder ? { placeholder: redact(field.placeholder, 1_000) } : {}),
      ...(field.options ? { options: field.options.slice(0, 100).map(option => ({
        value: redact(option.value, 500), label: redact(option.label, 500),
      })) } : {}),
    };
  });
  return {
    kind: value.kind,
    title,
    ...(value.message ? { message: redact(value.message, 10_000) } : {}),
    ...(value.placeholder ? { placeholder: redact(value.placeholder, 1_000) } : {}),
    ...(boundedOptions?.length ? { options: boundedOptions } : {}),
    ...(boundedFields?.length ? { fields: boundedFields } : {}),
    ...(value.output ? { output: redact(value.output, 100_000) } : {}),
    ...(value.ansi ? { ansi: true } : {}),
  };
}

function cloneSnapshot(snapshot: AgentRunSnapshot): AgentRunSnapshot {
  return structuredClone(snapshot);
}

/** Detached multi-turn agent runtime shared by all HTTP transports. */
export class AgentRuntime {
  readonly journal: AgentEventJournal;
  private readonly runs = new Map<string, ActiveRun>();
  private readonly sessionRuns = new Map<string, string>();
  private readonly starting = new Map<string,Promise<void>>();
  private readonly treeEpochs = new WeakMap<Session,string|null>();
  private readonly interactions = new Map<string, PendingInteraction>();
  private interactionEpoch = 0;
  private readonly componentHost?: TerminalComponentHost;
  private readonly hostControlOptions: Pick<AgentRuntimeOptions, 'resolveHostControlRequest' | 'resolveHostControlCwd' | 'resolveHostSelection' | 'applyHostSelection' | 'readHostCatalogue' | 'readHostSettings'>;
  private readonly hostControlSessions = new Map<string, { session: Session; cwd: string; lifetime: AbortController; next: AgentMessageQueue<NativeQueuedMessage>; tools?: Set<string>; availableTools?: string[]; model?: {provider:string;model:string} }>();
  private hostControlLifetime = new AbortController();
  private readonly sessionExtensionEpochs = new WeakMap<Session, {controller:AbortController;revision:number}>();
  private readonly markdownInstance=crypto.randomUUID();
  private readonly markdownEnabled:boolean;
  private readonly widgetFrames=new Map<string,{current:()=>boolean;rows:WidgetFrame[]}>();
  private detachWidgets?:()=>void;
  private readonly markdownCache=new Map<string,{session:Session;cwd:string;messageId:string;text:string;content:string;kind:'assistant'|'tool'|'call'|'custom';name?:string;callId?:string;sequence?:number;revision:string;bytes:number}>();
  private markdownBytes=0;
  private detachMarkdown?:()=>void;
  private hostControlsClosed = false;
  private detachComponentEvents?: () => void;
  private readonly sessionManager: SessionManager;
  private readonly extensionRegistry: ExtensionRegistry;
  private readonly sessionRegistries = new Map<Session, {registry:ExtensionRegistry;cwd:string;workspaceId?:string;suspended:boolean;detach():void}>();
  private readonly resolveProvider: AgentRuntimeOptions['resolveProvider'];
  private readonly specializedProviders?: SpecializedProviderSource;
  private readonly resolveThinking: NonNullable<AgentRuntimeOptions['resolveThinking']>;
  private readonly resolveImageOptions?: AgentRuntimeOptions['resolveImageOptions'];
  private readonly isProjectTrusted: NonNullable<AgentRuntimeOptions['isProjectTrusted']>;
  private readonly onUsage?: AgentRuntimeOptions['onUsage'];
  private readonly onNotification?: AgentRuntimeOptions['onNotification'];
  private readonly redactText: (value: string) => string;
  private readonly redactJson: <T>(value: T) => T;
  private readonly createTextRedactor?: () => CredentialRedactionStream;
  private readonly enrollProviderCredential?: AgentRuntimeOptions['enrollProviderCredential'];
  private readonly mcpHost?: McpSessionHost;
  private readonly authorizeSideChat?: AgentRuntimeOptions['authorizeSideChat'];

  private readonly retainCheckoutUse?: AgentRuntimeOptions['retainCheckoutUse'];

  constructor(options: AgentRuntimeOptions) {
    this.retainCheckoutUse = options.retainCheckoutUse;
    this.sessionManager = options.sessionManager;
    this.hostControlOptions = {readHostCatalogue:options.readHostCatalogue, readHostSettings:options.readHostSettings, resolveHostControlRequest: options.resolveHostControlRequest, resolveHostControlCwd: options.resolveHostControlCwd, resolveHostSelection: options.resolveHostSelection, applyHostSelection: options.applyHostSelection };
    this.extensionRegistry = options.extensionRegistry;
    this.markdownEnabled=options.enableMarkdownDisplay===true;
    if(this.markdownEnabled)this.detachWidgets=this.extensionRegistry.onUIChange(()=>this.clearWidgets(this.extensionRegistry));
    if(this.markdownEnabled)this.detachMarkdown=this.extensionRegistry.onMarkdownChange(()=>this.clearMarkdown(this.extensionRegistry));
    this.resolveProvider = options.resolveProvider;
    this.specializedProviders = options.specializedProviders;
    this.resolveImageOptions = options.resolveImageOptions;
    this.resolveThinking = options.resolveThinking ?? ((session, initial) => session.thinking ?? initial);
    this.journal = options.journal ?? new AgentEventJournal();
    this.isProjectTrusted = options.isProjectTrusted ?? (() => false);
    this.onUsage = options.onUsage;
    this.onNotification = options.onNotification;
    this.redactText = options.redactText ?? (value => value);
    this.redactJson = options.redactJson ?? (value => value);
    this.createTextRedactor = options.createTextRedactor;
    this.enrollProviderCredential = options.enrollProviderCredential;
    this.mcpHost = options.mcpHost;
    this.authorizeSideChat = options.authorizeSideChat;
    const resolveComponentCwd = options.resolveTerminalComponentCwd;
    if (options.terminalComponents) this.componentHost = new TerminalComponentHost({
      authorize: async sessionId => {
        const source = this.sessionManager.get(sessionId), cwd = source?.cwd, workspace = source?.workspaceId;
        if (!cwd) throw Object.assign(new Error('Session not found.'), { status: 404, code: 'SESSION_NOT_FOUND' });
        if (resolveComponentCwd && await resolveComponentCwd(cwd) !== cwd) {
          throw Object.assign(new Error('Session workspace changed.'), { status: 409, code: 'SESSION_CHANGED' });
        }
        if (!await this.isProjectTrusted(cwd)) throw Object.assign(new Error('Project trust required.'), { status: 403, code: 'PROJECT_TRUST_REQUIRED' });
        if (this.sessionManager.get(sessionId) !== source || source.cwd !== cwd || source.workspaceId !== workspace) {
          throw Object.assign(new Error('Session changed.'), { status: 409, code: 'SESSION_CHANGED' });
        }
        return cwd;
      },
      others: sessionId => this.getSessionRun(sessionId)?.extensionRequests ?? [],
      publish: (sessionId, event) => { this.journal.publish(sessionId, 'extension.component', event); },
      redact: this.redactText,
    });
    {
      const deleted = ({ sessionId }: { sessionId: string }) => {
        for(const [source,binding] of this.sessionRegistries) if(source.id===sessionId && this.sessionManager.get(sessionId)!==source){
          binding.detach();this.sessionRegistries.delete(source);
        }
        this.componentHost?.cancel(sessionId);
        this.hostControlSessions.get(sessionId)?.lifetime.abort(); this.hostControlSessions.delete(sessionId);
      };
      this.sessionManager.on('session:delete', deleted);
      this.detachComponentEvents = () => this.sessionManager.off('session:delete', deleted);
    }
  }

  async start(request: StartAgentRunRequest, parked: readonly QueuedAgentMessage[] = []): Promise<AgentRunSnapshot> {
    return this.startRun(request, undefined, parked);
  }

  private async startRun(request: StartAgentRunRequest, customPresentation?: NativeCustomPresentation, parked: readonly QueuedAgentMessage[] = []): Promise<AgentRunSnapshot> {
    // Capture values and borrowed signal before any host await; later caller
    // mutation cannot change the approved workspace or selected capabilities.
    request = { ...request };
    if (!request.input.trim()) throw new Error('Le message ne peut pas être vide.');
    const session = this.sessionManager.get(request.sessionId);
    if (!session) throw new Error('Session introuvable.');
    const side = readSideChat(session);
    const sideUnavailable = () => Object.assign(new Error('Side chat scope or tool ceiling is unavailable.'), { status: 409, code: 'SIDE_CHAT_UNAVAILABLE' });
    if (side === false || side && (!this.authorizeSideChat || parked.length)) throw sideUnavailable();
    const queuedAtAdmission = this.redactJson(structuredClone(parked));
    const parent = side && session.parentId ? this.sessionManager.get(session.parentId) : undefined;
    const sideCwd = session.cwd, sideWorkspace = session.workspaceId;
    const sideCurrent = () => !side || Boolean(parent && session.parentId === parent.id && this.sessionManager.get(parent.id) === parent
      && this.sessionManager.get(session.id) === session && parent.cwd === sideCwd && session.cwd === sideCwd
      && parent.workspaceId === sideWorkspace && session.workspaceId === sideWorkspace && sideCwd === request.cwd
      && (sideWorkspace === undefined || request.workspaceId === undefined || request.workspaceId === sideWorkspace)
      && readSideChat(parent) === undefined && parent.metadata?.subagent !== true && !parent.parentAgentId
      && JSON.stringify(readSideChat(session)) === JSON.stringify(side));
    if (!sideCurrent()) throw sideUnavailable();
    const authorizeSide = async () => !!sideCwd && sideCurrent() && await this.authorizeSideChat!(sideCwd) && sideCurrent();
    const existingId = this.sessionRuns.get(session.id);
    const existing = existingId ? this.runs.get(existingId) : undefined;
    if (this.starting.has(session.id) || (existing && (
      !existing.settled))) {
      throw Object.assign(new Error('Un agent est déjà actif pour cette session.'), { status: 409, code: 'SESSION_BUSY' });
    }
    if (this.sessionRegistries.get(session)?.suspended) {
      throw Object.assign(new Error('Session extensions must be resumed first.'), { status: 409, code: 'SESSION_EXTENSIONS_INACTIVE' });
    }
    const effectiveRequest: StartAgentRunRequest = {
      ...request,
      trigger: copyAgentRunTrigger(request.trigger),
      thinkingBudgets: copyThinkingBudgets(request.thinkingBudgets),
      provider: this.redactText(request.provider),
      input: this.redactText(request.input),
      blocks: request.blocks ? this.redactJson(structuredClone(request.blocks)) : undefined,
      codemode: request.codemode ? structuredClone(request.codemode) : undefined,
      model: request.model ? this.redactText(request.model) : undefined,
      systemPrompt: request.systemPrompt ? this.redactText(request.systemPrompt) : undefined,
      allowedTools: request.allowedTools?.map(value => this.redactText(value)),
      excludedTools: request.excludedTools?.map(value => this.redactText(value)),
      allowedSkills: request.allowedSkills?.map(value => this.redactText(value)),
      allowedExtensions: request.allowedExtensions?.map(value => this.redactText(value)),
    };
    if (effectiveRequest.trigger?.kind === 'custom' && effectiveRequest.blocks) {
      effectiveRequest.blocks = ownMessageBlocks(effectiveRequest.blocks);
    }
    const registry = this.registryFor(session);
    const sameTree = request.expectedActiveLeafId !== undefined ? this.captureTreeEpoch(session) : undefined;
    if(registry!==this.extensionRegistry && (session.cwd!==request.cwd || request.workspaceId!==undefined && session.workspaceId!==request.workspaceId)) {
      throw new Error('Session extension workspace changed.');
    }
    const controller = new AbortController();
    const callerSignal = request.signal;
    const abort = (): void => controller.abort();
    const detach = (): void => callerSignal?.removeEventListener('abort', abort);
    const current = (): void => {
      if (controller.signal.aborted) throw new AgentAbortError();
      if (this.sessionManager.get(session.id) !== session) throw new Error('Session introuvable.');
      if (registry!==this.registryFor(session)) throw new AgentAbortError();
      if (request.expectedActiveLeafId !== undefined && ((session.activeLeafId ?? null) !== request.expectedActiveLeafId || !sameTree?.()
        || request.expectedTreeRevision !== this.sessionTreeRevision(session))) {
        throw Object.assign(new Error('The conversation branch changed before sending.'), { status: 409, code: 'SESSION_BRANCH_CHANGED' });
      }
      if (!sideCurrent()) throw sideUnavailable();
    };
    const releaseCheckout = this.retainCheckoutUse?.(effectiveRequest.cwd);
    let settleAdmission!:(completion?:Promise<void>)=>void;
    this.starting.set(session.id,new Promise<void>(resolve=>{settleAdmission=resolve;}));
    const widgetRevision=registry.getUIRevision(),widgetEpoch=this.captureSessionExtensionSignal(session);
    const sourceCwd=session.cwd, sourceWorkspace=session.workspaceId;
    const hookWorkspace={cwd:sourceCwd===effectiveRequest.cwd?sourceCwd:undefined,
      current:()=>this.sessionManager.get(session.id)===session && session.cwd===sourceCwd && session.workspaceId===sourceWorkspace};
    const releaseAdmission = retainAgentWork();
    let admitted = false;
    try {
      callerSignal?.addEventListener('abort', abort, { once: true });
      if (callerSignal?.aborted) controller.abort();
      current();
      const trusted = await awaitAgentAdmission(() => this.isProjectTrusted(effectiveRequest.cwd), controller.signal);
      current();
      if (!trusted) {
        throw Object.assign(new Error('Le workspace doit être approuvé avant de lancer un agent.'), {
          code: 'PROJECT_TRUST_REQUIRED', status: 409,
        });
      }
      if (side) {
        const entries = await awaitAgentAdmission(() => this.sessionManager.getRawEntries(session.id), controller.signal);
        if (!readSideChatOwnEntries(entries, session.activeLeafId, side.boundaryEntryId)
          || !await awaitAgentAdmission(authorizeSide, controller.signal)) throw sideUnavailable();
        effectiveRequest.persistSettings = false;
        effectiveRequest.codemode = { enabled: false };
        effectiveRequest.cacheWarming = 'off';
        current();
      }
      const hook = await awaitAgentAdmission(() => registry.runBefore('before:agent', {
        sessionId: effectiveRequest.sessionId,
        provider: effectiveRequest.provider,
        input: effectiveRequest.input,
        trigger: Object.freeze({ ...effectiveRequest.trigger! }),
        signal: controller.signal,
      }, controller.signal, hookWorkspace), controller.signal);
      current();
      if (hook.cancelled) throw new Error(this.redactText(hook.reason || "Exécution annulée par une extension."));
      hook.data = this.redactJson(hook.data);
      effectiveRequest.input = hook.data.input;
      const providerName = hook.data.provider;
      effectiveRequest.model ??= session.model;
      const provider = await awaitAgentAdmission(async () => await this.resolveProvider(providerName,registry)
        ?? registry.getVirtualProvider(providerName)
        ?? (await resolveVirtualModelFallback(this.sessionManager, session.id, registry.virtualModels,
          name=>this.resolveProvider(name,registry), { provider: providerName, id: effectiveRequest.model }, controller.signal))?.provider, controller.signal);
      current();
      if (!provider?.validateConfig()) throw new Error(`Provider indisponible : ${providerName}`);
      if (side && !await awaitAgentAdmission(authorizeSide, controller.signal)) throw sideUnavailable();
      current();

      const runId = crypto.randomUUID();
      let resolveCompletion = (): void => undefined;
      const completion = new Promise<void>(resolve => { resolveCompletion = resolve; });
      const snapshot: AgentRunSnapshot = {
        id: runId,
        sessionId: session.id,
        workspaceId: effectiveRequest.workspaceId ?? session.workspaceId,
        cwd: effectiveRequest.cwd,
        provider: providerName,
        model: effectiveRequest.model ?? session.model,
        phase: 'queued',
        extensionRequests: [],
        steerQueue: [],
        followUpQueue: [],
        lastSequence: this.journal.lastSequence(session.id),
      };
      const active: ActiveRun = {
        snapshot, controller, completion, resolveCompletion, settled: false, registry,
        ...(side ? { sideChat: { tools: side.tools, authorize: authorizeSide } } : {}),
        delegationPolicy: structuredClone({
          model: snapshot.model, thinking: effectiveRequest.thinking, thinkingBudgets: effectiveRequest.thinkingBudgets,
          toolPreset: effectiveRequest.toolPreset, allowedTools: effectiveRequest.allowedTools,
          excludedTools: effectiveRequest.excludedTools, allowedSkills: effectiveRequest.allowedSkills,
          allowedExtensions: effectiveRequest.allowedExtensions, codemode: effectiveRequest.codemode,
        }),
        resolveQueueMode: effectiveRequest.resolveQueueMode,
        queue: new AgentMessageQueue({
          steeringMode: effectiveRequest.steeringMode,
          followUpMode: effectiveRequest.followUpMode,
        }),
      };
      if (queuedAtAdmission.length + (this.hostControlSessions.get(session.id)?.next.size() ?? 0) > 100) {
        throw new Error('Agent message queue is full (100 entries).');
      }
      for (const message of queuedAtAdmission) active.queue.enqueue(message.kind, message);
      // Once admitted to storage, an update must physically settle; cancellation
      // prevents subsequent run/message/provider publication, not write rollback.
      await this.sessionManager.update(session.id, {
        ...(side ? {} : { cwd: effectiveRequest.cwd, workspaceId: effectiveRequest.workspaceId }),
        agentId: effectiveRequest.agentId ?? runId,
        ...(effectiveRequest.persistSettings === false ? {} : {
          model: effectiveRequest.model,
          thinking: effectiveRequest.thinking,
          toolPreset: effectiveRequest.toolPreset,
          ...(effectiveRequest.systemPrompt !== undefined
            ? { metadata: { ...session.metadata, systemPrompt: effectiveRequest.systemPrompt } }
            : {}),
        }),
      });
      current();
      this.runs.set(runId, active);
      this.sessionRuns.set(session.id, runId);
      const hostState=this.hostControlSessions.get(session.id);if(hostState){hostState.model=undefined;hostState.availableTools=undefined;}
      admitted = true;
      settleAdmission(completion);
      if (request.admissionOnly) detach();
      this.publish(active, 'run.queued', customPresentation?.display === false ? {} : { input: hook.data.input });
      if (queuedAtAdmission.length) this.publishQueue(active);
      const releaseWork = retainAgentWork();
      void this.execute(active, effectiveRequest, provider,widgetRevision,widgetEpoch,customPresentation).catch(error => {
        // Even cleanup failures belong to this run, never to an unobserved task.
        active.snapshot.error = this.redactText(error instanceof Error ? error.message : String(error));
        this.setPhase(active, 'failed');
        this.publish(active, 'run.failed', { message: active.snapshot.error });
      }).finally(() => {
        active.registry=this.extensionRegistry;
        detach();
        active.settled = true;
        active.resolveCompletion();
        releaseCheckout?.();
        releaseWork();
      });
      return this.redactJson(cloneSnapshot(snapshot));
    } finally {
      releaseAdmission();
      this.starting.delete(session.id);
      if (!admitted) { releaseCheckout?.();settleAdmission();detach(); }
    }
  }

  getRun(runId: string): AgentRunSnapshot | undefined {
    const run = this.runs.get(runId);
    return run ? this.redactJson(cloneSnapshot(run.snapshot)) : undefined;
  }

  getSessionRun(sessionId: string): AgentRunSnapshot | undefined {
    const runId = this.sessionRuns.get(sessionId);
    return runId ? this.getRun(runId) : undefined;
  }

  /** Passive parent tool snapshot; never prepare MCP or activate a deferred tool. */
  captureSideChatTools(session: Session, fallback: AgentDelegationPolicy): string[] {
    if (this.sessionManager.get(session.id) !== session || readSideChat(session) !== undefined) return [];
    const registry = this.registryFor(session), runId = this.sessionRuns.get(session.id);
    const run = runId ? this.runs.get(runId) : undefined;
    const active = run && !run.settled ? run : undefined;
    const policy = active?.delegationPolicy ?? fallback;
    const admitted = active?.preparedTools?.toolCatalogue().declared ?? this.createToolLoadout(session.id, {
      preset: policy.toolPreset, allowedTools: policy.allowedTools, excludedTools: policy.excludedTools, codemode: policy.codemode,
    }).getTools().map(tool => tool.name);
    const selected = this.hostControlSessions.get(session.id)?.tools;
    return selectSideChatTools(registry, selected ? admitted.filter(name => selected.has(name)) : admitted, undefined, session.cwd);
  }

  /** Owned selection for host delegation; never grants authority from persisted metadata. */
  getSessionDelegationPolicy(sessionId: string): AgentDelegationPolicy | undefined {
    const id = this.sessionRuns.get(sessionId);
    const run = id ? this.runs.get(id) : undefined;
    return run ? structuredClone(run.delegationPolicy) : undefined;
  }

  listRunning(): AgentRunSnapshot[] {
    return [...this.runs.values()]
      .filter(run => !['completed', 'failed', 'stopped'].includes(run.snapshot.phase))
      .map(run => this.redactJson(cloneSnapshot(run.snapshot)));
  }

  publishSessionEvent(sessionId: string, type: AgentEventType, data: unknown): AgentEvent {
    const runId = this.sessionRuns.get(sessionId);
    const candidate = runId ? this.runs.get(runId) : undefined;
    const run = candidate && !['completed', 'failed', 'stopped'].includes(candidate.snapshot.phase) ? candidate : undefined;
    // Trusted SessionManager lifecycle must survive a cold state read, not only
    // the currently connected client's transient compaction indicator.
    if (run && !run.controller.signal.aborted) {
      if (type === 'compaction.started') this.setPhase(run, 'compacting');
      else if ((type === 'compaction.completed' || type === 'compaction.failed') && run.snapshot.phase === 'compacting') {
        this.setPhase(run, 'prompting');
      }
    }
    const event = this.journal.publish(sessionId, type, this.redactJson(data), run?.snapshot.id);
    if (run) run.snapshot.lastSequence = this.journal.lastSequence(sessionId);
    return event;
  }

  requestExtensionInteraction(
    sessionId: string,
    request: ExtensionInteractionRequest,
  ): ExtensionInteractionHandle {
    const runId = this.sessionRuns.get(sessionId);
    const run = runId ? this.runs.get(runId) : undefined;
    if (!run || ['completed', 'failed', 'stopped'].includes(run.snapshot.phase)) {
      throw new Error('An active agent run is required for an extension interaction.');
    }
    return this.requestInteraction(run, request);
  }

  /** Bind command/hook adapters to the current run and executable epoch, so late callbacks cannot open in a replacement run. */
  createExtensionInteractionRequester(sessionId: string): (request: ExtensionInteractionRequest) => ExtensionInteractionHandle {
    const runId = this.sessionRuns.get(sessionId);
    const run = runId ? this.runs.get(runId) : undefined;
    const epoch = this.interactionEpoch;
    return request => run
      ? this.requestInteraction(run, request, epoch)
      : interactionHandle(crypto.randomUUID(), Promise.resolve({ cancelled: true }), () => false, () => false);
  }

  private clearWidgets(registry?:ExtensionRegistry){
    for(const id of [...this.widgetFrames.keys()]) if(!registry || this.registryFor(this.sessionManager.get(id))===registry){
      this.widgetFrames.delete(id);this.journal.publish(id,'extension.widgets',{});
    }
  }
  /** Capture inert rows; HTTP must admit canonical cwd and fresh trust before publishing them. */
  captureWidgetRead(id:string):(()=>WidgetFrame[])|undefined{
    const frames=this.widgetFrames.get(id);if(!frames || !frames.current())return;
    return ()=> this.widgetFrames.get(id)===frames && frames.current()?this.redactJson(structuredClone(frames.rows)):[];
  }
  private async renderRunWidgets(run:ActiveRun,revision:number,epoch:AbortSignal){
    const registry=run.registry;
    if(!this.markdownEnabled || epoch.aborted || revision!==registry.getUIRevision())return;
    const {sessionId:id,cwd,provider,id:runId}=run.snapshot,session=this.sessionManager.get(id),resolve=this.hostControlOptions.resolveHostControlCwd;
    if(!session || !resolve)return;
    const tree=this.captureTreeEpoch(session),workspace=session.workspaceId,selection=session.providerConfig?.type;
    const current=()=>!epoch.aborted && tree() && this.sessionManager.get(id)===session && session.cwd===cwd && session.workspaceId===workspace && session.providerConfig?.type===selection && this.sessionRuns.get(id)===runId && this.registryFor(session)===registry && registry.getUIRevision()===revision;
    const allowed=async()=>!run.controller.signal.aborted && current() && await resolve(cwd)===cwd && await this.isProjectTrusted(cwd) && current();
    const rows:WidgetFrame[]=[];let bytes=0;
    try{
      for(const panel of registry.getUIComponents().filter(panel=>panel.placement === undefined || panel.placement === 'status' || panel.placement === 'header').slice(0,32)){
        if(!await allowed() || !current() || run.controller.signal.aborted)return;
        try{const row:WidgetFrame={name:this.redactText(panel.name),extensionId:this.redactText(panel.extensionId),placement:panel.placement==='header'?'header':'status',content:this.redactText(panel.render({currentSessionId:id,provider}))};
          const size=Buffer.byteLength(JSON.stringify(row));if(bytes+size<=65536){bytes+=size;rows.push(row);}
        }catch{/* A failed presenter does not veto model work. */}
      }
      if(!rows.length || !await allowed() || !current() || run.controller.signal.aborted)return;
      this.widgetFrames.delete(id);this.widgetFrames.set(id,{current,rows});
      if(this.widgetFrames.size>64){const oldest=this.widgetFrames.keys().next().value!;this.widgetFrames.delete(oldest);this.journal.publish(oldest,'extension.widgets',{});}
      // The owning run's normal canonical resync carries the new frame; no extra GET.
    }catch{/* Unavailable presentation is not an agent failure. */}
  }
  private clearMarkdown(registry?:ExtensionRegistry):void{
    const sessions=new Set<string>();
    for(const [key,entry] of this.markdownCache) if(!registry || this.registryFor(entry.session)===registry){
      this.markdownCache.delete(key);this.markdownBytes-=entry.bytes;sessions.add(entry.session.id);
    }
    for(const sessionId of sessions)this.journal.publish(sessionId,'extension.presentation',{revision:this.markdownRevision(sessionId)});
  }
  private markdownRevision(sessionId:string):string {
    const source=this.sessionManager.get(sessionId);
    const registry=this.registryFor(source);
    return `${this.markdownInstance}:${registry===this.extensionRegistry?'shared':'isolated'}:${registry.getMarkdownRevision()}:${source ? this.sessionExtensionEpochs.get(source)?.revision ?? 0 : 0}`;
  }
  private markdownSnapshot(sessionId:string):NonNullable<AgentStateSnapshot['markdown']>{
    const revision=this.markdownRevision(sessionId),session=this.sessionManager.get(sessionId),messages=new Map(session?.messages.map(message=>[message.id,message])??[]),items:Array<{messageId:string;text:string}>=[];let bytes=0;
    const calls:NonNullable<NonNullable<AgentStateSnapshot['markdown']>['calls']>=[];
    const id=this.sessionRuns.get(sessionId),run=id?this.runs.get(id):undefined;
    const active=run&&!run.settled&&!run.controller.signal.aborted?run.snapshot.activeTools??[run.snapshot.activeTool]:[];
    for(const entry of [...this.markdownCache.values()].reverse()){
      if(entry.kind==='call'){
        if(entry.session!==session||entry.cwd!==session?.cwd||entry.revision!==revision||!active.some(tool=>tool?.presentationId===entry.messageId&&tool.id===entry.callId&&tool.name===entry.name&&(entry.sequence===undefined||tool.progress?.sequence===entry.sequence)))continue;
        const row={presentationId:entry.messageId,text:this.redactText(entry.text),...(entry.sequence!==undefined?{sequence:entry.sequence}:{})},cost=Buffer.byteLength(JSON.stringify(row));
        if(bytes+cost<=512*1024 && calls.length+items.length<256){bytes+=cost;calls.push(row);}continue;
      }
      if(entry.kind==='custom')continue; // Needs independent active-ancestry and trust admission.
      const message=messages.get(entry.messageId);
      if(entry.session!==session||entry.cwd!==session?.cwd||entry.revision!==revision||message?.content!==entry.content||message.role!==entry.kind||message.name!==entry.name||message.toolCallId!==entry.callId)continue;
      const text=this.redactText(entry.text),cost=Buffer.byteLength(JSON.stringify({messageId:entry.messageId,text}));if(bytes+cost>512*1024||items.length+calls.length>=256)continue;bytes+=cost;items.push({messageId:entry.messageId,text});
    }
    return {cwd:session?.cwd??'',revision,items,...(calls.length?{calls}:{})};
  }
  private dropActiveDisplay(sessionId:string,tool?:ActiveToolSnapshot):void {
    if(!tool?.presentationId)return;
    const key=JSON.stringify([sessionId,'active',tool.presentationId]);
    this.markdownBytes-=this.markdownCache.get(key)?.bytes??0;this.markdownCache.delete(key);
  }
  private async admitMarkdown(run:ActiveRun,messageId:string|undefined,content:string,kind:'assistant'|'tool',name?:string,expectedCallId?:string):Promise<void>{
    const resolve=this.hostControlOptions.resolveHostControlCwd;if(!this.markdownEnabled||!resolve||!messageId)return;
    const sessionId=run.snapshot.sessionId,cwd=run.snapshot.cwd,session=this.sessionManager.get(sessionId),epoch=this.hostControlLifetime.signal,signal=AbortSignal.any([run.controller.signal,epoch]);
    const message=session?.messages.find(message=>message.id===messageId);if(!message||message.content!==content||message.role!==kind||message.name!==name||message.toolCallId!==expectedCallId)return;
    const registry=run.registry,callId=message.toolCallId,rendererRevision=registry.getMarkdownRevision();
    const current=()=>session?.messages.includes(message)===true&&message.toolCallId===callId&&message.content===content&&message.role===kind&&message.name===name&&!signal.aborted&&!this.hostControlsClosed&&this.runs.get(run.snapshot.id)===run&&this.sessionManager.get(sessionId)===session&&session?.cwd===cwd;
    const host={scope:{sessionId,cwd},signal,authorize:async()=>current()&&await resolve(cwd)===cwd&&await this.isProjectTrusted(cwd)&&current()};
    const raw=this.redactText(content);
    const display=kind==='tool'&&name&&callId
      ? await registry.renderToolResult(this.redactText(name),this.redactText(callId),raw,host,this.redactText)
      : await registry.renderMarkdown(raw,{...host,kind,name});
    if(!display||!current()||this.registryFor(session)!==registry||display.revision!==registry.getMarkdownRevision()||display.revision!==rendererRevision)return;
    this.cacheDisplay(session!,messageId,content,this.redactText(display.text),kind,name,callId);
  }
  /** Read only after the transcript host has admitted a visible active-ancestry row. */
  customDisplayText(session:Session,row:{id:string;customType:string;content:string}):string|undefined {
    const cached=this.markdownCache.get(JSON.stringify([session.id,'message',row.id]));
    return cached?.kind==='custom' && cached.session===session && cached.cwd===session.cwd && cached.name===row.customType && cached.content===row.content && cached.revision===this.markdownRevision(session.id)?cached.text:undefined;
  }
  private captureCustomDisplay(sessionId:string,caller:AbortSignal){
    const resolve=this.hostControlOptions.resolveHostControlCwd,source=this.sessionManager.get(sessionId),cwd=source?.cwd;
    if(!this.markdownEnabled || !resolve || !source || !cwd)return;
    const registry=this.registryFor(source),revision=registry.getMarkdownRevision(),signal=AbortSignal.any([caller,this.captureSessionExtensionSignal(source)]),sameTree=this.captureTreeEpoch(source);
    return async(row:{id:string;customType:string;content:string})=>{
      const current=()=>!signal.aborted && sameTree() && this.sessionManager.get(sessionId)===source && source.cwd===cwd && source.activeLeafId===row.id && this.registryFor(source)===registry && revision===registry.getMarkdownRevision();
      if(current()){
        const display=await registry.renderCustomMessage(row.customType,this.redactText(row.content),{scope:{sessionId,cwd},signal,
          authorize:async()=>current() && await resolve(cwd)===cwd && await this.isProjectTrusted(cwd) && current()});
        if(display && current()){this.cacheDisplay(source,row.id,row.content,this.redactText(display.text),'custom',row.customType);return;}
      }
      if(this.sessionManager.get(sessionId)===source)this.publishSessionEvent(sessionId,'extension.presentation',{});
    };
  }
  private cacheDisplay(session:Session,messageId:string,content:string,text:string,kind:'assistant'|'tool'|'call'|'custom',name?:string,callId?:string,sequence?:number):void{
    const sessionId=session.id,cwd=session.cwd!,key=JSON.stringify([sessionId,kind==='call'?'active':'message',messageId]),revision=this.markdownRevision(sessionId),bytes=Buffer.byteLength(text)+Buffer.byteLength(content)+Buffer.byteLength(key)+Buffer.byteLength(callId??'');
    this.markdownBytes-=this.markdownCache.get(key)?.bytes??0;this.markdownCache.delete(key);this.markdownCache.set(key,{session:session!,cwd,messageId,text,content,kind,name,callId,sequence,revision,bytes});this.markdownBytes+=bytes;
    const evicted=new Set<string>();
    while(this.markdownBytes>16*1024*1024||this.markdownCache.size>1000){const [old,entry]=this.markdownCache.entries().next().value!;this.markdownCache.delete(old);this.markdownBytes-=entry.bytes;evicted.add(entry.session.id);}
    for(const oldSessionId of evicted)if(oldSessionId!==sessionId)this.journal.publish(oldSessionId,'extension.presentation',{revision:this.markdownRevision(oldSessionId)});
    this.journal.publish(sessionId,'extension.presentation',{revision,...(sequence!==undefined?{progress:true}:{})});
  }

  private retireHostControls(): void {
    this.clearWidgets();this.clearMarkdown();    this.hostControlLifetime.abort(); this.hostControlLifetime = new AbortController();
    for (const state of this.hostControlSessions.values()) state.lifetime.abort();
    this.hostControlSessions.clear();
  }

  private captureSessionExtensionSignal(source?: Session): AbortSignal {
    if (!source) return this.hostControlLifetime.signal;
    let epoch=this.sessionExtensionEpochs.get(source);
    if (!epoch) { epoch={controller:new AbortController(),revision:0}; this.sessionExtensionEpochs.set(source,epoch); }
    return AbortSignal.any([this.hostControlLifetime.signal,epoch.controller.signal]);
  }

  /** Capture executable epoch before an adapter awaits session/workspace preparation. */
  captureHostControl(caller?: AbortSignal, source?:Session, command = false): (sessionId: string) => ExtensionHostControl | undefined {
    const epoch=this.captureSessionExtensionSignal(source);
    const signal = caller ? AbortSignal.any([epoch,caller]) : epoch;
    return sessionId => source && (signal.aborted || this.sessionManager.get(sessionId)!==source)
      ? undefined : this.createHostControl(sessionId, signal, command);
  }

  /** Explicit host composition; every call captures its current run before asynchronous authorization. */
  createHostControl(sessionId: string, caller?: AbortSignal, command = false): ExtensionHostControl | undefined {
    const resolveRequest = this.hostControlOptions.resolveHostControlRequest, resolveCwd = this.hostControlOptions.resolveHostControlCwd;
    const session = this.sessionManager.get(sessionId), cwd = session?.cwd;
    if (!resolveRequest || !resolveCwd || !session || !cwd || this.hostControlsClosed) return undefined;
    let state = this.hostControlSessions.get(sessionId);
    if (state?.session !== session || state?.cwd !== cwd) {
      state?.lifetime.abort();
      state = { session, cwd, lifetime: new AbortController(), next: new AgentMessageQueue() };
      this.hostControlSessions.set(sessionId, state);
    }
    const owned = state, registry=this.registryFor(session);
    const signal = AbortSignal.any([this.captureSessionExtensionSignal(session), owned.lifetime.signal, ...(caller ? [caller] : [])]);
    const current = () => !signal.aborted && this.sessionManager.get(sessionId) === session && session.cwd === cwd && this.registryFor(session)===registry;
    const active = () => { const id = this.sessionRuns.get(sessionId), run = id ? this.runs.get(id) : undefined; return run && !run.settled ? run : undefined; };
    const scope = Object.freeze({ sessionId, cwd });
    const invoke = (message: ExtensionHostMessage | undefined, options?: {signal?: AbortSignal}, refresh = false) => {
      const captured = active(), capturedId=this.sessionRuns.get(sessionId);
      const display=!captured && message!==undefined?this.captureCustomDisplay(sessionId,options?.signal?AbortSignal.any([signal,options.signal]):signal):undefined;
      const control = createExtensionHostControl({ scope, signal,
        authorize: async (_scope, actionSignal) => {
          if (!current() || actionSignal.aborted || await resolveCwd(cwd) !== cwd) return false;
          const trusted = await this.isProjectTrusted(cwd);
          return trusted && current() && !actionSignal.aborted;
        },
        ...(this.mcpHost?{refreshMcp:async(_scope:ExtensionHostScope,actionSignal:AbortSignal)=>{
          const valid=()=>current()&&!actionSignal.aborted&&active()===captured&&this.sessionRuns.get(sessionId)===capturedId&&!this.starting.has(sessionId)&&!captured?.controller.signal.aborted;
          if(!valid())return false;const policy=await resolveRequest(session,actionSignal);
          if(readSideChat(session)!==undefined||!valid()||captured?.delegationPolicy.toolPreset==='chat-only'||captured?.delegationPolicy.allowedTools?.length===0||policy.toolPreset==='chat-only'||policy.allowedTools?.length===0||await resolveCwd(cwd)!==cwd||!await this.isProjectTrusted(cwd)||!valid())return false;
          await this.mcpHost!.prepareForPrompt({sessionId,cwd,preset:policy.toolPreset,signal:actionSignal,
            ...(registry!==this.extensionRegistry?{registeredServers:registry.mcpServers}:{})});
          if (!valid()) return false;
          if (!captured) this.mcpHost!.finishPrompt(sessionId);
          return true;
        }}:{}),
        stop: () => {
          if (!current() || !captured || captured.snapshot.cwd !== cwd || active() !== captured || captured.controller.signal.aborted || ['completed','failed','stopped'].includes(captured.snapshot.phase)) return false;
          owned.next.clear(); this.stop(captured.snapshot.id); return true;
        },
        send: async (value, _scope, actionSignal) => {
          if (!current() || actionSignal.aborted || active() !== captured || this.sessionRuns.get(sessionId)!==capturedId || this.starting.has(sessionId) || captured?.controller.signal.aborted
            || captured && (captured.snapshot.cwd !== cwd || ['completed','failed','stopped'].includes(captured.snapshot.phase))) return false;
          let content=value.content,blocks=value.blocks;
          if(value.kind==='user'){
            const hostControl=this.createHostControl(sessionId,actionSignal);
            const processed=await processExtensionInput(registry,{sessionId,cwd,source:'extension',signal:actionSignal,...(value.delivery?{delivery:value.delivery}:{}),
              input:{content,...(blocks?{blocks:blocks as InputMessageBlock[]}:{})},
              context:{sessionManager:this.sessionManager,currentSessionId:sessionId,cwd,notify:(message,level='info')=>this.publishSessionEvent(sessionId,'notice',{message,level}),...(hostControl?{hostControl}:{})}},
              async()=>current()&&!actionSignal.aborted&&active()===captured&&this.sessionRuns.get(sessionId)===capturedId&&!this.starting.has(sessionId)
                &&await resolveCwd(cwd)===cwd&&await this.isProjectTrusted(cwd)===true&&current());
            if(processed.status==='handled')return true;
            if(!current()||actionSignal.aborted||active()!==captured||this.sessionRuns.get(sessionId)!==capturedId||this.starting.has(sessionId))return false;
            content=processed.input.content;blocks=processed.input.blocks?[...processed.input.blocks]:undefined;
          }
          const customPresentation = value.kind === 'custom' ? {display:value.display,details:value.details} : undefined;
          const queued: NativeQueuedMessage = { id: crypto.randomUUID(), kind: value.delivery === 'followUp' ? 'follow-up' : 'steer',
            content: this.redactText(content), createdAt: new Date().toISOString(),
            ...(blocks?{blocks:this.redactJson(structuredClone(blocks))}:{}),
            ...(value.kind === 'custom' ? { customType: value.type, triggerTurn: value.triggerTurn, customPresentation } : {}) };
          if (value.kind === 'custom' && value.delivery === 'nextTurn') {
            if (owned.next.size() + (captured?.queue.size() ?? 0) >= 100) return false;
            owned.next.enqueue('follow-up', queued); return true;
          }
          if (captured) {
            if (value.kind === 'user' && value.delivery === undefined || captured.queue.size() + owned.next.size() >= 100) return false;
            if (value.kind === 'custom' && value.triggerTurn === false) queued.kind = 'follow-up';
            captured.queue.enqueue(queued.kind, queued); this.publishQueue(captured); return true;
          }
          if (value.kind === 'custom' && !value.triggerTurn) {
            let prepared={content:queued.content,blocks:queued.blocks};
            if(queued.blocks?.some(block=>block.type==='image')){
              const policy=await resolveRequest(session,actionSignal);
              if(!current()||actionSignal.aborted||active()!==captured||this.starting.has(sessionId)||await resolveCwd(cwd)!==cwd||!await this.isProjectTrusted(cwd))return false;
              prepared=await this.prepareSessionImages(sessionId,cwd,policy.provider,policy.model,queued.content,queued.blocks,actionSignal,registry);
            }
            if(await resolveCwd(cwd)!==cwd||!await this.isProjectTrusted(cwd)||!current()||actionSignal.aborted||active()!==captured||this.sessionRuns.get(sessionId)!==capturedId||this.starting.has(sessionId))return false;
            const entry=await this.sessionManager.appendCustomMessage(sessionId, value.type, prepared.content, { ...customPresentation,...(prepared.blocks?{blocks:ownMessageBlocks(prepared.blocks)}:{}) }, { signal: actionSignal });
            if(entry?.display)await display?.(entry);
            return true;
          }
          const policy = await resolveRequest(session, actionSignal);
          if (!current() || actionSignal.aborted || active() !== captured || this.starting.has(sessionId)
            || await resolveCwd(cwd) !== cwd || !await this.isProjectTrusted(cwd)) return false;
          if (!current() || actionSignal.aborted || active() !== captured || this.sessionRuns.get(sessionId)!==capturedId || this.starting.has(sessionId)) return false;
          await this.startRun({ ...policy, sessionId, cwd, input: queued.content, blocks:queued.blocks,
            trigger: value.kind === 'custom' ? { kind: 'custom', type: value.type } : { kind: 'user' }, signal: actionSignal, admissionOnly: true }, customPresentation);
          return true;
        },
      });
      return refresh?control.refreshMcp!(options):message === undefined ? control.stop(options) : control.send(message, options);
    };
    const resolveSelection=this.hostControlOptions.resolveHostSelection,applySelection=this.hostControlOptions.applyHostSelection;
    const selectionBase=()=>{const run=active();return run?owned.model??{provider:run.snapshot.provider,model:run.snapshot.model}:undefined;};
    const selection=resolveSelection&&applySelection?createExtensionHostSelection({scope,signal,
      authorize:async(_scope,actionSignal)=>current()&&!actionSignal.aborted&&await resolveCwd(cwd)===cwd&&await this.isProjectTrusted(cwd)&&current()&&!actionSignal.aborted,
      read:async(_scope,actionSignal)=>{
        const run=active(), modelSelection=owned.model, toolSelection=owned.tools, prepared=run?.preparedTools;
        const {supportsTools,...snapshot}=await resolveSelection(session,actionSignal,selectionBase());
        if(!current()||actionSignal.aborted||active()!==run||run?.preparedTools!==prepared||owned.model!==modelSelection||owned.tools!==toolSelection)return undefined;
        const catalogue = supportsTools===false ? undefined : prepared?.toolCatalogue();
        const available=supportsTools===false?[]:catalogue?.admitted.map(tool=>tool.name)??owned.availableTools??[...snapshot.availableTools];
        const declared=catalogue?.declared??(owned.tools?available:snapshot.activeTools);
        const toolMetadata=supportsTools===false?[]:catalogue
          ? readExtensionToolMetadata(catalogue.admitted,available,row=>this.redactJson(row))
          : snapshot.toolMetadata?.filter(row=>available.includes(row.name)).map(row=>this.redactJson(row));
        const model=owned.model?.model??run?.snapshot.model??snapshot.model;
        return{...snapshot,...(run?{provider:owned.model?.provider??run.snapshot.provider}:{}),...(model===undefined?{}:{model}),availableTools:available,...(toolMetadata ? {toolMetadata} : {}),activeTools:declared.filter(name=>available.includes(name)&&(!owned.tools||owned.tools.has(name)))};
      },
      apply:async(change,_scope,actionSignal)=>{
        const captured=active(),capturedId=this.sessionRuns.get(sessionId);const valid=()=>current()&&!actionSignal.aborted&&active()===captured&&this.sessionRuns.get(sessionId)===capturedId&&!this.starting.has(sessionId)
          &&(!captured||!captured.controller.signal.aborted&&!['completed','failed','stopped'].includes(captured.snapshot.phase));
        if(!valid())return false;
        if(change.kind==='tools'){
          const snapshot=await resolveSelection(session,actionSignal,selectionBase());if(!valid())return false;
          const prepared=captured?.preparedTools;
          const allowed=new Set(snapshot.supportsTools===false?[]:prepared?.availableTools()??owned.availableTools??snapshot.availableTools);owned.tools=new Set(change.names.filter(name=>allowed.has(name)));prepared?.definitions(owned.tools);this.publishSessionEvent(sessionId,'extension.selection',{});return true;
        }
        const accepted=await applySelection(session,change,actionSignal,selectionBase(),valid);
        if(accepted&&change.kind==='model')owned.model={provider:change.provider,model:change.model};
        if(accepted)this.publishSessionEvent(sessionId,'extension.selection',{});
        return accepted;
      },
    }):undefined;
    const activity=createExtensionHostActivity({scope,signal,
      authorize:async(_scope,readSignal)=>current()&&!readSignal.aborted&&await resolveCwd(cwd)===cwd&&await this.isProjectTrusted(cwd)&&current()&&!readSignal.aborted,
      read:()=>{if(!current())return undefined;const run=active();return{idle:!run&&!this.starting.has(sessionId),steering:run?.queue.size('steer')??0,followUp:run?.queue.size('follow-up')??0,nextTurn:owned.next.size()};},
    });
    const context=createExtensionHostContext({scope,signal,
      authorize:async(_scope,readSignal)=>current()&&!readSignal.aborted&&await resolveCwd(cwd)===cwd&&await this.isProjectTrusted(cwd)&&current()&&!readSignal.aborted,
      read:()=>{if(!current())return undefined;const prompt=session.metadata&&Object.getOwnPropertyDescriptor(session.metadata,'systemPrompt')?.value;
        const settings=this.hostControlOptions.readHostSettings?.(session);
        return{catalogue:this.hostControlOptions.readHostCatalogue?.(session)??readExtensionCatalogue(registry),...(typeof prompt==='string'?{systemPrompt:prompt}:{}),
          ...(settings ? {settings} : {}),tokens:this.sessionManager.estimateContextTokens(sessionId),contextWindow:this.sessionManager.getCompactionContextWindow(sessionId)??null};},
    });
    const sameTree = this.captureTreeEpoch(session);
    const idle = () => current() && sameTree() && !active() && !this.starting.has(sessionId);
    const recordExternalUsage = command ? createExtensionHostUsage({scope,sessionManager:this.sessionManager,signal,
      authorize: async (_scope,caller) => idle() && !caller.aborted && await resolveCwd(cwd) === cwd && await this.isProjectTrusted(cwd) && idle(),
    }) : undefined;
    return Object.freeze({ scope, activity, context, ...(recordExternalUsage?{recordExternalUsage}:{}), ...(this.mcpHost?{refreshMcp:(options?:{signal?:AbortSignal})=>invoke(undefined,options,true)}:{}), ...(selection?{selection}:{}), send: (message: ExtensionHostMessage, options?: {signal?: AbortSignal}) => {
      if (message === undefined) return Promise.resolve({ status: 'refused' as const });
      return invoke(message, options);
    }, stop: (options?: {signal?: AbortSignal}) => invoke(undefined, options) });
  }

  createTerminalComponentRequester(sessionId: string, signal?: AbortSignal): TerminalComponentRequester {
    const source=this.sessionManager.get(sessionId);
    if (!this.componentHost) return async () => ({ status: 'cancelled' });
    const epoch=this.captureSessionExtensionSignal(source);
    const cwd = source?.cwd, workspace = source?.workspaceId;
    return this.componentHost.bind(sessionId, signal ? AbortSignal.any([epoch,signal]) : epoch,
      () => !source || this.sessionManager.get(sessionId) === source && source.cwd === cwd && source.workspaceId === workspace, epoch);
  }

  createWebPanelRequester(sessionId: string, operation: AbortSignal): WebPanelRequester | undefined {
    const source = this.sessionManager.get(sessionId), cwd = source?.cwd, workspace = source?.workspaceId;
    if (!source || !cwd || !this.componentHost || source.metadata?.subagent === true || readSideChat(source)) return undefined;
    return this.componentHost.bindPanel(sessionId, this.captureSessionExtensionSignal(source),
      () => this.sessionManager.get(sessionId) === source && source.cwd === cwd && source.workspaceId === workspace, operation);
  }

  async readWebComponent(sessionId: string, id: string, cwd: string) {
    if (!this.componentHost) throw Object.assign(new Error('Web component unavailable.'), { status: 404 });
    return this.componentHost.moduleSource(sessionId, id, cwd);
  }

  revokeWebComponents(cwd: string): void { this.componentHost?.revokeWeb(cwd); }

  async inputTerminalComponent(sessionId: string, id: string, input: import('./events.js').TerminalComponentInput): Promise<AgentStateSnapshot> {
    if (!this.componentHost) throw Object.assign(new Error('Terminal components unavailable.'), { status: 404 });
    await this.componentHost.input(sessionId, id, input);
    return this.snapshot(sessionId);
  }

  cancelTerminalComponents(sessionId?: string): void { this.componentHost?.cancel(sessionId); }
  closeTerminalComponentHost(): void {
    this.componentHost?.shutdown(); this.detachComponentEvents?.(); this.detachComponentEvents = undefined;
    for(const binding of this.sessionRegistries.values())binding.detach();
    this.sessionRegistries.clear();
    this.hostControlsClosed = true;this.detachWidgets?.();this.detachWidgets=undefined;this.detachMarkdown?.();this.detachMarkdown=undefined; this.retireHostControls();
  }

  /** Call only after a successful executable/tool generation commit, never on failed rebuilds. */
  clearExtensionInteractions(): void {
    this.interactionEpoch++;
    this.retireHostControls();
    this.componentHost?.cancel();
    for (const run of this.runs.values()) this.cancelInteractions(run);
  }

  /** Native admission lease for an exact, already published isolated generation. */
  captureSessionExtensionLease(source:Session,registry:ExtensionRegistry):AbortSignal|undefined {
    if(this.hostControlsClosed || registry===this.extensionRegistry || this.sessionManager.get(source.id)!==source
      || this.registryFor(source)!==registry)return;
    return this.captureSessionExtensionSignal(source);
  }

  /** Passive lookup of the registry for an addressed, already loaded session. */
  getSessionExtensionRegistry(sessionId: string): ExtensionRegistry {
    return this.registryFor(this.sessionManager.get(sessionId));
  }

  private registryFor(source?:Session):ExtensionRegistry {
    const binding=source && this.sessionRegistries.get(source);
    return binding && source?.cwd===binding.cwd && source.workspaceId===binding.workspaceId ? binding.registry : this.extensionRegistry;
  }

  /** Publish an already prepared registry to one idle source; the caller owns loading and disposal. */
  bindSessionExtensionRegistry(source:Session, registry:ExtensionRegistry):boolean {
    if(this.capturePendingAgentWork(source.id))return false;
    return this.publishSessionExtensionRegistry(source,registry);
  }

  reserveSessionExtensionReload(source:Session): {publish(registry:ExtensionRegistry, suspended?:boolean):boolean;release():void}|undefined {
    const release=this.reserveManualCompaction(source);
    if(!release)return;
    const pending=this.starting.get(source.id);
    let published=false;
    return {release,publish:(registry,suspended)=>{
      if(published || this.starting.get(source.id)!==pending)return false;
      return published=this.publishSessionExtensionRegistry(source,registry,suspended);
    }};
  }

  private publishSessionExtensionRegistry(source:Session,registry:ExtensionRegistry,suspended=false):boolean {
    const cwd=source.cwd, previous=this.sessionRegistries.get(source);
    if(!cwd || this.hostControlsClosed || this.sessionManager.get(source.id)!==source
      || source.commands?.some(row=>row.status==='running'||row.status==='queued') || registry===this.extensionRegistry
      || [...this.sessionRegistries].some(([session,binding])=>session!==source && binding.registry===registry))return false;
    if(previous?.registry===registry)return this.registryFor(source)===registry;
    const workspaceId=source.workspaceId;
    const detachUI=this.markdownEnabled?registry.onUIChange(()=>this.clearWidgets(registry)):undefined;
    const detachMarkdown=this.markdownEnabled?registry.onMarkdownChange(()=>this.clearMarkdown(registry)):undefined;
    previous?.detach();
    this.sessionRegistries.set(source,{registry,cwd,workspaceId,suspended,detach:()=>{detachUI?.();detachMarkdown?.();}});
    return this.retireSessionExtensionInteractions(source);
  }

  /** After an isolated generation commits, retire the addressed idle source only. */
  retireSessionExtensionInteractions(source: Session): boolean {
    const id=source.id, runId=this.sessionRuns.get(id);
    if (this.hostControlsClosed || this.sessionManager.get(id)!==source || runId && !this.runs.get(runId)?.settled) return false;
    const epoch=this.sessionExtensionEpochs.get(source),state=this.hostControlSessions.get(id);
    this.sessionExtensionEpochs.set(source,{controller:new AbortController(),revision:(epoch?.revision??0)+1});
    this.hostControlSessions.delete(id);
    const widgets=this.widgetFrames.delete(id);
    for (const [key,entry] of this.markdownCache) if (entry.session===source) {
      this.markdownBytes-=entry.bytes;this.markdownCache.delete(key);
    }
    this.componentHost?.cancel(id);
    epoch?.controller.abort();state?.lifetime.abort();
    if(widgets)this.journal.publish(id,'extension.widgets',{});
    if(this.markdownEnabled)this.journal.publish(id,'extension.presentation',{revision:this.markdownRevision(id)});
    return true;
  }

  snapshot(sessionId: string): AgentStateSnapshot {
    return {
      sessionId,
      lastSequence: this.journal.lastSequence(sessionId),
      ...(this.markdownEnabled?{markdown:this.markdownSnapshot(sessionId)}:{}),
      ...(this.componentHost ? { components: this.componentHost.snapshots(sessionId) } : {}),
      run: this.getSessionRun(sessionId),
    };
  }

  /** Request-local view effects may not publish across an admitted same-object branch change. */
  captureTreeEpoch(session:Session):()=>boolean {
    const epoch=this.treeEpochs.get(session);
    return ()=>epoch!==null && this.treeEpochs.get(session)===epoch;
  }

  sessionTreeRevision(session: Session): string | null {
    return this.treeEpochs.get(session) ?? null;
  }

  /** Native same-journal navigation. Keep the exact tool selection, not the old branch's queue/authority. */
  async navigateHostTree(session:Session,entryId:string,caller:AbortSignal,authorize:()=>Promise<boolean>,commit:()=>void,summary?:Pick<import('../sessions/branch-summarization.js').BranchNavigationOptions,'summarizer'|'contextWindow'|'reserveTokens'|'customInstructions'>,
    beforeUser = false):Promise<boolean> {
    const id=session.id, owned=this.hostControlSessions.get(id), runId=this.sessionRuns.get(id), leaf=session.activeLeafId;
    if(!owned || owned.session!==session)return false;
    const signal=AbortSignal.any([owned.lifetime.signal,caller]);
    let reservation:Promise<void>|undefined,release:(()=>void)|undefined,physical:Promise<unknown>|undefined;
    let committing=false;
    const reserve=()=>{release=this.reserveSessionMutation(id);reservation=this.starting.get(id);};
    const current=()=>!signal.aborted && this.hostControlSessions.get(id)===owned && this.sessionManager.get(id)===session
      && session.cwd===owned.cwd && session.activeLeafId===leaf && this.sessionRuns.get(id)===runId && this.starting.get(id)===reservation
      && (!runId || this.runs.get(runId)?.settled===true) && !session.commands?.some(row=>row.status==='running'||row.status==='queued');
    try {
      if(!current())return false;
      if(summary){
        if(!retireScheduledSessionWarm(this.sessionManager,id))return false;
        reserve();
      }
      const summarize=summary?.summarizer;
      const admission = { authorize: async () => current() && await authorize() && current(), commit: () => {
        if(!current() || !retireScheduledSessionWarm(this.sessionManager,id))throw Error('Tree navigation unavailable.');
        commit();if(!reservation)reserve();committing=true;this.treeEpochs.set(session,null);
      } };
      const moved = beforeUser ? Boolean(await this.sessionManager.branchBeforeEntry(id, entryId, { signal }, admission))
        : (await this.sessionManager.navigateTree(id,entryId,{...summary,summarize:!!summary,signal,
          ...(summarize?{summarizer:request=>{
            if(!current())throw new AgentAbortError();
            const work=summarize(request);physical=work;return work;
          }}:{})},admission)).status === 'navigated';
      if (!moved) return false;
      if(this.hostControlSessions.get(id)===owned){
        this.hostControlSessions.set(id,{session,cwd:owned.cwd,tools:owned.tools,lifetime:new AbortController(),next:new AgentMessageQueue()});
        owned.lifetime.abort();this.componentHost?.cancel(id);
      }
      this.publishSessionEvent(id,'session.tree',{});return true;
    } finally {
      // The journal ticket can withdraw before an ignored provider settles.
      if(physical)await physical.catch(()=>{});
      if(committing)this.treeEpochs.set(session,crypto.randomUUID());
      release?.();
    }
  }

  /** Reserve the exact session against new runs and other branch mutations until physical settlement. */
  reserveManualCompaction(session:Session):(()=>void)|undefined {
    const id=session.id, runId=this.sessionRuns.get(id),run=runId?this.runs.get(runId):undefined;
    if(this.hostControlsClosed || this.sessionManager.get(id)!==session || this.starting.has(id) || run && !run.settled
      || session.commands?.some(row=>row.status==='running'||row.status==='queued') || !retireScheduledSessionWarm(this.sessionManager,id))return;
    return this.reserveSessionMutation(id);
  }

  private reserveSessionMutation(id:string):()=>void {
    const cwd = this.sessionManager.get(id)?.cwd, releaseCheckout = cwd ? this.retainCheckoutUse?.(cwd) : undefined;
    let settle!:()=>void;
    const pending=new Promise<void>(resolve=>{settle=resolve;});this.starting.set(id,pending);
    return ()=>{if(this.starting.get(id)===pending)this.starting.delete(id);releaseCheckout?.();settle();};
  }

  /** Capture this session's current startup/run or reserved mutation settlement only. */
  capturePendingAgentWork(sessionId:string):Promise<void>|undefined {
    const id=this.sessionRuns.get(sessionId), run=id?this.runs.get(id):undefined;
    const work=this.starting.get(sessionId) ?? (run && !run.settled ? run.completion : undefined);
    const lifetime=this.hostControlSessions.get(sessionId)?.lifetime.signal;
    // Wake the command for its final ownership check if the session/host retires mid-wait.
    return work && lifetime ? awaitAgentAdmission(()=>work,lifetime).catch(()=>{}) : work;
  }

  async wait(runId: string): Promise<AgentRunSnapshot | undefined> {
    const run = this.runs.get(runId);
    if (!run) return undefined;
    await run.completion;
    return this.getRun(runId);
  }

  enqueue(
    runId: string,
    kind: QueuedAgentMessage['kind'],
    content: string,
    blocks?: MessageContentBlock[],
  ): AgentRunSnapshot {
    const run = this.requireActive(runId);
    if (!content.trim()) throw new Error('Le message de file ne peut pas être vide.');
    const message: QueuedAgentMessage = {
      id: crypto.randomUUID(),
      kind,
      content: this.redactText(content.trim()),
      ...(blocks?.length ? { blocks: this.redactJson(structuredClone(blocks)) } : {}),
      createdAt: new Date().toISOString(),
    };
    try {
      if (run.queue.size() + (this.hostControlSessions.get(run.snapshot.sessionId)?.next.size() ?? 0) >= 100) throw new Error('Agent message queue is full (100 entries).');
      run.queue.enqueue(kind, message);
    } catch (error) {
      throw Object.assign(error instanceof Error ? error : new Error(String(error)), {
        status: 409,
        code: 'AGENT_QUEUE_FULL',
      });
    }
    this.publishQueue(run);
    return this.redactJson(cloneSnapshot(run.snapshot));
  }

  clearQueue(runId: string, kind?: QueuedAgentMessage['kind']): AgentRunSnapshot {
    const run = this.requireActive(runId);
    run.queue.clear(kind);
    this.publishQueue(run);
    return this.redactJson(cloneSnapshot(run.snapshot));
  }

  respondToInteraction(
    sessionId: string,
    requestId: string,
    response: ExtensionInteractionResponse,
  ): AgentRunSnapshot {
    const pending = this.interactions.get(requestId);
    if (!pending || pending.sessionId !== sessionId) throw Object.assign(
      new Error('Extension interaction not found.'), { status: 404, code: 'EXTENSION_INTERACTION_NOT_FOUND' },
    );
    const run = this.runs.get(pending.runId);
    if (!run) throw new Error('Extension run not found.');
    let serialized: string | undefined;
    try { serialized = response.value === undefined ? undefined : JSON.stringify(response.value); }
    catch { invalidInteractionResponse('Extension interaction response must be JSON serializable.'); }
    if (serialized && Buffer.byteLength(serialized, 'utf8') > 100_000) {
      invalidInteractionResponse('Extension interaction response is too large.');
    }
    const normalized = this.redactJson(validateInteractionResponse(pending.request, response));
    pending.settle(normalized);
    return this.redactJson(cloneSnapshot(run.snapshot));
  }

  stop(runId: string): AgentRunSnapshot {
    const pending = this.runs.get(runId);
    if (pending?.controller.signal.aborted && !pending.settled) {
      return this.redactJson({ ...cloneSnapshot(pending.snapshot), phase: 'stopped' });
    }
    const run = this.requireActive(runId);
    this.hostControlSessions.get(run.snapshot.sessionId)?.next.clear();
    run.controller.abort();
    if (run.queue.clear().ordered.length) this.publishQueue(run);
    this.cancelInteractions(run);
    run.snapshot.retry = undefined;
    for(const tool of run.snapshot.activeTools??[run.snapshot.activeTool])this.dropActiveDisplay(run.snapshot.sessionId,tool);
    run.snapshot.activeTool = undefined;
    if (run.snapshot.activeTools) run.snapshot.activeTools = undefined;
    run.snapshot.extensionRequest = undefined;
    // Report the cancellation acknowledgement without marking replay/state as
    // terminal before durable interrupted-tool accounting has settled.
    return this.redactJson({ ...cloneSnapshot(run.snapshot), phase: 'stopped' });
  }

  private async execute(
    run: ActiveRun,
    request: StartAgentRunRequest,
    provider: AiProvider,
    widgetRevision:number,
    widgetEpoch:AbortSignal,
    customPresentation?: NativeCustomPresentation,
  ): Promise<void> {
    let failure: unknown;
    let failed = false;
    run.snapshot.startedAt = new Date().toISOString();
    this.setPhase(run, 'prompting');
    this.publish(run, 'run.started', { cwd: run.snapshot.cwd, provider: run.snapshot.provider });

    try {
      if (!run.sideChat) await this.renderRunWidgets(run,widgetRevision,widgetEpoch);
      let hasPrompt = true;
      let initial = true;
      let queued: NativeQueuedMessage[] = [];
      while (hasPrompt) {
        if (run.controller.signal.aborted) throw new AgentAbortError();
        const preparedTools = await this.prepareRunTools(run, request);
        run.preparedTools=preparedTools;
        if (run.controller.signal.aborted) throw new AgentAbortError();
        const followUp = queued.some(message => message.kind === 'follow-up' && !message.customType);
        if (initial) {
          const pending = this.hostControlSessions.get(run.snapshot.sessionId);
          if (pending && pending.session === this.sessionManager.get(run.snapshot.sessionId) && pending.cwd === run.snapshot.cwd) await this.persistQueued(run, request, pending.next.clear().ordered);
          await this.persistInitial(run, request, customPresentation);
          initial = false;
        } else {
          await this.persistQueued(run, request, queued);
          const triggering = [...queued].reverse().find(message => message.triggerTurn !== false);
          request = { ...request, trigger: triggering?.customType ? { kind: 'custom', type: triggering.customType } : { kind: 'user' } };
          queued = [];
        }
        await this.executePrompt(run, request, provider, preparedTools, followUp);
        if (run.controller.signal.aborted) throw new AgentAbortError();
        await this.flushQuietCustom(run, request);
        let batch = this.takeNextQueued(run);
        while (batch && batch.items.every(message => message.customType && message.triggerTurn === false)) {
          await this.persistQueued(run, request, batch.items);
          if (run.controller.signal.aborted) throw new AgentAbortError();
          batch = this.takeNextQueued(run);
        }
        if (batch) {
          queued = batch.items;
          this.setPhase(run, 'prompting');
        } else {
          hasPrompt = false;
        }
      }

    } catch (error) {
      failed = true;
      failure = error;
    }
    // Terminal replay is a durable settlement boundary, not a stop acknowledgement.
    // Keep same-session admission closed while owned transports are still closing.
    let cleanupFailed = false;
    try {
      if (run.controller.signal.aborted) await this.mcpHost?.releaseSession(run.snapshot.sessionId);
      else this.mcpHost?.finishPrompt(run.snapshot.sessionId);
    } catch (error) {
      cleanupFailed = true;
      failure = failed && !(failure instanceof AgentAbortError)
        ? new AggregateError([failure, error], 'Agent execution and cleanup failed.') : error;
      failed = true;
    }
    run.componentLifetime?.abort();
    run.snapshot.completedAt = new Date().toISOString();
    run.snapshot.retry = undefined;
    for(const tool of run.snapshot.activeTools??[run.snapshot.activeTool])this.dropActiveDisplay(run.snapshot.sessionId,tool);
    run.snapshot.activeTool = undefined;
    if (run.snapshot.activeTools) run.snapshot.activeTools = undefined;
    run.snapshot.extensionRequest = undefined;
    this.cancelInteractions(run);
    const stopped = !cleanupFailed && (run.controller.signal.aborted || failure instanceof AgentAbortError);
    if (stopped) this.hostControlSessions.get(run.snapshot.sessionId)?.next.clear();
    const phase = stopped ? 'stopped' : failed ? 'failed' : 'completed';
    if (failed && !stopped) run.snapshot.error = this.redactText(failure instanceof Error ? failure.message : String(failure));
    this.setPhase(run, phase);
    this.publish(run, `run.${phase}`, phase === 'failed'
      ? { message: run.snapshot.error } : { completedAt: run.snapshot.completedAt });
    // Notifications are isolated observers, not work extending the run lifetime.
    if (!run.sideChat && phase !== 'stopped') void Promise.resolve().then(() => this.onNotification?.(
      phase === 'completed' ? 'completion' : 'attention', this.redactJson(cloneSnapshot(run.snapshot)),
    )).catch(() => undefined);
  }

  private async executePrompt(
    run: ActiveRun,
    request: StartAgentRunRequest,
    provider: AiProvider,
    preparedTools: PreparedRunTools,
    followUp: boolean,
  ): Promise<void> {
    const registry=run.registry;
    let latestMessageId: string | undefined;
    const liveDisplays=new WeakMap<ActiveToolSnapshot,(stage:'call'|'progress',text:string,sequence?:number)=>Promise<void>>();
    const selectedDefinitions=()=>{
      const owned=this.hostControlSessions.get(run.snapshot.sessionId),definitions=preparedTools.definitions(owned?.tools);
      if(owned){owned.availableTools=preparedTools.availableTools();return definitions.filter(tool=>!owned.tools||owned.tools.has(tool.name));}
      return definitions;
    };
    await runToolLoop({
      sessionManager: this.sessionManager,
      sessionId: run.snapshot.sessionId,
      extensionRegistry: registry,
      toolContext: await this.toolContext(run, provider, request),
      provider: run.snapshot.provider,
      resolveImageProvider: name => this.resolveProvider(name,registry),
      imageAutoResize: (await awaitAgentAdmission(() => Promise.resolve(this.resolveImageOptions?.(run.snapshot.cwd)), run.controller.signal))?.autoResize,
      trigger: request.trigger,
      tools: selectedDefinitions(),
      resolveTools: selectedDefinitions,
      canExecuteInParallel: name => preparedTools.canExecuteInParallel(name),
      executeTool: (name, input, context, signal) => preparedTools.execute(
        name, input, context, signal,
      ),
      getActivatedTools: (name, result) => preparedTools.activatedTools(name, result),
      getToolResultMetadata: (name, result) => preparedTools.resultMetadata(name, result),
      maxToolRounds: request.maxToolRounds,
      signal: run.controller.signal,
      redactText: this.redactText,
      onTurnStart: () => this.setPhase(run, 'prompting'),
      onAssistantResponse: response => {
        if (response.toolCalls?.length || response.stopReason === 'length') this.publish(run, 'message.completed', {
          messageId: latestMessageId, content: response.content, reasoning: response.reasoning,
          model: response.model, usage: response.usage,
          ...(response.stopReason === 'length' ? { stopReason: 'length' } : {}),
        });
      },
      onToolCall: async call => {
        const name=this.redactText(call.name),resolve=this.hostControlOptions.resolveHostControlCwd;
        const callDisplay=this.markdownEnabled&&registry.hasToolRenderer(name,'call');
        const progressDisplay=!run.sideChat&&this.markdownEnabled&&registry.hasToolRenderer(name,'progress');
        const present=resolve&&(callDisplay||progressDisplay);
        const sessionId=run.snapshot.sessionId,cwd=run.snapshot.cwd,source=present?this.sessionManager.get(sessionId):undefined;
        const revision=registry.getMarkdownRevision(),epoch=this.captureSessionExtensionSignal(source);
        const tool:ActiveToolSnapshot = { ...(present?{presentationId:crypto.randomUUID()}:{}),id: call.id, name: call.name, input: structuredClone(call.input), startedAt: new Date().toISOString() };
        if (run.snapshot.activeTool) run.snapshot.activeTools = [...(run.snapshot.activeTools ?? [run.snapshot.activeTool]), tool];
        run.snapshot.activeTool = run.snapshot.activeTools?.[0] ?? tool;
        this.setPhase(run, 'tool');
        this.publish(run, 'tool.started', call);
        if(present && tool.presentationId){
          const signal=AbortSignal.any([run.controller.signal,epoch]);
          const current=()=>!signal.aborted && revision===registry.getMarkdownRevision() && this.registryFor(source)===registry && !this.hostControlsClosed && source?.cwd===cwd && this.sessionManager.get(sessionId)===source
            && (run.snapshot.activeTool===tool||run.snapshot.activeTools?.includes(tool)===true);
          if(!current())return;
          const token=tool.presentationId;
          const render=async(stage:'call'|'progress',text:string,sequence?:number)=>{
            const valid=()=>current()&&(sequence===undefined||tool.progress?.sequence===sequence);
            if(!valid())return;
            const display=await registry.renderToolDisplay(name,stage,this.redactText(tool.id),this.redactText(text),{scope:{sessionId,cwd},signal,authorize:async()=>valid()&&await resolve(cwd)===cwd&&await this.isProjectTrusted(cwd)&&valid()});
            if(display && valid() && display.revision===revision)this.cacheDisplay(source!,token,'',this.redactText(display.text),'call',tool.name,tool.id,sequence);
          };
          if(progressDisplay)liveDisplays.set(tool,render);
          if(callDisplay){let raw:string;try{raw=`${name}(${JSON.stringify(tool.input)})`;}catch{return;}await render('call',raw);}
        }
      },
      onToolProgress: async progress => {
        const tool = run.snapshot.activeTools?.find(tool => tool.id === progress.toolCallId) ?? run.snapshot.activeTool;
        if (!tool || tool.id !== progress.toolCallId || run.controller.signal.aborted) return;
        tool.progress = structuredClone(progress);
        this.publish(run, 'tool.progress', { kind: 'tool', ...progress });
        if(progress.content)await liveDisplays.get(tool)?.('progress',progress.content,progress.sequence);
      },
      onCodemodeProgress: progress => {
        const tool = run.snapshot.activeTool;
        if (!tool || tool.name !== 'codemode' || tool.id !== progress.parentId) return;
        const calls = tool.nestedCalls ?? [];
        const index = calls.findIndex(call => call.id === progress.call.id);
        if (index >= 0) calls[index] = structuredClone(progress.call);
        else if (calls.length < 64) calls.push(structuredClone(progress.call));
        tool.nestedCalls = calls;
        this.publish(run, 'tool.progress', { kind: 'codemode', ...progress });
      },
      onToolUsage: usage => {
        this.onUsage?.(run.snapshot.provider, undefined, { promptTokens: usage.inputTokens ?? 0,
          completionTokens: usage.outputTokens ?? 0, totalTokens: usage.totalTokens ?? 0,
          cacheReadTokens: usage.cacheReadTokens, cacheWriteTokens: usage.cacheWriteTokens, costUsd: usage.costUsd });
      },
      onToolResult: async (result,messageId) => {
        await this.admitMarkdown(run,messageId,result.content,'tool',result.call.name,result.call.id);
        for(const tool of run.snapshot.activeTools??[run.snapshot.activeTool])if(tool?.id===result.call.id)this.dropActiveDisplay(run.snapshot.sessionId,tool);
        if (run.snapshot.activeTools) {
          run.snapshot.activeTools = run.snapshot.activeTools.filter(tool => tool.id !== result.call.id);
          run.snapshot.activeTool = run.snapshot.activeTools[0];
          if (!run.snapshot.activeTools.length) run.snapshot.activeTools = undefined;
        } else if (run.snapshot.activeTool?.id === result.call.id) run.snapshot.activeTool = undefined;
        this.publish(run, result.isError ? 'tool.failed' : 'tool.completed', result);
      },
      onUsage: response => {
        if (!response.usage) return;
        const costUsd = this.onUsage?.(response.provider ?? run.snapshot.provider, response.model ?? request.model, response.usage);
        if (costUsd !== undefined) response.usage.costUsd = costUsd;
      },
      onContinuationDisplay:this.captureCustomDisplay(run.snapshot.sessionId,run.controller.signal),
      onFinalResponse: async (content, response, messageId) => {
        if (response.stopReason === 'length') return; // Already checkpointed before possible recovery.
        await this.admitMarkdown(run,messageId,content,'assistant');
        this.publish(run, 'message.completed', {
          messageId: latestMessageId,
          content,
          reasoning: response.reasoning,
          model: response.model,
          usage: response.usage,
          ...(response.stopReason === 'length' ? { stopReason: 'length' } : {}),
        });
      },
      streamTurn: async (messages, definitions, round, recovery) => {
        // Initial/queued prompts already own their batch. Only a new post-tool
        // turn admits steering; retries/recovery never consume another batch.
        if (round > 0 && !recovery) await this.flushSteering(run, request);
        const currentMessages = this.effectiveMessages(run.snapshot.sessionId);
        const session = this.sessionManager.get(run.snapshot.sessionId);
        if (!session) throw new Error('Session introuvable.');
        const selected=this.hostControlSessions.get(run.snapshot.sessionId)?.model;
        const resolveSelection=this.hostControlOptions.resolveHostSelection;
        const selection=resolveSelection?await awaitAgentAdmission(()=>resolveSelection(session,run.controller.signal,selected??{provider:run.snapshot.provider,model:request.model}),run.controller.signal):undefined;
        const selectedName=selected?.provider??run.snapshot.provider,selectedModel=selected?.model??request.model;
        const selectedProvider=selected?await awaitAgentAdmission(async()=>await this.resolveProvider(selectedName,registry)??registry.getVirtualProvider(selectedName),run.controller.signal):provider;
        if(!selectedProvider)throw new Error('Selected provider unavailable.');
        const level = this.resolveThinking(session, request.thinking);
        const thinking = selection ? level : level === 'max' ? 'xhigh' : level;
        let messageId = '';
        let content = '';
        let reasoning = '';
        let providerModel: string | undefined, physicalProvider = selectedName;
        const contextBudget = captureManagerProviderBudget(this.sessionManager);
        const response = await streamProviderTurn({
          provider:selectedProvider,
          providerName:selectedName,
          model:selectedModel,
          blockImages: (await awaitAgentAdmission(() => Promise.resolve(this.resolveImageOptions?.(run.snapshot.cwd)), run.controller.signal))?.blockImages,
          sessionId: run.snapshot.sessionId,
          sessionManager: this.sessionManager,
          messages: currentMessages.length ? currentMessages : messages,
          contextBudget,
          tools: selection?.supportsTools===false?[]:definitions,
          systemPrompt: request.systemPrompt,
          thinking,
          thinkingBudgets: request.thinkingBudgets,
          cacheWarming: request.cacheWarming,
          resolveProvider: name => this.resolveProvider(name,registry),
          routeReason: recovery ? 'retry' : currentMessages.at(-1)?.role === 'user' ? 'user' : 'continuation',
          signal: run.controller.signal,
          extensionRegistry: registry,
          maxRetries: request.maxRetries ?? 2,
          retryDelayMs: 500,
          retryMaxDelayMs: 5_000,
          redactText: this.redactText,
          redactJson: this.redactJson,
          createTextRedactor: this.createTextRedactor,
          enrollProviderCredential: this.enrollProviderCredential,
          authorizeProviderTransport: async () => (await this.resolveProvider(selectedName,registry) ?? registry.getVirtualProvider(selectedName)) === selectedProvider
            && await this.isProjectTrusted(request.cwd) && (!run.sideChat || await run.sideChat.authorize()),
          onStart: (providerName, model) => {
            physicalProvider = providerName; providerModel = model;
            this.setPhase(run, 'streaming');
            run.snapshot.retry = undefined;
            run.snapshot.error = undefined;
            messageId = `stream:${run.snapshot.id}:${crypto.randomUUID()}`;
            latestMessageId = messageId;
            run.snapshot.partialMessage = { id: messageId, content: '' };
            // Announce already persisted input, not a released queue item or another delivery on retry.
            this.publish(run, 'message.start', { attempt: 1, model, messageId, ...(followUp ? { followUp: true } : {}) });
            followUp = false;
          },
          onTextDelta: delta => {
            content += delta;
            run.snapshot.partialMessage = { id: messageId, content, ...(reasoning ? { reasoning } : {}) };
            this.publish(run, 'message.delta', { content: delta, messageId });
          },
          onReasoningDelta: delta => {
            reasoning += delta;
            run.snapshot.partialMessage = { id: messageId, content, reasoning };
            this.publish(run, 'reasoning.delta', { content: delta, messageId });
          },
          onCacheWarmUsage: (usage, provider, model) => {
            const cost = this.onUsage?.(provider, model, { promptTokens: usage.inputTokens ?? 0,
              completionTokens: usage.outputTokens ?? 0, totalTokens: usage.totalTokens ?? 0,
              cacheReadTokens: usage.cacheReadTokens, cacheWriteTokens: usage.cacheWriteTokens, costUsd: usage.costUsd });
            if (cost !== undefined) usage.costUsd = cost;
          },
          onProviderEvent: event => {
            if (event.type === 'tool_call') this.publish(run, 'tool.progress', event.data);
          },
          onRetryStart: ({ attempt, maxAttempts, delayMs, error }) => {
            run.snapshot.partialMessage = undefined;
            run.snapshot.retry = {
              attempt,
              max: maxAttempts,
              delayMs,
              message: this.redactText(error instanceof Error ? error.message : String(error)),
              scheduledAt: new Date().toISOString(),
            };
            this.publish(run, 'retry.scheduled', run.snapshot.retry);
          },
          onError: async error => {
            const partial = run.snapshot.partialMessage;
            // Failed visible output is durable evidence, not a successful final
            // response. Never invent usage or publish cancelled/late results.
            if (!run.controller.signal.aborted && partial && (partial.content || partial.reasoning)) {
              await this.sessionManager.addMessage(run.snapshot.sessionId, {
                role: 'assistant', content: partial.content,
                blocks: [
                  ...(partial.reasoning ? [{ type: 'reasoning' as const, text: partial.reasoning }] : []),
                  ...(partial.content ? [{ type: 'text' as const, text: partial.content }] : []),
                ],
                provider: physicalProvider, model: providerModel,
                metadata: { outputError: this.redactText(error instanceof Error ? error.message : String(error)).slice(0, 4_000) },
              }, { skipAutoCompaction: true });
            }
            run.snapshot.partialMessage = undefined;
          },
        });
        // The shared loop publishes authoritative checkpoints after output hooks.
        run.snapshot.partialMessage = undefined;
        run.snapshot.retry = undefined;
        // The loop's admitted provider is only a fallback for ordinary turns; an owned
        // selection must retain this turn's physical identity for persistence/accounting.
        return selected?{...response,provider:response.provider??physicalProvider,model:response.model??providerModel??selectedModel}:response;
      },
    });
  }

  private async flushQuietCustom(run: ActiveRun, request: StartAgentRunRequest): Promise<void> {
    const snapshot = run.queue.snapshot();
    if (![...snapshot.steering, ...snapshot.followUp].some(message => message.customType && message.triggerTurn === false)) return;
    const ordered = run.queue.clear().ordered;
    const quiet = ordered.filter(message => message.customType && message.triggerTurn === false);
    for (const message of ordered) if (!quiet.includes(message)) run.queue.enqueue(message.kind, message);
    this.publishQueue(run);
    await this.persistQueued(run, request, quiet);
  }

  private async flushSteering(run: ActiveRun, request: StartAgentRunRequest): Promise<void> {
    await this.flushQuietCustom(run, request);
    await this.persistQueued(run, request, this.takeQueued(run, 'steer'));
  }

  private async persistInitial(run: ActiveRun, request: StartAgentRunRequest, customPresentation?: NativeCustomPresentation): Promise<void> {
    const display=request.trigger?.kind==='custom'?this.captureCustomDisplay(run.snapshot.sessionId,run.controller.signal):undefined;
    const prepared = await this.prepareUserImages(run, request, request.input, request.blocks);
    if (request.trigger?.kind === 'custom') {
      const entry=await this.sessionManager.appendCustomMessage(run.snapshot.sessionId, request.trigger.type, prepared.content,
        { ...customPresentation, ...(prepared.blocks ? { blocks: ownMessageBlocks(prepared.blocks) } : {}) }, { signal: run.controller.signal });
      if(entry?.display)await display?.(entry);
      return;
    }
    await this.sessionManager.addMessage(run.snapshot.sessionId, {
      role: 'user',
      content: prepared.content,
      blocks: prepared.blocks?.length ? prepared.blocks : [{ type: 'text', text: prepared.content }],
      agentId: request.agentId ?? run.snapshot.id,
      metadata: { queueKind: 'initial' },
    }, { signal: run.controller.signal });
  }

  private async persistQueued(
    run: ActiveRun,
    request: StartAgentRunRequest,
    queued: NativeQueuedMessage[],
  ): Promise<void> {
    for (const message of queued) {
      const display=message.customType?this.captureCustomDisplay(run.snapshot.sessionId,run.controller.signal):undefined;
      const prepared = await this.prepareUserImages(run, request, message.content, message.blocks);
      if (message.customType) {
        const entry=await this.sessionManager.appendCustomMessage(run.snapshot.sessionId, message.customType, prepared.content,
          { ...message.customPresentation, ...(prepared.blocks ? { blocks: ownMessageBlocks(prepared.blocks) } : {}) }, { signal: run.controller.signal });
        if(entry?.display)await display?.(entry);
        continue;
      }
      await this.sessionManager.addMessage(run.snapshot.sessionId, {
        role: 'user',
        content: prepared.content,
        blocks: prepared.blocks?.length ? prepared.blocks : [{ type: 'text', text: prepared.content }],
        agentId: request.agentId ?? run.snapshot.id,
        metadata: { queueKind: message.kind },
      }, { signal: run.controller.signal });
    }
  }

  private async prepareUserImages(run: ActiveRun, request: StartAgentRunRequest, content: string, blocks?: MessageContentBlock[]) {
    return this.prepareSessionImages(run.snapshot.sessionId,run.snapshot.cwd,run.snapshot.provider,request.model,content,blocks,run.controller.signal,run.registry);
  }

  private async prepareSessionImages(sessionId:string,cwd:string,initialProvider:string,initialModel:string|undefined,content:string,blocks:MessageContentBlock[]|undefined,signal:AbortSignal,registry:ExtensionRegistry) {
    if (!blocks?.some(block => block.type === 'image')) return { content, blocks };
    const selected=this.hostControlSessions.get(sessionId)?.model,name=selected?.provider??initialProvider;
    const provider = await awaitAgentAdmission(async () => await this.resolveProvider(name,registry)
      ?? registry.getVirtualProvider(name), signal);
    const model = selected?.model??initialModel ?? provider?.getConfiguredModel();
    if (!provider) return { content, blocks };
    const routed = registry.virtualModels.get(name, model)
      ? await resolveRoutedImageTarget(this.sessionManager, sessionId, registry.virtualModels,
        name => this.resolveProvider(name,registry), signal) : undefined;
    const options = await awaitAgentAdmission(() => Promise.resolve(this.resolveImageOptions?.(cwd)), signal);
    return prepareMessageImages(routed?.provider ?? provider, routed?.model ?? model, content, blocks, 'prompt', options, signal);
  }

  private takeQueued(run: ActiveRun, kind: AgentMessageQueueKind): NativeQueuedMessage[] {
    if (run.resolveQueueMode) run.queue.setMode(kind, run.resolveQueueMode(kind));
    const queued = run.queue.take(kind);
    if (queued.length) this.publishQueue(run);
    return queued;
  }

  private takeNextQueued(run: ActiveRun): AgentMessageQueueBatch<NativeQueuedMessage> | undefined {
    if (run.resolveQueueMode) {
      run.queue.setMode('steer', run.resolveQueueMode('steer'));
      run.queue.setMode('follow-up', run.resolveQueueMode('follow-up'));
    }
    const queued = run.queue.takeNext();
    if (queued) this.publishQueue(run);
    return queued;
  }

  private publishQueue(run: ActiveRun): void {
    const queued = run.queue.snapshot();
    const visible = (items: NativeQueuedMessage[]) => items.flatMap(({customPresentation, ...message}) =>
      customPresentation?.display === false ? [] : [message]);
    run.snapshot.steerQueue = visible(queued.steering);
    run.snapshot.followUpQueue = visible(queued.followUp);
    this.publish(run, 'queue.updated', {
      steer: run.snapshot.steerQueue,
      followUp: run.snapshot.followUpQueue,
    });
  }

  private effectiveMessages(sessionId: string): Message[] {
    return this.sessionManager.getEffectiveContext(sessionId)
      .filter(entry => entry.type === 'message')
      .map(entry => ({
        id: entry.id,
        role: entry.role,
        content: entry.content,
        timestamp: new Date(entry.timestamp),
        blocks: entry.blocks,
        toolCalls: entry.toolCalls,
        toolCallId: entry.toolCallId,
        name: entry.name,
        isError: entry.isError,
        provider: entry.provider,
        model: entry.model,
        ...(entry.api ? { api: entry.api } : {}),
        usage: entry.usage,
        durationMs: entry.durationMs,
        parentMessageId: entry.parentMessageId,
        agentId: entry.agentId,
        metadata: entry.metadata,
      }));
  }

  /** Return declarations currently active for a session, including branch-restored search matches. */
  getTools(
    preset: Session['toolPreset'],
    allowedTools?: string[],
    allowedExtensions?: string[],
    sessionId?: string,
  ): ReturnType<ExtensionRegistry['getTools']> {
    const prepared = sessionId ? this.mcpHost?.getPreparedTools(sessionId, preset) : undefined;
    return this.createToolLoadout(
      sessionId,
      { preset, allowedTools, allowedExtensions },
      prepared,
    ).getTools();
  }

  private createToolLoadout(
    sessionId: string | undefined,
    selection: {
      preset?: Session['toolPreset'];
      allowedTools?: string[];
      excludedTools?: string[];
      allowedExtensions?: string[];
      codemode?: CodemodeSettings;
    },
    mcp?: PreparedMcpTools,
    initialLoadedTools?: Iterable<string>,
    projectCwd = sessionId ? this.sessionManager.get(sessionId)?.cwd : undefined,
    registry = this.registryFor(sessionId ? this.sessionManager.get(sessionId) : undefined),
  ) {
    const loaded = initialLoadedTools ?? (sessionId
      ? collectToolSearchLoadedNames(this.sessionManager.getEffectiveContext(sessionId))
      : []);
    const session = sessionId ? this.sessionManager.get(sessionId) : undefined;
    const side = session ? readSideChat(session) : undefined;
    const staticTools = () => {
      const tools = registry.getTools({ projectCwd });
      if (side === undefined) return tools;
      const allowed = new Set(side && this.authorizeSideChat
        ? selectSideChatTools(registry, tools.map(tool => tool.name), side.tools, projectCwd) : []);
      return tools.filter(tool => allowed.has(tool.name));
    };
    return createAgentToolLoadout({
      staticTools: staticTools(),
      currentStaticTools: staticTools,
      codemode: side === undefined ? selection.codemode : { enabled: false },
      redactText: this.redactText,
      selection,
      initialLoadedTools: loaded,
      dynamicSource: mcp && side === undefined ? {
        directTools: mcp.tools,
        hasPotentialSearchableTools: mcp.hasPotentialDiscoverableTools ?? false,
        currentSearchableTools: () => mcp.currentDiscoverableTools?.() ?? mcp.discoverableTools ?? [],
        waitForSearchableTools: signal => mcp.waitForDiscoverableTools?.(signal)
          ?? Promise.resolve(mcp.discoverableTools ?? []),
        has: name => mcp.has(name),
      } : undefined,
    });
  }

  private async prepareRunTools(
    run: ActiveRun,
    request: StartAgentRunRequest,
  ): Promise<PreparedRunTools> {
    let mcp: PreparedMcpTools | undefined;
    if (!run.sideChat && this.mcpHost && request.toolPreset !== 'chat-only' && request.allowedTools?.length !== 0) {
      mcp = await this.mcpHost.prepareForPrompt({
        sessionId: run.snapshot.sessionId,
        cwd: run.snapshot.cwd,
        preset: request.toolPreset,
        signal: run.controller.signal,
        ...(run.registry!==this.extensionRegistry?{registeredServers:run.registry.mcpServers}:{}),
      });
    }
    const session = this.sessionManager.get(run.snapshot.sessionId);
    const loadedTools = collectToolSearchLoadedNames(
      await this.sessionManager.getRawEntries(run.snapshot.sessionId),
      session?.activeLeafId,
    );
    const loadout = this.createToolLoadout(run.snapshot.sessionId, {
      preset: request.toolPreset,
      allowedTools: request.allowedTools,
      excludedTools: request.excludedTools,
      allowedExtensions: request.allowedExtensions,
      codemode: request.codemode,
    }, mcp, loadedTools, run.snapshot.cwd,run.registry);
    const execute: PreparedRunTools['execute'] = async (name, input, context, signal) => {
        if (run.sideChat && (!await run.sideChat.authorize() || signal?.aborted
          || !selectSideChatTools(run.registry, [name], run.sideChat.tools, run.snapshot.cwd).includes(name)
          || !loadout.getTools().some(tool => tool.name === name))) throw new Error('Side chat tool is not authorized.');
        if (loadout.isCodemode(name)) {
          return run.registry.executeHostedTool(name, input, context,
            (hostInput, hostContext, hostSignal) => loadout.executeCodemode(hostInput, hostContext, execute, hostSignal), signal);
        }
        if (loadout.isToolSearch(name)) {
          return run.registry.executeHostedTool(
            name,
            input,
            context,
            (hostInput, hostContext, hostSignal) => loadout.executeToolSearch(
              hostInput, hostContext, hostSignal,
            ),
            signal,
          );
        }
        if (mcp && loadout.isDynamicTool(name)) {
          return run.registry.executeHostedTool(
            name,
            input,
            context,
            (hostInput, hostContext, hostSignal) => mcp!.execute(
              name, hostInput, hostContext, hostSignal,
            ),
            signal,
          );
        }
        return run.registry.executeTool(name, input, context, signal);
    };
    return {
      definitions: selected => {if(selected)loadout.activateTools(selected);return toChatToolDefinitions(loadout.getTools());},
      availableTools: () => loadout.getAvailableTools().map(tool=>tool.name),
      toolCatalogue: () => ({admitted:loadout.getAvailableTools(), declared:loadout.getTools(false).map(tool=>tool.name)}),
      canExecuteInParallel: name => !loadout.isDynamicTool(name) && run.registry.getTools({ projectCwd: run.snapshot.cwd })
        .some(tool => tool.name.toLowerCase() === name.toLowerCase() && tool.readOnly === true),
      execute,
      resultMetadata: (name, result) => loadout.resultMetadata(name, result),
      activatedTools: (name, result) => loadout.activatedTools(name, result),
    };
  }

  private async toolContext(
    run: ActiveRun,
    provider: AiProvider,
    request: StartAgentRunRequest,
  ): Promise<ExtensionRuntimeContext> {
    const interactionEpoch = this.interactionEpoch;
    if (this.componentHost || this.hostControlOptions.resolveHostControlRequest) run.componentLifetime ??= new AbortController();
    const bindControl = this.hostControlOptions.resolveHostControlRequest
      ? this.captureHostControl(AbortSignal.any([run.controller.signal, run.componentLifetime!.signal])) : undefined;
    return {
      sessionManager: this.sessionManager,
      currentSessionId: run.snapshot.sessionId,
      provider,
      providerName: run.snapshot.provider,
      specializedProviders: this.specializedProviders ? () => run.controller.signal.aborted || run.settled
        ? new Map() : this.specializedProviders!() : undefined,
      toolPreset: request.toolPreset,
      allowedSkills: request.allowedSkills ? [...request.allowedSkills] : undefined,
      cwd: run.snapshot.cwd,
      workspaceId: run.snapshot.workspaceId,
      projectTrusted: await this.isProjectTrusted(run.snapshot.cwd),
      isProjectTrusted: cwd => this.isProjectTrusted(cwd),
      notify: (message, level = 'info') => this.publish(run, 'notice', { message, level }),
      ...(!run.sideChat ? { requestInteraction: (request: ExtensionInteractionRequest) => this.requestInteraction(run, request, interactionEpoch) } : {}),
      ...(bindControl && !run.sideChat ? { hostControl: bindControl(run.snapshot.sessionId) } : {}),
      ...(this.componentHost && !run.sideChat ? { requestTerminalComponent: this.componentHost.bind(run.snapshot.sessionId, AbortSignal.any([run.controller.signal, run.componentLifetime!.signal])) } : {}),
    };
  }

  private requestInteraction(
    run: ActiveRun,
    request: ExtensionInteractionRequest,
    epoch = this.interactionEpoch,
  ): ExtensionInteractionHandle {
    const id = crypto.randomUUID();
    if (epoch !== this.interactionEpoch || run.controller.signal.aborted || request.signal?.aborted
      || run.settled || ['completed', 'failed', 'stopped'].includes(run.snapshot.phase)) {
      return interactionHandle(id, Promise.resolve({ cancelled: true }), () => false, () => false);
    }
    const timeoutMs = interactionTimeout(request.timeoutMs);
    const snapshot: ExtensionInteractionSnapshot = {
      ...interactionRequest(request, this.redactText), id, createdAt: new Date().toISOString(),
    };
    assertInteractionCapacity<ExtensionInteractionSnapshot | import('./events.js').TerminalComponentSnapshot>(
      [...(run.snapshot.extensionRequests ?? []), ...(this.componentHost?.snapshots(run.snapshot.sessionId) ?? [])], snapshot);
    let resolve!: (response: ExtensionInteractionResponse) => void;
    const response = new Promise<ExtensionInteractionResponse>(done => { resolve = done; });
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const signal = AbortSignal.any(request.signal ? [run.controller.signal, request.signal] : [run.controller.signal]);
    const settle = (value: ExtensionInteractionResponse): boolean => {
      if (settled) return false;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      this.interactions.delete(id);
      run.snapshot.extensionRequests = (run.snapshot.extensionRequests ?? []).filter(item => item.id !== id);
      run.snapshot.extensionRequest = run.snapshot.extensionRequests[0];
      try { this.publishInteraction(run, { action: 'resolved', requestId: id, cancelled: value.cancelled }); }
      finally { resolve(value); }
      return true;
    };
    const abort = (): void => { settle({ cancelled: true }); };
    const pending: PendingInteraction = {
      runId: run.snapshot.id, sessionId: run.snapshot.sessionId, request: snapshot, settle,
    };
    this.interactions.set(id, pending);
    run.snapshot.extensionRequests = [...(run.snapshot.extensionRequests ?? []), snapshot];
    run.snapshot.extensionRequest = run.snapshot.extensionRequests[0];
    signal.addEventListener('abort', abort, { once: true });
    if (timeoutMs !== undefined) timer = setTimeout(abort, timeoutMs);
    const handle = interactionHandle(id, response, replacement => {
      if (settled || epoch !== this.interactionEpoch) return false;
      const next: ExtensionInteractionSnapshot = {
        ...interactionRequest(replacement, this.redactText), id, createdAt: snapshot.createdAt,
      };
      assertInteractionCapacity<ExtensionInteractionSnapshot | import('./events.js').TerminalComponentSnapshot>(
        [...(run.snapshot.extensionRequests ?? []), ...(this.componentHost?.snapshots(run.snapshot.sessionId) ?? [])], next, id);
      pending.request = next;
      run.snapshot.extensionRequests = (run.snapshot.extensionRequests ?? []).map(item => item.id === id ? next : item);
      run.snapshot.extensionRequest = run.snapshot.extensionRequests[0];
      this.publishInteraction(run, { action: 'request', request: next });
      return true;
    }, () => settle({ cancelled: true }));
    // Install settlement authority before publishing: even synchronous transport responses are safe.
    this.publishInteraction(run, { action: 'request', request: snapshot });
    if (!settled) void Promise.resolve(this.onNotification?.(
      'attention', this.redactJson(cloneSnapshot(run.snapshot)),
    )).catch(() => undefined);
    return handle;
  }

  private publishInteraction(run: ActiveRun, data: unknown): void {
    try { this.publish(run, 'extension.ui', structuredClone(data)); }
    finally {
      // A synchronous subscriber may resolve another request while this event is being delivered.
      run.snapshot.lastSequence = this.journal.lastSequence(run.snapshot.sessionId);
    }
  }

  private cancelInteractions(run: ActiveRun): void {
    for (const pending of [...this.interactions.values()]) {
      if (pending.runId === run.snapshot.id) pending.settle({ cancelled: true });
    }
  }

  private setPhase(run: ActiveRun, phase: AgentPhase): void {
    run.snapshot.phase = phase;
    this.publish(run, 'run.phase', { phase });
  }

  private publish<T>(run: ActiveRun, type: Parameters<AgentEventJournal['publish']>[1], data: T): void {
    const event = this.journal.publish(
      run.snapshot.sessionId,
      type,
      this.redactJson(data),
      run.snapshot.id,
    );
    run.snapshot.lastSequence = event.sequence;
  }

  private requireActive(runId: string): ActiveRun {
    const run = this.runs.get(runId);
    if (!run) throw new Error('Exécution introuvable.');
    if (run.controller.signal.aborted || ['completed', 'failed', 'stopped'].includes(run.snapshot.phase)) {
      throw new Error('Cette exécution est terminée.');
    }
    return run;
  }
}
