import type { Key } from 'node:readline';
import type { TransformCallback } from 'node:stream';
import { terminalText } from '../tui/terminal-text.js';
import { ThemeFilteredInput } from '../tui/theme-input-filter.js';
import { TerminalKeyboard } from '../tui/terminal-keyboard.js';

type KeypressGate = (text: string, key: Key) => boolean;
export interface TerminalMouseEvent { button: number; x: number; y: number; release: boolean }
const csiMarker = Buffer.from('\x1b[');
const mouseMarker = Buffer.from('\x1b[<');
const MAX_CSI_PARAMETERS = 64;
const MAX_MOUSE_PACKET = 24;
/** Public EventEmitter interception, before readline's editor listener; no private Node APIs. */
export class KeypressFilteredInput extends ThemeFilteredInput {
  private keypressGate?: KeypressGate;
  private retired = false;
  private pasteHandler?: (value: string | undefined) => void;
  private mouseHandler?: (event: TerminalMouseEvent) => void;
  private keyboard?: TerminalKeyboard;
  private pastePending = Buffer.alloc(0);
  private pasteChunks: Buffer[] = [];
  private pasteBytes = 0;
  private pasting = false;
  private pasteTimer?: ReturnType<typeof setTimeout>;
  setPasteHandler(handler: (value: string | undefined) => void): void { this.pasteHandler = handler; }
  setMouseHandler(handler: (event: TerminalMouseEvent) => void): void { this.mouseHandler = handler; }
  startKeyboard(write: (sequence: string) => unknown): void {
    if (this.retired) return;
    this.keyboard ??= new TerminalKeyboard(write, (text, key) => this.emit('keypress', text, key));
    this.keyboard.start();
  }
  stopKeyboard(): void { this.keyboard?.stop(); }
  override _transform(chunk: Buffer | string, encoding: BufferEncoding, callback: TransformCallback): void {
    if (!this.pasteHandler) { super._transform(chunk, encoding, callback); return; }
    if (this.pasteTimer) clearTimeout(this.pasteTimer);
    let bytes = Buffer.concat([this.pastePending, Buffer.from(chunk)]);
    this.pastePending = Buffer.alloc(0);
    while (bytes.length) {
      const marker = Buffer.from(this.pasting ? '\x1b[201~' : '\x1b[200~');
      const index = bytes.indexOf(marker);
      const mouse = this.mouseHandler && !this.pasting ? bytes.indexOf(mouseMarker) : -1;
      const csi = this.keyboard && !this.pasting ? bytes.indexOf(csiMarker) : -1;
      if (mouse >= 0 && (index < 0 || mouse < index) && (csi < 0 || mouse === csi)) {
        this.acceptBytes(bytes.subarray(0, mouse), encoding);
        bytes = bytes.subarray(mouse + mouseMarker.length);
        let end = 0;
        while (end < bytes.length && (bytes[end] === 59 || bytes[end]! >= 48 && bytes[end]! <= 57)) end++;
        if (end === bytes.length) {
          this.pastePending = Buffer.concat([mouseMarker, bytes.subarray(0, MAX_MOUSE_PACKET)]);
          break;
        }
        const final = bytes[end];
        if (final === 77 || final === 109) {
          const fields = end < MAX_MOUSE_PACKET && /^(\d{1,3});([1-9]\d{0,4});([1-9]\d{0,4})$/u.exec(bytes.subarray(0, end).toString('ascii'));
          if (fields) this.mouseHandler?.({ button: Number(fields[1]), x: Number(fields[2]) - 1, y: Number(fields[3]) - 1, release: final === 109 });
          end++;
        }
        bytes = bytes.subarray(end);
        continue;
      }
      if (csi >= 0 && (index < 0 || csi < index)) {
        this.acceptBytes(bytes.subarray(0, csi), encoding);
        bytes = bytes.subarray(csi);
        let end = csiMarker.length;
        while (end < bytes.length && bytes[end]! >= 0x20 && bytes[end]! < 0x40) end++;
        if (end === bytes.length) {
          this.pastePending = Buffer.from(bytes.subarray(0, MAX_CSI_PARAMETERS));
          break;
        }
        const final = bytes[end]!;
        if (final >= 0x40 && final <= 0x7e) {
          const packet = bytes.subarray(0, ++end);
          if (end <= MAX_CSI_PARAMETERS && !this.keyboard?.accept(packet.toString('ascii'))) this.acceptBytes(packet, encoding);
        }
        bytes = bytes.subarray(end);
        continue;
      }
      if (index >= 0) {
        this.acceptBytes(bytes.subarray(0, index), encoding);
        bytes = bytes.subarray(index + marker.length);
        if (this.pasting) {
          const value = this.pasteBytes > 65_536 ? undefined : terminalText(Buffer.concat(this.pasteChunks).toString('utf8').replace(/\r\n?/g, '\n')).replace(/\t/g, ' ');
          this.pasting = false; this.pasteChunks = []; this.pasteBytes = 0;
          this.pasteHandler(value);
        } else this.pasting = true;
        continue;
      }
      let suffix = Math.min(marker.length - 1, bytes.length);
      while (suffix && !bytes.subarray(bytes.length - suffix).equals(marker.subarray(0, suffix))) suffix--;
      this.acceptBytes(bytes.subarray(0, bytes.length - suffix), encoding);
      this.pastePending = Buffer.from(bytes.subarray(bytes.length - suffix));
      break;
    }
    // Outside a paste, a lone Escape must still reach the ordinary bounded decoder.
    if (this.pastePending.length && !this.pasting && !this.pastePending.subarray(0, mouseMarker.length).equals(mouseMarker)) {
      this.pasteTimer = setTimeout(() => {
        const pending = this.pastePending; this.pastePending = Buffer.alloc(0);
        // A complete prefix alone can still be Alt+[. Parameter bytes belong to an incomplete report, not a draft.
        if (!this.keyboard || pending.length <= csiMarker.length) super._transform(pending, encoding, () => undefined);
      }, this.keyboard && this.pastePending.length > csiMarker.length ? 60 : 10);
      this.pasteTimer.unref?.();
    }
    callback();
  }
  private acceptBytes(bytes: Buffer, encoding: BufferEncoding): void {
    if (!bytes.length) return;
    if (!this.pasting) super._transform(bytes, encoding, () => undefined);
    else {
      this.pasteBytes += bytes.length;
      if (this.pasteBytes <= 65_536) this.pasteChunks.push(Buffer.from(bytes));
      else this.pasteChunks = [];
    }
  }
  setKeypressGate(gate: KeypressGate): () => void {
    if (this.retired) return () => undefined;
    this.keypressGate = gate;
    return () => { if (this.keypressGate === gate) this.keypressGate = undefined; };
  }
  override emit(event: string | symbol, ...args: unknown[]): boolean {
    if (event === 'keypress' && this.keypressGate?.(typeof args[0] === 'string' ? args[0] : '', (args[1] ?? {}) as Key)) return true;
    return super.emit(event, ...args);
  }
  override dispose(): void {
    this.stopKeyboard();
    this.retired = true; this.keypressGate = undefined; this.pasteHandler = undefined; this.mouseHandler = undefined;
    if (this.pasteTimer) clearTimeout(this.pasteTimer);
    this.pastePending = Buffer.alloc(0); this.pasteChunks = [];
    super.dispose();
  }
}
