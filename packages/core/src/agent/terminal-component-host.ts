import { randomUUID } from 'node:crypto';
import { TerminalComponentSession, type TerminalComponentRequester } from '../extensions/terminal-component.js';
import { terminalText } from '../extensions/terminal-component-text.js';
import { assertInteractionCapacity } from './interaction-handle.js';
import type { ExtensionInteractionSnapshot, TerminalComponentSnapshot, TerminalComponentInput } from './events.js';

type Pending = { sessionId: string; frame: TerminalComponentSnapshot; component?: TerminalComponentSession<unknown>;
  scheduled?: NodeJS.Immediate; failed?: boolean };
const error = (code: string, status: number) => Object.assign(new Error(code), { code, status });

/** Explicit Node-side headless host. No factory or component result is put on the wire. */
export class TerminalComponentHost {
  private readonly pending = new Map<string, Pending>();
  private epoch = new AbortController();
  private closed = false;
  constructor(private readonly host: {
    authorize(sessionId: string): Promise<string>;
    others(sessionId: string): ExtensionInteractionSnapshot[];
    publish(sessionId: string, event: { action: 'request'; request: TerminalComponentSnapshot } | { action: 'resolved'; id: string }): void;
    redact(text: string): string;
  }) {}

  snapshots(sessionId: string): TerminalComponentSnapshot[] {
    return [...this.pending.values()].filter(item => item.sessionId === sessionId).map(item => ({ ...item.frame }));
  }

  private capacity(sessionId: string, frame: TerminalComponentSnapshot, replacing?: string): void {
    assertInteractionCapacity<ExtensionInteractionSnapshot | TerminalComponentSnapshot>(
      [...this.host.others(sessionId), ...this.snapshots(sessionId)], frame, replacing);
  }

  bind(sessionId: string, operation?: AbortSignal): TerminalComponentRequester {
    const epoch = this.epoch.signal;
    return async (factory, options) => {
      const signal = AbortSignal.any([epoch, ...(operation ? [operation] : []), ...(options.signal ? [options.signal] : [])]);
      if (this.closed || signal.aborted) return { status: 'cancelled' };
      const cwd = await this.host.authorize(sessionId);
      if (this.closed || signal.aborted) return { status: 'cancelled' };
      if (typeof options.title !== 'string' || !options.title.trim() || Buffer.byteLength(options.title) > 16_384) throw error('INVALID_TERMINAL_COMPONENT_TITLE', 400);
      const title = terminalText(this.host.redact(options.title)).trim();
      if (!title) throw error('INVALID_TERMINAL_COMPONENT_TITLE', 400);
      const item: Pending = { sessionId, frame: { cwd, id: randomUUID(), revision: 0,
        title, output: '', columns: 80, rows: 24, createdAt: new Date().toISOString() } };
      this.capacity(sessionId, item.frame);
      this.pending.set(item.frame.id, item);
      try {
        const component = new TerminalComponentSession(factory, { size: { columns: 80, rows: 24 }, signal,
          onInvalidate: () => this.schedule(item) });
        item.component = component as TerminalComponentSession<unknown>;
        this.host.publish(sessionId, { action: 'request', request: { ...item.frame } });
        const result = await component.result;
        return item.failed ? { status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' } : result;
      } finally { this.remove(item); }
    };
  }

  private schedule(item: Pending): void {
    if (!this.pending.has(item.frame.id) || item.scheduled) return;
    item.scheduled = setImmediate(() => { item.scheduled = undefined; this.render(item); });
  }
  private render(item: Pending, acknowledgeInput = false): void {
    if (!this.pending.has(item.frame.id) || !item.component?.needsRender) return;
    try {
      const frame = item.component.render();
      if (!frame) return;
      const text = frame.lines.map(line => terminalText(this.host.redact(line), true)).join('\n');
      const output = text + (text.includes('\x1b[') ? '\x1b[0m' : '');
      if (Buffer.byteLength(output) > 16_384) throw error('TERMINAL_COMPONENT_FRAME_TOO_LARGE', 400);
      if (!acknowledgeInput && item.frame.revision > 0 && output === item.frame.output
        && frame.size.columns === item.frame.columns && frame.size.rows === item.frame.rows) return;
      const next = { ...item.frame, columns: frame.size.columns, rows: frame.size.rows, output, revision: item.frame.revision + 1 };
      this.capacity(item.sessionId, next, next.id);
      item.frame = next; this.host.publish(item.sessionId, { action: 'request', request: { ...next } });
    } catch { item.failed = true; this.remove(item); }
  }
  private remove(item: Pending): void {
    if (!this.pending.delete(item.frame.id)) return;
    if (item.scheduled) clearImmediate(item.scheduled);
    item.component?.close();
    this.host.publish(item.sessionId, { action: 'resolved', id: item.frame.id });
  }

  async input(sessionId: string, id: string, input: TerminalComponentInput): Promise<void> {
    const item = this.pending.get(id);
    if (!item || item.sessionId !== sessionId) throw error('TERMINAL_COMPONENT_NOT_FOUND', 404);
    try {
      if (await this.host.authorize(sessionId) !== item.frame.cwd) throw error('TERMINAL_COMPONENT_WORKSPACE_CHANGED', 409);
    } catch (failure) { this.cancel(sessionId); throw failure; }
    if (this.pending.get(id) !== item) throw error('TERMINAL_COMPONENT_NOT_FOUND', 404);
    if (input.cancelled === true) { this.remove(item); return; } // Safe cleanup does not require an obsolete frame revision.
    if (this.snapshots(sessionId)[0]?.id !== id || this.host.others(sessionId).some(request => request.createdAt <= item.frame.createdAt)
      || input.revision !== item.frame.revision) throw error('STALE_TERMINAL_COMPONENT_INPUT', 409);
    if (input.data !== undefined && input.keys !== undefined) throw error('INVALID_TERMINAL_COMPONENT_INPUT', 400);
    const keys = input.keys ?? (input.data === undefined ? [] : [input.data]);
    if (!Array.isArray(keys) || keys.length > 16 || [...keys].some(key => typeof key !== 'string')
      || Buffer.byteLength(keys.join('')) > 16_384) throw error('INVALID_TERMINAL_COMPONENT_INPUT', 400);
    if (input.columns !== undefined || input.rows !== undefined) {
      // Same viewport ceilings as the native Server terminal; no arbitrary allocations from client dimensions.
      const columns = input.columns ?? item.frame.columns, rows = input.rows ?? item.frame.rows;
      if (!Number.isSafeInteger(columns) || columns < 20 || columns > 500 || !Number.isSafeInteger(rows) || rows < 5 || rows > 200) throw error('INVALID_TERMINAL_COMPONENT_SIZE', 400);
      item.component?.resize({ columns, rows });
    }
    for (const key of keys) if (!item.component?.input(key)) break; // Completion never replays remaining keys to a replacement component.
    this.render(item, true);
    await Promise.resolve(); // Completion removes the frame before the canonical reply.
  }

  shutdown(): void { this.closed = true; this.cancel(); }

  cancel(sessionId?: string): void {
    if (sessionId === undefined) { const previous = this.epoch; this.epoch = new AbortController(); previous.abort(); }
    for (const item of [...this.pending.values()]) if (sessionId === undefined || item.sessionId === sessionId) this.remove(item);
  }
}
