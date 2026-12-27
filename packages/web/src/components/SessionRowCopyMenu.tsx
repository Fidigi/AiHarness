import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { useSessionStore, type StoredSession } from '../store/session-store';
import { copyDisplayedSession } from '../services/session-row-copy';
import { captureDisplayedSessionCopyTarget } from './session-row-copy-target';
import { SessionLink, sessionLinkTo } from './session-links';
import { sessionLinkMessages } from './session-link-messages';
import SessionRowMenu from './SessionRowMenu';
import { Icon } from './Icon';

export default function SessionRowCopyMenu({ session, inactive, onRequestClose, rename, autoName, generating, remove, organiseFamily }: {
  session: StoredSession; inactive: boolean; onRequestClose?: () => void;
  rename: () => void; autoName: () => void; generating: boolean; remove: () => void; organiseFamily?: () => void;
}) {
  const { t, locale } = useI18n(), navigate = useNavigate(), location = useLocation();
  const copy = locale.startsWith('fr') ? {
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
  const performCopy = async (dismiss: () => void) => {
    // All target primitives are owned before the first await. Never refresh a
    // missing leaf from later source state, the last message or the current page.
    const target = captureDisplayedSessionCopyTarget(session, useSessionStore.getState().workspace,
      useSessionStore.getState().workspaceUnavailable);
    if (!target || !available.current || pendingRef.current) return;
    const owner = scene(), controller = new AbortController(); request.current = controller;
    pendingRef.current = true; setPending(true); setError('');
    try {
      const result = await copyDisplayedSession(target, controller.signal);
      if (!mounted.current || !available.current || controller.signal.aborted) return;
      const state = useSessionStore.getState(), owned = scene() === owner;
      if (result.success && result.data && !state.workspaceUnavailable
        && state.workspace?.id === target.workspaceId && state.workspace.cwd === target.cwd) state.syncSession(result.data);
      if (!owned) return;
      if (result.success && result.data) {
        dismiss(); onRequestClose?.();
        navigate(sessionLinkTo(result.data.id, target.cwd));
      } else setError(copy.failed);
    } finally {
      if (request.current === controller) {
        request.current = undefined; pendingRef.current = false;
        if (mounted.current) setPending(false);
      }
    }
  };
  return <SessionRowMenu inactive={inactive} resetKey={JSON.stringify([workspace?.id, workspace?.cwd, activeSessionId])}
    title={session.title || t('sidebar.untitled')}>{dismiss => <>
      <button type="button" role="menuitem" disabled={!eligible || pending} onClick={() => void performCopy(dismiss)}>
        <Icon name="copy" /> {pending ? copy.pending : copy.action}
      </button>
      {!eligible && <p>{copy.unavailable}</p>}
      <button role="menuitem" aria-label={t('session.rename')} onClick={() => { dismiss(); rename(); }}><Icon name="edit" /> {t('session.rename')}</button>
      {!session.draft && <button role="menuitem" disabled={generating} onClick={() => { dismiss(); autoName(); }}><Icon name="bot" /> {t('session.autoName')}</button>}
      {!session.draft && <button role="menuitem" disabled={!organiseFamily} onClick={() => { dismiss(); organiseFamily?.(); }}>
        <Icon name="branch" /> {locale.startsWith('fr') ? 'Organiser cette famille' : 'Organise this family'}</button>}
      {!session.draft && <SessionLink className="session-new-tab" role="menuitem" sessionId={session.id} cwd={session.cwd || workspace?.cwd}
        target="_blank" rel="noopener noreferrer" aria-label={sessionLinkMessages(locale).sessionTab} onClick={dismiss}>
        <Icon name="external-link" /> {sessionLinkMessages(locale).sessionTab}</SessionLink>}
      <button role="menuitem" className="session-row-menu-danger" aria-label={t('session.delete')}
        onClick={() => { dismiss(); remove(); }}><Icon name="trash" /> {t('session.delete')}</button>
      {error && <p role="alert">{error}</p>}
    </>}</SessionRowMenu>;
}
