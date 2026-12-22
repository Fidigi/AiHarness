import { Worker } from 'node:worker_threads';
import { terminalText, terminalWidth } from './terminal-text.js';

export type MermaidMode = 'off' | 'final' | 'streaming';
const MAX_SOURCE = 8_192;
const MAX_HELD = 65_536;
const MAX_DIAGRAMS = 4;
const marker = (line: string) => /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/u.exec(line);
const closing = (line: string, fence: string): boolean => {
  const match = marker(line);
  return !!match && match[1]![0] === fence[0] && match[1]!.length >= fence.length && match[2]!.trim() === '';
};

export class TerminalMermaid {
  private readonly cache = new Map<string, string[] | null>();
  private working = false;

  async project(text: string, width: number, signal?: AbortSignal, settled = false): Promise<string> {
    if (!/mermaid/iu.test(text) || signal?.aborted) return text;
    return new MermaidStream('streaming', this, () => width, signal).feed(text, true, settled);
  }

  /** Only a successful drawing can report the required width. */
  async diagram(source: string, width: number, signal?: AbortSignal): Promise<string | { required: number } | undefined> {
    if (width < 12 || width > 400 || !source.trim() || Buffer.byteLength(source) > MAX_SOURCE
      || source.split('\n').length > 64 || signal?.aborted) return undefined;
    let rows = this.cache.get(source);
    if (rows === undefined) {
      if (this.working) return undefined;
      this.working = true;
      try { rows = await this.render(source, signal); }
      finally { this.working = false; }
      if (!signal?.aborted) {
        this.cache.set(source, rows);
        if (this.cache.size > 24) this.cache.delete(this.cache.keys().next().value!);
      }
    }
    if (!rows?.length || signal?.aborted) return undefined;
    const required = Math.max(...rows.map(terminalWidth));
    return required > width ? { required } : rows.join('\n');
  }

  private async render(source: string, caller?: AbortSignal): Promise<string[] | null> {
    const deadline = AbortSignal.timeout(1_000), signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
    let worker: Worker | undefined;
    try {
      signal.throwIfAborted();
      const entry = new URL(import.meta.url.endsWith('.ts') ? '../../dist/tui/mermaid-worker.js' : './mermaid-worker.js', import.meta.url);
      worker = new Worker(entry, { workerData: source, env: {}, execArgv: [], stdout: true, stderr: true,
        resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 8, stackSizeMb: 2 } });
      worker.stdout.resume(); worker.stderr.resume();
      const result = await new Promise<unknown>(resolve => {
        const end = (value: unknown) => { signal.removeEventListener('abort', abort); resolve(value); };
        const abort = () => end(null);
        signal.addEventListener('abort', abort, { once: true });
        worker!.once('message', end);
        worker!.once('error', abort);
        worker!.once('exit', abort);
        if (signal.aborted) abort();
      });
      if (!signal.aborted && Array.isArray(result) && result.length <= 64 && result.every(line => typeof line === 'string' && line.length <= 512)) {
        return result.map(line => terminalText(line).replace(/[\n\t]/gu, ' '));
      }
    } catch { /* Invalid/oversized/failed diagrams retain their literal source. */ }
    finally { if (worker) void worker.terminate().catch(() => undefined); }
    return null;
  }
}

/** A write-once scrollback cannot rewrite a previous diagram. Hold only a bounded fenced suffix. */
export class MermaidStream {
  private pending = '';
  private atLineStart = true;
  private opaqueFence?: string;
  private rendered = 0;
  private warnings = '';
  private disabled = false;

  constructor(private readonly mode: MermaidMode, private readonly renderer: TerminalMermaid,
    private readonly width: () => number, private readonly signal?: AbortSignal, private readonly indent = () => '') {}

  cancel(): string { const text = this.pending; this.pending = ''; this.disabled = true; return text; }

  async feed(chunk: string, final = false, settled = final): Promise<string> {
    let input = this.pending + chunk;
    this.pending = '';
    if (this.disabled) return input;
    const parts: string[] = [];
    while (input) {
      const nl = input.indexOf('\n'), complete = nl >= 0 || final;
      const end = nl < 0 ? input.length : nl + 1;
      const line = input.slice(0, nl < 0 ? end : nl).replace(/\r$/u, '');
      const fence = this.atLineStart ? marker(line) : null;
      if (!complete && this.atLineStart && line.length <= 128 && /^ {0,3}(?:`[^\r\n]*|~[^\r\n]*)?$/u.test(line)) break;
      const codeBody = this.atLineStart && this.opaqueFence && !closing(line, this.opaqueFence);
      if (fence && this.opaqueFence && closing(line, this.opaqueFence)) this.opaqueFence = undefined;
      else if (fence && !this.opaqueFence && complete) {
        const run = fence[1]!;
        if (this.mode !== 'off' && /^mermaid(?:\s|$)/iu.test(fence[2]!.trim()) && nl >= 0 && this.rendered < MAX_DIAGRAMS) {
          const match = this.findEnd(input, end, run, final);
          if (match && (this.mode === 'streaming' || final)) {
            const width = this.width();
            const diagram = await this.renderer.diagram(input.slice(end, match.start), width, this.signal);
            if (typeof diagram === 'object') {
              this.warnings += `\nMermaid diagram not rendered: needs ${diagram.required} columns, ${width} available at render time.`;
            }
            parts.push(typeof diagram !== 'string' ? input.slice(0, match.end) : `${diagram}${input[match.end - 1] === '\n' ? '\n' : ''}`);
            this.rendered++;
            input = input.slice(match.end); this.atLineStart = true;
            continue;
          }
          if (!final && input.length <= MAX_HELD && (this.mode === 'final' || input.length <= MAX_SOURCE + 256)) break;
          // Limit reached or no closing fence: forward literally and stay within the opaque block.
        }
        this.opaqueFence = run;
      }
      parts.push((codeBody ? this.indent() : '') + input.slice(0, end)); input = input.slice(end);
      this.atLineStart = nl >= 0;
    }
    this.pending = input;
    if (settled && !this.signal?.aborted) { parts.push(this.warnings); this.warnings = ''; }
    return parts.join('');
  }

  private findEnd(text: string, from: number, fence: string, final: boolean): { start: number; end: number } | undefined {
    for (let start = from; start < text.length;) {
      const nl = text.indexOf('\n', start);
      if (nl < 0 && !final) break;
      const end = nl < 0 ? text.length : nl + 1;
      if (closing(text.slice(start, nl < 0 ? end : nl).replace(/\r$/u, ''), fence)) return { start, end };
      if (start - from > MAX_SOURCE + 256) break;
      start = end;
    }
    return undefined;
  }
}
