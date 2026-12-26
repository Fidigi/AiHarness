export { BUILTIN_EXTENSION_NAMES, resolveBuiltinExtensionPolicy } from './builtin-extensions.js';
export type { BuiltinExtensionName, BuiltinExtensionPolicy } from './builtin-extensions.js';
export { TerminalTextFilter, terminalText } from './terminal-component-text.js';
export { TerminalComponentSession } from './terminal-component.js';
export type { TerminalComponent, TerminalComponentSize, TerminalComponentContext, TerminalComponentFactory, TerminalComponentResult, TerminalComponentFrame, TerminalComponentRequestOptions, TerminalComponentRequester, WebPanelRequester } from './terminal-component.js';
export { ExtensionProviderTransportError, withExtensionProviderTransport, interceptProviderRequest, interceptProviderHeaders, observeProviderResponse, observeProviderStreamEvent } from './provider-transport-hooks.js';
export type { ExtensionProviderRequestEvent, ExtensionProviderRequestPatch, ExtensionProviderHeadersEvent, ExtensionProviderHeadersPatch, ExtensionProviderResponseEvent, ExtensionProviderStreamEvent } from './provider-transport-hooks.js';
export { bindExtensionProviderHost } from './provider-host.js';
export { processExtensionInput } from './input-hooks.js';
export type { ExtensionInputEvent, ExtensionInputValue, ExtensionInputSource, ExtensionInputPatch, ExtensionInputResult } from './input-hooks.js';
export { interceptExtensionShell } from './shell-hooks.js';
export type { ExtensionShellEvent } from './shell-hooks.js';
export { createExtensionHostSession } from './host-session.js';
export { createExtensionHostUsage } from './host-usage.js';
export type { ExtensionHostUsage } from './host-usage.js';
export type { ExternalUsageReceipt } from '../sessions/external-usage.js';
export type { ExtensionHostSession, ExtensionHostSessionAction, ExtensionHostSessionOptions, ExtensionHostSessionResult } from './host-session.js';
export { readExtensionCatalogue } from './extension-catalogue.js';
export type { ExtensionHostCatalogueState, ExtensionCatalogueCommand, ExtensionCatalogueModel } from './extension-catalogue.js';
export { createExtensionHostEditor } from './host-editor.js';
export type { ExtensionHostEditor, ExtensionHostEditorOptions, ExtensionEditorState, ExtensionEditorAction, ExtensionEditorRead } from './host-editor.js';
export type { ExtensionOAuthProvider, ExtensionOAuthProviderHandle, ExtensionOAuthSession, ExtensionOAuthHost, ExtensionOAuthLoginContext } from './oauth-provider.js';
export type { ExtensionToolRenderer, ExtensionToolDisplayEvent, ExtensionToolDisplayStage, ExtensionCustomMessageRenderer, ExtensionCustomMessageEvent, ExtensionMarkdownRenderer, ExtensionMarkdownEvent, ExtensionMarkdownHost, ExtensionMarkdownDisplay } from './markdown-renderer.js';
export { normalizeExtensionShortcut } from './shortcuts.js';
export type { ExtensionShortcut } from './shortcuts.js';
export { createExtensionHostContext, readExtensionHostSettings } from './host-context.js';
export type { ExtensionHostContext, ExtensionHostContextOptions, ExtensionHostContextState, ExtensionHostContextResult, ExtensionHostSettings } from './host-context.js';
export { createExtensionHostActivity } from './host-activity.js';
export type { ExtensionHostActivity, ExtensionHostActivityOptions, ExtensionHostActivityState, ExtensionHostActivityResult } from './host-activity.js';
export { createExtensionHostSelection, readExtensionToolMetadata } from './host-selection.js';
export type { ExtensionHostSelection, ExtensionHostSelectionOptions, ExtensionHostSelectionState, ExtensionHostSelectionChange, ExtensionHostSelectionReadResult, ExtensionHostToolMetadata } from './host-selection.js';
export { createExtensionHostControl } from './host-control.js';
export type { ExtensionHostControl, ExtensionHostControlOptions, ExtensionHostMessage, ExtensionHostScope, ExtensionHostActionOptions, ExtensionHostActionResult, ExtensionHostTheme, ExtensionHostThemeResult } from './host-control.js';
export { ExtensionRegistry } from './extension-registry.js';
export { ExtensionModuleLoader } from './module-loader.js';
export type {
  ExtensionModuleLoaderOptions,
  ExtensionModuleSelector,
  ExtensionModuleLoadError,
  ExtensionModuleLoadResult,
} from './module-loader.js';
export type {
  AgentRunTrigger,
  ExtensionCustomTrigger,
  ExtensionTurnEvent,
  BeforeAgentData,
  BeforeHookExecution,
  BeforeHookHandler,
  BeforeHookMap,
  BeforeHookResult,
  SessionSelectionEvent,
  BeforeProviderData,
  BeforeToolData,
  ExtensionAPI,
  ExtensionCommand, ExtensionCommandView,
  ExtensionDraftCompleter, ExtensionEditorPaste, ExtensionEditorRenderer, ExtensionEditorInput,
  ExtensionFactory,
  ExtensionInfo,
  ExtensionInteractionField,
  ExtensionInteractionKind,
  ExtensionInteractionControls,
  ExtensionInteractionHandle,
  ExtensionInteractionPromise,
  ExtensionInteractionUpdate,
  ExtensionInteractionOption,
  ExtensionInteractionRequest,
  ExtensionInteractionResponse,
  ExtensionLogLevel,
  ExtensionOption,
  ExtensionOptionDescriptor,
  ExtensionOptionValue,
  ExtensionProvider,
  ExtensionRuntimeContext,
  ExtensionDirectChatHost,
  ExtensionRuntimeUI,
  ExtensionTool,
  ExtensionToolResult,
  ExtensionUIComponent,
  ExtensionUIContext,
  HookCancellation,
} from './extension-registry.js';
