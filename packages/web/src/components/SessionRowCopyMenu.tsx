import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { useSessionStore, type StoredSession } from '../store/session-store';
import { copyDisplayedSession, forkSavedSession } from '../services/session-row-copy';
import { captureDisplayedSessionCopyTarget } from './session-row-copy-target';
import { SessionLink, sessionLinkTo } from './session-links';
import { sessionLinkMessages } from './session-link-messages';
import SessionRowMenu from './SessionRowMenu';
import { Icon, IconGlyph } from './Icon';
import { railGlyphs } from './rail-glyphs';

export default function SessionRowCopyMenu({ session, inactive, onRequestClose, rename, autoName, generating, remove,
  pinned, archived, togglePin, toggleArchive, unreadMarked, toggleUnread, canFork, insert, organiseFamily }: {
  session: StoredSession; inactive: boolean; onRequestClose?: () => void;
  rename: () => void; autoName: () => void; generating: boolean; remove: () => void;
  pinned?: boolean; archived?: boolean; togglePin?: () => void; toggleArchive?: () => void;
  unreadMarked: boolean; toggleUnread: () => void; canFork: boolean; insert?: () => void; organiseFamily?: () => void;
}) {
  const { t, locale } = useI18n(), navigate = useNavigate(), location = useLocation();
  const fr = locale.startsWith('fr');
  const copy = fr ? {
    action: 'Copier jusqu’à l’entrée affichée', unavailable: 'Une entrée enregistrée de cette conversation est requise.',
    failed: 'Impossible de copier l’entrée affichée.', pending: 'Copie en cours…',
  } : {
    action: 'Copy through displayed entry', unavailable: 'A saved entry in this conversation is required.',
    failed: 'The displayed entry could not be copied.', pending: 'Copying…',
  };
  const workspace = useSessionStore(state => state.workspace);
  const unavailable = useSessionStore(state => state.workspaceUnavailable);
  const activeSessionId = useSessionStore(state => state.activeSessionId);
  const eligible = captureDisplayedSessionCopyTarget(session, workspace, unavailable);
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const [extras, setExtras] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  const pendingRef = useRef(false), mounted = useRef(true), navigation = useRef(location);
  navigation.current = location;
  const available = useRef(!inactive); available.current = !inactive;
  const scene = () => {
    const state = useSessionStore.getState(), route = navigation.current;
    return JSON.stringify([route.key, route.pathname, route.search, route.hash,
      state.workspace?.id, state.workspace?.cwd, state.workspaceUnavailable, state.activeSessionId,
      state.sessions.find(item => item.id === state.activeSessionId)?.activeLeafId]);
  };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; request.current?.abort(); };
  }, []);
  useEffect(() => {
    // A hidden/inert Sidebar stays mounted on mobile. Closing its owner retires
    // this request even when route/session identity stays the same or it reopens.
    request.current?.abort(); setError('');
  }, [inactive, workspace?.id, workspace?.cwd, activeSessionId, location.key, location.pathname, location.search, location.hash]);
  const performBranch = async (dismiss: () => void, fork: boolean) => {
    const state = useSessionStore.getState();
    const currentWorkspace = state.workspace;
    if (!currentWorkspace || state.workspaceUnavailable || currentWorkspace.cwd !== session.cwd
      || !available.current || pendingRef.current) return;
    // Exact copy still requires the displayed saved leaf. Fork acts on the
    // saved session itself and uses the existing server-side run/command guards.
    const target = fork ? undefined : captureDisplayedSessionCopyTarget(session, currentWorkspace, state.workspaceUnavailable);
    if (!target && (!fork || !canFork)) return;
    const owner = scene(), controller = new AbortController(); request.current = controller;
    pendingRef.current = true; setPending(true); setError('');
    try {
      const result = target ? await copyDisplayedSession(target, controller.signal)
        : await forkSavedSession(session.id, currentWorkspace.cwd, controller.signal);
      if (!mounted.current || !available.current || controller.signal.aborted) return;
      const state = useSessionStore.getState(), owned = scene() === owner;
      if (result.success && result.data && !state.workspaceUnavailable
        && state.workspace?.id === currentWorkspace.id && state.workspace.cwd === currentWorkspace.cwd) state.syncSession(result.data);
      if (!owned) return;
      if (result.success && result.data) {
        dismiss(); onRequestClose?.();
        navigate(sessionLinkTo(result.data.id, currentWorkspace.cwd));
      } else setError(fork ? fr ? 'Impossible de créer la branche.' : 'Could not fork the conversation.' : copy.failed);
    } finally {
      if (request.current === controller) {
        request.current = undefined; pendingRef.current = false;
        if (mounted.current) setPending(false);
      }
    }
  };
  return <SessionRowMenu inactive={inactive} resetKey={JSON.stringify([workspace?.id, workspace?.cwd, activeSessionId])}
    title={session.title || t('sidebar.untitled')} onDismiss={() => setExtras(false)}>{dismiss => {
    const action = (label: string, icon: Parameters<typeof Icon>[0]['name'] | 'star', run?: () => void, key?: string, danger?: boolean, wait?: boolean) =>
      <button type="button" role="menuitem" aria-label={label} aria-keyshortcuts={key} disabled={!run} className={danger ? 'session-row-menu-danger' : undefined}
        onClick={() => { if (!wait) dismiss(); run?.(); }}>{icon === 'star' ? <IconGlyph d={railGlyphs.star} /> : <Icon name={icon} />} {label}{key && <kbd aria-hidden="true">{key}</kbd>}</button>;
    return <>
      {!session.draft && action(pinned ? fr ? 'Désépingler' : 'Unpin' : fr ? 'Épingler' : 'Pin', 'star', togglePin, 'P')}
      {action(t('session.rename'), 'edit', rename, 'R')}
      {!session.draft && <>
        {action(fr ? 'Créer une branche' : 'Fork', 'branch', canFork && !pending ? () => void performBranch(dismiss, true) : undefined, 'F', false, true)}
        {action(unreadMarked ? fr ? 'Marquer comme lu' : 'Mark as read' : fr ? 'Marquer comme non lu' : 'Mark as unread', 'info', toggleUnread, 'U')}
        {action(archived ? fr ? 'Restaurer' : 'Restore' : fr ? 'Archiver' : 'Archive', 'folder', toggleArchive, 'A')}
        {action(fr ? 'Insérer dans le chat' : 'Insert into chat', 'conversation', insert, 'I')}
        <SessionLink className="session-new-tab" role="menuitem" sessionId={session.id} cwd={session.cwd || workspace?.cwd}
          target="_blank" rel="noopener noreferrer" aria-label={sessionLinkMessages(locale).sessionTab} aria-keyshortcuts="T" onClick={dismiss}>
          <Icon name="external-link" /> {sessionLinkMessages(locale).sessionTab}<kbd aria-hidden="true">T</kbd></SessionLink>
      </>}
      {!session.draft && <button type="button" className="row-native-extra-trigger" role="menuitem" aria-expanded={extras} onClick={() => setExtras(!extras)}>
        <Icon name="more" /> {fr ? 'Autres actions natives' : 'More native actions'}
      </button>}
      <div className="row-native-extras" data-exposed={extras || !!session.draft}>
        {!session.draft && <>
          {action(t('session.autoName'), 'bot', generating ? undefined : autoName)}
          {action(fr ? 'Organiser cette famille' : 'Organise this family', 'branch', organiseFamily)}
        </>}
        {action(pending ? copy.pending : copy.action, 'copy', eligible && !pending ? () => void performBranch(dismiss, false) : undefined, undefined, false, true)}
        {!eligible && <p>{copy.unavailable}</p>}
      </div>
      {action(t('session.delete'), 'trash', remove, 'D', true)}
      {error && <p role="alert">{error}</p>}
    </>;
  }}</SessionRowMenu>;
}
