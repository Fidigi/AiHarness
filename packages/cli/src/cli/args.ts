import { createRequire } from 'node:module';
import type { ExtensionOptionDescriptor, ExtensionOptionValue } from '@ai-harness/core';
import { cliToolListError } from './tool-selection.js';

export type CliOutputMode = 'text' | 'json' | 'rpc';
export type CliThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type CliTerminalMode = 'regular' | 'fullscreen';
export type CliApplicationMode = 'interactive' | 'print' | 'json' | 'rpc';

export interface CliArguments {
  help: boolean;
  extensionHelp: boolean;
  completion?: string;
  extensionOptions: Record<string, ExtensionOptionValue>;
  deferredOptions: string[];
  version: boolean;
  verbose?: boolean;
  offline?: boolean;
  print: boolean;
  mode?: CliOutputMode;
  continueSession: boolean;
  resume: boolean;
  session?: string;
  sessionId?: string;
  fork?: string;
  sessionDir?: string;
  agentDir?: string;
  name?: string;
  noSession: boolean;
  theme?: string;
  themeSources?: string[];
  noThemes?: boolean;
  tuiMode?: CliTerminalMode;
  extensions: string[];
  noExtensions?: boolean;
  noMcp?: boolean;
  skills: string[];
  promptTemplates: string[];
  noSkills: boolean;
  noPromptTemplates: boolean;
  tools?: string[];
  excludeTools?: string[];
  noTools: boolean;
  noBuiltinTools: boolean;
  provider?: string;
  model?: string;
  models?: string[];
  listModels?: true | string;
  apiKey?: string;
  thinking?: CliThinkingLevel;
  systemPrompt?: string;
  appendSystemPrompts?: string[];
  noContextFiles: boolean;
  projectTrust?: boolean;
  messages: string[];
  fileArgs: string[];
}

export class CliArgumentError extends Error {
  constructor(message: string) {
    super(message.replace(/[\x00-\x1f\x7f-\x9f]/g, '?').slice(0, 512));
    this.name = 'CliArgumentError';
  }
}

const THINKING_LEVELS = new Set<CliThinkingLevel>([
  'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max',
]);

function commaList(value: string, option: string): string[] {
  const values = value.split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
  if (!values.length) throw new CliArgumentError(`${option} requires at least one tool name.`);
  // Repeated adjustments are meaningful: +read,-read,+read must end enabled.
  return values.some(item => /^[+-]/.test(item)) ? values : [...new Set(values)];
}

function modelPatternList(value: string): string[] {
  const values = [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
  if (!values.length) throw new CliArgumentError('--models requires at least one model pattern.');
  return values;
}

function checkArgumentSize(args: readonly string[]): void {
  if (args.length > 4096 || args.some(value => value.length > 2 * 1024 * 1024)
    || args.reduce((total, value) => total + Buffer.byteLength(value), 0) > 4 * 1024 * 1024) {
    throw new CliArgumentError('CLI argument size/count limit exceeded.');
  }
}

function agentDirectory(value: string): string {
  if (Buffer.byteLength(value) > 4096 || /[\p{Cc}\p{Surrogate}]/u.test(value)) {
    throw new CliArgumentError('--agent-dir requires a bounded directory path.');
  }
  return value;
}

/** Only profile flags may precede a standalone command. Never scan ordinary prompt text. */
export function parseStandaloneArguments(argv: readonly string[]) {
  let command: 'auth' | 'export' | 'package' | 'mcp' | undefined;
  let agentDir: string | undefined;
  const args: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token === '--') {
      if (!command) return undefined;
      return { command, agentDir, args: args.concat(argv.slice(i)) };
    }
    if (token === '--agent-dir' || token.startsWith('--agent-dir=')) {
      if (agentDir === undefined) checkArgumentSize(argv);
      const directory = token === '--agent-dir' ? argv[++i] : token.slice('--agent-dir='.length);
      if (!directory || (token === '--agent-dir' && directory.startsWith('-'))) throw new CliArgumentError('--agent-dir requires a value.');
      agentDir = agentDirectory(directory);
    } else if (command) args.push(token);
    else if (token === 'auth' || token === 'export' || token === 'mcp') command = token;
    else if (token === 'package' || token === 'packages') command = 'package';
    else if (['install', 'remove', 'uninstall', 'update', 'list', 'config'].includes(token)) {
      command = 'package';
      args.push(token);
    } else return undefined;
  }
  return command ? { command, agentDir, args } : undefined;
}

/** Strict parser for the implemented AiHarness startup surface. */
export function parseCliArguments(
  args: readonly string[],
  extensionOptions: readonly ExtensionOptionDescriptor[] = [],
  bootstrap = false,
): CliArguments {
  checkArgumentSize(args);
  const options = new Map(extensionOptions.map(option => [`--${option.name}`, option]));
  const result: CliArguments = {
    help: false,
    extensionHelp: false,
    extensionOptions: Object.create(null) as Record<string, ExtensionOptionValue>,
    deferredOptions: [],
    version: false,
    verbose: false,
    offline: false,
    print: false,
    continueSession: false,
    resume: false,
    noSession: false,
    themeSources: [],
    noThemes: false,
    extensions: [],
    noExtensions: false,
    skills: [],
    promptTemplates: [],
    noSkills: false,
    noPromptTemplates: false,
    noTools: false,
    noBuiltinTools: false,
    noContextFiles: false,
    messages: [],
    fileArgs: [],
  };
  let optionsEnded = false;

  for (let index = 0; index < args.length; index++) {
    const raw = args[index];
    if (!optionsEnded && raw.startsWith('@') && raw.length > 1) {
      result.fileArgs.push(raw.slice(1));
      continue;
    }
    if (!optionsEnded && raw === '--') {
      optionsEnded = true;
      continue;
    }
    if (optionsEnded || !raw.startsWith('-') || raw === '-') {
      // The first positional argument starts prompt input. Never reinterpret later
      // prompt tokens (for example `/model --provider fake`) as process options.
      optionsEnded = true;
      if (raw.startsWith('@') && raw.length > 1) result.fileArgs.push(raw.slice(1));
      else result.messages.push(raw);
      continue;
    }

    const equals = raw.startsWith('--') ? raw.indexOf('=') : -1;
    const option = equals > 0 ? raw.slice(0, equals) : raw;
    const inlineValue = equals > 0 ? raw.slice(equals + 1) : undefined;
    if (bootstrap && result.deferredOptions.length && ['--extension', '-e', '--no-extensions', '-ne', '--no-mcp', '--agent-dir', '--approve', '-a', '--no-approve', '-na'].includes(option)) {
      throw new CliArgumentError('Extension loading and trust options must precede extension-contributed options.');
    }
    const value = (toolModifiers = false): string => {
      const candidate = inlineValue ?? args[++index];
      if (candidate === undefined || (!inlineValue && candidate.startsWith('-')
        && !(toolModifiers && /^-[^-]/.test(candidate)))) {
        throw new CliArgumentError(`${option} requires a value.`);
      }
      if (!candidate) throw new CliArgumentError(`${option} requires a non-empty value.`);
      return candidate;
    };
    const booleanOption = (): void => {
      if (inlineValue !== undefined) throw new CliArgumentError(`${option} does not accept a value.`);
    };

    switch (option) {
      case '--help': case '-h': booleanOption(); result.help = true; break;
      case '--version': case '-v': booleanOption(); result.version = true; break;
      case '--verbose': booleanOption(); result.verbose = true; break;
      case '--offline': booleanOption(); result.offline = true; break;
      case '--help-extensions': booleanOption(); result.extensionHelp = true; break;
      case '--completion': {
        const prefix = inlineValue ?? args[++index];
        if (!prefix || prefix.length > 4096 || /[\x00-\x1f\x7f-\x9f]/.test(prefix)) {
          throw new CliArgumentError('--completion requires a bounded non-empty prefix.');
        }
        result.completion = prefix;
        break;
      }
      case '--print': case '-p': booleanOption(); result.print = true; break;
      case '--rpc': booleanOption(); result.mode = 'rpc'; break;
      case '--mode': {
        const mode = value();
        if (!['text', 'json', 'rpc'].includes(mode)) {
          throw new CliArgumentError(`Invalid mode "${mode}". Valid values: text, json, rpc.`);
        }
        result.mode = mode as CliOutputMode;
        break;
      }
      case '--continue': case '-c': booleanOption(); result.continueSession = true; break;
      case '--resume': case '-r': booleanOption(); result.resume = true; break;
      case '--session': result.session = value(); break;
      case '--session-id': result.sessionId = value(); break;
      case '--fork': result.fork = value(); break;
      case '--session-dir': result.sessionDir = value(); break;
      case '--agent-dir': result.agentDir = agentDirectory(value()); break;
      case '--name': case '-n': result.name = value().trim(); break;
      case '--no-session': booleanOption(); result.noSession = true; break;
      case '--theme': result.theme = value(); break;
      case '--theme-source': result.themeSources!.push(value()); break;
      case '--no-themes': booleanOption(); result.noThemes = true; break;
      case '--extension': case '-e': result.extensions.push(value()); break;
      case '--no-extensions': case '-ne': booleanOption(); result.noExtensions = true; break;
      case '--no-mcp': booleanOption(); result.noMcp = true; break;
      case '--skill': result.skills.push(value()); break;
      case '--prompt-template': result.promptTemplates.push(value()); break;
      case '--no-skills': case '-ns': booleanOption(); result.noSkills = true; break;
      case '--no-prompt-templates': case '-np': booleanOption(); result.noPromptTemplates = true; break;
      case '--tui-mode': {
        const mode = value();
        if (mode !== 'regular' && mode !== 'fullscreen') {
          throw new CliArgumentError(`Invalid TUI mode "${mode}". Valid values: regular, fullscreen.`);
        }
        result.tuiMode = mode;
        break;
      }
      case '--regular': case '--no-fullscreen': booleanOption(); result.tuiMode = 'regular'; break;
      case '--fullscreen': booleanOption(); result.tuiMode = 'fullscreen'; break;
      case '--tools': case '-t': result.tools = commaList(value(true), option); break;
      case '--exclude-tools': case '-xt': result.excludeTools = commaList(value(), option); break;
      case '--no-tools': case '-nt': booleanOption(); result.noTools = true; break;
      case '--no-builtin-tools': case '-nbt': booleanOption(); result.noBuiltinTools = true; break;
      case '--provider': result.provider = value().trim().toLowerCase(); break;
      case '--model': result.model = value().trim(); break;
      case '--models': result.models = modelPatternList(value()); break;
      case '--list-models': {
        if (inlineValue !== undefined) {
          const search = inlineValue.trim();
          if (!search) throw new CliArgumentError('--list-models requires a non-empty search after =.');
          result.listModels = search;
        } else {
          const search = args[index + 1];
          if (search !== undefined && !search.startsWith('-')) {
            index++;
            result.listModels = search;
          } else result.listModels = true;
        }
        break;
      }
      case '--api-key': result.apiKey = value(); break;
      case '--system-prompt': result.systemPrompt = value(); break;
      case '--append-system-prompt': {
        result.appendSystemPrompts ??= [];
        result.appendSystemPrompts.push(value());
        break;
      }
      case '--no-context-files': case '-nc': booleanOption(); result.noContextFiles = true; break;
      case '--approve': case '-a': {
        booleanOption();
        if (result.projectTrust === false) throw new CliArgumentError('--approve cannot be combined with --no-approve.');
        result.projectTrust = true;
        break;
      }
      case '--no-approve': case '-na': {
        booleanOption();
        if (result.projectTrust === true) throw new CliArgumentError('--no-approve cannot be combined with --approve.');
        result.projectTrust = false;
        break;
      }
      case '--thinking': {
        const level = value().trim().toLowerCase() as CliThinkingLevel;
        if (!THINKING_LEVELS.has(level)) {
          throw new CliArgumentError(`Invalid thinking level "${level}". Valid values: ${[...THINKING_LEVELS].join(', ')}.`);
        }
        result.thinking = level;
        break;
      }
      default: {
        const metadata = options.get(option);
        if (metadata) {
          if (Object.hasOwn(result.extensionOptions, metadata.name)) {
            throw new CliArgumentError(`Duplicate extension option: ${option}.`);
          }
          if (metadata.type === 'boolean') {
            if (inlineValue !== undefined && inlineValue !== 'true' && inlineValue !== 'false') {
              throw new CliArgumentError(`${option} accepts only true or false.`);
            }
            result.extensionOptions[metadata.name] = inlineValue === undefined || inlineValue === 'true';
          } else {
            const candidate = value();
            if (candidate.length > 4096 || /[\x00-\x1f\x7f-\x9f]/.test(candidate)) {
              throw new CliArgumentError(`${option} value exceeds permitted bounds.`);
            }
            result.extensionOptions[metadata.name] = candidate;
          }
        } else if (bootstrap && option.startsWith('--') && /^--[a-z][a-z0-9-]{0,63}$/.test(option)) {
          result.deferredOptions.push(option);
          // Unknown arity is resolved only after trusted registration. This pass is
          // solely for locating built-in loading/trust flags, never executing prompts.
          if (inlineValue === undefined && args[index + 1] !== undefined && !args[index + 1].startsWith('-')) index++;
        } else {
          throw new CliArgumentError(`Unknown option: ${option.slice(0, 80).replace(/[\x00-\x1f\x7f-\x9f]/g, '?')}. Use --help for available options.`);
        }
        break;
      }
    }
  }

  const toolListError = cliToolListError(result.tools, result.excludeTools);
  // Unknown contributed arity may make these apparent flags literal prompt text.
  // Only the definitive pass can reject that guessed list.
  if (toolListError && (!bootstrap || result.deferredOptions.length === 0)) throw new CliArgumentError(toolListError);

  const sessionSelectors = [
    result.continueSession ? '--continue' : undefined,
    result.resume ? '--resume' : undefined,
    result.session ? '--session' : undefined,
  ].filter((option): option is string => Boolean(option));
  if (sessionSelectors.length > 1) {
    throw new CliArgumentError(`${sessionSelectors.join(', ')} cannot be combined.`);
  }
  if (result.fork) {
    const conflicts = [
      ...sessionSelectors,
      result.noSession ? '--no-session' : undefined,
    ].filter((option): option is string => Boolean(option));
    if (conflicts.length) throw new CliArgumentError(`--fork cannot be combined with ${conflicts.join(', ')}.`);
  }
  if (result.sessionId && sessionSelectors.length) {
    throw new CliArgumentError(`--session-id cannot be combined with ${sessionSelectors.join(', ')}.`);
  }
  if (result.noSession && sessionSelectors.length) {
    throw new CliArgumentError(`--no-session cannot be combined with ${sessionSelectors.join(', ')}.`);
  }
  if (result.sessionId && !/^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(result.sessionId)) {
    throw new CliArgumentError("Session ID must contain only alphanumeric characters, '-', '_', and '.', and start and end with an alphanumeric character.");
  }
  if (result.name !== undefined && !result.name) throw new CliArgumentError('--name requires a non-empty value.');

  if (result.mode === 'rpc') {
    if (result.print) throw new CliArgumentError('--print cannot be combined with RPC mode.');
    if (result.messages.length || result.fileArgs.length) {
      throw new CliArgumentError('RPC mode does not accept initial messages or @file arguments.');
    }
    if (result.resume) {
      throw new CliArgumentError('--resume requires an interactive terminal; use --session in RPC mode.');
    }
  }
  if (result.provider && !result.model && !result.models?.length) {
    throw new CliArgumentError('--provider requires --model or --models.');
  }
  if (result.apiKey && !result.model && !result.models?.length) {
    throw new CliArgumentError('--api-key requires --model or --models.');
  }
  if (result.listModels && (result.print || result.mode || result.messages.length || result.fileArgs.length)) {
    throw new CliArgumentError('--list-models cannot be combined with execution modes or prompt input.');
  }
  return result;
}

export function resolveCliApplicationMode(
  parsed: Pick<CliArguments, 'mode' | 'print'>,
  streams: { stdinIsTTY?: boolean; stdoutIsTTY?: boolean },
): CliApplicationMode {
  if (parsed.mode === 'rpc') return 'rpc';
  if (parsed.mode === 'json') return 'json';
  if (parsed.print || streams.stdinIsTTY !== true || streams.stdoutIsTTY !== true) return 'print';
  return 'interactive';
}

export function cliVersion(): string {
  const packageJson = createRequire(import.meta.url)('../../package.json') as { version?: unknown };
  return typeof packageJson.version === 'string' ? packageJson.version : '0.0.0';
}

export function formatCliHelp(extensionOptions: readonly ExtensionOptionDescriptor[] = []): string {
  const contributed = extensionOptions.length ? `\nExtension options:\n${extensionOptions.map(option =>
    `  --${option.name}${option.type === 'string' ? ' <value>' : '[=true|false]'}  ${option.description}`,
  ).join('\n')}\n` : '';
  return `AiHarness - unified AI coding agent\n\nUsage:\n  ai-harness [options] [--] [@files...] [messages...]\n  ai-harness package <list|install|configure|enable|disable|remove|check|update|reload>\n  ai-harness mcp <list|status|test|add|enable|disable|exposure|remove>\n\nOptions:\n  -p, --print                    Run supplied prompts, print only the final response, then exit\n  --mode <text|json|rpc>         Select text, JSONL event, or RPC output\n  --rpc                          Backward-compatible alias for --mode rpc\n  --provider <name>              Select a provider (requires --model or --models)\n  --model <[provider/]model>     Select an exact/fuzzy model, optionally suffixed with :thinking\n  --models <patterns>            Scope startup and cycling with IDs, fuzzy matches, globs, and :thinking\n  --list-models [search]         List configured-provider models, optionally fuzzy-filtered, then exit\n  --api-key <key>                Non-persistent credential override (requires --model or --models)\n  --thinking <level>             off|minimal|low|medium|high|xhigh|max\n  --system-prompt <text|path>    Replace the default system prompt for this run\n  --append-system-prompt <value> Append text or an existing file (repeatable)\n  -nc, --no-context-files        Disable AGENTS.md and CLAUDE.md discovery\n  -a, --approve                  Trust this project for this process only\n  -na, --no-approve              Refuse this project for this process only\n  -t, --tools <names>            Replace with names/* patterns, or adjust defaults with +name,-name\n  -xt, --exclude-tools <names>   Disable names/* patterns after selection (exclusions win)\n  -nbt, --no-builtin-tools       Disable default built-ins but retain extension tools\n  -nt, --no-tools                Disable all tools by default\n  -c, --continue                 Continue the newest session for this workspace\n  -r, --resume                   Select a stored session interactively\n  --session <path|id>            Open a session file or ID prefix\n  --session-id <id>              Open or create an exact session ID\n  --fork <path|id>               Fork a stored session before startup\n  --session-dir <dir>            Override the session storage directory\n  --agent-dir <dir>              Select a profile, including for standalone commands\n                                Use -- before literal prompt words like auth or install\n  -n, --name <name>              Name or rename the startup session\n  --no-session                   Keep the session in memory only\n  --tui-mode <mode>              fullscreen or regular\n  --fullscreen                   Legacy fullscreen alias\n  --regular, --no-fullscreen     Legacy regular-mode aliases\n  --theme <name|file>            Select dark, light, or a custom theme file\n  --theme-source <path>          Add a trusted theme file/directory (repeatable)\n  --no-themes                    Disable automatic themes; explicit sources still work\n  --verbose                      Show full interactive startup despite quietStartup settings\n  --offline                      Skip automatic model discovery, credential commands and OAuth refresh\n  -e, --extension <path|builtin:name> Load an explicit extension (repeatable)\n  -ne, --no-extensions           Disable discovery and optional built-ins; explicit -e still works\n  --no-mcp                       Disable hosted MCP even when explicitly enabled\n  --skill <path>                 Add a trusted skill file/directory selector (repeatable)\n  --prompt-template <path>       Add a trusted prompt file/directory selector (repeatable)\n  -ns, --no-skills               Disable skill discovery for this run\n  -np, --no-prompt-templates     Disable prompt-template discovery for this run\n  --help-extensions             Load eligible trusted extensions and show contributed help\n  --completion <prefix>         Load eligible trusted extensions and print option/value candidates\n  -h, --help                     Show metadata-only built-in help (no extension execution)\n  -v, --version                  Show the version and exit\n  --                             Stop option parsing\n\nPackage administration:\n  package --help                 Show package sources, scopes, filters, and action options\n  install/remove/uninstall/update/list
                                 Short aliases for the corresponding package actions\n  config                         Short alias for package configure\n\nMCP administration:\n  mcp --help                     Show global/project MCP configuration actions\n  /mcp [status|tools|reconnect]  Inspect persistent connections in interactive mode\n\nInput:\n  Positional messages are sent in order. @path prepends a bounded UTF-8 text file\n  or supported image to the first message. Piped stdin is prepended in print mode.\n\nConfiguration:\n  User settings load from <AI_HARNESS_AGENT_DIR>/settings.json or ~/.ai-harness/settings.json.\n  Trusted project settings load from .ai-harness/settings.json; CLI options take precedence.\n  AI_HARNESS_OFFLINE=1/true/yes enables --offline (not a network sandbox).\n  AI_HARNESS_SESSIONS_DIR overrides settings sessionDir. Interactive startup asks only\n  when protected project resources need a decision; headless ask mode refuses safely.\n  Use /settings for effective sources and /reload after changing settings or trust.\n\nInstructions:\n  User files load from the same agent directory. Project context and .ai-harness\n  system files require trust; use /reload after changing trust interactively.\n${contributed}`;
}

/** Metadata-driven startup completion; no callbacks, filesystem reads, or shell execution. */
export function completeCliOptions(prefix: string, options: readonly ExtensionOptionDescriptor[]): string[] {
  if (prefix.length > 4096 || /[\x00-\x1f\x7f-\x9f]/.test(prefix)) throw new CliArgumentError('Invalid completion prefix.');
  const equals = prefix.indexOf('=');
  if (equals > 0) {
    const option = options.find(item => `--${item.name}` === prefix.slice(0, equals));
    const values = option?.type === 'boolean' ? ['true', 'false'] : option?.completions ?? [];
    return values.filter(value => value.startsWith(prefix.slice(equals + 1))).map(value => `${prefix.slice(0, equals)}=${value}`);
  }
  const builtin = [...formatCliHelp().matchAll(/(?:^|\s)(--[a-z][a-z0-9-]*)/g)].map(match => match[1]);
  return [...new Set([...builtin, ...options.map(option => `--${option.name}`)])].filter(name => name.startsWith(prefix)).sort();
}

/** Read redirected stdin without allowing an unbounded automation payload. */
export async function readPipedStdin(
  stream: NodeJS.ReadableStream = process.stdin,
  maxBytes = 2 * 1024 * 1024,
): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    bytes += buffer.length;
    if (bytes > maxBytes) throw new Error(`Piped input exceeds the ${maxBytes} byte limit.`);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, bytes).toString('utf8').trim() || undefined;
}
