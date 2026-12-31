import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SubagentRunSnapshot } from '@ai-harness/core';
import { useLocation, useNavigate } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';
import './side-chat-entry-locale';
import './subagent-panel.css';
export { default as ChildHistoryPanel } from './ChildHistoryPanel';
import { acknowledgeSubagentRun, listSubagentRuns, stopSubagentRun } from '../services/api';
import { getStoredRun, useSessionStore } from '../store/session-store';
import SessionRowStatus from './SessionRowStatus';
import { listSideChats, sideChatReads, type SideChatRow } from '../services/side-chat';
import { isPlainLinkActivation, SessionLink } from './session-links';

function FamilyRunStatus({ id, cwd, workspaceId, side }: { id: string; cwd: string; workspaceId: string; side?: SideChatRow }) {
  const activity = useSessionStore(state => {
    const run = getStoredRun(state.runs, id);
    if (run?.sessionId === id && run.cwd === cwd && (run.workspaceId === undefined || run.workspaceId === workspaceId)
      && !['completed', 'failed', 'stopped'].includes(run.phase)) return 'running';
    if (side) return side.activity;
    const member = state.sessions.find(row => row.id === id && row.cwd === cwd && (row.workspaceId === undefined || row.workspaceId === workspaceId));
    return member?.attention ? 'attention' : member?.unread ? 'unread' : undefined;
  });
  return activity ? <SessionRowStatus state={activity} /> : null;
}

// Only the open, trusted family view reads membership. Following a side link
// selects its existing pane; it never creates, dispatches or stops a member.
function FamilyMembers({ parent, cwd, workspaceId, current, activeSide, close, openSide }: {
  parent: string; cwd: string; workspaceId: string; current: boolean; activeSide?: string; close: () => void;
  openSide?: (focus: boolean) => void;
}) {
  const { t, locale } = useI18n(), fr = locale.startsWith('fr');
  const [sides, setSides] = useState<SideChatRow[]>(), [failed, setFailed] = useState(false);
  useEffect(() => {
    let controller: AbortController | undefined;
    let members: SideChatRow[] = [];
    const refresh = () => {
      controller?.abort();
      const { signal } = controller = new AbortController();
      void listSideChats(parent, signal, true).then(rows => {
        if (!signal.aborted) { members = rows; setSides(rows); setFailed(false); }
      }).catch(() => { if (!signal.aborted) setFailed(true); });
    };
    const unsubscribe = useSessionStore.subscribe((state, previous) => {
      if (state.runs !== previous.runs && members.some(({ id }) => {
        const run = getStoredRun(state.runs, id), prior = getStoredRun(previous.runs, id);
        return run?.sessionId === id && run.cwd === cwd && (run.workspaceId === undefined || run.workspaceId === workspaceId)
          && ['completed', 'failed', 'stopped'].includes(run.phase) && (run.id !== prior?.id || run.phase !== prior.phase);
      })) refresh();
    });
    sideChatReads.addEventListener('read', refresh);
    refresh();
    return () => { controller?.abort(); unsubscribe(); sideChatReads.removeEventListener('read', refresh); };
  }, [parent, cwd, workspaceId]);
  return <nav className="family-members" aria-label={fr ? 'Conversations de la famille' : 'Family conversations'}>
    <SessionLink sessionId={parent} cwd={cwd} aria-current={current ? 'page' : undefined}
      onClick={e => { if (isPlainLinkActivation(e)) close(); }}>
      {fr ? 'Conversation principale' : 'Main conversation'}<FamilyRunStatus id={parent} cwd={cwd} workspaceId={workspaceId} />
    </SessionLink>
    {openSide ? <button className="family-side-open" type="button"
      onClick={event => openSide(event.currentTarget === document.activeElement)}>
      <Icon name="conversation" />{fr ? 'Ouvrir les chats latéraux' : 'Open side chats'}
    </button> : <strong>{t('side.title')}</strong>}
    {failed ? <small role="status">{fr ? 'Conversations latérales indisponibles.' : 'Side chats unavailable.'}</small>
      : !sides ? <small role="status">{t('common.loading')}…</small> : !sides.length ? <small>{fr ? 'Aucune.' : 'None.'}</small>
      : sides.map(row => <SessionLink key={row.id} sessionId={parent} sideChatId={row.id} cwd={cwd}
        aria-current={row.id === activeSide || undefined} onClick={e => { if (isPlainLinkActivation(e)) close(); }}>
        {row.title || t('side.title')}{row.id === activeSide && <small>{panelLabel(fr)}</small>}
        <FamilyRunStatus id={row.id} cwd={cwd} workspaceId={workspaceId} side={row} />
      </SessionLink>)}
  </nav>;
}

const panelLabel = (fr: boolean) => fr ? 'Dans le panneau' : 'In panel';

// Durable summaries are read navigation, not reconstructed runtime snapshots.
function SavedChildren({ parent, cwd, workspaceId, runs, preview, activePreview }: {
  parent: string; cwd?: string; workspaceId?: string; runs: SubagentRunSnapshot[];
  preview?: (childId: string) => void; activePreview?: string;
}) {
  const { t, locale } = useI18n(), fr = locale.startsWith('fr');
  const sessions = useSessionStore(state => state.sessions);
  const runtimeIds = new Set(runs.map(run => run.childSessionId));
  const saved = preview && cwd ? sessions.filter(row => row.id !== parent && row.parentId === parent && row.cwd === cwd
    && (row.workspaceId === undefined || row.workspaceId === workspaceId) && !row.draft && !row.sideChat
    && row.metadata?.subagent === true && !runtimeIds.has(row.id)) : [];
  if (!preview || !saved.length) return runs.length ? null : <p>{fr ? 'Aucune exécution enfant suivie.' : 'No tracked child runs.'}</p>;
  const title = fr ? 'Conversations d’agents enfants enregistrées' : 'Saved child conversations';
  return <section className="saved-children" aria-label={title}>
    <strong>{title}</strong>
    {saved.slice(0, 40).map(row => <button key={row.id} type="button" aria-current={row.id === activePreview || undefined}
      onClick={() => preview(row.id)}><Icon name="bot" /><span>{row.title || t('sidebar.untitled')}</span>
      {row.id === activePreview && <small>{panelLabel(fr)}</small>}
    </button>)}
    {saved.length > 40 && <small>{fr ? `40 sur ${saved.length} affichées` : `Showing 40 of ${saved.length}`}</small>}
  </section>;
}

function terminal(status: SubagentRunSnapshot['status']): boolean {
  return ['completed', 'failed', 'stopped'].includes(status);
}

interface SubagentPanelProps { parentSessionId: string; parentLinkId?: string; open: boolean; toggle: () => void; close: () => void; preview?: (childId: string) => void; activeSide?: string; activePreview?: string; openSide?: (focus: boolean) => void; newSide?: () => void; host?: HTMLElement | null }

export function SubagentPanel(props: SubagentPanelProps) {
  const workspace = useSessionStore(state => state.workspace);
  const address = useLocation();
  return <ScopedSubagentPanel key={JSON.stringify([props.parentSessionId, props.parentLinkId,
    workspace?.id, workspace?.cwd, address.key, address.pathname, address.search, address.hash])} {...props} />;
}

function ScopedSubagentPanel(props: SubagentPanelProps) {
  const { t, locale } = useI18n();
  const family = locale.startsWith('fr') ? 'Famille de conversations' : 'Conversation family';
  const navigate = useNavigate();
  const workspace = useSessionStore(state => state.workspace);
  const [runs, setRuns] = useState<SubagentRunSnapshot[]>([]);
  const [listed, setListed] = useState(false);
  const [error, setError] = useState('');
  const owner = useRef<AbortController | undefined>(undefined);
  const revision = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    owner.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const started = revision.current;
      const result = await listSubagentRuns(props.parentSessionId, controller.signal);
      if (controller.signal.aborted) return;
      if (started !== revision.current) { timer = setTimeout(poll, 1_000); return; }
      if (result.success && result.data) {
        setRuns(result.data.filter(run => run.parentSessionId === props.parentSessionId));
        setListed(true);
        setError('');
      } else setError(t('subagents.statusUnavailable'));
      timer = setTimeout(poll, result.success && result.data?.some(run => !terminal(run.status)) ? 1_000 : 4_000);
    };
    void poll();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [props.parentSessionId, t]);

  const openPanel = async () => {
    props.toggle();
    if (props.open) return;
    const controller = owner.current;
    if (!controller || controller.signal.aborted) return;
    const started = ++revision.current;
    const attention = runs.filter(run => run.attention);
    const acknowledged = await Promise.all(attention.map(run => acknowledgeSubagentRun(run.id, controller.signal)));
    if (controller.signal.aborted || started !== revision.current) return;
    revision.current++;
    if (acknowledged.some(result => !result.success)) setError(t('subagents.statusUnavailable'));
    const replacements = new Map(acknowledged.flatMap(result => result.success && result.data
      ? [[result.data.id, result.data] as const]
      : []));
    setRuns(current => current.map(run => replacements.get(run.id) ?? run));
  };

  const attention = runs.filter(run => run.attention).length;
  const go = (sessionId: string) => navigate(`/chat/${encodeURIComponent(sessionId)}${workspace?.cwd ? `?cwd=${encodeURIComponent(workspace.cwd)}` : ''}`);

  const switcher = (
    <div className="subagent-switcher">
      {props.parentLinkId && (
        <button className="subagent-parent-link" aria-label={t('subagents.backToParent')} onClick={() => go(props.parentLinkId!)}>
          <span>{t('subagents.backToParent')}</span><span className="subagent-parent-compact">Parent</span>
        </button>
      )}
      <button className={`subagent-toggle ${attention ? 'attention' : ''}`} aria-expanded={props.open}
        aria-label={`${family} · ${t('subagents.panel')}: ${runs.length}`}
        aria-description={attention ? `${t('session.attention')}: ${attention}` : undefined} onClick={() => void openPanel()}>
        <span className="subagent-toggle-label">Agents</span>
        <span className="subagent-toggle-mobile"><Icon name="bot" /></span>
        <span className="subagent-toggle-count">{runs.length}</span>{attention > 0 && <b>{attention}</b>}
      </button>
      {props.open && (
        <aside className="subagent-panel" aria-label={family}>
          <header><strong>{family}</strong><div className="family-actions">
            {props.newSide && <button type="button" aria-label={t('side.new')} onClick={props.newSide}><Icon name="plus" /> {t('side.new')}</button>}
            <button type="button" onClick={props.close} aria-label={t('common.close')}><Icon name="close" /></button>
          </div></header>
          {workspace && (workspace.operationTrusted ?? workspace.trusted) && <FamilyMembers parent={props.parentSessionId}
            cwd={workspace.cwd} workspaceId={workspace.id} current={!props.parentLinkId} activeSide={props.activeSide}
            close={props.close} openSide={props.openSide} />}
          <strong>{t('subagents.panel')}</strong>
          {error && <p role="alert" className="status-warning">{error}</p>}
          {!listed && !error && <p role="status">{t('common.loading')}…</p>}
          <div className="subagent-run-list">
            {runs.map(run => (
              <article key={run.id} className={`subagent-run ${run.status} ${run.attention ? 'attention' : ''}`}>
                <header><strong>{run.profileName}{run.attention && <SessionRowStatus state="attention" />}</strong>
                  <span>{t(`subagents.status.${run.status}`)}</span></header>
                <p>{run.task}</p>
                <div className="subagent-progress">
                  <progress max={run.maxTurns} value={run.turn} />
                  <small>{t('subagents.turns', { turn: run.turn, max: run.maxTurns })} · {run.phase}</small>
                </div>
                {run.error && <p className="status-warning">{run.error}</p>}
                <footer>
                  <button onClick={() => go(run.childSessionId)}>{t('subagents.open')}</button>
                  {props.preview && <button aria-current={props.activePreview === run.childSessionId || undefined}
                    onClick={() => props.preview!(run.childSessionId)}>{props.activePreview === run.childSessionId ? panelLabel(locale.startsWith('fr'))
                      : locale.startsWith('fr') ? 'Voir dans le panneau' : 'View in panel'}</button>}
                  {!terminal(run.status) && <button disabled={run.phase === 'stopping'} onClick={async () => {
                    const controller = owner.current;
                    if (!controller || controller.signal.aborted) return;
                    const started = ++revision.current;
                    const result = await stopSubagentRun(run.id, controller.signal);
                    if (controller.signal.aborted || started !== revision.current) return;
                    revision.current++;
                    if (result.success && result.data) setRuns(current => current.map(item => item.id !== run.id
                      || (terminal(item.status) && !terminal(result.data!.status)) ? item : result.data!));
                    else setError(t('subagents.stopError'));
                  }}>{t('subagents.stop')}</button>}
                </footer>
              </article>
            ))}
          </div>
          {listed && <SavedChildren parent={props.parentSessionId} cwd={workspace?.cwd} workspaceId={workspace?.id}
            runs={runs} preview={props.preview} activePreview={props.activePreview} />}
        </aside>
      )}
    </div>
  );
  return props.host ? createPortal(switcher, props.host) : switcher;
}
