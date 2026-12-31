import { getTranscriptNotices, type AgentSettings, type SessionManager, type TranscriptNotice } from '@ai-harness/core';

/** Inert optional presentation; unavailable ancestry omits notices, never guesses or changes warming. */
export async function cliTranscriptNotices(manager: SessionManager, sessionId: string, settings: AgentSettings['notices']) {
  if (!settings || !Object.values(settings).some(Boolean)) return [];
  return formatCliTranscriptNotices(await manager.getActiveBranchEntries(sessionId).catch(() => []), settings);
}

function noticeText(notice: TranscriptNotice): string {
  if (notice.kind === 'reasoning_dropped') return `Reasoning items dropped: ${notice.count}`;
  const cost = notice.costUsd === undefined ? '' : `$${notice.costUsd.toFixed(5)}`;
  if (notice.kind === 'summary_cost') {
    return [notice.source === 'compaction' ? 'Compaction' : 'Branch summary',
      notice.tokens === undefined ? '' : `${notice.tokens} tokens`, cost].filter(Boolean).join(' · ');
  }
  return [notice.kind === 'cache_warm' ? 'Cache warmed' : 'Cache miss',
    notice.missedTokens === undefined ? '' : `${notice.missedTokens} tokens`, cost,
    notice.modelChanged ? 'model changed' : '',
    notice.idleMinutes === undefined ? '' : `${notice.idleMinutes} idle minutes`,
  ].filter(Boolean).join(' · ');
}

export function formatCliTranscriptNotices(entries: Parameters<typeof getTranscriptNotices>[0], settings: AgentSettings['notices']) {
  if (!settings || !Object.values(settings).some(Boolean)) return [];
  return getTranscriptNotices(entries, settings).slice(-500).map(notice => ({ ...notice, content: noticeText(notice) }));
}
