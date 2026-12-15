import type { Key } from 'node:readline';

const controls = new Map<number, string>([[8, 'backspace'], [9, 'tab'], [13, 'return'], [27, 'escape'], [32, 'space'], [127, 'backspace']]);
const functional = ['escape', 'return', 'tab', 'backspace', 'insert', 'delete', 'left', 'right', 'up', 'down', 'pageup', 'pagedown', 'home', 'end'];
const finals: Record<string, string> = { A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end', P: 'f1', Q: 'f2', R: 'f3', S: 'f4' };
const numbered: Record<string, string> = { '2': 'insert', '3': 'delete', '5': 'pageup', '6': 'pagedown', '15': 'f5', '17': 'f6', '18': 'f7', '19': 'f8', '20': 'f9', '21': 'f10', '23': 'f11', '24': 'f12' };
const scalar = (n: number): boolean => n >= 32 && n <= 0x10ffff && !(n >= 0x7f && n < 0xa0) && !(n >= 0xd800 && n <= 0xdfff);

/** Normalize only terminal-owned enhanced frames, not ordinary Node key decoding. */
function decode(sequence: string): { text: string; key: Key } | false | undefined {
  let code: number | undefined, shifted: number | undefined, base: number | undefined, modifiers = 1, event = 1, name: string | undefined;
  const kitty = /^\x1b\[(\d{1,7})(?::(\d{0,7})(?::(\d{1,7}))?)?(?:;(\d{1,3})(?::([123]))?)?u$/u.exec(sequence);
  const xterm = /^\x1b\[27;(\d{1,3});(\d{1,7})~$/u.exec(sequence);
  const cursor = /^\x1b\[(\d{1,2});(\d{1,3}):([123])([ABCDFHPQRS~])$/u.exec(sequence);
  if (kitty) {
    code = Number(kitty[1]); shifted = kitty[2] ? Number(kitty[2]) : undefined; base = kitty[3] ? Number(kitty[3]) : undefined;
    modifiers = Number(kitty[4] ?? 1); event = Number(kitty[5] ?? 1);
  } else if (xterm) {
    modifiers = Number(xterm[1]); code = Number(xterm[2]);
  } else if (cursor) {
    modifiers = Number(cursor[2]); event = Number(cursor[3]);
    name = cursor[4] === '~' ? numbered[cursor[1]!] : cursor[1] === '1' ? finals[cursor[4]!] : undefined;
    if (!name) return false;
  } else return sequence.endsWith('u') || sequence.startsWith('\x1b[27;') ? false : undefined;
  const mask = modifiers - 1;
  if (event === 3 || mask < 0 || (mask & ~199) !== 0) return false; // Shift/Alt/Ctrl and lock bits only.
  const shift = (mask & 1) !== 0, meta = (mask & 2) !== 0, ctrl = (mask & 4) !== 0;
  let text = '';
  if (code !== undefined) {
    name = controls.get(code) ?? functional[code - 57344];
    if (!name && code >= 57364 && code <= 57398) name = `f${code - 57363}`;
    if (!name) {
      if (!scalar(code) || (code >= 57344 && code <= 63743)) return false;
      const character = String.fromCodePoint(code);
      const physical = base !== undefined && scalar(base) ? String.fromCodePoint(base) : character;
      name = physical.toLowerCase();
      if (!ctrl && !meta) {
        const input = shift && shifted !== undefined && scalar(shifted) ? String.fromCodePoint(shifted) : shift ? character.toUpperCase() : character;
        if (!/[\p{Cc}\p{Cf}]/u.test(input)) text = input;
      }
    } else if (name === 'space' && !ctrl && !meta) text = ' ';
  }
  return { text, key: { name, ctrl, meta, shift, sequence: name === 'escape' && !shift && !meta && !ctrl ? '\x1b' : sequence } };
}

/** One bounded negotiation, scoped to the physical driver's active ownership. */
export class TerminalKeyboard {
  private mode: 'off' | 'query' | 'kitty' | 'xterm' | 'legacy' = 'off';
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly write: (sequence: string) => unknown, private readonly dispatch: (text: string, key: Key) => void) {}

  start(): void {
    if (this.mode !== 'off') return;
    this.mode = 'query';
    this.write('\x1b[>7u\x1b[?u\x1b[c');
    this.timer = setTimeout(() => this.settle('legacy'), 150).unref();
  }

  stop(): void {
    clearTimeout(this.timer); this.timer = undefined;
    if (this.mode === 'query' || this.mode === 'kitty') this.write('\x1b[<1u');
    if (this.mode === 'xterm') this.write('\x1b[>4;0m');
    this.mode = 'off';
  }

  accept(sequence: string): boolean {
    const kitty = /^\x1b\[\?(\d{1,3})u$/u.exec(sequence);
    if (kitty || /^\x1b\[\?[\d;]{1,48}c$/u.test(sequence)) {
      if (this.mode === 'query') this.settle(kitty && Number(kitty[1]) !== 0 ? 'kitty' : 'xterm');
      return true; // A late reply never changes the owner or becomes draft input.
    }
    const decoded = decode(sequence);
    if (decoded === undefined) return false;
    if (decoded && this.mode !== 'off') this.dispatch(decoded.text, decoded.key);
    return true;
  }

  private settle(mode: 'kitty' | 'xterm' | 'legacy'): void {
    if (this.mode !== 'query') return;
    clearTimeout(this.timer); this.timer = undefined;
    this.mode = mode;
    if (mode !== 'kitty') this.write('\x1b[<1u');
    if (mode === 'xterm') this.write('\x1b[>4;2m');
  }
}
