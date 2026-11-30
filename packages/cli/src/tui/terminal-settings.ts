import type { AgentSettings } from '@ai-harness/core';

/** Accepted storage fields without a CLI consumer. Never present them as effective behavior. */
export const UNSUPPORTED_CLI_SETTINGS = [
  'lastChangelogVersion',
  'enableInstallTelemetry', 'enableAnalytics', 'trackingId', 'deviceId', 'warnings',
] as const satisfies readonly (keyof AgentSettings)[];

export type TerminalLayoutSettings = Pick<AgentSettings, 'editorPaddingX' | 'outputPad' | 'autocompleteMaxVisible' | 'showHardwareCursor' | 'hideThinkingBlock' | 'markdown'>;

export function commonCompletion(candidates: readonly string[]): string {
  let prefix = candidates[0] ?? '';
  for (const value of candidates.slice(1)) {
    let length = 0;
    while (length < prefix.length && value[length] === prefix[length]) length++;
    prefix = prefix.slice(0, length);
    if (!prefix) break;
  }
  return prefix;
}

export function boundedCompletionCandidates(candidates: string[], max: number): string[] {
  if (candidates.length <= max) return candidates;
  const prefix = commonCompletion(candidates), visible = candidates.slice(0, max - 1);
  const visiblePrefix = commonCompletion(visible);
  // Preserve a witness for the common prefix, so a display limit never completes a different command.
  const witness = visiblePrefix === prefix ? undefined : candidates.find(candidate => candidate[prefix.length] !== visiblePrefix[prefix.length]);
  return [...visible, witness ?? candidates[max - 1]!];
}

export function unsupportedCliSettings(settings: AgentSettings): string[] {
  return [...UNSUPPORTED_CLI_SETTINGS.filter(field => settings[field] !== undefined),
    ...(settings.markdown?.mermaid === undefined ? [] : ['markdown.mermaid']),
    ...(['clearOnShrink', 'trueColor'] as const)
      .filter(field => settings.terminal?.[field] !== undefined).map(field => `terminal.${field}`)];
}
