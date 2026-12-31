#!/usr/bin/env node
// ============================================================
// AiHarness CLI - Regular readline and fullscreen TUI entry point
// ============================================================

import { presentPackageReleaseNotes } from './cli/package-release-notes.js';
import {
  AgentMessageQueue,
  processExtensionInput,
  type InputMessageBlock,
  interceptExtensionShell,
  createExtensionHostControl,
  createExtensionHostUsage,
  createExtensionHostSelection,
  createExtensionHostActivity,
  createExtensionHostContext,
  readExtensionHostSettings,
  createExtensionHostEditor,
  normalizeExtensionShortcut,
  readExtensionCatalogue,
  resolveModelScope,
  createExtensionHostSession,
  AgentAbortError,
  agentToolExposure,
  readExtensionToolMetadata,
  isDeclaredToolExposure,
  retainAgentWork,
  assertCompactionTranscript,
  getSummaryModelMessages,
  compactionMessagesFromEntries,
  copyCompactionResponse,
  clampPublishedThinkingLevel,
  closeProviderNetworkDispatchers,
  collectToolSearchLoadedNames,
  createAgentToolLoadout,
  createMcpOAuthProviderFactory,
  CredentialRedactor,
  DEFAULT_CODING_TOOL_NAMES,
  EncryptedCredentialStore,
  ExtensionRegistry,
  getSupportedThinkingLevels,
  isNativeAnthropicOAuthProvider,
  inspectMcpConfig,
  JsonlSessionStore,
  loadAgentSettings,
  prepareMessageImages,
  prepareRasterPreview,
  ownMessageBlocks,
  resolveRoutedImageTarget,
  loadPromptFiles,
  McpOAuthCredentialManager,
  McpSessionHost,
  normalizeProviderUsage,
  PluginService,
  resolveInstructionPrompt,
  resolveAgentDirectory,
  resolvePreTrustAgentDirectory,
  resolveAgentCompactionContextWindow,
  resolveAgentCompactionSettings,
  resolveAgentDefaultTools,
  resolveAgentResourceSelectors,
  resolveAgentThinkingLevel,
  readMcpServerTestTarget,
  registerWorkspaceTools,
  selectRegisteredTools,
  SessionManager,
  toChatToolDefinitions,
  truncateToolTail,
  WorkspaceManager,
} from '@ai-harness/core';
import type {
  AgentMessageQueueKind,
  AiProvider,
  ExtensionHostControl,
  ExtensionHostMessage,
  Message,
  MessageContentBlock,
  PluginResourceKind,
  ResolvedAgentSettings,
  RegisteredAgentTool,
  Session,
  ThinkingLevel,
  ToolCall,
} from '@ai-harness/core';
import path from 'node:path';
import { existsSync, lstatSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import readline from 'readline';
import chalk from 'chalk';
import { CommandHandler, applyCommandSessionAction, availableCommandModels, selectCommandModel } from './commands/handler.js';
import { TerminalUI } from './tui/terminal-ui.js';
import { terminalPresentation, TerminalProgress } from './tui/terminal-presentation.js';
import { directProgramTerminal, takeTerminalResumeToken, TerminalDialogStatus, TerminalProgramResume, terminalResumeFlags } from './tui/terminal-program.js';
import { FullscreenUI } from './tui/fullscreen-ui.js';
import { FullscreenInput } from './tui/fullscreen-input.js';
import { TerminalInteractions } from './tui/terminal-interactions.js';
import { SessionSelector } from './tui/session-selector.js';
import { EditorState, rememberPrompt } from './tui/editor-state.js';
import { boundedCompletionCandidates, unsupportedCliSettings } from './tui/terminal-settings.js';
import { cliTranscriptNotices, formatCliTranscriptNotices } from './tui/cache-notices.js';
import { KeypressFilteredInput } from './utils/keypress-gate.js';
import { configuredThemeSelection, configuredThemeSources } from './cli/theme-sources.js';
import {
  TerminalEscapeSequence,
  TERMINAL_ESCAPE_CODE_TIMEOUT_MS,
} from './tui/terminal-escape.js';
import { resolveTerminalMode } from './tui/mode.js';
import { KeyBindingManager } from './utils/keybinding-manager.js';
import { HotkeyView } from './utils/hotkey-view.js';
import { resolveKeybindingSource } from './utils/keybinding-source.js';
import { EDITOR_ACTION_KEYS, TERMINAL_ACTIONS, type TerminalActionId } from './utils/terminal-actions.js';
import { configuredBuiltinExtensions, configuredExtensionSelectors, explicitExtensionFiles, temporaryPackageSources, ExtensionLoader } from './extensions/extension-loader.js';
import { runToolLoop } from './agent/tool-loop.js';
import { streamProviderTurn } from './agent/provider-turn.js';
import { parseResourceCommandLine, ResourceManager } from './resources/resource-manager.js';
import { createTerminalStatus } from './tui/status.js';
import { PromptBoundaryRefresh } from './tui/status-prompt-refresh.js';
import { clipTerminalText, terminalText } from './tui/terminal-text.js';
import { fileSuggestions, fileToken, ordinaryFile } from './tui/file-completion.js';
import { copyToClipboard, editInExternalEditor } from './utils/system-integration.js';
import { isWsl, mountedBranch, readWslClipboard, saveClipboardImage } from './utils/wsl-terminal.js';
import { runRpcMode } from './rpc/rpc-server.js';
import { resolveVirtualModelFallback } from '@ai-harness/core';
import {
  ProjectTrustManager,
  promptForProjectTrust,
  resolveProjectTrust,
} from './security/project-trust.js';
import {
  startSystemThemeProbe,
  ThemeManager,
  type SystemThemeProbe,
} from './tui/theme-manager.js';
import {
  CliArgumentError,
  cliVersion,
  completeCliOptions,
  formatCliHelp,
  parseCliArguments,
  parseStandaloneArguments,
  readPipedStdin,
  resolveCliApplicationMode,
  type CliThinkingLevel,
} from './cli/args.js';
import { resolveStartupDisplay } from './cli/startup-display.js';
import { resolveOfflineMode } from './cli/offline-mode.js';
import { cliToolsDisabled, cliToolSelectionOptions, unknownCliToolNames } from './cli/tool-selection.js';
import {
  applyAgentModelSettings,
  createConfiguredProviders,
  getConfiguredSpecializedProviders,
  includeExplicitModels,
  resolveStartupProvider,
} from './providers/configured-providers.js';
import { createCliProviderRuntime } from './providers/provider-runtime.js';
import { reserveProcessStdoutForJson, toJsonProtocolUsage } from './cli/json-output.js';
import { cleanupCliEarlyExit, recordTerminalLoss, takeTerminalLoss, watchTerminalLoss } from './cli/lifecycle.js';
import { InteractiveShellController } from './cli/shell-controller.js';
import { formatConfiguredModelList } from './cli/model-list.js';
import { resolvePackageNpmOptions, runPackageCommand } from './cli/package-command.js';
import { prepareExtensionStartup } from './cli/extension-startup.js';
import { runMcpCommand } from './cli/mcp-command.js';
import {
  resolveStartupSession,
  resolveStartupSessionDirectory,
  resolveStartupSessionFile,
  StartupSessionSelectionCancelledError,
} from './sessions/startup-session.js';

const outputCredentialRedactor = new CredentialRedactor();
outputCredentialRedactor.addEnvironment(process.env);

interface InputDriver {
  prompt(preserveCursor?: boolean): void;
  close(): void;
  setPrompt(prompt: string): void;
  getValue(): string;
  replaceValue(value: string, cursor?: number): void;
  getCursor?(): number;
  getRevision?(): number;
  suspendDraft?(): () => void;
  showFiles?(rows: string[]): void;
  performAction?(action: TerminalActionId, event?: readline.Key): boolean | Promise<boolean>;
}

interface InteractiveQueuedInput {
  content: string;
  imageBlocks?: MessageContentBlock[];
  customType?: string;
  customPresentation?: { display?: boolean; details?: unknown };
  triggerTurn?: boolean;
}
interface CliInputOptions {
  inputProcessed?: boolean;
  allowCommands?: boolean;
  imageBlocks?: MessageContentBlock[];
  customType?: string;
  customPresentation?: InteractiveQueuedInput['customPresentation'];
  admissionSignal?: AbortSignal;
  onAdmission?(accepted: boolean): void;
  validateAdmission?(): Promise<boolean>;
}

function coreThinkingLevel(level: CliThinkingLevel | undefined): ThinkingLevel | undefined {
  return level;
}

function reportAgentSettingsDiagnostics(settings: ResolvedAgentSettings): void {
  for (const diagnostic of settings.diagnostics) {
    const field = diagnostic.setting ? ` [${diagnostic.setting}]` : '';
    const message = `Warning: Settings ignored (${diagnostic.path})${field}: ${diagnostic.message}`;
    process.stderr.write(`${outputCredentialRedactor.redact(message)}\n`);
  }
}

function formatAgentSettingsSummary(resolved: ResolvedAgentSettings): string {
  const source = (field: string): string => resolved.provenance[field]?.scopes.join('+') ?? 'default';
  const values: Array<[string, unknown, string]> = [
    ['defaultProvider', resolved.settings.defaultProvider ?? 'automatic', 'defaultProvider'],
    ['defaultModel', resolved.settings.defaultModel ?? 'automatic', 'defaultModel'],
    ['defaultThinkingLevel', resolved.settings.defaultThinkingLevel ?? 'medium', 'defaultThinkingLevel'],
    ['enabledModels', resolved.settings.enabledModels ?? 'all available', 'enabledModels'],
    ['defaultTools', resolveAgentDefaultTools(resolved.settings.defaultTools, DEFAULT_CODING_TOOL_NAMES)
      ?? DEFAULT_CODING_TOOL_NAMES, 'defaultTools'],
    ['steeringMode', resolved.settings.steeringMode ?? 'one-at-a-time', 'steeringMode'],
    ['followUpMode', resolved.settings.followUpMode ?? 'one-at-a-time', 'followUpMode'],
    ['defaultProjectTrust', resolved.settings.defaultProjectTrust ?? 'ask', 'defaultProjectTrust'],
    ['sessionDir', resolved.settings.sessionDir ?? 'agent default', 'sessionDir'],
    ['compaction.enabled', resolved.settings.compaction?.enabled ?? true, 'compaction.enabled'],
    ['compaction.reserveTokens', resolved.settings.compaction?.reserveTokens ?? 16_384, 'compaction.reserveTokens'],
    ['compaction.keepRecentTokens', resolved.settings.compaction?.keepRecentTokens ?? 20_000, 'compaction.keepRecentTokens'],
    ['retry.enabled', resolved.settings.retry?.enabled ?? true, 'retry.enabled'],
    ['retry.maxRetries', resolved.settings.retry?.maxRetries ?? 3, 'retry.maxRetries'],
    ['theme (saved)', resolved.settings.theme ?? 'auto', 'theme'],
    ['tuiMode (saved; restart)', resolved.settings.tuiMode ?? 'fullscreen', 'tuiMode'],
    ['hideThinkingBlock', resolved.settings.hideThinkingBlock ?? false, 'hideThinkingBlock'],
    ['notices.cacheMisses', resolved.settings.notices?.cacheMisses ?? false, 'notices.cacheMisses'],
    ['notices.cacheWarming', resolved.settings.notices?.cacheWarming ?? false, 'notices.cacheWarming'],
    ['notices.compactionCosts', resolved.settings.notices?.compactionCosts ?? false, 'notices.compactionCosts'],
    ['notices.reasoningDrops', resolved.settings.notices?.reasoningDrops ?? false, 'notices.reasoningDrops'],
    ['editorPaddingX', resolved.settings.editorPaddingX ?? 0, 'editorPaddingX'],
    ['outputPad', resolved.settings.outputPad ?? 1, 'outputPad'],
    ['autocompleteMaxVisible', resolved.settings.autocompleteMaxVisible ?? 5, 'autocompleteMaxVisible'],
    ['showHardwareCursor (fullscreen)', resolved.settings.showHardwareCursor ?? false, 'showHardwareCursor'],
  ];
  return [
    `Agent settings: ${resolved.paths.global}`,
    `Project settings: ${resolved.paths.project} (${resolved.projectTrusted ? 'trusted' : 'blocked'})`,
    ...values.map(([name, value, field]) => `${name}: ${typeof value === 'string' ? value : JSON.stringify(value)} [${source(field)}]`),
    ...unsupportedCliSettings(resolved.settings).map(field => `${field}: unsupported by CLI (stored only) [${source(field)}]`),
  ].join('\n');
}

async function chooseStartupSession(sessions: Session[]): Promise<Session | undefined> {
  if (sessions.length === 0) return undefined;
  process.stdout.write('Stored sessions:\n');
  sessions.forEach((session, index) => {
    process.stdout.write(`${outputCredentialRedactor.redact(
      `  ${index + 1}. ${session.title || 'Untitled'} (${session.id})${session.cwd ? ` — ${session.cwd}` : ''}`,
    )}\n`);
  });
  const selector = await new Promise<string>(resolve => {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    prompt.question('Select a session number or ID (empty to cancel): ', answer => {
      prompt.close();
      resolve(answer.trim());
    });
  });
  if (!selector) return undefined;
  const numeric = Number(selector);
  if (Number.isSafeInteger(numeric) && numeric > 0 && numeric <= sessions.length) return sessions[numeric - 1];
  const selected = sessions.find(session => session.id === selector)
    ?? sessions.find(session => session.id.startsWith(selector));
  if (!selected) throw new Error(`No session found matching: ${selector}`);
  return selected;
}

async function main(): Promise<void> {
  const terminalResumeToken = takeTerminalResumeToken(process.env);
  outputCredentialRedactor.add(terminalResumeToken);
  const rawArguments = process.argv.slice(2);
  let standalone: ReturnType<typeof parseStandaloneArguments>;
  try {
    standalone = parseStandaloneArguments(rawArguments);
    if (standalone?.agentDir !== undefined) {
      if (standalone.agentDir !== standalone.agentDir.trim()) throw new CliArgumentError('Invalid --agent-dir.');
      const selected = resolveAgentDirectory(standalone.agentDir);
      // A refused explicit profile must never redirect a mutation to the fallback profile.
      if (resolvePreTrustAgentDirectory(process.cwd(), selected) !== selected) throw new CliArgumentError('Unsafe --agent-dir.');
      process.env.AI_HARNESS_AGENT_DIR = selected;
    }
  } catch (error) {
    process.stderr.write(`Error: ${error instanceof CliArgumentError ? error.message : 'Invalid --agent-dir.'}\n`);
    process.exitCode = 2;
    return;
  }
  if (standalone) {
    const { command, args } = standalone;
    if (command === 'mcp') process.exitCode = await runMcpCommand(args);
    else if (command === 'package') process.exitCode = await runPackageCommand(args);
    else if (command === 'auth') {
      const { runProviderAuthCommand } = await import('./cli/provider-auth-command.js');
      process.exitCode = await runProviderAuthCommand(args);
    } else {
      const { runExportCommand } = await import('./cli/export-command.js');
      process.exitCode = await runExportCommand(args);
    }
    return;
  }
  let cliArguments: ReturnType<typeof parseCliArguments>;
  try {
    cliArguments = parseCliArguments(rawArguments, [], true);
  } catch (error) {
    const message = error instanceof CliArgumentError ? error.message : String(error);
    process.stderr.write(`Error: ${outputCredentialRedactor.redact(message)}\n`);
    process.exitCode = 2;
    return;
  }
  if (cliArguments.agentDir !== undefined) process.env.AI_HARNESS_AGENT_DIR = cliArguments.agentDir;
  // Capture environment policy before trusted extension registration, but resolve
  // flag arity only from the authoritative second parse (never the bootstrap).
  const environmentOffline = resolveOfflineMode();
  const keybindingFileOverride = process.env.AI_HARNESS_KEYBINDINGS;
  // Bootstrap guesses may conservatively mask startup errors, but cannot grant
  // permanent redaction authority over definitively parsed prompt input.
  const bootstrapCredentialRedactor = new CredentialRedactor();
  bootstrapCredentialRedactor.addEnvironment(process.env);
  bootstrapCredentialRedactor.add(cliArguments.apiKey);
  if ((cliArguments.help || cliArguments.version || cliArguments.listModels) && cliArguments.deferredOptions.length) {
    process.stderr.write(`Error: Unknown option: ${cliArguments.deferredOptions[0]}. Use --help for available options.\n`);
    process.exitCode = 2;
    return;
  }
  if (cliArguments.help) {
    process.stdout.write(formatCliHelp());
    process.stdout.write('\nStandalone operations (exit before agent startup):\n  auth --help                   Provider credential list/login/logout\n  export --help                 Trusted session file export\n');
    return;
  }
  if (cliArguments.version) {
    process.stdout.write(`${cliVersion()}\n`);
    return;
  }
  let extensionStartup: Awaited<ReturnType<typeof prepareExtensionStartup>> | undefined;
  if (cliArguments.deferredOptions.length || cliArguments.extensionHelp || cliArguments.completion !== undefined) {
    try {
      extensionStartup = await prepareExtensionStartup(rawArguments, cliArguments);
      cliArguments = extensionStartup.arguments;
    } catch (error) {
      const message = error instanceof CliArgumentError ? error.message : 'Extension startup failed.';
      process.stderr.write(`Error: ${bootstrapCredentialRedactor.redact(message)}\n`);
      process.exitCode = 2;
      return;
    }
    if (cliArguments.extensionHelp || cliArguments.completion !== undefined) {
      try {
        process.stdout.write(cliArguments.extensionHelp
          ? formatCliHelp(extensionStartup.registry.getOptions())
          : `${completeCliOptions(cliArguments.completion!, extensionStartup.registry.getOptions()).join('\n')}\n`);
      } finally {
        const originalWrite = process.stdout.write;
        process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
        try { await extensionStartup.registry.unloadAll(); }
        finally { process.stdout.write = originalWrite; }
      }
      return;
    }
  } else {
    // A bootstrap pass is never an authoritative parse, even without custom options.
    cliArguments = parseCliArguments(rawArguments);
  }
  outputCredentialRedactor.add(cliArguments.apiKey);
  const offline = cliArguments.offline === true || environmentOffline;
  if (cliArguments.listModels) {
    try {
      const cwd = process.cwd();
      const trustManager = new ProjectTrustManager(
        path.join(resolvePreTrustAgentDirectory(cwd), 'trust.json'),
      );
      await trustManager.load();
      const bootstrapSettings = await loadAgentSettings({ cwd, projectTrusted: false });
      const trust = await resolveProjectTrust({
        cwd,
        trustManager,
        override: cliArguments.projectTrust,
        defaultProjectTrust: bootstrapSettings.settings.defaultProjectTrust,
        includeContextFiles: !cliArguments.noContextFiles,
      });
      const resolvedSettings = await loadAgentSettings({ cwd, projectTrusted: trust.resourceTrusted });
      reportAgentSettingsDiagnostics(resolvedSettings);
      const providerRuntime = await createCliProviderRuntime(
        resolvedSettings.agentDir,
        resolvedSettings.settings,
        process.env,
        undefined,
        resolvedSettings.agentDirTrusted,
        [],
        outputCredentialRedactor,
        offline,
      );
      const providers = createConfiguredProviders(process.env, {
        credentials: providerRuntime.values,
        githubCopilot: providerRuntime.githubCopilot,
        openaiCodex: providerRuntime.openaiCodex,
        kimiCodingAuthMode: providerRuntime.kimiCodingAuthMode,
        anthropicAuthMode: providerRuntime.anthropicAuthMode,
        anthropicOAuth: providerRuntime.anthropicOAuth,
        anthropicFederation: providerRuntime.anthropicFederation,
        vertexAdc: providerRuntime.vertexAdc,
        vertexAuthMode: providerRuntime.vertexAuthMode,
        bedrockProfile: providerRuntime.bedrockProfile,
        kimiOAuth: providerRuntime.kimiOAuth,
        metaOAuth: providerRuntime.metaOAuth,
        xaiOAuth: providerRuntime.xaiOAuth,
        network: providerRuntime.network,
      });
      const search = typeof cliArguments.listModels === 'string' ? cliArguments.listModels : undefined;
      process.stdout.write(`${outputCredentialRedactor.redact(await formatConfiguredModelList(providers, search, offline))}\n`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`Error: ${outputCredentialRedactor.redact(message)}\n`);
      process.exitCode = 1;
    } finally {
      await cleanupCliEarlyExit({ closeNetwork: closeProviderNetworkDispatchers });
    }
    return;
  }

  const applicationMode = resolveCliApplicationMode(cliArguments, {
    stdinIsTTY: process.stdin.isTTY,
    stdoutIsTTY: process.stdout.isTTY,
  });
  if (applicationMode === 'rpc') {
    try {
      const rpcStartupOptions = {
      offline,
      noSession: cliArguments.noSession,
      sessionDir: cliArguments.sessionDir,
      provider: cliArguments.provider,
      model: cliArguments.model,
      models: cliArguments.models,
      apiKey: cliArguments.apiKey,
      thinking: coreThinkingLevel(cliArguments.thinking),
      systemPrompt: cliArguments.systemPrompt,
      appendSystemPrompts: cliArguments.appendSystemPrompts,
      noContextFiles: cliArguments.noContextFiles,
      continueSession: cliArguments.continueSession,
      session: cliArguments.session,
      sessionId: cliArguments.sessionId,
      fork: cliArguments.fork,
      name: cliArguments.name,
      extensions: cliArguments.extensions,
      noExtensions: cliArguments.noExtensions,
      noMcp: cliArguments.noMcp,
      extensionRegistry: extensionStartup?.registry,
      extensionLoader: extensionStartup?.loader,
      packageService: extensionStartup?.packages,
      skills: cliArguments.skills,
      promptTemplates: cliArguments.promptTemplates,
      noSkills: cliArguments.noSkills,
      noPromptTemplates: cliArguments.noPromptTemplates,
      tools: cliArguments.tools,
      excludeTools: cliArguments.excludeTools,
      noBuiltinTools: cliArguments.noBuiltinTools,
      noTools: cliArguments.noTools,
      projectTrust: cliArguments.projectTrust,
        credentialRedactor: outputCredentialRedactor,
      };
      const interrupted = await runRpcMode(rpcStartupOptions);
      if (interrupted) {
        process.stderr.write('Error: Request interrupted.\n');
        process.exitCode = interrupted === 'SIGINT' ? 130 : 143;
      }
    } finally {
      await cleanupCliEarlyExit({ closeNetwork: closeProviderNetworkDispatchers, requireSettlement: true });
    }
    return;
  }
  const redactOutput = (value: string): string => outputCredentialRedactor.redact(value);
  const jsonOutput = applicationMode === 'json' ? reserveProcessStdoutForJson(
    record => outputCredentialRedactor.redactJson(record),
    redactOutput,
    () => outputCredentialRedactor.createStream(),
  ) : undefined;
  const printMode = applicationMode === 'print' || applicationMode === 'json';
  let pipedInput: string | undefined;
  if (printMode && process.stdin.isTTY !== true) {
    try { pipedInput = await readPipedStdin(); }
    catch (error) {
      process.stderr.write(`Error: ${redactOutput(error instanceof Error ? error.message : String(error))}\n`);
      process.exitCode = 1;
      jsonOutput?.restore();
      return;
    }
  }

  const workspaceManager = new WorkspaceManager({
    allowedRoots: [process.cwd()],
    defaultCwd: process.cwd(),
  });
  await workspaceManager.initialize();
  const workspaceCwd = await workspaceManager.getDefaultCwd();
  const trustManager = new ProjectTrustManager(
    path.join(resolvePreTrustAgentDirectory(workspaceCwd), 'trust.json'),
  );
  await trustManager.load();
  const terminalTitleEnabled=applicationMode==='interactive' && process.stdin.isTTY===true && process.stdout.isTTY===true;
  const programOutput = terminalTitleEnabled && process.platform !== 'win32' && directProgramTerminal(process.env);
  const dialogStatus = programOutput && process.env.AI_HARNESS_PROGRAM_STATUS === '1'
    ? new TerminalDialogStatus(sequence => process.stdout.write(sequence)) : undefined;
  let projectTrusted = false;
  let projectResourcesTrusted = false;
  let sessionProjectTrust: boolean | undefined;
  const resolveSettingsForTrust = async (allowPrompt = false): Promise<ResolvedAgentSettings> => {
    const bootstrapSettings = await loadAgentSettings({ cwd: workspaceCwd, projectTrusted: false });
    const trust = await resolveProjectTrust({
      cwd: workspaceCwd,
      trustManager,
      override: cliArguments.projectTrust ?? sessionProjectTrust,
      defaultProjectTrust: bootstrapSettings.settings.defaultProjectTrust,
      includeContextFiles: !cliArguments.noContextFiles,
      ...(allowPrompt && applicationMode === 'interactive' ? { prompt: async request => {
        dialogStatus?.update('permission');
        try { return await promptForProjectTrust(request); }
        finally { dialogStatus?.clear(); }
      } } : {}),
    });
    if (allowPrompt && trust.source === 'prompt' && trust.decision === null) {
      sessionProjectTrust = trust.trusted;
    }
    projectTrusted = trust.trusted;
    projectResourcesTrusted = trust.resourceTrusted;
    const resolved = await loadAgentSettings({ cwd: workspaceCwd, projectTrusted: projectResourcesTrusted });
    reportAgentSettingsDiagnostics(resolved);
    if (applicationMode === 'interactive') {
      for (const field of unsupportedCliSettings(resolved.settings)) {
        process.stderr.write(`Warning: ${field} is unsupported by CLI (stored only).\n`);
      }
    }
    return resolved;
  };
  let settingsResolution = await resolveSettingsForTrust(true);
  let builtinExtensions = configuredBuiltinExtensions(settingsResolution, cliArguments);
  let providerRuntime: Awaited<ReturnType<typeof createCliProviderRuntime>>;
  const providerHost = new AbortController();
  const reloadAgentSettings = async (): Promise<void> => {
    const candidate = await resolveSettingsForTrust();
    const candidateBuiltins = configuredBuiltinExtensions(candidate, cliArguments);
    settingsResolution = candidate;
    builtinExtensions = candidateBuiltins;
  };
  const currentProjectTrust = (fallback: boolean): boolean => {
    if (cliArguments.projectTrust !== undefined) return cliArguments.projectTrust;
    if (sessionProjectTrust !== undefined) return sessionProjectTrust;
    return trustManager.getDecisionSync(workspaceCwd)?.decision ?? fallback;
  };
  const isProjectTrusted = (): boolean => currentProjectTrust(projectTrusted);
  const mayLoadProjectResources = (): boolean => currentProjectTrust(projectResourcesTrusted);
  const projectTrustAt = (cwd: string) => resolveProjectTrust({
    cwd, trustManager, override: cliArguments.projectTrust ?? sessionProjectTrust,
    defaultProjectTrust: settingsResolution.settings.defaultProjectTrust,
    includeContextFiles: !cliArguments.noContextFiles,
  });
  const checkProjectTrust = async (cwd = workspaceCwd): Promise<boolean> => (await projectTrustAt(cwd)).trusted;
  const sessionDirectory = resolveStartupSessionDirectory(
    cliArguments,
    workspaceCwd,
    process.env,
    undefined,
    settingsResolution.settings.sessionDir,
  );
  const explicitSessionDirectory = cliArguments.sessionDir || process.env.AI_HARNESS_SESSIONS_DIR ? sessionDirectory : undefined;
  const sourceSessionFile = cliArguments.fork ? undefined : resolveStartupSessionFile(cliArguments.session, workspaceCwd);
  const store = new JsonlSessionStore(sessionDirectory, !cliArguments.noSession, sourceSessionFile);
  const sessionManager = new SessionManager({
    redactText: value => outputCredentialRedactor.redact(value),
    redactJson: value => outputCredentialRedactor.redactJson(value),
  });
  sessionManager.setCompactionSettings(resolveAgentCompactionSettings(settingsResolution.settings));
  if (!cliArguments.noSession) {
    sessionManager.setStore(store);
    // No session consumer runs before credential discovery; hydrate/scrub below.
  }

  const workspaceDescriptor = await workspaceManager.describe(
    workspaceCwd,
    isProjectTrusted(),
  );
  // Only explicit flags/session-only prompt choices are process authority. Never
  // promote resolved/default/saved trust into an override that survives revocation.
  const resolvePluginOptions = () => resolvePackageNpmOptions(
    settingsResolution, workspaceCwd, cliArguments.projectTrust, sessionProjectTrust,
  );
  let pluginServiceAgentDir = settingsResolution.agentDir;
  let pluginCommandKey = JSON.stringify(resolvePluginOptions());
  let pluginService = new PluginService(
    workspaceManager,
    trustManager,
    path.join(pluginServiceAgentDir, 'plugins.json'),
    pluginServiceAgentDir,
    undefined,
    resolvePluginOptions(),
  );
  let packageStartupAdopted = false;
  const refreshPluginService = async (): Promise<void> => {
    const npmOptions = resolvePluginOptions();
    const commandKey = JSON.stringify(npmOptions);
    if (pluginServiceAgentDir !== settingsResolution.agentDir || pluginCommandKey !== commandKey) {
      const previous=pluginService,sameProfile=pluginServiceAgentDir===settingsResolution.agentDir;
      pluginServiceAgentDir = settingsResolution.agentDir;
      pluginCommandKey = commandKey;
      pluginService = new PluginService(
        workspaceManager,
        trustManager,
        path.join(pluginServiceAgentDir, 'plugins.json'),
        pluginServiceAgentDir,
        undefined,
        npmOptions,
      );
      if(sameProfile) pluginService.adoptRuntimePackages(previous);
    }
    if (settingsResolution.agentDirTrusted) {
      await pluginService.load();
      if (extensionStartup && !packageStartupAdopted) {
        pluginService.adoptRuntimePackages(extensionStartup.packages);packageStartupAdopted=true;
      } else {
        const warnings=await pluginService.resolveRuntimePackages(settingsResolution,{offline,projectTrusted:cliArguments.projectTrust??sessionProjectTrust,
          temporarySources:temporaryPackageSources(cliArguments.extensions)});
        for(const warning of warnings) process.stderr.write(outputCredentialRedactor.redact(`Warning: Package ${warning.source}: ${warning.reason}\n`));
      }
    }
  };
  await refreshPluginService();
  type PackagePaths = Record<PluginResourceKind, { global: string[]; project: string[]; temporary: string[] }>;
  const emptyPackagePaths = (): PackagePaths => ({
    extension: { global: [], project: [], temporary: [] },
    skill: { global: [], project: [], temporary: [] },
    prompt: { global: [], project: [], temporary: [] },
    theme: { global: [], project: [], temporary: [] },
  });
  const loadPackagePaths = async (): Promise<PackagePaths> => {
    const result = emptyPackagePaths();
    if (!settingsResolution.agentDirTrusted) return result;
    try {
      await Promise.all((['extension', 'skill', 'prompt', 'theme'] as PluginResourceKind[]).map(async kind => {
        const locations = await pluginService.getEnabledResourceLocations(kind, {
          cwd: workspaceCwd,
          projectId: workspaceDescriptor.id,
          projectTrusted: mayLoadProjectResources(),
        });
        for (const location of locations) result[kind][location.temporary?'temporary':location.scope].push(location.path);
      }));
    } catch (error) {
      process.stderr.write(`${outputCredentialRedactor.redact(
        `Warning: Package resources ignored: ${error instanceof Error ? error.message : String(error)}`,
      )}\n`);
    }
    return result;
  };
  let packagePaths = await loadPackagePaths();

  let activeThemeSelection = configuredThemeSelection(settingsResolution, cliArguments);
  let themeSelectedInteractively = false;
  const loadThemeSources = () => configuredThemeSources(settingsResolution, workspaceCwd, packagePaths.theme, cliArguments);
  let themeSources = await loadThemeSources().catch(error => {
    console.error(outputCredentialRedactor.redact(`Thèmes ignorés : ${error instanceof Error ? error.message : String(error)}`));
    return [];
  });
  let theme = await ThemeManager.load(
    activeThemeSelection,
    themeSources,
    process.env,
    { cwd: workspaceCwd, projectTrusted: mayLoadProjectResources() },
  ).catch(error => {
    console.error(outputCredentialRedactor.redact(
      `Thème ignoré : ${error instanceof Error ? error.message : String(error)}`,
    ));
    activeThemeSelection = 'dark';
    return ThemeManager.load('dark');
  });
  let extensionTheme: {selection:string; palette:typeof theme} | undefined;
  const fullscreenSupported = !printMode && FullscreenUI.isSupported();
  const terminalMode = resolveTerminalMode(
    rawArguments,
    process.env,
    fullscreenSupported,
    settingsResolution.settings.tuiMode,
  );
  const startupDisplay = resolveStartupDisplay(settingsResolution.settings.quietStartup, cliArguments.verbose);
  // GNU screen can inherit the outer terminal's truecolor hint without forwarding RGB.
  const term = process.env.TERM?.toLowerCase();
  if (terminalTitleEnabled && term?.startsWith('screen') && !term.endsWith('-direct') && !process.env.TMUX
    && process.env.FORCE_COLOR === undefined && chalk.level === 3) chalk.level = 2;
  const terminalProgress = new TerminalProgress(sequence => process.stdout.write(sequence));
  const programResume = programOutput && terminalResumeToken && process.env.AI_HARNESS_PROGRAM_RESUME !== '0'
    ? new TerminalProgramResume(terminalResumeToken, sequence => process.stdout.write(sequence)) : undefined;
  const resumeFlags = programResume && !process.execArgv.length ? terminalResumeFlags(cliArguments, offline, process.env) : undefined;
  const terminalImage = () => {
    const settings = settingsResolution.settings.terminal;
    const protocol = terminalTitleEnabled && terminalPresentation(process.env, settings).images;
    return protocol ? { protocol, cells: settings?.imageWidthCells ?? 60 } : undefined;
  };
  const wsl = terminalTitleEnabled && isWsl();
  const terminalOptions = {
    wsl,
    title: `AiHarness CLI v${cliVersion()}`,
    startupDetails: startupDisplay.details,
    theme,
    redactText: (value: string) => outputCredentialRedactor.redact(value),
    createTextRedactor: () => outputCredentialRedactor.createStream(),
    terminalLinks: () => terminalTitleEnabled && terminalPresentation(process.env, settingsResolution.settings.terminal).links,
    terminalImage,
    layoutSettings: terminalTitleEnabled ? () => settingsResolution.settings : undefined,
  };
  let publishedTitle:string|undefined;
  const publishTerminalTitle=(title?:string):void=>{
    if(!terminalTitleEnabled || title===publishedTitle)return;
    publishedTitle=title;
    // The host owns the one OSC sequence; guest text can never supply its terminator.
    process.stdout.write(`\x1b]2;${title??terminalOptions.title}\x1b\\`);
  };
  const fullscreenTerminal = !printMode && terminalMode === 'fullscreen'
    ? new FullscreenUI({ ...terminalOptions, mouse: true, viewportSettings: () => settingsResolution.settings, copySelection: copyToClipboard })
    : null;
  const terminal: TerminalUI = fullscreenTerminal ?? new TerminalUI(terminalOptions);
  let streamWriter: ReturnType<TerminalUI['startStreaming']> | null = null;
  let isStreaming = false;
  let isMultiLineMode = false;
  let shuttingDown = false;
  let terminalLost = false;
  let shutdownWork: Promise<void> | undefined;
  let conversationRunning = false;
  const refreshTerminalProgress = (): void => terminalProgress.set(terminalTitleEnabled && !shuttingDown && !externalEditorOpen
    && conversationRunning && settingsResolution.settings.terminal?.showTerminalProgress === true);
  let outputLimitReached = false;
  let foregroundInputRunning = false;
  const inputWork = new Set<Promise<void>>();
  let activeAbortController: AbortController | null = null;
  let conversationRun: {controller: AbortController; accepting: boolean; done:Promise<void>;settle():void} | undefined;
  let hostControlLifetime = new AbortController();
  let shortcutController: AbortController | undefined;
  let pasteController: AbortController | undefined;
  const cancelEditorPaste=()=>{const pending=pasteController;pasteController=undefined;pending?.abort();};
  let completionController: AbortController | undefined;
  const cancelDraftCompletion=()=>{completionController?.abort();completionController=undefined;};
  let externalEditorOpen=false;
  let executableReloadRunning=false;
  let activeSessionNavigation: object | undefined;
  let sessionSelectorController: AbortController | undefined;
  let lastIdleEscape: number | undefined;
  let selectionRevision = 0;
  let selectionObservation = Symbol();
  let selectedToolNames: Set<string> | undefined;
  let selectionAvailableTools: string[] | undefined;
  let selectionToolLoadout: Pick<ReturnType<typeof createAgentToolLoadout>,'getTools'|'getAvailableTools'|'activateTools'> | undefined;
  const nextTurnMessages = new AgentMessageQueue<InteractiveQueuedInput>();
  let nextTurnScope: {session: Session; cwd: string} | undefined;
  let systemThemeProbe: SystemThemeProbe | undefined;
  let filteredTerminalInput: KeypressFilteredInput | undefined;
  const keyBindings = new KeyBindingManager(redactOutput, wsl);
  let hotkeyView: HotkeyView | undefined;
  let terminalInteractions: TerminalInteractions | undefined;
  let componentResizeListener: (() => void) | undefined;
  let hotkeyDraft = { value: '', cursor: 0 };
  let restoreHotkeyDraft: (() => void) | undefined;
  let selectedKeybindingPath: string | undefined;
  let keybindingGeneration = 0;
  const activateSystemThemeProbe = async (): Promise<void> => {
    systemThemeProbe?.close();
    systemThemeProbe = undefined;
    if (printMode || (extensionTheme?.selection ?? activeThemeSelection) !== 'system') return;
    const preview = extensionTheme;
    const apply = (detected:typeof theme) => {
      if (systemThemeProbe !== probe || extensionTheme !== preview || shuttingDown) return;
      if (preview) preview.palette = detected;
      else theme = detected;
      terminal.setTheme(detected);
    };
    const probe = startSystemThemeProbe({
      input: process.stdin, output: process.stdout, environment: process.env, onTheme: apply,
    });
    systemThemeProbe = probe;
    apply(await probe.initial);
  };
  const clearExtensionTheme = () => {
    if (!extensionTheme) return;
    extensionTheme = undefined;
    terminal.setTheme(theme);
    void activateSystemThemeProbe();
  };
  const interactiveQueue = new AgentMessageQueue<InteractiveQueuedInput>({
    steeringMode: settingsResolution.settings.steeringMode,
    followUpMode: settingsResolution.settings.followUpMode,
  });
  let inputDriver: InputDriver = {
    prompt: () => undefined,
    close: () => undefined,
    setPrompt: () => undefined,
    getValue: () => '',
    replaceValue: () => undefined,
  };
  const reportError = (message: string): void => {
    const safeMessage = redactOutput(message);
    if (printMode) process.stderr.write(`Error: ${safeMessage}\n`);
    else terminal.showError(safeMessage);
  };
  const reportOutput = (message: string): void => {
    if (!printMode) terminal.writeOutput(redactOutput(message));
  };

  const createResourceManager = (): ResourceManager => new ResourceManager({
    cwd: workspaceCwd,
    agentDir: settingsResolution.agentDir,
    agentDirTrusted: settingsResolution.agentDirTrusted,
    projectTrusted: settingsResolution.projectTrusted,
    strictSkills: true,
    globalSkillSelectors: resolveAgentResourceSelectors(settingsResolution, 'skills', undefined, 'global'),
    projectSkillSelectors: resolveAgentResourceSelectors(settingsResolution, 'skills', undefined, 'project'),
    globalPromptSelectors: resolveAgentResourceSelectors(settingsResolution, 'prompts', undefined, 'global'),
    projectPromptSelectors: resolveAgentResourceSelectors(settingsResolution, 'prompts', undefined, 'project'),
    temporaryPackageSkillPaths: packagePaths.skill.temporary,
    temporaryPackagePromptPaths: packagePaths.prompt.temporary,
    globalPackageSkillPaths: packagePaths.skill.global,
    projectPackageSkillPaths: packagePaths.skill.project,
    globalPackagePromptPaths: packagePaths.prompt.global,
    projectPackagePromptPaths: packagePaths.prompt.project,
    skillPaths: cliArguments.skills,
    promptPaths: cliArguments.promptTemplates,
    discoverSkills: !cliArguments.noSkills,
    discoverPrompts: !cliArguments.noPromptTemplates,
  });
  let resourceManager = createResourceManager();
  const resourceLoadResult = await resourceManager.loadAll();
  let resourceDiagnosticCount = resourceLoadResult.errors.length;
  for (const error of resourceLoadResult.errors) reportError(`Ressource : ${error.message}`);

  const extensionRegistry = extensionStartup?.registry ?? new ExtensionRegistry();
  extensionRegistry.attachSessionManager(sessionManager, async cwd =>
    await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd));
  const mcpOAuth = process.env.AI_HARNESS_MASTER_KEY && settingsResolution.agentDirTrusted
    ? new McpOAuthCredentialManager(
      new EncryptedCredentialStore(
        path.join(settingsResolution.agentDir, 'credentials.enc'),
        process.env.AI_HARNESS_MASTER_KEY,
      ),
      outputCredentialRedactor,
    )
    : undefined;
  const mcpHost: McpSessionHost = new McpSessionHost({
    agentDir: settingsResolution.agentDir,
    registeredServers: extensionRegistry.mcpServers,
    redactText: value => outputCredentialRedactor.redact(value),
    trustManager,
    resolveWorkingDirectory: (configured, base) => workspaceManager.resolve(configured, {
      base,
      kind: 'directory',
    }),
    ...(mcpOAuth ? {
      oauthProviderFactory: createMcpOAuthProviderFactory({
        manager: mcpOAuth,
        resolveTarget: target => target.registration
          ? mcpHost.readServerTarget(target.scope, target.name, workspaceCwd)
          : readMcpServerTestTarget({
            agentDir: settingsResolution.agentDir, scope: target.scope, name: target.name,
            cwd: target.cwd, defaultCwd: target.cwd, trustManager,
            resolveWorkingDirectory: (configured, base) => workspaceManager.resolve(configured, { base, kind: 'directory' }),
          }),
      }),
    } : {}),
  });
  await mcpHost.setEnabled(builtinExtensions.mcp);
  let earlyCleanupPromise: Promise<void> | undefined;
  const cleanupEarlyExit = (
    additional: readonly (() => void | Promise<void>)[] = [],
  ): Promise<void> => {
    if (earlyCleanupPromise) return earlyCleanupPromise;
    keybindingGeneration++;
    keyBindings.clearAll();
    hotkeyView = undefined; restoreHotkeyDraft = undefined;
    const filteredInput = filteredTerminalInput;
    filteredTerminalInput = undefined;
    if (filteredInput) process.stdout.write('\x1b[?2004l');
    const themeProbe = systemThemeProbe;
    systemThemeProbe = undefined;
    providerHost.abort();
    providerRuntime?.close();
    earlyCleanupPromise = cleanupCliEarlyExit({
      input: inputDriver,
      filteredInput,
      themeProbe,
      extensions: extensionRegistry,
      jsonOutput,
      closeNetwork: closeProviderNetworkDispatchers,
      requireSettlement: true,
      additional: [() => mcpHost.shutdown(), ...additional],
    });
    return earlyCleanupPromise;
  };
  await registerWorkspaceTools(extensionRegistry, workspaceManager, {
    shellPath: () => settingsResolution.settings.shellPath,
    shellCommandPrefix: () => settingsResolution.settings.shellCommandPrefix,
  });
  let instructionSystemPrompt = '';
  let instructionCount = 0;
  let instructionDiagnosticCount = 0;
  let extensionDiagnosticCount = 0;
  const reloadInstructionPrompt = async (): Promise<void> => {
    const resolved = await resolveInstructionPrompt({
      cwd: workspaceCwd,
      agentDir: settingsResolution.agentDir,
      agentDirTrusted: settingsResolution.agentDirTrusted,
      projectTrusted: mayLoadProjectResources(),
      noContextFiles: cliArguments.noContextFiles,
      systemPromptInput: cliArguments.systemPrompt,
      appendSystemPromptInputs: cliArguments.appendSystemPrompts,
    });
    instructionSystemPrompt = resolved.systemPrompt;
    instructionCount = resolved.contextFiles.length
      + Number(resolved.systemPromptSource.kind !== 'default') + resolved.appendSystemPromptSources.length;
    instructionDiagnosticCount = resolved.diagnostics.length;
    for (const diagnostic of resolved.diagnostics) {
      const message = redactOutput(`Instruction ignorée (${diagnostic.path}) : ${diagnostic.message}`);
      if (printMode) process.stderr.write(`Warning: ${message}\n`);
      else terminal.writeOutput(`Avertissement : ${message}`);
    }
  };
  try {
    await reloadInstructionPrompt();
  } catch (error) {
    reportError(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
    await cleanupEarlyExit();
    return;
  }
  let rejectInvalidPackageExtensions = false;
  let runtimePackageFiles: string[] = [];
  const runtimeExtensionPaths = async (): Promise<string[]> => {
    runtimePackageFiles = settingsResolution.agentDirTrusted ? await pluginService.getEnabledExtensionFiles({
        cwd: workspaceCwd,
        projectId: workspaceDescriptor.id,
        projectTrusted: mayLoadProjectResources(),
      }, { rejectInvalid: rejectInvalidPackageExtensions, onlyTemporary:cliArguments.noExtensions }).catch(error => {
        if (rejectInvalidPackageExtensions) throw error;
        process.stderr.write(`${outputCredentialRedactor.redact(
          `Warning: Package extensions ignored: ${error instanceof Error ? error.message : String(error)}`,
        )}\n`);
        return [];
      }) : [];
    return [
      ...runtimePackageFiles,
      ...(settingsResolution.agentDirTrusted && !cliArguments.noExtensions ? [path.join(settingsResolution.agentDir, 'extensions') + path.sep] : []),
      ...explicitExtensionFiles(cliArguments.extensions),
    ];
  };
  const runtimeExtensionSelectors = () => configuredExtensionSelectors(settingsResolution, cliArguments.noExtensions);
  extensionStartup?.setDiscovery(runtimeExtensionPaths, mayLoadProjectResources, runtimeExtensionSelectors, async () => runtimePackageFiles);
  const extensionLoader = extensionStartup?.loader ?? new ExtensionLoader(extensionRegistry, {
    cwd: workspaceCwd,
    includeGlobalLocation: false,
    includeProjectLocation: !cliArguments.noExtensions,
    includeEnvironmentPaths: !cliArguments.noExtensions,
    paths: runtimeExtensionPaths,
    isolatedPackageFiles: () => runtimePackageFiles,
    selectors: runtimeExtensionSelectors,
    isProjectTrusted: mayLoadProjectResources,
  });
  const registerSkillTool = async (): Promise<void> => {
    await extensionRegistry.unload('builtin:skills');
    const skills = resourceManager.getModelInvocableSkills();
    if (skills.length === 0) return;
    await extensionRegistry.load('builtin:skills', api => {
      api.registerTool({
        name: 'load_skill',
        description: `Charger les instructions d'un skill disponible : ${skills.map(skill => skill.name).join(', ')}`,
        parameters: {
          type: 'object',
          properties: { name: { type: 'string', enum: skills.map(skill => skill.name) } },
          required: ['name'],
          additionalProperties: false,
        },
        execute: input => {
          const name = String((input as { name?: unknown }).name ?? '');
          const skill = skills.find(candidate => candidate.name === name);
          if (!skill) return { content: `Skill indisponible pour le modèle : ${name}`, isError: true };
          return { content: skill.instructions, details: { name: skill.name, filePath: skill.filePath } };
        },
      });
    });
  };

  extensionRegistry.setReloadHandler(async () => {
    const commandContext = commandHandler.getContext();
    const sessionId = commandContext.currentSessionId, cwd = workspaceCwd;
    const source = sessionId ? sessionManager.get(sessionId) : undefined;
    const leaf = source?.activeLeafId, workspaceId = source?.workspaceId;
    const previousEpoch = hostControlLifetime.signal;
    const identity = source?.cwd === cwd ? await lstat(cwd).catch(() => undefined) : undefined;
    const sameSource = () => !!source && !shuttingDown && !providerHost.signal.aborted
      && currentSessionId === sessionId && commandContext.currentSessionId === sessionId
      && sessionManager.get(source.id) === source && workspaceCwd === cwd && source.cwd === cwd
      && source.workspaceId === workspaceId && source.activeLeafId === leaf;
    await reloadAgentSettings();
    await reloadKeybindings();
    await mcpHost.setEnabled(builtinExtensions.mcp);
    await refreshPluginService();
    const refreshedStoreId = `${settingsResolution.agentDirTrusted ? 'persistent' : 'memory'}:${path.resolve(settingsResolution.agentDir)}`;
    const refreshedRuntime = await createCliProviderRuntime(
      settingsResolution.agentDir,
      settingsResolution.settings,
      process.env,
      providerRuntime.credentialStoreId === refreshedStoreId ? providerRuntime.credentials : undefined,
      settingsResolution.agentDirTrusted,
      extensionRegistry.getProviderDefinitions(),
      outputCredentialRedactor,
      offline,
      providerHost.signal,
    );
    const refreshedProviders = createConfiguredProviders(process.env, {
      credentials: refreshedRuntime.values,
      githubCopilot: refreshedRuntime.githubCopilot,
      openaiCodex: refreshedRuntime.openaiCodex,
      kimiCodingAuthMode: refreshedRuntime.kimiCodingAuthMode,
      anthropicAuthMode: refreshedRuntime.anthropicAuthMode,
      anthropicOAuth: refreshedRuntime.anthropicOAuth,
      anthropicFederation: refreshedRuntime.anthropicFederation,
      vertexAdc: refreshedRuntime.vertexAdc,
      vertexAuthMode: refreshedRuntime.vertexAuthMode,
      bedrockProfile: refreshedRuntime.bedrockProfile,
      kimiOAuth: refreshedRuntime.kimiOAuth,
      metaOAuth: refreshedRuntime.metaOAuth,
      xaiOAuth: refreshedRuntime.xaiOAuth,
      network: refreshedRuntime.network,
    });
    for (const name of [...configuredProviders.keys()]) {
      if (!commandContext.extensionProviderNames.has(name)) configuredProviders.delete(name);
    }
    for (const [name, provider] of refreshedProviders) configuredProviders.set(name, provider);
    providerRuntime.close();
    providerRuntime = refreshedRuntime;
    commandContext.providerLifetime = refreshedRuntime.signal;
    commandContext.credentialService = refreshedRuntime.credentials;
    commandContext.providerCredentialValues = refreshedRuntime.values;
    commandContext.providerNetwork = refreshedRuntime.network;
    const refreshedModelSettings = applyAgentModelSettings({
      provider: cliArguments.provider,
      model: cliArguments.model,
      models: cliArguments.models,
      apiKey: cliArguments.apiKey,
    }, settingsResolution.settings);
    commandHandler.refreshExtensionProviders();
    const refreshedStartup = await resolveStartupProvider(configuredProviders, { ...refreshedModelSettings.selection, offline }, process.env, extensionRegistry.virtualModels, refreshedRuntime);
    refreshedStartup.scopeDiagnostics?.forEach(() => process.stderr.write('Warning: A model scope entry could not be resolved.\n'));
    commandContext.provider = refreshedStartup.provider;
    commandContext.providerKey = refreshedStartup.providerName;
    commandContext.modelPatterns = refreshedModelSettings.modelPatterns;
    const refreshedModel = refreshedStartup.model ?? refreshedStartup.provider.getConfiguredModel();
    commandContext.thinkingLevel = clampPublishedThinkingLevel(
      coreThinkingLevel(cliArguments.thinking)
        ?? refreshedStartup.thinkingLevel
        ?? resolveAgentThinkingLevel(settingsResolution.settings, refreshedStartup.providerName, refreshedModel)
        ?? commandContext.thinkingLevel,
      getSupportedThinkingLevels(refreshedStartup.providerName, refreshedModel, extensionRegistry.virtualModels, refreshedStartup.provider),
    );
    sessionManager.setCompactionSettings(resolveAgentCompactionSettings(
      settingsResolution.settings,
      refreshedStartup.providerName,
      refreshedModel,
    ));
    const refreshedWindow = resolveAgentCompactionContextWindow(
      refreshedStartup.providerName, refreshedModel, refreshedStartup.provider,
    );
    sessionManager.setCompactionContextWindow(refreshedWindow);
    if (commandContext.currentSessionId && sessionManager.get(commandContext.currentSessionId)) {
      sessionManager.setCompactionContextWindow(refreshedWindow, commandContext.currentSessionId);
    }
    interactiveQueue.setMode('steer', settingsResolution.settings.steeringMode ?? 'one-at-a-time');
    interactiveQueue.setMode('follow-up', settingsResolution.settings.followUpMode ?? 'one-at-a-time');
    await reloadInstructionPrompt();
    packagePaths = await loadPackagePaths();
    if (!themeSelectedInteractively) {
      activeThemeSelection = configuredThemeSelection(settingsResolution, cliArguments);
    }
    try {
      // Never retain an old catalogue across a trust/settings generation failure.
      themeSources = [];
      themeSources = await loadThemeSources();
      theme = await ThemeManager.load(
        activeThemeSelection,
        themeSources,
        process.env,
        { cwd: workspaceCwd, projectTrusted: mayLoadProjectResources() },
      );
      terminal.setTheme(extensionTheme?.palette ?? theme);
      await activateSystemThemeProbe();
    } catch (error) {
      reportError(`Thème ignoré : ${error instanceof Error ? error.message : String(error)}`);
    }
    resourceManager = createResourceManager();
    const resources = await resourceManager.loadAll();
    resourceDiagnosticCount = resources.errors.length;
    for (const error of resources.errors) reportError(`Ressource : ${error.message}`);
    const departure=extensionLoader.captureReloadDeparture();
    const result = await extensionLoader.reload();
    extensionDiagnosticCount = result.errors.length;
    const activate = result.committed && !previousEpoch.aborted && sameSource();
    if (result.committed) {
      retireHostControls(true);
      terminalInteractions?.cancel();
      cliArguments = parseCliArguments(rawArguments, extensionRegistry.getOptions());
      extensionRegistry.setOptionValues(cliArguments.extensionOptions);
    }
    for (const failure of result.errors) {
      reportError(`Extension ${failure.path}: ${failure.error.message}`);
    }
    const epoch = hostControlLifetime.signal;
    await registerSkillTool();
    if (activate && sessionId && identity?.isDirectory()) {
      // A physical reload that committed owns activation, not the now-retired command handle.
      const scope={
        cwd, current: () => !epoch.aborted && sameSource(),
        authorize: async () => {
          if (await workspaceManager.resolve(cwd, {kind:'directory'}) !== cwd || !await checkProjectTrust(cwd)) return false;
          const root = await lstat(cwd);
          return root.isDirectory() && root.dev === identity.dev && root.ino === identity.ino;
        },
      };
      await departure(scope,sessionId);
      if(scope.current()) await extensionRegistry.emitScoped('session:activate',scope,{sessionId,reason:'reload'});
    }
  });
  const extensionLoadResult = extensionStartup
    ? { errors: [] }
    : await extensionLoader.loadAll();
  rejectInvalidPackageExtensions = true;
  extensionDiagnosticCount = extensionLoadResult.errors.length;
  for (const failure of extensionLoadResult.errors) {
    reportError(`Extension ${failure.path}: ${failure.error.message}`);
  }
  await registerSkillTool();

  const toolSelectionOptions = (dynamicTools: () => readonly RegisteredAgentTool[] = () => [], preset?: Session['toolPreset'], hasPotentialSearchableTools = false) => {
    const configuredDefaults = resolveAgentDefaultTools(
      settingsResolution.settings.defaultTools,
      DEFAULT_CODING_TOOL_NAMES,
    );
    return cliToolSelectionOptions(() => [...extensionRegistry.getTools(), ...dynamicTools()], {
      tools: cliArguments.tools,
      excludeTools: cliArguments.excludeTools,
      codemodeConfigured: Boolean(settingsResolution.settings.codemode),
      hasPotentialSearchableTools,
      preset,
      defaultTools: configuredDefaults ?? DEFAULT_CODING_TOOL_NAMES,
      builtInExtensionId: 'builtin:workspace-tools',
      includeNonBuiltInByDefault: true,
      noBuiltInTools: cliArguments.noBuiltinTools,
      noTools: cliArguments.noTools,
    });
  };
  const selectedTools = () => {
    const registered = extensionRegistry.getTools();
    const unknown = unknownCliToolNames(registered, cliArguments);
    if (unknown.length) throw new Error(`Unknown tool name(s): ${unknown.join(', ')}.`);
    return selectRegisteredTools(registered, toolSelectionOptions());
  };
  try { selectedTools(); }
  catch (error) {
    reportError(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
    await cleanupEarlyExit();
    return;
  }

  const effectiveModelSettings = applyAgentModelSettings({
    provider: cliArguments.provider,
    model: cliArguments.model,
    models: cliArguments.models,
    apiKey: cliArguments.apiKey,
  }, settingsResolution.settings);
  try {
    providerRuntime = await createCliProviderRuntime(
      settingsResolution.agentDir,
      settingsResolution.settings,
      process.env,
      undefined,
      settingsResolution.agentDirTrusted,
      extensionRegistry.getProviderDefinitions(),
      outputCredentialRedactor,
      offline,
      providerHost.signal,
    );
  } catch (error) {
    reportError(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
    await cleanupEarlyExit();
    return;
  }
  // First hydration waits for encrypted credentials; keep the full locked legacy scrub.
  if (!cliArguments.noSession) await sessionManager.loadAllSessions();
  const configuredProviders: Map<string, AiProvider> = createConfiguredProviders(process.env, {
    credentials: providerRuntime.values,
    githubCopilot: providerRuntime.githubCopilot,
    openaiCodex: providerRuntime.openaiCodex,
    kimiCodingAuthMode: providerRuntime.kimiCodingAuthMode,
    anthropicAuthMode: providerRuntime.anthropicAuthMode,
    anthropicOAuth: providerRuntime.anthropicOAuth,
    anthropicFederation: providerRuntime.anthropicFederation,
    vertexAdc: providerRuntime.vertexAdc,
    vertexAuthMode: providerRuntime.vertexAuthMode,
    bedrockProfile: providerRuntime.bedrockProfile,
    kimiOAuth: providerRuntime.kimiOAuth,
    metaOAuth: providerRuntime.metaOAuth,
    xaiOAuth: providerRuntime.xaiOAuth,
    network: providerRuntime.network,
  });

  const commandHandler = new CommandHandler(
    sessionManager,
    store,
    terminal,
    extensionRegistry,
    trustManager,
    {
      cwd: workspaceCwd,
      workspaceManager,
      workspaceId: workspaceDescriptor.id,
      isProjectTrusted,
      enabledToolNames: () => selectedTools().map(tool => tool.name),
      modelPatterns: effectiveModelSettings.modelPatterns,
      offline,
      settingsInfo: () => `${formatAgentSettingsSummary(settingsResolution)}\nActive theme: ${terminal.getThemeName()}\nActive terminal: ${fullscreenTerminal ? 'fullscreen' : 'regular'} (startup selection)`,
      agentSettings: () => settingsResolution.settings,
      providers: configuredProviders,
      credentialService: providerRuntime.credentials,
      providerLifetime: providerRuntime.signal,
      providerCredentialValues: providerRuntime.values,
      enrollProviderCredential: value => outputCredentialRedactor.add(value),
      allowCredentialReveal: applicationMode === 'interactive'
        && process.stdin.isTTY === true && process.stdout.isTTY === true,
      providerNetwork: providerRuntime.network,
      mcpControl: {
        overview: async () => mcpHost.decorateInventory(await inspectMcpConfig({
          agentDir: settingsResolution.agentDir,
          cwd: workspaceCwd,
          trustManager,
        })),
        prepare: (sessionId, preset, signal) => mcpHost.prepareForPrompt({
          sessionId,
          cwd: workspaceCwd,
          preset,
          signal,
        }),
        finish: sessionId => mcpHost.finishPrompt(sessionId),
        reconnect: sessionId => mcpHost.reconnect(sessionId),
        manage: async (args, signal) => {
          const output: string[] = [];
          await runMcpCommand(args, {
            cwd: workspaceCwd, signal, allowOAuthPaste: false,
            host: mcpHost,
            stdout: value => output.push(value),
            stderr: value => terminal.writeOutput(redactOutput(value)),
            onChanged: async (_scope, name) => {
              // Inherited targets and OAuth identities may be shared across scopes.
              await Promise.all((['global', 'project'] as const).map(scope => mcpHost.disconnectServer(scope, name)));
            },
          });
          return output.join('').trim();
        },
      },
      redactText: redactOutput,
      redactJson: value => outputCredentialRedactor.redactJson(value),
      themeControl: {
        current: () => terminal.getThemeName(),
        list: async () => {
          const active = extensionTheme?.palette ?? theme;
          const inventory = await ThemeManager.inventory(
            themeSources,
            active.provenance.path,
            { cwd: workspaceCwd, projectTrusted: mayLoadProjectResources() },
          );
          // Direct --theme paths need not belong to discovery. Report the already
          // loaded palette without granting it future discovery/read authority.
          if (!inventory.some(item => item.provenance.path === active.provenance.path)) {
            inventory.unshift({ name: active.name, mode: active.mode, active: true, valid: true,
              provenance: { ...active.provenance, trusted: active.provenance.scope === 'project'
                ? mayLoadProjectResources() : active.provenance.trusted } });
          }
          return inventory;
        },
        select: async selection => {
          const selected = await ThemeManager.load(
            selection,
            themeSources,
            process.env,
            { cwd: workspaceCwd, projectTrusted: mayLoadProjectResources() },
          );
          activeThemeSelection = selection;
          themeSelectedInteractively = true;
          extensionTheme = undefined;
          theme = selected;
          terminal.setTheme(selected);
          await activateSystemThemeProbe();
          return theme.name;
        },
      },
    },
  );
  let ctx = commandHandler.getContext();
  let startupSession: Session | undefined;
  const selectStartupSession = () => resolveStartupSession({ sessionManager, args: cliArguments, cwd: workspaceCwd,
    workspaceId: workspaceDescriptor.id, interactive: applicationMode === 'interactive', chooseSession: chooseStartupSession });
  try {
    if (cliArguments.session || cliArguments.continueSession || cliArguments.resume || cliArguments.fork) {
      startupSession = await selectStartupSession();
      if (!cliArguments.model && !cliArguments.provider) {
        const fallback = await resolveVirtualModelFallback(sessionManager, startupSession.id, extensionRegistry.virtualModels, name => ctx.providers.get(name));
        if (fallback) {
          await sessionManager.update(startupSession.id, { model: fallback.selection.id, providerConfig: { type: fallback.selection.provider } });
          ctx.thinkingLevel = fallback.selection.thinkingLevel ?? 'off';
          process.stderr.write('Warning: Saved virtual router unavailable; resuming its last physical model.\n');
        }
        if (startupSession.model && startupSession.providerConfig?.type) {
          effectiveModelSettings.selection = { ...effectiveModelSettings.selection,
            provider: startupSession.providerConfig.type, model: startupSession.model };
        }
      }
    }
    const startup = await resolveStartupProvider(ctx.providers, { ...effectiveModelSettings.selection, offline }, process.env, extensionRegistry.virtualModels, providerRuntime);
    startup.scopeDiagnostics?.forEach(() => process.stderr.write('Warning: A model scope entry could not be resolved.\n'));
    ctx.provider = startup.provider;
    ctx.providerKey = startup.providerName;
    const startupModel = startup.model ?? startup.provider.getConfiguredModel();
    const requestedThinking = coreThinkingLevel(cliArguments.thinking)
      ?? startup.thinkingLevel
      ?? resolveAgentThinkingLevel(settingsResolution.settings, startup.providerName, startupModel)
      ?? ctx.thinkingLevel;
    ctx.thinkingLevel = clampPublishedThinkingLevel(
      requestedThinking,
      getSupportedThinkingLevels(startup.providerName, startupModel, extensionRegistry.virtualModels, startup.provider),
    );
    sessionManager.setCompactionSettings(resolveAgentCompactionSettings(
      settingsResolution.settings,
      startup.providerName,
      startupModel,
    ));
    sessionManager.setCompactionContextWindow(resolveAgentCompactionContextWindow(startup.providerName, startupModel, startup.provider));
  } catch (error) {
    if (!(error instanceof StartupSessionSelectionCancelledError)) {
      const message = error instanceof Error ? error.message : String(error);
      if (fullscreenTerminal && !fullscreenTerminal.isActive()) process.stderr.write(`Error: ${redactOutput(message)}\n`);
      else reportError(message);
      process.exitCode = 2;
    }
    await cleanupEarlyExit();
    return;
  }

  let loadedPromptFiles: Awaited<ReturnType<typeof loadPromptFiles>>;
  try {
    loadedPromptFiles = await loadPromptFiles(
      workspaceManager,
      workspaceCwd,
      cliArguments.fileArgs,
    );
  } catch (error) {
    reportError(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    await cleanupEarlyExit();
    return;
  }
  const remainingInitialMessages = [...cliArguments.messages];
  const firstMessageParts = [pipedInput, loadedPromptFiles.text, remainingInitialMessages.shift()]
    .filter((part): part is string => Boolean(part));
  const initialPrompts: Array<{ content: string; images?: MessageContentBlock[] }> = [];
  if (firstMessageParts.length) {
    initialPrompts.push({
      content: firstMessageParts.join(''),
      ...(loadedPromptFiles.images.length ? { images: loadedPromptFiles.images } : {}),
    });
  }
  initialPrompts.push(...remainingInitialMessages.map(content => ({ content })));
  if (printMode && initialPrompts.length === 0) {
    reportError('Print and JSON modes require a prompt, @file, or piped input.');
    process.exitCode = 2;
    await cleanupEarlyExit();
    return;
  }

  async function reloadKeybindings(): Promise<void> {
    if (applicationMode !== 'interactive' || earlyCleanupPromise || shuttingDown) return;
    const generation = ++keybindingGeneration;
    const source = resolveKeybindingSource({ cwd: workspaceCwd, home: homedir(),
      agentDir: settingsResolution.agentDir, agentDirTrusted: settingsResolution.agentDirTrusted,
      projectTrusted: mayLoadProjectResources(), explicitPath: keybindingFileOverride });
    if (!source.eligible || source.path !== selectedKeybindingPath) keyBindings.clearConfig();
    selectedKeybindingPath = source.path;
    if (!source.eligible) { reportError(`Keybinding source unavailable (${source.reason}).`); return; }
    if (source.kind === 'agent-directory') {
      try { await lstat(source.path!); }
      catch (error) {
        if (generation !== keybindingGeneration || earlyCleanupPromise || shuttingDown) return;
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
          keyBindings.clearConfig(); return;
        }
      }
    }
    if (generation !== keybindingGeneration || earlyCleanupPromise || shuttingDown) return;
    await keyBindings.loadFromFile(source.path!);
  }
  await reloadKeybindings();

  try {
    startupSession ??= await selectStartupSession();
  } catch (error) {
    if (!(error instanceof StartupSessionSelectionCancelledError)) {
      const message = error instanceof Error ? error.message : String(error);
      // Startup selection precedes fullscreen entry; its buffered renderer is not visible yet.
      if (fullscreenTerminal && !fullscreenTerminal.isActive()) process.stderr.write(`Error: ${redactOutput(message)}\n`);
      else reportError(message);
      process.exitCode = 2;
    }
    await cleanupEarlyExit();
    return;
  }
  let currentSessionId = startupSession.id;
  const updateProgramResume = (): void => {
    if (!programResume || shuttingDown) return;
    const source = sessionManager.get(currentSessionId);
    const file = resumeFlags && source?.messages.length && source.cwd === workspaceCwd && settingsResolution.agentDirTrusted
      && sessionProjectTrust !== true ? store.getSessionFilePath(source.id) : undefined;
    if (!file || !resumeFlags) { programResume.clear(); return; }
    let regular = false;
    try { regular = lstatSync(file).isFile(); } catch { /* Missing journal: do not advertise a replacement. */ }
    const argv = ['ai-harness', '--agent-dir', settingsResolution.agentDir, '--session', file, ...resumeFlags];
    if (explicitSessionDirectory) argv.push('--session-dir', explicitSessionDirectory);
    if (sessionProjectTrust === false && cliArguments.projectTrust === undefined) argv.push('--no-approve');
    if (!regular || [workspaceCwd, ...argv].some(argument => redactOutput(argument) !== argument)) programResume.clear();
    else programResume.update(argv, workspaceCwd);
  };
  let selectedByExtension: {destination:Session; reason:'new'|'switch'|'fork'|'clone'} | undefined;
  const takeOwnedSelection = () => { const selected=selectedByExtension;selectedByExtension=undefined;return selected; };
  const selectedName = (provider:AiProvider,saved?:string):string => {
    const key=ctx.providerKey;
    if (key && ctx.providers.get(key)===provider) return key;
    return saved && ctx.providers.get(saved)===provider ? saved : provider.getProviderType();
  };
  let statusRevision = 0;
  let gitBranch: string | undefined;
  let effectiveStatusModel: { provider: string; model?: string } | undefined;
  const refreshTerminalStatus = async (): Promise<void> => {
    if (printMode || shuttingDown) return;
    const revision = ++statusRevision;
    const sessionId = currentSessionId;
    const provider = ctx.provider;
    const snapshot = await createTerminalStatus({
      sessionManager, sessionId, cwd: workspaceCwd,
      sessionFile: store.getSessionFilePath(sessionId),
      provider: effectiveStatusModel?.provider ?? provider?.getProviderType(),
      providerInstance: effectiveStatusModel ? ctx.providers.get(effectiveStatusModel.provider) : provider,
      model: effectiveStatusModel?.model ?? provider?.getConfiguredModel(),
      thinking: ctx.thinkingLevel,
      resources: {
        skills: resourceManager.listSkills().length,
        prompts: resourceManager.listPrompts().length,
        extensions: extensionRegistry.list().length,
        instructions: instructionCount,
        diagnostics: resourceDiagnosticCount + extensionDiagnosticCount
          + instructionDiagnosticCount + settingsResolution.diagnostics.length,
      },
    });
    if (gitBranch && isProjectTrusted()) snapshot.gitBranch = redactOutput(gitBranch);
    if (revision === statusRevision && sessionId === currentSessionId && !shuttingDown) terminal.setStatus(snapshot);
  };
  const onTerminalSessionUpdate = async ({ sessionId }: { sessionId: string }): Promise<void> => {
    if (sessionId === currentSessionId) { updateProgramResume(); await refreshTerminalStatus(); }
  };
  if (!printMode) {
    sessionManager.on('session:update', onTerminalSessionUpdate);
    sessionManager.on('compaction:end', onTerminalSessionUpdate);
  }

  sessionManager.setAutoCompactionCallback(async (_sessionId, toCompact, _keptEntries, signal) => {
    const provider = ctx.provider;
    if (!provider?.validateConfig()) throw new Error('No configured provider for automatic compaction.');
    assertCompactionTranscript(toCompact);
    const messages = getSummaryModelMessages(compactionMessagesFromEntries(toCompact));
    assertCompactionTranscript(messages);
    const chat: AiProvider['chat'] = (messages, options) => extensionRegistry.chat(provider, messages, options, name => ctx.providers.get(name),options?.signal?ctx.createDirectChatHost?.(provider,options.sessionId):undefined);
    const providerName = provider.getProviderType(), model = provider.getConfiguredModel();
    const thinking = ctx.thinkingLevel;
    const rawResponse = await chat(messages, {
      thinking,
      systemPrompt: 'Summarize this conversation while preserving decisions and unresolved tasks.',
      tools: [], maxTokens: 4096,
      signal,
    });
    const content = Object.getOwnPropertyDescriptor(rawResponse, 'content');
    if (content && 'value' in content && typeof content.value === 'string' && !content.value.trim()) {
      throw new Error('Automatic compaction produced an empty summary.');
    }
    const response = copyCompactionResponse(rawResponse);
    return {
      summary: response.content,
      provider: response.provider ?? providerName,
      model: response.model ?? model,
      usage: normalizeProviderUsage(response.usage),
    };
  });
  sessionManager.on('compaction:start', async event => {
    if (event.automatic) await jsonOutput?.events.compactionStart('threshold');
  });
  sessionManager.on('compaction:end', async event => {
    if (!event.automatic) return;
    const compacted = sessionManager.get(event.sessionId);
    await jsonOutput?.events.compactionEnd('threshold', {
      result: {
        summary: typeof compacted?.metadata?.compactionSummary === 'string'
          ? compacted.metadata.compactionSummary : '',
        firstKeptEntryId: compacted?.messages[0]?.id,
        tokensBefore: event.tokensBefore,
        estimatedTokensAfter: event.tokensAfter,
        ...(() => {
          const stats = compacted?.metadata?.compactionStats as {
            provider?: string;
            model?: string;
            usage?: NonNullable<Session['usage']>;
          } | undefined;
          return stats?.usage ? {
            usage: toJsonProtocolUsage(stats.usage, stats.provider, stats.model),
          } : {};
        })(),
        details: {},
      },
    });
  });
  sessionManager.on('compaction:error', async event => {
    if (event.automatic) {
      await jsonOutput?.events.compactionEnd('threshold', { aborted: event.cancelled, error: event.error });
    }
  });

  ctx.currentSessionId = currentSessionId;
  terminal.setDisplayRevisionSource(()=>extensionRegistry.getMarkdownRevision());
  const detachMarkdown=extensionRegistry.onMarkdownChange(()=>fullscreenTerminal?.render());
  providerHost.signal.addEventListener('abort',detachMarkdown,{once:true});
  ctx.createHostControl = (signal,command) => createHostControl(signal,command);
  if (!printMode) ctx.captureSelectionChange = captureSelectionChange;
  if (!printMode) ctx.captureSessionSelection = caller => {
    const id=currentSessionId, source=sessionManager.get(id), cwd=workspaceCwd;
    if (!source || source.cwd!==cwd) return;
    const {workspaceId,activeLeafId}=source, context=ctx;
    const action=caller??context.signal;
    const signal=AbortSignal.any([hostControlLifetime.signal,providerHost.signal,...(action?[action]:[])]);
    const current=()=>!shuttingDown&&ctx===context&&currentSessionId===id&&context.currentSessionId===id
      &&workspaceCwd===cwd&&sessionManager.get(id)===source&&source.cwd===cwd
      &&source.workspaceId===workspaceId&&source.activeLeafId===activeLeafId;
    return extensionRegistry.captureSessionSelection({cwd,current,authorize:async()=>
      await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)},signal);
  };
  if(applicationMode==='interactive'&&process.stdin.isTTY&&process.stdout.isTTY)ctx.captureCommandDraft=(ownsCommand,projectCwd)=>{
    const driver=inputDriver,revision=driver.getRevision?.(),id=currentSessionId,source=sessionManager.get(id),cwd=workspaceCwd;
    const epoch=hostControlLifetime.signal,caller=ctx.signal,workspace=source?.workspaceId;
    if(revision===undefined||!caller||!source||source.cwd!==cwd||projectCwd&&projectCwd!==cwd)return;
    const initialText=driver.getValue(),initialCursor=driver.getCursor?.();
    const current=()=>!shuttingDown&&!epoch.aborted&&!caller.aborted&&ownsCommand()&&currentSessionId===id&&ctx.currentSessionId===id
      &&sessionManager.get(id)===source&&source.cwd===cwd&&source.workspaceId===workspace&&ctx.cwd===cwd&&driver===inputDriver
      &&driver.getRevision?.()===revision&&driver.getValue()===initialText&&driver.getCursor?.()===initialCursor
      &&!activeSessionNavigation&&!externalEditorOpen&&!hotkeyView&&!terminalInteractions?.active;
    if(!current())return;
    let text=initialText,cursor=initialCursor??text.length,changed=false;
    const stage=(next:string,caret:number)=>{
      if(Buffer.byteLength(next)<=65_536){text=next;cursor=caret;changed=true;}
    };
    return {
      replace:next=>stage(next,next.length),
      paste:chunk=>stage(text.slice(0,cursor)+chunk+text.slice(cursor),cursor+chunk.length),
      publish:async()=>{
        if(!changed||!current()||await workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined)!==cwd
          ||!await checkProjectTrust(cwd).catch(()=>false)||!current())return;
        const safe=redactOutput(text),before=redactOutput(text.slice(0,cursor));
        if(Buffer.byteLength(safe)<=65_536&&!/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(safe))driver.replaceValue(safe,safe.startsWith(before)?before.length:safe.length);
      },
    };
  };
  ctx.createDirectChatHost = (provider,sessionId) => {
    if(!sessionId)return undefined;
    const source=sessionManager.get(sessionId),cwd=source?.cwd,epoch=hostControlLifetime.signal;
    if(!source||cwd!==workspaceCwd)return undefined;
    const selectionProvider=selectedName(provider,source.providerConfig?.type);
    const current=()=>!epoch.aborted&&!shuttingDown&&currentSessionId===sessionId&&ctx.currentSessionId===sessionId&&ctx.provider===provider
      &&sessionManager.get(sessionId)===source&&source.cwd===cwd&&selectedName(provider,source.providerConfig?.type)===selectionProvider;
    return{sessionManager,selectionProvider,authorize:async()=>current()&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current(),enroll:value=>outputCredentialRedactor.add(value)};
  };
  const activeSession = sessionManager.get(currentSessionId);
  if (!activeSession) throw new Error('Aucune session active.');
  const retireDeletedHostScope = ({sessionId}: {sessionId: string}) => { if (sessionId === currentSessionId) retireHostControls(true); };
  sessionManager.on('session:delete',retireDeletedHostScope);
  providerHost.signal.addEventListener('abort',()=>sessionManager.off('session:delete',retireDeletedHostScope),{once:true});
  let panelCache:{current:()=>boolean;lines:string[];header?:string;footer?:string}|undefined;
  fullscreenTerminal?.setPanelProvider(()=>panelCache?.current()?panelCache:undefined);
  if(fullscreenTerminal || terminalTitleEnabled){
    const detachPanels=extensionRegistry.onUIChange(()=>{publishTerminalTitle();fullscreenTerminal?.render();});
    providerHost.signal.addEventListener('abort',()=>{detachPanels();publishTerminalTitle();},{once:true});
  }
  async function refreshToolOutputView(signal?: AbortSignal): Promise<void> {
    if (applicationMode !== 'interactive' || !process.stdin.isTTY || !process.stdout.isTTY) return;
    const id = currentSessionId, cwd = workspaceCwd, source = sessionManager.get(id), workspaceId = source?.workspaceId;
    const epoch = hostControlLifetime.signal, view = extensionRegistry.captureToolOutputView(cwd);
    const current = () => !shuttingDown && !epoch.aborted && currentSessionId === id && workspaceCwd === cwd
      && sessionManager.get(id) === source && source?.cwd === cwd && source.workspaceId === workspaceId && view?.current() === true;
    if (!view || signal?.aborted || !current()) { terminal.setToolOutputView(); return; }
    const allowed = await workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined) === cwd
      && await checkProjectTrust(cwd).catch(()=>false);
    if (current() && !signal?.aborted) terminal.setToolOutputView(allowed ? () => current() ? view.expanded : undefined : undefined);
  }
  async function refreshPanels(){
    await refreshToolOutputView();
    if(!fullscreenTerminal && !terminalTitleEnabled)return;
    if(!panelCache?.current())publishTerminalTitle();
    panelCache=undefined;
    const panels=extensionRegistry.getUIComponents().filter(panel=>panel.placement==='title'?terminalTitleEnabled:panel.placement!=='working'&&panel.placement!=='hidden-thinking'&&!!fullscreenTerminal).slice(0,32);
    if(!panels.length)return;
    const revision=extensionRegistry.getUIRevision(),epoch=hostControlLifetime.signal,id=currentSessionId,cwd=workspaceCwd,session=sessionManager.get(id),provider=ctx.provider,providerKey=ctx.providerKey;
    const current=()=>!shuttingDown&&!epoch.aborted&&revision===extensionRegistry.getUIRevision()&&workspaceCwd===cwd&&currentSessionId===id&&ctx.currentSessionId===id&&sessionManager.get(id)===session&&session?.cwd===cwd&&ctx.provider===provider&&ctx.providerKey===providerKey;
    const authorized=async()=>current()&&await workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined)===cwd&&await checkProjectTrust(cwd).catch(()=>false)&&current();
    const lines:string[]=[];let bytes=0,header:string|undefined,footer:string|undefined,title:string|undefined;
    for(const panel of panels){
      if(panel.placement==='header' && header || panel.placement==='footer' && footer || panel.placement==='title' && title)continue;
      if(!await authorized()||!current()){publishTerminalTitle();return;}
      try{
        const line=terminalText(redactOutput(panel.render({currentSessionId:id,provider:providerKey}))),size=Buffer.byteLength(line);
        if(line.trim() && bytes+size<=65536){
          if(panel.placement==='header')header=line;
          else if(panel.placement==='footer')footer=line;
          else if(panel.placement==='title'){
            const safeTitle=redactOutput(line); // Filtering controls can join fragments of a known secret.
            if(!safeTitle.trim() || Buffer.byteLength(safeTitle)>1024 || /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(safeTitle))continue;
            title=safeTitle;
          } else lines.push(line);
          bytes+=size;
        }
      }catch{/* Omit a failed frame; guest errors are not terminal content. */}
    }
    if(await authorized()&&current()){panelCache={current,lines,header,footer};publishTerminalTitle(title);}
    else publishTerminalTitle();
  }
  async function captureStreamFrame(placement: 'working' | 'hidden-thinking', signal: AbortSignal):
    Promise<{ read: (step?: number) => string | undefined; readHistory: () => string | undefined; animated: boolean } | undefined> {
    if (applicationMode !== 'interactive' || !process.stdin.isTTY || !process.stdout.isTTY || signal.aborted) return;
    const revision = extensionRegistry.getUIRevision(), id = currentSessionId, cwd = workspaceCwd;
    const source = sessionManager.get(id), workspaceId = source?.workspaceId, epoch = hostControlLifetime.signal;
    const provider = ctx.provider, providerKey = ctx.providerKey;
    const panels = extensionRegistry.getUIComponents().filter(panel => panel.placement === placement
      && (panel.projectCwd === undefined || panel.projectCwd === cwd));
    if (!panels.length || !source || source.cwd !== cwd) return;
    const ownsFrame = () => !epoch.aborted && !shuttingDown && revision === extensionRegistry.getUIRevision()
      && id === currentSessionId && cwd === workspaceCwd && sessionManager.get(id) === source && source.cwd === cwd
      && source.workspaceId === workspaceId && ctx.provider === provider && ctx.providerKey === providerKey;
    const current = () => !signal.aborted && ownsFrame();
    const authorize = async () => current() && await workspaceManager.resolve(cwd, {kind:'directory'}).catch(()=>undefined) === cwd
      && await checkProjectTrust(cwd).catch(()=>false) && current();
    if (!await authorize()) return;
    for (const panel of panels) {
      if (!current()) return;
      try {
        const raw = panel.render({ currentSessionId:id, provider:providerKey });
        const text = redactOutput(terminalText(redactOutput(raw)));
        if (!(placement === 'working' && raw === '') && (!text.trim() || Buffer.byteLength(text) > 256
          || /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(text))) continue;
        const frames = text ? panel.frames?.map(frame => redactOutput(`${frame} ${text}`)) : undefined;
        if (await authorize()) return {
          read: (step = 0) => current() ? (frames?.length ? frames[step % frames.length] : text) : undefined,
          readHistory: () => ownsFrame() ? text : undefined,
          animated: (frames?.length ?? 0) > 1,
        };
        return;
      } catch { /* Keep the native status when a panel fails. */ }
    }
    return undefined;
  }
  await extensionRegistry.emit('system:ready');
  if (!printMode && activeSession) await observeSessionActivation(activeSession, {reason:'startup'});
  await refreshPanels();
  const hasHiddenThinking = (message: Message) => message.role === 'assistant' && message.blocks?.some(block => block.type === 'reasoning');
  const startupThinking = !printMode && activeSession.messages.some(hasHiddenThinking)
    ? await captureStreamFrame('hidden-thinking', hostControlLifetime.signal) : undefined;

  // Seed the TUI viewport with the active persisted conversation and shell history.
  const startupEntries=printMode?[]:await sessionManager.getActiveBranchEntries(currentSessionId).catch(()=>[]);
  const startupNotices = formatCliTranscriptNotices(startupEntries, settingsResolution.settings.notices);
  // History projection is passive. Restore visible custom text and already admitted presentation only.
  const visibleCustom=startupEntries.flatMap(row=>row.type==='custom_message'&&row.display===true?[row]:[]).slice(-500);
  const restoreCustom=activeSession.cwd===workspaceCwd && visibleCustom.length>0
    && await workspaceManager.resolve(workspaceCwd,{kind:'directory'}).catch(()=>undefined)===workspaceCwd && await checkProjectTrust(workspaceCwd).catch(()=>false)
    && sessionManager.get(currentSessionId)===activeSession && activeSession.cwd===workspaceCwd && activeSession.activeLeafId===startupEntries.at(-1)?.id;
  const shownNotices = new Set(startupNotices.map(notice => `${currentSessionId}:${notice.id}`));
  const startupHistory = [
    ...(restoreCustom?visibleCustom.map(row=>({type:'system' as const,content:terminalText(redactOutput(row.content)),timestamp:new Date(row.timestamp)})):[]),
    ...(sessionManager.get(currentSessionId)?.messages ?? []).flatMap(message => [{
      type: message.role === 'user' || message.role === 'assistant' ? message.role : 'system' as const,
      content: redactOutput(message.content),
      timestamp: message.timestamp,
      ...(startupThinking && hasHiddenThinking(message) ? {hiddenThinking:startupThinking.readHistory} : {}),
    }, ...startupNotices.filter(notice => notice.afterEntryId === message.id).map(notice => ({
      type: 'system' as const, content: notice.content, timestamp: message.timestamp,
    }))]),
    ...(sessionManager.get(currentSessionId)?.commands ?? []).map(command => ({
      type: 'command' as const,
      content: redactOutput(`$ ${command.command}\n${command.output ?? ''}\n[${command.status}${command.exitCode === undefined ? '' : ` · exit ${command.exitCode}`}]`),
      timestamp: command.timestamp,
    })),
  ].sort((left, right) => left.timestamp.getTime() - right.timestamp.getTime());
  for (const entry of startupHistory) {
    terminal.addTranscriptEntry({ type: entry.type, content: entry.content,
      ...('hiddenThinking' in entry ? { hiddenThinking: entry.hiddenThinking } : {}) });
  }

  const shellController = new InteractiveShellController(sessionManager, terminal, {
    getSessionId: () => currentSessionId,
    getCwd: () => workspaceCwd,
    isTrusted: () => checkProjectTrust(),
    reportError,
    redactText: redactOutput,
  }, {
    intercept: operation => {
      const session = sessionManager.get(operation.sessionId), hostControl = createHostControl(operation.signal);
      return interceptExtensionShell(extensionRegistry, operation, {
        sessionManager, currentSessionId: operation.sessionId, cwd: operation.cwd,
        notify: (message, level) => { if (level === 'error') reportError(message); else reportOutput(message); },
        ...(hostControl ? {hostControl} : {}),
      }, async () => {
        const current = () => !shuttingDown && currentSessionId === operation.sessionId && workspaceCwd === operation.cwd
          && !!session && sessionManager.get(operation.sessionId) === session && session.cwd === operation.cwd;
        return current() && await checkProjectTrust() === true && current();
      });
    },
    shellPath: () => settingsResolution.settings.shellPath,
    commandPrefix: () => settingsResolution.settings.shellCommandPrefix,
    redactText: redactOutput,
    redactJson: value => outputCredentialRedactor.redactJson(value),
    createTextRedactor: () => outputCredentialRedactor.createStream(),
  });

  const sessionPrompt = (): string => {
    if (hotkeyView) return 'Hotkeys (filter / :next / :close)> ';
    const title = sessionManager.get(currentSessionId)?.title;
    return title ? `${terminalText(redactOutput(title)).replace(/\s+/g, ' ')}: ` : '> ';
  };

  let anthropicWarningShown = false;
  const warnAboutAnthropicSubscription = (): void => {
    if (anthropicWarningShown || printMode || applicationMode !== 'interactive' || !process.stdin.isTTY || !process.stdout.isTTY
      || settingsResolution.settings.warnings?.anthropicExtraUsage === false) return;
    const provider = ctx.provider;
    if (!provider || selectedName(provider) !== 'anthropic' || !isNativeAnthropicOAuthProvider(provider)) return;
    anthropicWarningShown = true;
    reportOutput('Warning: Anthropic subscription usage through AiHarness may be billed per token as extra usage, outside your Claude plan limits. Manage extra usage at https://claude.ai/settings/usage. Set warnings.anthropicExtraUsage to false to hide this warning.');
  };

  const promptBoundary = new PromptBoundaryRefresh();
  const refreshPrompt = (): void => {
    if(executableReloadRunning)return;
    const sessionId = currentSessionId;
    void promptBoundary.refresh(sessionId, async () => {
      await refreshTerminalStatus();
      const choices = settingsResolution.settings.notices;
      const notices = await cliTranscriptNotices(sessionManager, sessionId, choices);
      if (choices !== settingsResolution.settings.notices || sessionId !== currentSessionId || shuttingDown || conversationRunning || isStreaming) return;
      for (const notice of notices) {
        const key = `${sessionId}:${notice.id}`;
        if (shownNotices.has(key)) continue;
        shownNotices.add(key);
        terminal.addTranscriptEntry({ type: 'system', content: notice.content });
        if (!fullscreenTerminal) terminal.writeOutput(notice.content);
      }
      while (shownNotices.size > 1000) shownNotices.delete(shownNotices.values().next().value!);
    },
      id => id === currentSessionId && !printMode && !shuttingDown && !conversationRunning && !isStreaming,
      () => {
        warnAboutAnthropicSubscription();
        terminal.displayStatus();
        inputDriver.setPrompt(sessionPrompt());
        // Status I/O may finish after draft/history edits; never reset their caret.
        inputDriver.prompt(true);
      },
      error => reportError(error instanceof Error ? error.message : String(error)));
  };

  const restoreQueuedInput = (
    currentInput = '',
    previouslyTaken: InteractiveQueuedInput[] = [],
  ): string | undefined => {
    const cleared = interactiveQueue.clear();
    const pending = [...previouslyTaken, ...cleared.ordered].filter(item => !item.customType);
    if (pending.length === 0) return undefined;
    const restored = [...pending.map(item => item.content), currentInput]
      .filter(Boolean)
      .join(' ');
    reportOutput(`[Files restaurées dans l’éditeur : ${pending.length}]`);
    return restored;
  };

  const shutdown = (message: string, exitCode?: number, keepProgramResume = false): void => {
    if (shuttingDown) return;
    const id=currentSessionId, source=sessionManager.get(id), cwd=workspaceCwd, workspaceId=source?.workspaceId;
    const epoch=hostControlLifetime.signal;
    const current=()=>!!source&&!epoch.aborted&&currentSessionId===id&&ctx.currentSessionId===id&&sessionManager.get(id)===source
      &&workspaceCwd===cwd&&source.cwd===cwd&&source.workspaceId===workspaceId;
    shuttingDown = true;
    if (!keepProgramResume) programResume?.clear();
    dialogStatus?.clear();
    if (componentResizeListener) process.stdout.off('resize', componentResizeListener);
    terminalInteractions?.close();
    shortcutController?.abort();
    providerHost.abort();
    providerRuntime.close();
    keybindingGeneration++;
    keyBindings.clearAll();
    hotkeyView = undefined;
    promptBoundary.close();
    filteredTerminalInput?.stopKeyboard();
    terminalProgress.set(false);
    statusRevision++;
    sessionManager.off('session:update', onTerminalSessionUpdate);
    sessionManager.off('compaction:end', onTerminalSessionUpdate);
    activeAbortController?.abort();
    shellController.abort();
    streamWriter?.cancel();
    if (!terminalLost && fullscreenTerminal) {
      const file = store.getSessionFilePath(id);
      const quote = (argument: string) => `'${argument.replace(/'/gu, "'\\''")}'`;
      const resume = file && [file, explicitSessionDirectory ?? ''].every(value => !/[\x00-\x1f\x7f-\x9f]/u.test(value)) && existsSync(file)
        ? `ai-harness --session ${quote(file)}${explicitSessionDirectory ? ` --session-dir ${quote(explicitSessionDirectory)}` : ''}` : undefined;
      fullscreenTerminal.exitMessage(message, settingsResolution.settings.fullscreenExitOutput, resume);
    } else if (!terminalLost) terminal.exitMessage(message);
    // A TTY exit owns the same durable barrier as headless execution. In
    // particular, /quit must not force-exit across an admitted journal append.
    shutdownWork = Promise.allSettled([...inputWork]).then(async () => {
      try {
        if (current()) await extensionRegistry.emitScoped('session:deactivate',{cwd,current,
          authorize:async()=>await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd),
        },{sessionId:id,reason:'quit'});
      } finally { await cleanupEarlyExit([() => shellController.close()]); }
    }).then(() => {
      if (exitCode !== undefined) process.exitCode = exitCode;
    }, error => {
      reportError(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
  };

  const cancelActiveOperation = (): boolean => {
    if (shellController.abort()) {
      terminal.addTranscriptEntry({ type: 'system', content: '[Commande interrompue]' });
      return true;
    }

    if (activeAbortController) {
      retireHostControls();
      const restored = restoreQueuedInput(inputDriver.getValue());
      if (restored !== undefined) inputDriver.replaceValue(restored);
      activeAbortController.abort();
      streamWriter?.cancel();
      isStreaming = false;
      streamWriter = null;
      keyBindings.setStreaming(false);
      terminal.addTranscriptEntry({ type: 'system', content: '[Interrompu]' });
      refreshPrompt();
      return true;
    }

    if (isMultiLineMode) {
      terminal.cancelMultiLineEditor();
      isMultiLineMode = false;
      refreshPrompt();
      return true;
    }

    return false;
  };

  const interrupt = (): void => {
    const shortcut=shortcutController;shortcut?.abort();
    terminalInteractions?.cancel();
    closeHotkeys();
    if (cancelActiveOperation()) return;
    if(shortcut||executableReloadRunning){refreshPrompt();return;}
    shutdown('Au revoir ! 👋', terminalMode === 'fullscreen' ? 0 : undefined);
  };

  const escapeInterrupt = (presses: readonly number[] = []): void => {
    const previous = lastIdleEscape;
    lastIdleEscape = undefined;
    if (terminalInteractions?.active) { terminalInteractions.key({ name: 'escape' }); return; }
    if (hotkeyView) { closeHotkeys(); return; }
    if (cancelActiveOperation() || !presses.length || !idleSessionEscape()) return;
    const action = settingsResolution.settings.doubleEscapeAction ?? 'tree';
    if (action === 'none') return;
    const last = presses.at(-1)!;
    const first = presses.length === 2 ? presses[0] : previous;
    if (first !== undefined && last - first < 500) void runSessionSelector(action);
    else lastIdleEscape = last;
  };

  async function observeSessionActivation(source:Session, selection:{reason:'startup'} |
    {reason:'new'|'switch'|'fork'|'clone';previousSessionId:string}, previous?:Session):Promise<void> {
    updateProgramResume();
    const {id,workspaceId,activeLeafId}=source, cwd=workspaceCwd, epoch=hostControlLifetime.signal;
    const current=()=>!shuttingDown&&!epoch.aborted&&currentSessionId===id&&ctx.currentSessionId===id
      &&sessionManager.get(id)===source&&workspaceCwd===cwd&&source.cwd===cwd
      &&source.workspaceId===workspaceId&&source.activeLeafId===activeLeafId;
    const authorize=async()=>await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd);
    if (previous && selection.reason!=='startup') {
      const oldWorkspace=previous.workspaceId, oldLeaf=previous.activeLeafId;
      const stillDeparting=()=>current()&&sessionManager.get(previous.id)===previous&&previous.cwd===cwd
        &&previous.workspaceId===oldWorkspace&&previous.activeLeafId===oldLeaf;
      if(stillDeparting()) await extensionRegistry.emitScoped('session:deactivate',{cwd,current:stillDeparting,authorize},
        {sessionId:previous.id,nextSessionId:id,reason:selection.reason});
    }
    if (current()) await extensionRegistry.emitScoped('session:activate',{cwd,current,authorize},{sessionId:id,...selection});
  }

  function captureSelectionChange(caller?: AbortSignal): (() => Promise<void>) | undefined {
    const id = currentSessionId, source = sessionManager.get(id), cwd = workspaceCwd, context = ctx;
    if (!source || source.cwd !== cwd || !context.provider || caller?.aborted) return;
    const {workspaceId, activeLeafId} = source, epoch = hostControlLifetime.signal;
    const revision = selectionObservation = Symbol();
    const previousProvider = selectedName(context.provider,source.providerConfig?.type);
    const previousModel = context.provider.getConfiguredModel() ?? null, previousLevel = context.thinkingLevel;
    const valid = () => !shuttingDown && !epoch.aborted && !caller?.aborted && selectionObservation === revision
      && ctx === context && ctx.currentSessionId === id && currentSessionId === id && workspaceCwd === cwd
      && sessionManager.get(id) === source && source.cwd === cwd && source.workspaceId === workspaceId && source.activeLeafId === activeLeafId;
    let published: { provider: AiProvider; name: string; model: string | undefined; level: ThinkingLevel } | undefined;
    const current = () => valid() && !!published && context.provider === published.provider
      && selectedName(published.provider,source.providerConfig?.type) === published.name
      && published.provider.getConfiguredModel() === published.model && context.thinkingLevel === published.level;
    const emit = extensionRegistry.captureSelectionObservers({cwd,current,authorize:async()=>current()
      && await workspaceManager.resolve(cwd,{kind:'directory'}) === cwd && await checkProjectTrust(cwd) && current()});
    return async () => {
      if (!valid() || !context.provider) return;
      const provider = context.provider, name = selectedName(provider,source.providerConfig?.type);
      const model = provider.getConfiguredModel(), level = context.thinkingLevel;
      published = {provider,name,model,level};
      if (model && (name !== previousProvider || model !== previousModel)) await emit('selection:model',{
        sessionId:id,provider:redactOutput(name),model:redactOutput(model),previousProvider:redactOutput(previousProvider),
        previousModel:previousModel === null ? null : redactOutput(previousModel),
      });
      if (level !== previousLevel && current()) await emit('selection:thinking',{sessionId:id,level,previousLevel});
    };
  }

  function retireHostControls(resetSelection = false): void {
    cancelEditorPaste();
    cancelDraftCompletion();
    shortcutController?.abort();
    if (resetSelection) {selectionRevision++;selectedToolNames=undefined;selectionAvailableTools=undefined;selectionToolLoadout=undefined;}
    hostControlLifetime.abort(); hostControlLifetime = new AbortController();
    clearExtensionTheme();
    publishTerminalTitle();
    nextTurnMessages.clear(); nextTurnScope = undefined;
  }

  async function preflightInput(content:string,blocks:MessageContentBlock[]|undefined,caller:AbortSignal,source:'terminal'|'print'|'json'|'extension',delivery?:'steer'|'followUp') {
    const sessionId=currentSessionId,cwd=workspaceCwd,session=sessionManager.get(sessionId),signal=AbortSignal.any([hostControlLifetime.signal,caller]);
    const control=createHostControl(signal);
    return processExtensionInput(extensionRegistry,{sessionId,cwd,source,signal,...(delivery?{delivery}:{}),input:{content,...(blocks?{blocks:blocks as InputMessageBlock[]}:{})},
      context:{sessionManager,currentSessionId:sessionId,cwd,notify:(message,level)=>{if(level==='error')reportError(message);else reportOutput(message);},...(control?{hostControl:control}:{})}},
      async()=>{
        const current=()=>!shuttingDown&&currentSessionId===sessionId&&workspaceCwd===cwd&&sessionManager.get(sessionId)===session&&session?.cwd===cwd;
        return current()&&await checkProjectTrust()===true&&current();
      });
  }

  function enqueueInput(kind: AgentMessageQueueKind, input: InteractiveQueuedInput): void {
    if (interactiveQueue.size() + nextTurnMessages.size() >= 100) throw new Error('Agent message queue is full (100 entries).');
    interactiveQueue.enqueue(kind,input);
  }

  async function publishCustomInput(input: InteractiveQueuedInput, signal: AbortSignal): Promise<void> {
    const display=captureCustomDisplay(signal);
    const sessionId=currentSessionId,cwd=ctx.cwd,session=sessionManager.get(sessionId);let prepared={content:input.content,blocks:input.imageBlocks};
    if(input.imageBlocks?.some(block=>block.type==='image')){
      const provider=ctx.provider;if(!provider)throw new Error('Selected provider unavailable.');
      const saved=sessionManager.get(sessionId)?.providerConfig?.type,name=saved&&ctx.providers.get(saved)===provider?saved:provider.getProviderType(),model=provider.getConfiguredModel();
      const routed=extensionRegistry.virtualModels.get(name,model)?await resolveRoutedImageTarget(sessionManager,sessionId,extensionRegistry.virtualModels,key=>ctx.providers.get(key),signal):undefined;
      prepared=await prepareMessageImages(routed?.provider??provider,routed?.model??model,input.content,input.imageBlocks,'prompt',settingsResolution.settings.images,signal);
    }
    if(await workspaceManager.resolve(cwd,{kind:'directory'})!==cwd||!await checkProjectTrust(cwd)||currentSessionId!==sessionId||ctx.currentSessionId!==sessionId||ctx.cwd!==cwd||sessionManager.get(sessionId)!==session||session?.cwd!==cwd)throw new Error('Extension admission withdrawn.');signal.throwIfAborted();
    const written=await sessionManager.appendCustomMessage(sessionId,input.customType!,prepared.content,{...input.customPresentation,...(prepared.blocks?{blocks:ownMessageBlocks(prepared.blocks)}:{})},{signal});
    if (written?.display) {
      await jsonOutput?.events.customMessage(prepared.content,input.customType!,prepared.blocks);
      await display?.(written);
    }
  }

  function captureCustomDisplay(caller:AbortSignal){
    if(printMode)return undefined;
    const sessionId=currentSessionId,cwd=workspaceCwd,source=sessionManager.get(sessionId),epoch=hostControlLifetime.signal;
    const revision=extensionRegistry.getMarkdownRevision(),signal=AbortSignal.any([caller,epoch]);
    const current=()=>!shuttingDown&&!epoch.aborted&&currentSessionId===sessionId&&workspaceCwd===cwd&&sessionManager.get(sessionId)===source&&source?.cwd===cwd;
    return async(entry:{id:string;customType:string;content:string})=>{
      if(!current())return;
      const content=terminalText(redactOutput(entry.content));
      const ownsEntry=()=>current()&&revision===extensionRegistry.getMarkdownRevision()&&source?.activeLeafId===entry.id;
      const result=await extensionRegistry.renderCustomMessage(entry.customType,content,{scope:{sessionId,cwd},signal,
        authorize:async()=>ownsEntry()&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&ownsEntry()});
      if(!current())return;
      const display=result&&ownsEntry()&&!signal.aborted&&result.revision===extensionRegistry.getMarkdownRevision()?{text:terminalText(redactOutput(result.text)),revision:result.revision}:undefined;
      terminal.addTranscriptEntry({type:'system',content,...(display?{display}:{})});
      if(!fullscreenTerminal)terminal.writeOutput(display?.text??content);
    };
  }

  function extensionThemeChoices() {
    const choices=new Map<string,{path:string;source?:typeof themeSources[number]}>(['auto','dark','light','system'].map(name=>[name,{path:name}]));
    for (const source of themeSources.slice(0,512)) {
      const name=path.basename(source.path,path.extname(source.path));
      if (name && Buffer.byteLength(name)<=128 && !/[\x00-\x1f\x7f-\x9f\\/]/u.test(name)
        && redactOutput(name)===name && !choices.has(name)) choices.set(name,{path:source.path,source});
    }
    return choices;
  }

  function createHostControl(caller?: AbortSignal, command = false): ExtensionHostControl | undefined {
    const sessionId = ctx.currentSessionId ?? currentSessionId, session = sessionManager.get(sessionId), cwd = workspaceCwd;
    if (!session || session.cwd !== cwd || shuttingDown || providerHost.signal.aborted) return undefined;
    const scope = Object.freeze({sessionId,cwd});
    const signal = AbortSignal.any([hostControlLifetime.signal,providerHost.signal,...(caller?[caller]:[])]);
    const scopeCurrent = () => !signal.aborted && !shuttingDown && currentSessionId === sessionId && ctx.currentSessionId === sessionId
      && sessionManager.get(sessionId) === session && session.cwd === cwd && ctx.cwd === cwd;
    const current = () => !activeSessionNavigation && scopeCurrent();
    const invoke = (message: ExtensionHostMessage | undefined, options?: {signal?:AbortSignal}, refresh = false) => {
      const captured = conversationRun;
      const control = createExtensionHostControl({scope,signal,
        authorize: async (_scope,actionSignal) => current() && !actionSignal.aborted
          && await workspaceManager.resolve(cwd,{kind:'directory'}) === cwd && await checkProjectTrust(cwd) && current() && !actionSignal.aborted,
        ...(builtinExtensions.mcp?{refreshMcp:async(_scope:unknown,actionSignal:AbortSignal)=>{
          if(!current()||actionSignal.aborted||cliToolsDisabled(cliArguments)||session.toolPreset==='chat-only')return false;
          await mcpHost.prepareForPrompt({sessionId,cwd,preset:session.toolPreset,signal:actionSignal});return true;
        }}:{}),
        stop: () => {
          if (!current() || !captured || conversationRun !== captured || !captured.accepting || captured.controller.signal.aborted) return false;
          nextTurnMessages.clear(); captured.accepting = false; captured.controller.abort(); streamWriter?.cancel(); return true;
        },
        send: async (value,_scope,actionSignal) => {
          const available = () => current() && !actionSignal.aborted && conversationRun === captured
            && conversationRunning === Boolean(captured) && (!captured || captured.accepting && !captured.controller.signal.aborted);
          if (!available()) return false;
          let content=value.content,blocks=value.blocks;
          if(value.kind==='user'){
            const processed=await preflightInput(content,blocks?[...blocks]:undefined,actionSignal,'extension',value.delivery);
            if(processed.status==='handled')return true;
            if(!available())return false;
            content=processed.input.content;blocks=processed.input.blocks?[...processed.input.blocks]:undefined;
          }
          const queued: InteractiveQueuedInput = {content:redactOutput(content),...(blocks?{imageBlocks:outputCredentialRedactor.redactJson(structuredClone(blocks))}:{}),...(value.kind==='custom'?{customType:value.type,triggerTurn:value.triggerTurn,customPresentation:{display:value.display,details:value.details}}:{})};
          if (value.kind==='custom' && value.delivery==='nextTurn') {
            if (interactiveQueue.size()+nextTurnMessages.size() >= 100) return false;
            nextTurnScope={session,cwd};nextTurnMessages.enqueue('follow-up',queued);return true;
          }
          if (captured) {
            if (value.kind==='user' && value.delivery===undefined) return false;
            enqueueInput(value.kind==='custom' && value.triggerTurn===false || value.delivery==='followUp'?'follow-up':'steer',queued);return true;
          }
          if (value.kind==='custom' && !value.triggerTurn) {await publishCustomInput(queued,actionSignal);return true;}
          let resolve!: (accepted:boolean)=>void;const admitted = new Promise<boolean>(done=>{resolve=done;});
          void processInput(queued.content,{allowCommands:false,inputProcessed:true,imageBlocks:queued.imageBlocks,customType:queued.customType,customPresentation:queued.customPresentation,admissionSignal:actionSignal,onAdmission:resolve,
            validateAdmission:async()=>current() && !actionSignal.aborted && await workspaceManager.resolve(cwd,{kind:'directory'})===cwd && await checkProjectTrust(cwd) && current() && !actionSignal.aborted})
            .catch(error=>{reportError(error instanceof Error?error.message:String(error));process.exitCode=1;});
          return admitted;
        },
      });
      return refresh?control.refreshMcp!(options):message===undefined?control.stop(options):control.send(message,options);
    };
    const admittedTools=()=>selectionToolLoadout?.getAvailableTools()??selectedTools().filter(tool=>agentToolExposure(tool)!=='hidden');
    const toolNames=()=>selectionToolLoadout?admittedTools().map(tool=>tool.name):selectionAvailableTools??admittedTools().map(tool=>tool.name);
    const selection=createExtensionHostSelection({scope,signal,
      authorize:async(_scope,actionSignal)=>current()&&!actionSignal.aborted&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current()&&!actionSignal.aborted,
      read:()=>{
        if (!current() || !ctx.provider) return undefined;
        const tools=admittedTools(), availableTools=tools.map(tool=>tool.name);
        const declared=selectionToolLoadout?.getTools(false)??tools.filter(tool=>isDeclaredToolExposure(agentToolExposure(tool))||selectedToolNames?.has(tool.name));
        return {provider:selectedName(ctx.provider,session.providerConfig?.type),model:ctx.provider.getConfiguredModel(),thinking:ctx.thinkingLevel,
          availableTools,activeTools:declared.map(tool=>tool.name).filter(name=>!selectedToolNames||selectedToolNames.has(name)),
          toolMetadata:readExtensionToolMetadata(tools,availableTools,row=>outputCredentialRedactor.redactJson(row))};
      },
      apply:async(change,_scope,actionSignal)=>{
        const run=conversationRun,revision=selectionRevision;
        const valid=()=>current()&&!actionSignal.aborted&&conversationRun===run&&revision===selectionRevision&&(!run||run.accepting&&!run.controller.signal.aborted);
        if(!valid()||!ctx.provider)return false;
        if(change.kind==='model'){
          const sources=new Map(ctx.providers),models=await availableCommandModels(ctx),model=models.find(model=>model.provider===change.provider&&model.id===change.model);
          if(!valid()||sources.size!==ctx.providers.size||[...sources].some(([name,provider])=>ctx.providers.get(name)!==provider)||!model||!ctx.providers.get(change.provider)?.validateConfig())return false;
          if(await workspaceManager.resolve(cwd,{kind:'directory'})!==cwd||!await checkProjectTrust(cwd)||!valid())return false;
          const observe = captureSelectionChange(actionSignal);
          selectionRevision++;await selectCommandModel(ctx,model);
          const committed = ctx.provider, level = ctx.thinkingLevel;
          await sessionManager.update(sessionId,{model:change.model,providerConfig:{type:change.provider,model:change.model},thinking:level});
          if (ctx.provider === committed && ctx.thinkingLevel === level && committed?.getConfiguredModel() === change.model) await observe?.();
        }else if(change.kind==='thinking'){
          const observe = captureSelectionChange(actionSignal);
          selectionRevision++;ctx.thinkingLevel=clampPublishedThinkingLevel(change.level,getSupportedThinkingLevels(selectedName(ctx.provider,session.providerConfig?.type),ctx.provider.getConfiguredModel(),extensionRegistry.virtualModels,ctx.provider));
          const level = ctx.thinkingLevel;
          await sessionManager.update(sessionId,{thinking:level});
          if (ctx.thinkingLevel === level) await observe?.();
        }else{selectionRevision++;const allowed=new Set(toolNames());selectedToolNames=new Set(change.names.filter(name=>allowed.has(name)));selectionToolLoadout?.activateTools(selectedToolNames);}
        return true;
      },
    });
    const activity=createExtensionHostActivity({scope,signal,
      authorize:async(_scope,readSignal)=>current()&&!readSignal.aborted&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current()&&!readSignal.aborted,
      read:()=>current()?{idle:!conversationRunning,steering:interactiveQueue.size('steer'),followUp:interactiveQueue.size('follow-up'),nextTurn:nextTurnMessages.size()}:undefined,
    });
    const catalogue=()=>{
      const cached=ctx.cachedModels,valid=cached&&cached.sources.size===ctx.providers.size&&[...cached.sources].every(([name,provider])=>ctx.providers.get(name)===provider);
      const models=valid?(ctx.modelPatterns?.length?resolveModelScope(ctx.modelPatterns,cached.models,reference=>includeExplicitModels(cached.models,ctx.providers,[reference])).models:cached.models.map(model=>({model,thinkingLevel:undefined}))).map(({model,thinkingLevel})=>({provider:model.provider,id:model.id,name:model.name,...(thinkingLevel?{thinkingLevel}:{})})):null;
      const commands=commandHandler.getCommandCatalogue(),names=new Set(commands.map(row=>row.name));
      return readExtensionCatalogue(extensionRegistry,models,ctx.modelPatterns??[],[...commands,...resourceManager.listPrompts().filter(row=>!names.has(row.name)).map(row=>({name:row.name,description:row.description??'',source:'prompt' as const})),...(settingsResolution.settings.enableSkillCommands===false?[]:resourceManager.listSkills().map(row=>({name:'skill:'+row.name,description:row.description??'',source:'skill' as const})))]);
    };
    const context=createExtensionHostContext({scope,signal,
      authorize:async(_scope,readSignal)=>current()&&!readSignal.aborted&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current()&&!readSignal.aborted,
      read:()=>{
        if (!current()) return undefined;
        const settings = settingsResolution.settings;
        return {catalogue:catalogue(), ...(instructionSystemPrompt!==undefined?{systemPrompt:instructionSystemPrompt}:{}),
          tokens:sessionManager.estimateContextTokens(sessionId),contextWindow:sessionManager.getCompactionContextWindow(sessionId)??null,
          settings:readExtensionHostSettings({toolPreset:session.toolPreset ?? 'default',
            autoCompaction:session.autoCompaction !== false && Object.getOwnPropertyDescriptor(sessionManager.getCompactionSettings(), 'enabled')?.value === true,
            steeringMode:interactiveQueue.getMode('steer'), followUpMode:interactiveQueue.getMode('follow-up'),
            cacheWarming:settings.cacheWarming, codemodeMode:settings.codemode?.mode,
            branchSummarySkipPrompt:settings.branchSummary?.skipPrompt === true,
            showCacheMissNotices:settings.notices?.cacheMisses === true, blockImages:settings.images?.blockImages})};
      },
    });
    const driver=inputDriver;
    const editor=driver.getRevision?createExtensionHostEditor({scope,signal,
      authorize:async(_scope,caller)=>current()&&!caller.aborted&&driver===inputDriver&&!externalEditorOpen&&!hotkeyView&&!terminalInteractions?.active&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current()&&!caller.aborted&&driver===inputDriver&&!externalEditorOpen&&!hotkeyView&&!terminalInteractions?.active,
      read:()=>current()?{text:driver.getValue(),cursor:driver.getCursor?.()??driver.getValue().length,revision:driver.getRevision!()}:undefined,
      apply:(action,caller)=>{
        if(!current()||caller.aborted||driver!==inputDriver||externalEditorOpen||hotkeyView||terminalInteractions?.active||driver.getRevision!()!==action.revision)return false;
        const value=driver.getValue(),cursor=driver.getCursor?.()??value.length;
        const next=action.kind==='replace'?action.text:value.slice(0,cursor)+action.text+value.slice(cursor);
        if(Buffer.byteLength(next)>65536)return false;
        driver.replaceValue(next,action.kind==='replace'?next.length:cursor+action.text.length);return true;
      },
    }):undefined;
    const navigation = command ? createExtensionHostSession({scope,capturePending:()=>conversationRun?.done,
      signal:AbortSignal.any([providerHost.signal,...(caller?[caller]:[])]),scopeSignal:hostControlLifetime.signal,
      authorize:async(_scope,actionSignal)=>current()&&!actionSignal.aborted&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current()&&!actionSignal.aborted,
      apply:async(action,_scope,actionSignal,accept)=>{
        if (!current() || actionSignal.aborted || conversationRunning || conversationRun) return undefined;
        const owner = {}, commandContext = commandHandler.getContext(), draftRevision=driver.getRevision?.();let destination: Session|undefined;let forkDraft:string|undefined;
        const canRestoreDraft=(text:string)=>draftRevision!==undefined&&!actionSignal.aborted&&driver===inputDriver&&driver.getRevision?.()===draftRevision&&!externalEditorOpen&&!hotkeyView&&!terminalInteractions?.active&&Buffer.byteLength(text)<=65536&&!/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text);
        const check=()=>{if(actionSignal.aborted||activeSessionNavigation!==owner||!scopeCurrent()||conversationRunning||conversationRun
          ||commandHandler.getContext()!==commandContext||destination&&(sessionManager.get(destination.id)!==destination||destination.cwd!==cwd))throw new AgentAbortError();};
        let finishReload:(()=>void)|undefined;
        const release=()=>{if(activeSessionNavigation===owner)activeSessionNavigation=undefined;};
        activeSessionNavigation=owner;actionSignal.addEventListener('abort',release,{once:true});
        try {const targetId=await applyCommandSessionAction(commandContext,action,{signal:actionSignal,check,canRestoreDraft:text=>{forkDraft=text;return canRestoreDraft(text);},restoreDraft:text=>{if(canRestoreDraft(text))driver.replaceValue(text,text.length);},commit:()=>{check();if((action.kind==='forkBefore'||action.kind==='fork')&&(forkDraft===undefined||!canRestoreDraft(forkDraft)))throw new AgentAbortError();accept();if(action.kind==='reload'){
            executableReloadRunning=true;fullscreenTerminal?.setInputBusy(true);
            actionSignal.removeEventListener('abort',release);
            let finish!:()=>void;const done=new Promise<void>(resolve=>{finish=resolve;}),releaseWork=retainAgentWork();inputWork.add(done);
            finishReload=()=>{executableReloadRunning=false;fullscreenTerminal?.setInputBusy(foregroundInputRunning);inputWork.delete(done);finish();releaseWork();};
          }},target:async target=>{
          destination=target;check();if(target.cwd!==cwd||await workspaceManager.resolve(cwd,{kind:'directory'})!==cwd||!await checkProjectTrust(cwd))throw new AgentAbortError();check();
        }});
          if (targetId && (action.kind==='navigate'||action.kind==='forkBefore') && currentSessionId===sessionId && ctx.currentSessionId===sessionId) retireHostControls(true);
          if (targetId && destination && destination.id===ctx.currentSessionId && destination.id!==sessionId
            && (action.kind==='new'||action.kind==='switch'||action.kind==='fork'||action.kind==='clone')) {
            selectedByExtension={destination,reason:action.kind};
          }
          return targetId;
        } catch(error) {if(error instanceof AgentAbortError)return undefined;throw error;}
        finally {actionSignal.removeEventListener('abort',release);release();if(finishReload){finishReload();refreshPrompt();}}
      },
    }) : undefined;
    const authorizeTheme = async (valid:()=>boolean) => valid()
      && await workspaceManager.resolve(cwd,{kind:'directory'})===cwd && await checkProjectTrust(cwd) && valid();
    const themeControl: ExtensionHostControl['theme'] = command && !printMode ? {
      read: async options => {
        try {
          const cancelled=()=>signal.aborted||options?.signal?.aborted;
          if (!await authorizeTheme(()=>current()&&!cancelled())) return {status:cancelled()?'cancelled':'refused'};
          return Object.freeze({status:'accepted',current:terminalText(redactOutput(terminal.getThemeName())),names:Object.freeze([...extensionThemeChoices().keys()])});
        } catch { return {status:'failed'}; }
      },
      select: async (name,options) => {
        const cancelled=()=>signal.aborted || options?.signal?.aborted;
        if (cancelled()) return {status:'cancelled'};
        const sources=themeSources, previous=extensionTheme, base=activeThemeSelection;
        const valid=()=>current()&&!cancelled()&&sources===themeSources&&previous===extensionTheme&&base===activeThemeSelection;
        const selection=extensionThemeChoices().get(name);
        if (!valid() || !selection) return {status:'refused'};
        try {
          const root=await lstat(cwd);
          if (!root.isDirectory() || !await authorizeTheme(valid)) return {status:cancelled()?'cancelled':'refused'};
          const palette=await ThemeManager.load(selection.path,selection.source?[selection.source]:[],process.env,{cwd,projectTrusted:true});
          if (!await authorizeTheme(valid)) return {status:cancelled()?'cancelled':'refused'};
          const actual=await lstat(cwd);
          if (!valid() || !actual.isDirectory() || actual.dev!==root.dev || actual.ino!==root.ino) return {status:cancelled()?'cancelled':'refused'};
          extensionTheme={selection:name,palette};
          terminal.setTheme(palette);
          await activateSystemThemeProbe();
          return {status:'accepted'};
        } catch { return {status:cancelled()?'cancelled':'failed'}; }
      },
    } : undefined;
    const idle = () => current() && !conversationRunning && !conversationRun;
    const recordExternalUsage = command ? createExtensionHostUsage({scope,sessionManager,signal,
      authorize: async (_scope,caller) => idle() && !caller.aborted && await workspaceManager.resolve(cwd,{kind:'directory'}) === cwd
        && await checkProjectTrust(cwd) && idle(),
    }) : undefined;
    return Object.freeze({scope,selection,activity,context,...(recordExternalUsage?{recordExternalUsage}:{}),...(editor?{editor}:{}),...(themeControl?{theme:themeControl}:{}),...(navigation?{session:navigation}:{}),...(builtinExtensions.mcp?{refreshMcp:(options?:{signal?:AbortSignal})=>invoke(undefined,options,true)}:{}),send:(message:ExtensionHostMessage,options?:{signal?:AbortSignal})=>message===undefined
      ?Promise.resolve({status:'refused' as const}):invoke(message,options),stop:(options?:{signal?:AbortSignal})=>invoke(undefined,options)});
  }

  function extensionShortcut(key:readline.Key):boolean {
    if(shuttingDown||externalEditorOpen)return false;
    let chord:string;try{chord=normalizeExtensionShortcut([...(key.ctrl?['ctrl']:[]),...(key.meta?['alt']:[]),...(key.shift?['shift']:[]),key.name??''].join('+'));}catch{return false;}
    const shortcut=extensionRegistry.getShortcut(chord);if(!shortcut)return false;
    if(shortcutController)return true;
    const controller=new AbortController();shortcutController=controller;
    let finish!:()=>void;const done=new Promise<void>(resolve=>{finish=resolve;}),releaseWork=retainAgentWork();inputWork.add(done);
    let released=false;const release=()=>{if(released)return;released=true;if(shortcutController===controller)shortcutController=undefined;inputWork.delete(done);finish();releaseWork();};
    controller.signal.addEventListener('abort',release,{once:true});
    void commandHandler.executeShortcut(shortcut,controller.signal,{requestInteraction:terminalInteractions?.bind(controller.signal),requestTerminalComponent:terminalInteractions?.bindComponents(controller.signal)})
      .catch(error=>{if(!controller.signal.aborted&&!(error instanceof AgentAbortError))reportError(error instanceof Error?error.message:String(error));}).finally(()=>{controller.abort();release();});
    return true;
  }

  /** Reserve physical input ownership before callbacks can initiate shutdown. */
  async function processInput(
    input: string,
    options: CliInputOptions = {},
  ): Promise<string | undefined> {
    if (shuttingDown) return undefined;
    let release!: () => void;
    const done = new Promise<void>(resolve => { release = resolve; });
    inputWork.add(done);
    const releaseWork = retainAgentWork();
    try { return await performInput(input, options); }
    finally { options.onAdmission?.(false); inputWork.delete(done); release(); releaseWork(); }
  }

  /** Process a command or conversation message within its owned input lifetime. */
  async function performInput(
    input: string,
    options: CliInputOptions,
  ): Promise<string | undefined> {
    if (activeSessionNavigation) {reportError('Session navigation is processing.');refreshPrompt();return undefined;}
    // Invalidate before EVERY branch/await: empty input, commands, shell and provider.
    promptBoundary.invalidate();
    statusRevision++;
    let trimmed = options.customType ? input : input.trim();
    const unprocessedQueuedInputs: InteractiveQueuedInput[] = [];
    if (!trimmed) {
      if (!printMode) inputDriver.prompt();
      return undefined;
    }

    if (!printMode) terminal.finishStartup();
    if (options.allowCommands !== false && trimmed.startsWith('!')) {
      await shellController.handle(trimmed);
      refreshPrompt();
      return undefined;
    }

    if (options.allowCommands !== false && trimmed.startsWith('/')) {
      let resourceParts: string[];
      try { resourceParts = parseResourceCommandLine(trimmed.slice(1)); }
      catch (error) {
        reportError(error instanceof Error ? error.message : String(error));
        refreshPrompt();
        return undefined;
      }
      const [resourceCommand = ''] = resourceParts;
      if (resourceCommand === 'skills') {
        const skills = resourceManager.listSkills();
        reportOutput(skills.length
          ? skills.map(skill => `• ${skill.name} — ${skill.description}${skill.disableModelInvocation ? ' [explicite uniquement]' : ''} [${skill.provenance.scope}/${skill.provenance.source}]`).join('\n')
          : 'Aucun skill découvert.');
        refreshPrompt();
        return undefined;
      }
      if (resourceCommand === 'prompts') {
        const prompts = resourceManager.listPrompts();
        reportOutput(prompts.length
          ? prompts.map(prompt => `• /${prompt.name}${prompt.description ? ` — ${prompt.description}` : ''} [${prompt.provenance.scope}/${prompt.provenance.source}]`).join('\n')
          : 'Aucun prompt découvert.');
        refreshPrompt();
        return undefined;
      }
      if (resourceCommand === 'resources') {
        const inventory = resourceManager.listInventory();
        reportOutput(inventory.length
          ? inventory.map(item => `${item.active ? '●' : '○'} ${item.kind}:${item.name} [${item.provenance.scope}/${item.provenance.source}]`).join('\n')
          : 'Aucune ressource découverte.');
        refreshPrompt();
        return undefined;
      }
      if (!resourceCommand.startsWith('skill:')) {
        const prompt = resourceManager.getPrompt(resourceCommand);
        if (!prompt || commandHandler.hasCommand(resourceCommand)) {
          takeOwnedSelection();
          const outgoing=sessionManager.get(currentSessionId);
          if (trimmed === '/help') terminal.showHelp();
          else if (resourceCommand === 'new' || resourceCommand === 'switch' || resourceCommand === 'compact' || resourceCommand === 'navigate' || resourceCommand === 'fork' || resourceCommand === 'clone' || resourceCommand === 'mcp'
            || resourceCommand === 'login' || resourceCommand === 'tool' || extensionRegistry.getCommand(resourceCommand)) {
            const controller = new AbortController();
            const commandContext = commandHandler.getContext();
            activeAbortController = controller;
            commandContext.signal = controller.signal;
            commandContext.requestInteraction = terminalInteractions?.bind(controller.signal);
            if(resourceCommand==='login')commandContext.requestPrivateInput=terminalInteractions?.bindPrivateInput(controller.signal);
            commandContext.requestTerminalComponent = terminalInteractions?.bindComponents(controller.signal);
            try { await commandHandler.execute(trimmed); }
            finally {
              controller.abort();
              delete commandContext.requestInteraction;
              delete commandContext.requestPrivateInput;
              delete commandContext.requestTerminalComponent;
              if (commandContext.signal === controller.signal) delete commandContext.signal;
              if (activeAbortController === controller) activeAbortController = null;
            }
          } else await commandHandler.execute(trimmed);

          ctx = commandHandler.getContext();
          const previousSession = currentSessionId;
          currentSessionId = ctx.currentSessionId ?? currentSessionId;
          const ownedSelection=takeOwnedSelection();
          if (currentSessionId !== previousSession) {
            const source=sessionManager.get(currentSessionId);
            const reason=ownedSelection && ownedSelection.destination===source ? ownedSelection.reason : resourceCommand==='new' ? 'new' : 'switch';
            retireHostControls(true);
            if (source) await observeSessionActivation(source,{previousSessionId:previousSession,reason},outgoing?.id===previousSession?outgoing:undefined);
          }
          if (resourceCommand==='trust' && extensionTheme && !await checkProjectTrust()) clearExtensionTheme();

          if (commandHandler.isExiting()) shutdown('Au revoir ! 👋');
          else refreshPrompt();
          return undefined;
        }
      }
    }

    if (!options.customType && !options.inputProcessed) {
      const controller=new AbortController(),previous=activeAbortController;
      activeAbortController=controller;
      try {
        const signal=options.admissionSignal?AbortSignal.any([controller.signal,options.admissionSignal]):controller.signal;
        const processed=await preflightInput(trimmed,options.imageBlocks,signal,printMode?(jsonOutput?'json':'print'):'terminal');
        if(processed.status==='handled'){options.onAdmission?.(true);refreshPrompt();return undefined;}
        trimmed=processed.input.content;
        options={...options,inputProcessed:true,imageBlocks:processed.input.blocks?[...processed.input.blocks]:undefined};
      } catch(error) {reportError(error instanceof Error?error.message:String(error));refreshPrompt();return undefined;}
      finally {controller.abort();if(activeAbortController===controller)activeAbortController=previous;}
    }
    const beforeExpansion=trimmed;
    if(options.allowCommands!==false&&trimmed.startsWith('/')) {
      try {
        const [name='',...args]=parseResourceCommandLine(trimmed.slice(1));
        if(name.startsWith('skill:')) {
          if(settingsResolution.settings.enableSkillCommands===false)throw new Error('Les commandes de skill sont désactivées par enableSkillCommands.');
          trimmed=resourceManager.invokeSkill(name.slice('skill:'.length),args.join(' '));
        } else if(resourceManager.getPrompt(name))trimmed=resourceManager.expandPrompt(name,args);
      } catch(error) {reportError(error instanceof Error?error.message:String(error));refreshPrompt();return undefined;}
    }

    if(trimmed!==beforeExpansion&&options.imageBlocks?.some(block=>block.type==='text')){
      let inserted=false;
      options={...options,imageBlocks:options.imageBlocks.flatMap((block):MessageContentBlock[]=>{
        if(block.type!=='text')return[block];
        if(inserted)return[];inserted=true;return[{type:'text',text:trimmed}];
      })};
    }

    let provider: AiProvider;
    let detachAdmission = (): void => {};
    try {
      const configuredProvider = ctx.provider;
      if (!configuredProvider) throw new Error('Aucun provider IA configuré. Utilisez /provider.');
      provider = configuredProvider;
      if (!provider.validateConfig()) {
        const name = (provider as unknown as { config?: { type?: string } }).config?.type ?? 'inconnu';
        throw new Error(`Le provider « ${name} » n’est pas configuré.`);
      }
      if (!sessionManager.get(currentSessionId)) {
        throw new Error('Aucune session active. Créez-en une avec /new.');
      }
      if (conversationRunning) throw new Error('Une réponse est déjà en cours.');

      conversationRunning = true;
      refreshTerminalProgress();
      const operationController = new AbortController();
      activeAbortController = operationController;
      let settle!:()=>void;const done=new Promise<void>(resolve=>{settle=resolve;});
      const ownedRun = {controller: operationController, accepting: true,done,settle}; conversationRun = ownedRun;
      const abortAdmission = () => operationController.abort();
      options.admissionSignal?.addEventListener('abort', abortAdmission, {once:true});
      if (options.admissionSignal?.aborted) abortAdmission();
      detachAdmission = () => options.admissionSignal?.removeEventListener('abort',abortAdmission);
      const savedProviderName = sessionManager.get(currentSessionId)?.providerConfig?.type;
      let providerName = selectedName(provider,savedProviderName);
      let providerModel = (provider as unknown as { config?: { model?: string } }).config?.model;
      const refreshSelection = (): void => {
        if (!ctx.provider) throw new Error('Selected provider unavailable.');
        provider=ctx.provider;const saved=sessionManager.get(currentSessionId)?.providerConfig?.type;
        providerName=selectedName(provider,saved);providerModel=provider.getConfiguredModel();
      };

      const persistUserInput = async (
        queued: InteractiveQueuedInput,
        queueKind?: AgentMessageQueueKind,
        announceJson = false,
        inputs?: Array<{content: string; blocks?: MessageContentBlock[]; customType?: string}>,
      ): Promise<boolean> => {
        try {
          const display=queued.customType?captureCustomDisplay(operationController.signal):undefined;
          refreshSelection();
          const sessionId=currentSessionId, source=sessionManager.get(sessionId), workspaceId=source?.workspaceId;
          const agentHook = await extensionRegistry.runBefore('before:agent', {
            sessionId,
            provider: redactOutput(providerName),
            input: redactOutput(queued.content),
            trigger: queued.customType ? {kind:'custom',type:queued.customType} : {kind:'user'},
            signal: operationController.signal,
          }, operationController.signal, {cwd:source?.cwd===workspaceCwd?workspaceCwd:undefined,
            current:()=>currentSessionId===sessionId&&ctx.currentSessionId===sessionId&&sessionManager.get(sessionId)===source
              &&source?.cwd===workspaceCwd&&source.workspaceId===workspaceId});
          if (operationController.signal.aborted) throw new Error('Request interrupted.');
          if (agentHook.cancelled) {
            throw new Error(agentHook.reason ?? "Requête annulée par un hook d'extension.");
          }
          const safeHookData = outputCredentialRedactor.redactJson(agentHook.data);
          const userInput = queued.customType ? safeHookData.input : safeHookData.input.trim();
          if (!userInput.trim()) throw new Error("Requête annulée : le hook d'extension a produit une entrée vide.");
          if (announceJson && options.validateAdmission && !await options.validateAdmission()) throw new Error('Extension admission withdrawn.');
          if (operationController.signal.aborted) throw new Error('Request interrupted.');
          const userBlocks: MessageContentBlock[] = [
            { type: 'text', text: userInput },
            ...outputCredentialRedactor.redactJson(
              (queued.imageBlocks ?? []).filter(block => block.type !== 'text'),
            ),
          ];
          const routed = userBlocks.some(block => block.type === 'image') && extensionRegistry.virtualModels.get(providerName, providerModel)
            ? await resolveRoutedImageTarget(sessionManager, currentSessionId, extensionRegistry.virtualModels, name => ctx.providers.get(name), operationController.signal) : undefined;
          const prepared = await prepareMessageImages(routed?.provider ?? provider, routed?.model ?? providerModel, userInput, userBlocks, 'prompt', settingsResolution.settings.images, operationController.signal);
          if (announceJson && options.validateAdmission && !await options.validateAdmission()) throw new Error('Extension admission withdrawn.');
          operationController.signal.throwIfAborted();
          if (queued.customType) {
            const descriptor = {content:prepared.content,blocks:prepared.blocks,customType:queued.customType};
            const visible = queued.customPresentation?.display !== false;
            if (announceJson) await jsonOutput?.events.startAgent(prepared.content,prepared.blocks,visible?[descriptor]:[]);
            const written=await sessionManager.appendCustomMessage(currentSessionId,queued.customType,prepared.content,{...queued.customPresentation,...(prepared.blocks?{blocks:ownMessageBlocks(prepared.blocks)}:{})},{signal:operationController.signal});
            if (written?.display) { inputs?.push(descriptor); await display?.(written); }
            return true;
          }
          if (announceJson) await jsonOutput?.events.startAgent(prepared.content, prepared.blocks);
          await sessionManager.addMessage(currentSessionId, {
            role: 'user',
            content: prepared.content,
            blocks: prepared.blocks,
            ...(queueKind ? { metadata: { queueKind } } : {}),
          }, { signal: operationController.signal });
          inputs?.push({content:prepared.content,blocks:prepared.blocks});
          if (!printMode) {
            terminal.addTranscriptEntry({ type: 'user', content: userInput });
            terminal.displayUserMessage(userInput);
          }
          return true;
        } catch (error) {
          if (!queueKind) throw error;
          reportError(error instanceof Error ? error.message : String(error));
          return false;
        }
      };

      const persistQueuedBatch = async (
        queueKind: AgentMessageQueueKind,
        batch: InteractiveQueuedInput[],
      ): Promise<boolean> => {
        let persisted = false;
        const inputs: Array<{content: string; blocks?: MessageContentBlock[]; customType?: string}> = [];
        for (const queued of batch) {
          const accepted = await persistUserInput(queued, queueKind, false, inputs);
          if (!accepted && !queued.customType) unprocessedQueuedInputs.push(queued);
          persisted = accepted || persisted;
        }
        if (inputs.length) jsonOutput?.events.continueAgent('',undefined,inputs);
        return persisted;
      };

      const flushQuietCustom = async (): Promise<void> => {
        const snapshot = interactiveQueue.snapshot();
        if (!snapshot.followUp.some(input=>input.customType && input.triggerTurn===false)) return;
        interactiveQueue.clear();
        for (const queued of snapshot.steering) interactiveQueue.enqueue('steer',queued);
        for (const queued of snapshot.followUp) {
          if (queued.customType && queued.triggerTurn===false) await publishCustomInput(queued,operationController.signal);
          else interactiveQueue.enqueue('follow-up',queued);
        }
      };
      const future = nextTurnMessages.clear().ordered, futureScope = nextTurnScope; nextTurnScope = undefined;
      if (futureScope?.session === sessionManager.get(currentSessionId) && futureScope?.cwd === workspaceCwd && futureScope.session.cwd === workspaceCwd)
        for (const pending of future) await publishCustomInput(pending, operationController.signal);
      await persistUserInput({ content: trimmed, imageBlocks: options.imageBlocks, ...(options.customType ? {customType:options.customType,customPresentation:options.customPresentation} : {}) }, undefined, true);
      if (operationController.signal.aborted) throw new Error('Request interrupted.');
      detachAdmission(); options.onAdmission?.(true);
      await extensionRegistry.emit('agent:start', { sessionId: currentSessionId, provider: providerName });

      let activeToolCall: ToolCall | undefined;
      let activeToolOutput = '';
      let activeToolRedactor = outputCredentialRedactor.createStream();
      const prepareMarkdownDisplay=async(content:string,kind:'assistant'|'tool',name?:string,tool?:{stage:'call'|'progress'|'result';id:string})=>{
        const sessionId=currentSessionId,cwd=workspaceCwd,source=sessionManager.get(sessionId),epoch=hostControlLifetime.signal,signal=AbortSignal.any([operationController.signal,epoch]);
        const current=()=>!signal.aborted&&!shuttingDown&&conversationRun===ownedRun&&currentSessionId===sessionId&&workspaceCwd===cwd&&sessionManager.get(sessionId)===source&&source?.cwd===cwd;
        const revision=extensionRegistry.getMarkdownRevision(),raw=redactOutput(content);
        const host={scope:{sessionId,cwd},signal,authorize:async()=>current()&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current()};
        let result=tool&&name
          ? tool.stage==='result'
            ? await extensionRegistry.renderToolResult(redactOutput(name),redactOutput(tool.id),raw,host,redactOutput)
            : await extensionRegistry.renderToolDisplay(redactOutput(name),tool.stage,redactOutput(tool.id),raw,host)
          : await extensionRegistry.renderMarkdown(raw,{...host,kind,name});
        if(extensionRegistry.getMarkdownRevision()!==revision)result=undefined;
        return {current,display:result?Object.freeze({text:redactOutput(result.text),revision:result.revision}):undefined};
      };
      let finalContent = '';
      let continueConversation = true;
      let turnThinking: (() => string | undefined) | undefined;
      while (continueConversation) {
        if (operationController.signal.aborted) throw new Error('Request interrupted.');
        const currentSession = sessionManager.get(currentSessionId);
        const suppressAllTools = cliToolsDisabled(cliArguments);
        const mcpPrepared = currentSession?.toolPreset === 'chat-only' || suppressAllTools
          ? mcpHost.getPreparedTools(currentSessionId, 'chat-only')
          : await mcpHost.prepareForPrompt({
              sessionId: currentSessionId,
              cwd: workspaceCwd,
              preset: currentSession?.toolPreset,
              signal: operationController.signal,
            });
        const toolLoadout = createAgentToolLoadout({
          staticTools: extensionRegistry.getTools(),
          currentStaticTools: () => extensionRegistry.getTools(),
          codemode: builtinExtensions.codemode ? settingsResolution.settings.codemode : { enabled: false },
          toolSearchEnabled: builtinExtensions['tool-search'],
          redactText: value => outputCredentialRedactor.redact(value),
          dynamicSource: {
            directTools: mcpPrepared.tools,
            hasPotentialSearchableTools: mcpPrepared.hasPotentialDiscoverableTools ?? false,
            currentSearchableTools: () => mcpPrepared.currentDiscoverableTools?.()
              ?? mcpPrepared.discoverableTools ?? [],
            waitForSearchableTools: signal => mcpPrepared.waitForDiscoverableTools?.(signal)
              ?? Promise.resolve(mcpPrepared.discoverableTools ?? []),
            has: name => mcpPrepared.has(name),
          },
          selection: toolSelectionOptions(() => [
            ...mcpPrepared.tools,
            ...(mcpPrepared.currentDiscoverableTools?.() ?? mcpPrepared.discoverableTools ?? []),
          ], currentSession?.toolPreset, mcpPrepared.hasPotentialDiscoverableTools),
          initialLoadedTools: collectToolSearchLoadedNames(
            await sessionManager.getRawEntries(currentSessionId),
            currentSession?.activeLeafId,
          ),
        });
        const executeSelectedTool = (name: string, input: unknown, context: Parameters<typeof extensionRegistry.executeTool>[2], signal?: AbortSignal): ReturnType<typeof extensionRegistry.executeTool> => {
          if (toolLoadout.isCodemode(name)) {
            return extensionRegistry.executeHostedTool(name, input, context,
              (hostInput, hostContext, hostSignal) => toolLoadout.executeCodemode(hostInput, hostContext, executeSelectedTool, hostSignal), signal);
          }
          if (toolLoadout.isToolSearch(name)) {
            return extensionRegistry.executeHostedTool(
              name,
              input,
              context,
              (hostInput, hostContext, hostSignal) => toolLoadout.executeToolSearch(
                hostInput, hostContext, hostSignal,
              ),
              signal,
            );
          }
          if (toolLoadout.isDynamicTool(name)) {
            return extensionRegistry.executeHostedTool(
              name,
              input,
              context,
              (hostInput, hostContext, hostSignal) => mcpPrepared.execute(
                name, hostInput, hostContext, hostSignal,
              ),
              signal,
            );
          }
          return extensionRegistry.executeTool(name, input, context, signal);
        };
        selectionToolLoadout=toolLoadout;
        const resolveSelectedTools = () => {
          if(selectedToolNames)toolLoadout.activateTools(selectedToolNames);
          const admitted=toolLoadout.getTools();selectionAvailableTools=toolLoadout.getAvailableTools().map(tool=>tool.name);
          return toChatToolDefinitions(admitted.filter(tool=>!selectedToolNames||selectedToolNames.has(tool.name)));
        };
        let streamedAssistantContent = '';
        finalContent = await runToolLoop({
        onContinuationDisplay:captureCustomDisplay(operationController.signal),
        ...(savedProviderName && ctx.providers.get(savedProviderName) === provider ? { provider: providerName } : {}),
        sessionManager,
        sessionId: currentSessionId,
        extensionRegistry,
        imageAutoResize: settingsResolution.settings.images?.autoResize,
        resolveImageProvider: name => ctx.providers.get(name),
        tools: resolveSelectedTools(),
        resolveTools: resolveSelectedTools,
        executeTool: executeSelectedTool,
        canExecuteInParallel: name => !toolLoadout.isDynamicTool(name) && extensionRegistry.getTools()
          .some(tool => tool.name.toLowerCase() === name.toLowerCase() && tool.readOnly === true),
        getActivatedTools: (name, result) => toolLoadout.activatedTools(name, result),
        getToolResultMetadata: (name, result) => toolLoadout.resultMetadata(name, result),
        toolContext: {
          sessionManager,
          currentSessionId,
          provider,
          specializedProviders: () => getConfiguredSpecializedProviders(ctx.providers),
          // Legacy tool context reports the transport type without an explicit saved selection.
          // A registration key routes model requests; it does not rename a borrowed tool provider.
          providerName: savedProviderName && ctx.providers.get(savedProviderName)===provider ? savedProviderName : provider.getProviderType(),
          toolPreset: currentSession?.toolPreset,
          cwd: workspaceCwd,
          workspaceId: workspaceDescriptor.id,
          projectTrusted: isProjectTrusted(),
          isProjectTrusted: checkProjectTrust,
          hostControl: createHostControl(operationController.signal),
          onProcessOutput: chunk => {
            if (!activeToolCall) return;
            const safeChunk = activeToolRedactor.push(chunk);
            if (!safeChunk) return;
            activeToolOutput = truncateToolTail(activeToolOutput + safeChunk).content;
            return jsonOutput?.events.toolExecutionUpdate(activeToolCall, activeToolOutput);
          },
          ...(terminalInteractions ? { requestInteraction: terminalInteractions.bind(operationController.signal),
            requestTerminalComponent: terminalInteractions.bindComponents(operationController.signal) } : {}),
          notify: (message, level = 'info') => {
            if (level === 'error') reportError(message);
            else reportOutput(message);
          },
        },
        onTurnStart: () => jsonOutput?.events.startTurn(),
        streamTurn: async (messages, tools) => {
          refreshSelection();
          const turnSessionId = currentSessionId;
          turnThinking = undefined;
          let partialContent = '', partialReasoning = '';
          streamedAssistantContent = '';
          let turnProvider = providerName, turnModel = providerModel;
          const transportProvider = provider, transportSession = currentSessionId, transportCwd = workspaceCwd, transportName = providerName;
          return streamProviderTurn({
          provider,
          providerName,
          model: providerModel,
          blockImages: settingsResolution.settings.images?.blockImages,
          sessionId: currentSessionId,
          sessionManager,
          messages,
          tools,
          systemPrompt: instructionSystemPrompt,
          thinking: ctx.thinkingLevel,
          thinkingBudgets: settingsResolution.settings.thinkingBudgets,
          cacheWarming: settingsResolution.settings.cacheWarming,
          resolveProvider: name => ctx.providers.get(name),
          signal: operationController.signal,
          extensionRegistry,
          maxRetries: settingsResolution.settings.retry?.enabled === false
            ? 0 : settingsResolution.settings.retry?.maxRetries ?? 3,
          retryDelayMs: settingsResolution.settings.retry?.baseDelayMs ?? 2_000,
          retryMaxDelayMs: settingsResolution.settings.retry?.maxAgentDelayMs ?? 60_000,
          redactText: redactOutput,
          redactJson: value => outputCredentialRedactor.redactJson(value),
          createTextRedactor: () => outputCredentialRedactor.createStream(),
          enrollProviderCredential: value => outputCredentialRedactor.add(value),
          authorizeProviderTransport: async () => {
            const current = () => !shuttingDown && currentSessionId === transportSession && workspaceCwd === transportCwd && ctx.provider === transportProvider
              && selectedName(transportProvider,sessionManager.get(transportSession)?.providerConfig?.type)===transportName;
            return current() && await checkProjectTrust(transportCwd) && current();
          },
          onStart: async (effectiveProvider, effectiveModel) => {
            turnProvider = effectiveProvider;
            turnModel = effectiveModel;
            promptBoundary.invalidate();
            effectiveStatusModel = { provider: effectiveProvider, model: effectiveModel };
            await refreshTerminalStatus();
            if (shuttingDown || operationController.signal.aborted) return;
            const workingFrame = printMode ? undefined : await captureStreamFrame('working', operationController.signal);
            if (shuttingDown || operationController.signal.aborted) return;
            streamWriter = printMode ? null : terminal.startStreaming(workingFrame?.read, workingFrame?.animated, operationController.signal);
            isStreaming = true;
            keyBindings.setStreaming(true);
            return jsonOutput?.events.startAssistant(effectiveProvider, effectiveModel);
          },
          onTextDelta: async chunk => {
            partialContent += chunk;
            streamedAssistantContent = partialContent;
            if (!isStreaming) return;
            await streamWriter?.write(chunk);
            return jsonOutput?.events.textDelta(chunk);
          },
          onReasoningDelta: async delta => {
            const writer = !partialReasoning && isStreaming ? streamWriter : null;
            partialReasoning += delta;
            if (writer) {
              const frame = await captureStreamFrame('hidden-thinking', operationController.signal);
              if (frame && !operationController.signal.aborted && isStreaming && writer === streamWriter) {
                turnThinking = frame.readHistory;
                writer.showHiddenThinking(frame.read);
              }
            }
            if (isStreaming) await jsonOutput?.events.reasoningDelta(delta);
          },
          onComplete: () => {
            isStreaming = false;
            keyBindings.setStreaming(false);
            return streamWriter?.finish();
          },
          onError: async error => {
            isStreaming = false;
            keyBindings.setStreaming(false);
            if (terminal.isCurrentlyStreaming()) streamWriter?.cancel();
            // The shared loop cannot save a response from a rejected turn. Retain
            // only delivered, already-redacted output; never pending tool calls,
            // invented usage, cancelled work or an automatic compaction request.
            if (!operationController.signal.aborted && (partialContent || partialReasoning)) {
              await sessionManager.addMessage(turnSessionId, {
                role: 'assistant', content: partialContent,
                blocks: [
                  ...(partialReasoning ? [{ type: 'reasoning' as const, text: partialReasoning }] : []),
                  ...(partialContent ? [{ type: 'text' as const, text: partialContent }] : []),
                ],
                provider: turnProvider, model: turnModel,
                metadata: { outputError: redactOutput(error instanceof Error ? error.message : String(error)).slice(0, 4_000) },
              }, { skipAutoCompaction: true, signal: operationController.signal });
            }
            return jsonOutput?.events.finishAssistantError(error, operationController.signal.aborted);
          },
          onRetryStart: ({ attempt, maxAttempts, delayMs, error }) => (
            jsonOutput?.events.retryStart(attempt, maxAttempts, delayMs, error)
          ),
          onRetryEnd: ({ success, attempt, finalError }) => (
            jsonOutput?.events.retryEnd(success, attempt, finalError)
          ),
        });
        },
        onToolProgress: async progress => {
          if (jsonOutput) await jsonOutput.events.toolProgress(progress);
          else if (!printMode && progress.content) {
            const raw=`[${progress.toolName}] ${progress.content}`,view=await prepareMarkdownDisplay(progress.content,'tool',progress.toolName,{stage:'progress',id:progress.toolCallId});
            if(view.current()&&view.display){
              const display={text:`[${progress.toolName}] ${view.display.text}`,revision:view.display.revision};
              terminal.addTranscriptEntry({type:'command',content:raw,display});if(!fullscreenTerminal)reportOutput(display.text);
            }else reportOutput(raw);
          }
        },
        onCodemodeProgress: progress => {
          if (jsonOutput) void jsonOutput.events.codemodeProgress(progress).catch(error => reportError(String(error)));
          else reportOutput(`[codemode ${progress.call.id}] ${progress.call.name}: ${progress.call.state}`);
        },
        onAssistantResponse: async response => {
          // Regular output cannot rewrite previously streamed lines. Show the
          // accepted final replacement explicitly; fullscreen redraws history.
          if (!printMode && !fullscreenTerminal && response.content !== streamedAssistantContent) {
            const display = await terminal.projectMermaid(response.content, operationController.signal);
            if (!operationController.signal.aborted && !shuttingDown) terminal.displayAssistantMessage(display);
          }
          return jsonOutput?.events.finishAssistant(response);
        },
        onToolCall: async call => {
          activeToolCall = call;
          activeToolOutput = '';
          activeToolRedactor = outputCredentialRedactor.createStream();
          const event = jsonOutput?.events.toolExecutionStart(call);
          if (!printMode) {
            terminal.addTranscriptEntry({ type: 'command', content: `[Tool] ${call.name}` });
            const raw=`${call.name}(${JSON.stringify(call.input)})`,view=await prepareMarkdownDisplay(raw,'tool',call.name,{stage:'call',id:call.id});
            terminal.displayCommand('tool',raw,view.current()?view.display:undefined);
          }
          return event;
        },
        onToolResult: async result => {
          const finalChunk = activeToolRedactor.flush();
          if (activeToolCall && finalChunk) {
            activeToolOutput = truncateToolTail(activeToolOutput + finalChunk).content;
            await jsonOutput?.events.toolExecutionUpdate(activeToolCall, activeToolOutput);
          }
          const event = await jsonOutput?.events.toolExecutionEnd(result);
          activeToolCall = undefined;
          activeToolOutput = '';
          if (!printMode) {
            const view = await prepareMarkdownDisplay(result.content,'tool',result.call.name,{stage:'result',id:result.call.id});
            await refreshToolOutputView(operationController.signal);
            terminal.displayCommand(result.call.name,result.content,view.current()?view.display:undefined,true);
            const image = result.blocks?.[0];
            if (image && !result.isError && terminalTitleEnabled && !terminal.toolOutputCollapsed()) {
              const id = currentSessionId, source = sessionManager.get(id), epoch = hostControlLifetime.signal;
              const scope = () => !epoch.aborted && !shuttingDown && currentSessionId === id && sessionManager.get(id) === source;
              const admitted = () => scope() && !operationController.signal.aborted && !externalEditorOpen
                && conversationRun === ownedRun && !terminal.toolOutputCollapsed();
              if (admitted()) {
                const preview = terminalImage() ? await prepareRasterPreview(image, operationController.signal) : undefined;
                if (admitted()) terminal.displayToolImage(preview, scope);
              }
            }
          }
          return event;
        },
          onTurnEnd: () => jsonOutput?.events.endTurn(),
          beforeNextTurn: async () => {
            await flushQuietCustom();
            await persistQueuedBatch('steer', interactiveQueue.take('steer'));
          },
          onFinalResponse: async (content, response, messageId) => {
            if (printMode && response.stopReason === 'length') outputLimitReached = true;
            const hasReasoning = response.blocks ? response.blocks.some(block => block.type === 'reasoning') : !!response.reasoning;
            if (!printMode && (content || messageId && hasReasoning)) {
              if (messageId && hasReasoning && !turnThinking && !operationController.signal.aborted) {
                turnThinking = (await captureStreamFrame('hidden-thinking', operationController.signal))?.readHistory;
              }
              const view = content ? await prepareMarkdownDisplay(content,'assistant') : undefined;
              const owned = view?.current() ? view.display : undefined;
              const hiddenThinking = messageId && hasReasoning && !operationController.signal.aborted ? turnThinking : undefined;
              if (!content && !hiddenThinking) return;
              if (fullscreenTerminal && content) {
                const id = currentSessionId, source = sessionManager.get(id), epoch = hostControlLifetime.signal;
                await fullscreenTerminal.rememberMermaid(owned?.text ?? content, operationController.signal,
                  () => !shuttingDown && !epoch.aborted && conversationRun === ownedRun && currentSessionId === id && sessionManager.get(id) === source);
              }
              terminal.addTranscriptEntry({type:'assistant',content,...(owned?{display:owned}:{}),hiddenThinking});
              if(owned&&owned.revision===extensionRegistry.getMarkdownRevision()&&!fullscreenTerminal&&owned.text!==content)terminal.displayAssistantMessage(owned.text);
            }
          },
          signal: operationController.signal,
          redactText: redactOutput,
        });

        if (operationController.signal.aborted) throw new Error('Request interrupted.');
        await flushQuietCustom();
        await extensionRegistry.emit('agent:end', {
          sessionId: currentSessionId,
          contentLength: finalContent.length,
        });
        continueConversation = false;
        while (!continueConversation) {
          const next = interactiveQueue.takeNext();
          if (!next) break;
          continueConversation = await persistQueuedBatch(next.kind, next.items);
        }
        if (continueConversation) {
          await extensionRegistry.emit('agent:start', { sessionId: currentSessionId, provider: providerName });
        }
      }

      ownedRun.accepting = false;
      if (jsonOutput) await jsonOutput.events.endAgent(false);
      return finalContent;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Une erreur inconnue est survenue.';
      await jsonOutput?.events.failAgent(error, activeAbortController?.signal.aborted ?? false, false);
      await extensionRegistry.emit('agent:error', { sessionId: currentSessionId, error: errorMessage });
      if (printMode) throw error;
      if (!isStreaming && !activeAbortController?.signal.aborted) reportError(errorMessage);
      return undefined;
    } finally {
      detachAdmission();
      if (conversationRun) { conversationRun.accepting = false; if (conversationRun.controller.signal.aborted) nextTurnMessages.clear(); }
      if (activeAbortController?.signal.aborted) await mcpHost.releaseSession(currentSessionId);
      else mcpHost.finishPrompt(currentSessionId);
      await jsonOutput?.events.settleAgent();
      if (!printMode && (interactiveQueue.size() > 0 || unprocessedQueuedInputs.length > 0)) {
        const restored = restoreQueuedInput(inputDriver.getValue(), unprocessedQueuedInputs);
        if (restored !== undefined) inputDriver.replaceValue(restored);
      }
      isStreaming = false;
      streamWriter = null;
      terminalInteractions?.cancel();
      activeAbortController = null;
      conversationRunning = false;
      terminalProgress.set(false);
      conversationRun?.settle();conversationRun = undefined;
      keyBindings.setStreaming(false);
      effectiveStatusModel = undefined;
      if (!printMode && !shuttingDown) refreshPrompt();
    }
  }

  /** Shared line-oriented multi-line editor and regular input dispatcher. */
  async function handleLine(input: string, submission: AgentMessageQueueKind = 'steer'): Promise<void> {
    const trimmed = input.trim();

    if (conversationRunning) {
      if (!trimmed) {
        inputDriver.prompt();
        return;
      }
      if (trimmed.startsWith('/') || trimmed.startsWith('!')) {
        inputDriver.replaceValue(input);
        reportError('Les commandes ne peuvent pas être mises en file pendant une réponse.');
        inputDriver.prompt();
        return;
      }
      try {
        const captured=conversationRun;
        if(!captured)throw new Error('Agent is settling.');
        const processed=await preflightInput(trimmed,undefined,captured.controller.signal,'terminal',submission==='steer'?'steer':'followUp');
        if(processed.status==='handled'){inputDriver.prompt();return;}
        if(conversationRun!==captured||!captured.accepting||captured.controller.signal.aborted)throw new Error('Agent run changed while admitting input.');
        enqueueInput(submission, {content:processed.input.content,...(processed.input.blocks?{imageBlocks:[...processed.input.blocks]}:{})});
        const queued = interactiveQueue.snapshot();
        reportOutput(`[${submission === 'steer' ? 'Steering' : 'Follow-up'} en file · ${queued.steering.length + queued.followUp.length}]`);
      } catch (error) {
        inputDriver.replaceValue(input);
        reportError(error instanceof Error ? error.message : String(error));
      }
      inputDriver.prompt();
      return;
    }

    if (trimmed === '/edit' && !isMultiLineMode) {
      terminal.startMultiLineEditor();
      isMultiLineMode = true;
      inputDriver.setPrompt('… ');
      inputDriver.prompt();
      return;
    }

    if (isMultiLineMode) {
      if (trimmed === '/cancel') {
        terminal.cancelMultiLineEditor();
        isMultiLineMode = false;
        refreshPrompt();
        return;
      }

      if (trimmed === '/send') {
        const content = terminal.getMultiLineContent();
        isMultiLineMode = false;
        inputDriver.setPrompt(sessionPrompt());
        if (content) await processInput(content);
        else inputDriver.prompt();
        return;
      }

      terminal.addMultiLineBuffer(input);
      inputDriver.prompt();
      return;
    }

    await processInput(input);
  }

  function sessionSelectorAvailable(): boolean {
    return !shuttingDown && !conversationRunning && !conversationRun && !activeSessionNavigation && !foregroundInputRunning
      && !activeAbortController && !shortcutController && !executableReloadRunning && !externalEditorOpen
      && !hotkeyView && !isMultiLineMode && !terminalInteractions?.active;
  }

  function idleSessionEscape(): boolean {
    return Boolean(terminalInteractions) && sessionSelectorAvailable() && !inputDriver.getValue().trim();
  }

  async function runSessionSelector(kind: 'tree' | 'fork'): Promise<void> {
    const dialogs = terminalInteractions;
    if (!dialogs || !sessionSelectorAvailable()) return;
    const id = currentSessionId, source = sessionManager.get(id), cwd = workspaceCwd, driver = inputDriver;
    if (!source || source.cwd !== cwd || ctx.currentSessionId !== id) return;
    const { activeLeafId: leaf, workspaceId, updatedAt } = source;
    const commandContext = ctx, provider = ctx.provider, revision = selectionRevision;
    const controller = new AbortController(), owner = {};
    const signal = AbortSignal.any([controller.signal, hostControlLifetime.signal, providerHost.signal]);
    const current = () => !signal.aborted && !shuttingDown && activeSessionNavigation === owner && driver === inputDriver
      && !conversationRunning && !conversationRun && ctx === commandContext && ctx.currentSessionId === id && currentSessionId === id
      && sessionManager.get(id) === source && source.cwd === cwd && source.workspaceId === workspaceId && source.activeLeafId === leaf
      && source.updatedAt === updatedAt && workspaceCwd === cwd && ctx.cwd === cwd && ctx.provider === provider && selectionRevision === revision;
    const check = () => { if (!current()) throw new AgentAbortError(); };
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    inputWork.add(done);
    const releaseWork = retainAgentWork();
    activeSessionNavigation = owner;
    sessionSelectorController = controller;
    activeAbortController = controller;
    lastIdleEscape = undefined;
    terminal.finishStartup();
    fullscreenTerminal?.setInputBusy(true);
    try {
      const root = await lstat(cwd);
      const trusted = await checkProjectTrust(cwd);
      const entries = await sessionManager.getNavigationEntries(id);
      check();
      if (!entries.length) { reportOutput('No entries in session.'); return; }
      const selector = new SessionSelector(kind, entries, leaf, settingsResolution.settings.treeFilterMode ?? 'default', redactOutput);
      let entryId: string | undefined, summarize = false, recall = false, instructions: string | undefined;
      while (current()) {
        entryId = await dialogs.selectSession(selector, signal);
        if (!entryId) return;
        check();
        if (kind === 'fork') break;
        const selected = entries.find(row => row.entry.id === entryId)?.entry;
        recall = selected?.type === 'message' && selected.role === 'user' || selected?.type === 'custom_message' && selected.display === true;
        if (entryId === leaf && !recall) { reportOutput('Already at this point.'); return; }
        if (settingsResolution.settings.branchSummary?.skipPrompt === true) break;
        const reply = await dialogs.request({ kind: 'select', title: 'Summarize branch?', signal, options: [
          { label: 'No summary', value: 'no' }, { label: 'Summarize', value: 'yes' },
          { label: 'Summarize with custom prompt', value: 'custom' },
        ] });
        if (reply.cancelled) continue;
        summarize = reply.value !== 'no';
        if (reply.value === 'custom') {
          const prompt = await dialogs.request({ kind: 'editor', title: 'Custom summarization instructions', signal });
          if (prompt.cancelled) continue;
          if (typeof prompt.value === 'string' && prompt.value.trim()) instructions = prompt.value;
        }
        break;
      }
      check();
      if (!entryId) return;
      const draftRevision = driver.getRevision?.();
      const ownsEditor = () => driver === inputDriver && draftRevision === driver.getRevision?.();
      const safeDraft = (text: string) => Buffer.byteLength(text) <= 65_536 && terminalText(redactOutput(text)) === text;
      const canRestoreDraft = (text: string) => current() && ownsEditor() && safeDraft(text);
      const acceptSelectedDraft = (text: string) => draftRevision !== undefined && canRestoreDraft(text) && driver.getValue() === '';
      let restored = false;
      const result = await applyCommandSessionAction(commandContext, kind === 'tree' ? { kind: 'navigate', entryId, summarize, instructions }
        : { kind: 'fork', entryId }, {
        signal, check, commit: check, canRestoreDraft, acceptSelectedDraft: recall ? acceptSelectedDraft : undefined,
        restoreDraft: text => {
          if (ownsEditor() && (!recall || !signal.aborted && currentSessionId === id && ctx.currentSessionId === id
            && driver.getValue() === '' && safeDraft(text))) {
            driver.replaceValue(text, text.length);
            restored = true;
          }
        },
        target: async target => {
          check();
          if (target.cwd !== cwd || target.workspaceId !== workspaceId || sessionManager.get(target.id) !== target
            || await workspaceManager.resolve(cwd, { kind: 'directory' }) !== cwd || await checkProjectTrust(cwd) !== trusted) throw new AgentAbortError();
          const actual = await lstat(cwd);
          if (!root.isDirectory() || !actual.isDirectory() || actual.dev !== root.dev || actual.ino !== root.ino
            || sessionManager.get(target.id) !== target || target.cwd !== cwd || target.workspaceId !== workspaceId) throw new AgentAbortError();
          check();
        },
      });
      if (!result) { if (!signal.aborted) reportOutput(kind === 'tree' ? 'Navigation cancelled.' : 'Fork cancelled.'); return; }
      const destination = sessionManager.get(commandContext.currentSessionId!);
      if (destination && destination.id !== id) {
        currentSessionId = destination.id;
        retireHostControls(true);
        await observeSessionActivation(destination, { reason: 'fork', previousSessionId: id }, source);
      } else retireHostControls(true);
      reportOutput(kind === 'fork' ? 'Forked to new session.' : recall
        ? restored ? 'Message recalled as draft.' : 'Navigated, but the draft editor changed.'
        : `Navigated to ${entryId}.`);
    } catch (error) {
      if (!signal.aborted && !shuttingDown) reportError(error instanceof AgentAbortError ? 'Session navigation withdrawn.' : error instanceof Error ? error.message : String(error));
    } finally {
      if (activeAbortController === controller) activeAbortController = null;
      if (sessionSelectorController === controller) sessionSelectorController = undefined;
      if (activeSessionNavigation === owner) activeSessionNavigation = undefined;
      fullscreenTerminal?.setInputBusy(foregroundInputRunning || executableReloadRunning);
      controller.abort(); inputWork.delete(done); finish(); releaseWork();
      if (!shuttingDown) refreshPrompt();
    }
  }

  async function dispatchLine(input: string, submission: AgentMessageQueueKind = 'steer'): Promise<void> {
    if (shuttingDown) return;
    if (hotkeyView) {
      if (hotkeyView.update(input) === 'close') closeHotkeys();
      else renderHotkeys();
      return;
    }
    if (input.trim()) terminal.finishStartup();
    if (conversationRunning) {
      await handleLine(input, submission);
      return;
    }
    if (foregroundInputRunning) {
      if (input.trim()) inputDriver.replaceValue(input);
      reportError('Une commande ou saisie est déjà en cours.');
      inputDriver.prompt();
      return;
    }

    if (input.trim() === '/tree' && terminalInteractions && !isMultiLineMode) {
      if (!sessionSelectorAvailable()) { inputDriver.replaceValue(input); reportError('Session navigation is busy.'); return; }
      await runSessionSelector('tree'); return;
    }
    foregroundInputRunning = true;
    fullscreenTerminal?.setInputBusy(true);
    try {
      await handleLine(input, submission);
      if(input.trim()){
        await refreshPanels();
        fullscreenTerminal?.onDraftChange?.(inputDriver.getValue(),inputDriver.getCursor?.()??0);
      }
    } finally {
      foregroundInputRunning = false;
      fullscreenTerminal?.setInputBusy(executableReloadRunning);
    }
  }

  function editPhysicalPaste(text:string):boolean {
    if(!text||!process.stdin.isTTY||!process.stdout.isTTY||hotkeyView||externalEditorOpen||shuttingDown)return false;
    const registration=extensionRegistry.captureEditorPaste();
    const id=currentSessionId,cwd=workspaceCwd,source=sessionManager.get(id),driver=inputDriver;
    const revision=driver.getRevision?.(),draft=driver.getValue(),cursor=driver.getCursor?.();
    if(!registration||registration.signal.aborted||revision===undefined||cursor===undefined||source?.cwd!==cwd
      ||registration.projectCwd&&registration.projectCwd!==cwd)return false;
    const controller=new AbortController();pasteController=controller;
    const signal=AbortSignal.any([controller.signal,registration.signal,hostControlLifetime.signal]);
    const aborted=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'aborted')!.get!.bind(signal);
    const {transform}=registration;
    const current=()=>!aborted()&&!shuttingDown&&!externalEditorOpen&&!hotkeyView&&!terminalInteractions?.active&&!activeSessionNavigation
      &&currentSessionId===id&&sessionManager.get(id)===source&&source.cwd===cwd&&driver===inputDriver
      &&driver.getRevision?.()===revision&&driver.getValue()===draft&&driver.getCursor?.()===cursor;
    const authorize=async()=>current()&&await workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined)===cwd
      &&await checkProjectTrust(cwd).catch(()=>false)&&current();
    const insert=(value:string)=>{if(value&&current())driver.replaceValue(draft.slice(0,cursor)+value+draft.slice(cursor),cursor+value.length);};
    void (async()=>{
      if(!await authorize()){insert(text);return;}
      if(!current())return;
      let result:string|undefined;
      try{result=await transform(Object.freeze({text:redactOutput(text),sessionId:id,cwd,signal}));}catch{/* Retain native input for an invalid or failed edit. */}
      if(!await authorize()){insert(text);return;}
      if(typeof result!=='string'||Buffer.byteLength(result)>65_536){insert(text);return;}
      const safe=redactOutput(result),next=draft.slice(0,cursor)+safe+draft.slice(cursor);
      if(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(safe)||Buffer.byteLength(next)>65_536||redactOutput(next)!==next){insert(text);return;}
      insert(safe);
    })().catch(()=>{}).finally(()=>{if(pasteController===controller)pasteController=undefined;controller.abort();});
    return true;
  }

  const isCompletionKey=(key:readline.Key)=>key.name==='tab'&&!key.ctrl&&!key.meta&&!key.shift;
  function completeDraft():boolean {
    if(shuttingDown||activeSessionNavigation||externalEditorOpen||hotkeyView||terminalInteractions?.active)return false;
    const driver=inputDriver,text=driver.getValue(),cursor=driver.getCursor?.(),revision=driver.getRevision?.();
    // Command, shell and native option drafts retain their existing editor paths.
    if(cursor===undefined||revision===undefined||/^[/!-]/.test(text.trimStart())||Buffer.byteLength(text)>65_536)return false;
    const token=/\S+$/.exec(text.slice(0,cursor))?.[0];
    const registration=token && extensionRegistry.captureDraftCompletion(token);
    const sessionId=currentSessionId,session=sessionManager.get(sessionId),cwd=session?.cwd;
    if(!registration||registration.signal.aborted||!session||!cwd||cwd!==workspaceCwd||registration.projectCwd&&registration.projectCwd!==cwd)return false;
    if(completionController)return true;
    const controller=new AbortController();completionController=controller;
    const signal=AbortSignal.any([controller.signal,registration.signal,hostControlLifetime.signal]);
    const aborted=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'aborted')!.get!.bind(signal);
    const {complete}=registration;
    const current=()=>!aborted()&&!shuttingDown&&!activeSessionNavigation&&!externalEditorOpen&&!hotkeyView&&!terminalInteractions?.active
      && inputDriver===driver&&driver.getRevision?.()===revision&&driver.getValue()===text&&driver.getCursor?.()===cursor
      && currentSessionId===sessionId&&sessionManager.get(sessionId)===session&&session.cwd===cwd&&workspaceCwd===cwd;
    const authorize=async()=>current()&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current();
    const safe=(value:string)=>!/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value);
    const release=()=>{if(completionController===controller)completionController=undefined;};
    signal.addEventListener('abort',release,{once:true});
    void (async()=>{
      if(!safe(text.replace(/[\n\t]/g,''))||!await authorize()||!current()||redactOutput(text)!==text)return;
      const result=await complete(Object.freeze({text,cursor,sessionId,cwd,signal}));
      if(typeof result!=='string'||!result||Buffer.byteLength(result)>4096||!safe(result)||!await authorize()||!current())return;
      const insertion=redactOutput(result),next=text.slice(0,cursor)+insertion+text.slice(cursor);
      if(safe(insertion)&&Buffer.byteLength(insertion)<=4096&&Buffer.byteLength(next)<=65_536&&redactOutput(next)===next)driver.replaceValue(next,cursor+insertion.length);
    })().catch(()=>{}).finally(()=>{signal.removeEventListener('abort',release);release();controller.abort();});
    return true;
  }

  const completeCommands = (input: string): string[] => {
    if (input.startsWith('--')) return completeCliOptions(input, extensionRegistry.getOptions());
    if (!input.startsWith('/') || input.includes(' ')) return [];
    const names = [
      ...commandHandler.getCommandNames(),
      'skills',
      'prompts',
      'resources',
      ...(settingsResolution.settings.enableSkillCommands === false
        ? [] : resourceManager.listSkills().map(skill => `skill:${skill.name}`)),
      ...resourceManager.listPrompts().map(prompt => prompt.name),
    ];
    return names.map(name => `/${name}`).filter(name => name.startsWith(input));
  };

  if (printMode) {
    // Own signals through provider settlement and the existing bounded cleanup,
    // without forcing an exit across admitted journal writes or JSON flushing.
    let interrupted: 'SIGINT' | 'SIGTERM' | undefined;
    const stop = (signal: 'SIGINT' | 'SIGTERM'): void => {
      interrupted ??= signal;
      process.exitCode = interrupted === 'SIGINT' ? 130 : 143;
      activeAbortController?.abort();
      providerHost.abort();
      providerRuntime.close();
    };
    const interruptPrint = (): void => stop('SIGINT');
    const terminatePrint = (): void => stop('SIGTERM');
    process.on('SIGINT', interruptPrint);
    process.on('SIGTERM', terminatePrint);
    try {
      await jsonOutput?.events.sessionHeader(activeSession, workspaceCwd);
      let finalContent: string | undefined;
      for (const prompt of initialPrompts) {
        if (interrupted) break;
        finalContent = await processInput(prompt.content, {
          allowCommands: false,
          imageBlocks: prompt.images,
        });
      }
      if (!interrupted && applicationMode === 'print') process.stdout.write(`${redactOutput(finalContent ?? '')}\n`);
      if (outputLimitReached) {
        process.stderr.write('Warning: Model output limit reached; the response may be incomplete.\n');
        process.exitCode = 1;
      }
    } catch (error) {
      if (!interrupted) {
        process.stderr.write(`Error: ${redactOutput(error instanceof Error ? error.message : String(error))}\n`);
        process.exitCode = 1;
      }
    } finally {
      try { await cleanupEarlyExit(); }
      finally {
        process.off('SIGINT', interruptPrint);
        process.off('SIGTERM', terminatePrint);
        if (interrupted) {
          process.stderr.write('Error: Request interrupted.\n');
          process.exitCode = interrupted === 'SIGINT' ? 130 : 143;
        }
      }
    }
    return;
  }

  function renderHotkeys(): void {
    if (!hotkeyView || shuttingDown) return;
    inputDriver.setPrompt(sessionPrompt());
    if (fullscreenTerminal) fullscreenTerminal.render();
    else terminal.displayCommand('hotkeys', hotkeyView.render(process.stdout.columns ?? 80, 14).join('\n'));
    inputDriver.prompt();
  }
  function closeHotkeys(): void {
    if (!hotkeyView) return;
    hotkeyView = undefined;
    if (shuttingDown) return;
    promptBoundary.invalidate();
    if (restoreHotkeyDraft) restoreHotkeyDraft();
    else inputDriver.replaceValue(hotkeyDraft.value, hotkeyDraft.cursor);
    restoreHotkeyDraft = undefined;
    inputDriver.setPrompt(sessionPrompt());
    inputDriver.prompt(true);
  }
  function toggleHotkeys(): void {
    if (shuttingDown) return;
    if (hotkeyView) { closeHotkeys(); return; }
    promptBoundary.invalidate();
    stopEditorKeys();
    const value = inputDriver.getValue();
    hotkeyDraft = { value, cursor: inputDriver.getCursor?.() ?? value.length };
    restoreHotkeyDraft = inputDriver.suspendDraft?.();
    hotkeyView = new HotkeyView(() => {
      const native=keyBindings.getActionViews();return [...native,...extensionRegistry.getShortcuts().map(row=>({id:`extension:${row.extensionId}:${row.chord}`,description:row.description,keys:[row.chord],registered:true,conditional:native.some(action=>action.registered&&action.keys.some(key=>key.split('+').sort().join('+')===row.chord.split('+').sort().join('+'))),reserved:false}))];
    }, redactOutput);
    inputDriver.replaceValue('');
    renderHotkeys();
  }
  function hotkeyViewKey(key: readline.Key): boolean | undefined {
    if (!hotkeyView) return undefined;
    // Native escape disambiguation and interrupt ownership remain with the driver.
    if (key.name === 'escape' || (key.ctrl && key.name === 'c')) return false;
    if ((key.ctrl && key.name === 'd') || key.name === 'f1' || (key.meta && key.name === 'k')) {
      closeHotkeys(); return true;
    }
    if (key.name === 'up' || key.name === 'pageup' || key.name === 'down' || key.name === 'pagedown') {
      hotkeyView.update(key.name === 'up' || key.name === 'pageup' ? ':prev' : ':next');
      renderHotkeys(); return true;
    }
    return false;
  }
  for (const action of TERMINAL_ACTIONS) {
    keyBindings.registerAction(action.id, {
      description: action.description,
      when: () => !shuttingDown && Boolean(inputDriver.performAction)
        && (action.id !== 'app.exit' || inputDriver.getValue().length === 0),
      handler: async context => {
        if (fileAction(action.id)) return;
        if (action.id === 'app.hotkeys') { toggleHotkeys(); return; }
        if (action.id === 'app.help') { terminal.displayUserMessage('/help'); terminal.showHelp(); inputDriver.prompt(true); return; }
        if (action.id === 'editor.complete' && completeDraft()) return;
        await inputDriver.performAction?.(action.id, context.event as readline.Key | undefined);
      },
    });
  }
  let restoreDialogDraft: (() => void) | undefined;
  terminalInteractions = process.stdin.isTTY && process.stdout.isTTY ? new TerminalInteractions(() => {
    if (shuttingDown) return;
    dialogStatus?.update(terminalInteractions!.blockedKind);
    promptBoundary.invalidate();
    if (terminalInteractions!.active && !restoreDialogDraft) {
      stopEditorKeys();
      closeHotkeys();
      restoreDialogDraft = inputDriver.suspendDraft?.();
      inputDriver.replaceValue('');
    }
    if (!terminalInteractions!.active) { restoreDialogDraft?.(); restoreDialogDraft = undefined; }
    const lines = terminalInteractions!.render();
    if (lines && !fullscreenTerminal) terminal.displayCommand(terminalInteractions!.selectingSession ? 'session' : 'extension', lines.join('\n'));
    inputDriver.setPrompt(lines ? terminalInteractions!.selectingSession ? 'Session> ' : 'Extension> ' : sessionPrompt());
    inputDriver.prompt(true);
  }, redactOutput) : undefined;
  const hangup = () => shutdown('Arrêt en cours…', 0, true);
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', hangup);
  process.on('exit', () => { if (!terminalLost) fullscreenTerminal?.leave(); });
  const previousLoss = terminalTitleEnabled && settingsResolution.agentDirTrusted && takeTerminalLoss(settingsResolution.agentDir);
  if (terminalTitleEnabled) {
    watchTerminalLoss(async () => {
      terminalLost = true;
      const agentDir = !shuttingDown && settingsResolution.agentDirTrusted && settingsResolution.agentDir;
      shutdown('', 129, true);
      // A failure during startup must not consume its own notice.
      await previousLoss;
      if (agentDir) await recordTerminalLoss(agentDir);
      await shutdownWork;
    });
    process.on('SIGHUP', hangup);
    if (process.platform === 'win32') process.on('SIGBREAK', hangup);
  }
  const trustedWorkspace = async () => await workspaceManager.resolve(workspaceCwd, { kind: 'directory' }) === workspaceCwd
    && await checkProjectTrust(workspaceCwd);
  if (wsl && /^\/mnt\/[a-z](?:\/|$)/i.test(workspaceCwd)) {
    const poll = async (): Promise<void> => {
      if (shuttingDown) return;
      const branch = await trustedWorkspace().catch(() => false) ? await mountedBranch(workspaceCwd) : undefined;
      if (shuttingDown) return;
      if (branch !== gitBranch) {
        gitBranch = branch;
        await refreshTerminalStatus().catch(() => {});
      }
      if (!shuttingDown) setTimeout(poll, 1000).unref();
    };
    await poll();
  }
  dialogStatus?.update();
  componentResizeListener = () => terminalInteractions?.resize();
  if (terminalInteractions) process.stdout.on('resize', componentResizeListener);
  fullscreenTerminal?.setViewProvider(() => terminalInteractions?.render() ?? hotkeyView?.render(
    process.stdout.columns ?? 80, Math.max(1, (process.stdout.rows ?? 24) - 8),
  ));
  await refreshTerminalStatus();
  if (shuttingDown) return;
  await activateSystemThemeProbe();
  if (shuttingDown) return;
  const keyInput = new KeypressFilteredInput(process.stdin);
  filteredTerminalInput = keyInput;
  const startTerminalKeyboard = (): void => {
    if (process.stdin.isTTY && process.stdout.isTTY && process.env.TERM && process.env.TERM !== 'dumb') {
      keyInput.startKeyboard(sequence => process.stdout.write(sequence));
    }
  };
  process.once('exit', () => { keyInput.stopKeyboard(); terminalProgress.set(false); });
  const ownsEditorFocus=()=>!shuttingDown&&!externalEditorOpen&&!hotkeyView&&!terminalInteractions?.active&&!activeSessionNavigation;
  if (wsl) {
    const paste = async (): Promise<void> => {
      const driver = inputDriver, draft = driver.getValue(), cursor = driver.getCursor?.(), revision = driver.getRevision?.();
      const id = currentSessionId, source = sessionManager.get(id);
      if (cursor === undefined || revision === undefined || source?.cwd !== workspaceCwd) return;
      const controller = new AbortController();
      pasteController = controller;
      const signal = AbortSignal.any([controller.signal, hostControlLifetime.signal, providerHost.signal]);
      const current = () => !signal.aborted && ownsEditorFocus() && currentSessionId === id && ctx.currentSessionId === id
        && sessionManager.get(id) === source && driver === inputDriver && driver.getRevision?.() === revision
        && driver.getValue() === draft && driver.getCursor?.() === cursor;
      try {
        if (!await trustedWorkspace()) {
          if (current()) reportError('Clipboard paste requires a trusted workspace.');
          return;
        }
        if (!current()) return;
        const value = await readWslClipboard(signal);
        if (!current() || !await trustedWorkspace() || !current()) return;
        const remaining = 65_536 - Buffer.byteLength(draft);
        if (!value || (typeof value === 'string' && (Buffer.byteLength(value) > remaining || redactOutput(value) !== value))) {
          reportError('Clipboard paste unavailable.'); return;
        }
        const text = typeof value === 'string' ? value : saveClipboardImage(value, remaining);
        driver.replaceValue(draft.slice(0, cursor) + text + draft.slice(cursor), cursor + text.length);
      } catch { if (current()) reportError('Clipboard paste unavailable.'); }
      finally { if (pasteController === controller) pasteController = undefined; controller.abort(); }
    };
    for (const modifier of ['alt', 'ctrl']) keyBindings.registerHandler({
      keys: [modifier, 'v'], description: 'Paste clipboard into draft', when: ownsEditorFocus, handler: paste,
    });
  }
  const newKeyQueue=()=>({tail:Promise.resolve(),size:0,lifetime:new AbortController()});
  let keyQueue=newKeyQueue(), replayingKey=false;
  const stopEditorKeys=()=>{closeFiles();keyQueue.lifetime.abort();keyQueue=newKeyQueue();};
  const enqueueEditorInput=(work:(current:()=>boolean,signal:AbortSignal)=>Promise<void>):void=>{
    const queue=keyQueue, driver=inputDriver,id=currentSessionId,cwd=workspaceCwd,source=sessionManager.get(id),workspace=source?.workspaceId;
    if(queue.size>=256)return;
    queue.size++;
    const signal=AbortSignal.any([queue.lifetime.signal,hostControlLifetime.signal,providerHost.signal]);
    const current=()=>!signal.aborted&&ownsEditorFocus()&&inputDriver===driver&&currentSessionId===id&&ctx.currentSessionId===id
      &&workspaceCwd===cwd&&sessionManager.get(id)===source&&source?.cwd===cwd&&source.workspaceId===workspace;
    queue.tail=queue.tail.then(async()=>{if(current())await work(current,signal);})
      .catch(()=>{/* The native editor must survive unusable events. */}).finally(()=>{queue.size--;});
  };
  let files: { controller: AbortController; current(): boolean; items: string[]; selected: number; accept(name: string): void } | undefined;
  function closeFiles(): void {
    const previous = files;
    files = undefined;
    previous?.controller.abort();
    if (previous?.items.length && !shuttingDown) inputDriver.showFiles?.([]);
  }
  function showFiles(): void {
    if (!files) return;
    const { items, selected } = files;
    const count = settingsResolution.settings.autocompleteMaxVisible ?? 5;
    const start = Math.max(0, selected - count + 1);
    inputDriver.showFiles?.(items.slice(start, start + count).map((name, i) => `${start + i === selected ? '>' : ' '} ${name}`));
  }
  function fileAction(action: TerminalActionId): boolean {
    if (!files && action !== 'editor.complete') return false;
    if (files && !files.current()) closeFiles();
    if (files?.items.length) {
      if (action === 'editor.previous' || action === 'editor.next') {
        files.selected = (files.selected + (action === 'editor.next' ? 1 : -1) + files.items.length) % files.items.length;
        showFiles(); return true;
      }
      if (action === 'editor.complete' || action === 'input.submit' || action === 'input.followUp') {
        files.accept(files.items[files.selected]!); return true;
      }
    }
    closeFiles();
    return action === 'editor.complete' && searchFiles(true);
  }
  function searchFiles(explicit = false): boolean {
    if (!explicit && files?.current()) return true;
    closeFiles();
    if (!terminalTitleEnabled || !ownsEditorFocus()) return false;
    const driver = inputDriver, draft = driver.getValue(), cursor = driver.getCursor?.(), revision = driver.getRevision?.();
    const id = currentSessionId, source = sessionManager.get(id), cwd = workspaceCwd;
    if (cursor === undefined || revision === undefined || source?.cwd !== cwd) return false;
    const token = fileToken(draft, cursor);
    if (!token || extensionRegistry.captureDraftCompletion(token) || redactOutput(draft) !== draft) return false;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, hostControlLifetime.signal, providerHost.signal]);
    const current = () => !signal.aborted && ownsEditorFocus() && currentSessionId === id && ctx.currentSessionId === id
      && sessionManager.get(id) === source && source.cwd === cwd && workspaceCwd === cwd && inputDriver === driver
      && driver.getRevision?.() === revision && driver.getValue() === draft && driver.getCursor?.() === cursor;
    let root: { dev: number; ino: number } | undefined;
    const authorized = async () => {
      if (await workspaceManager.resolve(cwd, { kind: 'directory' }) !== cwd || !(await projectTrustAt(cwd)).resourceTrusted) return false;
      const identity = await lstat(cwd);
      root ??= identity;
      return identity.isDirectory() && identity.dev === root.dev && identity.ino === root.ino;
    };
    const accept = (name: string) => {
      closeFiles();
      enqueueEditorInput(async (active, lifetime) => {
        const same = () => active() && driver.getRevision?.() === revision && driver.getValue() === draft && driver.getCursor?.() === cursor;
        if (!same() || !await authorized() || !same() || !await ordinaryFile(cwd, name, lifetime)) return;
        const mention = /\s/u.test(name) ? `@"${name}" ` : `@${name} `;
        const before = draft.slice(0, cursor - token.length) + mention, next = before + draft.slice(cursor);
        if (Buffer.byteLength(next) <= 65_536 && await authorized() && same() && redactOutput(next) === next) {
          driver.replaceValue(next, before.length);
        }
      });
    };
    const search = { controller, current, items: [] as string[], selected: 0, accept };
    files = search;
    const load = async () => {
      if (!current() || !await authorized() || !current()) return;
      const items = await fileSuggestions(cwd, token, signal, redactOutput);
      if (!items.length || !current() || !await authorized() || !current()) return;
      if (explicit && items.length === 1) { accept(items[0]!); return; }
      search.items = items; showFiles();
    };
    const timer = setTimeout(() => { void load().catch(() => {}).finally(() => {
      if (files === search && !search.items.length) closeFiles();
    }); }, explicit ? 0 : 20);
    signal.addEventListener('abort', () => { clearTimeout(timer); if (files === search) closeFiles(); }, { once: true });
    return true;
  }
  function deferEditorKey(text:string,key:readline.Key):boolean {
    if (files && key.name === 'escape' && !key.ctrl && !key.shift) { closeFiles(); return true; }
    if (files && key.ctrl && (key.name === 'c' || key.name === 'd')) closeFiles();
    if(replayingKey)return false;
    if(!ownsEditorFocus()||key.name==='escape'||key.ctrl&&key.name==='c'){if(keyQueue.size)stopEditorKeys();return false;}
    const entry=process.stdout.isTTY&&process.stdin.isTTY?extensionRegistry.captureEditorInput():undefined;
    if(!entry&&!keyQueue.size)return false;
    const name=key.name??'', printable=Boolean(text&&!key.ctrl&&!key.meta&&!/[\x00-\x1f\x7f-\x9f]/u.test(text));
    const chord=[...(key.ctrl?['ctrl']:[]),...(key.meta?['alt']:[]),...(key.shift?['shift']:[]),name].sort().join('+');
    const candidate=entry && (!entry.projectCwd||entry.projectCwd===workspaceCwd)
      && (printable||/^(left|right|up|down|home|end|backspace|delete)$/.test(name)||key.ctrl&&name==='u')
      && !keyBindings.getBindings().some(binding=>binding.keys.join('+')===chord&&!binding.action?.startsWith('editor.'));
    if(!candidate&&!keyQueue.size)return false;
    cancelEditorPaste();
    if(!isCompletionKey(key))cancelDraftCompletion();
    enqueueEditorInput(async(current,queueSignal)=>{
      cancelEditorPaste();
      if(!isCompletionKey(key))cancelDraftCompletion();
      const driver=inputDriver,id=currentSessionId,cwd=workspaceCwd,draft=driver.getValue(),cursor=driver.getCursor?.(),revision=driver.getRevision?.();
      const typed=cursor===undefined||!printable?draft:draft.slice(0,cursor)+text+draft.slice(cursor);
      if(candidate&&cursor!==undefined&&revision!==undefined&&!entry.signal.aborted&&!/^[/!-]/.test(draft.trimStart())&&!/^[/!-]/.test(typed.trimStart())
        &&Buffer.byteLength(draft)<=65_536&&Buffer.byteLength(text)<=4096){
        const signal=AbortSignal.any([queueSignal,entry.signal]);
        const aborted=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'aborted')!.get!.bind(signal);
        const sameDraft=()=>current()&&!aborted()&&driver.getRevision?.()===revision&&driver.getValue()===draft&&driver.getCursor?.()===cursor;
        try {
          const identity=await lstat(cwd);
          const authorized=async()=>{
            if(!identity.isDirectory()||!sameDraft()||await workspaceManager.resolve(cwd,{kind:'directory'})!==cwd||!await checkProjectTrust(cwd))return false;
            const root=await lstat(cwd);
            return root.isDirectory()&&root.dev===identity.dev&&root.ino===identity.ino&&sameDraft();
          };
          if(redactOutput(draft)===draft&&redactOutput(text)===text&&await authorized()){
            const reduce=entry.reduce;
            const next=reduce(Object.freeze({text:draft,cursor,cwd,sessionId:id,signal,
              key:Object.freeze({name,text:printable?text:'',ctrl:!!key.ctrl,alt:!!key.meta,shift:!!key.shift})}));
            if(next&&typeof next==='object'&&Reflect.ownKeys(next).length===2){
              const value=Object.getOwnPropertyDescriptor(next,'text')?.value, caret=Object.getOwnPropertyDescriptor(next,'cursor')?.value;
              if(typeof value==='string'&&Buffer.byteLength(value)<=65_536&&Number.isInteger(caret)&&caret>=0&&caret<=value.length
                &&!/^[/!-]/.test(value.trimStart())&&!/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(value)
                &&redactOutput(value)===value&&await authorized()) {driver.replaceValue(value,caret);return;}
            }
          }
        }catch{ /* A failed reducer leaves native input available. */ }
      }
      if(!current()||driver.getRevision?.()!==revision||driver.getValue()!==draft||driver.getCursor?.()!==cursor)return;
      replayingKey=true;
      try{keyInput.emit('keypress',text,key);}finally{replayingKey=false;}
    });
    return true;
  }
  const onPhysicalPaste=(native:(value:string|undefined)=>void)=>(value:string|undefined):void=>{
    if(keyQueue.size&&ownsEditorFocus())enqueueEditorInput(async()=>native(value));
    else native(value);
  };
  function captureEditorFrames(publish:(frame?:{value:string;cursor:number},current?:()=>boolean)=>void) {
    let operation:AbortController|undefined;
    return (draft:string,cursor:number):void=>{
      operation?.abort();
      operation=undefined;
      publish();
      const entry=extensionRegistry.captureEditorRenderer();
      const id=currentSessionId,cwd=workspaceCwd,source=sessionManager.get(id),workspace=source?.workspaceId,driver=inputDriver;
      if(!entry||entry.signal.aborted||source?.cwd!==cwd||entry.projectCwd&&entry.projectCwd!==cwd
        ||Buffer.byteLength(draft)>65_536||/^[!/]/.test(draft.trimStart()))return;
      const active=new AbortController();operation=active;
      const signal=AbortSignal.any([entry.signal,active.signal,hostControlLifetime.signal,providerHost.signal]);
      const aborted=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'aborted')!.get!.bind(signal);
      const current=()=>!aborted()&&!shuttingDown&&!externalEditorOpen&&!hotkeyView&&!terminalInteractions?.active&&!activeSessionNavigation
        &&currentSessionId===id&&ctx.currentSessionId===id&&sessionManager.get(id)===source&&source.cwd===cwd&&source.workspaceId===workspace
        &&inputDriver===driver&&driver.getValue()===draft&&driver.getCursor?.()===cursor;
      const authorized=async()=>current()&&await workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await checkProjectTrust(cwd)&&current();
      const {render}=entry;
      queueMicrotask(()=>{void (async()=>{
        if(!await authorized())return;
        const text=redactOutput(draft),visibleCursor=redactOutput(draft.slice(0,cursor)).length;
        const frame=render(Object.freeze({text,cursor:Math.min(visibleCursor,text.length),cwd,sessionId:id,signal}));
        if(!frame||typeof frame!=='object'||Reflect.ownKeys(frame).length!==2)return;
        const before=Object.getOwnPropertyDescriptor(frame,'before')?.value,after=Object.getOwnPropertyDescriptor(frame,'after')?.value;
        if(typeof before!=='string'||typeof after!=='string'||Buffer.byteLength(before)+Buffer.byteLength(after)>16_384)return;
        const left=redactOutput(before),value=left+redactOutput(after);
        if(!value||Buffer.byteLength(value)>16_384||redactOutput(value)!==value||/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(value))return;
        if(!await authorized())return;
        signal.addEventListener('abort',()=>publish(),{once:true,signal:active.signal});
        publish({value,cursor:left.length},current);
      })().catch(()=>{/* Failed or withdrawn presentations leave the native input frame. */});});
    };
  }
  if (fullscreenTerminal) {
    const fullscreenInput = new FullscreenInput(fullscreenTerminal, {
      onLine: dispatchLine,
      onInterrupt: interrupt,
      onEscape: escapeInterrupt,
      idleEscape: idleSessionEscape,
      onExit: () => shutdown('Au revoir ! 👋', 0),
      onError: error => terminal.showError(error.message),
      complete: completeCommands,
      onDequeue: currentInput => restoreQueuedInput(currentInput),
      recordHistory: () => !hotkeyView && !terminalInteractions?.active,
      onExternalEditor: async currentInput => {
        keyInput.stopKeyboard();
        process.stdout.write('\x1b[?2004l');
        fullscreenTerminal.leave();externalEditorOpen=true;
        refreshTerminalProgress();
        try {
          return await editInExternalEditor(currentInput, settingsResolution.settings.externalEditor);
        } finally {
          externalEditorOpen=false;
          if (!shuttingDown) { fullscreenTerminal.enter(); process.stdout.write('\x1b[?2004h'); startTerminalKeyboard(); refreshTerminalProgress(); }
        }
      },
    }, keyInput);
    keyInput.setPasteHandler(onPhysicalPaste(value => {
      lastIdleEscape = undefined;
      fullscreenInput.cancelPendingEscape();
      cancelEditorPaste();
      cancelDraftCompletion();
      if (terminalInteractions?.active && value !== undefined) { terminalInteractions.insert(value); return; }
      if (sessionSelectorController) return;
      if (value === undefined) reportError('Paste exceeds 65536 bytes; discarded.');
      else if(!editPhysicalPaste(value))fullscreenInput.insertText(value);
    }));
    keyInput.setMouseHandler(event => { if (ownsEditorFocus()) fullscreenTerminal.mouse(event); });
    const releaseGate = keyInput.setKeypressGate((text, key) => {
      if (key.name !== 'escape' || key.ctrl || key.shift || terminalInteractions?.active || hotkeyView) lastIdleEscape = undefined;
      if(deferEditorKey(text,key))return true;
      cancelEditorPaste();
      const effective = fullscreenInput.keyForBindings(key);
      if(!isCompletionKey(effective))cancelDraftCompletion();
      if (terminalInteractions?.key(effective, text)) { fullscreenInput.cancelPendingEscape(); return true; }
      if (sessionSelectorController && key.name !== 'escape' && !(key.ctrl && key.name === 'c')) return true;
      const modal = hotkeyViewKey(effective);
      if (modal !== undefined) return modal;
      if ((!key.ctrl && !key.shift && key.name === 'escape')
        || (key.ctrl && !key.meta && !key.shift && (key.name === 'c' || key.name === 'd'))) return false;
      const handled = keyBindings.handleKeypress(effective, { currentInput: fullscreenInput.getValue() });
      if (handled) fullscreenInput.cancelPendingEscape();
      if(!handled&&extensionShortcut(effective)){fullscreenInput.cancelPendingEscape();return true;}
      if (!handled && effective.ctrl && !effective.shift && !effective.meta && effective.name === 'x' && ownsEditorFocus()
        && fullscreenTerminal.copyManualSelection()) { fullscreenInput.cancelPendingEscape(); return true; }
      return handled;
    });
    const resize = (): void => fullscreenTerminal.render();
    process.stdout.on('resize', resize);
    inputDriver = {
      prompt: () => fullscreenInput.prompt(),
      close: () => { stopEditorKeys(); process.stdout.off('resize', resize); releaseGate(); fullscreenInput.close(); },
      setPrompt: prompt => fullscreenInput.setPrompt(prompt),
      showFiles: rows => rows.length ? fullscreenTerminal.showCompletions(rows) : fullscreenTerminal.clearCompletions(),
      getValue: () => fullscreenInput.getValue(),
      getCursor: () => fullscreenInput.getCursor(),
      getRevision: () => fullscreenInput.getRevision(),
      suspendDraft: () => fullscreenInput.suspendDraft(),
      replaceValue: (value, cursor) => fullscreenInput.replaceValue(value, cursor),
      performAction: action => fullscreenInput.performAction(action),
    };
    const updateFrame = captureEditorFrames(frame=>fullscreenTerminal.setEditorFrame(frame));
    fullscreenTerminal.onDraftChange = (text, cursor) => { searchFiles(); updateFrame(text, cursor); };
    // The operational screen must exist even when the welcome is suppressed.
    fullscreenTerminal.enter();
    if (startupDisplay.header) terminal.welcome();
    fullscreenInput.setPrompt(sessionPrompt());
    fullscreenInput.start();
  } else {
    const padPrompt = (prompt: string): string => ' '.repeat(terminalTitleEnabled ? settingsResolution.settings.editorPaddingX ?? 0 : 0) + prompt;
    const rl = readline.createInterface({
      input: filteredTerminalInput,
      output: process.stdout,
      prompt: padPrompt(sessionPrompt()),
      completer: (line: string): [string[], string] => [boundedCompletionCandidates(completeCommands(line), settingsResolution.settings.autocompleteMaxVisible ?? 5), line],
      escapeCodeTimeout: TERMINAL_ESCAPE_CODE_TIMEOUT_MS,
      // Node 24's native history normalizes/reverses multiline entries. Own exact drafts instead.
      historySize: 0,
    });
    let regularPrompt = sessionPrompt(), filePrompt = '';
    const regularHistory: string[] = [];
    let historyIndex = 0, historyDraft = '';
    const rememberRegularLine = (value: string): void => {
      if (!hotkeyView) rememberPrompt(regularHistory, value);
      historyIndex = regularHistory.length; historyDraft = '';
    };
    let regularClosed = false;
    let regularEditing = false;
    const editor = new EditorState();
    let editorFrame:{value:string;cursor:number}|undefined, frameCurrent:(()=>boolean)|undefined;
    const drawPrompt = (preserveCursor = true):void=>{
      if(regularClosed||shuttingDown||regularEditing)return;
      if(!editorFrame||!frameCurrent?.()) {rl.prompt(preserveCursor);return;}
      const {line,cursor}=rl, prompt=rl.getPrompt();
      // Let Readline calculate wrapping and caret placement without editing the canonical draft.
      try {rl.setPrompt('');Object.assign(rl,{line:editorFrame.value,cursor:editorFrame.cursor});rl.prompt(true);}
      finally {Object.assign(rl,{line,cursor});rl.setPrompt(prompt);}
    };
    const resizeEditor=()=>{if(editorFrame)drawPrompt();};
    process.stdout.on('resize',resizeEditor);
    const updateFrame=captureEditorFrames((frame,current)=>{
      const hadFrame=editorFrame!==undefined;
      editorFrame=frame;frameCurrent=current;
      if(frame||hadFrame)drawPrompt();
    });
    let frameQueued=false, frameDraft=rl.line, frameCursor=rl.cursor;
    const draftChanged=():void=>{
      if(!rl.terminal||frameQueued)return;
      frameQueued=true;
      queueMicrotask(()=>{
        frameQueued=false;
        if(regularClosed||shuttingDown)return;
        if(frameDraft!==rl.line||frameCursor!==rl.cursor) {
          frameDraft=rl.line;frameCursor=rl.cursor;searchFiles();updateFrame(frameDraft,frameCursor);
        } else if(editorFrame)drawPrompt();
      });
    };
    const replaceReadlineValue = (value: string, cursor = value.length): void => {
      if (regularClosed || shuttingDown) return;
      const index = Number.isFinite(cursor) ? Math.max(0, Math.min(value.length, cursor)) : value.length;
      // Node 24 exposes writable line/cursor state (typed readonly by @types/node).
      // write(value) would submit embedded LF; publish the owned draft before the public redraw.
      editor.replace(value,index);
      Object.assign(rl, { line: value, cursor: index });
      drawPrompt();draftChanged();
    };
    const insertRegularText = (text: string): void => {
      if (regularClosed || regularEditing || shuttingDown) return;
      editor.replace(rl.line, rl.cursor); editor.insert(text);
      const draft = editor.snapshot(); replaceReadlineValue(draft.value, draft.cursor);
    };
    const escapeSequence = new TerminalEscapeSequence(escapeInterrupt);
    keyInput.setPasteHandler(onPhysicalPaste(value => {
      lastIdleEscape = undefined;
      escapeSequence.cancel();
      cancelEditorPaste();
      cancelDraftCompletion();
      if (terminalInteractions?.active && value !== undefined) { terminalInteractions.insert(value); return; }
      if (sessionSelectorController) return;
      if (value === undefined) reportError('Paste exceeds 65536 bytes; discarded.');
      else if(!editPhysicalPaste(value))insertRegularText(value);
    }));
    const submitRegularFollowUp = (): void => {
      const currentInput = rl.line;
      rememberRegularLine(currentInput); editor.reset();
      replaceReadlineValue('');
      void dispatchLine(currentInput, 'follow-up')
        .catch(error => terminal.showError(error instanceof Error ? error.message : String(error)));
    };
    const releaseGate = keyInput.setKeypressGate((text, key) => {
      if (key.name !== 'escape' || key.ctrl || key.shift || terminalInteractions?.active || hotkeyView) lastIdleEscape = undefined;
      if (regularClosed || shuttingDown || deferEditorKey(text,key)) return true;
      // Native key handling must start from native screen coordinates, not the projected frame.
      if(editorFrame)rl.prompt(true);
      draftChanged();
      cancelEditorPaste();
      if(!isCompletionKey(key))cancelDraftCompletion();
      editor.replace(rl.line,rl.cursor);
      if (terminalInteractions?.key(key, text)) { escapeSequence.cancel(); return true; }
      if (key.name === 'escape' && !key.ctrl && !key.shift) {
        escapeSequence.deferEscape(key.sequence, idleSessionEscape()); return true;
      }
      if (sessionSelectorController && !(key.ctrl && key.name === 'c')) { escapeSequence.cancel(); return true; }
      const escapedEnter = escapeSequence.consumeFollowingKey(key);
      const effective = escapedEnter ? { ...key, name: 'enter', meta: true } : key;
      const modal = hotkeyViewKey(effective);
      if (modal !== undefined) return modal;
      if (key.ctrl && !key.meta && !key.shift && key.name === 'c') return false;
      if (key.ctrl && !key.meta && !key.shift && key.name === 'd') {
        if (!rl.line) { shutdown('Au revoir ! 👋', 0); return true; }
        return false;
      }
      if (keyBindings.handleKeypress(effective, { currentInput: rl.line })) return true;
      if(extensionShortcut(effective)){escapeSequence.cancel();return true;}
      if (text && !key.ctrl && !key.meta && [...text].every(character => character >= ' ' && character !== '\x7f')) {
        insertRegularText(text); return true;
      }
      return false;
    });
    inputDriver = {
      prompt: (preserveCursor = false) => drawPrompt(preserveCursor),
      close: () => { regularClosed = true; stopEditorKeys(); process.stdout.off('resize',resizeEditor); releaseGate(); escapeSequence.cancel(); rl.close(); },
      setPrompt: prompt => { regularPrompt = prompt; rl.setPrompt(padPrompt(filePrompt + prompt)); },
      showFiles: rows => {
        // Keep the selected item visible even when the other suggestions exceed one line.
        const selected = rows.findIndex(row => row.startsWith('>'));
        const visible = [...rows.slice(selected), ...rows.slice(0, selected)];
        filePrompt = rows.length ? clipTerminalText(visible.join('  '), Math.max(20, (process.stdout.columns ?? 80) - 30)) + '  ' : '';
        rl.setPrompt(padPrompt(filePrompt + regularPrompt)); drawPrompt();
      },
      getValue: () => rl.line,
      getCursor: () => rl.cursor,
      getRevision: () => editor.revision,
      suspendDraft: () => {
        editor.replace(rl.line, rl.cursor);
        const restore = editor.suspend();
        return () => { restore(); const draft = editor.snapshot(); replaceReadlineValue(draft.value, draft.cursor); };
      },
      replaceValue: (value,cursor)=>{editor.replace(value,cursor);const draft=editor.snapshot();replaceReadlineValue(draft.value,draft.cursor);},
      performAction: async (action, event) => {
        if (regularClosed || shuttingDown) return false;
        escapeSequence.cancel();
        if (action === 'app.interrupt') { interrupt(); return true; }
        if (action === 'app.escape') { escapeInterrupt(); return true; }
        if (action === 'app.exit') { if (!rl.line) shutdown('Au revoir ! 👋', 0); return true; }
        if (action === 'input.followUp') { submitRegularFollowUp(); return true; }
        if (action === 'input.dequeue') {
          const restored = restoreQueuedInput(rl.line);
          if (restored !== undefined) replaceReadlineValue(restored);
          else { terminal.scrollUp(20); rl.prompt(true); }
          return true;
        }
        if (action === 'transcript.up') { terminal.scrollUp(20); rl.prompt(true); return true; }
        if (action === 'transcript.down') { terminal.scrollDown(20); rl.prompt(true); return true; }
        if (action === 'editor.previous' || action === 'editor.next') {
          if (historyIndex === regularHistory.length) historyDraft = rl.line;
          historyIndex = Math.max(0, Math.min(regularHistory.length, historyIndex + (action === 'editor.previous' ? -1 : 1)));
          replaceReadlineValue(historyIndex === regularHistory.length ? historyDraft : regularHistory[historyIndex]!);
          return true;
        }
        editor.replace(rl.line, rl.cursor);
        if (editor.perform(action)) {
          const draft = editor.snapshot(); replaceReadlineValue(draft.value, draft.cursor); return true;
        }
        if (action === 'input.externalEditor') {
          if (regularEditing) return false;
          regularEditing = true;externalEditorOpen=true;
          refreshTerminalProgress();
          const draft = rl.line, cursor = rl.cursor;
          replaceReadlineValue('');
          keyInput.stopKeyboard();
          process.stdout.write('\x1b[?2004l');
          try {
            const content = await editInExternalEditor(draft, settingsResolution.settings.externalEditor);
            if (!regularClosed && !shuttingDown) replaceReadlineValue(content ?? draft, content === undefined ? cursor : content.length);
          } catch (error) {
            if (!regularClosed && !shuttingDown) { replaceReadlineValue(draft, cursor); reportError(error instanceof Error ? error.message : String(error)); }
          } finally {
            regularEditing = false;externalEditorOpen=false;
            if (!regularClosed && !shuttingDown) { process.stdout.write('\x1b[?2004h'); startTerminalKeyboard(); refreshTerminalProgress(); rl.prompt(true); }
          }
          return true;
        }
        const key = Object.hasOwn(EDITOR_ACTION_KEYS, action) ? EDITOR_ACTION_KEYS[action] : undefined;
        if (!key) return false;
        const native = action === 'input.submit' && (event?.name === 'enter' || event?.name === 'return')
          ? { ...key, name: event.name, sequence: event.sequence } : key;
        rl.write(null, native); draftChanged(); return true;
      },
    };
    terminal.setReadline(rl);
    if (startupDisplay.header) terminal.welcome();

    rl.on('SIGINT', interrupt);
    rl.on('line', input => {
      rememberRegularLine(input); editor.reset();
      void dispatchLine(input, 'steer')
        .catch(error => terminal.showError(error instanceof Error ? error.message : String(error)));
    });
    rl.prompt();
  }

  warnAboutAnthropicSubscription();
  if (await previousLoss && !shuttingDown) {
    reportOutput('Terminal connection lost during a previous session. Use /resume to continue.');
  }
  if (shuttingDown) return;
  if (terminalTitleEnabled) {
    try {
      await presentPackageReleaseNotes({ service: pluginService, cwd: workspaceCwd, projectTrusted: cliArguments.projectTrust ?? sessionProjectTrust,
        fresh: startupSession.messages.length === 0 && !(cliArguments.session || cliArguments.continueSession || cliArguments.resume || cliArguments.fork),
        condensed: settingsResolution.settings.collapseChangelog === true,
        write: async text => {
          terminal.writeOutput(redactOutput(text));
          await new Promise<void>((resolve, reject) => process.stdout.write('', error => error ? reject(error) : resolve()));
        } });
    } catch { reportError('Package release notes could not be presented or acknowledged.'); }
  }
  if (shuttingDown) return;
  process.stdout.write('\x1b[?2004h');
  startTerminalKeyboard();

  if (initialPrompts.length) {
    void (async () => {
      for (const prompt of initialPrompts) {
        await processInput(prompt.content, {
          allowCommands: false,
          imageBlocks: prompt.images,
        });
      }
    })().catch(error => reportError(error instanceof Error ? error.message : String(error)));
  }
}

main().catch(error => {
  if (process.stdout.isTTY) process.stdout.write('\u001b[?2004l\u001b[?25h\u001b[?1049l');
  console.error(chalk.red('Erreur fatale :'), outputCredentialRedactor.redact(
    error instanceof Error ? error.message : String(error),
  ));
  if (process.exitCode !== 130 && process.exitCode !== 143) process.exitCode = 1;
});
