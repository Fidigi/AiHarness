import { describe, expect, it, vi } from 'vitest';
import { terminalLink, terminalPresentation, TerminalProgress } from './terminal-presentation.js';
import { TerminalUI } from './terminal-ui.js';

describe('physical terminal presentation', () => {
  it('uses explicit or recognized direct-terminal capabilities, refusing multiplexer passthrough', () => {
    expect(terminalPresentation({ TERM: 'xterm-256color' })).toEqual({ links: false, images: false });
    expect(terminalPresentation({ TERM: 'xterm-kitty' }).images).toBe('kitty');
    expect(terminalPresentation({ TERM_PROGRAM: 'iTerm.app' }).images).toBe('iterm2');
    expect(terminalPresentation({ TERM_PROGRAM: 'iTerm.app' }, { showImages: false }).images).toBe(false);
    expect(terminalPresentation({ TERM: 'screen', KITTY_WINDOW_ID: 'fixture' }, { images: 'kitty' }).images).toBe(false);
    expect(terminalPresentation({ TERM: 'xterm-256color' }, { hyperlinks: true }).links).toBe(true);
    expect(terminalPresentation({ TERM: 'xterm-kitty', TERM_PROGRAM: 'kitty' }, { hyperlinks: false }).links).toBe(false);
    expect(terminalPresentation({ TERM: 'tmux-256color', TERM_PROGRAM: 'kitty', TMUX: 'fixture' }, { hyperlinks: true }).links).toBe(false);
  });

  it('never promotes raw OSC, control-bearing targets, credentials or non-HTTP destinations', () => {
    for (const target of ['file:///tmp/a', 'javascript:alert(1)', 'https://secret@example.invalid/', 'https://example.invalid/\x1b\\', 'https://example.invalid/\u202e']) {
      expect(terminalLink('label', target)).toBeUndefined();
    }
    const ui = new TerminalUI({ terminalLinks: () => true });
    const result = ui.renderMarkdown('[docs](https://example.invalid/docs) \x1b]8;;https://forged.invalid\x07[unsafe](file:///tmp/a)');
    expect(result).toContain('\x1b]8;;https://example.invalid/docs\x1b\\');
    expect(result).not.toMatch(/\x1b\]8;;(?:file|https:\/\/forged)/u);
    expect(new TerminalUI().renderMarkdown('[docs](https://example.invalid/docs)')).not.toContain('\x1b]8');
  });

  it('links a complete streamed target split across writes and does not lose trailing text', () => {
    const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const writer = new TerminalUI({ terminalLinks: () => true }).startStreaming();
      writer.write('read [doc'); writer.write('s](https://example.invalid/path'); writer.write(') end'); writer.finish();
      expect(output.mock.calls.map(call => call[0]).join('')).toContain('[docs](\x1b]8;;https://example.invalid/path\x1b\\https://example.invalid/path\x1b]8;;\x1b\\) end');
    } finally { output.mockRestore(); }
  });

  it('keeps progress alive only while active, clears it once and never silently restarts', () => {
    vi.useFakeTimers();
    const write = vi.fn(), progress = new TerminalProgress(write);
    try {
      progress.set(false); progress.set(true); progress.set(true);
      vi.advanceTimersByTime(2_000); progress.set(false); progress.set(false); vi.advanceTimersByTime(5_000);
      expect(write.mock.calls.flat()).toEqual(['\x1b]9;4;3\x07', '\x1b]9;4;3\x07', '\x1b]9;4;3\x07', '\x1b]9;4;0\x07']);
    } finally { progress.set(false); vi.useRealTimers(); }
  });
});
