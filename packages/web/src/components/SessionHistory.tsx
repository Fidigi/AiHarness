import { useEffect, useState } from 'react';
import { apiFetch } from '../services/api-transport';

interface HistoryRow { id: string; role: 'user' | 'assistant'; text: string }

const labels = {
  en: { title: 'Conversation history', search: 'Search conversation branches', error: 'Could not load conversation history.', user: 'You', assistant: 'Assistant' },
  fr: { title: 'Historique de la conversation', search: 'Rechercher dans les branches de la conversation', error: 'Impossible de charger l’historique de la conversation.', user: 'Vous', assistant: 'Assistant' },
};

export default function SessionHistory({ id, leaf, disabled, onSelect, locale }: {
  id: string;
  leaf?: string;
  disabled: boolean;
  onSelect: (entryId: string) => Promise<void>;
  locale: keyof typeof labels;
}) {
  const text = labels[locale];
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await apiFetch(`/api/agent/sessions/${encodeURIComponent(id)}/history?${new URLSearchParams({ q: query })}`,
          { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as HistoryRow[];
        if (!controller.signal.aborted) { setRows(data); setError(false); }
      } catch { if (!controller.signal.aborted) setError(true); }
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [id, leaf, open, query]);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{text.title}</summary>
    <input type="search" aria-label={text.search} value={query} maxLength={256}
      onChange={event => { setRows([]); setQuery(event.target.value); }} />
    {error && <p role="alert">{text.error}</p>}
    {rows.map(row => <button key={row.id} type="button" disabled={disabled || leaf === row.id}
      aria-current={leaf === row.id || undefined} onClick={() => void onSelect(row.id)}>
      {text[row.role]}: {row.text}
    </button>)}
  </details>;
}
