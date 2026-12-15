import type readline from 'readline';

/** Keep raw Escape decoding responsive while allowing a short split-key grace period. */
export const TERMINAL_ESCAPE_CODE_TIMEOUT_MS = 25;

/**
 * Grace period for terminals that surface Alt+Enter as separate Escape and
 * Enter keypresses instead of one modified Enter event.
 */
export const TERMINAL_ESCAPE_GRACE_MS = 100;

/** Terminal-only Escape disambiguation; agent cancellation remains application-owned. */
export class TerminalEscapeSequence {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private presses: number[] = [];

  constructor(
    private readonly onEscape: (presses: readonly number[]) => void,
    private readonly graceMs = TERMINAL_ESCAPE_GRACE_MS,
  ) {}

  deferEscape(sequence?: string, idle = true): void {
    const now = performance.now();
    // Readline can decode two adjacent Escape bytes as one meta-Escape.
    const presses = idle ? [...this.presses, ...(sequence === '\x1b\x1b' ? [now, now] : [now])].slice(-2) : [];
    this.cancel();
    this.presses = presses;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.presses = [];
      this.onEscape(presses);
    }, this.graceMs);
  }

  /** Inspect pending interpretation without stealing the native driver's timer/key. */
  isFollowingEnter(key: readline.Key): boolean {
    return this.timer !== undefined && (key.name === 'return' || key.name === 'enter') && !key.ctrl && !key.shift;
  }

  consumeFollowingKey(key: readline.Key): boolean {
    const enter = this.isFollowingEnter(key);
    this.cancel();
    return enter;
  }

  cancel(): void {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.presses = [];
  }
}
