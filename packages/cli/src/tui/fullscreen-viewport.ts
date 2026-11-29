import type { AgentSettings } from '@ai-harness/core';
import type { TerminalMouseEvent } from '../utils/keypress-gate.js';

type Preferences = Pick<AgentSettings, 'fullscreenScrollbar' | 'fullscreenWheelScrollLines' | 'fullscreenCopyOnSelect'>;
interface Viewport { width: number; row: number; height: number; total: number; start: number }
interface Scrollbar { head: number; size: number }

export class FullscreenViewport {
  private top?: number;
  private frame?: Viewport;
  private drag?: number;
  private hovering = false;
  private timer?: ReturnType<typeof setTimeout>;
  private time = -Infinity;
  private direction = 0;
  private gap?: number;
  private carry = 0;
  private wheelSetting?: AgentSettings['fullscreenWheelScrollLines'];
  private readonly accelerate = process.platform !== 'darwin' || ['SSH_CONNECTION', 'SSH_CLIENT', 'SSH_TTY'].some(key => process.env[key] !== undefined);

  constructor(private readonly settings: () => Preferences, private readonly redraw: () => void) {}

  layout(width: number, row: number, height: number, total: number, covered: boolean): number {
    const max = Math.max(0, total - height);
    const start = Math.min(max, this.top ?? max);
    if (!this.frame || this.frame.width !== width || this.frame.row !== row || this.frame.height !== height || covered) {
      this.drag = undefined;
      this.hovering = false;
    }
    this.frame = covered ? undefined : { width, row, height, total, start };
    return start;
  }

  stop(): void {
    this.frame = undefined;
    this.drag = undefined;
    this.hovering = false;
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
      this.hovering = true;
      this.drag = row >= bar.head && row < bar.head + bar.size ? row - bar.head : Math.floor(bar.size / 2);
      this.dragTo(row, bar);
      return;
    }
    if (!event.release && button === 35 && gutter !== this.hovering) {
      this.hovering = gutter;
      this.activity(); this.redraw();
    }
  }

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
