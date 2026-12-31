import {
  parseShellCommandInput,
  ShellCommandRuntime,
  type SessionManager,
  type ShellCommandEvent,
  type ShellCommandRuntimeOptions,
} from '@ai-harness/core';
import type { TerminalUI } from '../tui/terminal-ui.js';

export interface InteractiveShellContext {
  getSessionId(): string;
  getCwd(): string;
  isTrusted(cwd: string): boolean | Promise<boolean>;
  reportError(message: string): void;
  redactText?(value: string): string;
}

/** Interactive adapter around Core's CLI/Web shell runtime. */
export class InteractiveShellController {
  private readonly runtime: ShellCommandRuntime;
  private activeCommandId?: string;
  private readonly displayBytes: number;

  constructor(
    sessions: SessionManager,
    private readonly terminal: TerminalUI,
    private readonly context: InteractiveShellContext,
    runtimeOptions: ShellCommandRuntimeOptions = {},
  ) {
    this.displayBytes = runtimeOptions.maxOutputBytes ?? 50 * 1024;
    this.runtime = new ShellCommandRuntime(sessions, {
      maxOutputBytes: this.displayBytes,
      outputTruncation: 'tail',
      retainFullOutput: true,
      ...runtimeOptions,
    });
  }

  /** Return false when input is not shell syntax, otherwise consume it. */
  async handle(input: string): Promise<boolean> {
    const parsed = parseShellCommandInput(input);
    if (!parsed) return false;
    if (!parsed.command) {
      this.context.reportError('Saisissez une commande après ! ou !!.');
      return true;
    }
    if (this.activeCommandId) {
      this.context.reportError('Une commande shell est déjà en cours.');
      return true;
    }

    const cwd = this.context.getCwd();
    if (!await this.context.isTrusted(cwd)) {
      this.context.reportError("Approuvez le workspace actif avec /trust allow avant d'exécuter une commande.");
      return true;
    }

    const writer = this.terminal.startShellCommand(
      this.context.redactText?.(parsed.command) ?? parsed.command,
      parsed.excludedFromContext,
    );
    // The event stream is capped at the head. Reserve part of that same display
    // budget for the final redacted tail, even when no complete log can be saved.
    const reserve = Math.min(4096, Math.floor(this.displayBytes / 2));
    let remaining = this.displayBytes - reserve, deferred = '';
    const onEvent = (event: ShellCommandEvent): void => {
      if (event.type !== 'output' || typeof event.data.chunk !== 'string') return;
      const bytes = Buffer.from(event.data.chunk);
      let end = Math.min(remaining, bytes.length);
      while (end && end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
      if (end) writer.write(bytes.toString('utf8', 0, end));
      remaining = end === bytes.length ? remaining - end : 0;
      deferred += bytes.toString('utf8', end);
    };

    try {
      const started = this.runtime.start({
        sessionId: this.context.getSessionId(),
        command: parsed.command,
        cwd,
        excludedFromContext: parsed.excludedFromContext,
      }, onEvent);
      this.activeCommandId = started.id;
      const completed = await this.runtime.wait(started.id);
      if (!completed) throw new Error('La commande shell a disparu avant sa terminaison.');
      if (completed.truncated && reserve) {
        const bytes = Buffer.from(completed.output);
        const gap = reserve > 8 ? '\n[…]\n' : '';
        let start = Math.max(0, bytes.length - reserve + Buffer.byteLength(gap));
        while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
        writer.write(gap + bytes.toString('utf8', start));
      } else if (deferred) writer.write(deferred);
      writer.finish({
        status: completed.status === 'running' ? 'failed' : completed.status,
        exitCode: completed.exitCode,
        truncated: completed.truncated,
        fullOutputPath: completed.fullOutputPath,
        fullOutputError: completed.fullOutputError,
      });
    } catch (error) {
      this.context.reportError(error instanceof Error ? error.message : String(error));
      writer.finish({ status: 'failed', exitCode: 1, truncated: false });
    } finally {
      this.activeCommandId = undefined;
    }
    return true;
  }

  abort(): boolean {
    if (!this.activeCommandId) return false;
    this.runtime.cancel(this.activeCommandId);
    return true;
  }

  async close(): Promise<void> {
    await this.runtime.shutdown();
    this.activeCommandId = undefined;
  }
}
