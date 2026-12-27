import type { SessionInfo } from '../services/api';
import type { TranslationFunction } from '../i18n/types';
import { registerFeatureLocaleMessages } from '../i18n/registry';
import { useTranscriptCopy } from '../hooks/useTranscriptCopy';
import { Icon } from './Icon';
import { estimatedContext, knownNumber } from './toolbar-usage';

registerFeatureLocaleMessages({
  en: { 'session.copyField': 'Copy: {field}', 'session.fieldCopied': 'Copied.', 'session.fieldCopyFailed': 'Could not copy.',
    'session.contextEstimate': 'Estimated context (used / window)' },
  fr: { 'session.copyField': 'Copier : {field}', 'session.fieldCopied': 'Copié.', 'session.fieldCopyFailed': 'Copie impossible.',
    'session.contextEstimate': 'Contexte estimé (utilisé / fenêtre)' },
});

function CopyField({ field, value, t }: { field: string; value: string; t: TranslationFunction }) {
  const { copy, copyStatus } = useTranscriptCopy();
  return <>
    <button type="button" aria-label={t('session.copyField', { field })} onClick={() => void copy(value)}>{t('chat.copy')}</button>
    <small role="status" className="info-copy-status">{copyStatus && t(copyStatus === 'copied' ? 'session.fieldCopied' : 'session.fieldCopyFailed')}</small>
  </>;
}

function formatDuration(durationMs: number): string {
  const seconds = Math.max(0, Math.round(durationMs / 1_000));
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return `${hours ? `${hours}h ` : ''}${minutes}m ${seconds % 60}s`;
}

export default function SessionInfoPanel({ info, branch, close, t }: {
  info: SessionInfo; branch?: string; close: () => void; t: TranslationFunction;
}) {
  const context = estimatedContext(info);
  const value = (count?: number) => knownNumber(count) ? count : '—';
  return <aside className="session-info" aria-label={t('session.info')}>
    <button className="info-close" onClick={close} aria-label={t('common.close')}><Icon name="close" /></button>
    <dl>
      <dt>ID</dt><dd>{info.id} <CopyField field="ID" value={info.id} t={t} /></dd>
      <dt>{t('session.file')}</dt><dd>{info.file} <CopyField field={t('session.file')} value={info.file} t={t} /></dd>
      <dt>{t('workspace.label')}</dt><dd>{info.cwd || '—'} {info.cwd && <CopyField field={t('workspace.label')} value={info.cwd} t={t} />}</dd>
      <dt>{t('session.gitBranch')}</dt><dd>{info.gitBranch || branch || '—'}</dd>
      <dt>{t('session.model')}</dt><dd>{[info.provider, info.model].filter(Boolean).join(' / ') || '—'}</dd>
      <dt>{t('session.duration')}</dt><dd>{formatDuration(info.durationMs)}</dd>
      <dt>{t('session.messages')}</dt><dd>{info.counts.total} ({info.counts.user} {t('session.users')} / {info.counts.assistant} {t('session.assistants')})</dd>
      <dt>{t('session.tools')}</dt><dd>{info.counts.toolCalls} / {info.counts.toolResults} {t('session.callsAndResults')}</dd>
      <dt>{t('session.tokens')}</dt><dd>{value(info.usage?.totalTokens)} ({value(info.usage?.inputTokens)} / {value(info.usage?.outputTokens)})</dd>
      <dt>{t('session.contextEstimate')}</dt><dd>{knownNumber(info.estimatedContextTokens) ? `≈${info.estimatedContextTokens}` : '—'} / {value(info.contextWindowTokens)}{context ? ` (${context.percent.toFixed(1)}%)` : ''}</dd>
      <dt>{t('session.cache')}</dt><dd>{value(info.usage?.cacheReadTokens)} / {value(info.usage?.cacheWriteTokens)}{info.cacheHitRate === undefined ? '' : ` · ${(info.cacheHitRate * 100).toFixed(1)}%`}</dd>
      <dt>{t('session.cost')}</dt><dd>{knownNumber(info.usage?.costUsd) ? `$${info.usage.costUsd.toFixed(6)}` : '—'}</dd>
    </dl>
    <a href={`/api/sessions/${encodeURIComponent(info.id)}/export?format=json`} download>{t('session.export')}</a>
  </aside>;
}
