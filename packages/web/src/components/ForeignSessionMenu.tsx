import { useEffect, useRef, useState } from 'react';
import { useHref, useLocation } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { forkSavedSession } from '../services/session-row-copy';
import { Icon, IconGlyph } from './Icon';
import { railGlyphs } from './rail-glyphs';
import { canLeaveCheckout } from './checkout-navigation';
import { SessionLink } from './session-links';
import { sessionLinkMessages } from './session-link-messages';
import SessionRowMenu from './SessionRowMenu';

export default function ForeignSessionMenu({ id, cwd, title, inactive, pinned, archived, unread, rename, remove, pin, archive, toggleUnread, fork, insert }: {
  id: string; cwd: string; title: string; inactive: boolean; pinned: boolean; archived: boolean; unread: boolean;
  rename?: () => void; remove?: () => void; pin?: () => void; archive?: () => void; toggleUnread: () => void; fork: boolean; insert?: () => void;
}) {
  const { t, locale } = useI18n(), fr = locale.startsWith('fr');
  const base = useHref('/chat/'), location = useLocation();
  const request = useRef<AbortController | undefined>(undefined);
  const [pending, setPending] = useState(false), [error, setError] = useState(false), [result, setResult] = useState<string>();
  const cancel = () => { request.current?.abort(); request.current = undefined; setPending(false); };
  useEffect(() => {
    setError(false); setResult(undefined);
    return () => { request.current?.abort(); request.current = undefined; };
  }, [inactive, location.key]);
  const begin = async () => {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller; setPending(true); setError(false); setResult(undefined);
    const response = await forkSavedSession(id, cwd, controller.signal, true);
    if (controller.signal.aborted) return;
    setPending(false); request.current = undefined;
    if (!response.success || !response.data) { setError(true); return; }
    if (canLeaveCheckout()) window.location.assign(`${base}${encodeURIComponent(response.data.id)}?cwd=${encodeURIComponent(cwd)}`);
    else setResult(response.data.id);
  };
  return <SessionRowMenu inactive={inactive} resetKey={cwd} title={title} onDismiss={cancel}>{dismiss => {
    const action = (label: string, key: string, icon: Parameters<typeof Icon>[0]['name'] | 'star', run?: () => void) =>
      <button type="button" role="menuitem" aria-label={label} aria-keyshortcuts={key} disabled={!run}
        className={key === 'D' ? 'session-row-menu-danger' : undefined}
        onClick={() => { if (key !== 'F') dismiss(); run?.(); }}>
        {icon === 'star' ? <IconGlyph d={railGlyphs.star} /> : <Icon name={icon} />} {label}<kbd aria-hidden="true">{key}</kbd>
      </button>;
    return <>
      {action(pinned ? fr ? 'Désépingler' : 'Unpin' : fr ? 'Épingler' : 'Pin', 'P', 'star', pin)}
      {action(t('session.rename'), 'R', 'edit', rename)}
      {action(fr ? 'Créer une branche' : 'Fork', 'F', 'branch', fork && !pending && !result ? () => void begin() : undefined)}
      {action(unread ? fr ? 'Marquer comme lu' : 'Mark as read' : fr ? 'Marquer comme non lu' : 'Mark as unread', 'U', 'info', toggleUnread)}
      {action(archived ? fr ? 'Restaurer' : 'Restore' : fr ? 'Archiver' : 'Archive', 'A', 'folder', archive)}
      {action(fr ? 'Insérer dans le chat' : 'Insert into chat', 'I', 'conversation', insert)}
      <SessionLink reloadDocument role="menuitem" sessionId={id} cwd={cwd} target="_blank" rel="noopener noreferrer"
        aria-label={sessionLinkMessages(locale).sessionTab} aria-keyshortcuts="T" onClick={dismiss}>
        <Icon name="external-link" /> {sessionLinkMessages(locale).sessionTab}<kbd aria-hidden="true">T</kbd>
      </SessionLink>
      {action(t('session.delete'), 'D', 'trash', remove)}
      {pending && <p role="status">{t('common.loading')}…</p>}
      {error && <p role="alert">{fr ? 'Impossible de créer la branche.' : 'Could not fork the conversation.'}</p>}
      {result && <SessionLink reloadDocument role="menuitem" sessionId={result} cwd={cwd} target="_blank" rel="noopener noreferrer" onClick={dismiss}>
        {fr ? 'Ouvrir la branche dans un nouvel onglet' : 'Open the fork in a new tab'}
      </SessionLink>}
    </>;
  }}</SessionRowMenu>;
}
