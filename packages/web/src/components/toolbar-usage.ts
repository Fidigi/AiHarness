import type { SessionInfo } from '../services/api';

export function knownNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function estimatedContext(info: Pick<SessionInfo, 'estimatedContextTokens' | 'contextWindowTokens'>) {
  const used = info.estimatedContextTokens, window = info.contextWindowTokens;
  if (!knownNumber(used) || !knownNumber(window) || window === 0) return;
  const percent = used / window * 100;
  return Number.isFinite(percent) ? { used, window, percent } : undefined;
}

export function toolbarUsage(info: Pick<SessionInfo, 'estimatedContextTokens' | 'contextWindowTokens' | 'usage'> | undefined, locale: string) {
  if (!info) return [];
  const { usage } = info;
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const count = (kind: 'input' | 'output' | 'read' | 'write', value?: number) => knownNumber(value) && value > 0
    ? [{ kind, text: compact.format(value), exact: value.toLocaleString(locale) }] : [];
  const cost = usage?.costUsd, context = estimatedContext(info);
  return [
    ...count('input', usage?.inputTokens), ...count('output', usage?.outputTokens),
    ...count('read', usage?.cacheReadTokens), ...count('write', usage?.cacheWriteTokens),
    ...(knownNumber(cost) && cost > 0 ? [{ kind: 'cost' as const, text: cost < .0001 ? '<$0.0001' : `$${cost.toFixed(4)}`, exact: `$${cost}` }] : []),
    ...(context ? [{ kind: 'context' as const, text: `≈${Math.round(context.percent)}%`, capacity: compact.format(context.window),
      exact: `≈${context.used.toLocaleString(locale)} / ${context.window.toLocaleString(locale)} (${context.percent.toFixed(1)}%)`,
      pressure: context.percent > 90 ? 'high' : context.percent > 70 ? 'elevated' : undefined }] : []),
  ];
}
