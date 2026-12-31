import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SidebarChange, SidebarProjectBatch } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useSessionStore } from '../store/session-store';
import { apiFetch } from '../services/api-transport';
import { Icon, IconGlyph } from './Icon';
import { railGlyphs } from './rail-glyphs';
import { projectLinkTo } from './session-links';
import { sessionLinkMessages } from './session-link-messages';
import { followCheckoutLink } from './checkout-navigation';
import SessionRowMenu from './SessionRowMenu';

const endpoint = '/api/sessions/ui-state/project-batch';

export default function ProjectGroupMenu({ cwd, projectId, name, missing, inactive, pinned, renamed, protect, order, archiveCount, change,
  openFiles, fileManager, moveUp, moveDown, collapse, expand, openArchive, organise, onDelete }: {
  cwd: string; projectId: string; name: string; missing: boolean; inactive: boolean; pinned: boolean; renamed: boolean;
  protect: string[]; order?: string[]; archiveCount: number;
  change?: (action: SidebarChange) => Promise<void>; openFiles?: () => void; fileManager?: () => void;
  moveUp?: () => void; moveDown?: () => void; collapse?: () => void; expand?: () => void;
  openArchive: () => void; organise: () => void; onDelete: (ids: string[]) => void;
}) {
  const { t, locale } = useI18n(), fr = locale.startsWith('fr');
  const request = useRef<AbortController | undefined>(undefined), invoker = useRef<HTMLDivElement>(null), form = useRef<HTMLFormElement>(null);
  const [nameInput, setNameInput] = useState<string>(), [preview, setPreview] = useState<SidebarProjectBatch & { protect: string[] }>();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{ ids: string[]; kept: number }>();
  const cancelDeletion = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (confirmation) cancelDeletion.current?.focus(); }, [confirmation]);
  const stale = fr ? 'Le projet a changé. Rouvrez ce menu pour vérifier les conversations.' : 'The project changed. Reopen this menu to review its conversations.';
  const resume = () => {
    setNameInput(undefined);
    requestAnimationFrame(() => invoker.current?.querySelector<HTMLButtonElement>('.session-row-copy > button')?.focus());
  };
  useEscapeLayer(nameInput !== undefined && !inactive, 'menu', resume, form);
  const cancel = () => { request.current?.abort(); request.current = undefined; };
  useEffect(() => cancel, [cwd, projectId, inactive]);
  const pendingArchive = useRef<Promise<void> | undefined>(undefined);
  const load = async () => {
    cancel(); setPreview(undefined); setError('');
    if (missing) return;
    const controller = new AbortController(); request.current = controller;
    // Reopening during an archive must not cache a batch from before the write.
    if (pendingArchive.current) await pendingArchive.current;
    if (controller.signal.aborted) return;
    const { drafts, attachments } = useSessionStore.getState();
    const protectedIds = [...new Set([...protect, ...Object.keys(drafts).filter(id => drafts[id]), ...Object.keys(attachments).filter(id => attachments[id]?.length)])];
    const query = new URLSearchParams({ cwd, projectId });
    if (protectedIds.length <= 100) protectedIds.forEach(id => query.append('protect', id));
    void apiFetch(`${endpoint}?${query}`, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw Error();
      const data: SidebarProjectBatch = await response.json();
      if (protectedIds.length > 100) { delete data.olderIds; delete data.archiveIds; }
      if (!controller.signal.aborted) setPreview({ ...data, protect: protectedIds });
    }).catch(() => { if (!controller.signal.aborted) setError(stale); });
  };
  const archive = (ids: string[], older: boolean) => {
    pendingArchive.current = change?.({ kind: 'archive-project', cwd, projectId, ids, older, protect: preview?.protect });
  };
  const askDelete = () => {
    const ids = preview?.deleteIds;
    if (!ids?.length || busy) return;
    const { drafts, attachments, sessions } = useSessionStore.getState();
    if (ids.some(id => drafts[id] || attachments[id]?.length) || sessions.some(row => ids.includes(row.id))
      && !window.dispatchEvent(new Event('aih-before-checkout-navigation', { cancelable: true }))) {
      setError(fr ? 'Conservez ou effacez les brouillons concernés avant de supprimer.' : 'Keep or clear the affected drafts before deleting.');
      return;
    }
    setConfirmation({ ids, kept: preview?.kept ?? 0 });
    setError('');
  };
  const remove = async (dismiss: () => void) => {
    if (!confirmation || busy) return;
    const { ids } = confirmation;
    setBusy(true); setError('');
    try {
      const response = await apiFetch(endpoint, { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd, projectId, ids }) });
      if (!response.ok) { setPreview(undefined); setError(stale); return; }
      const result = await response.json() as { deletedIds: string[]; complete: boolean };
      if (result.complete) dismiss();
      else setError(fr ? `Suppression interrompue (${result.deletedIds.length}/${ids.length}).` : `Deletion stopped (${result.deletedIds.length}/${ids.length}).`);
      setPreview(undefined); onDelete(result.deletedIds);
    } catch { setPreview(undefined); setError(stale); }
    finally { setBusy(false); setConfirmation(undefined); }
  };
  return <div ref={invoker} className="project-group-menu">
    {nameInput !== undefined ? <form ref={form} className="session-rename" onSubmit={event => {
      event.preventDefault();
      if (nameInput.trim()) { change?.({ kind: 'project', cwd, name: nameInput, order }); resume(); }
    }}>
      <input autoFocus aria-label={fr ? 'Nom du projet' : 'Project name'} value={nameInput} maxLength={120} onChange={event => setNameInput(event.target.value)} />
      <button type="submit" aria-label={t('common.save')}><Icon name="check" /></button>
      {renamed && <button type="button" aria-label={fr ? 'Rétablir le nom' : 'Reset name'} onClick={() => {
        change?.({ kind: 'project', cwd, name: null, order }); resume();
      }}><Icon name="refresh" /></button>}
    </form> : <SessionRowMenu project inactive={inactive} resetKey={projectId} title={name} onOpen={load} onDismiss={() => { cancel(); setPreview(undefined); setConfirmation(undefined); }}
      label={`${fr ? 'Actions du projet' : 'Project actions'}: ${name}`}>{dismiss => {
      if (confirmation) {
        const { ids, kept } = confirmation;
        return <>
          <p role="status">{fr
            ? `Supprimer les ${ids.length} conversations de « ${name} », branches et chats latéraux compris ? Cette action est irréversible.`
            : `Delete ${ids.length} conversations in “${name}”, including branches and side chats? This cannot be undone.`}
            {kept > 0 && (fr ? ` ${kept} conversation(s) protégée(s) seront conservée(s).` : ` ${kept} protected conversation(s) will be kept.`)}
          </p>
          <button ref={cancelDeletion} type="button" role="menuitem" onClick={dismiss}>{fr ? 'Annuler la suppression' : 'Cancel deletion'}</button>
          <button type="button" role="menuitem" className="session-row-menu-danger" disabled={busy} onClick={() => void remove(dismiss)}>
            <Icon name="trash" /> {fr ? `Supprimer ${ids.length} conversations` : `Delete ${ids.length} conversations`}
          </button>
        </>;
      }
      const action = (label: string, icon: Parameters<typeof Icon>[0]['name'] | 'star', run?: () => void) =>
        <button type="button" role="menuitem" disabled={!run || busy} onClick={() => { dismiss(); run?.(); }}>
          {icon === 'star' ? <IconGlyph d={railGlyphs.star} /> : <Icon name={icon} />} {label}
        </button>;
      const archiveLabel = fr ? 'Voir les archives' : 'View archived';
      const count = (value?: number) => value === undefined ? '' : ` · ${value}`;
      return <>
        {action(pinned ? fr ? 'Désépingler le projet' : 'Unpin project' : fr ? 'Épingler le projet' : 'Pin project', 'star',
          change && !missing ? () => change({ kind: 'project', cwd, pinned: !pinned, order }) : undefined)}
        {action(fr ? 'Renommer…' : 'Rename…', 'edit', change && !missing ? () => setNameInput(name) : undefined)}
        {openFiles ? action(fr ? 'Ouvrir dans Fichiers' : 'Open in Files', 'folder', openFiles) : !missing &&
          <Link role="menuitem" reloadDocument to={`${projectLinkTo(cwd)}#rail-files`} onClick={event => { dismiss(); followCheckoutLink(event); }}>
            <Icon name="folder" /> {fr ? 'Ouvrir dans Fichiers' : 'Open in Files'}</Link>}
        <Link role="menuitem" to={projectLinkTo(cwd)} target="_blank" rel="noopener noreferrer" aria-keyshortcuts="T" onClick={dismiss}>
          <Icon name="external-link" /> {sessionLinkMessages(locale).projectTab}<kbd aria-hidden="true">T</kbd></Link>
        {fileManager && action(t('workspace.fileManager'), 'folder', fileManager)}
        {action(fr ? 'Monter' : 'Move up', 'arrow-up', moveUp)}
        {action(fr ? 'Descendre' : 'Move down', 'arrow-down', moveDown)}
        {action(fr ? 'Replier les autres projets' : 'Collapse other projects', 'chevron-right', collapse)}
        {action(fr ? 'Déplier tous les projets' : 'Expand all projects', 'chevron-down', expand)}
        {action((fr ? 'Archiver les conversations de plus de 7 jours' : 'Archive conversations older than 7 days') + count(preview?.olderCount),
          'folder', preview?.olderIds?.length && change ? () => archive(preview.olderIds!, true) : undefined)}
        {action((fr ? 'Archiver toutes les conversations' : 'Archive all conversations') + count(preview?.archiveCount),
          'folder', preview?.archiveIds?.length && change ? () => archive(preview.archiveIds!, false) : undefined)}
        {action(archiveLabel + count(preview?.archived ?? archiveCount), 'folder', preview?.archived || archiveCount ? openArchive : undefined)}
        {action(fr ? 'Organiser les projets' : 'Organise projects', 'panels', organise)}
        <button type="button" role="menuitem" className="session-row-menu-danger" disabled={busy || !preview?.deleteIds?.length} onClick={askDelete}>
          <Icon name="trash" /> {fr ? 'Tout supprimer…' : 'Delete all conversations…'}{count(preview?.count)}</button>
        {error && <p role="alert">{error}</p>}
      </>;
    }}</SessionRowMenu>}
  </div>;
}
