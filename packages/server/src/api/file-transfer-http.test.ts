import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { link, mkdir, mkdtemp, open, readFile, readdir, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises';
import { request as nodeRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';
import * as multipart from './file-upload.js';
import * as requestLifetime from './session-copy-request.js';

const MIB = 1024 * 1024;
const LIMIT = 100 * MIB;
const boundary = 'a-native-file-transfer-test';
const synthetic = Buffer.alloc(MIB, 0xa5);
const header = (name: string) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
const end = Buffer.from(`--${boundary}--\r\n`);
const newline = Buffer.from('\r\n');
function* payload(size: number) {
  for (let left = size; left > 0; left -= MIB) yield synthetic.subarray(0, Math.min(left, MIB));
}
function* body(parts: Array<[string, number]>, epilogue = 0) {
  for (const [name, size] of parts) { yield header(name); yield* payload(size); yield newline; }
  yield end;
  yield* payload(epilogue);
}

let root: string, cwd: string, base: string, services: RuntimeServices;
const admin = 'file01-disposable-admin', user = 'file01-disposable-user';
const uploadUrl = (collision = 'reject') => `${base}/api/files/upload?${new URLSearchParams({ cwd, path: '.', collision })}`;
const contentType = `multipart/form-data; boundary=${boundary}`;
function upload(signal: AbortSignal, chunks: Buffer | Iterable<Buffer> | AsyncIterable<Buffer>, options: { collision?: string; token?: string; signal?: AbortSignal } = {}) {
  const headers = new Headers({ 'Content-Type': contentType });
  if (options.token !== '') headers.set('Authorization', `Bearer ${options.token ?? admin}`);
  const source = Buffer.isBuffer(chunks) ? new Uint8Array(chunks) : Readable.toWeb(Readable.from(chunks, { objectMode: false })) as ReadableStream<Uint8Array>;
  const init = { method: 'POST', headers, signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal, duplex: 'half', body: source };
  return fetch(uploadUrl(options.collision), init);
}
const read = (signal: AbortSignal, route: string, name: string) => fetch(`${base}/api/files/${route}?${new URLSearchParams({ cwd, path: name })}`, {
  headers: { Authorization: `Bearer ${user}` }, signal,
});

const activeRequests = new Set<Promise<void>>();
const nativeRequestLifetime = requestLifetime.sessionCopyRequest;
const requestObserver = vi.spyOn(requestLifetime, 'sessionCopyRequest').mockImplementation((request, response) => {
  const lifetime = nativeRequestLifetime(request, response), retired = Promise.withResolvers<void>();
  activeRequests.add(retired.promise);
  return { signal: lifetime.signal, dispose: () => {
    lifetime.dispose(); activeRequests.delete(retired.promise); retired.resolve();
  } };
});
afterEach(async () => { while (activeRequests.size) await Promise.all([...activeRequests]); });

beforeAll(async () => {
  vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', admin); vi.stubEnv('AI_HARNESS_AUTH_TOKEN', user);
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-file-transfer-'));
  cwd = path.join(root, 'work'); await mkdir(cwd);
  const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd, allowedRoots: [cwd], enableMockProvider: true,
    runtimeServicesFactory: async (proxy, options) => services = await createRuntimeServices(proxy, options) });
  base = `http://127.0.0.1:${server.port}`;
  const trusted = await fetch(`${base}/api/workspaces/trust`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
    body: JSON.stringify({ cwd, confirm: true }) });
  expect(trusted.status).toBe(200);
});
afterAll(async () => { await stop(); requestObserver.mockRestore(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); });

describe('native text editing', () => {
  const url = (file: string, directory = cwd) => `${base}/api/files/content?${new URLSearchParams({ cwd: directory, path: file })}`;
  const file = (signal: AbortSignal, name: string, token = admin) => fetch(url(name), { signal, headers: { Authorization: `Bearer ${token}` } });
  const save = (signal: AbortSignal, name: string, base: string, text: string, token = admin, directory = cwd) => fetch(url(name, directory), {
    signal, method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ base, text }),
  });
  const revision = async (signal: AbortSignal, name: string) => {
    const response = await file(signal, name); expect(response.status).toBe(200);
    const data = await response.json(); expect(data.edit?.base).toMatch(/^[a-f0-9]{64}$/u);
    return data.edit.base as string;
  };

  it('only replaces exact existing bytes and preserves the UTF-8 BOM, CRLF and file mode', async ({ signal }) => {
    const name = 'edit-roundtrip.txt', target = path.join(cwd, name), original = '\uFEFFalpha\r\nomega';
    await writeFile(target, original, { mode: 0o640 });
    const before = await stat(target), base = await revision(signal, name);
    expect(await (await file(signal, name, user)).json()).not.toHaveProperty('edit');
    expect((await save(signal, name, base, 'forbidden', user)).status).toBe(403);
    expect((await save(signal, name, base, 'alpha\nomega')).status).toBe(204);
    expect((await stat(target)).ino).toBe(before.ino);
    const saved = await save(signal, name, base, 'équipe\nfin\n');
    expect(saved.status).toBe(204);
    expect(await readFile(target)).toEqual(Buffer.from('\uFEFFéquipe\r\nfin\r\n'));
    expect((await stat(target)).mode & 0o777).toBe(0o640);
    const current = await revision(signal, name);
    expect(current).not.toBe(base);
    await writeFile(target, '\uFEFFchange!\r\nfin\r\n'); // Same UTF-8 byte length, different contents.
    const refused = await save(signal, name, current, 'stale');
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'FILE_EDIT_CONFLICT' });
    expect(await readFile(target, 'utf8')).toBe('\uFEFFchange!\r\nfin\r\n');
  });

  it('refuses aliases, unsuitable text, out-of-scope writes and secret-bearing previews without reducing reading limits', async ({ signal }) => {
    await mkdir(path.join(cwd, '.git'), { recursive: true });
    await mkdir(path.join(cwd, 'untrusted'));
    await mkdir(path.join(cwd, 'edit-folder'));
    await writeFile(path.join(cwd, 'edit-folder', 'plain.txt'), 'existing');
    await writeFile(path.join(cwd, 'untrusted', 'plain.txt'), 'untrusted');
    await writeFile(path.join(cwd, '.git', 'edit-sensitive'), 'not editable');
    const name = 'edit-folder/plain.txt', target = path.join(cwd, name), base = await revision(signal, name);
    await symlink(target, path.join(cwd, 'edit-link'));
    await symlink(path.dirname(target), path.join(cwd, 'edit-dir-link'));
    await link(target, path.join(cwd, 'edit-hard-link'));
    const hard = await save(signal, name, base, 'not allowed');
    expect(hard.status).toBe(409);
    await rm(path.join(cwd, 'edit-hard-link'));
    for (const [fileName, bytes, reason] of [
      ['edit-big.txt', Buffer.alloc(256 * 1024 + 1, 0x61), 'size'],
      ['edit-mixed.txt', Buffer.from('one\r\ntwo\n'), 'encoding'],
      ['edit-invalid.txt', Buffer.from([0xc3, 0x28]), 'encoding'],
      ['edit-utf16.txt', Buffer.from([0xff, 0xfe, 0x61, 0]), 'encoding'],
      ['edit-secret.txt', Buffer.from(admin), 'redacted'],
    ] as const) {
      await writeFile(path.join(cwd, fileName), bytes);
      const response = await file(signal, fileName); expect(response.status).toBe(200);
      const snapshot = await response.json();
      expect(snapshot).toMatchObject({ size: bytes.length, edit: { reason } });
      expect(JSON.stringify(snapshot)).not.toContain(admin);
      const rejected = await save(signal, fileName, base, 'not allowed');
      expect([409, 413]).toContain(rejected.status);
      expect(await readFile(path.join(cwd, fileName))).toEqual(bytes);
    }
    for (const alias of ['edit-link', 'edit-dir-link/plain.txt', '.git/edit-sensitive', 'edit-folder/../edit-folder/plain.txt']) {
      expect((await (await file(signal, alias)).json()).edit).toEqual({ reason: 'access' });
      expect((await save(signal, alias, base, 'not allowed')).status).toBe(403);
    }
    expect((await save(signal, '../outside.txt', base, 'not allowed')).status).toBe(403);
    expect((await save(signal, 'edit-sensitive', base, 'not allowed', admin, path.join(cwd, '.git'))).status).toBe(403);
    expect((await save(signal, 'new-edit-file', base, 'not allowed')).status).toBe(404);
    const untrusted = path.join(cwd, 'untrusted');
    expect((await fetch(new URL('/api/workspaces/trust', url(name)), { signal, method: 'DELETE',
      headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd: untrusted, confirm: true }) })).status).toBe(200);
    expect((await save(signal, 'plain.txt', base, 'not allowed', admin, untrusted)).status).toBe(409);
    expect((await save(signal, 'untrusted/plain.txt', base, 'not allowed')).status).toBe(403);
    expect((await (await file(signal, 'untrusted/plain.txt')).json()).edit).toEqual({ reason: 'access' });
    const fresh = await revision(signal, name);
    const blocked = await save(signal, name, fresh, admin);
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: 'CREDENTIAL_REDACTION_REQUIRED' });
    expect((await save(signal, name, fresh, 'x'.repeat(2 * MIB + 1))).status).toBe(413);
    expect(await readFile(target, 'utf8')).toBe('existing');
    expect(await readdir(cwd)).not.toContain('new-edit-file');
  });

  it('queues an HTTP edit behind the original agent tool for the same path, without blocking a neighbor', async ({ signal }) => {
    const name = 'edit-race.txt', neighbor = 'edit-neighbor.txt';
    await Promise.all([name, neighbor].map(fileName => writeFile(path.join(cwd, fileName), 'before')));
    const [base, peerBase] = await Promise.all([revision(signal, name), revision(signal, neighbor)]);
    const holding = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>(), admitted = Promise.withResolvers<void>();
    const original = services.workspaceManager.retainCheckoutUse.bind(services.workspaceManager);
    const request = vi.spyOn(services.workspaceManager, 'retainCheckoutUse').mockImplementation(directory => {
      const release = original(directory); admitted.resolve(); return release;
    });
    let trustChecks = 0;
    const tool = services.extensionRegistry.getTools().find(tool => tool.name === 'edit')!;
    const agent = tool.execute({ path: name, edits: [{ oldText: 'before', newText: 'agent' }] }, {
      cwd, sessionManager: services.sessionManager, notify() {}, isProjectTrusted: async directory => {
        if (++trustChecks === 2) { holding.resolve(); await finish.promise; }
        return services.trustManager.isTrusted(directory);
      },
    }, signal);
    let pending: Promise<Response> | undefined;
    try {
      await Promise.race([holding.promise, Promise.resolve(agent).then(() => { throw new Error('Agent tool settled before its publication guard'); })]);
      pending = save(signal, name, base, 'browser');
      await admitted.promise;
      expect((await save(signal, neighbor, peerBase, 'independent')).status).toBe(204);
      expect(await readFile(path.join(cwd, name), 'utf8')).toBe('before');
      finish.resolve();
      await agent;
      const stale = await pending;
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ code: 'FILE_EDIT_CONFLICT' });
      expect(await readFile(path.join(cwd, name), 'utf8')).toBe('agent');
      expect(await readFile(path.join(cwd, neighbor), 'utf8')).toBe('independent');
    } finally { finish.resolve(); await Promise.allSettled([agent, pending]); request.mockRestore(); }
  });
});

describe('native multipart and attachment ceilings', () => {
  it.for([LIMIT - 1, LIMIT, LIMIT + 1])('applies the file limit to actual bytes (%i)', async (size, { signal }) => {
    const name = `single-${size}.bin`;
    const response = await upload(signal, body([[name, size]]));
    expect(response.status).toBe(size > LIMIT ? 413 : 201);
    if (size > LIMIT) {
      expect(await readdir(cwd)).not.toContain(name);
      return;
    }
    expect(await response.json()).toEqual({ files: [name], collision: 'reject' });
    expect((await stat(path.join(cwd, name))).size).toBe(size);
    if (size !== LIMIT) return;
    const metadata = await read(signal, 'content', name);
    expect(metadata.status).toBe(413);
    expect(await metadata.json()).toMatchObject({ downloadable: true, sourcePageable: false, size });
    expect((await read(signal, 'source', name)).status).toBe(413);
    const recorded = createHash('sha256');
    for await (const chunk of createReadStream(path.join(cwd, name), { signal })) recorded.update(chunk);
    const expected = createHash('sha256');
    for (const chunk of payload(size)) expected.update(chunk);
    expect(recorded.digest('hex')).toBe(expected.digest('hex'));
  });

  it('downloads exactly 100 MiB as a byte-identical attachment', async ({ signal }) => {
    const name = 'attachment-at-limit.bin';
    await pipeline(Readable.from(payload(LIMIT), { objectMode: false }), createWriteStream(path.join(cwd, name)), { signal });
    const download = await read(signal, 'download', name);
    expect(download.status).toBe(200);
    expect(download.headers.get('Content-Disposition')).toContain('attachment');
    const expected = createHash('sha256');
    for (const chunk of payload(LIMIT)) expected.update(chunk);
    const actual = createHash('sha256');
    let received = 0;
    for await (const chunk of download.body!) { actual.update(chunk); received += chunk.length; }
    expect(received).toBe(LIMIT);
    expect(actual.digest('hex')).toBe(expected.digest('hex'));
  });

  it.for([LIMIT - 1, LIMIT, LIMIT + 1])('applies the batch limit before publishing any member (%i)', async (size, { signal }) => {
    const parts: Array<[string, number]> = [[`batch-a-${size}`, 55 * MIB], [`batch-b-${size}`, size - 55 * MIB]];
    const response = await upload(signal, body(parts));
    expect(response.status).toBe(size > LIMIT ? 413 : 201);
    for (const [name, bytes] of parts) {
      if (size > LIMIT) expect(await readdir(cwd)).not.toContain(name);
      else expect((await stat(path.join(cwd, name))).size).toBe(bytes);
    }
  });

  it('bounds envelope overhead independently of file bytes and rejects oversized attachments', async ({ signal }) => {
    const declared = await new Promise<number | undefined>((resolve, reject) => {
      const request = nodeRequest(uploadUrl(), { method: 'POST', agent: false, signal,
        headers: { Authorization: `Bearer ${admin}`, 'Content-Type': contentType, 'Content-Length': LIMIT + MIB + 1 } }, response => {
        response.resume();
        response.on('end', () => { resolve(response.statusCode); request.destroy(); });
      });
      request.on('error', reject);
      request.flushHeaders(); // Admission must reject without waiting for the payload.
    });
    expect(declared).toBe(413);
    const name = 'envelope.bin';
    const overhead = header(name).length + newline.length + end.length;
    expect((await upload(signal, body([[name, 1]], MIB - overhead + 1))).status).toBe(413);
    expect(await readdir(cwd)).not.toContain(name);
    expect((await upload(signal, body([[name, 1]], MIB - overhead))).status).toBe(201);
    const oversized = path.join(cwd, 'not-downloadable.bin');
    await writeFile(oversized, ''); await truncate(oversized, LIMIT + 1);
    expect((await read(signal, 'download', path.basename(oversized))).status).toBe(413);
    const metadata = await read(signal, 'content', path.basename(oversized));
    expect(await metadata.json()).toMatchObject({ downloadable: false, sourcePageable: false });
  });

  it('keeps authentication, path and collision policy before publication', async ({ signal }) => {
    const name = 'notes-é.txt';
    const item = () => Buffer.concat([...body([[name, 2]])]);
    expect((await upload(signal, item(), { token: '' })).status).toBe(401);
    expect((await upload(signal, item(), { token: user })).status).toBe(403);
    expect((await upload(signal, Buffer.concat([...body([['../escape.txt', 2]])]))).status).toBe(400);
    await writeFile(path.join(cwd, name), 'original');
    const duplicate = await upload(signal, Buffer.concat([...body([['must-not-write.bin', 1], [name, 2]])]));
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ code: 'FILE_EXISTS' });
    expect(await readdir(cwd)).not.toContain('must-not-write.bin');
    expect(await readFile(path.join(cwd, name), 'utf8')).toBe('original');
    const renamed = await upload(signal, item(), { collision: 'rename' });
    expect(renamed.status).toBe(201);
    expect(await renamed.json()).toMatchObject({ files: ['notes-é (1).txt'] });
    expect((await upload(signal, item(), { collision: 'overwrite' })).status).toBe(201);
    expect(await readFile(path.join(cwd, name))).toEqual(synthetic.subarray(0, 2));
  });

  it('accepts twenty files but never publishes an over-count batch', async ({ signal }) => {
    const parts = (prefix: string, count: number) => Array.from({ length: count }, (_, index): [string, number] => [`${prefix}-${index}`, 0]);
    expect((await upload(signal, Buffer.concat([...body(parts('accepted-part', 20))]))).status).toBe(201);
    expect((await upload(signal, Buffer.concat([...body(parts('rejected-part', 21))]))).status).toBe(400);
    const names = await readdir(cwd);
    expect(names.filter(name => name.startsWith('accepted-part-'))).toHaveLength(20);
    expect(names.some(name => name.startsWith('rejected-part-'))).toBe(false);
  });

  it('preserves the active credential guard for multipart and beyond the old download ceiling', async ({ signal }) => {
    const name = 'not-published.txt';
    const blocked = await upload(signal, Buffer.concat([header(name), Buffer.from(admin), newline, end]));
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: 'CREDENTIAL_REDACTION_REQUIRED' });
    expect(await readdir(cwd)).not.toContain(name);
    const filename = 'large-sensitive.txt';
    const file = await open(path.join(cwd, filename), 'w');
    try { await file.write(Buffer.from(admin), 0, admin.length, 65 * MIB - 5); }
    finally { await file.close(); }
    const download = await read(signal, 'download', filename);
    expect(download.status).toBe(409);
    expect(download.headers.has('Content-Disposition')).toBe(false);
    expect(await download.json()).toMatchObject({ code: 'CREDENTIAL_REDACTION_REQUIRED' });
  });

  it('does not publish a completed first part when its remaining request is cancelled', async ({ signal }) => {
    const cancelled = Promise.withResolvers<never>(), onCancelled = () => cancelled.reject(signal.reason);
    signal.addEventListener('abort', onCancelled, { once: true });
    const prefix = Buffer.concat([header('no-publish.bin'), Buffer.from('synthetic'), newline, header('unresolved.bin')]);
    const admitted = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(), settled = Promise.withResolvers<void>();
    const controller = new AbortController();
    const parse = multipart.readMultipartUpload;
    const observer = vi.spyOn(multipart, 'readMultipartUpload').mockImplementationOnce((request, signal) => {
      const result = parse(request, signal);
      let seen = 0;
      request.on('data', (chunk: Buffer) => { seen += chunk.length; if (seen >= prefix.length) admitted.resolve(); });
      void result.then(() => settled.resolve(), () => settled.resolve());
      return result;
    });
    async function* partial() { yield prefix; await release.promise; yield end; }
    const pending = upload(signal, partial(), { signal: controller.signal }).then(response => response.status, error => (error as Error).name);
    try {
      await Promise.race([admitted.promise, cancelled.promise]);
      expect((await upload(signal, body([['also-not-written.bin', 1]]))).status).toBe(429);
      controller.abort();
      expect(await pending).toBe('AbortError');
      await Promise.race([settled.promise, cancelled.promise]);
      expect(await readdir(cwd)).not.toContain('no-publish.bin');
      expect(await readdir(cwd)).not.toContain('unresolved.bin');
      expect(await readdir(cwd)).not.toContain('also-not-written.bin');
    } finally {
      signal.removeEventListener('abort', onCancelled);
      controller.abort(); release.resolve(); observer.mockRestore();
    }
  });
});
