import type { SessionEntry } from '../sessions/session-manager.js';
import type { TokenUsage } from '../types/index.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import { getPublishedModelMetadata } from './model-metadata.js';

export interface CacheWarmUsage { provider: string; model: string; usage: TokenUsage; extensionOverride?: boolean }
export function getCacheWarmUsage(entry: SessionEntry): CacheWarmUsage | undefined {
  if (entry.type !== 'custom' || entry.customType !== 'provider.cache_warm') return undefined;
  try {
    const data = copySessionCustomValue(entry.data, 8192) as CacheWarmUsage;
    if (!data || typeof data.provider !== 'string' || typeof data.model !== 'string' || !data.usage
      || typeof data.usage !== 'object' || Object.entries(data.usage).some(([key, value]) =>
        !['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'totalTokens', 'costUsd'].includes(key)
        || typeof value !== 'number' || !Number.isFinite(value) || value < 0)) return undefined;
    return data;
  } catch { return undefined; }
}
export interface CacheTranscriptNotice {
  id: string;
  afterEntryId: string;
  kind: 'cache_warm' | 'cache_miss';
  costUsd?: number;
  missedTokens?: number;
  modelChanged?: boolean;
  idleMinutes?: number;
}
export type TranscriptNotice = CacheTranscriptNotice | {
  id: string;
  afterEntryId: string;
} & ({ kind: 'summary_cost'; source: 'compaction' | 'branch_summary'; tokens?: number; costUsd?: number }
  | { kind: 'reasoning_dropped'; count: number });

export const TRANSCRIPT_NOTICE_SETTING = {
  cache_miss: 'cacheMisses', cache_warm: 'cacheWarming', summary_cost: 'compactionCosts', reasoning_dropped: 'reasoningDrops',
} as const satisfies Record<TranscriptNotice['kind'], string>;
export type TranscriptNoticeSettings = Record<(typeof TRANSCRIPT_NOTICE_SETTING)[TranscriptNotice['kind']], boolean>;

/** Derive notices on the selected ancestry without adding messages or changing accounting. */
export function getTranscriptNotices(entries: readonly SessionEntry[], settings: Partial<TranscriptNoticeSettings>): TranscriptNotice[] {
  const notices: TranscriptNotice[] = [];
  let previous: { tokens: number; provider: string; model: string; timestamp: number; cached: boolean } | undefined;
  let previousDrop: { family: string; count: number } | undefined;
  let anchor: string | undefined;
  for (const entry of new Map(entries.map(entry => [entry.id, entry])).values()) {
    if (entry.type === 'message' && (entry.role === 'user' || entry.role === 'assistant')) anchor = entry.id;
    if (entry.type === 'compaction' || entry.type === 'branch_summary') {
      const summaryAnchor = anchor ?? (entry.type === 'compaction' ? entry.firstKeptEntryId : undefined);
      if (settings.compactionCosts && summaryAnchor && entry.usage) {
        const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, totalTokens, costUsd } = entry.usage;
        const counters = [inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens].filter(knownAmount);
        const tokens = knownAmount(totalTokens) ? totalTokens : counters.length ? counters.reduce((a, b) => a + b, 0) : undefined;
        if (knownAmount(tokens) || knownAmount(costUsd)) notices.push({ id: entry.id, afterEntryId: summaryAnchor,
          kind: 'summary_cost', source: entry.type, ...(knownAmount(tokens) ? { tokens } : {}), ...(knownAmount(costUsd) ? { costUsd } : {}) });
      }
      previous = undefined;
      continue;
    }
    const message = entry.type === 'message' && entry.role === 'assistant' ? entry : undefined;
    if (settings.reasoningDrops && message && !message.metadata?.outputError) {
      const family = message.api === 'anthropic-messages' ? 'anthropic' : message.api?.endsWith('-responses') ? 'responses' : undefined;
      const count = message.metadata?.reasoningDrops;
      const dropped = family && typeof count === 'number' && Number.isSafeInteger(count) && count > 0 && count <= 4096
        ? { family, count } : undefined;
      if (dropped && (dropped.family !== previousDrop?.family || dropped.count > previousDrop.count)) {
        notices.push({ id: `reasoning-drop:${entry.id}`, afterEntryId: entry.id, kind: 'reasoning_dropped', count: dropped.count });
      }
      previousDrop = dropped;
    }
    if (!settings.cacheMisses && !settings.cacheWarming) continue;
    const warmed = getCacheWarmUsage(entry);
    if (!warmed && !message) continue;
    const usage = warmed?.usage ?? message?.usage;
    if (!usage) continue;
    const provider = warmed?.provider ?? message?.provider, model = warmed?.model ?? message?.model;
    if (!provider || !model) continue;
    const tokens = (usage.inputTokens ?? 0) + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
    const cache = (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
    if (settings.cacheWarming && warmed && anchor) notices.push({ id: entry.id, afterEntryId: anchor, kind: 'cache_warm',
      ...(usage.costUsd !== undefined ? { costUsd: usage.costUsd } : {}) });
    if (settings.cacheMisses && message && previous && tokens > 0 && (cache > 0 || previous.cached)) {
      const missedTokens = Math.max(0, Math.min(previous.tokens, tokens) - (usage.cacheReadTokens ?? 0));
      const pricing = getPublishedModelMetadata(provider, model)?.pricing;
      const paid = (usage.inputTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
      const paidCost = usage.costUsd !== undefined && pricing?.outputPerMillion !== undefined && pricing.cacheReadPerMillion !== undefined
        ? Math.max(0, usage.costUsd - ((usage.outputTokens ?? 0) * pricing.outputPerMillion
          + (usage.cacheReadTokens ?? 0) * pricing.cacheReadPerMillion) / 1_000_000)
        : ((usage.inputTokens ?? 0) * (pricing?.inputPerMillion ?? 0)
          + (usage.cacheWriteTokens ?? 0) * (pricing?.cacheWritePerMillion ?? 0)) / 1_000_000;
      const costUsd = pricing && paid > 0 ? missedTokens * Math.max(0,
        paidCost * 1_000_000 / paid - (pricing.cacheReadPerMillion ?? 0)) / 1_000_000 : undefined;
      if (missedTokens > 1024 && (missedTokens >= 20_000 || (costUsd ?? 0) >= 0.1)) {
        const idle = Math.max(0, entry.timestamp - previous.timestamp);
        notices.push({ id: `cache-miss:${entry.id}`, afterEntryId: entry.id, kind: 'cache_miss', missedTokens,
          ...(costUsd !== undefined ? { costUsd } : {}),
          ...(previous.model !== model || previous.provider !== provider ? { modelChanged: true } : {}),
          ...(idle > 300_000 ? { idleMinutes: Math.floor(idle / 60_000) } : {}),
        });
      }
    }
    if (tokens > 0) previous = { tokens, provider, model, timestamp: entry.timestamp,
      cached: cache > 0 || Boolean(warmed) || previous?.cached === true };
  }
  return notices;
}

function knownAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Existing CLI/SDK cache-only projection. */
export function getCacheTranscriptNotices(entries: readonly SessionEntry[]): CacheTranscriptNotice[] {
  return getTranscriptNotices(entries, { cacheMisses: true, cacheWarming: true }).filter(
    (notice): notice is CacheTranscriptNotice => notice.kind === 'cache_miss' || notice.kind === 'cache_warm');
}
