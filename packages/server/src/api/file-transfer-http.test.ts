import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, readdir, rm, stat, truncate, writeFile } from 'node:fs/promises';
import { request as nodeRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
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

let root: string, cwd: string, base: string;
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
  const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd, allowedRoots: [cwd], enableMockProvider: true });
  base = `http://127.0.0.1:${server.port}`;
  const trusted = await fetch(`${base}/api/workspaces/trust`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
    body: JSON.stringify({ cwd, confirm: true }) });
  expect(trusted.status).toBe(200);
});
afterAll(async () => { await stop(); requestObserver.mockRestore(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); });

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
