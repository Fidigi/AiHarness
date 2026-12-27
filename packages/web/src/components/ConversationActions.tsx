import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@ai-harness/core';
import { getSessionInfo, type SessionInfo } from '../services/api';
import { toolbarUsage } from './toolbar-usage';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';
import { registerFeatureLocaleMessages } from '../i18n/registry';
import './conversation-actions.css';
import './session-info-panel.css';

registerFeatureLocaleMessages({
  en: { 'chat.moreActions': 'More conversation actions', 'chat.openActionPanel': 'Open panel: {panel}',
    'session.metric.input': 'Input tokens', 'session.metric.output': 'Output tokens', 'session.metric.read': 'Cache read tokens',
    'session.metric.write': 'Cache write tokens', 'session.metric.cost': 'Cost', 'session.metric.context': 'Estimated context', 'session.retryInfo': 'Retry' },
  fr: { 'chat.moreActions': 'Autres actions de conversation', 'chat.openActionPanel': 'Panneau ouvert : {panel}',
    'session.metric.input': 'Tokens en entrée', 'session.metric.output': 'Tokens en sortie', 'session.metric.read': 'Tokens lus du cache',
    'session.metric.write': 'Tokens écrits dans le cache', 'session.metric.cost': 'Coût', 'session.metric.context': 'Contexte estimé', 'session.retryInfo': 'Réessayer' },
});

const SessionInfoPanel = lazy(() => import('./SessionInfoPanel'));
export type TopPanel = 'branches' | 'context' | 'tools' | 'info' | 'map' | 'agents';

export default function ConversationActions({ active, toggle, closeTop, dismissTop, previous, next, navigation, side, sideOpen, map,
  session, branch, busy }: {
  active?: TopPanel; closeTop: () => void; dismissTop: () => void; toggle: (panel: TopPanel) => void; previous?: () => void; next?: () => void;
  navigation: boolean; side?: () => void; sideOpen: boolean; map: boolean;
  session: Pick<Session, 'id' | 'cwd' | 'updatedAt' | 'messages'> & { messagePage?: { total: number } }; branch?: string; busy: boolean;
}) {
  const { t, locale } = useI18n();
  const { id, cwd } = session;
  const revision = session.updatedAt.getTime();
  const total = session.messagePage?.total ?? session.messages.length;
  const readInfo = active === 'info' || (!busy && total > 0);
  const [info, setInfo] = useState<SessionInfo | null>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!readInfo) return;
    const request = new AbortController();
    // A replayed mount must retire before it spends a protected read.
    const start = window.setTimeout(() => {
      void getSessionInfo(id, request.signal).then(({ data }) => {
        if (!request.signal.aborted) setInfo(data?.id === id && (!data.cwd || data.cwd === cwd) ? data : null);
      });
    }, 0);
    return () => { window.clearTimeout(start); request.abort(); };
  }, [readInfo, id, cwd, revision, retry]);
  const usage = toolbarUsage(info ?? undefined, locale);
  const hasCells = usage.some(cell => cell.kind !== 'write');
  const compactCells = usage.some(cell => cell.kind !== 'read' && cell.kind !== 'write');
  const exact = usage.map(cell => `${t(`session.metric.${cell.kind}`)}: ${cell.exact}`).join(' · ');
  const cells = <span className="session-toolbar-metrics" aria-hidden="true">{usage.filter(cell => cell.kind !== 'write').map(cell =>
    <span key={cell.kind} data-metric={cell.kind} data-pressure={'pressure' in cell ? cell.pressure : undefined}>
      {{ input: '↑', output: '↓', read: '↺', write: '', cost: '', context: '' }[cell.kind]}{cell.text}
      {'capacity' in cell && <span className="session-metric-capacity"> / {cell.capacity}</span>}
    </span>)}</span>;
  const [more, setMore] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = active === 'branches' ? t('session.branches') : active === 'context' ? t('chat.context')
    : active === 'tools' ? t('chat.tools') : active === 'info' ? t('session.info') : active === 'map' ? t('chat.minimap') : undefined;
  const close = () => { setMore(false); trigger.current?.focus(); };
  useEscapeLayer(more, 'menu', close, trigger);
  const action = (label: string, icon: Parameters<typeof Icon>[0]['name'], run?: () => void, expanded?: boolean,
    metrics?: ReactNode) =>
    <button type="button" className="toolbar-button" disabled={!run} aria-label={label} aria-expanded={expanded}
      title={metrics ? exact : undefined} aria-description={metrics ? exact : undefined}
      onClick={() => { if (more) close(); run?.(); }}><Icon name={icon} />
      {more && <span className="conversation-action-label" aria-hidden="true">{label}</span>}
      {!more && metrics}
    </button>;
  return <div className="conversation-actions" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setMore(false);
  }}>
    <button type="button" className="conversation-more" aria-label={t('chat.moreActions')} aria-controls="conversation-actions-list"
      aria-expanded={more} aria-description={panel ? t('chat.openActionPanel', { panel }) : undefined}
      ref={trigger} onClick={() => { if (!more) closeTop(); setMore(!more); }}>
      <Icon name="more" />{panel && <span className="conversation-panel-mark" aria-hidden="true" />}
    </button>
    {compactCells && !more && <button type="button" className="conversation-stats-compact" aria-label={t('session.info')}
      aria-expanded={active === 'info'} title={exact} aria-description={exact} onClick={() => toggle('info')}>{cells}</button>}
    <nav id="conversation-actions-list" className="conversation-actions-list" aria-label={t('chat.mobileActions')} data-open={more}>
      {navigation && <div role="group" aria-label={t('session.navigation')} className="session-navigation">
        {action(t('session.previous'), 'arrow-left', previous)}{action(t('session.next'), 'arrow-right', next)}
      </div>}
      {side && action(t('side.title'), 'conversation', side, sideOpen)}
      {action(t('session.branches'), 'branch', () => toggle('branches'), active === 'branches')}
      {action(t('chat.context'), 'file', () => toggle('context'), active === 'context')}
      {action(t('chat.tools'), 'tool', () => toggle('tools'), active === 'tools')}
      {action(t('session.info'), 'info', () => toggle('info'), active === 'info', hasCells ? cells : undefined)}
      {map && action(t('chat.minimap'), 'map', () => toggle('map'), active === 'map')}
    </nav>
    {active === 'info' && (info ? <Suspense fallback={null}><SessionInfoPanel info={info} branch={branch} close={dismissTop} t={t} /></Suspense>
      : <aside className="session-info" aria-label={t('session.info')}>
        <button className="info-close" type="button" onClick={dismissTop} aria-label={t('common.close')}><Icon name="close" /></button>
        {info === null ? <><p role="alert">{t('session.infoFailed')}</p>
          <button type="button" onClick={() => { setInfo(undefined); setRetry(value => value + 1); }}>{t('session.retryInfo')}</button></>
          : <p role="status">{t('common.loading')}…</p>}
      </aside>)}
  </div>;
}
