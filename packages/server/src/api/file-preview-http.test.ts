import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { link, mkdir, mkdtemp, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { start, stop } from '../index.js';
import { docxDocument, embeddedDocxPng, pdfDocument, richDocxDocument } from '../../../../tests/fixtures/web04-documents.js';

describe('native authenticated document reads', () => {
  let root: string, cwd: string, base: string;
  const admin = 'web04-disposable-admin', user = 'web04-disposable-user';
  const read = (file: string, token = admin, folder = cwd, origin?: string) => fetch(`${base}/api/files/preview?${new URLSearchParams({ cwd: folder, path: file })}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(origin ? { Origin: origin } : {}) },
  });
  beforeAll(async () => {
    vi.stubEnv('AI_HARNESS_AUTH_TOKEN', user); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', admin);
    root = await mkdtemp(path.join(os.tmpdir(), 'aih-preview-http-')); cwd = path.join(root, 'work');
    await mkdir(cwd); await writeFile(path.join(cwd, 'AGENTS.md'), 'Requires explicit project trust.');
    await writeFile(path.join(cwd, 'sample.pdf'), pdfDocument());
    await writeFile(path.join(cwd, 'sample.docx'), docxDocument());
    const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd, allowedRoots: [cwd], enableMockProvider: true });
    base = `http://127.0.0.1:${server.port}`;
  });
  afterAll(async () => { await stop(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); });

  it('requires authentication, current project trust and same-origin admission before reading', async () => {
    expect((await read('sample.docx', '')).status).toBe(401);
    expect((await read('sample.docx')).status).toBe(409);
    expect((await fetch(`${base}/api/workspaces/trust`, { method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd, confirm: true }) })).status).toBe(200);
    expect((await read('sample.pdf', user, cwd, 'https://foreign.invalid')).status).toBe(403);
    const pdf = await read('sample.pdf', user);
    expect(pdf.status).toBe(200); expect(pdf.headers.get('Cache-Control')).toBe('no-store');
    expect(pdf.headers.get('Content-Type')).toContain('application/pdf');
    expect(pdf.headers.get('Content-Disposition')).toBe('attachment');
    expect(Buffer.from(await pdf.arrayBuffer())).toEqual(pdfDocument());
    const docx = await read('sample.docx', user);
    expect(docx.status).toBe(200);
    expect(await docx.json()).toEqual({ kind: 'docx', text: 'Read-only DOCX <script>literal</script>' });
  });

  it('refuses traversal, symbolic/hard links, wrong formats and bounded invalid data without parser diagnostics', async () => {
    await writeFile(path.join(root, 'outside.pdf'), pdfDocument());
    await symlink(path.join(root, 'outside.pdf'), path.join(cwd, 'escape.pdf'));
    await link(path.join(root, 'outside.pdf'), path.join(cwd, 'hard.pdf'));
    for (const filename of ['../outside.pdf', 'escape.pdf', 'hard.pdf']) expect((await read(filename)).ok).toBe(false);
    await writeFile(path.join(cwd, 'wrong.txt'), 'text');
    expect((await read('wrong.txt')).status).toBe(415);
    for (const filename of ['bad.pdf', 'bad.docx']) {
      await writeFile(path.join(cwd, filename), 'private parser diagnostic marker');
      const response = await read(filename);
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ code: 'FILE_PREVIEW_INVALID', error: 'Document preview unavailable.' });
    }
    for (const file of ['large.pdf', 'large.docx']) {
      await writeFile(path.join(cwd, file), Buffer.alloc(2 * 1024 * 1024 + 1));
      expect((await read(file)).status).toBe(413);
    }
  });

  it('decodes bounded text previews with BOMs and Unicode replacement without changing binary or download behavior', async () => {
    expect((await fetch(`${base}/api/workspaces/trust`, { method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd, confirm: true }) })).status).toBe(200);
    const file = (name: string, route = 'content') => fetch(`${base}/api/files/${route}?${new URLSearchParams({ cwd, path: name })}`, {
      headers: { Authorization: `Bearer ${user}` },
    });
    const text = '你好 😀\n\uFEFFseconde ligne';
    const le = Buffer.from('\uFEFF' + text, 'utf16le');
    const be = Buffer.from(le).swap16();
    const cases = [
      { name: 'windows-le.log', bytes: le, content: text, lineCount: 2 },
      { name: 'windows-be.log', bytes: be, content: text, lineCount: 2 },
      { name: 'odd-le.txt', bytes: Buffer.from([0xff, 0xfe, 0x41, 0x00, 0x42]), content: 'A�', lineCount: 1 },
      { name: 'unpaired-be.txt', bytes: Buffer.from([0xfe, 0xff, 0xd8, 0x00, 0x00, 0x41]), content: '�A', lineCount: 1 },
      { name: 'broken-utf8.txt', bytes: Buffer.from([0x41, 0xff, 0x0a, 0xe2, 0x82]), content: 'A�\n�', lineCount: 2 },
      { name: 'utf8-bom.txt', bytes: Buffer.from('\uFEFFexisting text'), content: 'existing text', lineCount: 1 },
    ];
    for (const { name, bytes, content, lineCount } of cases) {
      await writeFile(path.join(cwd, name), bytes);
      const response = await file(name);
      expect(response.status).toBe(200);
      expect.soft(await response.json(), name).toMatchObject({ binary: false, size: bytes.length, content, lineCount });
    }
    await writeFile(path.join(cwd, 'graphic.bin'), Buffer.from([0x41, 0x00, 0xff]));
    const binary = await file('graphic.bin').then(response => response.json());
    expect(binary).toMatchObject({ binary: true, size: 3 });
    expect(binary).not.toHaveProperty('content');
    expect(binary).not.toHaveProperty('lineCount');
    await writeFile(path.join(cwd, 'wide.log'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.alloc(2 * 1024 * 1024)]));
    const oversized = await file('wide.log');
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toMatchObject({ tooLarge: true, downloadable: true, size: 2 * 1024 * 1024 + 2 });
    const download = await file('windows-be.log', 'download');
    expect(download.status).toBe(200);
    expect(Buffer.from(await download.arrayBuffer())).toEqual(be);
    await writeFile(path.join(cwd, 'decoded-sensitive.txt'), Buffer.from(`\uFEFFbefore ${admin} after`, 'utf16le'));
    const sensitive = await file('decoded-sensitive.txt').then(response => response.json());
    expect.soft(sensitive).toMatchObject({ content: 'before [REDACTED] after', binary: false });
  });

  it('pages stable large text without splitting Unicode or credentials and refuses old file versions', async () => {
    expect((await fetch(`${base}/api/workspaces/trust`, { method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd, confirm: true }) })).status).toBe(200);
    const source = (name: string, options: Record<string, string> = {}) => fetch(`${base}/api/files/source?${new URLSearchParams({ cwd, path: name, ...options })}`, {
      headers: { Authorization: `Bearer ${user}` },
    });
    const chunk = 256 * 1024;
    const name = 'large-paged.log', other = 'large-utf16.log';
    const target = path.join(cwd, name);
    const bytes = Buffer.concat([Buffer.alloc(chunk - 2, 65), Buffer.from('😀'), Buffer.alloc(chunk - 8, 65), Buffer.from(admin), Buffer.alloc(2 * 1024 * 1024, 66)]);
    await writeFile(target, bytes);
    await writeFile(path.join(cwd, other), Buffer.from('\uFEFF' + 'A'.repeat(chunk / 2 - 2) + '😀' + 'B'.repeat(1024 * 1024), 'utf16le').swap16());
    const read = async (file: string, cursor?: string, after?: number) => {
      const response = await source(file, cursor ? { cursor, after: String(after) } : {});
      expect(response.status).toBe(200);
      return response.json();
    };
    const first = await read(name);
    expect(first.nextOffset).toBe(chunk);
    expect(first.content.length).toBe(chunk - 2);
    const second = await read(name, first.cursor, chunk);
    expect(second.content.startsWith('😀')).toBe(true);
    expect(second.content.endsWith(admin.slice(0, 6))).toBe(false);
    expect(await read(name, first.cursor, chunk)).toEqual(second);
    const third = await read(name, first.cursor, 2 * chunk);
    expect(third.content.startsWith('[REDACTED]B')).toBe(true);
    const foreign = await source(other, { cursor: first.cursor, after: String(third.nextOffset) });
    expect(foreign.status).toBe(409);
    expect((await source(name, { cursor: first.cursor, after: String(third.nextOffset + 1) })).status).toBe(409);
    await writeFile(target + '.replacement', bytes);
    await rename(target + '.replacement', target);
    const changed = await source(name, { cursor: first.cursor, after: String(third.nextOffset) });
    expect(changed.status).toBe(409);
    expect(await changed.json()).toMatchObject({ code: 'FILE_SOURCE_CHANGED' });
    const wide = await read(other);
    expect(wide.content.length).toBe(chunk / 2 - 2);
    expect((await read(other, wide.cursor, chunk)).content.startsWith('😀B')).toBe(true);
    await truncate(path.join(cwd, other), 1);
    expect((await source(other, { cursor: wide.cursor, after: String(2 * chunk) })).status).toBe(409);
    const oversized = path.join(cwd, 'past-source-limit.log');
    await writeFile(oversized, '');
    await truncate(oversized, 64 * 1024 * 1024 + 1);
    expect((await source(path.basename(oversized))).status).toBe(413);
  });

  it('returns trusted HTML as a typed optional projection and withholds sensitive decoded text', async () => {
    await writeFile(path.join(cwd, 'visual.htm'), Buffer.from('\uFEFF<h2>Bonjour 😀</h2><script>document.title="not used"</script>', 'utf16le').swap16());
    expect((await read('visual.htm', '')).status).toBe(401);
    expect((await fetch(`${base}/api/workspaces/trust`, { method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd, confirm: true }) })).status).toBe(200);
    expect((await read('visual.htm', user, cwd, 'https://foreign.invalid')).status).toBe(403);
    const response = await read('visual.htm', user);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toMatch(/^application\/json/);
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ kind: 'html', nodes: [{ tag: 'h2', children: ['Bonjour 😀'] }] });
    const encoded = [...admin].map(char => `&#${char.codePointAt(0)};`).join('');
    await writeFile(path.join(cwd, 'protected.html'), `<p>${encoded}</p>`);
    expect(await (await read('protected.html')).json()).toEqual({ kind: 'html' });
    await writeFile(path.join(cwd, 'structure-limit.htm'), '<div>'.repeat(16) + 'deep' + '</div>'.repeat(16));
    expect(await (await read('structure-limit.htm')).json()).toEqual({ kind: 'html' });
    await writeFile(path.join(cwd, 'oversized.html'), Buffer.alloc(2 * 1024 * 1024 + 1, 65));
    expect((await read('oversized.html')).status).toBe(413);
  });

  it('redacts decoded DOCX text and refuses sensitive PDF bytes, preserving independent attachment downloads', async () => {
    await writeFile(path.join(cwd, 'secret.docx'), docxDocument(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Before &#119;</w:t></w:r><w:r><w:t>${admin.slice(1)} After</w:t></w:r></w:p>`));
    const text = await read('secret.docx').then(response => response.json());
    expect(text).toEqual({ kind: 'docx', text: 'Before [REDACTED] After' });
    await writeFile(path.join(cwd, 'image-secret.docx'), richDocxDocument(embeddedDocxPng(admin)));
    const rich = await read('image-secret.docx', user);
    expect(rich.status).toBe(200);
    const dto = await rich.json();
    expect(dto.blocks.map((block: { kind: string }) => block.kind)).toEqual(['heading', 'list', 'list', 'table', 'paragraph']);
    expect(JSON.stringify(dto)).not.toContain(admin);
    await writeFile(path.join(cwd, 'secret.pdf'), Buffer.concat([pdfDocument(), Buffer.from(admin)]));
    expect((await read('secret.pdf')).status).toBe(409);
    const download = await fetch(`${base}/api/files/download?${new URLSearchParams({ cwd, path: 'sample.docx' })}`, { headers: { Authorization: `Bearer ${user}` } });
    expect(download.status).toBe(200); expect(Buffer.from(await download.arrayBuffer())).toEqual(docxDocument());
  });
});
