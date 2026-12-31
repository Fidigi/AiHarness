import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { TerminalComponentSession, type TerminalComponentFactory, type TerminalComponentRequester,
  type TerminalComponentRequestOptions, type WebPanelRequester } from '../extensions/terminal-component.js';
import { readWebComponentAsset, webComponentOwners } from '../extensions/web-component-asset.js';
import { terminalText } from '../extensions/terminal-component-text.js';
import { assertInteractionCapacity } from './interaction-handle.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import type { ExtensionInteractionSnapshot, TerminalComponentSnapshot, TerminalComponentInput } from './events.js';

type Pending = { sessionId: string; frame: TerminalComponentSnapshot; component?: TerminalComponentSession<unknown>;
  scheduled?: NodeJS.Immediate; failed?: boolean; module?: string; current(): boolean };
const error = (code: string, status: number) => Object.assign(new Error(code), { code, status });
function inside(root: string, cwd: string): boolean {
  const relative = path.relative(root, cwd);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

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
    return [...this.pending.values()].filter(item => item.sessionId === sessionId).map(({ frame }) => ({ ...frame, ...(frame.web ? { web: { ...frame.web } } : {}) }));
  }

  private capacity(sessionId: string, frame: TerminalComponentSnapshot, replacing?: string): void {
    assertInteractionCapacity<ExtensionInteractionSnapshot | TerminalComponentSnapshot>(
      [...this.host.others(sessionId), ...this.snapshots(sessionId)], frame, replacing);
  }

  bind(sessionId: string, operation?: AbortSignal, current = () => true, session?: AbortSignal): TerminalComponentRequester {
    const epoch = this.epoch.signal;
    return async (factory, options) => {
      const signal = AbortSignal.any([epoch, ...(operation ? [operation] : []), ...(options.signal ? [options.signal] : [])]);
      const webLifetime = session && webComponentOwners.has(options)
        ? AbortSignal.any([epoch, session, AbortSignal.timeout(60 * 60_000), ...(options.signal ? [options.signal] : [])]) : undefined;
      const opened = await this.mount(sessionId, factory, options, signal, current, false, webLifetime);
      if (!opened) return { status: 'cancelled' };
      const result = await opened.component.result;
      return opened.item.failed ? { status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' } : result;
    };
  }

  bindPanel(sessionId: string, session: AbortSignal, current: () => boolean, operation?: AbortSignal): WebPanelRequester {
    const epoch = this.epoch.signal;
    return async (factory, options) => {
      const owner = webComponentOwners.get(options);
      if (!owner || owner.toolCallId) return false;
      // The command authorizes admission, but the committed panel is owned by
      // the session and package generation, not the command HTTP connection.
      const signal = AbortSignal.any([epoch, session, owner.signal, AbortSignal.timeout(60 * 60_000)]);
      return Boolean(await this.mount(sessionId, factory, options, signal, current, true, undefined, operation));
    };
  }

  private async mount<T>(sessionId: string, factory: TerminalComponentFactory<T>, options: TerminalComponentRequestOptions,
    signal: AbortSignal, scope: () => boolean, panel: boolean, webLifetime?: AbortSignal, operation?: AbortSignal) {
    const admitted = () => !this.closed && !signal.aborted && !options.signal?.aborted && !operation?.aborted && scope();
    if (!admitted()) return undefined;
    const cwd = await this.host.authorize(sessionId);
    const owner = webComponentOwners.get(options);
    const module = owner && options.web ? await readWebComponentAsset(owner, options.web.entry) : undefined;
    const admittedModule = module && this.host.redact(module) === module ? module : undefined;
    if (!admitted() || panel && !admittedModule) return undefined;
    if (admittedModule && await this.host.authorize(sessionId) !== cwd) return undefined;
    const lifetime = admittedModule && webLifetime ? webLifetime : signal;
    const current = () => !this.closed && !lifetime.aborted && scope();
    if (!admitted() || !current()) return undefined;
    if (typeof options.title !== 'string' || !options.title.trim() || Buffer.byteLength(options.title) > 16_384) throw error('INVALID_TERMINAL_COMPONENT_TITLE', 400);
    const title = terminalText(this.host.redact(options.title)).trim();
    if (!title) throw error('INVALID_TERMINAL_COMPONENT_TITLE', 400);
    const web: TerminalComponentSnapshot['web'] = admittedModule ? { placement: panel ? 'panel' : owner?.toolCallId ? 'tool' : 'float',
      ...(owner?.toolCallId ? { toolCallId: owner.toolCallId } : {}), state: 'null' } : undefined;
    const item: Pending = { sessionId, current, module: admittedModule, frame: { cwd, id: randomUUID(), revision: 0,
      title, output: '', columns: 80, rows: 24, createdAt: new Date().toISOString(), ...(web ? { web } : {}) } };
    this.capacity(sessionId, item.frame);
    this.pending.set(item.frame.id, item);
    const component = new TerminalComponentSession(factory, { size: { columns: 80, rows: 24 }, signal: lifetime,
      onInvalidate: () => this.schedule(item) });
    item.component = component as TerminalComponentSession<unknown>;
    this.host.publish(sessionId, { action: 'request', request: { ...item.frame } });
    void component.result.then(() => this.remove(item));
    return { item, component };
  }

  private schedule(item: Pending): void {
    if (!this.pending.has(item.frame.id) || item.scheduled) return;
    item.scheduled = setImmediate(() => { item.scheduled = undefined; this.render(item); });
  }
  private webJson(value: unknown): string {
    return JSON.stringify(copySessionCustomValue(value, 16_384, true), (key, entry: unknown) => {
      if (this.host.redact(key) !== key || typeof entry === 'string' && this.host.redact(entry) !== entry) {
        throw error('INVALID_WEB_COMPONENT_DATA', 400);
      }
      return entry;
    });
  }

  private render(item: Pending, acknowledgeInput = false): void {
    if (!this.pending.has(item.frame.id) || !item.component?.needsRender) return;
    if (!item.current()) { this.remove(item); return; }
    try {
      const frame = item.component.render();
      if (!frame) return;
      const text = frame.lines.map(line => terminalText(this.host.redact(line), true)).join('\n');
      const output = text + (text.includes('\x1b[') ? '\x1b[0m' : '');
      if (Buffer.byteLength(output) > 16_384) throw error('TERMINAL_COMPONENT_FRAME_TOO_LARGE', 400);
      let web = item.frame.web;
      if (web && !web.unavailable) {
        try {
          const state = this.webJson(item.component.webState() ?? null);
          web = { ...web, state };
        } catch { item.module = undefined; web = { ...web, state: 'null', unavailable: true }; }
      }
      if (!acknowledgeInput && item.frame.revision > 0 && output === item.frame.output
        && frame.size.columns === item.frame.columns && frame.size.rows === item.frame.rows
        && web?.state === item.frame.web?.state && web?.unavailable === item.frame.web?.unavailable) return;
      const next = { ...item.frame, web, columns: frame.size.columns, rows: frame.size.rows, output, revision: item.frame.revision + 1 };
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

  async moduleSource(sessionId: string, id: string, cwd: string) {
    const item = await this.authorizedItem(sessionId, id), source = item.module;
    if (!source || cwd !== item.frame.cwd) throw error('WEB_COMPONENT_NOT_FOUND', 404);
    const current = () => this.pending.get(id) === item && item.current() && item.module === source;
    if (!current()) throw error('WEB_COMPONENT_NOT_FOUND', 404);
    return { source, current };
  }

  private async authorizedItem(sessionId: string, id: string): Promise<Pending> {
    const item = this.pending.get(id);
    if (!item || item.sessionId !== sessionId) throw error('TERMINAL_COMPONENT_NOT_FOUND', 404);
    try {
      if (await this.host.authorize(sessionId) !== item.frame.cwd) throw error('TERMINAL_COMPONENT_WORKSPACE_CHANGED', 409);
    } catch (failure) { this.cancel(sessionId); throw failure; }
    if (this.pending.get(id) !== item || !item.current()) throw error('TERMINAL_COMPONENT_NOT_FOUND', 404);
    return item;
  }

  async input(sessionId: string, id: string, input: TerminalComponentInput): Promise<void> {
    const item = await this.authorizedItem(sessionId, id);
    if (!item.current() || this.pending.get(id) !== item) throw error('TERMINAL_COMPONENT_NOT_FOUND', 404);
    if (input.cancelled === true) { this.remove(item); return; } // Safe cleanup does not require an obsolete frame revision.
    if (input.revision !== item.frame.revision || item.frame.web?.placement !== 'panel' && (
      this.snapshots(sessionId).find(request => request.web?.placement !== 'panel')?.id !== id
      || this.host.others(sessionId).some(request => request.createdAt <= item.frame.createdAt))) throw error('STALE_TERMINAL_COMPONENT_INPUT', 409);
    if (input.webMessage !== undefined) {
      const message = input.webMessage;
      if (!item.module || typeof message !== 'string' || Buffer.byteLength(message) > 16_384
        || this.host.redact(message) !== message || Object.keys(input).some(key => key !== 'revision' && key !== 'webMessage')) {
        throw error('INVALID_WEB_COMPONENT_INPUT', 400);
      }
      let decoded: unknown;
      try { decoded = JSON.parse(this.webJson(JSON.parse(message))); }
      catch { throw error('INVALID_WEB_COMPONENT_INPUT', 400); }
      if (!item.component?.webInput(decoded)) throw error('INVALID_WEB_COMPONENT_INPUT', 400);
      this.render(item, true);
      return;
    }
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

  revokeWeb(cwd: string): void {
    for (const item of this.pending.values()) if (item.frame.web && (item.frame.cwd === cwd || inside(cwd, item.frame.cwd))) this.remove(item);
  }

  shutdown(): void { this.closed = true; this.cancel(); }

  cancel(sessionId?: string): void {
    if (sessionId === undefined) { const previous = this.epoch; this.epoch = new AbortController(); previous.abort(); }
    for (const item of [...this.pending.values()]) if (sessionId === undefined || item.sessionId === sessionId) this.remove(item);
  }
}
