import type { CacheTranscriptNotice, Message, TokenUsage } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { cacheNoticeText } from './cache-notice-messages';

export function MessageUsage({ message }: { message: Message }) {
  const { locale } = useI18n();
  return <>
    <time dateTime={message.timestamp.toISOString()}>{message.timestamp.toLocaleTimeString()}</time>
    {message.model && <span>{message.model}</span>}
    {message.usage && <span title={messageUsageDetails(message.usage, locale)}>{messageUsageSummary(message.usage, locale)}</span>}
  </>;
}

function messageUsageSummary(usage: TokenUsage, locale: string): string {
  const hasTokens = usage.totalTokens !== undefined || usage.inputTokens !== undefined || usage.outputTokens !== undefined;
  const tokens = usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
  return [hasTokens ? `${tokens.toLocaleString(locale)} tokens` : '', usage.costUsd !== undefined ? `$${usage.costUsd.toFixed(4)}` : '']
    .filter(Boolean).join(' · ');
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
  notices: CacheTranscriptNotice[]; messageId: string; locale: string;
}) {
  return <>{notices.filter(notice => notice.afterEntryId === messageId).map(notice =>
    <aside key={notice.id} className="notice cache-notice" style={{ color: 'var(--text-primary)' }} role="note" data-cache-notice={notice.id}>
      {cacheNoticeText(notice, locale)}
    </aside>)}</>;
}
