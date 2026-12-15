import { describe, expect, it } from 'vitest';
import { boundedCompletionCandidates, commonCompletion, unsupportedCliSettings } from './terminal-settings.js';

it('caps visible completion without changing the longest shared prefix', () => {
  const matches = ['/prefix-a', '/prefix-b', '/prefix-c', '/preview'];
  const visible = boundedCompletionCandidates(matches, 3);
  expect(visible).toEqual(['/prefix-a', '/prefix-b', '/preview']);
  expect(commonCompletion(visible)).toBe(commonCompletion(matches));
});

describe('terminal stored-only settings projection', () => {
  it('accepts layout fields without hiding the separate stored-only groups', () => {
    expect(unsupportedCliSettings({ editorPaddingX: 2, showHardwareCursor: false, hideThinkingBlock: true,
      outputPad: 0, autocompleteMaxVisible: 3, markdown: { codeBlockIndent: '.' }, terminal: { clearOnShrink: true } })).toEqual(['terminal.clearOnShrink']);
  });
  it('does not describe effective image preparation or blocking settings as stored-only', () => {
    expect(unsupportedCliSettings({ images: { autoResize: false } })).toEqual([]);
    expect(unsupportedCliSettings({ images: { autoResize: true, blockImages: true } })).toEqual([]);
  });
  it('does not describe implemented cache warming as stored-only', () => {
    for (const cacheWarming of ['off', 'streaming', 'idle'] as const) {
      expect(unsupportedCliSettings({ cacheWarming })).toEqual([]);
    }
  });
  it('consumes the Anthropic warning setting without enabling telemetry', () => {
    expect(unsupportedCliSettings({ warnings: { anthropicExtraUsage: false }, enableInstallTelemetry: true, enableAnalytics: true }))
      .toEqual(['enableInstallTelemetry', 'enableAnalytics']);
  });
  it('does not describe the historical cache-notice control as stored-only', () => {
    expect(unsupportedCliSettings({ cacheWarming: 'streaming', showCacheMissNotices: false })).toEqual([]);
  });
});
