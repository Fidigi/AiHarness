import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SessionQuotePreview } from '@ai-harness/core';
import type { StoredSession } from '../store/session-store';
import { fetchSessionQuote } from '../services/session-quotes';
import { useComposerMenuSpace } from './ComposerSuggestions';
import './session-quotes.css';

export default function SessionQuotes({ open, direct, items, sessions, sessionId, cwd, fr, busy, onAdd, onRemove }: {
  open: boolean;
  direct?: readonly [string, string, string?];
  items: readonly SessionQuotePreview[];
  sessions: readonly StoredSession[];
  sessionId: string;
  cwd: string;
  fr: boolean;
  busy: boolean;
  onAdd: (quote: SessionQuotePreview, fromRail?: boolean) => void;
  onRemove: (sessionId: string) => void;
}) {
  const latest = useRef({ onAdd, items });
  latest.current = { onAdd, items };
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!direct) return;
    const controller = new AbortController();
    const [, source, sourceCwd] = direct;
    const admitted = source !== sessionId && items.length < 3 && !items.some(quote => quote.sessionId === source)
      && (sourceCwd && sourceCwd !== cwd || sessions.some(row => row.id === source && row.cwd === cwd
        && !row.draft && !row.sideChat && row.metadata?.subagent !== true));
    if (!admitted) return;
    setUnavailable(false);
    void fetchSessionQuote(source, cwd, controller.signal, sourceCwd).then(quote => {
      if (!controller.signal.aborted && latest.current.items.length < 3
        && !latest.current.items.some(item => item.sessionId === source)) latest.current.onAdd(quote, true);
    }).catch(() => {
      if (!controller.signal.aborted) setUnavailable(true);
    });
    return () => controller.abort();
  }, [direct, cwd, sessionId]);
  return <>
    {unavailable && <p role="alert">{fr ? 'Citation indisponible.' : 'Quote unavailable.'}</p>}
    {open && <QuotePicker {...{ fr, cwd, sessionId, sessions, items, onAdd }} />}
    {items.length > 0 && <div className="session-quote-items">
      {items.map(item => <div key={item.sessionId}>
        <details>
          <summary>{item.title}{item.truncated ? (fr ? ' (tronquée)' : ' (truncated)') : ''}</summary>
          <pre>{item.text}</pre>
        </details>
        <button type="button" disabled={busy} onClick={() => onRemove(item.sessionId)}
          aria-label={`${fr ? 'Retirer la citation' : 'Remove quote'}: ${item.title}`}>×</button>
      </div>)}
    </div>}
  </>;
}

function QuotePicker({ fr, cwd, sessionId, sessions, items, onAdd }: {
  fr: boolean; cwd: string; sessionId: string; sessions: readonly StoredSession[];
  items: readonly SessionQuotePreview[]; onAdd: (quote: SessionQuotePreview) => void;
}) {
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<SessionQuotePreview>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  const search = useRef<HTMLInputElement>(null), excerpt = useRef<HTMLPreElement>(null), focusPreview = useRef(false);
  useEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    if (preview && focusPreview.current) excerpt.current?.focus();
  }, [preview]);
  const matches = sessions.filter(row => row.cwd === cwd && row.id !== sessionId && !row.draft && !row.sideChat
    && row.metadata?.subagent !== true && !items.some(item => item.sessionId === row.id)
    && (row.title || row.id).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0, 12);
  const load = async (id: string, invoker: HTMLButtonElement) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true); setFailed(false); setPreview(undefined);
    try {
      const quote = await fetchSessionQuote(id, cwd, controller.signal);
      if (!controller.signal.aborted) {
        focusPreview.current = document.activeElement === invoker;
        setPreview(quote);
      }
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (!controller.signal.aborted) setPending(false); }
  };
  const title = fr ? 'Citer une conversation' : 'Quote a conversation';
  const shell = useRef<HTMLElement>(null), results = useRef<HTMLDivElement>(null);
  useComposerMenuSpace(shell);
  return <section ref={shell} className="composer-menu session-quote-picker" aria-label={title}>
    <div className="composer-menu-header"><span>{title}{!preview && matches.length > 0 ? ` · ${matches.length}` : ''}</span></div>
    <div className="composer-menu-scroll">
      <input ref={search} type="search" value={query} aria-label={fr ? 'Rechercher une conversation à citer' : 'Find a conversation to quote'}
        placeholder={fr ? 'Rechercher dans ce checkout' : 'Find in this checkout'}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === 'Enter') event.preventDefault();
          if (event.key === 'ArrowDown' && results.current?.firstElementChild) {
            event.preventDefault();
            results.current.querySelector('button')?.focus();
          }
        }}
        onChange={event => {
          request.current?.abort(); setPending(false); setPreview(undefined); setFailed(false); setQuery(event.target.value);
        }} />
      {pending && <p role="status">{fr ? 'Chargement de l’aperçu…' : 'Loading preview…'}</p>}
      {failed && <p role="alert">{fr ? 'Citation indisponible.' : 'Quote unavailable.'}</p>}
      {preview ? <>
        {preview.truncated && <p role="status">{fr ? 'Aperçu tronqué.' : 'Truncated preview.'}</p>}
        <pre ref={excerpt} aria-label={fr ? 'Aperçu de la citation' : 'Quote preview'} tabIndex={0}>{preview.text}</pre>
        <button type="button" onClick={() => onAdd(preview)}>{fr ? 'Ajouter la citation' : 'Add quote'}</button>
        <button type="button" onClick={() => { setPreview(undefined); search.current?.focus(); }}>{fr ? 'Choisir une autre source' : 'Choose another source'}</button>
      </> : matches.length ? <div ref={results} className="composer-menu-results" aria-busy={pending || undefined}>
        {matches.map(row => <button key={row.id} type="button" onClick={event => void load(row.id, event.currentTarget)}
          onKeyDown={({ key, currentTarget, nativeEvent, preventDefault }) => {
            if (nativeEvent.isComposing || !['ArrowUp', 'ArrowDown'].includes(key)) return;
            const next = key === 'ArrowDown' ? currentTarget.nextElementSibling : currentTarget.previousElementSibling ?? search.current;
            if (next instanceof HTMLElement) { preventDefault(); next.focus(); }
          }}>{row.title || row.id}</button>)}
      </div> : <p role="status">{fr ? 'Aucune conversation correspondante.' : 'No matching conversations.'}</p>}
    </div>
  </section>;
}
