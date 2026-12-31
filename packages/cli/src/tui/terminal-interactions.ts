import { randomUUID } from 'node:crypto';
import type { Key } from 'node:readline';
import { TerminalComponentSession, type TerminalComponentRequester, type TerminalComponentSize,
  type ExtensionInteractionRequest, type ExtensionInteractionResponse, type ExtensionInteractionHandle, type ExtensionInteractionUpdate } from '@ai-harness/core';
import { terminalText } from './terminal-text.js';
import { EditorState } from './editor-state.js';
import type { TerminalActionId } from '../utils/terminal-actions.js';
import type { SessionSelector } from './session-selector.js';

type Dialog = { kind: 'confirm' | 'select' | 'input' | 'editor'; blockedKind?: ExtensionInteractionRequest['blockedKind']; title: string; message?: string; output?: string; placeholder?: string; options?: { label: string; value: string }[] };
type Pending = { dialog: Dialog; selected: number; editor?: EditorState; privateInput?: boolean; error?: string;
  component?: TerminalComponentSession<unknown>; componentSize?: TerminalComponentSize; componentFailed?: boolean;
  selector?: SessionSelector; lines?: string[]; scheduled?: NodeJS.Immediate; finish(response: ExtensionInteractionResponse): void };
const MAX_TEXT_BYTES = 16_384;

/** Local terminal dialogs. Their keys never enter the conversation editor/history. */
export class TerminalInteractions {
  private readonly pending = new Map<string, Pending>();
  private closed = false;
  private epoch = 0;
  constructor(private readonly changed: () => void, private readonly redact: (value: string) => string,
    private readonly viewport: () => TerminalComponentSize = () => ({ columns: process.stdout.columns || 80, rows: process.stdout.rows || 24 })) {}
  get active(): boolean { return this.pending.size > 0; }
  get selectingSession(): boolean { return this.pending.values().next().value?.selector !== undefined; }
  get blockedKind(): ExtensionInteractionRequest['blockedKind'] {
    const item = this.pending.values().next().value;
    if (!item) return undefined;
    if (item.privateInput) return 'auth';
    if (item.selector || item.component) return 'question';
    return item.dialog.blockedKind ?? (item.dialog.kind === 'confirm' ? 'permission' : 'question');
  }

  async selectSession(selector: SessionSelector, signal: AbortSignal): Promise<string | undefined> {
    if (this.active) return undefined;
    const handle = this.open({ kind: 'confirm', title: selector.title, signal }, false);
    const item = this.pending.get(handle.id);
    if (!item) return undefined;
    item.selector = selector;
    this.changed();
    const response = await handle;
    return !response.cancelled && typeof response.value === 'string' ? response.value : undefined;
  }

  private sessionPageSize(): number { return Math.max(1, Math.min(14, this.viewport().rows - 10)); }

  bind(signal?: AbortSignal): (request: ExtensionInteractionRequest) => ExtensionInteractionHandle {
    const epoch = this.epoch;
    return request => this.request({ ...request, signal: epoch !== this.epoch ? AbortSignal.abort()
      : signal && request.signal ? AbortSignal.any([signal, request.signal]) : signal ?? request.signal });
  }

  /** Host-only credential input. No public update handle or frame contains the entered text. */
  bindPrivateInput(owner:AbortSignal) {
    const epoch=this.epoch;
    return async(title:string,caller:AbortSignal):Promise<string|undefined>=>{
      if(epoch!==this.epoch)return undefined;
      const reply=await this.open({kind:'input',title,signal:AbortSignal.any([owner,caller])},true,true);
      return !reply.cancelled && typeof reply.value==='string'?reply.value:undefined;
    };
  }

  bindComponents(signal?: AbortSignal): TerminalComponentRequester {
    const epoch = this.epoch;
    return async (factory, options) => {
      if (this.closed || epoch !== this.epoch || signal?.aborted || options.signal?.aborted) return { status: 'cancelled' };
      const combined = signal && options.signal ? AbortSignal.any([signal, options.signal]) : signal ?? options.signal;
      const dialog = this.open({ kind: 'confirm', title: options.title, signal: combined }, false);
      const item = this.pending.get(dialog.id);
      if (!item) return { status: 'cancelled' };
      try {
        item.componentSize = this.viewport();
        const component = new TerminalComponentSession(factory, { size: item.componentSize,
          signal: combined ?? new AbortController().signal, onInvalidate: () => {
            if (!this.pending.has(dialog.id) || item.scheduled) return;
            item.scheduled = setImmediate(() => { item.scheduled = undefined; if (this.pending.has(dialog.id)) this.changed(); });
          } });
        item.component = component as TerminalComponentSession<unknown>;
        this.changed();
        const result = await component.result;
        return item.componentFailed ? { status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' } : result;
      } finally { dialog.close(); }
    };
  }

  resize(): void { if (this.pending.size) this.changed(); }

  private check(dialog: Dialog, replacing?: string): void {
    const bytes = Buffer.byteLength(JSON.stringify(dialog));
    if (bytes > 128_000 || [...this.pending].filter(([key]) => key !== replacing).reduce((sum, [, item]) => sum + Buffer.byteLength(JSON.stringify(item.dialog)), bytes) > 512_000
      || replacing === undefined && this.pending.size >= 16) throw new Error('Terminal dialog queue is full.');
  }

  request(request: ExtensionInteractionRequest): ExtensionInteractionHandle { return this.open(request); }

  private open(request: ExtensionInteractionRequest, notify = true, privateInput = false): ExtensionInteractionHandle {
    const id = randomUUID();
    const signal = request.signal;
    if (this.closed || signal?.aborted || !['confirm', 'select', 'input', 'editor'].includes(request.kind)) {
      return Object.assign(Promise.resolve({ cancelled: true }), { id, update: () => false, close: () => false });
    }
    const normalize = (input: ExtensionInteractionUpdate): Dialog => {
      if (!['confirm', 'select', 'input', 'editor'].includes(input.kind)) throw new Error('Unsupported terminal dialog.');
      const text = (value: string): string => {
        if (typeof value !== 'string' || Buffer.byteLength(value) > 16_384) throw new Error('Invalid terminal dialog text.');
        return this.redact(value);
      };
      if (input.kind === 'select' && (!Array.isArray(input.options) || !input.options.length || input.options.length > 100)) throw new Error('Invalid terminal dialog options.');
      if (input.blockedKind !== undefined && !['permission', 'question', 'auth'].includes(input.blockedKind)) {
        throw new Error('Invalid terminal blocked kind.');
      }
      return { kind: input.kind as Dialog['kind'], title: text(input.title), blockedKind: input.blockedKind,
        ...(input.message === undefined ? {} : { message: text(input.message) }),
        ...(input.output === undefined ? {} : { output: terminalText(text(input.output)) }),
        ...(input.placeholder === undefined ? {} : { placeholder: text(input.placeholder) }),
        ...(input.kind === 'select' ? { options: input.options!.map(option => ({ label: text(option.label), value: text(option.value) })) } : {}) };
    };
    const dialog = normalize(request); this.check(dialog);
    if (request.timeoutMs !== undefined && (!Number.isSafeInteger(request.timeoutMs) || request.timeoutMs < 0 || request.timeoutMs > 2_147_483_647)) throw new Error('Invalid terminal dialog timeout.');
    let resolve!: (value: ExtensionInteractionResponse) => void;
    const promise = new Promise<ExtensionInteractionResponse>(done => { resolve = done; });
    let timer: NodeJS.Timeout | undefined;
    const abort = (): void => item.finish({ cancelled: true });
    const editor = (value: Dialog): EditorState | undefined => {
      if (value.kind !== 'input' && value.kind !== 'editor') return undefined;
      const result = new EditorState();
      const initial = value.kind === 'editor' ? value.output ?? '' : '';
      if (Buffer.byteLength(initial) > MAX_TEXT_BYTES) throw new Error('Invalid terminal dialog text.');
      result.replace(initial); return result;
    };
    const item: Pending = { dialog, privateInput, selected: 0, editor: editor(dialog), finish: response => {
      if (!this.pending.delete(id)) return;
      if (item.scheduled) clearImmediate(item.scheduled);
      item.editor=undefined;
      item.component?.close();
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
        const next = normalize(replacement); this.check(next, id);
        const nextEditor = next.kind === item.dialog.kind ? item.editor : editor(next);
        item.dialog = next; item.editor = nextEditor; item.error = undefined; item.selected = 0; this.changed(); return true;
      } },
    }) as ExtensionInteractionHandle;
    if (signal?.aborted) abort();
    else if (notify) this.changed();
    return handle;
  }

  insert(text: string): void {
    const item = this.pending.values().next().value as Pending | undefined;
    if (item?.component) {
      item.component.input(`\x1b[200~${terminalText(text)}\x1b[201~`);
      return;
    }
    if (item?.selector) { item.selector.insert(this.redact(text)); this.changed(); return; }
    if (!item?.editor) return;
    const clean = terminalText(text.replace(/\r\n?/g, '\n'));
    const value = item.dialog.kind === 'input' ? clean.replace(/[\n\t]/g, ' ') : clean;
    const draft = item.editor.snapshot();
    if (Buffer.byteLength(draft.value) + Buffer.byteLength(value) > MAX_TEXT_BYTES) {
      item.error = 'Input exceeds 16384 UTF-8 bytes; edit discarded.';
    } else { item.editor.insert(value); item.error = undefined; }
    this.changed();
  }

  key(key: Key, text = ''): boolean {
    const item = this.pending.values().next().value as Pending | undefined;
    if (!item) return false;
    if (key.ctrl && (key.name === 'c' || key.name === 'd')) return false;
    if (key.name === 'escape') { item.finish({ cancelled: true }); return true; }
    if (item.selector) {
      const value = item.selector.key(key, text, this.sessionPageSize());
      if (value !== undefined) item.finish({ cancelled: false, value });
      else this.changed();
      return true;
    }
    if (item.component) { item.component.input(key.sequence ?? text); return true; }
    if (item.editor) {
      if ((item.dialog.kind === 'input' && !key.ctrl && !key.meta && (key.name === 'return' || key.name === 'enter'))
        || (item.dialog.kind === 'editor' && key.ctrl && !key.meta && key.name === 's')) {
        const raw=item.editor.snapshot().value;
        const value = item.privateInput ? raw : this.redact(raw);
        if (Buffer.byteLength(value) <= MAX_TEXT_BYTES) item.finish({ cancelled: false, value });
        else { item.error = 'Input exceeds 16384 UTF-8 bytes; edit discarded.'; this.changed(); }
        return true;
      }
      const actions: Partial<Record<string, TerminalActionId>> = {
        left: key.ctrl || key.meta ? 'editor.wordLeft' : 'editor.left', right: key.ctrl || key.meta ? 'editor.wordRight' : 'editor.right',
        home: 'editor.home', end: 'editor.end', backspace: key.meta ? 'editor.deleteWordLeft' : 'editor.backspace',
        delete: 'editor.delete', ...(key.ctrl ? { a: 'editor.home', e: 'editor.end', u: 'editor.clear', z: 'editor.undo' } as const : {}),
        ...(key.meta ? { b: 'editor.wordLeft', f: 'editor.wordRight', d: 'editor.deleteWordRight', z: 'editor.redo' } as const : {}),
      };
      const action = key.name ? actions[key.name] : undefined;
      if (action) { item.editor.perform(action); item.error = undefined; this.changed(); }
      else if (!key.ctrl && !key.meta && (key.name === 'up' || key.name === 'down')) {
        const draft = item.editor.snapshot(), start = draft.value.slice(0, draft.cursor).lastIndexOf('\n') + 1, column = draft.cursor - start;
        const end = draft.value.indexOf('\n', draft.cursor);
        const previous = draft.value.slice(0, Math.max(0, start - 1)).lastIndexOf('\n') + 1;
        const nextEnd = end < 0 ? -1 : draft.value.indexOf('\n', end + 1);
        const cursor = key.name === 'up' ? start > 0 ? Math.min(previous + column, start - 1) : draft.cursor
          : end < 0 ? draft.cursor : Math.min(end + 1 + column, nextEnd < 0 ? draft.value.length : nextEnd);
        item.editor.replace(draft.value, cursor); this.changed();
      } else if (!key.ctrl && !key.meta && (key.name === 'return' || key.name === 'enter')) this.insert('\n');
      else if (!key.ctrl && !key.meta && key.name === 'tab') this.insert('  ');
      else if (!key.ctrl && !key.meta && text) this.insert(text);
      return true;
    }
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
    if (item.selector) return item.selector.render(this.sessionPageSize()).map(line => terminalText(this.redact(line)));
    if (item.component) {
      try {
        const size = this.viewport();
        if (size.columns !== item.componentSize?.columns || size.rows !== item.componentSize?.rows) {
          item.componentSize = size; item.component.resize(size);
        }
        const frame = item.component.needsRender ? item.component.render() : undefined;
        if (frame) {
          const text = frame.lines.map(line => terminalText(this.redact(line), true)).join('\n');
          const output = text + (text.includes('\x1b[') ? '\x1b[0m' : '');
          if (Buffer.byteLength(output) > MAX_TEXT_BYTES) throw new Error('Component frame too large.');
          const next = { ...item.dialog, output }; this.check(next, this.pending.keys().next().value);
          item.dialog = next; item.lines = output.split('\n');
        }
        return [`Extension: ${safe(item.dialog.title)}`, ...(item.lines ?? ['…']), 'Escape cancel · Ctrl+C stop'];
      } catch {
        item.componentFailed = true; item.finish({ cancelled: true }); return undefined;
      }
    }
    if (item.privateInput) return [`Extension: ${safe(item.dialog.title)}`, 'Private input (hidden)', ...(item.error?[item.error]:[]), 'Enter accept · Escape cancel · Ctrl+C stop'];
    if (item.editor) {
      const draft = item.editor.snapshot(), value = terminalText(this.redact(draft.value)), cursor = Math.min(draft.cursor, value.length);
      const line = value.slice(0, cursor).split('\n').length - 1;
      const lines = (value.slice(0, cursor) + '▏' + value.slice(cursor)).split('\n');
      return [`Extension: ${safe(item.dialog.title)}`, ...(item.dialog.message ? [safe(item.dialog.message)] : []),
        ...(item.dialog.placeholder && !value ? [safe(item.dialog.placeholder)] : []),
        ...lines.slice(Math.max(0, line - 1), line + 2).map((text, index) => {
          const caret = text.indexOf('▏'), start = caret > 250 ? caret - 250 : 0;
          return `${Math.max(0, line - 1) + index + 1}. ${text.slice(start, start + 500)}`;
        }), ...(item.error ? [item.error] : []),
        `${item.dialog.kind === 'editor' ? 'Enter newline · Ctrl+S accept' : 'Enter accept'} · Escape cancel · Ctrl+C stop`];
    }
    const options = item.dialog.kind === 'confirm' ? ['No', 'Yes'] : item.dialog.options!.map(option => option.label);
    const start = Math.max(0, item.selected - 4);
    return [`Extension: ${safe(item.dialog.title)}`, ...(item.dialog.message ? [safe(item.dialog.message)] : []),
      ...options.slice(start, start + 8).map((option, index) => `${start + index === item.selected ? '>' : ' '} ${start + index + 1}. ${safe(option)}`),
      '↑/↓ choose · Enter accept · Escape cancel · Ctrl+C stop'];
  }
  cancel(): void { this.epoch++; for (const item of [...this.pending.values()]) item.finish({ cancelled: true }); }
  close(): void { this.closed = true; this.cancel(); }
}
