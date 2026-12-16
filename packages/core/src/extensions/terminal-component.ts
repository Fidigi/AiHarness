export interface TerminalComponentSize {
  readonly columns: number;
  readonly rows: number;
}

/** Executed in the trusted Node host, never serialized to a browser. */
export interface TerminalComponent {
  render(size: TerminalComponentSize): readonly string[];
  handleInput?(data: string): void;
  /** Optional data for a separately declared, isolated Web renderer. */
  renderWeb?(): unknown;
  /** Optional synchronous Web intent handler; never receives host capabilities. */
  handleWebMessage?(message: unknown): void;
  dispose?(): void;
}

export interface TerminalComponentContext<T> {
  readonly signal: AbortSignal;
  /** Schedule a host render; the host owns scheduling, admission and backpressure. */
  requestRender(): boolean;
  complete(value: T): boolean;
}

export interface TerminalComponentRequestOptions {
  title: string;
  signal?: AbortSignal;
  /** Installed package sibling .js or .mjs module. Native terminal hosts ignore it. */
  web?: { entry: string };
}
export type WebPanelRequester = <T>(factory: TerminalComponentFactory<T>, options: TerminalComponentRequestOptions & { web: { entry: string } }) => Promise<boolean>;
export type TerminalComponentRequester = <T>(factory: TerminalComponentFactory<T>, options: TerminalComponentRequestOptions) => Promise<TerminalComponentResult<T>>;

export type TerminalComponentFactory<T> = (context: TerminalComponentContext<T>) => TerminalComponent | Promise<TerminalComponent>;
export type TerminalComponentResult<T> = { status: 'completed'; value: T } | { status: 'cancelled' }
  | { status: 'failed'; code: 'TERMINAL_COMPONENT_FAILED' };
export interface TerminalComponentFrame {
  readonly size: TerminalComponentSize;
  readonly lines: readonly string[];
}

/** Explicit host primitive, not a renderer, transport, sandbox or automatic extension loader.
 * Hosts must bind owner/operation signals and admit/redact/bound frames and input before I/O.
 */
export class TerminalComponentSession<T> {
  readonly result: Promise<TerminalComponentResult<T>>;
  /** Resolves on mount or settlement, even when a cancelled factory ignores its signal. */
  readonly ready: Promise<void>;
  private resolve!: (result: TerminalComponentResult<T>) => void;
  private readonly lifetime = new AbortController();
  private component?: TerminalComponent;
  private active = true;
  private invoking = false;
  private notifying = false;
  private dirty = true;
  private size: TerminalComponentSize;
  private readonly abort = () => { this.close(); };

  constructor(factory: TerminalComponentFactory<T>, private readonly host: {
    size: TerminalComponentSize;
    signal: AbortSignal;
    /** Schedule work rather than recursively rendering inside this notification. */
    onInvalidate(): void;
  }) {
    this.size = this.copySize(host.size);
    this.host = Object.freeze({ ...host, size: this.size });
    this.result = new Promise(resolve => { this.resolve = resolve; });
    host.signal.addEventListener('abort', this.abort, { once: true });
    if (host.signal.aborted) this.close();
    this.ready = Promise.race([this.start(factory), this.result.then(() => undefined)]);
  }

  get needsRender(): boolean { return this.active && this.dirty; }

  private copySize(size: TerminalComponentSize): TerminalComponentSize {
    if (!Number.isSafeInteger(size.columns) || size.columns <= 0 || !Number.isSafeInteger(size.rows) || size.rows <= 0) {
      throw new Error('Invalid terminal component dimensions.');
    }
    return Object.freeze({ columns: size.columns, rows: size.rows });
  }

  private async start(factory: TerminalComponentFactory<T>): Promise<void> {
    if (!this.active) return;
    try {
      const component = await factory(Object.freeze({ signal: this.lifetime.signal,
        requestRender: () => this.invalidate(), complete: (value: T) => this.finish({ status: 'completed', value }) }));
      if (!this.active) { this.dispose(component); return; }
      this.component = component;
      if (!component || typeof component.render !== 'function'
        || component.handleInput !== undefined && typeof component.handleInput !== 'function'
        || component.dispose !== undefined && typeof component.dispose !== 'function') throw new Error('Invalid component.');
      this.invalidate();
    } catch { this.fail(); }
  }

  private invalidate(): boolean {
    if (!this.active) return false;
    this.dirty = true;
    if (!this.component || this.notifying) return true;
    this.notifying = true;
    try { this.host.onInvalidate(); } catch { this.fail(); }
    finally { this.notifying = false; }
    return this.active;
  }

  render(): TerminalComponentFrame | undefined {
    if (!this.active || !this.component || this.invoking) return undefined;
    this.invoking = true; this.dirty = false;
    try {
      const size = this.size, rendered = this.component.render(size);
      if (!Array.isArray(rendered)) void Promise.resolve(rendered).catch(() => undefined);
      const lines = Array.isArray(rendered) ? [...rendered] : undefined;
      if (!lines || !lines.every(line => typeof line === 'string')) throw new Error('Invalid frame.');
      return this.active ? Object.freeze({ size, lines: Object.freeze(lines) }) : undefined;
    } catch { this.fail(); return undefined; }
    finally { this.invoking = false; }
  }

  webState(): unknown {
    const value = this.active && !this.invoking ? this.component?.renderWeb?.() : undefined;
    if (value instanceof Promise) {
      void value.catch(() => undefined);
      throw new Error('Web state must be synchronous.');
    }
    return value;
  }

  webInput(data: unknown): boolean {
    const component = this.component;
    return !!component?.handleWebMessage && this.dispatch(() => component.handleWebMessage!(data));
  }

  input(data: string): boolean {
    const component = this.component;
    return !!component?.handleInput && typeof data === 'string' && this.dispatch(() => component.handleInput!(data));
  }

  private dispatch(input: () => unknown): boolean {
    if (!this.active || this.invoking) return false;
    this.invoking = true;
    try {
      const returned = input();
      if (returned && typeof (returned as PromiseLike<unknown>).then === 'function') {
        void Promise.resolve(returned).catch(() => undefined);
        this.fail(); // Input is synchronous; do not admit asynchronous callback publication.
      }
    } catch { this.fail(); }
    finally { this.invoking = false; }
    this.invalidate();
    return true; // Consumed even when the callback completes or fails; never replay into host input.
  }

  resize(size: TerminalComponentSize): boolean {
    if (!this.active) return false;
    this.size = this.copySize(size);
    return this.invalidate();
  }

  close(): boolean { return this.finish({ status: 'cancelled' }); }
  private fail(): void { this.finish({ status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' }); }
  private dispose(component?: TerminalComponent): void {
    try { void Promise.resolve(component?.dispose?.()).catch(() => undefined); } catch { /* Cleanup cannot change settlement. */ }
  }
  private finish(result: TerminalComponentResult<T>): boolean {
    if (!this.active) return false;
    this.active = false;
    this.host.signal.removeEventListener('abort', this.abort);
    this.lifetime.abort();
    const component = this.component; this.component = undefined;
    this.dispose(component);
    this.resolve(result);
    return true;
  }
}
