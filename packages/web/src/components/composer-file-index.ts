import { searchFiles, type WorkspaceFileIndex } from '../services/file-index';

export interface FileSuggestion { path: string; isDirectory: boolean }
type IndexData = WorkspaceFileIndex;
export interface FileIndex { cwd: string; data: IndexData }
export interface FileMatches {
  files: FileSuggestion[];
  status?: 'busy' | 'failed' | 'empty';
}

function entries(data?: IndexData): FileSuggestion[] {
  return [
    ...(data?.directories ?? []).map(path => ({ path, isDirectory: true })),
    ...(data?.files ?? []).map(path => ({ path, isDirectory: false })),
  ];
}

function rank(items: FileSuggestion[], query: string): FileSuggestion[] {
  const normalized = query.toLocaleLowerCase();
  return items.flatMap(item => {
    if (!normalized) return [{ item, score: item.isDirectory ? 0 : 1 }];
    const value = item.path.toLocaleLowerCase();
    const exact = value.indexOf(normalized);
    if (exact >= 0) return [{ item, score: exact * 2 + (item.isDirectory ? 0 : 1) }];
    let cursor = 0;
    let gaps = 0;
    for (const character of normalized) {
      const found = value.indexOf(character, cursor);
      if (found < 0) return [];
      gaps += found - cursor;
      cursor = found + 1;
    }
    return [{ item, score: 1_000 + gaps + (item.isDirectory ? 0 : 1) }];
  }).sort((left, right) => left.score - right.score || left.item.path.localeCompare(right.item.path))
    .slice(0, 10).map(match => match.item);
}

export async function searchComposerFiles(cwd: string, query: string, cache: { current?: FileIndex }, signal: AbortSignal,
  publish: (result: FileMatches) => void): Promise<void> {
  if (signal.aborted) return;
  const data = cache.current?.cwd === cwd ? cache.current.data : (await searchFiles(cwd, '', signal)).data;
  if (signal.aborted) return;
  if (!data) { publish({ files: [], status: 'failed' }); return; }
  cache.current = { cwd, data };
  const files = rank(entries(data), query);
  if (!data.truncated || !query) {
    publish({ files, status: files.length ? undefined : 'empty' });
    return;
  }
  publish({ files, status: 'busy' });
  await new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
    const timer = setTimeout(finish, 160);
    signal.addEventListener('abort', finish, { once: true });
  });
  if (signal.aborted) return;
  const result = await searchFiles(cwd, query, signal);
  if (signal.aborted) return;
  if (!result.success) { publish({ files, status: 'failed' }); return; }
  const full = rank([...new Map([...entries(data), ...entries(result.data)].map(item => [item.path, item])).values()], query);
  publish({ files: full, status: full.length ? undefined : 'empty' });
}
