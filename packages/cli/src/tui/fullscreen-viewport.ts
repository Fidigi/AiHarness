import type { AgentSettings } from '@ai-harness/core';
import type { TerminalMouseEvent } from '../utils/keypress-gate.js';
import { FullscreenSelection, splitSelectionLine } from './fullscreen-selection.js';

type Preferences = Pick<AgentSettings, 'fullscreenScrollbar' | 'fullscreenWheelScrollLines' | 'fullscreenCopyOnSelect'>;
interface Viewport { width: number; row: number; height: number; total: number; start: number; lines: string[] }
interface Scrollbar { head: number; size: number }

export class FullscreenViewport {
  private top?: number;
  private frame?: Viewport;
  private drag?: number;
  private readonly selection = new FullscreenSelection();
  private selectionTimer?: ReturnType<typeof setInterval>;
  private hovering = false;
  private timer?: ReturnType<typeof setTimeout>;
  private time = -Infinity;
  private direction = 0;
  private gap?: number;
  private carry = 0;
  private wheelSetting?: AgentSettings['fullscreenWheelScrollLines'];
  private readonly accelerate = process.platform !== 'darwin' || ['SSH_CONNECTION', 'SSH_CLIENT', 'SSH_TTY'].some(key => process.env[key] !== undefined);

  constructor(private readonly settings: () => Preferences, private readonly redraw: () => void,
    private readonly copy?: (text: string) => void) {}

  layout(width: number, row: number, height: number, lines: string[], covered: boolean): number {
    const total = lines.length, max = Math.max(0, total - height);
    const start = Math.min(max, this.top ?? max);
    const previous = this.frame;
    if (!previous || previous.width !== width || previous.row !== row || previous.height !== height || covered) {
      this.drag = undefined;
      this.hovering = false;
      this.clearSelection();
    } else if (this.selection.active && (previous.total !== total || previous.lines.some((line, index) => line !== lines[index]))) {
      // A held range must never select a replacement line after a reflow or edit.
      this.clearSelection();
    }
    this.frame = covered ? undefined : { width, row, height, total, start, lines };
    return start;
  }

  stop(): void {
    this.frame = undefined;
    this.drag = undefined;
    this.hovering = false;
    this.clearSelection();
    clearTimeout(this.timer);
    this.timer = undefined;
    this.time = -Infinity;
  }

  scroll(delta: number): void {
    const frame = this.frame;
    if (!frame) return;
    this.go(frame.start + delta);
  }

  scrollbar(allowHiddenAuto = false): Scrollbar | undefined {
    const frame = this.frame, mode = this.settings().fullscreenScrollbar ?? 'auto';
    if (!frame || frame.width < 2 || !frame.height || mode === 'hidden') return;
    const max = Math.max(0, frame.total - frame.height);
    if (mode === 'auto' && (!max || (!allowHiddenAuto && !this.hovering && this.drag === undefined && !this.timer))) return;
    const size = max === 0 ? frame.height : Math.max(1, Math.round(frame.height * frame.height / frame.total));
    return { size, head: max === 0 ? 0 : Math.round((frame.height - size) * frame.start / max) };
  }

  mouse(event: TerminalMouseEvent): void {
    const frame = this.frame;
    if (!frame || event.button > 127) return;
    const button = event.button & ~(4 | 8 | 16), row = event.y - frame.row;
    const inside = row >= 0 && row < frame.height && event.x >= 0 && event.x < frame.width;
    if (!event.release && (button === 64 || button === 65)) {
      if (inside) {
        const direction = button === 64 ? -1 : 1;
        this.scroll(direction * this.wheelLines(direction) * ((event.button & 8) === 0 ? 1 : 5));
      }
      return;
    }
    if (this.drag !== undefined && event.release) {
      this.drag = undefined;
      this.hovering = inside && event.x === frame.width - 1;
      this.activity(); this.redraw();
      return;
    }
    const bar = this.scrollbar(true);
    if (this.drag !== undefined && button === 32 && bar) {
      this.dragTo(row, bar);
      return;
    }
    const gutter = Boolean(bar && inside && event.x === frame.width - 1);
    if (!event.release && button === 0 && gutter && bar && frame.total > frame.height) {
      this.clearSelection();
      this.hovering = true;
      this.drag = row >= bar.head && row < bar.head + bar.size ? row - bar.head : Math.floor(bar.size / 2);
      this.dragTo(row, bar);
      return;
    }
    if (!event.release && button === 35 && gutter !== this.hovering) {
      this.hovering = gutter;
      this.activity(); this.redraw();
    }
    if (event.release && button === 0 && this.selection.dragging) {
      this.stopSelectionScroll();
      this.selection.release(this.selectionPoint(frame, event), frame.lines);
      if (this.settings().fullscreenCopyOnSelect !== false) this.copySelection();
      this.redraw();
    } else if (!event.release && button === 32 && this.selection.dragging) {
      this.selection.move(this.selectionPoint(frame, event), frame.lines);
      this.stopSelectionScroll();
      const delta = row <= 0 ? -1 : row >= frame.height - 1 ? 1 : 0;
      if (delta) this.selectionTimer = setInterval(() => {
        this.scroll(delta);
        if (this.frame && this.selection.dragging) {
          this.selection.move(this.selectionPoint(this.frame, event), this.frame.lines);
          this.redraw();
        }
      }, 50).unref();
      this.redraw();
    } else if (!event.release && button === 0) {
      if (inside && !gutter && frame.total > 0 && row >= frame.height - frame.total) {
        this.selection.press(this.selectionPoint(frame, event), frame.lines, performance.now());
        this.redraw();
      } else if (this.clearSelection()) this.redraw();
    }
  }

  highlight(line: string, row: number): string {
    const frame = this.frame;
    const columns = frame && this.selection.columns(frame.start + row - Math.max(0, frame.height - frame.total));
    if (!columns) return line;
    const [before, selected, after] = splitSelectionLine(line, ...columns);
    return selected ? `${before}\x1b[7m${selected}\x1b[27m${after}` : line;
  }

  copyManualSelection(): boolean { return this.settings().fullscreenCopyOnSelect === false && this.copySelection(); }

  private copySelection(): boolean {
    const text = this.frame && this.selection.text(this.frame.lines);
    if (!text || !this.copy) return false;
    this.copy(text);
    return true;
  }

  private selectionPoint(frame: Viewport, event: TerminalMouseEvent) {
    const row = event.y - frame.row - Math.max(0, frame.height - frame.total);
    return { row: frame.start + Math.max(0, Math.min(Math.min(frame.height, frame.total) - 1, row)),
      col: Math.max(0, Math.min(frame.width - 1, event.x)) };
  }

  private stopSelectionScroll(): void { clearInterval(this.selectionTimer); this.selectionTimer = undefined; }
  private clearSelection(): boolean { this.stopSelectionScroll(); return this.selection.clear(); }

  private go(position: number): void {
    const frame = this.frame;
    if (!frame) return;
    const max = Math.max(0, frame.total - frame.height);
    const start = Math.max(0, Math.min(max, position));
    if (frame.start === start) { if (this.drag !== undefined) this.redraw(); return; }
    this.top = start === max ? undefined : start;
    this.activity(); this.redraw();
  }

  private dragTo(row: number, bar: Scrollbar): void {
    const frame = this.frame!;
    const track = frame.height - bar.size;
    if (track > 0) this.go(Math.round((row - this.drag!) / track * (frame.total - frame.height)));
  }

  private activity(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = undefined; this.redraw(); }, 1_000).unref();
  }

  private wheelLines(direction: number): number {
    const setting = this.settings().fullscreenWheelScrollLines ?? 'auto';
    if (setting !== this.wheelSetting) this.time = -Infinity;
    this.wheelSetting = setting;
    if (typeof setting === 'number') return setting;
    if (!this.accelerate) return 1;
    const now = performance.now(), gap = now - this.time;
    this.time = now;
    const continuing = this.direction === direction && gap <= 200;
    this.direction = direction;
    if (!continuing) { this.gap = undefined; this.carry = 0; return 1; }
    if (gap < 5) return 1;
    this.gap = this.gap === undefined ? gap : (this.gap + gap) / 2;
    const lines = Math.min(6, Math.max(1, 100 / this.gap)) + this.carry;
    const whole = Math.floor(lines);
    this.carry = lines - whole;
    return whole;
  }
}
