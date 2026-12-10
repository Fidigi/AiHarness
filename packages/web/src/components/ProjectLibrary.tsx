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

/** A catalogue is not the active session store. Follow foreign links through normal cwd bootstrap. */
export default function ProjectLibrary({ workspace, selected, inactive, refresh, organisation, archived, dirty, create, children }: {
  workspace: WorkspaceDescriptor | null; selected?: string | null; inactive: boolean; refresh: number; organisation?: SidebarState;
  archived: boolean; dirty: boolean; create: () => void; children: ReactNode;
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
    void load(0, controller.signal);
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
  const currentGroup = workspace && byCwd.get(workspace.cwd)?.projectId;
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
  return <>
    {dirty && [...byCwd.keys()].some(cwd => cwd !== workspace?.cwd) && <small className="library-note">{fr
      ? 'Les autres répertoires s’ouvrent dans un nouvel onglet pour conserver vos brouillons.'
      : 'Other checkouts open in a new tab to keep your drafts.'}</small>}
    {[...groups].map(([key, members]) => {
      const current = members.some(row => row.cwd === workspace?.cwd);
      const open = expanded.get(key) ?? current;
      const name = projects.find(project => project.name && members.some(item => item.cwd === project.cwd))?.name ?? members[0]!.projectName;
      return <section className="library-project" key={key}>
        <header><button type="button" aria-expanded={open} onClick={() => setExpanded(old => new Map(old).set(key, !open))}>
          <Icon name={open ? 'chevron-down' : 'chevron-right'} /> {name}</button>{members.length === 1 && plus(members[0]!)}</header>
        {open && members.map(checkout => <div key={checkout.cwd} className="library-checkout">
          <header><small title={checkout.cwd}>{checkout.branch || checkout.cwd}{checkout.missing && ` · ${fr ? 'Introuvable' : 'Unavailable'}`}</small>
            {members.length > 1 && plus(checkout)}</header>
          {checkout.cwd === workspace?.cwd ? children : <CheckoutRows inactive={inactive} cwd={checkout.cwd} incomplete={more !== undefined}
            rows={checkout.sessions.filter(row => archived || row.running || !families.get(row.familyId)?.archived)
              .sort((a, b) => Number(!!families.get(b.familyId)?.pinned) - Number(!!families.get(a.familyId)?.pinned))}>{row =>
              <li key={row.id}><div className="session-row"><SessionLink className="session-main" sessionId={row.id} cwd={checkout.cwd} reloadDocument
                target={dirty ? '_blank' : undefined} rel={dirty ? 'noopener noreferrer' : undefined}>
                <span className="session-title">{families.get(row.familyId)?.pinned && <span role="img" aria-label={fr ? 'Épinglée' : 'Pinned'}><Icon name="star" /></span>}<span className="session-title-text">{row.title || t('sidebar.untitled')}</span></span>
                {row.running ? <SessionRowStatus state="running" /> : dirty && <Icon name="external-link" />}
              </SessionLink><div className="session-actions">
                <SessionRowMenu inactive={inactive} resetKey={dirty} title={row.title || t('sidebar.untitled')}>{dismiss => <>
                  {!dirty && <SessionLink reloadDocument role="menuitem" sessionId={row.id} cwd={checkout.cwd} onClick={dismiss}>
                    <Icon name="conversation" /> {fr ? 'Ouvrir la conversation' : 'Open conversation'}</SessionLink>}
                  <SessionLink reloadDocument role="menuitem" sessionId={row.id} cwd={checkout.cwd} target="_blank" rel="noopener noreferrer" onClick={dismiss}>
                    <Icon name="external-link" /> {sessionLinkMessages(locale).sessionTab}</SessionLink>
                </>}</SessionRowMenu>
              </div></div></li>}</CheckoutRows>}
        </div>)}
      </section>;
    })}
    {!groups.size && children}
    {pages.some(page => page.savedProjectsUnavailable) && <small role="status" className="library-note">{fr ? 'Projets enregistrés indisponibles.' : 'Saved projects unavailable.'}</small>}
    {failedOffset !== undefined && <p role="status">{fr ? 'Bibliothèque indisponible.' : 'Library unavailable.'}</p>}
    {(failedOffset !== undefined || more !== undefined) && <button type="button" disabled={busy} onClick={() => owner.current && void load(failedOffset ?? more ?? 0, owner.current.signal)}>
      {failedOffset !== undefined ? (fr ? 'Réessayer cette page' : 'Retry library page') : fr ? 'Plus de conversations' : 'More conversations'}</button>}
  </>;
}
