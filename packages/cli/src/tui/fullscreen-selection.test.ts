import { describe, expect, it } from 'vitest';
import { FullscreenSelection, splitSelectionLine } from './fullscreen-selection.js';

const lines = ['prefix e\u0301🙂中', 'two words'];

describe('fullscreen cell selection', () => {
  it('takes whole graphemes when dragging backward from a wide continuation cell', () => {
    const selection = new FullscreenSelection();
    selection.press({ row: 1, col: 2 }, lines, 0);
    selection.release({ row: 0, col: 9 }, lines);
    expect(selection.text(lines)).toBe('🙂中\ntwo');
    expect(splitSelectionLine('\x1b[32me\u0301🙂中\x1b[0m', 2, 3)).toEqual(['e\u0301', '🙂', '中']);
  });

  it('distinguishes a click from word/line multi-click selection and forgets a retired range', () => {
    const selection = new FullscreenSelection(), point = { row: 1, col: 4 };
    for (const [at, expected] of [[0, undefined], [100, 'words'], [200, 'two words']] as const) {
      selection.press(point, lines, at);
      selection.release(point, lines);
      expect(selection.text(lines)).toBe(expected);
    }
    expect(selection.clear()).toBe(true);
    expect(selection.text(lines)).toBeUndefined();
  });
});
