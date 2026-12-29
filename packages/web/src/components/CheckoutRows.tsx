import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';

const size = 40;

/** Page one checkout's row controls, not its session store or its transcripts. */
export default function CheckoutRows<T extends { id: string }>({ rows, selected, inactive, cwd, incomplete, children }: {
  rows: T[]; selected?: string | null; inactive: boolean; cwd: string; incomplete?: boolean; children: (row: T) => ReactNode;
}) {
  const { locale } = useI18n(), fr = locale.startsWith('fr');
  const [browsing, setBrowsing] = useState<{ selected?: string | null; page: number }>();
  const browse = (page?: number) => setBrowsing(page === undefined ? undefined : { selected, page });
  useEffect(() => { setBrowsing(undefined); }, [selected]);
  const list = useRef<HTMLUListElement>(null), focusSelection = useRef(false);
  const index = rows.findIndex(row => row.id === selected), home = Math.max(0, Math.floor(index / size));
  const last = Math.max(0, Math.ceil(rows.length / size) - 1), page = Math.min(browsing && browsing.selected === selected ? browsing.page : home, last);
  useEffect(() => {
    if (inactive || !last || page !== home || index < 0) return;
    const group = list.current, row = group?.querySelector('li.active');
    const scrollport = group?.closest('.sidebar-sessions');
    if (!group || !row || !scrollport) return;
    if (focusSelection.current) { row.querySelector<HTMLElement>('.session-main')?.focus({ preventScroll: true }); focusSelection.current = false; }
    // The lazy Files slot can shrink the list after the initial deep-link reveal.
    let previousHeight = 0;
    const reveal = () => {
      const item = row.getBoundingClientRect(), box = scrollport.getBoundingClientRect();
      if (!item.height || !box.height) return; // Search can hide this tree before the new selection is painted.
      const wasVisible = !previousHeight || (item.bottom > box.top && item.top < box.top + previousHeight);
      previousHeight = box.height;
      if (!wasVisible) return; // Don't pull a manually scrolled list back to the selection.
      if (item.top < box.top) scrollport.scrollTop += item.top - box.top;
      else if (item.bottom > box.bottom) scrollport.scrollTop += item.bottom - box.bottom;
    };
    reveal();
    const resize = new ResizeObserver(reveal);
    resize.observe(scrollport);
    resize.observe(group);
    return () => resize.disconnect();
  }, [inactive, last, page, home, index, selected]);
  const start = page * size;
  if (!rows.length) return <small className="library-note">{incomplete ? (fr ? 'Aucune conversation dans les lignes chargées.' : 'No conversations in the loaded rows.')
    : fr ? 'Aucune conversation visible dans ce répertoire.' : 'No visible conversations in this checkout.'}</small>;
  return <>
    {last > 0 && <div className="checkout-pager" role="group" aria-label={`${fr ? 'Pages de conversations' : 'Conversation pages'} · ${cwd}`}>
      <button type="button" disabled={!page} aria-label={fr ? 'Conversations précédentes' : 'Previous conversations'} onClick={() => browse(page - 1)}><Icon name="chevron-left" /></button>
      <small aria-live="polite">{start + 1}–{Math.min(start + size, rows.length)} / {rows.length}</small>
      <button type="button" disabled={page >= last} aria-label={fr ? 'Conversations suivantes' : 'Next conversations'} onClick={() => browse(page + 1)}><Icon name="chevron-right" /></button>
      {index >= 0 && page !== home && <button type="button" onClick={() => { focusSelection.current = true; browse(undefined); }}>{fr ? 'Afficher la conversation sélectionnée' : 'Show selected conversation'}</button>}
    </div>}
    <ul ref={list}>{rows.slice(start, start + size).map(children)}</ul>
  </>;
}
