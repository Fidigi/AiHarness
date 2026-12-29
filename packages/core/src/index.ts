// ============================================================
// Core Package - Main Entry Point
// ============================================================

// Public contract versions and types
export {
  AI_HARNESS_CORE_API_VERSION,
  AI_HARNESS_EXTENSION_API_VERSION,
} from './public-api-version.js';
export * from './types/index.js';
export * from './types/resource-batches.js';
export * from './sdk/index.js';

// Explicit model-owned media preparation (hosts choose prompt/tool persistence policy).
export { prepareMessageImages, resolveRoutedImageTarget } from './media/message-images.js';
export { ownMessageBlocks, type InputMessageBlock } from './sessions/message-blocks.js';
export { prepareModelImage, prepareRasterPreview, type RasterPreview } from './media/image-preparation.js';
export type { PreparedModelImage, ImageResizeLimits } from './media/image-preparation.js';

// Providers
export { configuredNativeAdapters } from './providers/configured-native.js';
export { azureEnvironmentConfig } from './providers/azure-config.js';
export { vertexEnvironmentConfig, resolveVertexAdcEnvironment } from './providers/vertex-config.js';
export { beginXaiDeviceLogin, refreshXaiToken } from './providers/xai-oauth.js';
export type { XaiOAuthIdentity, XaiOAuthCredential, XaiOAuthCredentialSource, XaiOAuthOptions, XaiDeviceLogin } from './providers/xai-oauth.js';
export { beginMetaDeviceLogin, refreshMetaApiKey, MetaOAuthSetupRequiredError } from './providers/meta-oauth.js';
export type { MetaOAuthIdentity, MetaOAuthCredential, MetaOAuthCredentialSource, MetaOAuthOptions, MetaDeviceLogin } from './providers/meta-oauth.js';
export { beginAnthropicBrowserLogin, beginAnthropicCopyCodeLogin, refreshAnthropicToken } from './providers/anthropic-oauth.js';
export type { AnthropicOAuthIdentity, AnthropicOAuthCredential, AnthropicOAuthCredentialSource, AnthropicOAuthOptions, AnthropicBrowserOAuthOptions, AnthropicLogin } from './providers/anthropic-oauth.js';
export type { AnthropicProviderConfig, VertexProviderConfig, BedrockProviderConfig } from './providers/index.js';
export type { VertexAdcConfig } from './providers/vertex-adc.js';
export type { BedrockProfileConfig } from './providers/bedrock-profile.js';
export type { BedrockEcsConfig } from './providers/bedrock-ecs.js';
export type { BedrockWebIdentityConfig } from './providers/bedrock-web-identity.js';
export { resolveBedrockProfileEnvironment } from './providers/bedrock-profile.js';
export { resolveBedrockCredentialsEnvironment } from './providers/bedrock-config.js';
export type { AnthropicFederationConfig } from './providers/anthropic-federation.js';
export type { CloudflareWorkersAiConfig } from './providers/index.js';
export type { AiGatewayConfig } from './providers/ai-gateways.js';
export * from './providers/specialized-models.js';
export type { ClassificationQuestion, QuestionClassificationRequest, QuestionClassificationResult } from './providers/classification-questions.js';
export type { NativeClassifierQuestion, NativeClassifierRequest, NativeClassifierAnswer, NativeClassifierResult } from './providers/native-classification.js';
export type { NativeImageContent, NativeImageRequest, NativeImageResult } from './providers/openrouter-images.js';
export type { CerebrasProfile } from './providers/cerebras.js';
export type { DeepSeekProfile } from './providers/deepseek.js';
export type { GroqProfile } from './providers/groq.js';
export type { ZaiProfile } from './providers/zai.js';
export type { MoonshotProfile } from './providers/moonshot.js';
export type { NvidiaProfile } from './providers/nvidia.js';
export type { MiniMaxProfile } from './providers/minimax.js';
export type { OpenCodeGoProfile } from './providers/opencode-go.js';
export type { OpenCodeProfile } from './providers/opencode.js';
export type { KimiCodingProfile } from './providers/kimi-coding.js';
export type { KimiCodingOAuthProviderConfig } from './providers/index.js';
export { getKimiCodingOAuthConfig, beginKimiCodingDeviceLogin } from './providers/kimi-coding-oauth.js';
export type { KimiCodingOAuthConfig, KimiCodingOAuthIdentity, KimiCodingOAuthCredential, KimiCodingOAuthOptions, KimiCodingDeviceLogin, KimiCodingOAuthCredentialSource } from './providers/kimi-coding-oauth.js';
export { OAuthDeviceClient } from './providers/oauth-device.js';
export type { OAuthDeviceConfig, OAuthDevicePrompt, OAuthDeviceCredential } from './providers/oauth-device.js';
export { beginOpenRouterLogin } from './providers/openrouter-oauth.js';
export type { OpenRouterLogin, OpenRouterOAuthOptions } from './providers/openrouter-oauth.js';
export { getGitHubCopilotOAuthConfig, getGitHubCopilotBaseUrl, exchangeGitHubCopilotToken } from './providers/github-copilot-oauth.js';
export type { GitHubCopilotOAuthCredential } from './providers/github-copilot-oauth.js';
export { getOpenAICodexOAuthConfig, beginOpenAICodexDeviceLogin, beginOpenAICodexBrowserLogin, refreshOpenAICodexToken } from './providers/openai-codex-oauth.js';
export type { OpenAICodexOAuthCredential, OpenAICodexOAuthOptions, OpenAICodexDeviceLogin, OpenAICodexBrowserLogin } from './providers/openai-codex-oauth.js';
export { OPENAI_CODEX_MODELS } from './providers/openai-codex.js';
export type { OpenAICodexModel, OpenAICodexChatOptions } from './providers/openai-codex.js';
export { GITHUB_COPILOT_MODELS, githubCopilotAccountSelection } from './providers/github-copilot.js';
export type { GitHubCopilotApi, GitHubCopilotModel, GitHubCopilotChatOptions } from './providers/github-copilot.js';
export type { MetaProfile } from './providers/meta.js';
export type { XaiProfile } from './providers/xai.js';
export type { AntLingProfile, AntLingChatProfile } from './providers/ant-ling.js';
export type { HuggingFaceProfile } from './providers/huggingface.js';
export type { XiaomiProfile } from './providers/xiaomi.js';
export type { TokenPlanId, TokenPlanProfile } from './providers/token-plans.js';
export { TOKEN_PLAN_MODELS, TOKEN_PLAN_BASE_URLS } from './providers/token-plans.js';
export type { FireworksProfile } from './providers/fireworks.js';
export type { TogetherProfile } from './providers/together.js';
export type { BasetenProfile } from './providers/baseten.js';
export {
  AiProvider,
  ProviderFactory,
  OpenAiProvider,
  OpenAiResponsesProvider,
  OpenAiMixedProvider,
  OPENAI_RESPONSE_MODELS,
  CloudflareAiGatewayProvider, VercelAiGatewayProvider,
  CLOUDFLARE_AI_GATEWAY_MODELS, VERCEL_AI_GATEWAY_MODELS, VERCEL_AI_GATEWAY_CLASSIFIER_MODELS,
  AzureProvider,
  AzureResponsesProvider,
  AzureCompletionsProvider,
  MistralProvider,
  TypesafeProvider,
  TYPESAFE_CLASSIFIER_MODEL,
  CloudflareWorkersAiProvider,
  CLOUDFLARE_CLASSIFIER_MODELS,
  CloudflareWorkersAiChatProvider,
  CloudflareWorkersAiMixedProvider,
  CLOUDFLARE_CHAT_MODELS,
  OpenAiDecisionsProvider,
  OPENAI_DECISIONS_MODEL,
  OpenRouterCompletionsProvider,
  OPENROUTER_COMPLETION_MODELS,
  XiaomiProvider,
  XIAOMI_MODELS,
  TokenPlanProvider,
  QwenTokenPlanProvider,
  QwenTokenPlanCnProvider,
  QwenTokenPlanIndividualProvider,
  XiaomiTokenPlanAmsProvider,
  XiaomiTokenPlanCnProvider,
  XiaomiTokenPlanSgpProvider,
  ZaiCodingCnProvider,
  HuggingFaceProvider,
  HUGGINGFACE_MODELS,
  FireworksProvider,
  FIREWORKS_MODELS,
  TogetherProvider,
  TOGETHER_MODELS,
  BasetenProvider,
  BASETEN_MODELS,
  AntLingProvider,
  ANT_LING_MODELS,
  ANT_LING_CHAT_MODELS,
  CerebrasProvider,
  CEREBRAS_MODELS,
  DeepSeekProvider,
  DEEPSEEK_MODELS,
  GroqProvider,
  GROQ_MODELS,
  ZaiProvider,
  MoonshotProvider,
  MoonshotCnProvider,
  NvidiaProvider,
  MiniMaxProvider,
  MINIMAX_MODELS,
  MiniMaxCnProvider,
  MINIMAX_CN_MODELS,
  GitHubCopilotProvider,
  OpenAICodexProvider,
  OpenCodeGoProvider,
  OPENCODE_GO_MODELS,
  OpenCodeProvider,
  OPENCODE_MODELS,
  OPENCODE_CLASSIFIER_MODELS,
  KimiCodingProvider,
  KimiCodingOAuthProvider,
  KIMI_CODING_MODELS,
  MetaProvider,
  MetaOAuthProvider,
  META_MODELS,
  XaiProvider,
  XaiOAuthProvider,
  XAI_MODELS,
  ZAI_MODELS,
  MOONSHOT_MODELS,
  MOONSHOT_CN_MODELS,
  NVIDIA_MODELS,
  OpenRouterMessagesProvider,
  OPENROUTER_MESSAGE_MODELS,
  OpenRouterProvider,
  OpenRouterImagesProvider,
  OPENROUTER_IMAGE_MODELS,
  OpenRouterClassifiersProvider,
  OPENROUTER_CLASSIFIER_MODELS,
  getOpenAiResponsesTransportStats,
  resetOpenAiResponsesTransportStats,
  AnthropicProvider,
  AnthropicOAuthProvider,
  isNativeAnthropicOAuthProvider,
  GeminiProvider,
  VertexGeminiProvider,
  BedrockProvider,
  bedrockCredentialConfig,
  LocalProvider,
  MockProvider,
  normalizeProviderUsage,
} from './providers/index.js';

export {
  acquireProviderWebSocket,
  closeProviderNetworkDispatchers,
  createProviderNetworkScope,
  fetchProviderResponse,
  PROVIDER_NETWORK_SCOPE,
  ProviderNetworkError,
} from './providers/provider-network.js';
export type {
  AcquireProviderWebSocketOptions,
  ProviderFetchOptions,
  ProviderNetworkScope,
  ProviderWebSocket,
  ProviderWebSocketFactory,
  ProviderWebSocketLease,
} from './providers/provider-network.js';
export {
  CredentialRedactor,
  ProviderCredentialError,
  ProviderCredentialService,
  providerCredentialEnvironmentKeys,
  redactCredentialText,
} from './providers/credentials.js';
export type {
  CredentialRedactionStream,
  ProviderApiKeyCredential,
  ProviderCredential,
  ProviderCredentialDescriptor,
  ProviderCredentialServiceOptions,
  ProviderCredentialSource,
  ProviderOAuthCredential,
  ProviderOAuthRefreshConfig,
  ResolvedProviderCredential,
  ResolveProviderCredentialOptions,
} from './providers/credentials.js';

export type {
  ChatResponse,
  OpenAiResponsesTransportStats,
  StreamEvent,
  StreamChunkCallback,
  ChatOptions,
  ResponsesChatOptions,
  AnthropicChatOptions,
  GoogleChatOptions,
  BedrockChatOptions,
  AzureCompletionsChatOptions,
  ChatToolDefinition,
  ThinkingLevel,
  ThinkingBudgets,
} from './providers/index.js';
export { copyThinkingBudgets } from './providers/thinking-budgets.js';
export { VirtualModelRegistry, VirtualModelRoutingError, resolveVirtualModelFallback } from './providers/virtual-models.js';
export type { VirtualModelDefinition, VirtualModelRequest, VirtualModelContext, VirtualModelReason, PhysicalModelSelection } from './providers/virtual-models.js';
export { CacheWarmer, DEFAULT_CACHE_WARMING_MODE, getCacheWarmingDelayMs, evaluateCacheWarming, getSessionCacheWarmer, getSessionCacheWarmingStatus, disposeSessionCacheWarmers } from './providers/cache-warmer.js';
export type { CacheWarmingMode, CacheWarmingDecision, CacheWarmingStatus, CacheWarmRequest } from './providers/cache-warmer.js';
export { getCacheWarmUsage, getCacheTranscriptNotices, getTranscriptNotices, TRANSCRIPT_NOTICE_SETTING } from './providers/cache-notices.js';
export type { CacheWarmUsage, CacheTranscriptNotice, TranscriptNotice, TranscriptNoticeSettings } from './providers/cache-notices.js';
export {
  PUBLISHED_MODEL_METADATA_VERSION,
  PUBLISHED_THINKING_LEVELS,
  getPublishedProviders,
  getPublishedModels,
  getPublishedModelMetadata,
  calculatePublishedModelCost,
  getSupportedThinkingLevels,
  clampPublishedThinkingLevel,
  inferModelCapabilities,
} from './providers/model-metadata.js';
export { getCustomModelEditorSchema } from './providers/model-editor-schema.js';
export { getProviderPublishedModel, getProviderPublishedModels, getProviderPublication, getWithdrawnChatModel, readPublishedProviderApi } from './providers/provider-model-metadata.js';
export type {
  PublishedModelMetadata,
  PublishedThinkingLevel,
  PricedTokenUsage,
} from './providers/model-metadata.js';
export { CONFIGURABLE_CODEMODE_LIMITS, validateCodemodeLimits, resolveCodemodeLimits } from './config/codemode-limits.js';
export type { ConfiguredCodemodeLimits } from './config/codemode-limits.js';
export {
  loadAgentSettings,
  getAgentSettingsEditorSchema,
  mergeAgentSettings,
  resolveAgentCompactionContextWindow,
  resolveAgentCompactionSettings,
  resolveAgentDefaultTools,
  resolveAgentProviderNetworkSettings,
  resolveAgentResourcePaths,
  resolveAgentResourceSelectors,
  resolveAgentSettingsPath,
  selectAgentResourcePaths,
  resolveAgentThinkingLevel,
} from './config/agent-settings.js';
export type {
  LoadAgentSettingsOptions,
  AgentCacheWarmingMode,
  AgentCompactionModelOverride,
  AgentCompactionSettings,
  AgentPackageSource,
  AgentPackageSourceObject,
  AgentProviderNetworkSettings,
  AgentQueueMode,
  AgentResourcePathField,
  AgentRetrySettings,
  AgentSettingProvenance,
  AgentSettings,
  AgentSettingsDiagnostic,
  AgentSettingsScope,
  AgentTuiMode,
  ResolvedAgentSettings,
} from './config/agent-settings.js';
export {
  buildProviderModelCatalog,
  collectProviderModelCatalog,
  createProtocolModelDescriptor,
  discoverProviderModelIds,
  filterModels,
  flattenModelCatalog,
  isValidModelId,
  resolveModelReference,
  resolveModelScope,
  toProtocolModelDescriptor,
} from './providers/model-catalog.js';
export type {
  CollectModelCatalogOptions,
  ModelDiscoveryOptions,
  ModelIdentity,
  ModelScopeDiagnostic,
  ModelScopeResult,
  ProtocolModelDescriptor,
  ProviderModelState,
  ResolvedModel,
  ScopedModel,
} from './providers/model-catalog.js';

// Sessions
export { SessionBranchCancelledError } from './sessions/session-branch-admission.js';
export type { SessionBranchEvent, SessionBranchHook, SessionBranchOptions, SessionNavigationLabel } from './sessions/session-branch-admission.js';
export {
  SessionManager,
  JsonlSessionStore,
  isValidSessionId,
} from './sessions/session-manager.js';
export type {
  SessionEntry,
  MessageEntry,
  CommandEntry,
  CompactionEntry,
  ContextEditEntry,
  LoadoutEntry,
  BranchSummaryEntry,
  BranchSummaryAccounting,
  CustomSessionEntry,
  CustomMessageEntry,
  SessionMetadataEntry,
  CreateSessionOptions,
  SessionForkOptions,
  SessionStoreSnapshot,
  MutableSessionFields,
  MutableSessionChanges,
  AutoCompactionCallback,
  AutoCompactionResult,
  AutoCompactionPolicy,
  SessionCompactionOptions,
  SessionCompactionSource,
  SessionCompactionEvent,
  SessionCompactionHook,
  SessionCompactionPreparation,
  SessionCompactionPreparationHook,
} from './sessions/session-manager.js';
export { createProviderBranchSummarizer } from './sessions/provider-branch-summarizer.js';
export type {
  BranchNavigationOptions, BranchNavigationResult, BranchSummaryRequest, BranchSummaryOutput, BranchSummarizer,
  BranchSummaryEvent, BranchSummaryHook, BranchSummaryInstructions,
} from './sessions/branch-summarization.js';
export type { SessionContextEdit, SessionLoadout, SessionFileOperations, SessionCompactionCheckpoint } from './sessions/session-context-state.js';
export { getSessionAccounting } from './sessions/session-accounting.js';
export { PROVIDER_USAGE_IDS } from './types/provider-usage.js';
export type { ProviderUsageConnection, ProviderUsageId, ProviderUsageResult, AccountUsageCurrency, AccountUsageMetric, AccountUsageReport, AccountUsageWindow } from './types/provider-usage.js';
export { readSideChat, readSideChatOwnEntries } from './sessions/side-chat.js';
export type { SessionAccounting, SessionUsageAccounting } from './sessions/session-accounting.js';
export {
  serializeSession,
  serializeSessionForExport,
  SESSION_EXPORT_CONTINUATION_WARNING,
  deserializeSession,
  redactProviderConfig,
} from './sessions/serialization.js';
export type {
  SerializedMessage,
  SerializedShellCommand,
  SerializedSession,
} from './sessions/serialization.js';
export {
  CompactionService,
  TokenEstimator,
} from './sessions/compaction.js';
export type { CompactionConfig, CompactionResult } from './sessions/compaction.js';
export { getCompactionModelMessages, compactionMessagesFromEntries } from './sessions/compaction-model-messages.js';
export { getSummaryModelMessages } from './sessions/summary-model-messages.js';
export { prepareCompactionContext } from './sessions/compaction-preparation.js';
export { assertCompactionTranscript, readCompactionSummary, copyCompactionResponse } from './sessions/compaction-generation.js';
export type { CompactionReason, PreparedCompactionContext } from './sessions/compaction-preparation.js';
export { selectCompactionCut } from './sessions/compaction-cut.js';
export type { CompactionCut } from './sessions/compaction-cut.js';

// Agent execution shared by CLI and server
export { runToolLoop, AgentAbortError } from './agent/tool-loop.js';
export type { ToolLoopOptions, ToolExecutionResult } from './agent/tool-loop.js';
export { TOOL_PROGRESS_VERSION, TOOL_PROGRESS_LIMITS } from './agent/tool-progress.js';
export type { ToolProgressInput, ToolProgressSnapshot, ToolProgressValue } from './agent/tool-progress.js';
export { streamProviderTurn } from './agent/provider-turn.js';
export { ProviderContextOverflowError } from './providers/context-overflow.js';
export type { StreamProviderTurnOptions } from './agent/provider-turn.js';
export { AgentRuntime } from './agent/runtime.js';
export { retainAgentWork } from './agent/work-retention.js';
export type { AgentRuntimeOptions, StartAgentRunRequest } from './agent/runtime.js';
export { AgentMessageQueue, parseAgentQueueMode } from './agent/message-queue.js';
export type {
  AgentMessageQueueBatch,
  AgentMessageQueueKind,
  AgentMessageQueueOptions,
  AgentMessageQueueSnapshot,
  ClearedAgentMessages,
} from './agent/message-queue.js';
export { AgentEventJournal, AGENT_EVENT_PROTOCOL_VERSION } from './agent/events.js';
export type {
  AgentPhase,
  AgentEventType,
  AgentEvent,
  AgentRunSnapshot,
  AgentRetrySnapshot,
  ActiveToolSnapshot,
  ExtensionInteractionSnapshot,
  TerminalComponentSnapshot,
  TerminalComponentInput,
  AgentStateSnapshot,
  ManualCompactionQueue,
  AgentMarkdownSnapshot,
  AgentEventReplay,
  QueuedAgentMessage,
} from './agent/events.js';

// Shared coding tools, MCP configuration inventory, and prompt inputs
export * from './tools/index.js';
export * from './mcp/index.js';
export * from './prompts/index.js';

// Extensions and package resources
export * from './extensions/index.js';
export * from './plugins/index.js';
export * from './resources/index.js';
export * from './themes/index.js';

// Shared workspace security (explicit exports keep browser type-only imports tree-shakeable)
export {
  atomicWriteStableFile,
  CredentialStoreError,
  EncryptedCredentialStore,
  credentialValuesEqual,
  FRESH_PROJECT_SCAN_DEPTH,
  FRESH_PROJECT_SCAN_MAX_DIRECTORIES,
  inspectProjectTrustResources,
  openStableDirectoryHandle,
  ProjectTrustManager,
  readStableDirectoryEntries,
  readStableDirectorySnapshot,
  resolveProjectTrust,
  StableFileError,
  WORKSPACE_BROWSE_ENTRY_LIMIT,
  WorkspaceManager,
  WorkspacePathError,
} from './security/index.js';
export type {
  AtomicStableFileOptions,
  EncryptedCredentialStoreOptions,
  DirectoryEntry,
  FreshProjectTrustBlockReason,
  FreshProjectTrustBreadth,
  FreshProjectTrustBreadthKind,
  FreshProjectTrustOptions,
  FreshProjectTrustStatus,
  FreshProjectTrustWriteResult,
  GitWorktree,
  ProjectTrustDecision,
  ProjectTrustDecisionEntry,
  ProjectTrustDefault,
  ProjectTrustInspection,
  ProjectTrustInspectionOptions,
  ProjectTrustPromptChoice,
  ProjectTrustPromptRequest,
  ProjectTrustResource,
  ProjectTrustStatus,
  ProjectTrustUpdate,
  ResolvedProjectTrust,
  ResolveProjectTrustOptions,
  StableDirectoryListing,
  StableDirectorySnapshot,
  StableDirectorySnapshotEntry,
  StableFileErrorCode,
  WorkspaceDescriptor,
  WorkspacePathKind,
} from './security/index.js';

export type { SidebarState, SidebarChange, SidebarMutationResult, SidebarReadReceipt, SidebarProjectBatch, SessionLibraryCheckout, SessionLibraryPage } from './types/sidebar-state.js';
export type { DocxPreview, DocxPreviewBlock } from './types/document-preview.js';
export type { HtmlPreview, HtmlPreviewNode, HtmlPreviewTag } from './types/html-preview.js';

// Opt-in ownership receipts for guarded rollback; not an OS atomic compare-and-swap.
export {
  atomicWriteStableFileWithReceipt,
  disposeStableFilePublicationReceipt,
} from './security/stable-file.js';
export type {
  StableFilePublicationReceipt,
  StableFilePublicationResult,
} from './security/stable-file.js';
export { withWorkspaceFileMutation, withWorkspacePathMutation } from './security/file-mutation.js';

// Explicit source/link-bound read consent; never expands workspace roots or trust.
export { LinkedDirectoryConsent } from './security/linked-directory-consent.js';
export { LinkedDirectoryError } from './security/linked-directory-types.js';
export type {
  LinkedDirectoryReason, LinkedDirectoryEntry, LinkedDirectoryInventory,
  LinkedDirectorySelector, LinkedDirectoryAccess, LinkedDirectoryListing,
  LinkedDirectoryContent, LinkedDirectoryErrorCode,
} from './security/linked-directory-types.js';

// Host desktop integration
export * from './system/index.js';

// Utils
export * from './utils/index.js';
