import { afterEach, expect, it, vi } from 'vitest';
import { readDocumentPreview } from './document-preview';
import { setAuthToken } from './api';

afterEach(() => { setAuthToken(''); vi.unstubAllGlobals(); });
it('uses only a fixed authenticated same-origin route with encoded selectors and the owned signal', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('%PDF-test', { headers: { 'Content-Type': 'application/pdf' } }));
  vi.stubGlobal('fetch', fetch); setAuthToken('disposable-preview-token');
  const signal = new AbortController().signal;
  const result = await readDocumentPreview('/work?x#y', 'report.pdf?url=https://foreign.invalid', signal);
  expect(result.kind).toBe('pdf');
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('/api/files/preview?cwd=%2Fwork%3Fx%23y&path=report.pdf%3Furl%3Dhttps%3A%2F%2Fforeign.invalid');
  expect(options).toMatchObject({ credentials: 'same-origin', headers: { Authorization: 'Bearer disposable-preview-token' }, signal });
});
it('bounds the actual streamed bytes even without a trustworthy length and cancels the reader', async () => {
  const cancel = vi.fn();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1)); }, cancel,
  }))));
  await expect(readDocumentPreview('/work', 'huge.pdf', new AbortController().signal)).rejects.toThrow('Preview limit');
  expect(cancel).toHaveBeenCalledOnce();
});
it('requires a bounded document DTO and never reflects server/parser error bodies', async () => {
  for (const response of [new Response('private server diagnostic', { status: 500 }), Response.json({ kind: 'raw-html', text: '<script>' }),
    Response.json({ kind: 'docx', text: 'x'.repeat(200_001) })]) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    await expect(readDocumentPreview('/work', 'sample.docx', new AbortController().signal)).rejects.toThrow('Preview unavailable');
  }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ kind: 'docx', text: '<script>literal</script>' })));
  expect(await readDocumentPreview('/work', 'sample.docx', new AbortController().signal)).toEqual({ kind: 'docx', text: '<script>literal</script>' });
});

it('validates the inert HTML tree and never forwards a tag, attribute or child outside the allowlist', async () => {
  const load = (nodes: unknown) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ kind: 'html', nodes })));
    return readDocumentPreview('/work', 'sample.html', new AbortController().signal);
  };
  const structure = [{ tag: 'h2', children: ['Native HTML'] }, { tag: 'p', children: ['x', { tag: 'br', children: [] }, 'y'] }];
  expect(await load(structure)).toEqual({ kind: 'html', nodes: structure });
  for (const node of [
    { tag: 'iframe', children: [] }, { tag: 'p', children: [], onClick: 'not permitted' },
    { tag: 'div', children: [{ tag: 'a', children: ['external'] }] }, { tag: 'br', children: ['invalid'] },
    { tag: 'p', children: 'invalid shape' }, { tag: 'p', children: ['x'.repeat(128 * 1024 + 1)] },
  ]) expect(await load([node])).toEqual({ kind: 'html' });
});

it('accepts typed structures but falls back to the validated text for an invalid block', async () => {
  const text = { kind: 'docx', text: 'Safe fallback' };
  const good = [{ kind: 'heading', level: 2, text: 'Title' }, { kind: 'list', ordered: true, items: ['One'] },
    { kind: 'table', rows: [['Column']] }, { kind: 'image', png: 'iVBORw0KGgo=' }];
  const load = async (blocks: unknown) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...text, blocks })));
    return readDocumentPreview('/work', 'sample.docx', new AbortController().signal);
  };
  expect(await load(good)).toEqual({ ...text, blocks: good });
  for (const block of [{ kind: 'heading', level: 'script', text: 'bad tag' }, { kind: 'html', html: '<script>' },
    { kind: 'image', png: 'https://external.invalid/file.png' }, { kind: 'image', png: 'iVBORw0KGgo=<svg>' },
    { kind: 'table', rows: Array.from({ length: 1_025 }, () => ['cell']) }]) {
    expect(await load([...good, block])).toEqual(text);
  }
});
