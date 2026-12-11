/** Stateful native text/SGR admission shared by terminal and headless component hosts. */
export class TerminalTextFilter {
  private state: 'text' | 'escape' | 'csi' | 'string' | 'stringEscape' = 'text';
  private sequence = '';
  constructor(private readonly allowSgr = false) {}

  push(value: string): string {
    let output = '';
    for (const char of value) {
      const code = char.codePointAt(0)!;
      if (this.state === 'stringEscape') {
        this.state = char === '\\' ? 'text' : 'string';
        continue;
      }
      if (this.state === 'string') {
        if (char === '\x07' || char === '\u009c') this.state = 'text';
        else if (char === '\x1b') this.state = 'stringEscape';
        continue;
      }
      if (this.state === 'escape') {
        this.sequence = '';
        if (char === '[') this.state = 'csi';
        else if (']P^_X'.includes(char)) this.state = 'string';
        else if (code >= 0x30 && code <= 0x7e) this.state = 'text';
        continue;
      }
      if (this.state === 'csi') {
        if (code >= 0x40 && code <= 0x7e) {
          if (this.allowSgr && char === 'm' && /^[\d;:]*$/.test(this.sequence)) output += `\x1b[${this.sequence}m`;
          this.state = 'text';
        } else if (this.sequence.length < 128) this.sequence += char;
        continue;
      }
      if (char === '\x1b') this.state = 'escape';
      else if (char === '\u009b') { this.state = 'csi'; this.sequence = ''; }
      else if ('\u0090\u009d\u009e\u009f\u0098'.includes(char)) this.state = 'string';
      else if (char === '\n' || char === '\t' || (code >= 0x20 && !(code >= 0x7f && code <= 0x9f)
        && !(code >= 0x202a && code <= 0x202e) && !(code >= 0x2066 && code <= 0x2069))) output += char;
    }
    return output;
  }
}

export function terminalText(value: string, allowSgr = false): string {
  return new TerminalTextFilter(allowSgr).push(value);
}
