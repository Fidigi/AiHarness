// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import ChatView from './ChatView';
import IconControlHints from './IconControlHints';
import { I18nProvider } from '../hooks/useI18n';
import { useSessionStore } from '../store/session-store';

it('reads the committed toolbar focus when the lazy hint mounts during keyboard traversal', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('main');
  document.body.append(host);
  const root = createRoot(host);
  const focus = (button: HTMLButtonElement | null) => {
    if (!button) return;
    Object.defineProperty(button, 'innerText', { value: '' }); // jsdom has no layout.
    button.focus();
  };
  try {
    await act(async () => root.render(<>
      <button aria-label="Full history" ref={focus}><span className="ui-icon" /></button>
      <IconControlHints />
    </>));
    expect(document.activeElement).toBe(host.querySelector('button'));
    expect(document.querySelector('.icon-control-hint')?.textContent).toBe('Full history');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it('keeps canonical history, streamed activity and exact Stop owned by the displayed conversation', async () => {
  const date = '2025-01-01T00:00:00.000Z';
  const cwd = '/workspace';
  const workspace = { id: 'workspace', cwd, name: 'Workspace', displayPath: cwd, trusted: false };
  const makeSession = (id: string) => ({
    id, cwd, title: `Chat ${id}`, createdAt: date, updatedAt: date,
    messages: [{ id: `${id}-prompt`, role: 'user' as const, content: `Saved prompt ${id}`, timestamp: date }],
  });
  const a = makeSession('a'), b = makeSession('b');
  const run = { id: 'run-b', sessionId: 'b', cwd, workspaceId: workspace.id, provider: 'mock',
    phase: 'streaming' as const, lastSequence: 1, steerQueue: [], followUpQueue: [] };
  const stopped = { ...run, phase: 'stopped' as const, lastSequence: 6 };
  const store = useSessionStore.getState();
  useSessionStore.setState({ workspace });
  store.syncSession(a);
  store.syncSession(b);
  store.setDraft('a', 'Parked in A');
  store.setDraft('b', 'Parked in B');

  const aborts: string[] = [], posts: string[] = [], unexpected: string[] = [];
  let bStopped = false;
  let emitB: (event: string, data: unknown) => void = () => { throw new Error('B has no stream'); };
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, 'http://localhost').pathname;
    if (path === '/api/agent/palette') return Response.json([]);
    if (path === '/api/configuration/effective') return Response.json({ values: {}, provenance: {} });
    if (path === '/api/agent/sessions/a/state') return Response.json({ sessionId: 'a', lastSequence: 0, session: a });
    if (path === '/api/agent/sessions/b/state') {
      return Response.json({ sessionId: 'b', lastSequence: bStopped ? 6 : 1, session: b, run: bStopped ? stopped : run });
    }
    if ((path === '/api/agent/sessions/a/lease' || path === '/api/agent/sessions/b/lease') && init?.method === 'POST') {
      return Response.json({ renewAfterMs: 1000 });
    }
    if (path === '/api/agent/sessions/a/events' || path === '/api/agent/sessions/b/events') {
      const id = path.split('/')[4];
      const body = new ReadableStream<Uint8Array>({ start(controller) {
        const emit = (event: string, data: unknown) => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        init?.signal?.addEventListener('abort', () => { aborts.push(id); controller.close(); }, { once: true });
        emit('connection.ready', { snapshot: { sessionId: id, lastSequence: id === 'b' ? 1 : 0, ...(id === 'b' && { run }) }, reset: false });
        if (id === 'b') emitB = emit;
      } });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (path === '/api/agent/runs/run-b/stop' && init?.method === 'POST') {
      posts.push(path);
      bStopped = true;
      return Response.json(stopped);
    }
    unexpected.push(`${init?.method ?? 'GET'} ${path}`);
    return Response.json({ error: 'Unexpected fixture request' }, { status: 501 });
  }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('CSS', { supports: () => true });
  const scroll = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTo');
  Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, value: () => {} });
  const host = document.createElement('main');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/chat/a']}>
      <I18nProvider><Link to="/chat/b">Show B</Link><Routes><Route path="/chat/:id" element={<ChatView />} /></Routes></I18nProvider>
    </MemoryRouter>));
    expect(host.querySelector('[role=log]')?.textContent).toContain('Saved prompt a');
    expect(host.querySelector('textarea')?.value).toBe('Parked in A');
    await act(async () => host.querySelector('a')!.click());
    expect(aborts).toEqual(['a']);
    expect(host.querySelector('[role=log]')?.textContent).toContain('Saved prompt b');
    expect(host.querySelector('textarea')?.value).toBe('Parked in B');
    const frame = (type: string, sequence: number, data: unknown, runId = run.id) => emitB(type, {
      protocolVersion: 1, id: `b:${sequence}`, sessionId: 'b', runId, type, timestamp: date, sequence, data,
    });
    await act(async () => {
      frame('run.phase', 3, { phase: 'failed' }, 'foreign');
      frame('retry.scheduled', 2, { attempt: 1, max: 2, delayMs: 200, message: 'Fixture retry' });
      frame('tool.started', 3, { id: 'tool-b', name: 'read', input: { path: 'README.md' } });
      frame('queue.updated', 4, { steer: [{ id: 'steer-b', kind: 'steer', content: 'Keep going', createdAt: date }], followUp: [] });
    });
    expect(useSessionStore.getState().runs.b).toMatchObject({ phase: 'tool', lastSequence: 4, steerQueue: [{ id: 'steer-b' }] });
    expect(host.querySelector('[role=log]')?.getAttribute('aria-busy')).toBe('true');
    const stop = host.querySelector<HTMLButtonElement>('.stop-button');
    expect(stop).not.toBeNull();
    await act(async () => stop!.click());
    expect(posts).toEqual(['/api/agent/runs/run-b/stop']);
    expect(host.querySelector('.stop-button')).toBeNull();
    expect(host.querySelector('textarea')?.value).toBe('Parked in B');
    expect(useSessionStore.getState().drafts.a).toBe('Parked in A');
    expect(unexpected).toEqual([]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    if (scroll) Object.defineProperty(Element.prototype, 'scrollTo', scroll);
    else Reflect.deleteProperty(Element.prototype, 'scrollTo');
    vi.unstubAllGlobals();
    useSessionStore.setState(useSessionStore.getInitialState(), true);
  }
  expect(aborts).toEqual(['a', 'b']);
});
