// ============================================================
// Terminal UI - Enhanced TUI Component with Streaming Support
// Features: scrollable transcript, character-by-character streaming,
// fullscreen/regular mode toggle, markdown-like rendering
// ============================================================

import chalk from 'chalk';
import { randomInt } from 'node:crypto';
import type { RasterPreview } from '@ai-harness/core';
import type { Interface, Key } from 'readline';
import { ThemeManager, type TerminalTheme } from './theme-manager.js';
import { statusLines, type TerminalStatus } from './status.js';
import { clipTerminalText, TerminalTextFilter, terminalText, wrapTerminalText } from './terminal-text.js';
import { terminalLink } from './terminal-presentation.js';
import { graphicsSequence, sizePreview, type TerminalImageOptions } from './terminal-graphics.js';
import type { TerminalLayoutSettings } from './terminal-settings.js';
import { MermaidStream, TerminalMermaid, type MermaidMode } from './terminal-mermaid.js';

interface TerminalTextRedactor {
  push(chunk: string): string;
  flush(): string;
}

export interface TerminalOptions {
  title?: string;
  wsl?: boolean;
  /** Hide the initial status snapshot until the first submitted nonempty input. */
  startupDetails?: boolean;
  theme?: 'dark' | 'light' | TerminalTheme;
  redactText?: (value: string) => string;
  createTextRedactor?: () => TerminalTextRedactor;
  terminalLinks?: () => boolean;
  terminalImage?: () => TerminalImageOptions | undefined;
  layoutSettings?: () => TerminalLayoutSettings;
}

export interface TranscriptEntry {
  type: 'user' | 'assistant' | 'system' | 'command';
  content: string;
  timestamp: Date;
  display?:Readonly<{text:string;revision:number}>;
  /** Passive host-owned frame; never included in the transcript export. */
  hiddenThinking?: () => string | undefined;
  toolResult?: string;
}

export interface ShellCommandSummary {
  status: 'completed' | 'failed' | 'cancelled';
  exitCode?: number;
  truncated: boolean;
  fullOutputPath?: string;
  fullOutputError?: string;
}

export interface ShellCommandWriter {
  write(chunk: string): void;
  finish(summary: ShellCommandSummary): void;
}

const MAX_TERMINAL_TEXT_BYTES = 1024 * 1024;
const MAX_TRANSCRIPT_BYTES = 16 * 1024 * 1024;
const TRANSCRIPT_PAGE_ENTRIES = 20;

/** Manages terminal output with scrollable transcript and streaming support */
export class TerminalUI {
  private options: { title: string; theme: 'dark' | 'light' | TerminalTheme; startupDetails: boolean };
  private startup = true;

  protected get title(): string { return this.options.title; }
  protected get statusVisible(): boolean { return !this.startup || this.options.startupDetails; }

  /** Startup preferences do not hide subsequent live conversation status. */
  finishStartup(): void {
    if (!this.startup) return;
    this.startup = false;
    this.onStatusChanged();
  }
  protected theme: TerminalTheme;
  protected isStreaming = false;
  private readonly redact: (value: string) => string;
  private readonly createTextRedactor?: () => TerminalTextRedactor;
  private readonly terminalLinks?: () => boolean;
  protected readonly terminalImage?: () => TerminalImageOptions | undefined;
  protected readonly layoutSettings?: () => TerminalLayoutSettings;
  protected readonly mermaid = new TerminalMermaid();
  protected mermaidMode(): MermaidMode { return this.layoutSettings ? this.layoutSettings().markdown?.mermaid ?? 'streaming' : 'off'; }

  async projectMermaid(text: string, signal?: AbortSignal): Promise<string> {
    if (this.mermaidMode() === 'off') return text;
    return this.mermaid.project(this.safeText(text), Math.max(1, (process.stdout.columns ?? 80) - 4), signal, true);
  }
  // Konsole parses Kitty IDs as signed 32-bit integers. Zero is not an owned placement.
  protected nextImageId(): number { return randomInt(1, 2 ** 31); }
  protected terminalStatus?: TerminalStatus;

  /** Composition owns snapshots; rendering never reads journals or contacts providers. */
  setStatus(status: TerminalStatus): void {
    this.terminalStatus = structuredClone(status);
    this.onStatusChanged();
  }

  protected onStatusChanged(): void { /* Regular output is printed at prompt boundaries. */ }

  protected editorStatus(): string {
    return this.isMultiLineMode ? `multiline (${this.multiLineBuffer.length} lines)`
      : this.isStreaming ? 'ready · Enter steer · Alt+Enter follow-up' : 'ready · Enter send · /edit multiline';
  }

  /** Call before restoring readline's prompt, never in the middle of a stream. */
  displayStatus(): void {
    if (!this.statusVisible || !this.terminalStatus || this.isStreaming) return;
    const width = Math.max(1, process.stdout.columns ?? 80);
    for (const line of statusLines(this.terminalStatus, this.editorStatus(), width)) {
      console.log(chalk.hex(this.theme.colors.muted)(this.safeText(line)));
    }
  }
  
  // Transcript for session conversations (scrollable)
  private transcript: TranscriptEntry[] = [];
  private transcriptBytes = 0;
  private displayRevision?:()=>number;
  setDisplayRevisionSource(read:()=>number):void{this.displayRevision=read;}
  private toolOutputView?: () => boolean | undefined;
  setToolOutputView(read?: () => boolean | undefined): void { this.toolOutputView = read; }
  toolOutputCollapsed(): boolean { return this.toolOutputView?.() === false; }
  protected displayText(entry:Pick<TranscriptEntry,'content'|'display'|'hiddenThinking'|'toolResult'>):string {
    const text = entry.display && entry.display.revision === this.displayRevision?.() ? entry.display.text : entry.content;
    if (entry.toolResult !== undefined && this.toolOutputCollapsed()) {
      return `${entry.toolResult ? `[${entry.toolResult}] ` : ''}[Tool output collapsed]`;
    }
    const label = this.layoutSettings?.().hideThinkingBlock ? undefined : entry.hiddenThinking?.();
    return label ? `${this.safeText(label)}${text ? `\n${text}` : ''}` : text;
  }
  protected entryBytes(entry:Pick<TranscriptEntry,'content'|'display'|'toolResult'>):number{return Buffer.byteLength(entry.content)+Buffer.byteLength(entry.display?.text??'')+Buffer.byteLength(entry.toolResult??'');}
  protected ownTranscriptEntry(entry:Omit<TranscriptEntry,'timestamp'>):Omit<TranscriptEntry,'timestamp'>{
    const display=entry.display&&Number.isSafeInteger(entry.display.revision)&&entry.display.revision>=0?Object.freeze({text:this.safeText(entry.display.text),revision:entry.display.revision}):undefined;
    return {type:entry.type,content:this.safeText(entry.content),...(display?{display}:{}),
      ...(entry.toolResult !== undefined ? {toolResult:this.safeText(entry.toolResult).slice(0, 256)} : {}),
      ...(entry.type === 'assistant' && entry.hiddenThinking ? {hiddenThinking:entry.hiddenThinking} : {})};
  }
  private readonly maxTranscriptEntries = 500;
  private scrollPosition = 0;
  private isScrolling = false;

  // Multi-line editor state
  protected isMultiLineMode = false;
  protected multiLineBuffer: string[] = [];
  protected readonly maxMultiLineLines = 100;

  protected readonly wsl: boolean;
  constructor(options: TerminalOptions = {}) {
    this.wsl = options.wsl === true;
    this.redact = options.redactText ?? (value => value);
    this.createTextRedactor = options.createTextRedactor;
    this.terminalLinks = options.terminalLinks;
    this.terminalImage = options.terminalImage;
    this.layoutSettings = options.layoutSettings;
    const mode = typeof options.theme === 'string' ? options.theme : options.theme?.mode || 'dark';
    this.theme = typeof options.theme === 'object'
      ? options.theme
      : ThemeManager.builtins().find(theme => theme.mode === mode)!;
    this.options = {
      title: options.title || 'AiHarness',
      theme: options.theme || this.theme,
      startupDetails: options.startupDetails !== false,
    };
  }

  /** Replace the active palette without rebuilding the runtime. */
  setTheme(theme: TerminalTheme): void {
    this.theme = theme;
    this.options.theme = theme;
    this.onThemeChanged();
  }

  protected onThemeChanged(): void {
    // Regular terminals apply colors on their next write.
  }

  protected safeText(value: string, allowSgr = false): string {
    const safe = terminalText(this.redact(value), allowSgr);
    return Buffer.byteLength(safe) <= MAX_TERMINAL_TEXT_BYTES
      ? safe
      : '[REDACTED: terminal output exceeded safe limit]';
  }

  protected createSafeTextRedactor(): TerminalTextRedactor {
    const redactor = this.createTextRedactor?.() ?? {
      push: (chunk: string) => this.redact(chunk),
      flush: () => '',
    };
    const filter = new TerminalTextFilter();
    const bounded = (value: string): string => Buffer.byteLength(value) <= MAX_TERMINAL_TEXT_BYTES
      ? filter.push(value) : '[REDACTED: terminal output exceeded safe limit]';
    return { push: chunk => bounded(redactor.push(chunk)), flush: () => bounded(redactor.flush()) };
  }

  /** Display welcome screen */
  welcome(): void {
    console.clear();
    const accent = chalk.bold.hex(this.theme.colors.accent);
    const dim = chalk.hex(this.theme.colors.muted);

    const width = Math.max(1, process.stdout.columns ?? 80);
    for (const line of wrapTerminalText(this.safeText(this.options.title), width)) console.log(accent(line));
    this.displayStatus();
    console.log();
    for (const hint of [
      '  Type /help for available commands',
      '  Providers: mock, openai, anthropic, google, local, azure, vertex, bedrock',
      '  Tip: Use Escape or Ctrl+C to interrupt active work',
    ]) for (const line of wrapTerminalText(hint, width)) console.log(dim(line));
    console.log();
  }

  /** Display user message */
  displayUserMessage(content: string): void {
    // Clear any streaming output first
    if (this.isStreaming) {
      this.clearCurrentLine();
      process.stdout.write('\n');
    }

    const prompt = chalk.bold.hex(this.theme.colors.userMessageText)('you> ');
    console.log(this.padOutput(prompt + this.safeText(content)));
  }

  /** Display assistant response (non-streaming, for /command output) */
  displayAssistantMessage(content: string): void {
    if (this.isStreaming) {
      this.clearCurrentLine();
      process.stdout.write('\n');
    }

    const border = chalk.hex(this.theme.colors.borderMuted);
    const body = chalk.hex(this.theme.colors.text);
    console.log(this.padOutput(border('┌─ Assistant')));
    // Render Markdown before formatting the assistant frame.
    const lines = this.renderMarkdown(this.safeText(content)).split('\n');
    for (const line of lines) console.log(this.padOutput(border('│ ') + body(line)));
    console.log(this.padOutput(border('└──────────────')));
    console.log();
  }

  /** Display streaming response character by character */
  async displayStreamingResponse(
    _onChunk: (chunk: string) => void,
    onComplete?: () => void,
    onError?: (error: Error) => void,
  ): Promise<void> {
    this.isStreaming = true;

    // Print header
    process.stdout.write(chalk.hex(this.theme.colors.borderMuted)('┌─ Assistant\n│ '));

    try {
      await new Promise<void>((resolve, reject) => {
        const streamPromise = (async () => {
          // The caller drives the streaming via onChunk callback
          resolve();
        })();

        streamPromise.then(resolve).catch(reject);
      });

      process.stdout.write('\n');
      console.log(chalk.hex(this.theme.colors.borderMuted)('└──────────────'));
      onComplete?.();
    } catch (error) {
      onError?.(error instanceof Error ? error : new Error(String(error)));
      throw error;
    } finally {
      this.isStreaming = false;
    }
  }

  /** Start a streaming response and return control for adding chunks */
  startStreaming(workingFrame?: (step?: number) => string | undefined, _animated?: boolean, runSignal?: AbortSignal): {
    write: (text: string) => void | Promise<void>;
    showHiddenThinking: (frame: () => string | undefined) => void;
    finish: () => void | Promise<void>;
    cancel: () => void;
  } {
    this.isStreaming = true;
    const border = chalk.hex(this.theme.colors.borderMuted);
    const redactor = this.createSafeTextRedactor();
    const label = workingFrame?.();
    const mode = this.mermaidMode(), lifetime = new AbortController();
    const signal = runSignal ? AbortSignal.any([runSignal, lifetime.signal]) : lifetime.signal;
    const stream = this.layoutSettings ? new MermaidStream(mode, this.mermaid, () => Math.max(1, (process.stdout.columns ?? 80) - 4), signal, () => this.codeIndent()) : undefined;
    process.stdout.write(this.padOutput(border(`┌─ Assistant${label ? ` · ${this.safeText(label)}` : ''}\n│ `)));
    const write = (text: string): void => {
      if (!text) return;
      if (text.includes('\n')) {
        const parts = text.split('\n');
        for (let i = 0; i < parts.length; i++) {
          process.stdout.write(parts[i]);
          if (i < parts.length - 1) process.stdout.write('\n' + this.padOutput(border('│ ')));
        }
      } else process.stdout.write(text);
    };

    let tail = '';
    const present = (text: string, done = false): void => {
      let value = tail + text;
      tail = '';
      if (!done && this.terminalLinks?.()) {
        const candidate = value.lastIndexOf('[');
        if (candidate >= 0 && value.length - candidate <= 2304 && !/[\n)]/u.test(value.slice(candidate))) {
          tail = value.slice(candidate); value = value.slice(0, candidate);
        }
      }
      write(this.presentLinks(value));
    };
    const project = (value: string, done = false): void | Promise<void> => {
      if (!stream) { if (!signal.aborted) present(value, done); return; }
      return stream.feed(value, done).then(next => { if (!signal.aborted) present(next, done); });
    };
    const settle = (): void => {
      if (signal.aborted) return;
      console.log('\n' + border('└──────────────'));
      this.isStreaming = false;
      lifetime.abort();
    };
    return {
      write: (text: string) => project(redactor.push(text)),
      showHiddenThinking: frame => {
        const label = this.isStreaming && !this.layoutSettings?.().hideThinkingBlock && frame();
        if (label) present(`\n${this.safeText(label)}\n`);
      },
      finish: (): void | Promise<void> => {
        const projected = project(redactor.flush(), true);
        if (projected) return projected.then(settle);
        settle();
      },
      cancel: () => {
        lifetime.abort();
        present((stream?.cancel() ?? '') + redactor.flush(), true);
        console.log(chalk.hex(this.theme.colors.warning)('[Interrupted]'));
        this.isStreaming = false;
      },
    };
  }

  /** Physical tool-result presentation; never included in the model or transcript data. */
  displayToolImage(image?: RasterPreview, current = () => true): void {
    if (!current()) return;
    const options = this.terminalImage?.();
    const placement = image && options && sizePreview(image, (process.stdout.columns ?? 80) - 1, Math.min(16, (process.stdout.rows ?? 24) - 2), options.cells);
    this.writeOutput('[Image d’outil]');
    if (image && options && placement) process.stdout.write(`${graphicsSequence(options.protocol, image, placement, this.nextImageId())}\n`);
  }

  protected padOutput(text: string): string {
    const pad = this.layoutSettings && (this.layoutSettings().outputPad ?? 1);
    return pad === 1 ? text.replace(/^(?=.)/gm, ' ') : text;
  }

  protected codeIndent(): string {
    const value = this.layoutSettings?.().markdown?.codeBlockIndent ?? (this.layoutSettings ? '  ' : '');
    return this.safeText(value).replace(/[\n\t]/gu, ' ').slice(0, 128);
  }

  protected indentCodeFences(text: string): string {
    const indent = this.codeIndent();
    if (!indent) return text;
    let fence: string | undefined;
    return text.split('\n').map(line => {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
      if (!fence && marker) { fence = marker[1]; return line; }
      if (fence && marker && marker[1]![0] === fence[0] && marker[1]!.length >= fence.length && marker[2]!.trim() === '') {
        fence = undefined; return line;
      }
      return fence ? indent + line : line;
    }).join('\n');
  }

  /** Write unframed command output. Fullscreen backends override this sink. */
  writeOutput(output: string): void {
    process.stdout.write(`${this.padOutput(this.safeText(output, true))}\n\n`);
  }

  /** Deliberate local-only bypass used solely by `/credential reveal <provider>`. */
  writeExplicitCredentialReveal(output: string): void {
    process.stdout.write(`${output}\n\n`);
  }

  /** Stream a direct `!`/`!!` command without buffering unbounded terminal output. */
  startShellCommand(command: string, excludedFromContext: boolean): ShellCommandWriter {
    const policy = excludedFromContext ? 'excluded from model context' : 'included in model context';
    process.stdout.write(`${chalk.hex(this.theme.colors.bashMode)(`[shell] $ ${this.safeText(command)}`)} ${chalk.hex(this.theme.colors.dim)(`(${policy}) · Ctrl+C to cancel`)}\n`);
    const redactor = this.createSafeTextRedactor();
    let wroteOutput = false;
    let endedWithNewline = true;
    return {
      write: chunk => {
        const safe = redactor.push(chunk);
        if (!safe) return;
        wroteOutput = true;
        endedWithNewline = safe.endsWith('\n');
        process.stdout.write(safe);
      },
      finish: summary => {
        const suffix = redactor.flush();
        if (suffix) {
          wroteOutput = true;
          endedWithNewline = suffix.endsWith('\n');
          process.stdout.write(suffix);
        }
        if (wroteOutput && !endedWithNewline) process.stdout.write('\n');
        if (!wroteOutput) process.stdout.write(chalk.dim('(no output)\n'));
        const status = summary.status === 'cancelled'
          ? 'cancelled'
          : `exit ${summary.exitCode ?? 'unknown'}`;
        process.stdout.write(chalk.dim(`[${status}${summary.truncated ? ' · truncated' : ''}]\n`));
        if (summary.fullOutputError) {
          process.stdout.write(chalk.dim(`[Full output unavailable: ${this.safeText(summary.fullOutputError)}]\n`));
        } else if (summary.fullOutputPath) {
          process.stdout.write(chalk.dim(`[full output: ${this.safeText(summary.fullOutputPath)}]\n`));
        }
        process.stdout.write('\n');
      },
    };
  }

  /** Display command output */
  displayCommand(name: string, output: string, display?:TranscriptEntry['display'], toolResult = false): void {
    if (display || toolResult) this.addTranscriptEntry({type:'command',content:`[${name}]\n${output}`,...(toolResult ? {toolResult:name} : {}),
      ...(display ? {display:{text:`[${name}]\n${display.text}`,revision:display.revision}} : {})});
    if (this.isStreaming) {
      this.clearCurrentLine();
      process.stdout.write('\n');
    }
    console.log(chalk.hex(this.theme.colors.toolTitle)(`[${this.safeText(name)}]`));
    const lines = this.safeText(this.displayText({content:output,display,toolResult:toolResult ? '' : undefined})).split('\n');
    for (const line of lines) {
      console.log(line);
    }
    console.log();
  }

  /** Display error message */
  showError(message: string): void {
    if (this.isStreaming) {
      this.clearCurrentLine();
      process.stdout.write('\n');
    }
    console.error(chalk.hex(this.theme.colors.error)(`[Error] ${this.safeText(message)}`));
    console.log();
  }

  /** Show help menu */
  showHelp(): void {
    const helpText = `
${chalk.bold('Available Commands:')}

${chalk.bold('Conversation and sessions')}
  ${chalk.cyan('/new [title]')}                 Create a conversation
  ${chalk.cyan('/list [search]')}               List or filter conversations
  ${chalk.cyan('/switch <id|number>')}          Switch conversation
  ${chalk.cyan('/name <title>')}                Rename the active conversation
  ${chalk.cyan('/delete <id>')}                 Delete a conversation
  ${chalk.cyan('/clear')}                       Clear the active conversation
  ${chalk.cyan('/session [-a|--all]')}          Show session statistics
  ${chalk.cyan('/search <text>')}               Search the transcript
  ${chalk.cyan('/copy')}                        Copy the last assistant response

${chalk.bold('Providers and context')}
  ${chalk.cyan('/provider [name]')}              List or select a provider
  ${chalk.cyan('/model [list|cycle|name]')}      List or select a model
  ${chalk.cyan('/thinking [level]')}             Set off/minimal/low/medium/high/xhigh/max
  ${chalk.cyan('/login <provider> [--issuer github-copilot|openai-codex] [--method browser]')}  Start an explicit OAuth device flow
  ${chalk.cyan('/compact [instructions]')}       Compact the active conversation
  ${chalk.cyan('/summarize-branch [id] [text]')} Store a branch summary
  ${chalk.cyan('/fork <id> [index] [title]')}    Fork a conversation
  ${chalk.cyan('/clone <id> [title]')}           Clone a conversation
  ${chalk.cyan('/tree')}                         Browse entries in the active session
  ${chalk.cyan('/tree <branch-id>')}             List sessions in a branch

${chalk.bold('Files, resources and sharing')}
  ${chalk.cyan('/export <format> [path]')}        Export json/markdown/jsonl/html
  ${chalk.cyan('/import <path>')}                Import JSON or JSONL sessions
  ${chalk.cyan('/share [hours]')}                Create a temporary share link
  ${chalk.cyan('/bug [description]')}            Prepare a GitHub issue URL
  Privacy: review exports, public shares and diagnostic text for unrecognized secrets.
  ${chalk.cyan('/skills')}                       List discovered skills
  ${chalk.cyan('/skill:<name> [request]')}       Invoke a skill
  ${chalk.cyan('/prompts')}                      List prompt templates
  ${chalk.cyan('/<prompt> [arguments]')}         Expand a prompt template

${chalk.bold('Extensions and application')}
  ${chalk.cyan('/extensions')}                   List loaded extensions
  ${chalk.cyan('/mcp [status|tools|exposure|test]')} Inspect/manage MCP (status is passive)
  MCP: missing exposure = direct; codemode is script-only; deferred needs tool_search.
  Hidden is not model-callable; allowlists, exclusions and read-only checks still apply.
  ${chalk.cyan('/tools')}                        List built-in and extension tools
  ${chalk.cyan('/tool <name> [json]')}           Run a registered tool
  ${chalk.cyan('/trust [status|allow|allow-parent|refuse|forget|list]')} Manage project trust decisions
  ${chalk.cyan('/reload')}                       Reload settings, resources and extensions
  ${chalk.cyan('/settings')}                     Show effective agent settings and sources
  ${chalk.cyan('/config')}                       Show storage configuration
  ${chalk.cyan('/help')}                         Show this help
  ${chalk.cyan('/quit')} or ${chalk.cyan('/exit')}                  Exit AiHarness

${chalk.bold('Input')}
  ${chalk.cyan('/edit')} / ${chalk.cyan('/send')} / ${chalk.cyan('/cancel')}          Multi-line input
  ${chalk.cyan('!<command>')}                    Run a shell command and include its output in context
  ${chalk.cyan('!!<command>')}                   Run a shell command outside model context
  ${chalk.cyan('Enter')}                         Send now, or steer an active response
  ${chalk.cyan('Alt+Enter / Ctrl+Q')}             Queue a follow-up after the active task
  ${chalk.cyan('Alt+Up')}                        Restore queued messages to the editor
  ${chalk.cyan('Alt+J')}                         Insert a newline; Enter submits the whole draft
  ${chalk.cyan('Ctrl+Left/Right / Alt+B/F')}      Move by whitespace-delimited word
  ${chalk.cyan('Alt+Backspace / Alt+D')}          Delete previous/next word
  ${chalk.cyan('Ctrl+Z / Alt+Z')}                ${this.wsl ? 'Undo draft edits · Alt+Q restore queue · Alt+V / Ctrl+V paste clipboard' : 'Undo/redo draft edits (bounded, not submitted messages)'}
  Bracketed paste is inert until Enter (64 KiB maximum); unbracketed input is ordinary typing.
  Native terminal selection only; no application mouse, inline images or custom terminal component protocol.
  Stored unsupported preferences are reported by /settings, not silently applied.
  ${chalk.cyan('Ctrl+G')}                        Open $VISUAL or $EDITOR
  ${chalk.cyan('Escape / Ctrl+C')}               Interrupt; queued messages return to the editor
  ${chalk.cyan('F1 / Alt+K')}                     Browse/filter all keyboard actions; Escape returns

${chalk.bold('Providers:')}
  mock, openai, anthropic, google, local, azure, vertex, bedrock

${chalk.bold('Main environment variables:')}
  ${chalk.dim('OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY')}
  ${chalk.dim('LOCAL_BASE_URL / LLAMA_BASE_URL, AI_HARNESS_AGENT_DIR')}
  ${chalk.dim('AI_HARNESS_SESSIONS_DIR, AI_HARNESS_TUI_MODE, AI_HARNESS_KEYBINDINGS')}
`;
    console.log(helpText);
  }

  /** Display exit message */
  exitMessage(message: string): void {
    console.log(chalk.green(`\n${this.safeText(message)}`));
  }

  /** Clear terminal */
  clear(): void {
    process.stdout.write('\x1Bc');
  }

  /** Get current theme name */
  getThemeName(): string {
    return typeof this.options.theme === 'string' ? this.options.theme : this.options.theme.name;
  }

  /** Check if currently streaming */
  isCurrentlyStreaming(): boolean {
    return this.isStreaming;
  }

  // ===================================================================
  // Transcript Management (for TUI mode)
  // ===================================================================

  /** Add an entry to the transcript buffer */
  addTranscriptEntry(entry: Omit<TranscriptEntry, 'timestamp'>): void {
    const owned=this.ownTranscriptEntry(entry);
    this.transcript.push({ ...owned, timestamp: new Date() });
    if (this.scrollPosition > 0) this.scrollPosition++;
    this.transcriptBytes += this.entryBytes(owned);
    while (this.transcript.length > this.maxTranscriptEntries || this.transcriptBytes > MAX_TRANSCRIPT_BYTES) {
      const removed = this.transcript.shift();
      if (removed) this.transcriptBytes -= this.entryBytes(removed);
    }
    this.scrollPosition = Math.min(this.scrollPosition, Math.max(0, this.transcript.length - TRANSCRIPT_PAGE_ENTRIES));
  }

  /** Display the transcript with scrolling support */
  displayTranscript(sessionId?: string, limit: number = 50): void {
    limit = Number.isSafeInteger(limit) ? Math.max(0, Math.min(500, limit)) : 50;
    const entries = sessionId 
      ? this.transcript.filter(e => e.type !== 'system') // Filter by session if needed
      : this.transcript;

    console.log(chalk.bold('\n📜 Transcript (last ' + Math.min(limit, entries.length) + ' entries):'));
    console.log('─'.repeat(60));

    const displayEntries = entries.slice(-limit);
    
    for (const entry of displayEntries) {
      const time = new Date(entry.timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      
      const content=this.displayText(entry);
      switch (entry.type) {
        case 'user':
          console.log(`${chalk.green(`[${time}]`)} ${chalk.bold.green('You')}: ${content.slice(0, 80)}`);
          break;
        case 'assistant':
          console.log(`${chalk.blue(`[${time}]`)} ${chalk.bold.blue('AI')}: ${content.slice(0, 80)}`);
          break;
        case 'command':
          console.log(`${chalk.yellow(`[${time}]`)} ${chalk.dim(content)}`);
          break;
      }
    }

    if (entries.length > limit) {
      console.log(chalk.dim(`... and ${entries.length - limit} more entries`));
    }
  }

  /** Toggle scroll mode for transcript navigation */
  toggleScrollMode(): void {
    this.isScrolling = !this.isScrolling;
    if (this.isScrolling) {
      console.log(chalk.yellow('📜 Scroll mode enabled. Use ↑/↓ to navigate, q to exit.'));
    } else {
      console.log(chalk.green('✓ Scroll mode disabled')); // Fixed: removed extra space
    }
  }

  /** Replay an older bounded page; do not mutate the live stream or editor. */
  scrollUp(lines: number = 1): void {
    const step = Number.isSafeInteger(lines) ? Math.max(0, Math.min(500, lines)) : 1;
    this.scrollPosition = Math.min(Math.max(0, this.transcript.length - TRANSCRIPT_PAGE_ENTRIES), this.scrollPosition + step);
    this.displayTranscriptPage();
  }

  /** Replay a newer page, stopping at the newest buffered entries. */
  scrollDown(lines: number = 1): void {
    const step = Number.isSafeInteger(lines) ? Math.max(0, Math.min(500, lines)) : 1;
    this.scrollPosition = Math.max(0, this.scrollPosition - step);
    this.displayTranscriptPage();
  }

  private displayTranscriptPage(): void {
    if (!this.transcript.length) return;
    const columns = process.stdout.columns ?? 80;
    const width = Number.isFinite(columns) ? Math.max(1, Math.min(300, Math.floor(columns))) : 80;
    const end = this.transcript.length - this.scrollPosition;
    const start = Math.max(0, end - TRANSCRIPT_PAGE_ENTRIES);
    const labels: Record<TranscriptEntry['type'], string> = { user: 'You', assistant: 'AI', system: 'System', command: 'Command' };
    console.log(chalk.hex(this.theme.colors.muted)(clipTerminalText(`Transcript entries ${start + 1}-${end}/${this.transcript.length} (buffered preview)`, width)));
    for (const entry of this.transcript.slice(start, end)) {
      // Redact complete stored text before limiting preview work, including secrets
      // learned after admission. Each entry occupies at most one bounded cell row.
      const preview = this.safeText(this.displayText(entry)).slice(0, 4096).replace(/\s+/gu, ' ');
      console.log(clipTerminalText(`${labels[entry.type]}: ${preview}`, width));
    }
  }

  /** Get transcript statistics */
  getTranscriptStats(): { totalMessages: number; userCount: number; assistantCount: number } {
    const stats = this.transcript.reduce((acc, entry) => {
      if (entry.type === 'user') acc.userCount++;
      else if (entry.type === 'assistant') acc.assistantCount++;
      return acc;
    }, { totalMessages: 0, userCount: 0, assistantCount: 0 });
    
    stats.totalMessages = this.transcript.length;
    return stats;
  }

  // ===================================================================
  // Readline Integration (for TUI mode)
  // ===================================================================

  /** Set the readline instance for keyboard handling */
  setReadline(_rl: Interface): void {
    // Kept as a compatibility hook for future fullscreen TUI integration.
  }

  /** Handle keypress events in TUI mode */
  handleKeypress(key: Key, _input?: string): boolean {
    // Ctrl+C - interrupt or exit
    if (key.ctrl && key.name === 'c') {
      if (this.isStreaming) {
        process.stdout.write('\n');
        console.log(chalk.hex(this.theme.colors.warning)('[Interrupted]'));
        return true; // Handled
      }
      // Not streaming, let it pass through for readline's default behavior
    }
    
    // Alt+Up/Down - scroll transcript (TUI mode)
    if (key.meta) {
      switch (key.name) {
        case 'up':
          this.scrollUp();
          return true;
        case 'down':
          this.scrollDown();
          return true;
      }
    }
    
    // Ctrl+L - clear screen
    if (key.ctrl && key.name === 'l') {
      this.clear();
      return true;
    }
    
    // Escape from scroll mode
    if (!this.isStreaming && key.name === 'escape' && this.isScrolling) {
      this.toggleScrollMode();
      return true;
    }
    
    return false; // Not handled, let readline process it
  }

  // ===================================================================
  // Transcript Search
  // ===================================================================

  /** Search through the transcript buffer for a query string */
  searchTranscript(query: string, maxResults: number = 20): { matches: TranscriptEntry[]; totalMatches: number } {
    if (!query || Buffer.byteLength(query) > 4_096 || !query.trim()) {
      return { matches: [], totalMatches: 0 };
    }

    const normalizedQuery = query.toLowerCase().trim();
    const results: TranscriptEntry[] = [];

    for (const entry of this.transcript) {
      // Skip non-conversation entries for search
      if (entry.type !== 'user' && entry.type !== 'assistant') continue;
      
      if (entry.content.toLowerCase().includes(normalizedQuery)) {
        results.push(entry);
        if (results.length >= maxResults) break;
      }
    }

    return { matches: results, totalMatches: results.length };
  }

  /** Display search results in the transcript */
  displaySearchResults(query: string): void {
    const result = this.searchTranscript(query);

    const safeQuery = this.safeText(query);
    if (result.matches.length === 0) {
      console.log(chalk.yellow(`No matches found for "${chalk.cyan(safeQuery)}"`));
      return;
    }

    // Check if we truncated results
    const actualTotal = this.transcript.filter(e => 
      (e.type === 'user' || e.type === 'assistant') && 
      e.content.toLowerCase().includes(query.toLowerCase())
    ).length;

    console.log(chalk.bold(`\n🔍 Search results for "${chalk.cyan(safeQuery)}": ${result.matches.length} match(es)`));
    if (actualTotal > result.matches.length) {
      console.log(chalk.dim(`   (showing first ${result.matches.length} of ${actualTotal})`));
    }
    console.log('─'.repeat(60));

    for (const entry of result.matches) {
      const time = new Date(entry.timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      
      // Highlight the matching text
      const content = this.highlightMatch(entry.content, query);
      
      switch (entry.type) {
        case 'user':
          console.log(`${chalk.green(`[${time}]`)} ${chalk.bold.green('You')}:\n  ${content}\n`);
          break;
        case 'assistant':
          console.log(`${chalk.blue(`[${time}]`)} ${chalk.bold.blue('AI')}:\n  ${content}\n`);
          break;
      }
    }

    // Show navigation hint
    if (result.matches.length > 1) {
      console.log(chalk.dim('Tip: Use ↑/↓ to navigate between results, q to exit search mode.'));
    }
  }

  /** Highlight matching text within a string */
  private highlightMatch(content: string, query: string): string {
    if (!query) return content;
    
    const normalizedQuery = query.toLowerCase();
    const lowerContent = content.toLowerCase();
    let result = '';
    let lastIndex = 0;

    // Find all occurrences of the query in the content (limit to first few for readability)
    let searchFrom = 0;
    let matchCount = 0;
    const maxHighlight = 3; // Only highlight up to 3 matches per entry

    while ((searchFrom = lowerContent.indexOf(normalizedQuery, searchFrom)) !== -1 && matchCount < maxHighlight) {
      result += content.slice(lastIndex, searchFrom);
      
      // Highlight the matching portion (truncate if too long)
      const matchEnd = searchFrom + query.length;
      const displayMatch = content.slice(searchFrom, matchEnd);
      if (displayMatch.length > 100) {
        result += chalk.bgYellow.black(displayMatch.slice(0, 50) + '...');
      } else {
        result += chalk.bgYellow.black(displayMatch);
      }
      
      lastIndex = matchEnd;
      searchFrom = matchEnd;
      matchCount++;
    }

    // Add the rest of the content (truncated if too long)
    const remaining = content.slice(lastIndex);
    if (remaining.length > 200) {
      result += '...' + chalk.dim(remaining.slice(-150));
    } else {
      result += remaining;
    }

    return result;
  }

  /** Get transcript as markdown for export */
  getTranscriptMarkdown(): string {
    let md = '# AiHarness Conversation Transcript\n\n';
    
    for (const entry of this.transcript) {
      const time = new Date(entry.timestamp).toLocaleString('fr-FR');
      
      switch (entry.type) {
        case 'user':
          md += `## 👤 You (${time})\n\n${entry.content}\n\n---\n\n`;
          break;
        case 'assistant':
          md += `## 🤖 Assistant (${time})\n\n${entry.content}\n\n---\n\n`;
          break;
      }
    }
    
    return md;
  }

  // ===================================================================
  // Multi-line Editor Support
  // ===================================================================

  isMultiLineModeActive(): boolean {
    return this.isMultiLineMode;
  }

  /** Enter line-oriented multi-line mode. `/send` submits and `/cancel` aborts. */
  startMultiLineEditor(): void {
    this.isMultiLineMode = true;
    this.multiLineBuffer = [];
    console.log(chalk.yellow('\n📝 Multi-line edit mode'));
    console.log(chalk.dim('   Enter one line at a time. Use /send to submit or /cancel to abort.'));
  }

  addMultiLineBuffer(line: string): void {
    if (!this.isMultiLineMode) return;
    this.multiLineBuffer.push(line);

    if (this.multiLineBuffer.length > this.maxMultiLineLines) {
      this.multiLineBuffer.shift();
    }
  }

  /** Submit the buffer and always leave editor mode. */
  getMultiLineContent(): string | null {
    if (!this.isMultiLineMode) return null;
    const content = this.multiLineBuffer.join('\n');
    this.exitMultiLineEditor();
    return content || null;
  }

  cancelMultiLineEditor(): void {
    if (this.isMultiLineMode) console.log(chalk.yellow('\n[Multi-line edit cancelled]'));
    this.exitMultiLineEditor();
  }

  protected exitMultiLineEditor(): void {
    this.isMultiLineMode = false;
    this.multiLineBuffer = [];
  }

  // ===================================================================
  // Markdown Rendering
  // ===================================================================

  /** Render common Markdown constructs to ANSI-styled terminal text. */
  protected presentLinks(text: string): string {
    if (!this.terminalLinks?.()) return text;
    return text.replace(/(\[[^\]\r\n]{1,256}\]\()([^()\s]{1,2048})(\))/gu,
      (match, open: string, url: string, close: string) => {
        const clickable = terminalLink(url, url);
        return clickable ? `${open}${clickable}${close}` : match;
      });
  }

  renderMarkdown(text: string): string {
    if (!text) return '';

    const protectedBlocks: string[] = [];
    const protect = (value: string): string => {
      const index = protectedBlocks.push(value) - 1;
      return `\u0001P${index}\u0002`;
    };

    const indent = this.codeIndent();
    let result = this.safeText(text).replace(/```(?:([\w+#-]+))?\s*\n?([\s\S]*?)```/g, (_, lang: string | undefined, code: string) => {
      const body = chalk.hex(this.theme.colors.mdCodeBlock)(code.replace(/\n$/, '').split('\n').map(line => indent + line).join('\n'));
      const label = chalk.bgHex(this.theme.colors.customMessageBg)
        .hex(this.theme.colors.customMessageLabel)(` ${lang ?? 'code'} `);
      return protect(`${label}\n${body}`);
    });

    result = result.replace(/`([^`\n]+)`/g, (_, code: string) =>
      protect(chalk.bgHex(this.theme.colors.selectedBg).hex(this.theme.colors.mdCode)(code)),
    );
    result = result.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, url: string) =>
      protect(`${(this.terminalLinks?.() && terminalLink(chalk.underline.hex(this.theme.colors.mdLink)(label), url))
        || chalk.underline.hex(this.theme.colors.mdLink)(label)} (${chalk.hex(this.theme.colors.mdLinkUrl)(url)})`),
    );

    result = result.replace(/^#{1,6}\s+(.+)$/gm, (_, heading: string) =>
      chalk.bold.hex(this.theme.colors.mdHeading)(heading),
    );
    result = result.replace(/\*\*(.+?)\*\*/g, (_, value: string) => chalk.bold(value));
    result = result.replace(/__(.+?)__/g, (_, value: string) => chalk.bold(value));
    result = result.replace(/~~(.+?)~~/g, (_, value: string) => chalk.dim(chalk.strikethrough(value)));
    result = result.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*/g, (_, value: string) => chalk.italic(value));
    result = result.replace(/(?<!_)_(?!_)(.+?)_(?!_)/g, (_, value: string) => chalk.italic(value));
    result = result.replace(/^(\s*)[-*]\s+(.+)$/gm, (_, indent: string, value: string) =>
      `${indent}${chalk.hex(this.theme.colors.mdListBullet)('•')} ${value}`,
    );
    result = result.replace(/^(\s*)(\d+)\.\s+(.+)$/gm, (_, indent: string, number: string, value: string) =>
      `${indent}${chalk.hex(this.theme.colors.mdListBullet)(`${number}.`)} ${value}`,
    );
    result = result.replace(/^>\s?(.*)$/gm, (_, value: string) =>
      chalk.hex(this.theme.colors.mdQuoteBorder)('│ ') + chalk.hex(this.theme.colors.mdQuote)(value),
    );
    result = result.replace(/^\s*(-{3,}|\*{3,})\s*$/gm, () =>
      chalk.hex(this.theme.colors.mdHr)('─'.repeat(60)),
    );

    return result.replace(/\u0001P(\d+)\u0002/g, (_, index: string) => protectedBlocks[Number(index)] ?? '');
  }

  // Private helpers
  private clearCurrentLine(): void {
    process.stdout.write('\r\x1b[K');
  }
}
