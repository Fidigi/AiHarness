import { randomUUID } from 'node:crypto';
import type { Key } from 'node:readline';
import type { ExtensionInteractionRequest, ExtensionInteractionResponse, ExtensionInteractionHandle, ExtensionInteractionUpdate } from '@ai-harness/core';
import { terminalText } from './terminal-text.js';

type Dialog = { kind: 'confirm' | 'select'; title: string; message?: string; options?: { label: string; value: string }[] };
type Pending = { dialog: Dialog; selected: number; finish(response: ExtensionInteractionResponse): void };

/** Local terminal dialogs. Their keys never enter the conversation editor/history. */
export class TerminalInteractions {
  private readonly pending = new Map<string, Pending>();
  private closed = false;
  private epoch = 0;
  constructor(private readonly changed: () => void, private readonly redact: (value: string) => string) {}
  get active(): boolean { return this.pending.size > 0; }

  bind(signal?: AbortSignal): (request: ExtensionInteractionRequest) => ExtensionInteractionHandle {
    const epoch = this.epoch;
    return request => this.request({ ...request, signal: epoch !== this.epoch ? AbortSignal.abort()
      : signal && request.signal ? AbortSignal.any([signal, request.signal]) : signal ?? request.signal });
  }

  request(request: ExtensionInteractionRequest): ExtensionInteractionHandle {
    const id = randomUUID();
    const signal = request.signal;
    if (this.closed || signal?.aborted || !['confirm', 'select'].includes(request.kind)) {
      return Object.assign(Promise.resolve({ cancelled: true }), { id, update: () => false, close: () => false });
    }
    const normalize = (input: ExtensionInteractionUpdate): Dialog => {
      if (!['confirm', 'select'].includes(input.kind)) throw new Error('Unsupported terminal dialog.');
      const text = (value: string): string => {
        if (typeof value !== 'string' || Buffer.byteLength(value) > 16_384) throw new Error('Invalid terminal dialog text.');
        return this.redact(value);
      };
      if (input.kind === 'select' && (!Array.isArray(input.options) || !input.options.length || input.options.length > 100)) throw new Error('Invalid terminal dialog options.');
      return { kind: input.kind as Dialog['kind'], title: text(input.title),
        ...(input.message === undefined ? {} : { message: text(input.message) }),
        ...(input.kind === 'select' ? { options: input.options!.map(option => ({ label: text(option.label), value: text(option.value) })) } : {}) };
    };
    const check = (dialog: Dialog, replacing?: string): void => {
      const bytes = Buffer.byteLength(JSON.stringify(dialog));
      if (bytes > 128_000 || [...this.pending].filter(([key]) => key !== replacing).reduce((sum, [, item]) => sum + Buffer.byteLength(JSON.stringify(item.dialog)), bytes) > 512_000
        || replacing === undefined && this.pending.size >= 16) throw new Error('Terminal dialog queue is full.');
    };
    const dialog = normalize(request); check(dialog);
    if (request.timeoutMs !== undefined && (!Number.isSafeInteger(request.timeoutMs) || request.timeoutMs < 0 || request.timeoutMs > 2_147_483_647)) throw new Error('Invalid terminal dialog timeout.');
    let resolve!: (value: ExtensionInteractionResponse) => void;
    const promise = new Promise<ExtensionInteractionResponse>(done => { resolve = done; });
    let timer: NodeJS.Timeout | undefined;
    const abort = (): void => item.finish({ cancelled: true });
    const item: Pending = { dialog, selected: 0, finish: response => {
      if (!this.pending.delete(id)) return;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      resolve(response); this.changed();
    } };
    this.pending.set(id, item);
    signal?.addEventListener('abort', abort, { once: true });
    if (request.timeoutMs !== undefined) timer = setTimeout(abort, request.timeoutMs);
    const handle = Object.defineProperties(promise, {
      id: { value: id, enumerable: true },
      close: { value: () => { if (!this.pending.has(id)) return false; item.finish({ cancelled: true }); return true; } },
      update: { value: (replacement: ExtensionInteractionUpdate) => {
        if (!this.pending.has(id)) return false;
        const next = normalize(replacement); check(next, id);
        item.dialog = next; item.selected = 0; this.changed(); return true;
      } },
    }) as ExtensionInteractionHandle;
    if (signal?.aborted) abort();
    else this.changed();
    return handle;
  }

  key(key: Key): boolean {
    const item = this.pending.values().next().value as Pending | undefined;
    if (!item) return false;
    if (key.ctrl && (key.name === 'c' || key.name === 'd')) return false;
    if (key.name === 'escape') { item.finish({ cancelled: true }); return true; }
    if (key.ctrl || key.meta) return true;
    const { dialog } = item;
    if (dialog.kind === 'confirm' && (key.name === 'y' || key.name === 'n')) {
      item.finish({ cancelled: false, value: key.name === 'y' });
    } else if (key.name === 'up' || key.name === 'down' || key.name === 'left' || key.name === 'right') {
      const size = dialog.kind === 'confirm' ? 2 : dialog.options!.length;
      item.selected = (item.selected + (key.name === 'up' || key.name === 'left' ? size - 1 : 1)) % size;
      this.changed();
    } else if (key.name === 'return' || key.name === 'enter') {
      item.finish({ cancelled: false, value: dialog.kind === 'confirm' ? item.selected === 1 : dialog.options![item.selected]!.value });
    }
    return true;
  }

  render(): string[] | undefined {
    const item = this.pending.values().next().value as Pending | undefined;
    if (!item) return undefined;
    const safe = (value: string) => terminalText(value).replace(/\s+/g, ' ').slice(0, 500);
    const options = item.dialog.kind === 'confirm' ? ['No', 'Yes'] : item.dialog.options!.map(option => option.label);
    const start = Math.max(0, item.selected - 4);
    return [`Extension: ${safe(item.dialog.title)}`, ...(item.dialog.message ? [safe(item.dialog.message)] : []),
      ...options.slice(start, start + 8).map((option, index) => `${start + index === item.selected ? '>' : ' '} ${start + index + 1}. ${safe(option)}`),
      '↑/↓ choose · Enter accept · Escape cancel · Ctrl+C stop'];
  }
  cancel(): void { this.epoch++; for (const item of [...this.pending.values()]) item.finish({ cancelled: true }); }
  close(): void { this.closed = true; this.cancel(); }
}
