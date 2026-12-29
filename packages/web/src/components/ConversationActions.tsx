import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@ai-harness/core';
import { autoNameSession, getSessionInfo, type SessionInfo } from '../services/api';
import { getStoredRun, useSessionStore } from '../store/session-store';
import { toolbarUsage } from './toolbar-usage';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { Icon, IconGlyph } from './Icon';
import { registerFeatureLocaleMessages } from '../i18n/registry';
import './conversation-actions.css';
import './session-info-panel.css';

registerFeatureLocaleMessages({
  en: { 'chat.moreActions': 'More conversation actions', 'chat.openActionPanel': 'Open panel: {panel}',
    'session.metric.input': 'Input tokens', 'session.metric.output': 'Output tokens', 'session.metric.read': 'Cache read tokens',
    'session.metric.write': 'Cache write tokens', 'session.metric.cost': 'Cost', 'session.metric.context': 'Estimated context', 'session.retryInfo': 'Retry',
    'session.fullHistory': 'Full history', 'session.diagnostics': 'Diagnostics', 'session.localDiagnostic': 'This view only. Network availability is not a server connection check.',
    'session.network': 'Browser network', 'session.online': 'Online', 'session.offline': 'Offline', 'session.activity': 'Conversation activity', 'session.idle': 'Idle', 'session.busy': 'Busy' },
  fr: { 'chat.moreActions': 'Autres actions de conversation', 'chat.openActionPanel': 'Panneau ouvert : {panel}',
    'session.metric.input': 'Tokens en entrée', 'session.metric.output': 'Tokens en sortie', 'session.metric.read': 'Tokens lus du cache',
    'session.metric.write': 'Tokens écrits dans le cache', 'session.metric.cost': 'Coût', 'session.metric.context': 'Contexte estimé', 'session.retryInfo': 'Réessayer',
    'session.fullHistory': 'Historique complet', 'session.diagnostics': 'Diagnostics', 'session.localDiagnostic': 'Cette vue uniquement. La disponibilité du réseau ne confirme pas la connexion au serveur.',
    'session.network': 'Réseau du navigateur', 'session.online': 'En ligne', 'session.offline': 'Hors ligne', 'session.activity': 'Activité de la conversation', 'session.idle': 'Au repos', 'session.busy': 'Occupée' },
});

const SessionInfoPanel = lazy(() => import('./SessionInfoPanel'));
const inStrip = () => window.matchMedia('(max-width: 480px)').matches;
export type TopPanel = 'branches' | 'context' | 'tools' | 'info' | 'map' | 'agents' | 'diagnostics';

function Diagnostics({ id, cwd, busy, close }: { id: string; cwd?: string; busy: boolean; close: () => void }) {
  const { t } = useI18n();
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  const phase = useSessionStore(state => {
    const run = getStoredRun(state.runs, id);
    return run?.cwd === cwd ? run?.phase : undefined;
  });
  const known = phase === 'streaming' || phase === 'prompting' || phase === 'tool' || phase === 'command';
  return <aside className="session-info" aria-label={t('session.diagnostics')}>
    <button className="info-close" type="button" onClick={close} aria-label={t('common.close')}><Icon name="close" /></button>
    <strong>{t('session.diagnostics')}</strong>
    <p>{t('session.localDiagnostic')}</p>
    <dl><dt>{t('session.network')}</dt><dd>{t(online ? 'session.online' : 'session.offline')}</dd>
      <dt>{t('session.activity')}</dt><dd>{t(!busy ? 'session.idle' : known ? `chat.status.${phase}` : 'session.busy')}</dd></dl>
  </aside>;
}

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
  const canName = total > session.messages.length || session.messages.some(message => message.role === 'user');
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
  const [naming, setNaming] = useState(false);
  const [titleError, setTitleError] = useState('');
  const titleRequest = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => titleRequest.current?.abort(), [id]);
  const generateTitle = async () => {
    if (busy || !canName || titleRequest.current) return;
    const request = new AbortController();
    titleRequest.current = request;
    setNaming(true);
    setTitleError('');
    const { providers, renameSession } = useSessionStore.getState();
    const active = providers.active;
    const result = await autoNameSession(id, active, providers.available[active]?.model, request.signal);
    if (!request.signal.aborted) {
      if (result.success && result.data?.title) renameSession(id, result.data.title);
      else setTitleError(result.error || t('session.autoNameFailed'));
      setNaming(false);
    }
    if (titleRequest.current === request) titleRequest.current = undefined;
  };
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = active === 'branches' ? t('session.branches') : active === 'context' ? t('chat.context')
    : active === 'tools' ? t('chat.tools') : active === 'info' ? t('session.info') : active === 'map' ? t('chat.minimap')
    : active === 'diagnostics' ? t('session.diagnostics') : undefined;
  const close = () => { setMore(false); trigger.current?.focus(); };
  const leaveStrip = (run?: () => void) => run && (() => { if (more && inStrip()) close(); run(); });
  useEscapeLayer(more, 'menu', () => {
    // Information opened from More shares its invoker. Dismiss both when focus is inside it.
    if ((active === 'info' || active === 'diagnostics') && document.activeElement?.closest('.session-info')) closeTop();
    close();
  }, trigger);
  const action = (label: string, icon: Parameters<typeof Icon>[0]['name'] | 'activity', run?: () => void, expanded?: boolean,
    metrics?: ReactNode, visibleLabel = false) =>
    <button type="button" className="toolbar-button" disabled={!run} aria-label={label} aria-expanded={expanded}
      title={metrics ? exact : undefined} aria-description={metrics ? exact : undefined}
      onClick={() => { if (more && !inStrip()) close(); run?.(); }}>{icon === 'activity' ? <IconGlyph d="M2 12h5l3-7 4 14 3-7h5" /> : <Icon name={icon} />}
      {visibleLabel && <span className="toolbar-label">{label}</span>}{!more && metrics}
    </button>;
  return <div className="conversation-actions" data-secondary={navigation || map} onBlur={event => {
    if (!inStrip() && !event.currentTarget.contains(event.relatedTarget)) setMore(false);
  }}>
    <button type="button" className="conversation-more" aria-label={t('chat.moreActions')} aria-controls="conversation-actions-list"
      aria-expanded={more} aria-description={panel ? t('chat.openActionPanel', { panel }) : undefined}
      ref={trigger} onClick={() => { if (!more && !inStrip()) closeTop(); setMore(!more); }}>
      <Icon name={more ? 'close' : 'more'} />{panel && <span className="conversation-panel-mark" aria-hidden="true" />}
    </button>
    {compactCells && !more && <button type="button" className="conversation-stats-compact" aria-label={t('session.info')}
      aria-expanded={active === 'info'} title={exact} aria-description={exact} onClick={() => toggle('info')}>{cells}</button>}
    <nav id="conversation-actions-list" className="conversation-actions-list" aria-label={t('chat.mobileActions')} data-open={more}>
      {cwd && <a className="toolbar-button" target="_blank" rel="noopener noreferrer" aria-label={t('session.fullHistory')}
        href={`/api/sessions/${encodeURIComponent(id)}/export?inline=1&expectedCwd=${encodeURIComponent(cwd)}`}><Icon name="clock" />
        <span className="toolbar-label">{t('session.fullHistory')}</span></a>}
      {action(t('session.autoName'), 'edit', busy || naming || !canName ? undefined : () => void generateTitle(), undefined, undefined, true)}
      {action(t('chat.context'), 'file', () => toggle('context'), active === 'context', undefined, true)}
      {action(t('chat.tools'), 'tool', () => toggle('tools'), active === 'tools', undefined, true)}
      {action(t('session.diagnostics'), 'activity', () => toggle('diagnostics'), active === 'diagnostics')}
      {action(t('session.branches'), 'branch', () => toggle('branches'), active === 'branches')}
      {side && action(t('side.title'), 'conversation', leaveStrip(side), sideOpen)}
      <div className="conversation-secondary">
        {navigation && <div role="group" aria-label={t('session.navigation')} className="session-navigation">
          {action(t('session.previous'), 'arrow-left', leaveStrip(previous))}{action(t('session.next'), 'arrow-right', leaveStrip(next))}
        </div>}
        {map && action(t('chat.minimap'), 'map', () => toggle('map'), active === 'map')}
      </div>
      {action(t('session.info'), 'info', () => toggle('info'), active === 'info', hasCells ? cells : undefined)}
    </nav>
    {active === 'diagnostics' && <Diagnostics id={id} cwd={cwd} busy={busy} close={dismissTop} />}
    {titleError && <p className="conversation-title-error" role="alert">{titleError}</p>}
    {active === 'info' && (info ? <Suspense fallback={null}><SessionInfoPanel info={info} branch={branch} close={dismissTop} t={t} /></Suspense>
      : <aside className="session-info" aria-label={t('session.info')}>
        <button className="info-close" type="button" onClick={dismissTop} aria-label={t('common.close')}><Icon name="close" /></button>
        {info === null ? <><p role="alert">{t('session.infoFailed')}</p>
          <button type="button" onClick={() => { setInfo(undefined); setRetry(value => value + 1); }}>{t('session.retryInfo')}</button></>
          : <p role="status">{t('common.loading')}…</p>}
      </aside>)}
  </div>;
}
