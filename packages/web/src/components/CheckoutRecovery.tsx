import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { recoverCheckoutSession } from '../services/api';
import { sessionLinkTo } from './session-address';
import './checkout-recovery.css';

export default function CheckoutRecovery({ id, cwd }: { id: string; cwd: string }) {
  const { locale, t } = useI18n(), fr = locale.startsWith('fr');
  const [open, setOpen] = useState(false), [path, setPath] = useState(''), [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false), [copy, setCopy] = useState<{ id: string; cwd: string }>();
  const request = useRef<AbortController>(undefined), trigger = useRef<HTMLButtonElement>(null), link = useRef<HTMLAnchorElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (copy) link.current?.focus(); }, [copy]);
  const close = () => { request.current?.abort(); request.current = undefined; setBusy(false); setOpen(false); setFailed(false); trigger.current?.focus(); };
  if (copy) return <p className="checkout-recovery"><Link ref={link} reloadDocument to={sessionLinkTo(copy.id, copy.cwd)}>{fr ? 'Ouvrir la conversation récupérée' : 'Open recovered conversation'}</Link> · <code>{copy.cwd}</code></p>;
  return <div className="checkout-recovery"><button ref={trigger} type="button" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
    {fr ? 'Copier dans un autre répertoire' : 'Copy into another checkout'}</button>
    {open && <form onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); close(); } }} onSubmit={async e => {
      e.preventDefault(); if (!path || request.current) return;
      const owner = new AbortController(); request.current = owner; setBusy(true); setFailed(false);
      const result = await recoverCheckoutSession(id, cwd, path, owner.signal);
      if (request.current !== owner || owner.signal.aborted) return;
      request.current = undefined; setBusy(false);
      if (result.success && result.data?.id && result.data.id !== id && result.data.cwd === path) setCopy(result.data);
      else setFailed(true);
    }}>
      <label>{fr ? 'Répertoire de destination' : 'Destination checkout'}<input autoFocus required value={path} disabled={busy}
        onChange={e => { setPath(e.target.value); setFailed(false); }} /></label>
      <p>{fr ? 'Indiquez le chemin absolu existant. Toutes les branches seront copiées sans modifier la source, transférer ses permissions ni lancer un agent.'
        : 'Enter an existing absolute path. All branches will be copied without changing the source, transferring permissions or starting an agent.'}</p>
      {failed && <p role="alert">{fr ? 'Copie impossible. Vérifiez le répertoire et la disponibilité de la source.' : 'Copy unavailable. Check the destination and source availability.'}</p>}
      <button disabled={busy || !path}>{fr ? 'Créer une copie indépendante' : 'Create independent copy'}</button> <button type="button" onClick={close}>{t('common.cancel')}</button>
    </form>}
  </div>;
}
