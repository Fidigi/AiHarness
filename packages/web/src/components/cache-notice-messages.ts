import type { TranscriptNotice } from '@ai-harness/core';

export function cacheNoticeMessages(locale: string) {
  return locale.startsWith('fr') ? {
    title: 'Notices de conversation',
    labels: { cacheMisses: 'Cache non réutilisé', cacheWarming: 'Réchauffage du cache',
      compactionCosts: 'Coût des résumés', reasoningDrops: 'Raisonnement écarté' },
    help: 'Réglages globaux d’affichage, modifiables par projet. Sans effet sur le réchauffage, les résumés ou la facturation.',
    warm: 'Cache réchauffé', miss: 'Cache manqué', tokens: 'tokens', changed: 'modèle changé', idle: 'min d’inactivité',
    compact: 'Coût de la synthèse', branch: 'Coût du résumé de branche', dropped: 'Blocs de raisonnement écartés\u00a0:',
  } : {
    title: 'Transcript notices',
    labels: { cacheMisses: 'Cache misses', cacheWarming: 'Cache warming', compactionCosts: 'Summary costs', reasoningDrops: 'Reasoning drops' },
    help: 'Global display settings. Projects can override them. No effect on warming, summaries, or billing.',
    warm: 'Cache warmed', miss: 'Cache miss', tokens: 'tokens', changed: 'model changed', idle: 'idle minutes',
    compact: 'Compaction cost', branch: 'Branch summary cost', dropped: 'Reasoning items dropped:',
  };
}

export function transcriptCost(cost: number | undefined): string {
  return typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
    ? `$${cost.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 21 })}` : '';
}

export function cacheNoticeText(notice: TranscriptNotice, locale: string): string {
  const text = cacheNoticeMessages(locale);
  if (notice.kind === 'reasoning_dropped') return `${text.dropped} ${notice.count.toLocaleString(locale)}`;
  const cost = notice.kind === 'cache_miss' && notice.costUsd !== undefined
    ? `≈${transcriptCost(Number(notice.costUsd.toPrecision(12)))}` : transcriptCost(notice.costUsd);
  if (notice.kind === 'summary_cost') return [notice.source === 'compaction' ? text.compact : text.branch,
    notice.tokens === undefined ? '' : `${notice.tokens.toLocaleString(locale)} ${text.tokens}`, cost].filter(Boolean).join(' · ');
  return [notice.kind === 'cache_warm' ? text.warm : text.miss,
    notice.missedTokens === undefined ? '' : `${notice.missedTokens.toLocaleString(locale)} ${text.tokens}`,
    cost,
    notice.modelChanged ? text.changed : '',
    notice.idleMinutes === undefined ? '' : `${notice.idleMinutes} ${text.idle}`,
  ].filter(Boolean).join(' · ');
}
