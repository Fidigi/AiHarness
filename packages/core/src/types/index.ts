// ============================================================
// Core Types for AiHarness
// ============================================================

/** Message role in a conversation */
export type Role = 'user' | 'assistant' | 'system' | 'tool';

/** Current on-disk and API session schema. Legacy JSONL entries have no version. */
export const SESSION_SCHEMA_VERSION = 2 as const;

/** A normalized model-requested tool call. */
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  /** Sensitive opaque native continuation data, not a fabricated or portable signature. */
  thoughtSignature?: string;
}

/** Normalized token and cost accounting. All counters are optional when unavailable. */
export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  /** Optional subsets of outputTokens; never added again to totalTokens. */
  reasoningTokens?: number;
  imageOutputTokens?: number;
  totalTokens?: number;
  costUsd?: number;
}

/** Rich message blocks. `Message.content` remains the plain-text compatibility view. */
export type MessageContentBlock =
  | { type: 'text'; text: string; textSignature?: string }
  | { type: 'reasoning'; text: string; durationMs?: number; thinkingSignature?: string; redacted?: boolean }
  | {
      type: 'image';
      mediaType: string;
      name?: string;
      size?: number;
      /** A data URL or server-managed attachment URL. */
      url: string;
      width?: number;
      height?: number;
    }
  | { type: 'tool_call'; id: string; name: string; input: unknown; thoughtSignature?: string }
  | {
      type: 'tool_result';
      toolCallId: string;
      name?: string;
      content: string;
      /** Bounded inert native structured result; plain-text compatibility remains in content. */
      structuredContent?: unknown;
      /** Complete result retained when `content` was bounded for the model context. */
      fullContent?: string;
      isError?: boolean;
      truncated?: boolean;
      downloadUrl?: string;
    }
  | {
      type: 'command';
      command: string;
      cwd: string;
      output?: string;
      status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
      exitCode?: number;
      durationMs?: number;
      excludedFromContext?: boolean;
      truncated?: boolean;
      downloadUrl?: string;
    };

/** A command persisted independently from chat messages. */
export interface ShellCommandRecord {
  id: string;
  command: string;
  cwd: string;
  timestamp: Date;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  /** Previous durable session entry, when known. */
  parentEntryId?: string;
  output?: string;
  exitCode?: number;
  durationMs?: number;
  excludedFromContext?: boolean;
  truncated?: boolean;
  downloadPath?: string;
  fullOutputError?: string;
}

/** A single message in a conversation. */
export interface Message {
  id: string;
  role: Role;
  /** Plain-text compatibility representation used by providers and legacy clients. */
  content: string;
  timestamp: Date;
  blocks?: MessageContentBlock[];
  toolCalls?: ToolCall[];
  toolCallId?: string;
  name?: string;
  isError?: boolean;
  provider?: string;
  model?: string;
  /** API recorded at generation time, never inferred when replaying legacy history. */
  api?: string;
  usage?: TokenUsage;
  durationMs?: number;
  parentMessageId?: string;
  agentId?: string;
  metadata?: Record<string, unknown>;
}

/** Configuration for an AI provider */
export interface ProviderConfig {
  /** Built-in provider type or an operator-defined provider id. */
  type: ProviderType | string;
  apiKey?: string;
  /** Explicit Kimi Coding credential transport; absent keeps API-key authentication. */
  kimiAuthMode?: 'api-key' | 'oauth';
  /** Vertex Cloud API key is explicit; absence preserves the existing Bearer transport. */
  vertexAuthMode?: 'api-key' | 'bearer';
  model?: string;
  baseUrl?: string;
  /** Explicit Azure protocol or native per-model v1 dispatch; absence preserves legacy endpoints and recognizes /openai/v1. */
  azureApi?: 'completions' | 'responses' | 'native';
  azureDeploymentMap?: Readonly<Record<string, string>>;
  /** Identify AiHarness CLI on OpenRouter, OpenCode Zen/Go and NVIDIA chat requests only. */
  cliAttribution?: boolean;
  /** Read the llama.cpp inference catalogue on an explicit, direct loopback LocalProvider. */
  llamaCppRouter?: boolean;
  /** Shared network settings resolved from agent settings. */
  transport?: 'auto' | 'sse' | 'websocket' | 'websocket-cached';
  httpProxy?: string;
  httpIdleTimeoutMs?: number;
  websocketConnectTimeoutMs?: number;
  requestTimeoutMs?: number;
  providerMaxRetries?: number;
  providerMaxRetryDelayMs?: number;
  [key: string]: unknown;
}

/** Capabilities advertised by a model catalogue entry. */
export interface ModelCapabilities {
  reasoning: boolean;
  imageInput: boolean;
  toolCalls: boolean;
}

export interface ModelPricing {
  inputPerMillion?: number;
  outputPerMillion?: number;
  cacheReadPerMillion?: number;
  cacheWritePerMillion?: number;
}

export type ProviderDialect = 'openai' | 'openai-completions' | 'openai-responses' | 'anthropic' | 'google' | 'mistral-conversations' | 'openrouter' | 'cloudflare-workers-ai' | 'cerebras' | 'deepseek' | 'groq' | 'zai' | 'moonshot' | 'nvidia'
  | 'ant-ling' | 'baseten' | 'fireworks' | 'huggingface' | 'kimi-coding' | 'meta' | 'minimax' | 'minimax-cn'
  | 'opencode-go' | 'opencode' | 'together' | 'xai' | 'xiaomi' | 'moonshot-cn'
  | 'qwen-token-plan' | 'qwen-token-plan-cn' | 'qwen-token-plan-individual'
  | 'xiaomi-token-plan-ams' | 'xiaomi-token-plan-cn' | 'xiaomi-token-plan-sgp' | 'zai-coding-cn' | 'typesafe' | 'cloudflare-ai-gateway' | 'vercel-ai-gateway';

/** Public metadata for an operator-managed provider. Header values and credentials never cross the API. */
export interface CustomProviderDefinition {
  id: string;
  name: string;
  baseUrl: string;
  dialect: ProviderDialect;
  configured: boolean;
  headerNames: string[];
  modelCount: number;
  createdAt: string;
  updatedAt: string;
}

export type ProviderAuthMethod = 'none' | 'api-key' | 'environment' | 'oauth';

export interface ProviderAuthStatus {
  type: string;
  name: string;
  configured: boolean;
  connected: boolean;
  method: ProviderAuthMethod;
  environmentVariable?: string;
  reconnectSupported: boolean;
  disconnectSupported: boolean;
  usage?: {
    requests?: number;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    totalTokens?: number;
    costUsd?: number;
  };
  lastCheckedAt?: string;
  error?: string;
}

export interface CustomModelDefinition {
  key: string;
  provider: string;
  id: string;
  name: string;
  capabilities: ModelCapabilities;
  contextWindow?: number;
  maxOutputTokens?: number;
  pricing?: ModelPricing;
  compatibility?: Record<string, boolean | number | string>;
  createdAt: string;
  updatedAt: string;
}

export type ModelCatalogSource = 'published' | 'configured' | 'discovered' | 'custom' | 'virtual';

/** A non-secret model descriptor returned by the server catalogue. */
export interface ModelCatalogEntry {
  /** Stable provider-qualified identifier used by enabled-model settings. */
  key: string;
  provider: string;
  id: string;
  name: string;
  available: boolean;
  enabled: boolean;
  source: ModelCatalogSource;
  /** Published API, overridden by a declared live provider binding when configured. */
  api?: string;
  capabilities: ModelCapabilities;
  contextWindow?: number;
  maxOutputTokens?: number;
  pricing?: ModelPricing;
  compatibility?: Record<string, boolean | number | string>;
}

export interface ProviderModelCatalog {
  provider: string;
  configured: boolean;
  models: ModelCatalogEntry[];
}

export interface ModelCatalog {
  updatedAt: string;
  enabledScope: ConfigurationScope | 'default' | 'environment';
  enabledSource: string;
  providers: ProviderModelCatalog[];
}

export type SkillCatalogScope = 'global' | 'project' | 'path' | 'package';

/** Non-secret metadata for a discovered Agent Skills specification document. */
export interface SkillCatalogEntry {
  key: string;
  name: string;
  description: string;
  version?: string;
  scope: SkillCatalogScope;
  source: string;
  filePath: string;
  trusted: boolean;
  defaultModelInvocable: boolean;
  modelInvocable: boolean;
  /** Core discovery provenance; contains metadata only, never resource contents. */
  provenance?: {
    scope: 'user' | 'project' | 'temporary';
    source: 'auto' | 'settings' | 'package' | 'cli';
    origin: 'top-level';
    path: string;
    selector: string;
    trusted: boolean;
  };
}

/** Explicit, freshly authorized Markdown read; never a generic file capability. */
export interface SkillContent {
  key: string;
  relativePath: string;
  markdown: string;
  fragment?: string;
}

export interface SkillDiagnostic {
  code: string;
  message: string;
  path?: string;
}

export interface SkillCatalog {
  updatedAt: string;
  projectId: string;
  cwd: string;
  projectTrusted: boolean;
  enabledScope: ConfigurationScope | 'default' | 'environment';
  enabledSource: string;
  skills: SkillCatalogEntry[];
  errorCount: number;
  diagnostics?: SkillDiagnostic[];
}

export interface SkillRegistryEntry {
  id: string;
  name: string;
  description: string;
  version: string;
  downloadUrl: string;
  sha256: string;
  homepage?: string;
  installed?: { scope: 'global' | 'project'; version?: string; updateAvailable: boolean };
}

export interface SkillRegistry {
  source: string;
  updatedAt: string;
  entries: SkillRegistryEntry[];
  error?: string;
}

export type PluginScope = 'global' | 'project';
export type PluginSourceType = 'npm' | 'git' | 'path';
export type PluginResourceKind = 'extension' | 'skill' | 'prompt' | 'theme';

/** Optional package-level selectors. Omitted kinds keep all manifest-approved resources. */
export type PluginResourceFilters = Partial<Record<`${PluginResourceKind}s`, string[]>>;

export interface PluginResourceCounts {
  extensions: number;
  skills: number;
  prompts: number;
  themes: number;
}

/** Public plugin diagnostics never contain command output, credentials, or resource contents. */
export interface PluginDiagnostic {
  severity: 'warning' | 'error';
  code: string;
  message: string;
  source?: string;
  path?: string;
}

export interface PluginResourceInfo {
  kind: PluginResourceKind;
  name: string;
  /** Safe display path; package resource contents are never returned by the catalogue. */
  path: string;
  relativePath: string;
}

export interface PluginPackageInfo {
  /** Runtime-selected declaration/cache; edit its source configuration instead of package administration. */
  configurationSource?: string;
  key: string;
  source: string;
  sourceType: PluginSourceType;
  scope: PluginScope;
  enabled: boolean;
  trusted: boolean;
  canCheckForUpdates: boolean;
  installedPath?: string;
  packageName?: string;
  version?: string;
  configuredVersion?: string;
  description?: string;
  installedRevision?: string;
  counts: PluginResourceCounts;
  resources: PluginResourceInfo[];
  /** User filters can only narrow resources already allowed by the package manifest. */
  resourceFilters?: PluginResourceFilters;
  diagnostics: PluginDiagnostic[];
  status: 'active' | 'installed' | 'missing' | 'disabled' | 'error';
  /** Executable extension changes cannot be applied by a metadata-only resource reload. */
  restartRequired: boolean;
  installedAt: string;
  updatedAt: string;
}

export interface PluginStandaloneExtensionInfo extends PluginResourceInfo {
  kind: 'extension';
  scope: PluginScope;
  enabled: boolean;
  trusted: boolean;
}

export interface PluginUpdateOutcome {
  key: string;
  source: string;
  scope: PluginScope;
  state: 'updated' | 'skipped' | 'failed' | 'cancelled' | 'not-attempted';
  reason?: 'pinned' | 'untrusted' | 'configuration-managed';
  /** Fixed code only; command output, arbitrary exception text and credentials never escape. */
  code?: 'PLUGIN_UPDATE_FAILED' | 'PROJECT_TRUST_REQUIRED' | 'INVALID_PLUGIN_NPM_COMMAND' | 'PLUGIN_NOT_FOUND' | 'PLUGIN_OPERATION_ABORTED';
}

export interface PluginReleaseNoteEntry {
  version: string;
  /** Inert publisher-provided Markdown, not generated or reviewed by AiHarness. */
  markdown: string;
}

export interface PluginPackageReleaseNotes {
  key: string;
  source: string;
  scope: PluginScope;
  configurationSource?: string;
  packageName?: string;
  version?: string;
  changelogPath?: string;
  state: 'available' | 'missing' | 'disabled' | 'unavailable' | 'unsupported-version';
  entries: PluginReleaseNoteEntry[];
}

export interface PluginReleaseNotes {
  cwd: string;
  projectId: string;
  /** More selected candidates existed than this bounded read examined. */
  truncated: boolean;
  packages: PluginPackageReleaseNotes[];
}

export interface PluginReleaseNotesStatus extends Omit<PluginReleaseNotes, 'packages'> {
  packages: Array<PluginPackageReleaseNotes & {
    receipt: string;
    firstEncounter: boolean;
    unreadEntries: PluginReleaseNoteEntry[];
  }>;
}

export interface PluginCatalog {
  /** Present only on the explicit update-all result, never persisted or attached to passive catalogue reads. */
  updateBatch?: { outcomes: PluginUpdateOutcome[]; cancelled: boolean };
  updatedAt: string;
  generation: number;
  cwd: string;
  projectId: string;
  projectTrusted: boolean;
  projectResourcesLoaded: boolean;
  packages: PluginPackageInfo[];
  standaloneExtensions: PluginStandaloneExtensionInfo[];
  totals: PluginResourceCounts;
  diagnostics: PluginDiagnostic[];
}

export interface PluginEnableChange {
  key: string;
  scope: PluginScope;
  enabled: boolean;
}

export interface PluginEnableOutcome extends PluginEnableChange {
  state: 'changed' | 'unchanged' | 'failed';
  code?: 'PLUGIN_NOT_FOUND' | 'PROJECT_TRUST_REQUIRED';
  /** Fixed, value-free diagnostic suitable for administrative clients. */
  message?: string;
}

export interface PluginEnableBatchResult {
  catalog: PluginCatalog;
  outcomes: PluginEnableOutcome[];
  /** Executable changes remain pending until the explicit runtime reload action succeeds. */
  reloadRequired: boolean;
}

export type PluginUpdateState = 'update-available' | 'up-to-date' | 'unsupported' | 'error';

export interface PluginUpdateResult {
  key: string;
  source: string;
  scope: PluginScope;
  displayName: string;
  type: PluginSourceType;
  state: PluginUpdateState;
  installedVersion?: string;
  availableVersion?: string;
  message?: string;
}

export interface PluginReloadResult {
  /** A committed partial package generation may still report skipped extensions. */
  committed?: boolean;
  errors?: Array<{path:string;message:string}>;
  packageWarnings?: Array<{source:string;reason:string}>;
  reloadedAt: string;
  generation: number;
  sessionId?: string;
  resourceCounts: PluginResourceCounts;
  restartRequired: boolean;
  message: string;
}

export type SubagentProfileKind = 'explore' | 'general' | 'plan' | 'custom';

/** A reusable, non-secret execution policy for a child agent. */
export interface SubagentProfile {
  id: string;
  name: string;
  description: string;
  instructions: string;
  kind: SubagentProfileKind;
  enabled: boolean;
  builtIn: boolean;
  tools: string[];
  skills: string[];
  extensions: string[];
  model?: string;
  thinking?: Session['thinking'];
  maxTurns: number;
  inheritContext: boolean;
  background: boolean;
}

export interface SubagentConfiguration {
  updatedAt: string;
  projectId?: string;
  cwd?: string;
  scope: 'global' | 'project';
  source: string;
  engineEnabled: boolean;
  maxConcurrency: number;
  profiles: SubagentProfile[];
}

export type SubagentRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'stopped';

/** Public state for one child-agent execution. */
export interface SubagentRunSnapshot {
  id: string;
  parentSessionId: string;
  childSessionId: string;
  workspaceId?: string;
  profileId: string;
  profileName: string;
  task: string;
  provider: string;
  model?: string;
  status: SubagentRunStatus;
  phase: string;
  background: boolean;
  attention: boolean;
  turn: number;
  maxTurns: number;
  startedAt: string;
  completedAt?: string;
  output?: string;
  error?: string;
}

/** Supported AI provider types */
export type { CodemodeCall, CodemodeProgress, CodemodeDetails } from './codemode.js';

export enum ProviderType {
  OPENAI = 'openai',
  ANTHROPIC = 'anthropic',
  GOOGLE = 'google',
  CEREBRAS = 'cerebras',
  MISTRAL_CONVERSATIONS = 'mistral-conversations',
  AZURE = 'azure',
  BEDROCK = 'bedrock',
  VERTEX = 'vertex',
  LOCAL = 'local',
  CUSTOM = 'custom',
  MOCK = 'mock',
}

/** Explicit attachment of a server-previewed conversation excerpt. */
export interface SessionQuoteSelection {
  sessionId: string;
  revision: string;
  /** Explicit foreign source checkout; absence binds the source to the destination checkout. */
  sourceCwd?: string;
}

export interface SessionQuotePreview extends SessionQuoteSelection {
  title: string;
  text: string;
  truncated: boolean;
}

/** A session represents a conversation thread. Optional fields preserve v1 callers. */
export interface Session {
  id: string;
  schemaVersion?: typeof SESSION_SCHEMA_VERSION;
  title?: string;
  messages: Message[];
  commands?: ShellCommandRecord[];
  createdAt: Date;
  updatedAt: Date;
  providerConfig?: ProviderConfig;
  metadata?: Record<string, unknown>;
  parentId?: string; // For tree/fork structure
  branchId?: string; // Group related sessions (e.g., forks of same conversation)
  activeLeafId?: string;
  parentAgentId?: string;
  agentId?: string;
  cwd?: string;
  workspaceId?: string;
  gitBranch?: string;
  model?: string;
  thinking?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  toolPreset?: 'configured' | 'chat-only' | 'read-only' | 'default' | 'full';
  /** Explicit per-session override. Undefined inherits the effective scoped policy. */
  autoCompaction?: boolean;
  usage?: TokenUsage;
}

/** Prompt template for reuse */
export interface PromptTemplate {
  id: string;
  name: string;
  description?: string;
  content: string;
  variables?: string[];
}

/** Skill definition */
export interface Skill {
  id: string;
  name: string;
  version: string;
  description?: string;
  entryPoint: string;
  configSchema?: Record<string, unknown>;
}

/** Extension hook point */
export interface ExtensionHook {
  name: string;
  priority?: number;
  handler: (context: unknown) => Promise<unknown> | unknown;
}

export type ConfigurationScope = 'global' | 'project' | 'session';

/** Non-secret settings that can be layered by scope. */
export interface ScopedConfigurationValues {
  provider?: string;
  model?: string;
  thinking?: Session['thinking'];
  thinkingBudgets?: import('../providers/thinking-budgets.js').ThinkingBudgets;
  toolPreset?: Session['toolPreset'];
  autoCompaction?: boolean;
  /** Web presentation only. Project keys override the corresponding global choice. */
  notices?: Partial<import('../providers/cache-notices.js').TranscriptNoticeSettings>;
  /** Legacy global Web display switch, read only for migration. */
  showCacheMissNotices?: boolean;
  steeringMode?: import('../config/agent-settings.js').AgentQueueMode;
  followUpMode?: import('../config/agent-settings.js').AgentQueueMode;
  enabledModels?: string[];
  enabledSkills?: string[];
  enabledPlugins?: string[];
  enabledTools?: string[];
  powershellEnabled?: boolean;
  codemodeEnabled?: boolean;
  codemodeMode?: 'on' | 'only';
  codemodeInlineBudget?: number;
  codemodeLimits?: import('../config/codemode-limits.js').ConfiguredCodemodeLimits;
  systemPrompt?: string;
}

export interface ConfigurationProvenance<T = unknown> {
  value: T;
  scope: ConfigurationScope | 'default' | 'environment';
  source: string;
}

export interface EffectiveConfiguration {
  values: ScopedConfigurationValues;
  provenance: Partial<Record<keyof ScopedConfigurationValues, ConfigurationProvenance>>;
}

export interface ToolSettingsEntry {
  name: string;
  description: string;
  extensionId: string;
  enabled: boolean;
  available: boolean;
  unavailableReason?: string;
  disabledReason?: 'chat-only' | 'read-only' | 'not-selected' | 'hidden' | 'automatic' | 'sandbox-unavailable';
}

export interface ToolSettings {
  scope: ConfigurationScope | 'default' | 'environment';
  source: string;
  preset: Session['toolPreset'];
  powershellAvailable: boolean;
  powershellEnabled: boolean;
  codemode?: {
    enabled: boolean;
    mode: 'on' | 'only';
    inlineBudget: number;
    limits?: import('../config/codemode-limits.js').ConfiguredCodemodeLimits;
    selfTest: { state: 'passed' | 'failed' | 'not-run'; engine: 'QuickJS' };
  };
  tools: ToolSettingsEntry[];
}

/** Configuration for the entire application */
export interface AppConfig {
  defaultProvider: ProviderConfig;
  sessionsDir: string;
  theme?: 'dark' | 'light';
  terminal?: TerminalConfig;
  web?: WebConfig;
}

/** CLI-specific configuration */
export interface TerminalConfig {
  theme?: string;
  keybindingsPath?: string;
  autoSaveInterval?: number; // milliseconds
}

/** A single keyboard shortcut definition */
export interface KeyBinding {
  /** Unique identifier for the binding */
  id: string;
  /** The key sequence (e.g., 'ctrl+c', 'alt+d') */
  keys: string[];
  /** Description of what this binding does */
  description?: string;
  /** Application action identifier resolved at runtime. */
  action?: string;
  /** Whether to prevent default browser/terminal behavior */
  preventDefault?: boolean;
}

/** Runtime context passed to a keybinding handler. */
export interface KeyBindingContext {
  event?: unknown;
  currentInput?: string;
  isStreaming: boolean;
}

/** Registry entry for a keybinding handler */
export interface KeyBindingHandler {
  /** The key sequence to match (e.g., 'ctrl+c') */
  keys: string[];
  /** Human-readable action description. */
  description?: string;
  /** Handler function that receives the event context */
  handler: (context: KeyBindingContext) => void | Promise<void>;
  /** Optional condition for when this binding is active */
  when?: () => boolean;
}

/** Web server configuration */
export interface WebConfig {
  port: number;
  host?: string;
  corsOrigins?: string[];
}
