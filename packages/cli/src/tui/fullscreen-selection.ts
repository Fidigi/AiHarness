import { plainTerminalText, terminalWidth } from './terminal-text.js';

interface Point { row: number; col: number }
interface Range { start: Point; end: Point }
type Grab = 1 | 2 | 3;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const order = (left: Point, right: Point) => left.row - right.row || left.col - right.col;

/** Split an already-sanitized rendered row at grapheme/cell boundaries. */
export function splitSelectionLine(line: string, start: number, end: number): [string, string, string] {
  const text = plainTerminalText(line);
  let cells = 0, first = text.length, last = text.length;
  for (const { segment, index } of graphemes.segment(text)) {
    if (cells >= end) { last = index; break; }
    cells += terminalWidth(segment);
    if (cells > start && first === text.length) first = index;
  }
  first = Math.min(first, last);
  return [text.slice(0, first), text.slice(first, last), text.slice(last)];
}

function span(text: string, point: Point, kind: Grab): Range {
  const line = plainTerminalText(text);
  if (kind === 3) return { start: { ...point, col: 0 }, end: { ...point, col: terminalWidth(line) } };
  let col = 0;
  for (const { segment } of (kind === 2 ? words : graphemes).segment(line)) {
    const end = col + terminalWidth(segment);
    if (point.col < end) return { start: { ...point, col }, end: { ...point, col: end } };
    col = end;
  }
  const edge = { ...point, col };
  return { start: edge, end: edge };
}

export class FullscreenSelection {
  private anchor?: Point;
  private focus?: Point;
  private range?: Range;
  private held = false;
  private clicks: Grab = 1;
  private last?: { point: Point; at: number };

  clear(): boolean {
    const had = Boolean(this.range || this.held);
    this.range = this.anchor = this.focus = this.last = undefined;
    this.held = false;
    return had;
  }

  press(point: Point, lines: readonly string[], now: number): void {
    this.clicks = this.last && !order(this.last.point, point) && now - this.last.at < 400 ? (this.clicks % 3 + 1) as Grab : 1;
    this.last = { point, at: now };
    this.held = true;
    this.anchor = this.focus = point;
    this.range = this.clicks > 1 ? span(lines[point.row]!, point, this.clicks) : undefined;
  }

  get active(): boolean { return this.held || this.range !== undefined; }
  get dragging(): boolean { return this.held; }

  move(point: Point, lines: readonly string[]): void {
    if (!this.held || !this.anchor || this.focus && !order(this.focus, point)) return;
    this.last = undefined;
    this.focus = point;
    const [first, last] = order(this.anchor, point) <= 0 ? [this.anchor, point] : [point, this.anchor];
    this.range = { start: span(lines[first.row]!, first, this.clicks).start, end: span(lines[last.row]!, last, this.clicks).end };
  }

  release(point: Point, lines: readonly string[]): void { this.move(point, lines); this.held = false; }

  columns(row: number): [number, number] | undefined {
    const range = this.range;
    if (range && row >= range.start.row && row <= range.end.row) {
      return [row === range.start.row ? range.start.col : 0, row === range.end.row ? range.end.col : Infinity];
    }
    return undefined;
  }

  text(lines: readonly string[]): string | undefined {
    const range = this.range;
    if (!range) return undefined;
    const rows: string[] = [];
    let bytes = 0;
    for (let row = range.start.row; row <= range.end.row; row++) {
      const columns = this.columns(row)!;
      const selected = splitSelectionLine(lines[row]!, ...columns)[1].trimEnd();
      bytes += Buffer.byteLength(selected) + 1;
      if (bytes > 65_536) return undefined;
      rows.push(selected);
    }
    return rows.join('\n').trimEnd() || undefined;
  }
}
