// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import WorkspacePanel from './WorkspacePanel';
import { I18nProvider } from '../hooks/useI18n';
import { useSessionStore } from '../store/session-store';

it('retires an old file read on checkout change and watches only the new source at the same path', async () => {
  const path = 'docs/Read me.txt';
  const workspace = (id: string) => ({ id, cwd: `/work/${id}`, name: id, displayPath: `/work/${id}`, trusted: true });
  const file = (id: string) => ({ path, name: 'Read me.txt', content: `Source from ${id}`, language: 'text', size: 13, binary: false, modifiedAt: '2025-01-01T00:00:00.000Z' });
  let releaseA!: () => void;
  const responseA = new Promise<Response>(resolve => { releaseA = () => resolve(Response.json(file('a'))); });
  let signalA: AbortSignal | undefined, watchSignal: AbortSignal | undefined;
  const reads: string[] = [], watches: string[] = [], unexpected: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    const cwd = url.searchParams.get('cwd');
    const target = url.searchParams.get('path');
    if (init?.method && init.method !== 'GET' || !cwd || !['/work/a', '/work/b'].includes(cwd)) {
      unexpected.push(input); return Response.json({}, { status: 501 });
    }
    if (url.pathname === '/api/files/git/status') return Response.json({ repository: true, files: [], total: 0, additions: 0, deletions: 0 });
    if (url.pathname === '/api/files') return Response.json({ cwd, path: target, entries: target === '.'
      ? [{ name: 'docs', path: 'docs', isDirectory: true }]
      : [{ name: 'Read me.txt', path, isDirectory: false }] });
    if (url.pathname === '/api/files/content' && target === path) {
      reads.push(cwd);
      if (cwd === '/work/a') { signalA = init?.signal ?? undefined; return responseA; }
      return Response.json(file('b'));
    }
    if (url.pathname === '/api/files/watch' && target === path) {
      watches.push(cwd);
      watchSignal = init?.signal ?? undefined;
      return new Response(new ReadableStream<Uint8Array>({ start(controller) {
        watchSignal?.addEventListener('abort', () => controller.close(), { once: true });
      } }), { headers: { 'Content-Type': 'text/event-stream' } });
    }
    unexpected.push(input);
    return Response.json({ error: 'Unexpected fixture request' }, { status: 501 });
  }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const host = document.createElement('main');
  document.body.append(host);
  const root = createRoot(host);
  const click = async (selector: string) => {
    const control = host.querySelector<HTMLButtonElement>(selector);
    expect(control).not.toBeNull();
    await act(async () => control!.click());
  };
  try {
    useSessionStore.setState({ workspace: workspace('a'), activeSessionId: 'draft:a', drafts: { 'draft:a': 'A draft', 'draft:b': 'B draft' } });
    await act(async () => root.render(<MemoryRouter><I18nProvider><WorkspacePanel /></I18nProvider></MemoryRouter>));
    await click('button[title="docs"]');
    await click(`button[title="${path}"]`);
    expect(reads).toEqual(['/work/a']);
    expect(signalA?.aborted).toBe(false);
    expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain('Read me.txt');
    await act(async () => useSessionStore.setState({ workspace: workspace('b'), activeSessionId: 'draft:b' }));
    expect(signalA?.aborted).toBe(true);
    expect(host.querySelector('button[role=tab]')).toBeNull();
    await click('button[title="docs"]');
    await click('.file-mention');
    expect(useSessionStore.getState().drafts['draft:b']).toContain('@"docs/Read me.txt"');
    expect(useSessionStore.getState().drafts['draft:a']).toBe('A draft');
    await click(`button[title="${path}"]`);
    expect(host.querySelector('.viewer-content')?.textContent).toContain('Source from b');
    await act(async () => releaseA());
    expect(host.querySelector('.viewer-content')?.textContent).toContain('Source from b');
    expect(host.textContent).not.toContain('Source from a');
    expect(reads).toEqual(['/work/a', '/work/b']);
    expect(watches).toEqual(['/work/b']);
    expect(unexpected).toEqual([]);
  } finally {
    releaseA();
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    useSessionStore.setState(useSessionStore.getInitialState(), true);
  }
  expect(watchSignal?.aborted).toBe(true);
});
