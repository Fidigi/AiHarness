import { useEffect, useState, type ReactNode } from 'react';
import { apiFetch } from '../services/api-transport';
import './session-history.css';

export default function SessionBranchesPanel({ label, history, children }: {
  label: string; history?: HistoryProps; children: ReactNode;
}) {
  return <nav className="branch-panel" aria-label={label}>{history && <SessionHistory {...history} />}{children}</nav>;
}

interface HistoryView {
  rows: { id: string; role: 'user' | 'assistant'; text: string; active: boolean }[];
  position: 'root' | 'message' | 'other';
  leaf: string | null;
}

const labels = {
  en: { title: 'Conversation history', search: 'Search conversation branches', error: 'Could not load conversation history.', user: 'You', assistant: 'Assistant',
    pending: 'Loading branches…', empty: 'No matching messages.', root: 'Current position is the start of the conversation.', other: 'Current position is not a message.',
    current: 'Current position', active: 'Active branch', inactive: 'Other branch', hint: 'Changes the branch in this conversation. It does not create a copy.' },
  fr: { title: 'Historique de la conversation', search: 'Rechercher dans les branches de la conversation', error: 'Impossible de charger l’historique de la conversation.', user: 'Vous', assistant: 'Assistant',
    pending: 'Chargement des branches…', empty: 'Aucun message correspondant.', root: 'La position actuelle est le début de la conversation.', other: 'La position actuelle n’est pas un message.',
    current: 'Position actuelle', active: 'Branche active', inactive: 'Autre branche', hint: 'Change de branche dans cette conversation sans créer de copie.' },
};

interface HistoryProps {
  id: string;
  leaf?: string;
  disabled: boolean;
  onSelect: (entryId: string) => Promise<void>;
  locale: keyof typeof labels;
}

function SessionHistory({ id, leaf, disabled, onSelect, locale }: HistoryProps) {
  const text = labels[locale];
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ query: string; leaf?: string; view?: HistoryView }>();
  const settled = result && result.query === query && result.leaf === leaf;
  const view = settled ? result.view : undefined;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await apiFetch(`/api/agent/sessions/${encodeURIComponent(id)}/history?${new URLSearchParams({ q: query, view: 'branches' })}`,
          { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as HistoryView;
        if (!controller.signal.aborted) setResult({ query, leaf, view: data });
      } catch { if (!controller.signal.aborted) setResult({ query, leaf }); }
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [id, leaf, open, query]);
  return <details className="session-history" onToggle={event => { setOpen(event.currentTarget.open); setResult(undefined); }}>
    <summary>{text.title}</summary>
    <p>{text.hint}</p>
    <input type="search" aria-label={text.search} placeholder={text.search} value={query} maxLength={256}
      onChange={event => { setResult(undefined); setQuery(event.target.value); }} />
    {!settled ? <p role="status">{text.pending}</p> : !view && <p role="alert">{text.error}</p>}
    {view && view.position !== 'message' && <p>{text[view.position]}</p>}
    {view?.rows.length === 0 && <p role="status">{text.empty}</p>}
    {view?.rows.map(row => {
      const current = view.leaf === row.id;
      return <button key={row.id} type="button" disabled={disabled || current || view.leaf !== (leaf ?? null)}
        aria-current={current || undefined} onClick={() => void onSelect(row.id)}>
        <span>{text[row.role]}: {row.text}</span>
        <small>{text[current ? 'current' : row.active ? 'active' : 'inactive']}</small>
      </button>;
    })}
  </details>;
}
