import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { SessionLibraryCheckout, SessionLibraryPage, SidebarState, WorkspaceDescriptor } from '@ai-harness/core';
import { apiFetch } from '../services/api-transport';
import { useI18n } from '../hooks/useI18n';
import { SessionLink } from './session-links';
import { Icon } from './Icon';
import CheckoutRows from './CheckoutRows';
import SessionRowStatus from './SessionRowStatus';
import SessionRowMenu from './SessionRowMenu';
import { sessionLinkMessages } from './session-link-messages';
import type { StoredSession } from '../store/session-store';
import { organisationMessages, sidebarFamilyId } from './sidebar-organisation';

type LibraryRow = SessionLibraryCheckout['sessions'][number];
type LocatedRow = LibraryRow & { checkout: SessionLibraryCheckout; local?: StoredSession };
export type LibraryView = 'project' | 'recent' | 'archive';

/** A catalogue is not the active session store. Follow foreign links through normal cwd bootstrap. */
export default function ProjectLibrary({ workspace, selected, inactive, refresh, organisation, view, local, runningLocal, dirty, create, renderLocal }: {
  workspace: WorkspaceDescriptor | null; selected?: string | null; inactive: boolean; refresh: number; organisation?: SidebarState;
  view: LibraryView; local: StoredSession[]; runningLocal: ReadonlySet<string>; dirty: boolean; create: () => void;
  renderLocal: (session: StoredSession) => ReactNode;
}) {
  const { t, locale } = useI18n(), fr = locale.startsWith('fr');
  const [pages, setPages] = useState<SessionLibraryPage[]>([]), [failedOffset, setFailedOffset] = useState<number>(), [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(new Map<string, boolean>());
  const owner = useRef<AbortController | undefined>(undefined);
  const load = async (offset: number, signal: AbortSignal) => {
    setBusy(true); setFailedOffset(undefined);
    if (!offset) setPages([]);
    try {
      const response = await apiFetch(`/api/workspaces/session-library?offset=${offset}`, { signal });
      if (!response.ok) throw Error();
      const page: SessionLibraryPage = await response.json();
      if (!Array.isArray(page.checkouts)) throw Error();
      if (!signal.aborted) setPages(old => offset ? [...old, page] : [page]);
    } catch { if (!signal.aborted) setFailedOffset(offset); }
    finally { if (!signal.aborted) setBusy(false); }
  };
  const savedMembership = JSON.stringify((organisation?.projects ?? []).map(project => project.cwd).sort());
  useEffect(() => {
    if (inactive) return;
    const controller = new AbortController(); owner.current = controller;
    // Skip the abandoned StrictMode mount, without delaying explicit paging or Retry.
    queueMicrotask(() => { if (!controller.signal.aborted) void load(0, controller.signal); });
    return () => { controller.abort(); owner.current = undefined; };
  }, [inactive, refresh, savedMembership]);

  const byCwd = new Map<string, SessionLibraryCheckout>();
  const idsByCwd = new Map<string, Set<string>>();
  for (const page of pages) for (const checkout of page.checkouts) {
    let prior = byCwd.get(checkout.cwd);
    if (!prior) { prior = { ...checkout, sessions: [] }; byCwd.set(checkout.cwd, prior); idsByCwd.set(checkout.cwd, new Set()); }
    const ids = idsByCwd.get(checkout.cwd)!;
    for (const row of checkout.sessions) if (!ids.has(row.id)) { ids.add(row.id); prior.sessions.push(row); }
  }
  if (workspace && !byCwd.has(workspace.cwd)) byCwd.set(workspace.cwd, { cwd: workspace.cwd, sessions: [], missing: false,
    branch: workspace.git?.branch, projectId: ((workspace.operationTrusted ?? workspace.trusted) && workspace.git?.projectId) || `cwd:${workspace.cwd}`,
    projectName: ((workspace.operationTrusted ?? workspace.trusted) && workspace.git?.projectName) || workspace.name });
  const here = workspace && byCwd.get(workspace.cwd);
  const currentGroup = here && here.projectId;
  useEffect(() => {
    if (currentGroup && selected) setExpanded(old => {
      if (!old.has(currentGroup)) return old;
      const next = new Map(old); next.delete(currentGroup); return next;
    });
  }, [selected, currentGroup]);
  const groups = new Map<string, SessionLibraryCheckout[]>();
  const projects = organisation?.projects ?? [];
  // User order first; matching only by exact checkout. No basename joins or path-derived trust.
  for (const cwd of new Set([...projects.map(project => project.cwd), ...byCwd.keys()])) {
    const checkout = byCwd.get(cwd); if (!checkout) continue;
    const members = groups.get(checkout.projectId);
    if (members) members.push(checkout); else groups.set(checkout.projectId, [checkout]);
  }
  const families = new Map(organisation?.families.map(family => [family.id, family]));
  const more = pages.at(-1)?.next;
  const newLabel = (cwd: string) => `${fr ? 'Commencer une conversation dans' : 'Start a conversation in'} ${cwd}`;
  const plus = (checkout: SessionLibraryCheckout) => checkout.missing ? null : checkout.cwd === workspace?.cwd
    ? <button type="button" aria-label={newLabel(checkout.cwd)} title={newLabel(checkout.cwd)} onClick={create}><Icon name="plus" /></button>
    : <Link reloadDocument to={`/new?cwd=${encodeURIComponent(checkout.cwd)}`} target={dirty ? '_blank' : undefined}
      rel={dirty ? 'noopener noreferrer' : undefined} aria-label={newLabel(checkout.cwd)} title={newLabel(checkout.cwd)}><Icon name="plus" /></Link>;

  const copy = organisationMessages(locale);
  const located = new Map<string, LocatedRow[]>();
  for (const checkout of byCwd.values()) {
    const latest = new Map(checkout.sessions.map(row => [row.id, row.activityAt]));
    located.set(checkout.cwd, checkout === here ? local.map(session => ({
      id:session.id, familyId:sidebarFamilyId(session), checkout, local:session,
      running:runningLocal.has(session.id), createdAt:session.createdAt.getTime(),
      activityAt:session.messages.reduce((at,row) => row.role === 'user' || row.role === 'assistant'
        ? Math.max(at, row.timestamp.getTime()) : at, latest.get(session.id) ?? session.createdAt.getTime()),
    })) : checkout.sessions.map(row => ({...row,checkout})));
  }
  const all = [...located.values()].flat();
  const runningFamilies = new Set(all.filter(row => row.running).map(row => row.familyId));
  const actionable = new Set(all.filter(row => row.running || row.id === selected || row.local?.draft || row.local?.attention).map(row => row.familyId));
  const archived = (row: LocatedRow) => families.get(row.familyId)?.archived === true;
  const pinned = (row: LocatedRow) => !archived(row) && families.get(row.familyId)?.pinned === true;
  const pinnedRows = all.filter(pinned).sort((a,b) => (families.get(b.familyId)?.pinnedAt ?? 0) - (families.get(a.familyId)?.pinnedAt ?? 0));
  const live = (row: LocatedRow) => !pinned(row) && (!archived(row) || actionable.has(row.familyId));
  const date = new Date(Date.now()); date.setHours(0,0,0,0);
  const today = date.getTime(), yesterday = new Date(date.getFullYear(),date.getMonth(),date.getDate()-1).getTime();
  const week = new Date(date.getFullYear(),date.getMonth(),date.getDate()-7).getTime();
  const recent = view === 'recent' ? all.filter(live).sort((a,b) => Number(b.running)-Number(a.running)
    || (b.running ? (b.createdAt ?? 0)-(a.createdAt ?? 0) : (b.activityAt ?? 0)-(a.activityAt ?? 0) || (b.createdAt ?? 0)-(a.createdAt ?? 0))) : [];
  const recentGroups = [copy.today,copy.yesterday,copy.lastWeek,copy.earlier].map((label, index) => ({label,rows:recent.filter(row => {
    const at = row.activityAt ?? 0;
    return (row.running || at >= today ? 0 : at >= yesterday ? 1 : at >= week ? 2 : 3) === index;
  })}));
  const projectName = (members: SessionLibraryCheckout[]) => projects.find(project => project.name
    && members.some(item => item.cwd === project.cwd))?.name ?? members[0]!.projectName;
  const archiveTime = (row: LocatedRow) => families.get(row.familyId)?.archivedAt ?? 0;
  const archiveGroups = view === 'archive' ? [...groups].flatMap(([key,members]) => {
    const rows = members.flatMap(checkout => located.get(checkout.cwd) ?? []).filter(row => archived(row) && !runningFamilies.has(row.familyId))
      .sort((a,b) => archiveTime(b)-archiveTime(a));
    return rows.length ? [{key,label:projectName(members),rows}] : [];
  }).sort((a,b) => archiveTime(b.rows[0]!)-archiveTime(a.rows[0]!)) : [];
  const render = (row: LocatedRow) => {
    if (row.local) return renderLocal(row.local);
    const { checkout } = row;
    const title = row.title || t('sidebar.untitled');
    return <li key={row.id}><div className="session-row"><SessionLink className="session-main" title={`${title} · ${checkout.cwd}`}
      sessionId={row.id} cwd={checkout.cwd} reloadDocument target={dirty ? '_blank' : undefined} rel={dirty ? 'noopener noreferrer' : undefined}>
      <span className="session-title-text">{title}</span>
      <span className="session-meta">
        {row.running ? <SessionRowStatus state="running" /> : view !== 'project' || pinned(row) ? <small>{checkout.projectName}</small> : null}
        {dirty && <Icon name="external-link" />}
      </span>
    </SessionLink><div className="session-actions">
      <SessionRowMenu inactive={inactive} resetKey={dirty} title={title}>{dismiss => <>
        {!dirty && <SessionLink reloadDocument role="menuitem" sessionId={row.id} cwd={checkout.cwd} onClick={dismiss}>
          <Icon name="conversation" /> {fr ? 'Ouvrir la conversation' : 'Open conversation'}</SessionLink>}
        <SessionLink reloadDocument role="menuitem" sessionId={row.id} cwd={checkout.cwd} target="_blank" rel="noopener noreferrer" onClick={dismiss}>
          {sessionLinkMessages(locale).sessionTab}</SessionLink>
        </>}</SessionRowMenu>
      </div></div></li>;
  };
  const rowsView = (rows: LocatedRow[], label: string) => <CheckoutRows rows={rows} cwd={label} selected={selected} inactive={inactive} incomplete={more !== undefined}>{render}</CheckoutRows>;
  const section = (key: string, label: string, rows: LocatedRow[]) => <details className="library-section" open key={key}>
    <summary>{label} · {rows.length}</summary>{rowsView(rows,label)}</details>;
  return <>
    {dirty && [...byCwd.keys()].some(cwd => cwd !== workspace?.cwd) && <small className="library-note">{fr
      ? 'Les autres répertoires s’ouvrent dans un nouvel onglet pour conserver vos brouillons.'
      : 'Other checkouts open in a new tab to keep your drafts.'}</small>}
    {view !== 'archive' && pinnedRows.length > 0 && section('pinned',copy.pinnedView,pinnedRows)}
    {view === 'recent' && recentGroups.filter(group => group.rows.length).map(group => section(group.label,group.label,group.rows))}
    {view === 'archive' && (archiveGroups.length ? archiveGroups.map(group => section(group.key,group.label,group.rows))
      : <small className="library-note">{copy.noArchives}</small>)}
    {view === 'project' && [...groups].map(([key, members]) => {
      const current = members.some(row => row.cwd === workspace?.cwd);
      const open = expanded.get(key) ?? current;
      return <section className="library-project" key={key}>
        <header><button type="button" aria-expanded={open} onClick={() => setExpanded(old => new Map(old).set(key, !open))}>
          <Icon name={open ? 'chevron-down' : 'chevron-right'} /> {projectName(members)}</button>{members.length === 1 && plus(members[0]!)}</header>
        {open && members.map(checkout => <div key={checkout.cwd} className="library-checkout">
          <header><small title={checkout.cwd}>{checkout.branch || checkout.cwd}{checkout.missing && ` · ${fr ? 'Introuvable' : 'Unavailable'}`}</small>
            {members.length > 1 && plus(checkout)}</header>
          {rowsView((located.get(checkout.cwd) ?? []).filter(live),checkout.cwd)}
        </div>)}
      </section>;
    })}
    {view === 'project' && !groups.size && <CheckoutRows rows={local} cwd={workspace?.cwd ?? ''} selected={selected} inactive={inactive}>{renderLocal}</CheckoutRows>}
    {pages.some(page => page.savedProjectsUnavailable) && <small role="status" className="library-note">{fr ? 'Projets enregistrés indisponibles.' : 'Saved projects unavailable.'}</small>}
    {failedOffset !== undefined && <p role="status">{fr ? 'Bibliothèque indisponible.' : 'Library unavailable.'}</p>}
    {(failedOffset !== undefined || more !== undefined) && <button type="button" disabled={busy} onClick={() => owner.current && void load(failedOffset ?? more ?? 0, owner.current.signal)}>
      {failedOffset !== undefined ? (fr ? 'Réessayer cette page' : 'Retry library page') : fr ? 'Plus de conversations' : 'More conversations'}</button>}
  </>;
}
