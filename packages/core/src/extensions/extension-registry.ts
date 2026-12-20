import { ExtensionOAuthProviders, type ExtensionOAuthHost, type ExtensionOAuthProvider, type ExtensionOAuthProviderHandle } from './oauth-provider.js';
import { ExtensionMarkdownRenderers, type ExtensionToolDisplayStage, type ExtensionToolRenderer, type ExtensionCustomMessageRenderer, type ExtensionMarkdownRenderer, type ExtensionMarkdownHost, type ExtensionMarkdownDisplay } from './markdown-renderer.js';
import { normalizeExtensionShortcut, type ExtensionShortcut } from './shortcuts.js';
import { copyExtensionInput, type ExtensionInputEvent, type ExtensionInputPatch } from './input-hooks.js';
import { copyShellReplacement, type ExtensionShellEvent } from './shell-hooks.js';
import type { ShellCommandReplacement } from '../tools/shell-command-runtime.js';
import type { ShellOutputRetention } from '../tools/process-execution.js';
import { AgentAbortError } from '../agent/agent-errors.js';
import { bindExtensionHostControl, type ExtensionHostControl } from './host-control.js';
import type { TerminalComponentRequester, WebPanelRequester } from './terminal-component.js';
import { isAbsolute } from 'node:path';
import { webComponentOwners } from './web-component-asset.js';
import type { AiProvider, ChatOptions, ChatResponse } from '../providers/index.js';
import { streamProviderTurn } from '../agent/provider-turn.js';
import type { BeforeSpecializedModel, SpecializedModelType, SpecializedModelRequest, SpecializedProviderSource } from '../providers/specialized-models.js';
import { ProviderFactory } from '../providers/index.js';
import { withExtensionProviderTransport, copyProviderHeaders, copyProviderPayload, freezeProviderJson, type ExtensionProviderRequestEvent, type ExtensionProviderRequestPatch, type ExtensionProviderHeadersEvent, type ExtensionProviderHeadersPatch } from './provider-transport-hooks.js';
import { VirtualModelRegistry, VirtualSelectionProvider, type VirtualModelDefinition } from '../providers/virtual-models.js';
import type { CacheWarmer, CacheWarmingDecision } from '../providers/cache-warmer.js';
import { RegisteredMcpServers, type ExtensionMcpSource } from '../mcp/registered-servers.js';
import type { McpServerRuntimeConfig } from '../mcp/config-inventory.js';
import { AI_HARNESS_EXTENSION_API_VERSION } from '../public-api-version.js';
import type { CodemodeProgress, Message, MessageContentBlock, ProviderConfig, Session, TokenUsage } from '../types/index.js';
import { SessionManager, readPreparedCompactionSummary, type SessionCompactionEvent, type SessionCompactionPreparation } from '../sessions/session-manager.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import { copyNavigationLabel, copySessionBranchEvent } from '../sessions/session-branch-admission.js';
import type { SessionBranchEvent, SessionNavigationLabel } from '../sessions/session-branch-admission.js';
import type { BranchSummaryEvent, BranchSummaryInstructions, BranchSummaryOutput } from '../sessions/branch-summarization.js';
import { copyBranchSummaryEvent, copyBranchSummaryOverride } from '../sessions/session-branch-summary.js';
import type { AgentToolExposure, AgentToolNamespace } from '../tools/tool-selection.js';
import type { ToolProgressInput } from '../agent/tool-progress.js';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copyExecutionHookPatch, copyExtensionResult, isExecutionHook, type AgentRunTrigger, type ExtensionCustomTrigger, type ExecutionHookName } from './execution-hooks.js';
export type { AgentRunTrigger, ExtensionCustomTrigger } from './execution-hooks.js';
import { EventEmitter, type EventHandler, type EventMap, type SessionLifecycleEvent } from '../utils/event-emitter.js';

import { validateExtensionOption, type ExtensionOption, type ExtensionOptionDescriptor, type ExtensionOptionValue } from './startup-options.js';
export type { ExtensionOption, ExtensionOptionDescriptor, ExtensionOptionValue } from './startup-options.js';

const directChatAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted')!.get!;

/** Explicit native authority for direct/summary model calls, never inferred from ChatOptions. */
export interface ExtensionDirectChatHost {
  sessionManager: SessionManager;
  /** Exact native selection key for virtual lookup, not a wire transport identity. */
  selectionProvider?: string;
  authorize(): boolean | Promise<boolean>;
  enroll?(value: string): void;
}

export type ExtensionLogLevel = 'info' | 'success' | 'warning' | 'error';

export type ExtensionInteractionKind = 'confirm' | 'input' | 'select' | 'editor' | 'custom';

export interface ExtensionInteractionOption {
  value: string;
  label: string;
  description?: string;
}

export interface ExtensionInteractionField {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'checkbox';
  required?: boolean;
  placeholder?: string;
  options?: ExtensionInteractionOption[];
}

/** Declarative interaction contract. It intentionally has no HTML or executable client payload. */
export interface ExtensionInteractionRequest {
  kind: ExtensionInteractionKind;
  title: string;
  message?: string;
  placeholder?: string;
  options?: ExtensionInteractionOption[];
  fields?: ExtensionInteractionField[];
  output?: string;
  ansi?: boolean;
  /** Optional classification for a physical terminal waiting on this dialog. */
  blockedKind?: 'permission' | 'question' | 'auth';
  /** Optional host-side timeout for dialog interactions, in milliseconds. */
  timeoutMs?: number;
  /** Optional cancellation signal; never serialized to clients. */
  signal?: AbortSignal;
}

export interface ExtensionInteractionResponse {
  cancelled: boolean;
  value?: unknown;
}

/** Full replacement of display/schema only; cancellation and deadline remain attached to the original request. */
export type ExtensionInteractionUpdate = Omit<ExtensionInteractionRequest, 'signal' | 'timeoutMs'>;

/** Optional on adapters; detached hosts issue these capabilities, never accept caller-owned IDs. */
export interface ExtensionInteractionControls {
  readonly id: string;
  update(request: ExtensionInteractionUpdate): boolean;
  close(): boolean;
}

export type ExtensionInteractionPromise = Promise<ExtensionInteractionResponse> & Partial<ExtensionInteractionControls>;
export type ExtensionInteractionHandle = Promise<ExtensionInteractionResponse> & ExtensionInteractionControls;

/** Optional adapter-owned plain-text UI; absence means these methods are unavailable. */
export interface ExtensionRuntimeUI {
  readonly mode: 'rpc';
  readonly capabilities: {
    readonly dialogs: readonly ['select', 'confirm', 'input', 'editor'];
    readonly presentation: readonly ['setStatus', 'setWidget', 'setTitle', 'setEditorText'];
    readonly custom: false;
    readonly terminal: false;
  };
  setStatus(key: string, text?: string): void;
  setWidget(key: string, lines?: readonly string[]): void;
  setTitle(text?: string): void;
  setEditorText(text?: string): void;
}

export interface ExtensionRuntimeContext {
  sessionManager: SessionManager;
  currentSessionId?: string;
  provider?: AiProvider;
  providerName?: string;
  toolPreset?: Session['toolPreset'];
  /** Optional profile restrictions inherited by child-agent tools. */
  allowedSkills?: string[];
  /** Explicit canonical workspace context for server-hosted tools. */
  cwd?: string;
  workspaceId?: string;
  projectTrusted?: boolean;
  /** Host-owned fresh authorization for native mutations; boolean remains the legacy fallback. */
  isProjectTrusted?(cwd: string): boolean | Promise<boolean>;
  notify(message: string, level?: ExtensionLogLevel): void;
  /** Host correlation/sink installed by the shared tool loop, never by guest source. */
  toolCallId?: string;
  onCodemodeProgress?(progress: CodemodeProgress): void;
  /** Bounded display-only snapshots. Await to apply downstream backpressure. */
  onProgress?(progress: ToolProgressInput): Promise<void>;
  /** Host-authorized, cancellation-bound nested tools. No model/guest-supplied authority. */
  executeTool?(name: string, input: unknown): Promise<ExtensionToolResult>;
  beforeSpecializedModel?: BeforeSpecializedModel;
  /** Explicit live auxiliary model authority; never supplied by guest/model input. */
  specializedProviders?: SpecializedProviderSource;
  /** Optional raw subprocess output sink; awaiting it applies downstream backpressure. */
  onProcessOutput?(chunk: string): void | Promise<void>;
  /** Host-owned path where the same complete subprocess stream is retained. */
  processOutputPath?: string;
  requestInteraction?(request: ExtensionInteractionRequest): ExtensionInteractionPromise;
  /** Optional native executable UI host, never a serialized factory or browser code payload. */
  requestTerminalComponent?: TerminalComponentRequester;
  /** Present for an installed command in a Web host. Open a session-owned, nonblocking panel. */
  openWebPanel?: WebPanelRequester;
  /** Optional session-scoped host message/run admission, never a raw runtime or process controller. */
  hostControl?: ExtensionHostControl;
  /** RPC presentation intents only; never terminal control sequences or input execution. */
  ui?: ExtensionRuntimeUI;
}

export interface ExtensionCommandView {
  /** Set the initiating view's transient title, not the durable session name. */
  setTitle(text:string):void;
}
export interface ExtensionCommand {
  description: string;
  usage?: string;
  /** Web argument completion: text after the slash command, with an argument-relative UTF-16 cursor. Return an insertion, not a command or draft replacement. */
  completeArgument?: ExtensionDraftCompleter;
  /** Optional request-local draft intent sink. No readback, dispatch or submission. */
  handler(args: string, context: ExtensionRuntimeContext, setDraftText?: (text: string) => void, view?:Readonly<ExtensionCommandView>, pasteToEditor?: (text:string)=>void): void | string | Promise<void | string>;
}

const toolAdmissions = new WeakMap<ExtensionRuntimeContext, () => void>();
/** Internal host binding, deliberately not a transformable context field or root export. */
export function bindHostToolAdmission(context: ExtensionRuntimeContext, validate: () => void): void {
  toolAdmissions.set(context, validate);
}

export interface ExtensionToolResult<TDetails = unknown> {
  content: string;
  /** Additive bounded JSON result, also supplied to text-only models as JSON text. */
  structuredContent?: unknown;
  blocks?: Array<Extract<MessageContentBlock, { type: 'text' | 'image' }>>;
  details?: TDetails;
  /** Normalized plugin-editable tool accounting; independent from details.usage. */
  usage?: TokenUsage;
  isError?: boolean;
}

export interface ExtensionTool<TInput = Record<string, unknown>, TDetails = unknown> {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
  /** Direct by default; codemode/deferred tools are loaded through tool_search. */
  exposure?: AgentToolExposure;
  /** Optional metadata used by deferred ranking and future nested runtimes. */
  namespace?: AgentToolNamespace;
  /** Trusted registration opt-in to bounded parallel batches; omitted means serial. */
  readOnly?: boolean;
  execute(
    input: TInput,
    context: ExtensionRuntimeContext,
    signal?: AbortSignal,
  ): ExtensionToolResult<TDetails> | Promise<ExtensionToolResult<TDetails>>;
}

export interface ExtensionProvider {
  defaultConfig?: Omit<ProviderConfig, 'type'>;
  /** Explicit registry-local replacement; never changes the global builtin factory. */
  overlay?: true;
  create(config: ProviderConfig, original?: AiProvider): AiProvider;
}

export interface ExtensionUIContext {
  currentSessionId?: string;
  provider?: string;
}

/** Active terminal completion. Return inert text to insert at the captured caret. */
export type ExtensionDraftCompleter = (draft: Readonly<{text:string;cursor:number;sessionId:string;cwd:string;signal:AbortSignal}>) => string | undefined | Promise<string | undefined>;

/** Active Main terminal paste. Undefined retains the native insertion. */
export type ExtensionEditorPaste = (event:Readonly<{text:string;sessionId:string;cwd:string;signal:AbortSignal}>) => string | undefined | Promise<string | undefined>;

/** Alternate terminal editor frame, split at the visible caret; never a draft update. */
export type ExtensionEditorRenderer = (event:Readonly<{text:string;cursor:number;sessionId:string;cwd:string;signal:AbortSignal}>) => Readonly<{before:string;after:string}> | undefined;

/** Reduce a physical editor key to a draft and caret. Undefined leaves native handling intact. */
export type ExtensionEditorInput = (event:Readonly<{text:string;cursor:number;sessionId:string;cwd:string;signal:AbortSignal;
  key:Readonly<{name:string;text:string;ctrl:boolean;alt:boolean;shift:boolean}>}>) => Readonly<{text:string;cursor:number}> | undefined;

export interface ExtensionUIComponent {
  name: string;
  placement?: 'header' | 'status' | 'footer' | 'title' | 'working' | 'hidden-thinking';
  /** Optional plain-text working indicator frames; only valid for the working placement. */
  frames?: readonly string[];
  /** Plain text only. Browser clients must never interpret this value as markup. */
  render(context: ExtensionUIContext): string;
}

export interface BeforeAgentData {
  sessionId: string;
  provider: string;
  input: string;
  /** Host-owned startup lifetime; absent for legacy direct registry callers. */
  readonly signal?: AbortSignal;
  /** Absent for legacy callers; equivalent to a user trigger. */
  readonly trigger?: AgentRunTrigger;
}

export interface BeforeProviderData {
  provider: string;
  model?: string;
  messages: Message[];
  options: ChatOptions;
}

export interface BeforeToolData {
  tool: string;
  input: unknown;
  context: ExtensionRuntimeContext;
}

export interface ExtensionTurnEvent {
  readonly sessionId: string;
  readonly round: number;
  readonly trigger: AgentRunTrigger;
  readonly toolCount: number;
  readonly context: ExtensionRuntimeContext;
  readonly signal: AbortSignal;
  /** Last defined continuation wins; null explicitly clears it. */
  continuation?: ExtensionCustomTrigger | null;
}

export interface SessionSelectionEvent {
  readonly sessionId: string;
  readonly reason: 'new' | 'switch';
  readonly targetSessionId?: string;
  readonly signal: AbortSignal;
}

export interface BeforeHookMap {
  'before:input': ExtensionInputEvent;
  /** Actual assembled authentication headers, privileged Node only. */
  'before:provider:request': ExtensionProviderRequestEvent;
  'before:provider:headers': ExtensionProviderHeadersEvent;
  /** Explicit operator shell only; model bash remains governed by tool hooks. */
  'before:shell': ExtensionShellEvent;
  /** Only action is consumed; economics, request identity and signal remain host-owned. */
  'before:cache:warm': CacheWarmingDecision & { readonly signal: AbortSignal };
  /** Final assistant text only: never usage, reasoning, model or tool-call authority. */
  'before:message': { readonly sessionId?: string; content: string; readonly signal: AbortSignal };
  /** Public top-level tool result, including plugin-editable details and usage. */
  'before:tool:result': { readonly sessionId: string; readonly tool: string; result: ExtensionToolResult; readonly signal: AbortSignal };
  'before:turn:end': ExtensionTurnEvent;
  'before:agent:settle': ExtensionTurnEvent;
  'before:agent': BeforeAgentData;
  'before:provider': BeforeProviderData;
  'before:tool': BeforeToolData;
  /** Ordered cancel-only admission; private journal data and destination rewrites are excluded. */
  'before:session:branch': SessionBranchEvent;
  /** Cancel-only admission for selecting a new or existing host session. */
  'before:session:select': SessionSelectionEvent;
  /** Explicit summary work only: cancel or replace output, never rewrite its source/target. */
  'before:session:summary': BranchSummaryEvent;
  /** Output-only final compaction replacement/veto; no cut/accounting/provider authority. */
  'before:session:compaction': SessionCompactionEvent;
  'before:session:compaction:prepare': SessionCompactionPreparation;
  /** Native/virtual SDK requests are not conversational provider turns. */
  'before:model': { type: SpecializedModelType; request: SpecializedModelRequest; context: ExtensionRuntimeContext; signal: AbortSignal };
}

export interface HookCancellation {
  cancel: true;
  reason?: string;
}

export type BeforeHookResult<T> = void | false | HookCancellation
  | (T extends ExtensionProviderRequestEvent ? ExtensionProviderRequestPatch
    : T extends ExtensionProviderHeadersEvent ? ExtensionProviderHeadersPatch
    : T extends ExtensionInputEvent ? ExtensionInputPatch
    : T extends ExtensionShellEvent ? {result: ShellCommandReplacement}
    : T extends ExtensionTurnEvent ? { continuation: ExtensionCustomTrigger | null }
    : T extends BeforeHookMap['before:message'] ? { content: string }
    : T extends BeforeHookMap['before:tool:result'] ? { result: Partial<ExtensionToolResult> }
    : T extends SessionCompactionPreparation ? {summary:string}
    : T extends SessionSelectionEvent ? never : T extends SessionBranchEvent ? SessionNavigationLabel : T extends BranchSummaryEvent ? BranchSummaryOutput | BranchSummaryInstructions
    : T extends SessionCompactionEvent ? { summary: string } : Partial<T>);
export type BeforeHookHandler<T> = (data: Readonly<T>) => BeforeHookResult<T> | Promise<BeforeHookResult<T>>;

export interface BeforeHookExecution<T> {
  data: T;
  cancelled: boolean;
  reason?: string;
  /** Present only for before:session:summary; a detached validated override. */
  summary?: BranchSummaryOutput;
  summaryInstructions?: BranchSummaryInstructions;
  navigationLabel?: SessionNavigationLabel;
  compactionSummary?: string;
  shellResult?: ShellCommandReplacement;
  inputHandled?: boolean;
}

export interface ExtensionInfo {
  id: string;
  commands: string[];
  tools: string[];
  providers: string[];
  uiComponents: string[];
  hooks: Array<keyof BeforeHookMap>;
}

export interface ExtensionAPI {
  /** Major version of this AiHarness-owned extension contract. */
  readonly version: typeof AI_HARNESS_EXTENSION_API_VERSION;
  /** Register an owned long startup option; disposing or unloading removes it. */
  registerOption(name: string, option: ExtensionOption): () => void;
  /** Reads only this extension's options. Explicit values are ready after startup parsing. */
  getOption(name: string): ExtensionOptionValue | undefined;
  registerCommand(name: string, command: ExtensionCommand): void;
  registerShortcut(chord:string,shortcut:ExtensionShortcut):()=>void;
  registerDraftCompletion(prefix:string,complete:ExtensionDraftCompleter):()=>void;
  registerEditorPaste(transform:ExtensionEditorPaste):()=>void;
  registerEditorRenderer(render:ExtensionEditorRenderer):()=>void;
  registerEditorInput(reduce:ExtensionEditorInput):()=>void;
  registerMarkdownRenderer(renderer:ExtensionMarkdownRenderer):()=>void;
  registerToolRenderer(name:string,stage:ExtensionToolDisplayStage,renderer:ExtensionToolRenderer):()=>void;
  registerMessageRenderer(type:string,renderer:ExtensionCustomMessageRenderer):()=>void;
  registerTool(tool: ExtensionTool): void;
  registerProvider(type: string, provider: ExtensionProvider): () => void;
  registerOAuthProvider(id:string,provider:ExtensionOAuthProvider):ExtensionOAuthProviderHandle;
  registerVirtualModel(definition: VirtualModelDefinition): () => void;
  /** Temporary owned MCP server. Files win; same-owner replacement retires old bindings. */
  registerMcpServer(name: string, config: McpServerRuntimeConfig): () => void;
  /** Remove only this factory generation's registration. */
  unregisterMcpServer(name: string): boolean;
  registerUI(component: ExtensionUIComponent): () => void;
  /** Temporary presentation preference for native Main tool results. */
  registerToolOutputView(expanded: boolean): () => void;
  on<K extends keyof EventMap>(event: K, handler: EventHandler<EventMap[K]>): () => void;
  before<K extends keyof BeforeHookMap>(event: K, handler: BeforeHookHandler<BeforeHookMap[K]>): () => void;
  events: EventEmitter<Record<string, unknown>>;
}

export type ExtensionFactory = (api: ExtensionAPI) => void | (() => void | Promise<void>) | Promise<void | (() => void | Promise<void>)>;

interface Owned<T> {
  order?: number;
  owner: string;
  value: T;
}

interface LoadedExtension {
  componentLifetime: AbortController;
  packageContributions: boolean;
  optionNames: Set<string>;
  source?: ExtensionMcpSource;
  id: string;
  factory: ExtensionFactory;
  cleanups: Array<() => void | Promise<void>>;
  reloadObservers?: Set<EventHandler<EventMap['session:deactivate']>>;
}

type HostBeforeHook<K extends keyof BeforeHookMap> = (data: Readonly<BeforeHookMap[K]>, hostSignal?: AbortSignal) => ReturnType<BeforeHookHandler<BeforeHookMap[K]>>;
type StoredBeforeHook = HostBeforeHook<keyof BeforeHookMap>;
type OwnedBeforeHook = Owned<StoredBeforeHook> & { projectCwd?: string; ownerSignal: AbortSignal };
type HookWorkspace = { cwd?: string; current(): boolean; authorizeJournal?: () => Promise<boolean>; authorizeAllJournal?: boolean };


const LIFECYCLE_EVENTS: Record<keyof EventMap, true> = {
  'session:activate': true, 'session:deactivate': true, 'session:create': true, 'session:delete': true, 'session:update': true, 'session:switch': true, 'session:tree': true,
  'message:add': true, 'message:clear': true, 'compaction:start': true, 'compaction:end': true, 'compaction:error': true,
  'agent:start': true, 'agent:end': true, 'agent:error': true,
  'selection:model': true, 'selection:thinking': true,
  'provider:call:start': true, 'provider:call:end': true, 'provider:call:error': true,
  'provider:transport:response': true, 'provider:transport:event': true,
  'tool:call': true, 'tool:result': true, 'tool:error': true, 'system:ready': true, 'system:shutdown': true,
};
const BEFORE_EVENTS: Record<keyof BeforeHookMap, true> = {
  'before:input': true,
  'before:provider:request': true, 'before:provider:headers': true,
  'before:shell': true,
  'before:agent': true, 'before:provider': true, 'before:tool': true, 'before:model': true, 'before:cache:warm': true,
  'before:session:branch': true, 'before:session:select': true, 'before:session:summary': true, 'before:session:compaction': true, 'before:session:compaction:prepare': true,
  'before:message': true, 'before:tool:result': true, 'before:turn:end': true, 'before:agent:settle': true,
};

type SelectionObservation = 'selection:model' | 'selection:thinking';
type ExecutionObservation = Extract<keyof EventMap, `tool:${string}` | `provider:call:${string}`>;
type ObservationScope = HookWorkspace & { requireAuthorization?: boolean; selectionAudience?: number; authorize(): boolean | Promise<boolean> };
type SessionLifecycleTarget = { registry: ExtensionRegistry; authorize(): Promise<boolean>; retire(): Promise<void> };
const EXECUTION_OBSERVATIONS: Record<ExecutionObservation,true> = {
  'tool:call':true,'tool:result':true,'tool:error':true,
  'provider:call:start':true,'provider:call:end':true,'provider:call:error':true,
};

const SESSION_EVENTS: readonly SessionLifecycleEvent[] = [
  'session:create',
  'session:delete',
  'session:update',
  'session:switch',
  'session:tree',
  'message:add',
  'message:clear',
  'compaction:start',
  'compaction:end',
  'compaction:error',
];

/** Runtime registry for extension commands, tools, providers and lifecycle hooks. */
export class ExtensionRegistry {
  private readonly localProviderFactories: boolean;

  /** Isolated hosts can avoid installing or resolving process-wide dynamic factories. */
  constructor(options: { providerFactories?: 'local' } = {}) {
    this.localProviderFactories = options.providerFactories === 'local';
  }

  readonly mcpServers = new RegisteredMcpServers();
  readonly virtualModels = new VirtualModelRegistry();
  private readonly providerCaches = new Map<CacheWarmer, string | undefined>();
  trackProviderCache(warmer: CacheWarmer, cwd?: string): void { this.providerCaches.set(warmer, cwd); }
  private readonly virtualProviders = new Map<string, VirtualSelectionProvider>();

  getVirtualProvider(name: string): AiProvider | undefined {
    if (!this.virtualModels.list().some(model => model.provider === name)) return undefined;
    let provider = this.virtualProviders.get(name);
    if (!provider) { provider = new VirtualSelectionProvider(this.virtualModels, name); this.virtualProviders.set(name, provider); }
    return provider;
  }

  /** Explicit tool-free/direct calls also route, without branch-state or warming authority. */
  async chat(provider: AiProvider, messages: Message[], options: ChatOptions = {},
    resolveProvider?: (name: string) => AiProvider | undefined | Promise<AiProvider | undefined>, host?: ExtensionDirectChatHost): Promise<ChatResponse> {
    const providerName = provider.getProviderType(), model = options.model ?? provider.getConfiguredModel();
    const selectionProvider = host?.selectionProvider ?? providerName;
    const manager=host?.sessionManager,authorize=host?.authorize,enroll=host?.enroll,signal=options.signal,sessionId=options.sessionId;
    const source=sessionId?manager?.get(sessionId):undefined,cwd=source?.cwd,lease=host?this.captureProviderLease(provider):()=>{};
    const current=()=>{lease();if(signal && directChatAborted.call(signal)||manager?.get(sessionId!)!==source||source?.cwd!==cwd)throw new AgentAbortError();};
    if(host&&(!signal||!source||!sessionId||!cwd))throw new AgentAbortError();
    if (this.virtualModels.get(selectionProvider, model)) return streamProviderTurn({ ...options, provider, providerName: selectionProvider, model, messages, tools: options.tools ?? [],
      extensionRegistry: this, resolveProvider, routeReason: 'direct', maxRetries: 0,
      ...(host?{sessionManager:manager,authorizeProviderTransport:async()=>{current();return authorize!();},enrollProviderCredential:enroll}:{}) });
    if(!host)return provider.chat(messages, options);
    current();
    return withExtensionProviderTransport({registry:this,signal:signal!,scope:{sessionId:sessionId!,cwd:cwd!,provider:providerName,...(model?{model}:{})},current,authorize:()=>authorize!(),enroll,toolFree:options.tools?.length===0},()=>provider.chat(messages,options));
  }

  /** Add selection-only providers without replacing physical provider instances/credentials. */
  addVirtualProviders(providers: Map<string, AiProvider>): void {
    for (const [name, provider] of providers) {
      if (provider instanceof VirtualSelectionProvider && !this.getVirtualProvider(name)) providers.delete(name);
    }
    for (const model of this.virtualModels.list()) {
      if (!providers.has(model.provider)) providers.set(model.provider, this.getVirtualProvider(model.provider)!);
    }
  }
  private readonly startupOptions = new Map<string, Owned<ExtensionOption>>();
  private startupOptionValues: Readonly<Record<string, ExtensionOptionValue>> = Object.freeze({});
  private readonly shortcuts = new Map<string,Owned<ExtensionShortcut>>();
  private editorPaste?:Readonly<{transform:ExtensionEditorPaste;signal:AbortSignal;projectCwd?:string}>;
  captureEditorPaste() { return this.editorPaste; }
  private editorRenderer?:Readonly<{render:ExtensionEditorRenderer;signal:AbortSignal;projectCwd?:string}>;
  captureEditorRenderer() { return this.editorRenderer; }
  private editorInput?:Readonly<{reduce:ExtensionEditorInput;signal:AbortSignal;projectCwd?:string}>;
  captureEditorInput() { return this.editorInput; }
  private readonly draftCompletions = new Map<string,Owned<Readonly<{complete:ExtensionDraftCompleter;signal:AbortSignal;projectCwd?:string}>>>();
  private readonly commandMetadata = new WeakMap<ExtensionCommand, {description:string;usage?:string}>();
  private readonly argumentCompletions = new WeakMap<ExtensionCommand, Readonly<{id:string; complete:ExtensionDraftCompleter; signal:AbortSignal}>>();
  private readonly contributionLayers = new WeakMap<object, Map<string, Array<Owned<unknown>>>>();
  private contributionOrder = 0;
  private readonly providerRouters = new Map<string, () => void>();
  private readonly providerListeners = new Set<(type: string) => void>();
  private readonly providerOwners = new WeakMap<AiProvider, Array<{ type: string; definition: ExtensionProvider; signal?: AbortSignal }>>();
  private readonly providerBases = new WeakSet<AiProvider>();

  /** Native composition borrows bases; an alias must not turn them into extension-owned transports. */
  trackProviderBase(provider: AiProvider): void { this.providerBases.add(provider); }
  isProviderBase(provider: AiProvider): boolean { return this.providerBases.has(provider); }

  /** Scoped host construction. A builtin overlay never replaces a process-wide factory. */
  createProvider(config: ProviderConfig, original?: AiProvider, signal?: AbortSignal): AiProvider {
    if (signal?.aborted) throw new Error('Extension provider host is no longer active.');
    const type = String(config.type).trim().toLowerCase();
    const entry = this.providers.get(type);
    if (!entry) {
      if (this.localProviderFactories && !ProviderFactory.isBuiltin(type)) throw new Error(`Unsupported provider type: ${config.type}`);
      return ProviderFactory.create(config);
    }
    const owner = this.loaded.get(entry.owner);
    if (!owner || owner.componentLifetime.signal.aborted) throw new Error('Extension provider is no longer active.');
    const provider = entry.value.create(config, original);
    if (owner.componentLifetime.signal.aborted || this.loaded.get(entry.owner) !== owner || this.providers.get(type) !== entry) throw new Error('Extension provider generation changed.');
    if (provider !== original && !this.providerBases.has(provider)) {
      const owners = this.providerOwners.get(provider) ?? [];
      owners.push({ type, definition: entry.value, signal });
      this.providerOwners.set(provider, owners);
    }
    return provider;
  }

  /** Retained Node objects remain privileged; native model dispatch does not reuse retired contributions. */
  assertProviderActive(provider: AiProvider): void { this.captureProviderLease(provider)(); }

  /** Capture exact admissions: regranting the same Node singleton cannot revive an awaited request. */
  captureProviderLease(provider: AiProvider): () => void {
    const active = ({ type, definition, signal }: { type: string; definition: ExtensionProvider; signal?: AbortSignal }) =>
      !signal?.aborted && this.providers.get(type)?.value === definition;
    const owners = this.providerBases.has(provider) ? undefined : this.providerOwners.get(provider)?.filter(active);
    const current = () => {
      if (owners && (!owners.length || !owners.every(active))) throw new Error('Extension provider is no longer active.');
    };
    current();
    return current;
  }

  /** Explicit native host composition; observers run on registration, never on a read. */
  onProviderChange(listener: (type: string) => void): () => void {
    this.providerListeners.add(listener);
    return () => { this.providerListeners.delete(listener); };
  }

  private publishProviderChange(type: string): void {
    for (const warmer of this.providerCaches.keys()) warmer.cancel('provider generation changed');
    for (const listener of this.providerListeners) listener(type);
  }
  private readonly commands = new Map<string, Owned<ExtensionCommand>>();
  private readonly tools = new Map<string, Owned<ExtensionTool>>();
  private readonly providers = new Map<string, Owned<ExtensionProvider>>();
  private panelRevision=0;
  getUIRevision():number{return this.panelRevision;}
  private readonly panelListeners=new Set<()=>void>();
  onUIChange(handler:()=>void):()=>void{this.panelListeners.add(handler);return ()=>this.panelListeners.delete(handler);}
  private panelsChanged(){this.panelRevision++;for(const notify of this.panelListeners){try{notify();}catch{/* Withdrawal is unconditional. */}}}
  private readonly uiComponents = new Map<string, Owned<ExtensionUIComponent>>();
  private readonly toolOutputViews = new Map<symbol, { expanded: boolean; projectCwd?: string }>();
  private toolOutputViewRevision = 0;
  private readonly beforeHooks = new Map<keyof BeforeHookMap, OwnedBeforeHook[]>();
  private readonly loaded = new Map<string, LoadedExtension>();
  private readonly lifecycle = new EventEmitter<EventMap>();
  private readonly observationScopes = new WeakMap<object,ObservationScope>();
  readonly events = new EventEmitter<Record<string, unknown>>();
  private detachSessionEvents?: () => void;
  private sessionBindingGeneration = Symbol();
  private shuttingDown = false;
  private readonly branchManagers = new Map<SessionManager, { references: number; detach: () => void; source?: Session; authorize?: () => Promise<boolean> }>();
  private sessionJournalRoute?: {
    manager:SessionManager; isolated?: (session:Session)=>boolean; authorizeWorkspace?: (cwd:string)=>boolean|Promise<boolean>;
  };
  private reloadHandler?: () => Promise<void>;
  private readonly oauthProviders=new ExtensionOAuthProviders();
  getOAuthLoginChoices(){return this.oauthProviders.loginChoices();}
  captureOAuthLogin(id:string,generation:string,host:ExtensionOAuthHost){return this.oauthProviders.captureLogin(id,generation,host);}
  captureOAuthLogins(host:ExtensionOAuthHost){return this.oauthProviders.captureLogins(host);}
  getOAuthProviders():Array<{id:string;name:string;extensionId:string}>{return this.oauthProviders.descriptors();}
  private readonly markdownRenderers=new ExtensionMarkdownRenderers();
  getMarkdownRevision():number{return this.markdownRenderers.getRevision();}
  onMarkdownChange(listener:()=>void):()=>void{return this.markdownRenderers.onChange(listener);}
  hasToolRenderer(name:string,stage:ExtensionToolDisplayStage):boolean{return this.markdownRenderers.hasTool(name,stage);}
  renderToolResult(name:string,callId:string,text:string,host:Omit<ExtensionMarkdownHost,'kind'|'name'>,redact:(text:string)=>string):Promise<ExtensionMarkdownDisplay|undefined>{return this.markdownRenderers.renderResult(name,callId,text,host,redact);}
  renderToolDisplay(name:string,stage:ExtensionToolDisplayStage,callId:string,text:string,host:Omit<ExtensionMarkdownHost,'kind'|'name'>):Promise<ExtensionMarkdownDisplay|undefined>{return this.markdownRenderers.renderTool(name,stage,callId,text,host);}
  renderCustomMessage(type:string,text:string,host:Omit<ExtensionMarkdownHost,'kind'|'name'>):Promise<ExtensionMarkdownDisplay|undefined>{return this.markdownRenderers.renderMessage(type,text,host);}
  renderMarkdown(text:string,host:ExtensionMarkdownHost):Promise<ExtensionMarkdownDisplay|undefined>{return this.markdownRenderers.render(text,host);}
  private executionHookLifetime = new AbortController();
  private unscopedExecutionLifetime = new AbortController();
  private readonly projectExecutionLifetimes = new Map<string, AbortController>();

  async load(id: string, factory: ExtensionFactory, source?: ExtensionMcpSource,
    options: { packageContributions?: boolean } = {}): Promise<void> {
    const normalizedId = id.trim();
    if (!normalizedId) throw new Error('Extension id is required');
    if (this.loaded.has(normalizedId)) throw new Error(`Extension already loaded: ${normalizedId}`);

    const extension: LoadedExtension = { id: normalizedId, factory, cleanups: [], source, componentLifetime: new AbortController(),
      packageContributions: options.packageContributions === true, optionNames: new Set() };
    this.loaded.set(normalizedId, extension);
    if (source?.project && !this.projectExecutionLifetimes.has(source.cwd)) {
      this.projectExecutionLifetimes.set(source.cwd, new AbortController());
    }
    const api = this.createApi(extension);

    try {
      const cleanup = await factory(api);
      if (cleanup) extension.cleanups.push(cleanup);
    } catch (error) {
      await this.unload(normalizedId);
      throw error;
    }
  }

  async unload(id: string): Promise<boolean> {
    const extension = this.loaded.get(id);
    if (!extension) return false;
    this.loaded.delete(id);
    extension.componentLifetime.abort();
    this.mcpServers.removeOwner(extension);
    const projectCwd = extension.source?.project ? extension.source.cwd : undefined;
    for (const [warmer, cwd] of this.providerCaches) {
      if (projectCwd === undefined || cwd === undefined || cwd === projectCwd) warmer.cancel('extension generation changed');
    }
    this.refreshBranchBindings(projectCwd);
    this.retireExecutionHooks(projectCwd);

    for (const cleanup of [...extension.cleanups].reverse()) {
      try {
        await cleanup();
      } catch {
        console.error('[ExtensionRegistry] Extension cleanup failed.');
      }
    }
    return true;
  }

  async unloadAll(): Promise<void> {
    for (const id of [...this.loaded.keys()].reverse()) await this.unload(id);
    this.events.clear();
  }

  /**
   * Replace a loader-owned set transactionally. If any candidate fails, every
   * partial registration is removed and the previous factories are restored,
   * unless a host explicitly handles that candidate's failure and continues.
   */
  async replaceManaged(
    previousIds: Iterable<string>,
    candidates: Array<{ id: string; factory: ExtensionFactory; source?: ExtensionMcpSource; packageContributions?: boolean }>,
    options: { handleCandidateError?: (id: string, error: unknown) => boolean; checkAdmission?: () => Promise<void> } = {},
  ): Promise<void> {
    const previousOptionValues = this.startupOptionValues;
    const previous = [...new Set(previousIds)]
      .map(id => this.loaded.get(id))
      .filter((item): item is LoadedExtension => Boolean(item))
      .map(item => ({ id: item.id, factory: item.factory, source: item.source, packageContributions: item.packageContributions }));
    const candidateIds = new Set(candidates.map(candidate => candidate.id));
    if (candidateIds.size !== candidates.length) throw new Error('Duplicate extension module id in reload candidate');

    const checkAdmission=options.checkAdmission;
    if(checkAdmission)await checkAdmission();
    for (const item of [...previous].reverse()) await this.unload(item.id);
    const loadedCandidates: string[] = [];
    try {
      for (const candidate of candidates) {
        if(checkAdmission)await checkAdmission();
        try {
          await this.load(candidate.id, candidate.factory, candidate.source, candidate);
          loadedCandidates.push(candidate.id);
        } catch (error) {
          // load() already retires every partial registration from this factory.
          if (!options.handleCandidateError?.(candidate.id, error)) throw error;
        }
      }
      if(checkAdmission)await checkAdmission();
    } catch (error) {
      for (const id of loadedCandidates.reverse()) await this.unload(id);
      const restoreErrors: string[] = [];
      for (const item of previous) {
        // A withdrawn host must not execute even a formerly admitted factory.
        if(checkAdmission)await checkAdmission();
        try { await this.load(item.id, item.factory, item.source, item); }
        catch (restoreError) {
          restoreErrors.push(`${item.id}: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`);
        }
      }
      const restoredValues = Object.fromEntries(Object.entries(previousOptionValues).filter(([name, value]) =>
        this.startupOptions.get(name)?.value.type === typeof value,
      ));
      this.setOptionValues(restoredValues);
      if (restoreErrors.length) {
        throw new AggregateError([error], `Extension reload failed and rollback was incomplete: ${restoreErrors.join('; ')}`);
      }
      throw error;
    }
  }

  /** Capture only the admitted factories, not their live registrations or a disk reload recipe. */
  captureFactoryReplay(): (target: ExtensionRegistry, checkAdmission: () => Promise<void>) => Promise<void> {
    const factories = [...this.loaded.values()].map(({ id, factory, source, packageContributions }) =>
      ({ id, factory, source, packageContributions }));
    return async (target, checkAdmission) => target.replaceManaged([], factories, { checkAdmission });
  }

  /** Host-only snapshot for an in-place loader. Retired observers receive only a committed reload receipt. */
  captureReloadDeparture(ids:ReadonlySet<string>) {
    const observations=[...this.loaded.values()].filter(owner=>ids.has(owner.id)).flatMap(owner=>
      [...(owner.reloadObservers??[])].map(handler=>({owner,handler})));
    return async (scope:ObservationScope,sessionId:string):Promise<void> => {
      const captured=observations.splice(0).filter(({owner,handler})=>
        owner.componentLifetime.signal.aborted&&owner.reloadObservers?.has(handler)
        &&(!owner.source?.project||owner.source.cwd===scope.cwd));
      if (!captured.length || !scope.current() || !await Promise.resolve().then(scope.authorize).catch(()=>false)) return;
      const receipt=Object.freeze({sessionId,reason:'reload' as const});
      await Promise.all(captured.map(async ({owner,handler})=>{
        if (!scope.current() || !owner.reloadObservers?.has(handler)) return;
        try { await handler(receipt); }
        catch { console.error('[EventEmitter] listener failed.'); }
      }));
    };
  }

  getOptions(): ExtensionOptionDescriptor[] {
    return [...this.startupOptions].map(([name, entry]) => ({ ...entry.value, name, extensionId: entry.owner }));
  }

  /** Host-only, atomic assignment after strict parsing; defaults are resolved by getOption. */
  setOptionValues(values: Readonly<Record<string, ExtensionOptionValue>>): void {
    if (Object.keys(values).length > 256) throw new Error('Too many extension option values.');
    for (const [name, value] of Object.entries(values)) {
      const option = this.startupOptions.get(name)?.value;
      if (!option || typeof value !== option.type || (typeof value === 'string'
        && (!value || value.length > 4096 || /[\x00-\x1f\x7f-\x9f]/.test(value)))) {
        throw new Error('Invalid extension startup option value.');
      }
    }
    this.startupOptionValues = Object.freeze({ ...values });
  }

  getCommand(name: string): ExtensionCommand | undefined {
    return this.captureCommand(name)?.command;
  }

  /** Host-only registration provenance; no guest callback or trust lookup. */
  captureCommand(name:string) {
    const normalized=this.normalizeName(name);
    const entry=this.resolvedCommands().find(item=>item.name===normalized)?.entry;
    const owner=entry && this.loaded.get(entry.owner);
    if(!entry || !owner)return;
    return {command:entry.value, argumentCompletion:this.argumentCompletions.get(entry.value),
      projectCwd:owner.source?.project?owner.source.cwd:undefined};
  }

  getShortcut(chord:string):ExtensionShortcut|undefined {return this.shortcuts.get(normalizeExtensionShortcut(chord))?.value;}
  getShortcuts():Array<{chord:string;description:string;extensionId:string}>{return [...this.shortcuts].map(([chord,entry])=>({chord,description:entry.value.description,extensionId:entry.owner}));}

  /** A supplied scope exposes only global commands and commands from its admitted project root. */
  getCommands(scope?: { projectCwd?: string; includeArgumentCompletion?: boolean }): Array<{ name: string; description: string; usage?: string; extensionId: string; completionId?: string }> {
    return this.resolvedCommands().flatMap(({name, entry}) => {
      const source=this.loaded.get(entry.owner)?.source;
      if(scope && source?.project && source.cwd!==scope.projectCwd)return [];
      const completionId=scope?.includeArgumentCompletion && this.argumentCompletions.get(entry.value)?.id;
      return [{name,...this.commandMetadata.get(entry.value)!,extensionId:entry.owner,...(completionId?{completionId}:{})}];
    });
  }

  /** Host lookup only; no guest execution or passive discovery. */
  captureDraftCompletion(token:string) {
    let match='';
    for(const prefix of this.draftCompletions.keys())if(prefix.length>match.length && token.startsWith(prefix))match=prefix;
    return this.draftCompletions.get(match)?.value;
  }

  private resolvedCommands(): Array<{name: string; entry: Owned<ExtensionCommand>}> {
    const layers = this.contributionLayers.get(this.commands);
    const entries = [...(layers?.entries() ?? [])].flatMap(([name, values]) => values.map(entry => ({name, entry: entry as Owned<ExtensionCommand>})))
      .sort((a,b) => (a.entry.order ?? 0) - (b.entry.order ?? 0));
    const counts = new Map<string, number>();
    for (const item of entries) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    const seen = new Map<string, number>(), taken = new Set<string>();
    return entries.map(item => {
      let occurrence = (seen.get(item.name) ?? 0) + 1;
      seen.set(item.name, occurrence);
      let name = counts.get(item.name)! > 1 ? `${item.name}:${occurrence}` : item.name;
      while (taken.has(name)) name = `${item.name}:${++occurrence}`;
      taken.add(name);
      return {name, entry: item.entry};
    });
  }

  getContributionDiagnostics(): Array<{kind: string; name: string; owners: string[]}> {
    const result: Array<{kind: string; name: string; owners: string[]}> = [];
    for (const [kind, registry] of [['startup option',this.startupOptions],['command',this.commands],['tool',this.tools],['provider',this.providers]] as const) {
      for (const [name, entries] of this.contributionLayers.get(registry) ?? []) {
        if (entries.length > 1) result.push({kind,name,owners:entries.map(entry=>entry.owner)});
      }
    }
    return result;
  }

  private toolEntry(name: string, scope?: { projectCwd?: string }): Owned<ExtensionTool> | undefined {
    if (!scope) return this.tools.get(name);
    const layers = this.contributionLayers.get(this.tools)?.get(name) as Owned<ExtensionTool>[] | undefined;
    return layers?.find(entry => {
      const owner = this.loaded.get(entry.owner);
      return owner && !owner.componentLifetime.signal.aborted
        && (!owner.source?.project || owner.source.cwd === scope.projectCwd);
    });
  }

  /** Inventory without scope; callers selecting for a session must supply its workspace. */
  getTools(scope?: { projectCwd?: string }): Array<ExtensionTool & { extensionId: string }> {
    return [...this.tools.keys()].flatMap(name => {
      const entry = this.toolEntry(name, scope);
      return entry ? [{ ...entry.value, extensionId: entry.owner }] : [];
    });
  }

  private readonly operatorShellContexts = new WeakMap<ExtensionRuntimeContext, {
    admissionSignal?: AbortSignal;
    finishOutput?: (truncated: boolean) => Promise<ShellOutputRetention>;
  }>();

  /** Explicit operator entry; guest tool arguments never select this admission path. */
  executeOperatorShell(input: {command: string; excludeFromContext?: boolean; timeout?: number}, context: ExtensionRuntimeContext,
    signal?: AbortSignal, admissionSignal?: AbortSignal,
    finishOutput?: (truncated: boolean) => Promise<ShellOutputRetention>): Promise<ExtensionToolResult> {
    if (signal?.aborted || admissionSignal?.aborted) return Promise.reject(new AgentAbortError());
    const owned = {...context};
    this.operatorShellContexts.set(owned, { admissionSignal, finishOutput });
    return this.executeTool('bash', input, owned, signal);
  }

  isOperatorShellContext(context: ExtensionRuntimeContext): boolean { return this.operatorShellContexts.has(context); }
  operatorShellAdmissionSignal(context: ExtensionRuntimeContext): AbortSignal | undefined { return this.operatorShellContexts.get(context)?.admissionSignal; }
  finishOperatorOutput(context: ExtensionRuntimeContext, truncated: boolean) {
    return this.operatorShellContexts.get(context)?.finishOutput?.(truncated);
  }

  async executeTool(
    name: string,
    input: unknown,
    context: ExtensionRuntimeContext,
    signal?: AbortSignal,
  ): Promise<ExtensionToolResult> {
    const scope = { projectCwd: context.cwd };
    const entry = this.toolEntry(this.normalizeName(name), scope);
    if (!entry) throw new Error(`Unknown extension tool: ${name}`);
    const tool = entry.value, project = this.loaded.get(entry.owner)?.source?.project;
    const manager = context.sessionManager, sessionId = context.currentSessionId;
    return this.executeHostedTool(
      tool.name,
      input,
      context,
      (hostInput, hostContext, hostSignal) => {
        if (project && (this.toolEntry(tool.name, scope) !== entry || hostContext.cwd !== scope.projectCwd
          || hostContext.sessionManager !== manager || hostContext.currentSessionId !== sessionId)) throw new AgentAbortError();
        return tool.execute(hostInput as Record<string, unknown>, hostContext, hostSignal);
      },
      signal,
    );
  }

  /** Apply the same hooks/events to a session-hosted tool that is not in the static registry. */
  async executeHostedTool(
    name: string,
    input: unknown,
    context: ExtensionRuntimeContext,
    execute: (
      input: unknown,
      context: ExtensionRuntimeContext,
      signal?: AbortSignal,
    ) => ExtensionToolResult | Promise<ExtensionToolResult>,
    signal?: AbortSignal,
  ): Promise<ExtensionToolResult> {
    if (signal?.aborted) throw new Error(`Tool execution aborted: ${name}`);
    const hostToolCallId = context.toolCallId;
    const hostProgress = context.onProgress;
    const hostExecuteTool = context.executeTool;
    const hostTerminalComponent = context.requestTerminalComponent;
    const hostControl = context.hostControl;
    const admission = toolAdmissions.get(context);
    const operatorShell = this.operatorShellContexts.get(context);
    const operatorContext = operatorShell ? {cwd:context.cwd,currentSessionId:context.currentSessionId,
      sessionManager:context.sessionManager,isProjectTrusted:context.isProjectTrusted,projectTrusted:context.projectTrusted,
      onProcessOutput:context.onProcessOutput,processOutputPath:context.processOutputPath,notify:context.notify} : undefined;
    const operatorAdmission = operatorShell?.admissionSignal;
    const operatorExclusion = operatorShell ? (input as {excludeFromContext?: boolean}).excludeFromContext : undefined;
    const beforeSignal = operatorAdmission ? AbortSignal.any([...(signal ? [signal] : []),operatorAdmission]) : signal;
    const {sessionManager, currentSessionId, cwd}=context;
    const session=currentSessionId?sessionManager.get(currentSessionId):undefined, workspaceId=session?.workspaceId;
    const workspace={cwd:currentSessionId && session?.cwd!==cwd?undefined:cwd,
      current:()=>context.sessionManager===sessionManager && context.currentSessionId===currentSessionId && context.cwd===cwd
        && (!currentSessionId || !!session && sessionManager.get(currentSessionId)===session
          && session.cwd===cwd && session.workspaceId===workspaceId)};
    const {isProjectTrusted,projectTrusted}=context;
    const observation={cwd:workspace.cwd,current:()=>!beforeSignal?.aborted&&workspace.current(),
      authorize:()=>!!cwd&&(isProjectTrusted?.(cwd)??projectTrusted===true)};
    const beforeTool=()=>this.runBefore('before:tool',{tool:name,input,context},beforeSignal,workspace);
    const hook = operatorShell && beforeSignal ? await awaitAgentAdmission(beforeTool,beforeSignal) : await beforeTool();
    if (beforeSignal?.aborted) throw new AgentAbortError();
    if (signal?.aborted) throw new Error(`Tool execution aborted: ${name}`);
    if (hook.cancelled) {
      throw new Error(hook.reason || `Tool execution cancelled by extension hook: ${name}`);
    }

    const executionInput = operatorShell && hook.data.input && typeof hook.data.input === 'object'
      ? {...hook.data.input,excludeFromContext:operatorExclusion} : hook.data.input;
    const observeCall=()=>this.emitScoped('tool:call',observation,{tool:name,input:executionInput});
    if (operatorShell && beforeSignal) await awaitAgentAdmission(observeCall,beforeSignal);
    else await observeCall();
    try {
      // Hooks may transform inputs/context, not replace host correlation or the
      // bounded progress sink. Nested codemode contexts have no outer call ID.
      admission?.();
      const executionContext = { ...hook.data.context, toolCallId: hostToolCallId,
        onProgress: hostToolCallId ? hostProgress : undefined, executeTool: hostExecuteTool,
        requestTerminalComponent: hostTerminalComponent, openWebPanel: undefined, hostControl };
      if (operatorShell) {
        Object.assign(executionContext,operatorContext);
        this.operatorShellContexts.set(executionContext, operatorShell);
      }
      if (operatorAdmission?.aborted) throw new AgentAbortError();
      if (signal?.aborted) throw new Error(`Tool execution aborted: ${name}`);
      const result = await execute(executionInput, executionContext, signal);
      await this.emitScoped('tool:result',observation,{
        tool: name,
        isError: Boolean(result.isError),
        contentLength: result.content.length,
      });
      return result;
    } catch (error) {
      await this.emitScoped('tool:error',observation,{
        tool: name,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  private withHostCapabilities<T>(extension: LoadedExtension, context: ExtensionRuntimeContext,
    invoke: (context: ExtensionRuntimeContext) => T | Promise<T>, signal?: AbortSignal, surface?: 'command' | 'tool'): T | Promise<T> {
    const request = context.requestTerminalComponent;
    const command = surface === 'command';
    const installed = extension.packageContributions && extension.source && isAbsolute(extension.id);
    const panel = installed && command ? context.openWebPanel : undefined;
    const webOwner = installed && (command || surface === 'tool' && context.toolCallId) ? {
      moduleFile: extension.id, signal: extension.componentLifetime.signal,
      toolCallId: surface === 'tool' ? context.toolCallId : undefined,
    } : undefined;
    const source = context.hostControl;
    const control = !command && (source?.session || source?.recordExternalUsage)
      ? {...source,session:undefined,recordExternalUsage:undefined} : source;
    if (!request && !control && !context.openWebPanel) return invoke(context);
    const operation = new AbortController();
    const lifetime = AbortSignal.any([extension.componentLifetime.signal, operation.signal, ...(signal ? [signal] : [])]);
    const bound: TerminalComponentRequester = (factory, options) => {
      const combined = options.signal ? AbortSignal.any([lifetime, options.signal]) : lifetime;
      const owned = { ...options, signal: combined };
      if (webOwner && options.web) webComponentOwners.set(owned, webOwner);
      return combined.aborted ? Promise.resolve({ status: 'cancelled' }) : request!(factory, owned);
    };
    return (async () => {
      try {
        const openWebPanel: WebPanelRequester | undefined = panel && webOwner ? (factory, options) => {
          if (lifetime.aborted) return Promise.resolve(false);
          const owned = { ...options, signal: options.signal ? AbortSignal.any([options.signal, lifetime]) : lifetime };
          webComponentOwners.set(owned, webOwner);
          return panel(factory, owned);
        } : undefined;
        const owned = {...context, ...(request ? {requestTerminalComponent:bound} : {}), openWebPanel,
          ...(control ? {hostControl:bindExtensionHostControl(control,{sessionId:context.currentSessionId??'',cwd:context.cwd??''},lifetime)} : {})};
        const operator = this.operatorShellContexts.get(context);
        if (operator) this.operatorShellContexts.set(owned, operator);
        return await invoke(owned);
      }
      finally { operation.abort(); }
    })();
  }

  private hostCapabilityHook(extension: LoadedExtension, lifetime: AbortSignal, handler: StoredBeforeHook): StoredBeforeHook {
    return (data, hostSignal) => {
      if (!('context' in data) || !data.context.requestTerminalComponent && !data.context.hostControl) return handler(data);
      const context = data.context, requester = context.requestTerminalComponent, control = context.hostControl;
      const signal = AbortSignal.any([lifetime, ...(hostSignal ? [hostSignal] : []), ...('signal' in data && data.signal instanceof AbortSignal ? [data.signal] : [])]);
      return this.withHostCapabilities(extension, context, async bound => {
        const view = { ...data, context: bound };
        const result = await handler(Object.isFrozen(data) ? Object.freeze(view) : view);
        // A context patch must not pass the just-retired hook requester to the next hook/tool.
        return result && typeof result === 'object' && 'context' in result && result.context
          ? { ...result, context: { ...result.context, requestTerminalComponent: requester, hostControl: control } } : result;
      }, signal);
    };
  }

  /** Capture the last eligible view without calling extension code. */
  captureToolOutputView(cwd: string): { expanded: boolean; current(): boolean } | undefined {
    const revision = this.toolOutputViewRevision;
    let expanded: boolean | undefined;
    for (const row of this.toolOutputViews.values()) if (row.projectCwd === undefined || row.projectCwd === cwd) expanded = row.expanded;
    return expanded === undefined ? undefined : { expanded, current: () => revision === this.toolOutputViewRevision };
  }

  getUIComponents(): Array<ExtensionUIComponent & { extensionId: string; projectCwd?: string }> {
    return [...this.uiComponents.values()].map(entry => {
      const source = this.loaded.get(entry.owner)?.source;
      return { ...entry.value, extensionId: entry.owner, ...(source?.project ? { projectCwd: source.cwd } : {}) };
    });
  }

  getProviderDefinitions(): Array<{ type: string; definition: ExtensionProvider; extensionId: string }> {
    return [...this.providers.entries()].map(([type, entry]) => ({
      type,
      definition: entry.value,
      extensionId: entry.owner,
    }));
  }

  list(): ExtensionInfo[] {
    return [...this.loaded.keys()].map(id => ({
      id,
      commands: this.getCommands().filter(entry => entry.extensionId === id).map(entry => entry.name),
      tools: [...this.tools.entries()].filter(([, entry]) => entry.owner === id).map(([name]) => name),
      providers: [...this.providers.entries()].filter(([, entry]) => entry.owner === id).map(([name]) => name),
      uiComponents: [...this.uiComponents.entries()].filter(([, entry]) => entry.owner === id).map(([name]) => name),
      hooks: [...this.beforeHooks.entries()]
        .filter(([, hooks]) => hooks.some(entry => entry.owner === id))
        .map(([event]) => event),
    }));
  }

  on<K extends keyof EventMap>(event: K, handler: EventHandler<EventMap[K]>): () => void {
    return this.attachLifecycleListener(event, handler);
  }

  private attachLifecycleListener<K extends keyof EventMap>(event: K, handler: EventHandler<EventMap[K]>, projectCwd?: string): () => void {
    const transport = event === 'provider:transport:response' || event === 'provider:transport:event';
    if (transport) this.retireExecutionHooks(projectCwd);
    const attached: EventHandler<EventMap[K]> = transport ? data => {
      if (!(data as EventMap['provider:transport:response'] | EventMap['provider:transport:event']).signal.aborted) return handler(data);
    } : handler;
    this.lifecycle.on(event, attached);
    let subscribed = true;
    return () => { if (!subscribed) return; subscribed = false; this.lifecycle.off(event, attached); if (transport) this.retireExecutionHooks(projectCwd); };
  }

  emit<K extends keyof EventMap>(
    event: K,
    ...args: EventMap[K] extends void ? [] | [data: EventMap[K]] : [data: EventMap[K]]
  ): Promise<void> {
    return this.lifecycle.emit(event, ...args);
  }

  private selectionObserverSequence = 0;

  /** Capture the audience at mutation admission; replacement listeners do not inherit pending receipts. */
  captureSelectionObservers(scope: ObservationScope) {
    const captured = { ...scope, selectionAudience: this.selectionObserverSequence };
    return <K extends SelectionObservation>(event: K, data: EventMap[K]) => this.emitScoped(event, captured, data);
  }

  /** Native observation scope is not supplied by (or included in) the public event payload. */
  async emitScoped<K extends ExecutionObservation | SessionLifecycleEvent | SelectionObservation>(event:K,scope:ObservationScope,data:EventMap[K]):Promise<void> {
    const payload={...data}, {cwd,current,requireAuthorization,selectionAudience,authorize}=scope;
    if (event==='session:activate'||event==='session:deactivate'||event==='session:tree'||event==='selection:model'||event==='selection:thinking') Object.freeze(payload);
    let admitted:Promise<boolean>|undefined;
    this.observationScopes.set(payload,{cwd,current,requireAuthorization,selectionAudience,authorize:()=>admitted??=Promise.resolve().then(authorize).catch(()=>false)});
    try {await this.lifecycle.emit(event,payload);}
    finally {this.observationScopes.delete(payload);}
  }

  /** Runs transform hooks in registration order and stops at the first cancellation. */
  async runBefore<K extends keyof BeforeHookMap>(
    event: K,
    data: BeforeHookMap[K],
    hostSignal?: AbortSignal,
    workspace?: HookWorkspace,
  ): Promise<BeforeHookExecution<BeforeHookMap[K]>> {
    if (event === 'before:provider:request') return this.runProviderRequestBefore(data as ExtensionProviderRequestEvent) as unknown as Promise<BeforeHookExecution<BeforeHookMap[K]>>;
    if (event === 'before:provider:headers') return this.runProviderHeadersBefore(data as ExtensionProviderHeadersEvent) as unknown as Promise<BeforeHookExecution<BeforeHookMap[K]>>;
    if (event === 'before:input') return this.runInputBefore(data as ExtensionInputEvent) as unknown as Promise<BeforeHookExecution<BeforeHookMap[K]>>;
    if (event === 'before:shell') return this.runShellBefore(data as ExtensionShellEvent) as unknown as Promise<BeforeHookExecution<BeforeHookMap[K]>>;
    if (isExecutionHook(event)) {
      return this.runExecutionBefore(event, data as BeforeHookMap[ExecutionHookName], workspace) as unknown as Promise<BeforeHookExecution<BeforeHookMap[K]>>;
    }
    if (event === 'before:session:select') throw new Error('Session selection requires native host admission.');
    if (event === 'before:session:compaction:prepare') throw new Error('Compaction preparation requires native host admission.');
    if (event === 'before:session:branch') {
      return this.runBranchBefore(data as SessionBranchEvent, workspace) as unknown as Promise<BeforeHookExecution<BeforeHookMap[K]>>;
    }
    if (event === 'before:session:summary') {
      return this.runSummaryBefore(data as BranchSummaryEvent, workspace) as unknown as Promise<BeforeHookExecution<BeforeHookMap[K]>>;
    }
    if (event === 'before:session:compaction') {
      return this.runCompactionBefore(data as SessionCompactionEvent, workspace) as unknown as Promise<BeforeHookExecution<BeforeHookMap[K]>>;
    }
    let transformed = { ...data } as BeforeHookMap[K];
    const agentSignal = event === 'before:agent' ? (data as BeforeHookMap['before:agent']).signal : undefined;
    const signal = hostSignal ?? (event === 'before:model' ? (data as BeforeHookMap['before:model']).signal
      : event === 'before:provider' ? (data as BeforeHookMap['before:provider']).options.signal : agentSignal);
    // Native hosts pass scope independently of mutable hook data.
    const scope=workspace;
    const scopeCwd=scope?.cwd, scopeCurrent=scope?.current;
    const hooks=this.beforeHooks.get(event)??[], entered:AbortSignal[]=[];
    const withdrawn=()=>signal?.aborted||entered.length>0&&(scopeCurrent?.()!==true||entered.some(owner=>owner.aborted));
    for (const entry of scope?[...hooks]:hooks) {
      if (withdrawn()) return { data: transformed, cancelled: true };
      const projectScoped=scope && entry.projectCwd!==undefined;
      if(projectScoped && (entry.projectCwd!==scopeCwd || entry.ownerSignal.aborted))continue;
      let result: BeforeHookResult<BeforeHookMap[K]>;
      const invocation=projectScoped?AbortSignal.any([entry.ownerSignal,...(signal?[signal]:[])]):signal;
      try {
        if(projectScoped){
          entered.push(entry.ownerSignal);
          if(withdrawn())return {data:transformed,cancelled:true};
        }
        const handler = entry.value as unknown as HostBeforeHook<K>;
        if (agentSignal) transformed = { ...transformed, signal: agentSignal };
        result = projectScoped ? await awaitAgentAdmission(() => handler(transformed,invocation),invocation!)
          : agentSignal ? await awaitAgentAdmission(() => handler(transformed, signal), agentSignal) : await handler(transformed, signal);
      } catch (error) {
        if (agentSignal?.aborted || projectScoped && invocation?.aborted) return { data: transformed, cancelled: true };
        throw new Error(
          `Extension hook "${String(event)}" failed in "${entry.owner}": ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (withdrawn() || result === false) return { data: transformed, cancelled: true };
      if (result && 'cancel' in result && result.cancel === true) {
        return { data: transformed, cancelled: true, reason: result.reason };
      }
      if (result) transformed = { ...transformed, ...result };
      if (agentSignal) transformed = { ...transformed, signal: agentSignal };
    }
    return { data: transformed, cancelled: false };
  }

  captureProviderHeadersAdmission(cwd?: string): { readonly signal: AbortSignal; readonly hasHandlers: boolean;
    readonly hasRequests: boolean; readonly hasResponses: boolean; readonly hasEvents: boolean;
    readonly runRequest: (data: ExtensionProviderRequestEvent) => Promise<BeforeHookExecution<ExtensionProviderRequestEvent>>;
    readonly observeResponse: (data: EventMap['provider:transport:response']) => Promise<void>;
    readonly observeEvent: (data: EventMap['provider:transport:event']) => Promise<void>;
    readonly run: (data: ExtensionProviderHeadersEvent, enroll?: (headers: Readonly<Record<string,string>>) => void) => Promise<BeforeHookExecution<ExtensionProviderHeadersEvent>> } {
    const projectLifetime = cwd === undefined ? undefined : this.projectExecutionLifetimes.get(cwd);
    const signal = this.executionSignal(cwd);
    const hasResponses = this.lifecycle.hasListeners('provider:transport:response'), hasEvents = this.lifecycle.hasListeners('provider:transport:event');
    const requests=this.captureWorkspaceHooks('before:provider:request',cwd),headers=this.captureWorkspaceHooks('before:provider:headers',cwd);
    const hasRequests=requests.length>0;
    const matches=(root:string)=>!signal.aborted&&(cwd===undefined || cwd===root && this.projectExecutionLifetimes.get(cwd)===projectLifetime);
    return Object.freeze({ signal, hasHandlers: headers.length>0 || hasRequests || hasResponses || hasEvents,
      hasRequests, hasResponses, hasEvents,
      runRequest: (data: ExtensionProviderRequestEvent) => matches(data.cwd)
        ?this.runProviderRequestBefore({ ...data, signal: AbortSignal.any([data.signal, signal]) },requests):Promise.resolve({data,cancelled:true}),
      observeResponse: async (data: EventMap['provider:transport:response']) => {if(matches(data.cwd))await this.emit('provider:transport:response', data);},
      observeEvent: async (data: EventMap['provider:transport:event']) => {if(matches(data.cwd))await this.emit('provider:transport:event', data);},
      run: (data: ExtensionProviderHeadersEvent, enroll?: (headers: Readonly<Record<string,string>>) => void) => matches(data.cwd)
        ?this.runProviderHeadersBefore({ ...data, signal: AbortSignal.any([data.signal, signal]) },enroll,headers):Promise.resolve({data,cancelled:true}) });
  }

  private async runProviderRequestBefore(data: ExtensionProviderRequestEvent,
    entries=this.captureWorkspaceHooks('before:provider:request',data.cwd)): Promise<BeforeHookExecution<ExtensionProviderRequestEvent>> {
    const signal = AbortSignal.any([data.signal, this.executionSignal(data.cwd)]);
    let transformed = { ...data, signal, payload: copyProviderPayload(data.payload) };
    for (const entry of entries) {
      if (signal.aborted) return { data: transformed, cancelled: true };
      if(!this.workspaceHookApplies(entry,data.cwd))continue;
      try {
        const view = Object.freeze({ ...transformed, payload: freezeProviderJson(copyProviderPayload(transformed.payload)) as Readonly<Record<string,unknown>> });
        const result = await awaitAgentAdmission(() => (entry.value as unknown as BeforeHookHandler<ExtensionProviderRequestEvent>)(view), signal);
        if (signal.aborted || result === false) return { data: transformed, cancelled: true };
        if (result === undefined) continue;
        if (result && typeof result === 'object' && Object.hasOwn(result, 'cancel')) return { data: transformed, cancelled: true, reason: this.copyBranchCancellation(result) };
        if (!result || typeof result !== 'object' || Reflect.ownKeys(result).length !== 1) throw new Error();
        const payload = Object.getOwnPropertyDescriptor(result, 'payload');
        if (!payload || !('value' in payload)) throw new Error();
        transformed = { ...transformed, payload: copyProviderPayload(payload.value) };
      } catch {
        if (signal.aborted) return { data: transformed, cancelled: true };
        throw new Error('Extension provider request failed.');
      }
    }
    return { data: transformed, cancelled: signal.aborted };
  }

  private async runProviderHeadersBefore(data: ExtensionProviderHeadersEvent, enroll?: (headers: Readonly<Record<string,string>>) => void,
    entries=this.captureWorkspaceHooks('before:provider:headers',data.cwd)): Promise<BeforeHookExecution<ExtensionProviderHeadersEvent>> {
    const signal = AbortSignal.any([data.signal, this.executionSignal(data.cwd)]);
    let transformed = { ...data, signal, headers: Object.freeze(copyProviderHeaders(data.headers)) };
    for (const entry of entries) {
      if (signal.aborted) return { data: transformed, cancelled: true };
      if(!this.workspaceHookApplies(entry,data.cwd))continue;
      try {
        const view = Object.freeze({ ...transformed, headers: Object.freeze(copyProviderHeaders(transformed.headers)) });
        const result = await awaitAgentAdmission(() => (entry.value as unknown as BeforeHookHandler<ExtensionProviderHeadersEvent>)(view), signal);
        if (signal.aborted || result === false) return { data: transformed, cancelled: true };
        if (result === undefined) continue;
        if (result && typeof result === 'object' && Object.hasOwn(result, 'cancel')) return { data: transformed, cancelled: true, reason: this.copyBranchCancellation(result) };
        if (!result || typeof result !== 'object' || Reflect.ownKeys(result).length !== 1) throw new Error();
        const headers = Object.getOwnPropertyDescriptor(result, 'headers');
        if (!headers || !('value' in headers)) throw new Error();
        transformed = { ...transformed, headers: Object.freeze(copyProviderHeaders(headers.value, true)) };
        enroll?.(transformed.headers);
      } catch {
        if (signal.aborted) return { data: transformed, cancelled: true };
        throw new Error('Extension provider headers failed.');
      }
    }
    return { data: transformed, cancelled: signal.aborted };
  }

  captureInputAdmission(cwd?: string): {readonly signal:AbortSignal;readonly hasHandlers:boolean;readonly run:(data:ExtensionInputEvent)=>Promise<BeforeHookExecution<ExtensionInputEvent>>} {
    const signal=this.executionSignal(cwd);
    const entries=this.captureWorkspaceHooks('before:input',cwd);
    return Object.freeze({signal,hasHandlers:entries.length>0,
      run:(data:ExtensionInputEvent)=>cwd!==undefined&&cwd!==data.cwd?Promise.resolve({data,cancelled:true})
        :this.runInputBefore({...data,signal:AbortSignal.any([data.signal,signal])},entries)});
  }

  private async runInputBefore(data:ExtensionInputEvent,entries=[...this.beforeHooks.get('before:input')??[]]):Promise<BeforeHookExecution<ExtensionInputEvent>> {
    const signal=AbortSignal.any([data.signal,this.executionSignal(data.cwd)]);
    let transformed={...data,signal,input:copyExtensionInput(data.input)};
    for(const entry of entries) {
      if(signal.aborted)return{data:transformed,cancelled:true};
      if(entry.ownerSignal.aborted||entry.projectCwd!==undefined&&entry.projectCwd!==data.cwd)continue;
      try {
        const view=Object.freeze({...transformed,input:copyExtensionInput(transformed.input)});
        const result=await awaitAgentAdmission(()=>(entry.value as unknown as BeforeHookHandler<ExtensionInputEvent>)(view),signal);
        if(signal.aborted||result===false)return{data:transformed,cancelled:true};
        if(result===undefined)continue;
        if(result&&typeof result==='object'&&Object.hasOwn(result,'cancel'))return{data:transformed,cancelled:true,reason:this.copyBranchCancellation(result)};
        if(!result||typeof result!=='object'||Reflect.ownKeys(result).length!==1)throw new Error();
        const handled=Object.getOwnPropertyDescriptor(result,'handled');
        if(handled&&'value'in handled&&handled.value===true)return{data:transformed,cancelled:false,inputHandled:true};
        const input=Object.getOwnPropertyDescriptor(result,'input');
        if(!input||!('value'in input))throw new Error();
        transformed={...transformed,input:copyExtensionInput(input.value)};
      }catch {
        if(signal.aborted)return{data:transformed,cancelled:true};
        throw new Error('Extension input hook failed.');
      }
    }
    return{data:transformed,cancelled:signal.aborted};
  }

  private workspaceHookApplies(entry:OwnedBeforeHook,cwd?:string):boolean {
    return !entry.ownerSignal.aborted && (cwd===undefined||entry.projectCwd===undefined||entry.projectCwd===cwd);
  }

  private captureWorkspaceHooks(event: keyof BeforeHookMap, cwd?: string): OwnedBeforeHook[] {
    return (this.beforeHooks.get(event)??[]).filter(entry=>this.workspaceHookApplies(entry,cwd));
  }

  /** Native admission captures generation and applicable registrations before trust/root checks. */
  captureShellAdmission(cwd?: string): {readonly signal: AbortSignal; readonly run: (data: ExtensionShellEvent) => Promise<BeforeHookExecution<ExtensionShellEvent>>} {
    const signal = this.executionSignal(cwd);
    const entries=this.captureWorkspaceHooks('before:shell',cwd);
    return Object.freeze({signal, run: (data: ExtensionShellEvent) => cwd!==undefined&&cwd!==data.cwd?Promise.resolve({data,cancelled:true})
      :this.runShellBefore({...data, signal: AbortSignal.any([data.signal, signal])},entries)});
  }

  private async runShellBefore(data: ExtensionShellEvent, entries=this.captureWorkspaceHooks('before:shell',data.cwd)): Promise<BeforeHookExecution<ExtensionShellEvent>> {
    const signal = AbortSignal.any([data.signal, this.executionSignal(data.cwd)]);
    const captured = Object.freeze({...data, signal});
    for (const entry of entries) {
      if (signal.aborted) return {data: captured, cancelled: true};
      if(entry.ownerSignal.aborted||entry.projectCwd!==undefined&&entry.projectCwd!==data.cwd)continue;
      const invocation = new AbortController();
      try {
        const write = async (chunk: string, stream?: 'stdout' | 'stderr'): Promise<void> => {
          if (signal.aborted || invocation.signal.aborted) throw new AgentAbortError();
          await data.write(chunk, stream);
        };
        const view = Object.freeze({...captured, write, context: {...captured.context, onProcessOutput: (chunk: string) => write(chunk)}});
        const result = await awaitAgentAdmission(() => (entry.value as unknown as BeforeHookHandler<ExtensionShellEvent>)(view), signal);
        if (signal.aborted || result === false) return {data: captured, cancelled: true};
        if (result === undefined) continue;
        if (result && typeof result === 'object' && Object.hasOwn(result, 'cancel')) return {data: captured, cancelled: true, reason: this.copyBranchCancellation(result)};
        if (!result || typeof result !== 'object' || Reflect.ownKeys(result).length !== 1) throw new Error();
        const property = Object.getOwnPropertyDescriptor(result, 'result');
        if (!property || !('value' in property)) throw new Error();
        return {data: captured, cancelled: false, shellResult: copyShellReplacement(property.value)};
      } catch {
        if (signal.aborted) return {data: captured, cancelled: true};
        throw new Error('Extension shell hook failed.');
      } finally { invocation.abort(); }
    }
    return {data: captured, cancelled: signal.aborted};
  }

  private executionSignal(cwd?: string): AbortSignal {
    const project = cwd === undefined ? this.unscopedExecutionLifetime : this.projectExecutionLifetimes.get(cwd);
    return project ? AbortSignal.any([this.executionHookLifetime.signal, project.signal]) : this.executionHookLifetime.signal;
  }

  private retireExecutionHooks(projectCwd?: string): void {
    if (projectCwd === undefined) {
      const previous = this.executionHookLifetime;
      this.executionHookLifetime = new AbortController();
      previous.abort();
      return;
    }
    const previous = this.projectExecutionLifetimes.get(projectCwd);
    const unscoped = this.unscopedExecutionLifetime;
    this.unscopedExecutionLifetime = new AbortController();
    if ([...this.loaded.values()].some(({source}) => source?.project && source.cwd === projectCwd)) {
      this.projectExecutionLifetimes.set(projectCwd, new AbortController());
    } else this.projectExecutionLifetimes.delete(projectCwd);
    previous?.abort();
    unscoped.abort();
  }

  private async runExecutionBefore(event: ExecutionHookName, data: BeforeHookMap[ExecutionHookName], workspace?: HookWorkspace): Promise<BeforeHookExecution<BeforeHookMap[ExecutionHookName]>> {
    const cwd=workspace?.cwd, current=workspace?.current;
    const signal = AbortSignal.any([data.signal, this.executionSignal(cwd)]);
    let scoped=false;
    const withdrawn=()=>signal.aborted || scoped && current?.()!==true;
    let transformed = { ...data };
    for (const entry of [...this.beforeHooks.get(event) ?? []]) {
      const project=entry.projectCwd!==undefined;
      if(entry.ownerSignal.aborted||project&&entry.projectCwd!==cwd)continue;
      scoped ||= project;
      if(withdrawn())return {data:transformed,cancelled:true};
      try {
        // Per-handler copies prevent mutation without an explicit validated return.
        let view = { ...transformed, signal };
        if ('result' in view) view = { ...view, result: copyExtensionResult(view.result) };
        if ('trigger' in view) view = { ...view, trigger: { ...view.trigger } };
        if ('continuation' in view && view.continuation) view = { ...view, continuation: { ...view.continuation } };
        const result = await awaitAgentAdmission(() => (entry.value as unknown as BeforeHookHandler<BeforeHookMap[ExecutionHookName]>)(Object.freeze(view)), signal);
        if (withdrawn() || result === false) return { data: transformed, cancelled: true };
        if (result === undefined) continue;
        if (result && typeof result === 'object' && Object.hasOwn(result, 'cancel')) {
          return { data: transformed, cancelled: true, reason: this.copyBranchCancellation(result) };
        }
        transformed = { ...transformed, ...copyExecutionHookPatch(event, result, 'result' in transformed ? transformed.result : undefined) };
      } catch {
        if (withdrawn()) return { data: transformed, cancelled: true };
        if (event === 'before:tool:result') {
          await this.emit('tool:error', { tool: (data as BeforeHookMap['before:tool:result']).tool, error: 'Extension tool result hook failed.' });
          continue;
        }
        throw new Error('Extension execution hook failed.');
      }
    }
    return { data: transformed, cancelled: withdrawn() };
  }

  /** Capture eligible registrations before lookup; an entered hook's withdrawal invalidates publication. */
  captureSessionSelection(scope:ObservationScope, signal:AbortSignal) {
    const hooks=this.captureWorkspaceHooks('before:session:select',scope.cwd);
    const entered:AbortSignal[]=[];
    const current=()=>!signal.aborted&&scope.current()&&!entered.some(owner=>owner.aborted);
    return {current,signal,authorize:async(data:Omit<SessionSelectionEvent,'signal'>,targetCurrent=()=>true):Promise<boolean>=>{
      const valid=()=>current()&&targetCurrent();
      if (!valid()) return false;
      if (!hooks.length) return true;
      try {
        // An untrusted workspace is not allowed to enter guest code; native selection remains available.
        if (!await awaitAgentAdmission(scope.authorize,signal)) return valid();
        for (const entry of hooks) {
          if (!valid()) return false;
          if (entry.ownerSignal.aborted) continue;
          entered.push(entry.ownerSignal);
          const invocation=AbortSignal.any([signal,...entered]);
          const handler=entry.value as unknown as BeforeHookHandler<SessionSelectionEvent>;
          const result=await awaitAgentAdmission(()=>handler(Object.freeze({...data,signal:invocation})),invocation);
          // This boundary is cancel-only; any other non-void result fails closed.
          if (result!==undefined || !valid() || !await awaitAgentAdmission(scope.authorize,invocation)) return false;
        }
        return valid();
      } catch { return false; }
    }};
  }

  private captureJournalHooks(event: 'before:session:branch' | 'before:session:summary' | 'before:session:compaction' | 'before:session:compaction:prepare', workspace?: HookWorkspace) {
    const entries=(this.beforeHooks.get(event)??[]).filter(entry=>!entry.ownerSignal.aborted
      && (entry.projectCwd===undefined||entry.projectCwd===workspace?.cwd));
    const authorize=workspace?.authorizeJournal;
    const scoped=workspace?.authorizeAllJournal||entries.some(entry=>entry.projectCwd!==undefined), current=workspace?.current;
    const withdrawn=()=>scoped&&current?.()!==true;
    let entered=false;
    const run=authorize && (async <T>(entry:OwnedBeforeHook,signal:AbortSignal,handler:()=>T|Promise<T>):Promise<T|false|undefined>=>{
      if(!workspace?.authorizeAllJournal && entry.projectCwd===undefined)return handler();
      if(!await authorize().catch(()=>false))return entered?false:undefined;
      const current=()=>!signal.aborted&&!withdrawn()&&!entry.ownerSignal.aborted;
      if(!current())return false;
      entered=true;
      const result=await handler();
      return current()&&await authorize().catch(()=>false)&&current()?result:false;
    });
    const authorizeResult=(entry:OwnedBeforeHook)=>async()=>{
      const current=()=>!withdrawn()&&!entry.ownerSignal.aborted;
      return current()&&(!authorize||!workspace?.authorizeAllJournal&&entry.projectCwd===undefined
        ||await authorize().catch(()=>false))&&current();
    };
    return {entries,withdrawn,run,authorizeResult};
  }

  private async runBranchBefore(data: SessionBranchEvent, workspace?: HookWorkspace,
    requireAuthorization?: (authorize: () => Promise<boolean>) => void): Promise<BeforeHookExecution<SessionBranchEvent>> {
    const captured = copySessionBranchEvent(data);
    const {entries,withdrawn,run,authorizeResult}=this.captureJournalHooks('before:session:branch',captured.externalSource?undefined:workspace);
    let navigationLabel: SessionNavigationLabel | undefined;
    for (const entry of entries) {
      if (captured.signal.aborted || withdrawn()) return { data: captured, cancelled: true };
      if(entry.ownerSignal.aborted)continue;
      const handler = entry.value as unknown as BeforeHookHandler<SessionBranchEvent>;
      const result = run ? await run(entry,captured.signal,()=>handler(captured)) : await handler(captured);
      if (captured.signal.aborted || withdrawn() || result === false) return { data: captured, cancelled: true };
      if (result === undefined) continue;
      if (captured.operation === 'navigate' && !captured.externalSource && typeof result === 'object' && result && Object.hasOwn(result, 'label')) {
        navigationLabel = copyNavigationLabel(result);
        requireAuthorization?.(authorizeResult(entry));
      } else return { data: captured, cancelled: true, reason: this.copyBranchCancellation(result) };
    }
    return { data: captured, cancelled: false, ...(navigationLabel ? { navigationLabel } : {}) };
  }

  private copyBranchCancellation(result: unknown): string | undefined {
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Session branch hook result is invalid.');
    let cancelled = false, reason: string | undefined;
    for (const key of Reflect.ownKeys(result)) {
      const property = Object.getOwnPropertyDescriptor(result, key);
      if (!property || !('value' in property)) throw new Error('Session branch hook result is invalid.');
      if (key === 'cancel' && property.value === true) cancelled = true;
      else if (key === 'reason' && (property.value === undefined || typeof property.value === 'string'
        && Buffer.byteLength(property.value) <= 4_096 && !property.value.includes('\0'))) reason = property.value;
      else throw new Error('Session branch hook result is invalid.');
    }
    if (!cancelled) throw new Error('Session branch hook result is invalid.');
    return reason;
  }

  private async runSummaryBefore(data: BranchSummaryEvent, workspace?: HookWorkspace,
    requireAuthorization?: (authorize: () => Promise<boolean>) => void): Promise<BeforeHookExecution<BranchSummaryEvent>> {
    const captured = copyBranchSummaryEvent(data);
    const {entries,withdrawn,run,authorizeResult}=this.captureJournalHooks('before:session:summary',workspace);
    let override: BranchSummaryOutput | BranchSummaryInstructions | undefined;
    for (const entry of entries) {
      if (captured.signal.aborted || withdrawn()) return { data: captured, cancelled: true };
      if(entry.ownerSignal.aborted)continue;
      const handler = entry.value as unknown as BeforeHookHandler<BranchSummaryEvent>;
      const result = run ? await run(entry,captured.signal,()=>handler(captured)) : await handler(captured);
      if (captured.signal.aborted || withdrawn() || result === false) return { data: captured, cancelled: true };
      if (result === undefined) continue;
      if (result && typeof result === 'object' && Object.hasOwn(result, 'cancel')) {
        return { data: captured, cancelled: true, reason: this.copyBranchCancellation(result) };
      }
      const next = copyBranchSummaryOverride(result, captured.maxOutputBytes);
      if ('summary' in next || !override || !('summary' in override)) {
        override = next;
        requireAuthorization?.(authorizeResult(entry));
      }
    }
    if (!override) return { data: captured, cancelled: false };
    return { data: captured, cancelled: false, ...('summary' in override ? { summary: override } : { summaryInstructions: override }) };
  }

  private async runCompactionBefore(data: SessionCompactionEvent, workspace?: HookWorkspace): Promise<BeforeHookExecution<SessionCompactionEvent>> {
    const values: Record<string, unknown> = {};
    for (const key of ['sessionId', 'firstKeptEntryId', 'summary', 'maxOutputBytes', 'signal']) {
      const property = Object.getOwnPropertyDescriptor(data, key);
      if (!property || !('value' in property)) throw new Error('Compaction hook event is invalid.');
      values[key] = property.value;
    }
    if (typeof values.sessionId !== 'string' || typeof values.firstKeptEntryId !== 'string'
      || typeof values.summary !== 'string' || typeof values.maxOutputBytes !== 'number'
      || !Number.isSafeInteger(values.maxOutputBytes) || values.maxOutputBytes < 1 || values.maxOutputBytes > 1024 * 1024
      || !(values.signal instanceof AbortSignal)) throw new Error('Compaction hook event is invalid.');
    const captured = Object.freeze(values) as unknown as SessionCompactionEvent;
    const {entries,withdrawn,run}=this.captureJournalHooks('before:session:compaction',workspace);
    let compactionSummary: string | undefined;
    for (const entry of entries) {
      if (captured.signal.aborted || withdrawn()) return { data: captured, cancelled: true };
      if(entry.ownerSignal.aborted)continue;
      const handler = entry.value as unknown as BeforeHookHandler<SessionCompactionEvent>;
      const result = run ? await run(entry,captured.signal,()=>handler(captured)) : await handler(captured);
      if (captured.signal.aborted || withdrawn() || result === false) return { data: captured, cancelled: true };
      if (result === undefined) continue;
      if (result && typeof result === 'object' && Object.hasOwn(result, 'cancel')) {
        return { data: captured, cancelled: true, reason: this.copyBranchCancellation(result) };
      }
      const copied = copySessionCustomValue(result) as { summary: string };
      if (!copied || Object.keys(copied).length !== 1 || typeof copied.summary !== 'string'
        || !copied.summary.trim() || Buffer.byteLength(copied.summary) > captured.maxOutputBytes) throw new Error('Compaction hook result is invalid.');
      compactionSummary = copied.summary;
    }
    return { data: captured, cancelled: false, compactionSummary };
  }

  private connectBranchManager(manager: SessionManager, source?: Session, authorize?: () => Promise<boolean>): () => void {
    const owns=(id:string)=>{
      if(source || this.sessionJournalRoute?.manager!==manager)return true;
      const session=manager.get(id);
      return !session||!this.sessionJournalRoute.isolated?.(session);
    };
    const workspace=(id:string):HookWorkspace=>{
      const session=manager.get(id), cwd=session?.cwd, workspaceId=session?.workspaceId;
      const route=this.sessionJournalRoute;
      const authorizeWorkspace=route?.manager===manager?route.authorizeWorkspace:undefined;
      return {cwd,authorizeAllJournal:!!authorize,
        authorizeJournal:authorize??(cwd&&authorizeWorkspace?async()=>await authorizeWorkspace(cwd):undefined),
        current:()=>!!session && manager.get(id)===session && session.cwd===cwd && session.workspaceId===workspaceId
          && (!!authorize || !authorizeWorkspace || this.sessionJournalRoute===route)};
    };
    const detachBranch = manager.onBeforeBranch(async (event, requireAuthorization) => {
      if(!event.externalSource&&!owns(event.sourceSessionId))return;
      const result = await this.runBranchBefore(event, workspace(event.sourceSessionId), requireAuthorization);
      return result.cancelled ? false : result.navigationLabel;
    }, source);
    try {
      const detachSummary = manager.onBeforeBranchSummary(async (event, requireAuthorization) => {
        if(!owns(event.sourceSessionId))return;
        const result = await this.runSummaryBefore(event, workspace(event.sourceSessionId), requireAuthorization);
        return result.cancelled ? false : result.summary ?? result.summaryInstructions;
      }, source);
      try {
        const detachCompaction = manager.onBeforeCompaction(async event => {
          if(!owns(event.sessionId))return;
          const result = await this.runBefore('before:session:compaction', event, undefined, workspace(event.sessionId));
          return result.cancelled ? false : result.compactionSummary !== undefined ? { summary: result.compactionSummary } : undefined;
        }, source);
        try {
          const detachPreparation=manager.onBeforeCompactionPreparation(async (event,requireAuthorization)=>{
            if(!owns(event.sessionId))return;
            const {entries,withdrawn,run,authorizeResult}=this.captureJournalHooks('before:session:compaction:prepare',workspace(event.sessionId));
            let summary:string|undefined;
            for(const entry of entries){
              if(withdrawn()||event.signal.aborted)return false;
              if(entry.ownerSignal.aborted)continue;
              const handler=entry.value as unknown as BeforeHookHandler<SessionCompactionPreparation>;
              try {
                const result=run?await run(entry,event.signal,()=>handler(event)):await handler(event);
                if(result===false||withdrawn()||entry.ownerSignal.aborted||event.signal.aborted)return false;
                if(result===undefined)continue;
                if(Object.hasOwn(result,'cancel')){this.copyBranchCancellation(result);return false;}
                summary=readPreparedCompactionSummary(result);
                requireAuthorization(authorizeResult(entry));
              } catch { throw new Error('Compaction preparation hook failed.'); }
            }
            return summary===undefined?undefined:{summary};
          },source);
          return () => { detachBranch(); detachSummary(); detachCompaction(); detachPreparation(); };
        } catch (error) { detachCompaction(); throw error; }
      } catch (error) { detachSummary(); throw error; }
    } catch (error) { detachBranch(); throw error; }
  }

  private refreshBranchBindings(projectCwd?: string): void {
    for (const [manager,{source}] of [...this.branchManagers]) {
      if (!source) {
        const routing=this.sessionJournalRoute;
        manager.retirePendingBranchOperations(projectCwd,routing?.manager===manager?routing.isolated:undefined);
      }
      else if (projectCwd === undefined || projectCwd === source.cwd) manager.retireSessionJournalHooks(source);
    }
  }

  /** Independent owned lease: SDK borrowing must not steal a host's lifecycle binding. */
  attachSessionBranchHooks(manager: SessionManager, source?: Session, authorize?: () => Promise<boolean>): () => void {
    if (this.shuttingDown) throw new Error('Extension registry is shutting down.');
    if (!(manager instanceof SessionManager)) throw new Error('Session branch manager is invalid.');
    if (source && manager.get(source.id) !== source) throw new Error('Session branch source is not active.');
    let binding = this.branchManagers.get(manager);
    if (!binding) {
      if (this.branchManagers.size >= 128) throw new Error('Session branch manager limit reached.');
      binding = { references: 1, detach: () => undefined, source, authorize };
      this.branchManagers.set(manager, binding);
      try {
        const detach = this.connectBranchManager(manager, source, authorize);
        if (this.branchManagers.get(manager) !== binding) {
          detach(); throw new Error('Session branch binding was retired.');
        }
        binding.detach = detach;
      } catch (error) {
        if (this.branchManagers.get(manager) === binding) this.branchManagers.delete(manager);
        throw error;
      }
    } else {
      if (binding.source !== source) throw new Error('Session branch binding has a different source.');
      if (binding.authorize !== authorize) throw new Error('Session branch binding has a different authorization.');
      if (binding.references >= 256) throw new Error('Session branch binding lease limit reached.');
      binding.references++;
    }
    const owned = binding;
    let attached = true;
    return () => {
      if (!attached) return;
      attached = false;
      if (this.branchManagers.get(manager) !== owned || --owned.references !== 0) return;
      this.branchManagers.delete(manager);
      owned.detach();
    };
  }

  /** Isolated targets replace this registry's observation and journal hooks for an exact source. */
  attachSessionManager(sessionManager: SessionManager, authorizeWorkspace?: (cwd:string)=>boolean|Promise<boolean>,
    resolveLifecycleTarget?: (session:Session)=>SessionLifecycleTarget|undefined): void {
    const generation = this.sessionBindingGeneration = Symbol();
    const detachBranch = this.attachSessionBranchHooks(sessionManager);
    if (generation !== this.sessionBindingGeneration) { detachBranch(); throw new Error('Session branch binding was retired.'); }
    const previous = this.detachSessionEvents;
    this.detachSessionEvents = undefined;
    previous?.();
    if (generation !== this.sessionBindingGeneration) { detachBranch(); throw new Error('Session branch binding was retired.'); }
    const routing={manager:sessionManager,authorizeWorkspace,
      isolated:resolveLifecycleTarget && ((session:Session)=>!!resolveLifecycleTarget(session))};
    this.sessionJournalRoute=routing;
    const detach: Array<() => void> = [()=>{
      if(this.sessionJournalRoute===routing)this.sessionJournalRoute=undefined;
      detachBranch();
    }];

    const attach = <K extends SessionLifecycleEvent>(event: K): void => {
      const handler: EventHandler<EventMap[K]> = async data => {
        const source=sessionManager.captureLifecycleSource(data),cwd=source?.cwd;
        const target=source && resolveLifecycleTarget?.(source.session);
        if (target) {
          try {
            await target.registry.emitScoped(event,{cwd,requireAuthorization:true,
              current:()=>generation===this.sessionBindingGeneration&&source.current()&&resolveLifecycleTarget?.(source.session)===target,
              authorize:target.authorize},data);
          } finally { if(event==='session:delete')await target.retire(); }
        } else if (!source||!cwd||!authorizeWorkspace) await this.lifecycle.emit(event,data);
        else await this.emitScoped(event,{cwd,requireAuthorization:event==='session:tree',
          current:()=>generation===this.sessionBindingGeneration&&source.current()&&!resolveLifecycleTarget?.(source.session),
          authorize:()=>authorizeWorkspace(cwd)},data);
      };
      sessionManager.on(event, handler);
      detach.push(() => sessionManager.off(event, handler));
    };
    for (const event of SESSION_EVENTS) attach(event);
    this.detachSessionEvents = () => detach.forEach(remove => remove());
  }

  setReloadHandler(handler: () => Promise<void>): void {
    this.reloadHandler = handler;
  }

  async reload(): Promise<void> {
    if (!this.reloadHandler) throw new Error('Extension reload is not configured');
    await this.reloadHandler();
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    this.sessionBindingGeneration = Symbol();
    try {
      const bindings = [...this.branchManagers.values()];
      this.branchManagers.clear();
      for (const binding of bindings) binding.detach();
      await Promise.all([...this.providerCaches.keys()].map(warmer => warmer.dispose()));
      this.providerCaches.clear();
      await this.emit('system:shutdown');
      this.detachSessionEvents?.();
      this.detachSessionEvents = undefined;
      await this.unloadAll();
      this.lifecycle.clear();
    } finally { this.shuttingDown = false; }
  }

  private createApi(extension: LoadedExtension): ExtensionAPI {
    const active = (): void => {
      if (this.loaded.get(extension.id) !== extension) throw new Error('Extension registration has been retired.');
    };
    return {
      version: AI_HARNESS_EXTENSION_API_VERSION,
      registerOption: (name, metadata) => {
        if (!this.loaded.has(extension.id) || this.loaded.get(extension.id) !== extension) {
          throw new Error('Cannot register startup options for an unloaded extension.');
        }
        const option = validateExtensionOption(name, metadata);
        if ((this.startupOptions.size >= 256 && !this.startupOptions.has(name))
          || extension.optionNames.size >= 32) {
          throw new Error('Extension startup option limit exceeded.');
        }
        const remove = this.registerContribution(this.startupOptions, name, option, extension, 'startup option');
        extension.optionNames.add(name);
        let disposed = false;
        const dispose = (): void => {
          if (disposed) return;
          disposed = true;
          remove();
          extension.optionNames.delete(name);
          const current = this.startupOptions.get(name)?.value;
          if (current && (!Object.hasOwn(this.startupOptionValues,name) || typeof this.startupOptionValues[name] === current.type)) return;
          const values = { ...this.startupOptionValues };
          delete values[name];
          this.startupOptionValues = Object.freeze(values);
        };
        extension.cleanups.push(dispose);
        return dispose;
      },
      getOption: name => {
        const entry = this.startupOptions.get(name);
        if (!entry || !extension.optionNames.has(name) || this.loaded.get(extension.id) !== extension) return undefined;
        return Object.hasOwn(this.startupOptionValues, name) ? this.startupOptionValues[name] : entry.value.default;
      },
      registerCommand: (name, command) => {
        active();
        const normalized = this.normalizeName(name), {handler,description,usage,completeArgument}=command;
        active();
        if(typeof handler!=='function')throw Error('Invalid command handler.');
        if(completeArgument!==undefined && typeof completeArgument!=='function')throw Error('Invalid command argument completer.');
        const registered=Object.freeze<ExtensionCommand>({description,...(usage===undefined?{}:{usage}),handler:(args,context,sink,view,paste)=>this.withHostCapabilities(extension,context,bound=>{
          active();
          if (!sink && !view && !paste) return handler.call(command,args,bound);
          let open = true;
          const lifetime = extension.componentLifetime.signal;
          const editorSink = (write:(value:string)=>void) => (text:string) => {
            if (!open || lifetime.aborted || typeof text !== 'string' || Buffer.byteLength(text)>65_536 || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text)) return;
            write(text);
          };
          try {
            const titleSink=view?.setTitle;
            const ownedView=titleSink?Object.freeze({setTitle:(text:string)=>{
              if(open && !lifetime.aborted && typeof text==='string' && text.trim() && Buffer.byteLength(text)<=1024
                && !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(text))titleSink(text);
            }}):undefined;
            const result = handler.call(command,args,bound,sink && editorSink(sink),ownedView,paste && editorSink(text=>{if(text)paste(text);}));
            if (result && typeof result === 'object') return Promise.resolve(result).finally(()=>{open=false;});
            open=false;
            return result;
          } catch (error) { open=false; throw error; }
        },undefined,'command')});
        const metadata=copySessionCustomValue({description:registered.description,...(registered.usage===undefined?{}:{usage:registered.usage})},64*1024) as {description:string;usage?:string};
        if(typeof metadata.description!=='string'||metadata.description.length>16384||metadata.usage!==undefined&&(typeof metadata.usage!=='string'||metadata.usage.length>16384))throw new Error('Invalid command metadata.');
        this.commandMetadata.set(registered,Object.freeze(metadata));
        if(completeArgument)this.argumentCompletions.set(registered,Object.freeze({
          id:crypto.randomUUID(), complete:completeArgument, signal:extension.componentLifetime.signal,
        }));
        extension.cleanups.push(this.registerContribution(this.commands,normalized,registered,extension,'command'));
      },
      registerShortcut:(chord,shortcut)=>{
        active();const key=normalizeExtensionShortcut(chord),description=shortcut.description,handler=shortcut.handler;
        if(typeof description!=='string'||!description.trim()||description.length>512||typeof handler!=='function')throw Error('Invalid extension shortcut.');
        const registration=new AbortController();
        const remove=this.registerContribution(this.shortcuts,key,Object.freeze({description,handler:(context:ExtensionRuntimeContext,caller?:AbortSignal)=>{
          const lifetime=AbortSignal.any([extension.componentLifetime.signal,registration.signal,...(caller?[caller]:[])]);
          return awaitAgentAdmission(()=>this.withHostCapabilities(extension,context,bound=>handler(bound,lifetime),lifetime),lifetime);
        }}),extension,'shortcut');
        const dispose=()=>{registration.abort();remove();};
        extension.cleanups.push(dispose);return dispose;
      },
      registerEditorPaste:transform=>{
        active();
        if(typeof transform!=='function'||this.editorPaste)throw Error('Editor paste registration unavailable.');
        const lifetime=new AbortController();
        const entry=Object.freeze({transform,signal:AbortSignal.any([extension.componentLifetime.signal,lifetime.signal]),
          ...(extension.source?.project?{projectCwd:extension.source.cwd}:{})});
        this.editorPaste=entry;
        const dispose=()=>{if(this.editorPaste===entry)this.editorPaste=undefined;lifetime.abort();};
        extension.cleanups.push(dispose);return dispose;
      },
      registerEditorRenderer:render=>{
        active();
        if(typeof render!=='function'||this.editorRenderer)throw Error('Editor renderer registration unavailable.');
        const lifetime=new AbortController();
        const entry=Object.freeze({render,signal:AbortSignal.any([extension.componentLifetime.signal,lifetime.signal]),
          ...(extension.source?.project?{projectCwd:extension.source.cwd}:{})});
        this.editorRenderer=entry;
        const dispose=()=>{if(this.editorRenderer===entry)this.editorRenderer=undefined;lifetime.abort();};
        extension.cleanups.push(dispose);return dispose;
      },
      registerEditorInput:reduce=>{
        active();
        if(typeof reduce!=='function'||this.editorInput)throw Error('Editor input registration unavailable.');
        const lifetime=new AbortController();
        const entry=Object.freeze({reduce,signal:AbortSignal.any([extension.componentLifetime.signal,lifetime.signal]),
          ...(extension.source?.project?{projectCwd:extension.source.cwd}:{})});
        this.editorInput=entry;
        const dispose=()=>{if(this.editorInput===entry)this.editorInput=undefined;lifetime.abort();};
        extension.cleanups.push(dispose);return dispose;
      },
      registerDraftCompletion:(prefix,complete)=>{
        active();
        if(typeof prefix!=='string'||! /^[a-zA-Z0-9][a-zA-Z0-9_:.@-]{0,63}$/.test(prefix)||typeof complete!=='function')throw Error('Invalid draft completion.');
        if(this.draftCompletions.size>=64 || this.draftCompletions.has(prefix))throw Error('Draft completion unavailable.');
        const registration=new AbortController();
        const signal=AbortSignal.any([extension.componentLifetime.signal,registration.signal]);
        const remove=this.registerContribution(this.draftCompletions,prefix,Object.freeze({complete,signal,
          ...(extension.source?.project?{projectCwd:extension.source.cwd}:{})}),extension,'draft completion');
        const dispose=()=>{remove();registration.abort();};
        extension.cleanups.push(dispose);return dispose;
      },
      registerTool: tool => {
        active();
        const normalized = this.normalizeName(tool.name);
        const source = extension.source;
        const execute: ExtensionTool['execute'] = (input, context, signal) =>
          this.withHostCapabilities(extension, context, bound => tool.execute(input, bound, signal), signal, 'tool');
        extension.cleanups.push(this.registerContribution(this.tools, normalized, { ...tool, name: normalized,
          execute: source?.project ? async (input, context, signal) => {
            const {cwd, currentSessionId, sessionManager, isProjectTrusted} = context;
            const session = currentSessionId ? sessionManager.get(currentSessionId) : undefined;
            const workspaceId = session?.workspaceId;
            const current = () => !signal?.aborted && this.loaded.get(extension.id) === extension && cwd === source.cwd
              && context.cwd === cwd && context.sessionManager === sessionManager && context.currentSessionId === currentSessionId
              && (!currentSessionId || !!session && sessionManager.get(currentSessionId) === session && session.cwd === cwd && session.workspaceId === workspaceId);
            if (!current()) throw new AgentAbortError();
            const authorize = () => isProjectTrusted ? isProjectTrusted(cwd!) : source.isTrusted();
            const trusted = signal ? await awaitAgentAdmission(authorize, signal) : await authorize();
            if (trusted !== true || !current()) throw new AgentAbortError();
            return execute(input, context, signal);
          } : execute }, extension, 'tool'));
      },
      registerProvider: (type, provider) => {
        active();
        const normalized = this.normalizeName(type);
        const builtin = ProviderFactory.isBuiltin(normalized);
        if (builtin && provider.overlay !== true) throw new Error(`Cannot register reserved provider type: ${type}`);
        const definition: ExtensionProvider = Object.freeze({ ...provider });
        const remove = this.registerContribution(this.providers, normalized, definition, extension, 'provider', true, provider.overlay === true);
        let removed = false;
        const onAbort = () => { try { dispose(); } catch { /* A failed restoration remains unavailable; abort listeners must not throw. */ } };
        const dispose = () => {
          if (removed) return;
          removed = true;
          extension.componentLifetime.signal.removeEventListener('abort', onAbort);
          remove();
          if (!this.providers.has(normalized)) {
            this.providerRouters.get(normalized)?.();
            this.providerRouters.delete(normalized);
          }
          this.publishProviderChange(normalized);
        };
        try {
          if (!this.localProviderFactories && !builtin && !this.providerRouters.has(normalized)) this.providerRouters.set(normalized, ProviderFactory.register(normalized,
            config => { const create = this.providers.get(normalized)!.value.create; return create(config); }));
          this.publishProviderChange(normalized);
          active();
        } catch (error) { dispose(); throw error; }
        extension.componentLifetime.signal.addEventListener('abort', onAbort, { once: true });
        extension.cleanups.push(dispose);
        return dispose;
      },
      registerVirtualModel: definition => {
        active();
        const dispose = this.virtualModels.register(definition);
        extension.cleanups.push(dispose);
        return dispose;
      },
      registerMcpServer: (name, config) => {
        active();
        return this.mcpServers.register(extension, extension.id, name, config, extension.source);
      },
      unregisterMcpServer: name => {
        active();
        return this.mcpServers.unregister(extension, name);
      },
      registerOAuthProvider:(id,provider)=>{active();const handle=this.oauthProviders.register(id,provider,extension.id,extension.componentLifetime.signal);extension.cleanups.push(handle.dispose);return handle;},
      registerToolRenderer:(name,stage,renderer)=>{active();const dispose=this.markdownRenderers.registerTool(name,stage,renderer,extension.componentLifetime.signal);extension.cleanups.push(dispose);return dispose;},
      registerMessageRenderer:(type,renderer)=>{active();const dispose=this.markdownRenderers.registerMessage(type,renderer,extension.componentLifetime.signal);extension.cleanups.push(dispose);return dispose;},
      registerMarkdownRenderer: renderer => {active();const dispose=this.markdownRenderers.register(renderer,extension.componentLifetime.signal);extension.cleanups.push(dispose);return dispose;},
      registerToolOutputView: expanded => {
        active();
        if (typeof expanded !== 'boolean' || this.toolOutputViews.size >= 64) throw Error('Invalid tool output view.');
        const key = Symbol(), signal = extension.componentLifetime.signal;
        const retire = () => {
          signal.removeEventListener('abort', retire);
          if (this.toolOutputViews.delete(key)) { this.toolOutputViewRevision++; this.panelsChanged(); }
        };
        this.toolOutputViews.set(key, { expanded, projectCwd:extension.source?.project ? extension.source.cwd : undefined });
        this.toolOutputViewRevision++;
        signal.addEventListener('abort', retire, {once:true});
        this.panelsChanged();
        return retire;
      },
      registerUI: component => {
        active();
        const {name,placement,render}=component, normalized=this.normalizeName(name);
        active();this.assertAvailable(this.uiComponents, normalized, 'UI component');
        if(this.uiComponents.size>=64 || typeof render!=='function' || placement!==undefined && placement!=='header' && placement!=='status' && placement!=='footer' && placement!=='title' && placement!=='working' && placement!=='hidden-thinking')throw Error('Invalid UI component.');
        const frameProperty = Object.getOwnPropertyDescriptor(component, 'frames');
        let frames: readonly string[] | undefined;
        if (frameProperty && (!('value' in frameProperty) || frameProperty.value !== undefined)) {
          const value: unknown = frameProperty.value;
          if (placement !== 'working' || !Array.isArray(value)) throw Error('Invalid working indicator.');
          const count: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value;
          if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > 16) throw Error('Invalid working indicator.');
          const copied: string[] = [];
          for (let index = 0; index < count; index++) {
            const frame: unknown = Object.getOwnPropertyDescriptor(value, String(index))?.value;
            if (typeof frame !== 'string' || !frame.trim() || Buffer.byteLength(frame) > 64
              || /[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f]/u.test(frame)) throw Error('Invalid working indicator.');
            copied.push(frame);
          }
          frames = Object.freeze(copied);
        }
        active();
        const entry={owner:extension.id,value:{name:normalized,placement,...(frames ? {frames} : {}),render:(context:ExtensionUIContext)=>{
          const current=()=>{active();if(this.uiComponents.get(normalized)!==entry)throw Error('UI component retired.');};
          current();const text=render(context);current();
          if(typeof text!=='string'||Buffer.byteLength(text)>65536)throw Error('Invalid UI frame.');return text;
        }}};
        const signal=extension.componentLifetime.signal;
        const retire=()=>{signal.removeEventListener('abort',retire);if(this.uiComponents.get(normalized)===entry){this.uiComponents.delete(normalized);this.panelsChanged();}};
        signal.addEventListener('abort',retire,{once:true});
        this.uiComponents.set(normalized,entry);this.panelsChanged();return retire;
      },
      on: (event, handler) => {
        active();
        if (!Object.hasOwn(LIFECYCLE_EVENTS, event)) throw new Error('Unsupported native lifecycle event.');
        if (event === 'provider:transport:response' || event === 'provider:transport:event') {
          const projectCwd=extension.source?.project?extension.source.cwd:undefined;
          const unsubscribe = this.attachLifecycleListener(event, data => {
            const receipt=data as EventMap['provider:transport:response']|EventMap['provider:transport:event'];
            if (this.loaded.get(extension.id) !== extension || receipt.signal.aborted || projectCwd!==undefined&&projectCwd!==receipt.cwd) return;
            return handler(data);
          }, projectCwd);
          extension.cleanups.push(unsubscribe); return unsubscribe;
        }
        const projectCwd=extension.source?.project?extension.source.cwd:undefined;
        let registered=true;
        const selectionObserver=event==='selection:model'||event==='selection:thinking' ? ++this.selectionObserverSequence : undefined;
        const hostSessionEvent=event==='session:activate'||event==='session:deactivate'||selectionObserver!==undefined;
        const scoped=hostSessionEvent||Object.hasOwn(EXECUTION_OBSERVATIONS,event)||SESSION_EVENTS.some(key=>key===event);
        const listener:EventHandler<EventMap[typeof event]>=scoped
          ? async data=>{
            const scope=data&&this.observationScopes.get(data);
            if (selectionObserver!==undefined && selectionObserver>(scope?.selectionAudience ?? 0)) return;
            if (projectCwd===undefined && !scope?.requireAuthorization && !hostSessionEvent) return handler(data);
            const current=()=>registered&&!extension.componentLifetime.signal.aborted&&this.loaded.get(extension.id)===extension&&scope?.current();
            if(scope&&(projectCwd===undefined||scope.cwd===projectCwd)&&current()&&await scope.authorize()===true&&current())await handler(data);
          } : handler;
        this.lifecycle.on(event,listener);
        const detach = () => {registered=false;this.lifecycle.off(event,listener);};
        extension.cleanups.push(detach);
        if (event==='session:deactivate') {
          const observers=extension.reloadObservers??=new Set();
          const observe=(data:EventMap['session:deactivate'])=>handler(data as EventMap[typeof event]);
          observers.add(observe);
          return ()=>{observers.delete(observe);detach();};
        }
        return detach;
      },
      before: (event, handler) => {
        const sessionEvent = event === 'before:session:branch' || event === 'before:session:summary' || event === 'before:session:compaction' || event === 'before:session:compaction:prepare';
        if (sessionEvent && this.loaded.get(extension.id) !== extension) {
          throw new Error('Cannot register branch hooks for an unloaded extension.');
        }
        active();
        if (!Object.hasOwn(BEFORE_EVENTS, event)) throw new Error('Unsupported native execution hook.');
        const hooks = this.beforeHooks.get(event) ?? [];
        if ((sessionEvent || event === 'before:session:select' || isExecutionHook(event) || event === 'before:provider:request' || event === 'before:provider:headers') && hooks.length >= 256) throw new Error('Session branch extension hook limit reached.');
        const componentLifetime = new AbortController();
        const entry: OwnedBeforeHook = {
          owner: extension.id,
          ownerSignal:AbortSignal.any([extension.componentLifetime.signal,componentLifetime.signal]),
          projectCwd:extension.source?.project?extension.source.cwd:undefined,
          value: this.hostCapabilityHook(extension, componentLifetime.signal, handler as unknown as StoredBeforeHook),
        };
        hooks.push(entry);
        this.beforeHooks.set(event, hooks);
        if (sessionEvent) this.refreshBranchBindings(entry.projectCwd);
        const unsubscribe = () => {
          componentLifetime.abort();
          const previous = this.beforeHooks.get(event) ?? [];
          const current = previous.filter(candidate => candidate !== entry);
          if (previous.length === current.length) return;
          if (current.length) this.beforeHooks.set(event, current);
          else this.beforeHooks.delete(event);
          if (sessionEvent) this.refreshBranchBindings(entry.projectCwd);
          if (isExecutionHook(event) || event === 'before:shell' || event === 'before:input' || event === 'before:provider:request' || event === 'before:provider:headers') this.retireExecutionHooks(entry.projectCwd);
        };
        extension.cleanups.push(unsubscribe);
        if (isExecutionHook(event) || event === 'before:shell' || event === 'before:input' || event === 'before:provider:request' || event === 'before:provider:headers') this.retireExecutionHooks(entry.projectCwd);
        return unsubscribe;
      },
      events: this.events,
    };
  }

  private normalizeName(name: string): string {
    const normalized = name.trim().toLowerCase().replace(/^\//, '');
    if (!/^[a-z][a-z0-9:_-]*$/.test(normalized)) {
      throw new Error(`Invalid extension registration name: ${name}`);
    }
    return normalized;
  }

  private registerContribution<T>(registry: Map<string, Owned<T>>, name: string, value: T,
    extension: LoadedExtension, kind: string, lastWins = false, overlay = false): () => void {
    const previous = registry.get(name);
    if (previous && !overlay && (!extension.packageContributions || !this.loaded.get(previous.owner)?.packageContributions || previous.owner === extension.id)) {
      this.assertAvailable(registry, name, kind);
    }
    let names = this.contributionLayers.get(registry);
    if (!names) { names = new Map(); this.contributionLayers.set(registry,names); }
    const entries = names.get(name) ?? [];
    if (entries.some(entry => entry.owner === extension.id)) throw new Error(`Extension ${kind} already registered: ${name}`);
    const entry: Owned<T> = {owner:extension.id,value,order:++this.contributionOrder};
    entries.push(entry);names.set(name,entries);
    registry.set(name, (lastWins ? entries.at(-1)! : entries[0]!) as Owned<T>);
    return () => {
      const index = entries.indexOf(entry);
      if (index < 0) return;
      entries.splice(index,1);
      if (!entries.length) { names!.delete(name);registry.delete(name); }
      else registry.set(name,(lastWins ? entries.at(-1)! : entries[0]!) as Owned<T>);
    };
  }

  private assertAvailable<T>(registry: Map<string, Owned<T>>, name: string, kind: string): void {
    if (registry.has(name)) throw new Error(`Extension ${kind} already registered: ${name}`);
  }

}
