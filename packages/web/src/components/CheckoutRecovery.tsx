import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { browseWorkspace, recoverCheckoutSession, type WorkspaceBrowseResponse } from '../services/api';
import { sessionLinkTo } from './session-address';
import './checkout-recovery.css';

function RecoveryDirectories({ start, choose }: { start?: string; choose: (cwd: string) => void }) {
  const { t, locale } = useI18n();
  const [cursor, setCursor] = useState({ path: start, parent: false });
  const [frame, setFrame] = useState<{ cursor: typeof cursor; listing?: WorkspaceBrowseResponse }>();
  useEffect(() => {
    const request = new AbortController();
    void browseWorkspace(cursor.path, cursor.parent, request.signal).then(result => {
      if (!request.signal.aborted) setFrame({ cursor, listing: result.data });
    });
    return () => request.abort();
  }, [cursor]);
  const heading = useRef<HTMLLegendElement>(null);
  useEffect(() => { if (frame?.listing) heading.current?.focus(); }, [frame]);
  const listing = frame?.listing;
  if (frame?.cursor !== cursor) return <p role="status">{t('common.loading')}…</p>;
  if (!listing) return <p role="alert">{locale.startsWith('fr') ? 'Répertoire indisponible. Saisissez un chemin.' : 'Folder unavailable. Enter a path.'}</p>;
  return <fieldset><legend ref={heading} tabIndex={-1}>{listing.cwd}</legend>
    {listing.parent && <button type="button" onClick={() => setCursor({ path: listing.cwd, parent: true })}>{t('workspace.parent')}</button>}
    <ul>{listing.entries.filter(e => e.isDirectory).map(e => <li key={e.path}><button type="button" onClick={() => setCursor({ path: e.path, parent: false })}>{e.name}</button></li>)}</ul>
    {listing.truncated && <small>{t('workspace.browseTruncated')}</small>}
    <button type="button" onClick={() => choose(listing.cwd)}>{t('workspace.use')}</button>
  </fieldset>;
}

export default function CheckoutRecovery({ id, cwd }: { id: string; cwd: string }) {
  const { locale, t } = useI18n(), fr = locale.startsWith('fr');
  const [open, setOpen] = useState(false), [path, setPath] = useState(''), [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false), [copy, setCopy] = useState<{ id: string; cwd: string; model?: string; thinking?: string }>();
  const [browse, setBrowse] = useState(false), field = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController>(undefined), trigger = useRef<HTMLButtonElement>(null), link = useRef<HTMLAnchorElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (copy) link.current?.focus(); }, [copy]);
  const close = () => { request.current?.abort(); request.current = undefined; setBusy(false); setOpen(false); setBrowse(false); setFailed(false); trigger.current?.focus(); };
  if (copy) return <p className="checkout-recovery"><Link ref={link} reloadDocument to={sessionLinkTo(copy.id, copy.cwd)}>{fr ? 'Ouvrir la conversation récupérée' : 'Open recovered conversation'}</Link> · <code>{copy.cwd}</code><br />
    {t('settings.model')}: {copy.model ?? (fr ? 'valeur de destination' : 'destination default')} · {t('chat.thinking')}: {copy.thinking ?? (fr ? 'valeur de destination' : 'destination default')}</p>;
  return <div className="checkout-recovery"><button ref={trigger} type="button" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
    {fr ? 'Copier dans un autre répertoire' : 'Copy into another checkout'}</button>
    {open && <form onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); close(); } }} onSubmit={async e => {
      e.preventDefault(); if (!path || browse || request.current) return;
      const owner = new AbortController(); request.current = owner; setBusy(true); setFailed(false);
      const result = await recoverCheckoutSession(id, cwd, path, owner.signal);
      if (request.current !== owner || owner.signal.aborted) return;
      request.current = undefined; setBusy(false);
      if (result.success && result.data?.id && result.data.id !== id && result.data.cwd === path) setCopy(result.data);
      else setFailed(true);
    }}>
      <label>{fr ? 'Répertoire de destination' : 'Destination checkout'}<input ref={field} autoFocus required value={path} disabled={busy}
        onChange={e => { setPath(e.target.value); setBrowse(false); setFailed(false); }} /></label>
      <button type="button" aria-expanded={browse} disabled={busy} onClick={() => setBrowse(!browse)}>{t('workspace.browse')}</button>
      {browse && <RecoveryDirectories start={path || undefined} choose={cwd => { setPath(cwd); setFailed(false); setBrowse(false); field.current?.focus(); }} />}
      <p>{fr ? 'Indiquez le chemin absolu existant. Toutes les branches seront copiées sans modifier la source, transférer ses permissions ni lancer un agent.'
        : 'Enter an existing absolute path. All branches will be copied without changing the source, transferring permissions or starting an agent.'}</p>
      {failed && <p role="alert">{fr ? 'Copie impossible. Vérifiez le répertoire et la disponibilité de la source.' : 'Copy unavailable. Check the destination and source availability.'}</p>}
      <button disabled={busy || browse || !path}>{fr ? 'Créer une copie indépendante' : 'Create independent copy'}</button> <button type="button" onClick={close}>{t('common.cancel')}</button>
    </form>}
  </div>;
}
