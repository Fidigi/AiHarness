import type { TokenUsage } from '../types/index.js';
import type { SessionEntry } from './session-manager.js';
import { copySessionCustomValue } from './session-custom-data.js';

export const EXTERNAL_USAGE_TYPE = 'extension.external_usage';
export const externalUsageCounters = ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','totalTokens'] as const;
export interface ExternalUsageReceipt {
  /** Stable transaction ID in this conversation. Do not send credentials or raw vendor payloads. */
  readonly id: string;
  readonly usage: Readonly<TokenUsage & { costUsd: number }>;
}

export function copyExternalUsageReceipt(value: unknown): ExternalUsageReceipt {
  const row = copySessionCustomValue(value, 2048, true) as ExternalUsageReceipt | undefined;
  if (!row || typeof row.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(row.id)
    || Object.keys(row).length !== 2 || !row.usage || typeof row.usage !== 'object' || Array.isArray(row.usage)
    || !Number.isFinite(row.usage.costUsd) || row.usage.costUsd < 0 || row.usage.costUsd > Number.MAX_SAFE_INTEGER
    || Object.entries(row.usage).some(([key, count]) => key !== 'costUsd'
      && (!externalUsageCounters.some(field => field === key) || !Number.isSafeInteger(count) || count < 0))) {
    throw new Error('Invalid external usage receipt.');
  }
  return Object.freeze({ id:row.id, usage:Object.freeze(row.usage) });
}

export function readExternalUsageReceipt(entry: SessionEntry): ExternalUsageReceipt | undefined {
  if (entry.type !== 'custom' || entry.customType !== EXTERNAL_USAGE_TYPE) return;
  try { return copyExternalUsageReceipt(entry.data); }
  catch { return undefined; }
}
