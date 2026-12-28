import type { Message, TokenUsage, TranscriptNotice } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { cacheNoticeText, transcriptCost } from './cache-notice-messages';
import { Icon } from './Icon';
import './transcript-notices.css';

export function MessageUsage({ message }: { message: Message }) {
  const { locale } = useI18n();
  const usage = message.usage;
  const details = usage && messageUsageDetails(usage, locale);
  const summary = usage && [usage.totalTokens === undefined ? details : `${usage.totalTokens.toLocaleString(locale)} tokens`,
    transcriptCost(usage.costUsd)].filter(Boolean).join(' · ');
  return <>
    <time dateTime={message.timestamp.toISOString()}>{message.timestamp.toLocaleTimeString()}</time>
    {message.model && <span>{message.model}</span>}
    {summary && <span className="message-usage" title={details || undefined}>{summary}</span>}
  </>;
}

function messageUsageDetails(usage: TokenUsage, locale: string): string {
  const [input, output, read, write] = locale === 'fr'
    ? ['en entrée', 'en sortie', 'lus du cache', 'écrits dans le cache']
    : ['input', 'output', 'cache read', 'cache write'];
  return [
    usage.inputTokens !== undefined ? `${usage.inputTokens.toLocaleString(locale)} ${input}` : '',
    usage.outputTokens !== undefined ? `${usage.outputTokens.toLocaleString(locale)} ${output}` : '',
    usage.cacheReadTokens !== undefined ? `${usage.cacheReadTokens.toLocaleString(locale)} ${read}` : '',
    usage.cacheWriteTokens !== undefined ? `${usage.cacheWriteTokens.toLocaleString(locale)} ${write}` : '',
  ].filter(Boolean).join(' · ');
}

export default function CacheNotices({ notices, messageId, locale }: {
  notices: TranscriptNotice[]; messageId: string; locale: string;
}) {
  return <>{notices.filter(notice => notice.afterEntryId === messageId).map(notice =>
    <aside key={notice.id} className="cache-notice" role="note" data-notice-kind={notice.kind}>
      <Icon name={notice.kind === 'cache_warm' ? 'clock' : 'info'} /><span>{cacheNoticeText(notice, locale)}</span>
    </aside>)}</>;
}
