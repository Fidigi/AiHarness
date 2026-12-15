import { createHash } from 'node:crypto';
import path from 'node:path';
import type { CliArguments } from '../cli/args.js';
import type { ExtensionInteractionRequest } from '@ai-harness/core';

export function takeTerminalResumeToken(env: NodeJS.ProcessEnv): string | undefined {
  const token = env.OSC7577_TOKEN;
  delete env.OSC7577_TOKEN;
  return token && token.length <= 2048 ? token : undefined;
}

export function directProgramTerminal(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.TERM && !/^(?:dumb$|tmux|screen)/iu.test(env.TERM)
    && !env.TMUX && !env.STY && !env.ZELLIJ && !env.SSH_CONNECTION && !env.SSH_TTY && !env.SSH_CLIENT);
}

/** Never serialize an environment, credential, prompt or extension-contributed option. */
export function terminalResumeFlags(args: CliArguments, offline: boolean, env: NodeJS.ProcessEnv): string[] | undefined {
  if (args.noSession || args.apiKey || args.projectTrust === true || args.systemPrompt || args.appendSystemPrompts?.length
    || Object.keys(args.extensionOptions).length || env.NODE_OPTIONS || env.NODE_PATH || env.LD_PRELOAD || env.DYLD_INSERT_LIBRARIES) return undefined;
  const captured = new Set(['AI_HARNESS_AGENT_DIR', 'AI_HARNESS_SESSIONS_DIR', 'AI_HARNESS_OFFLINE',
    'AI_HARNESS_PROGRAM_RESUME', 'AI_HARNESS_PROGRAM_STATUS']);
  if (Object.entries(env).some(([key, value]) => key.startsWith('AI_HARNESS_') && value && !captured.has(key))) return undefined;
  const flags: string[] = [];
  for (const [enabled, option] of [
    [offline, '--offline'], [args.projectTrust === false, '--no-approve'], [args.noExtensions, '--no-extensions'],
    [args.noMcp, '--no-mcp'], [args.noSkills, '--no-skills'], [args.noPromptTemplates, '--no-prompt-templates'],
    [args.noThemes, '--no-themes'], [args.noContextFiles, '--no-context-files'], [args.noTools, '--no-tools'],
    [args.noBuiltinTools, '--no-builtin-tools'],
  ] as const) if (enabled) flags.push(option);
  for (const [option, values] of [
    ['--tools', [args.tools?.join(',')]], ['--exclude-tools', [args.excludeTools?.join(',')]],
    ['--models', [args.models?.join(',')]], ['--provider', [args.provider]], ['--model', [args.model]],
    ['--thinking', [args.thinking]], ['--tui-mode', [args.tuiMode]], ['--theme', [args.theme]],
    ['--extension', args.extensions], ['--skill', args.skills], ['--prompt-template', args.promptTemplates],
    ['--theme-source', args.themeSources ?? []],
  ] as const) for (const value of values) if (value) {
    if (value.startsWith('-')) flags.push(`${option}=${value}`);
    else flags.push(option, value);
  }
  return flags;
}

export class TerminalProgramResume {
  #reported?: string;
  constructor(private readonly token: string, private readonly write: (sequence: string) => unknown) {}

  update(argv?: readonly string[], cwd?: string): void {
    if (!argv || !cwd || !path.isAbsolute(cwd) || argv.length > 64
      || [cwd, ...argv].some(text => /[\p{Cc}\p{Surrogate}]/u.test(text))) {
      this.clear(); return;
    }
    const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64');
    const payload = `argv=${argv.map(encode).join(',')}:cwd=${encode(cwd)}`;
    if (payload === this.#reported) return;
    const sequence = this.frame(payload);
    if (Buffer.byteLength(sequence) > 2048) { this.clear(); return; }
    this.#reported = payload;
    this.write(sequence);
  }

  clear(): void {
    if (this.#reported === undefined) return;
    this.#reported = undefined;
    this.write(this.frame('clear=1'));
  }

  private frame(payload: string): string {
    const body = `pid=${process.pid}:time=${Math.floor(Date.now() / 1000)}:${payload}`;
    // OSC 7577 uses SHA-256 with the terminal token last, not HMAC.
    const mac = createHash('sha256').update(`${body}:${this.token}`).digest('hex');
    return `\x1b]7577;${body}:mac=${mac}\x1b\\`;
  }
}

type BlockedKind = NonNullable<ExtensionInteractionRequest['blockedKind']>;

/** Opt-in root state only, without titles, prompts, outcomes or other guest content. */
export class TerminalDialogStatus {
  private reported?: string;
  constructor(private readonly write: (sequence: string) => unknown) {}

  update(kind?: BlockedKind): void {
    const state = kind ? `state=blocked:app=ai-harness:kind=${kind}` : 'state=idle:app=ai-harness';
    if (state === this.reported) return;
    this.reported = state;
    this.write(`\x1b]7501;${state}\x1b\\`);
  }

  clear(): void {
    if (this.reported === undefined) return;
    this.reported = undefined;
    this.write('\x1b]7501;state=clear\x1b\\');
  }
}
