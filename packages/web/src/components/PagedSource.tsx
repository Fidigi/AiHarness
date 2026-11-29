import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { apiFetch } from '../services/api-transport';
import './paged-source.css';

type Page = { startLine: number; content: string; cursor: string; nextOffset: number };
type Props = { cwd: string; path: string; size: number; modifiedAt: string; french: boolean; reopen(): void };

export default function PagedSource({ cwd, path, size, modifiedAt, french, reopen }: Props) {
  const copy = french ? {
    more: 'Charger la suite', all: 'Charger tout', cancel: 'Annuler', loading: 'Lecture en cours…',
    page: 'Page de source chargée', binary: 'Ce fichier binaire ne possède pas de vue source.',
    changed: 'Le fichier ou la lecture a changé. Rouvrez le fichier pour recommencer.',
    failed: 'Impossible de lire la suite.', reopen: 'Rouvrir le fichier', position: 'octets lus',
  } : {
    more: 'Load more', all: 'Load all', cancel: 'Cancel', loading: 'Reading source…',
    page: 'Loaded source page', binary: 'This binary file has no source view.',
    changed: 'The file or read has changed. Reopen the file to start again.',
    failed: 'Could not read the next page.', reopen: 'Reopen file', position: 'bytes read',
  };
  const pages = useRef<Page[]>([]), nextLine = useRef(1);
  const controller = useRef<AbortController | undefined>(undefined);
  const viewport = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [binary, setBinary] = useState(false);
  const [changed, setChanged] = useState(false);
  const [failed, setFailed] = useState(false);
  const displayed = pages.current[index];
  const offset = pages.current[count - 1]?.nextOffset ?? 0;
  const lines = useMemo(() => {
    if (!displayed) return [];
    const rows = displayed.content.split('\n');
    if (displayed.nextOffset < size && rows.at(-1) === '') rows.pop();
    return rows;
  }, [displayed, size]);
  const virtualizer = useVirtualizer({ count: lines.length, getScrollElement: () => viewport.current,
    estimateSize: () => 20, overscan: 8 });

  const load = async (all: boolean) => {
    if (controller.current || changed || binary || offset >= size) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setFailed(false);
    try {
      do {
        const prior = pages.current.at(-1);
        const query = new URLSearchParams({ cwd, path });
        if (prior) { query.set('cursor', prior.cursor); query.set('after', String(prior.nextOffset)); }
        const response = await apiFetch(`/api/files/source?${query}`, { signal: request.signal });
        if (controller.current !== request || request.signal.aborted) return;
        if (response.status === 404 || response.status === 409 || response.status === 413) { setChanged(true); return; }
        if (!response.ok) { setFailed(true); return; }
        const page = await response.json() as Partial<Page> & { size?: number; modifiedAt?: string; binary?: boolean };
        if (controller.current !== request || request.signal.aborted) return;
        if (page.size !== size || page.modifiedAt !== modifiedAt) { setChanged(true); return; }
        if (page.binary === true && !prior) { setBinary(true); return; }
        if (typeof page.cursor !== 'string' || typeof page.content !== 'string' || typeof page.nextOffset !== 'number'
          || (prior && page.cursor !== prior.cursor) || !Number.isSafeInteger(page.nextOffset)
          || page.nextOffset <= (prior?.nextOffset ?? 0) || page.nextOffset > size
          || page.nextOffset - (prior?.nextOffset ?? 0) > 256 * 1024) { setChanged(true); return; }
        pages.current.push({ content: page.content, cursor: page.cursor, nextOffset: page.nextOffset, startLine: nextLine.current });
        for (let line = page.content.indexOf('\n'); line !== -1; line = page.content.indexOf('\n', line + 1)) nextLine.current++;
        setCount(pages.current.length);
        if (!all) setIndex(pages.current.length - 1);
        if (page.nextOffset === size) break;
      } while (all && !request.signal.aborted);
    } catch {
      if (controller.current === request && !request.signal.aborted) setFailed(true);
    } finally {
      if (controller.current === request) { controller.current = undefined; setBusy(false); }
    }
  };
  useEffect(() => {
    void load(false);
    return () => { controller.current?.abort(); controller.current = undefined; };
  }, []); // The owner mounts a new reader for each version and view.
  useEffect(() => { if (viewport.current) viewport.current.scrollTop = 0; }, [index]);
  const available = !binary && !changed && offset < size;
  return <section className="paged-source">
    <div className="paged-source-toolbar">
      <span role="status">{binary ? copy.binary : changed ? copy.changed : failed ? copy.failed : busy ? copy.loading : ''}</span>
      {!binary && <span>{offset.toLocaleString()} / {size.toLocaleString()} {copy.position}</span>}
      {count > 0 && <select aria-label={copy.page} value={index} onChange={event => setIndex(Number(event.target.value))}>
        {Array.from({ length: count }, (_, page) => <option key={page} value={page}>{page + 1} / {count}</option>)}
      </select>}
      {available && <><button disabled={busy} onClick={() => void load(false)}>{copy.more}</button>
        <button disabled={busy} onClick={() => void load(true)}>{copy.all}</button></>}
      {busy && <button onClick={() => controller.current?.abort()}>{copy.cancel}</button>}
      {changed && <button onClick={reopen}>{copy.reopen}</button>}
    </div>
    <div className="paged-source-viewport" ref={viewport}>
      {displayed && <pre className="source-view" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map(row => <span key={row.key} style={{ transform: `translateY(${row.start}px)` }}>
          <i>{displayed.startLine + row.index}</i><code>{lines[row.index] || ' '}</code>
        </span>)}
      </pre>}
    </div>
  </section>;
}
