import type { SessionInfo } from '../services/api';
import type { TranslationFunction } from '../i18n/types';
import { Icon } from './Icon';
import './session-info-panel.css';

function formatDuration(durationMs: number): string {
  const seconds = Math.max(0, Math.round(durationMs / 1_000));
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return `${hours ? `${hours}h ` : ''}${minutes}m ${seconds % 60}s`;
}

export default function SessionInfoPanel({ info, branch, close, t }: {
  info: SessionInfo; branch?: string; close: () => void; t: TranslationFunction;
}) {
  return <aside className="session-info" aria-label={t('session.info')}>
    <button className="info-close" onClick={close} aria-label={t('common.close')}><Icon name="close" /></button>
    <dl>
      <dt>ID</dt><dd>{info.id} <button onClick={() => void navigator.clipboard?.writeText(info.id)}>{t('chat.copy')}</button></dd>
      <dt>{t('session.file')}</dt><dd>{info.file} <button onClick={() => void navigator.clipboard?.writeText(info.file)}>{t('chat.copy')}</button></dd>
      <dt>{t('workspace.label')}</dt><dd>{info.cwd || '—'} {info.cwd && <button onClick={() => void navigator.clipboard?.writeText(info.cwd!)}>{t('chat.copy')}</button>}</dd>
      <dt>{t('session.gitBranch')}</dt><dd>{info.gitBranch || branch || '—'}</dd>
      <dt>{t('session.model')}</dt><dd>{[info.provider, info.model].filter(Boolean).join(' / ') || '—'}</dd>
      <dt>{t('session.duration')}</dt><dd>{formatDuration(info.durationMs)}</dd>
      <dt>{t('session.messages')}</dt><dd>{info.counts.total} ({info.counts.user} {t('session.users')} / {info.counts.assistant} {t('session.assistants')})</dd>
      <dt>{t('session.tools')}</dt><dd>{info.counts.toolCalls} / {info.counts.toolResults} {t('session.callsAndResults')}</dd>
      <dt>{t('session.tokens')}</dt><dd>{info.usage?.totalTokens ?? '—'} ({info.usage?.inputTokens ?? 0} / {info.usage?.outputTokens ?? 0})</dd>
      <dt>{t('session.contextWindow')}</dt><dd>{info.contextUsedTokens ?? '—'} / {info.contextWindowTokens ?? '—'}{info.contextUtilization === undefined ? '' : ` (${(info.contextUtilization * 100).toFixed(1)}%)`}</dd>
      <dt>{t('session.cache')}</dt><dd>{info.usage?.cacheReadTokens ?? 0} / {info.usage?.cacheWriteTokens ?? 0}{info.cacheHitRate === undefined ? '' : ` · ${(info.cacheHitRate * 100).toFixed(1)}%`}</dd>
      <dt>{t('session.cost')}</dt><dd>{info.usage?.costUsd === undefined ? '—' : `$${info.usage.costUsd.toFixed(6)}`}</dd>
    </dl>
    <a href={`/api/sessions/${encodeURIComponent(info.id)}/export?format=json`} download>{t('session.export')}</a>
  </aside>;
}
