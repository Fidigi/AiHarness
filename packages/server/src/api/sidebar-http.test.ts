import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import filesystem from 'node:fs/promises';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { lstat, mkdtemp, mkdir, readFile, readdir, rm, utimes } from 'node:fs/promises';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { createRuntimeServices } from '../runtime/services.js';
import { SidebarStateStore } from '../runtime/sidebar-state.js';

let root: string, dataDir: string, cwd: string, base: string;
const previous = { AI_HARNESS_AUTH_TOKEN: process.env.AI_HARNESS_AUTH_TOKEN, AI_HARNESS_ADMIN_TOKEN: process.env.AI_HARNESS_ADMIN_TOKEN };
const headers = () => ({ Authorization: 'Bearer sidebar-user', Origin: base, 'Content-Type': 'application/json' });
const get = () => fetch(base + '/api/sessions/ui-state', { headers: headers() });
const post = (body: unknown, origin = base) => fetch(base + '/api/sessions/ui-state', { method: 'POST', headers: { ...headers(), Origin: origin }, body: JSON.stringify(body) });
const sessionPost = (route: string, body: unknown) => fetch(base + '/api/sessions' + route, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
async function launch(onClosed?: () => void) {
  const server = await start({ port: 0, host: '127.0.0.1', dataDir, defaultCwd: cwd, allowedRoots: [cwd], enableMockProvider: true,
    ...(onClosed ? { runtimeServicesFactory: async (...args: Parameters<typeof createRuntimeServices>) => {
      const services = await createRuntimeServices(...args), close = services.close;
      services.close = async () => { await close(); onClosed(); };
      return services;
    } } : {}),
  });
  base = `http://127.0.0.1:${server.port}`;
}
function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function heldRead() {
  const runtimeClosed = deferred(), serverClosed = deferred(), responseClosed = deferred(), admitted = deferred(), release = deferred(), acknowledged = deferred();
  await stop(); await launch(() => runtimeClosed.resolve());
  const session = await (await sessionPost('', { cwd, title: 'Shutdown publication' })).json() as { id: string };
  const message = await (await sessionPost(`/${session.id}/messages`, { role: 'assistant', content: 'Durable shutdown tail' })).json() as { id: string };
  const state = await (await fetch(`${base}/api/agent/sessions/${session.id}/state`, { headers: headers() })).json() as { session: { messagePage: { readEpoch: string } } };
  const receipt = { sessionId: session.id, messageId: message.id, cwd, epoch: state.session.messagePage.readEpoch };
  const originalRename = filesystem.rename, originalEmit = http.Server.prototype.emit, originalAck = SidebarStateStore.prototype.acknowledgeRead;
  filesystem.rename = async (from, to) => {
    if (path.basename(String(to)) === 'sidebar-state.json') { admitted.resolve(); await release.promise; }
    return originalRename(from, to);
  };
  syncBuiltinESMExports();
  http.Server.prototype.emit = function (event: string | symbol, ...args: any[]) {
    if (event === 'request' && args[0].url === '/api/sessions/ui-state/read') {
      this.once('close', () => serverClosed.resolve());
      args[1].once('close', () => responseClosed.resolve());
    }
    return originalEmit.call(this, event, ...args);
  };
  SidebarStateStore.prototype.acknowledgeRead = async function (...args) {
    try { return await originalAck.apply(this, args); }
    finally { acknowledged.resolve(); }
  };
  const request = http.request(`${base}/api/sessions/ui-state/read`, { method: 'POST', headers: { ...headers(), Connection: 'close' } });
  const clientClosed = new Promise<string | undefined>(resolve => { request.once('error', error => resolve((error as NodeJS.ErrnoException).code)); });
  request.end(JSON.stringify(receipt));
  return {
    receipt, release: () => release.resolve(), acknowledged: acknowledged.promise,
    async disconnect() { await admitted.promise; request.destroy(); await responseClosed.promise; expect(await clientClosed).toBe('ECONNRESET'); },
    async otherOwnersClosed() { await Promise.all([runtimeClosed.promise, serverClosed.promise]); await new Promise<void>(resolve => setImmediate(resolve)); },
    async restore() {
      release.resolve();
      try { await acknowledged.promise; await stop(); }
      finally {
        filesystem.rename = originalRename; syncBuiltinESMExports();
        http.Server.prototype.emit = originalEmit; SidebarStateStore.prototype.acknowledgeRead = originalAck;
      }
    },
  };
}
beforeAll(async () => {
  process.env.AI_HARNESS_AUTH_TOKEN = 'sidebar-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'sidebar-admin';
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-sidebar-http-')); dataDir = path.join(root, 'data'); cwd = path.join(root, 'work'); await mkdir(cwd);
  await launch();
});
afterAll(async () => {
  await stop(); await rm(root, { recursive: true, force: true });
  for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
});

describe('real HTTP sidebar state, distinct from session journals', () => {
  it('supports user-role bulk families, two-client conflicts, undo, readback and restart without advancing a leaf', async () => {
    const created = await sessionPost('', { cwd, title: 'Root' }); expect(created.status).toBe(201); const source = await created.json();
    const forked = await sessionPost(`/${source.id}/fork`, {}); expect(forked.status).toBe(201); const fork = await forked.json();
    const cloned = await sessionPost(`/${source.id}/clone`, {}); expect(cloned.status).toBe(201); const clone = await cloned.json();
    expect(fork.branchId).toBe(source.id); expect(clone.branchId).not.toBe(source.id);
    const journalDir = path.join(dataDir, 'sessions');
    const files = await readdir(journalDir);
    const journals = await Promise.all(files.filter(file => file.endsWith('.jsonl')).map(async file => [file, await readFile(path.join(journalDir, file), 'utf8')] as const));
    const a = await get(), b = await get(); expect(a.status).toBe(200); expect(a.headers.get('cache-control')).toBe('no-store');
    const clientA = await a.json(), clientB = await b.json(); expect(clientA.revision).toBe(clientB.revision);
    const changed = await post({ revision: clientA.revision, change: { kind: 'families', ids: [source.id, clone.id], pinned: true, archived: true } });
    expect(changed.status).toBe(200); const saved = await changed.json();
    expect(saved.state.families).toHaveLength(2);
    const conflict = await post({ revision: clientB.revision, change: { kind: 'families', ids: [source.id], pinned: false } });
    expect(conflict.status).toBe(409); expect((await conflict.json()).code).toBe('sidebar-state-conflict');
    expect(await (await get()).json()).toEqual(saved.state);
    const undo = await post({ revision: saved.state.revision, undoToken: saved.undoToken }); expect(undo.status).toBe(200);
    const undone = await undo.json(); expect(undone.state.families).toEqual([]);
    const renamed = await post({ revision: undone.state.revision, change: { kind: 'project', cwd, name: 'Across browsers' } }); expect(renamed.status).toBe(200);
    const expected = (await renamed.json()).state;
    for (const [file, bytes] of journals) expect(await readFile(path.join(journalDir, file), 'utf8')).toBe(bytes);
    await stop(); await launch(); expect(await (await get()).json()).toEqual(expected);
    for (const [file, bytes] of journals) expect(await readFile(path.join(journalDir, file), 'utf8')).toBe(bytes);
  });
  it('rejects anonymous/foreign-origin, malformed, unknown family and outside-root mutations atomically', async () => {
    expect((await fetch(base + '/api/sessions/ui-state')).status).toBe(401);
    const before = await (await get()).json();
    const body = { revision: before.revision, change: { kind: 'project', cwd, name: 'Safe' } };
    expect((await post(body, 'https://foreign.invalid')).status).toBe(403);
    expect((await post({ revision: before.revision, change: { kind: 'families', ids: ['missing'], pinned: true } })).status).toBe(404);
    expect((await post({ revision: before.revision, change: { kind: 'families', ids: ['x'], pinned: 'yes' } })).status).toBe(400);
    expect((await post({ ...body, change: { kind: 'project', cwd: root, name: 'Outside' } })).status).toBe(403);
    expect((await post({ ...body, undoToken: 'with-change' })).status).toBe(400);
    expect(await (await get()).json()).toEqual(before);
  });

  it('persists only the exact active tail as read, independently of organisation undo and the session journal', async () => {
    const session = await (await sessionPost('', { cwd, title: 'Shared read checkpoint' })).json();
    const sibling = await (await sessionPost(`/${session.id}/fork`, {})).json();
    expect(sibling.branchId).toBe(session.id);
    const message = async (content: string) => {
      const response = await sessionPost(`/${session.id}/messages`, { role: 'assistant', content });
      expect(response.status).toBe(201);
      return (await response.json()).id as string;
    };
    const state = () => fetch(`${base}/api/agent/sessions/${session.id}/state`, { headers: headers() }).then(response => response.json());
    const readUrl = () => `${base}/api/sessions/ui-state/read`;
    const read = (body: unknown, origin = base) => fetch(readUrl(), { method: 'POST', headers: { ...headers(), Origin: origin }, body: JSON.stringify(body) });
    const before = await (await get()).json();
    const pinned = await post({ revision: before.revision, change: { kind: 'families', ids: [session.id], pinned: true } });
    expect(pinned.status).toBe(200);
    const organisation = await pinned.json();
    const first = await message('First response');
    const epoch = (await state()).session.messagePage.readEpoch as string;
    const original = { sessionId: session.id, cwd, messageId: first, epoch };
    expect((await read(original, 'https://foreign.invalid')).status).toBe(403);
    expect((await fetch(readUrl(), { method: 'POST', headers: { Origin: base } })).status).toBe(401);
    expect((await read({ ...original, cwd: root })).status).toBe(404);
    const current = await message('Newer durable response');
    expect((await read({ ...original, sessionId: sibling.id, messageId: current })).status).toBe(409);
    const journalPath = path.join(dataDir, 'sessions', `${session.id}.jsonl`);
    const journal = await readFile(journalPath);
    const stale = await read(original);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: 'sidebar-read-changed' });
    expect((await (await get()).json()).reads).toBeUndefined();
    const accepted = await read({ ...original, messageId: current });
    expect(accepted.status).toBe(200);
    const receipt = await accepted.json();
    expect(receipt).toEqual({ sessionId: session.id, messageId: current, epoch, sequence: expect.any(Number) });
    expect(await (await read({ ...original, messageId: current })).json()).toEqual(receipt);
    expect((await read(original)).status).toBe(409);
    const undo = await post({ revision: organisation.state.revision, undoToken: organisation.undoToken });
    expect(undo.status).toBe(200);
    expect((await undo.json()).state).toMatchObject({ families: before.families, reads: [receipt] });
    await stop(); await launch();
    expect((await (await get()).json()).reads).toEqual([receipt]);
    expect((await read({ ...original, messageId: current })).status).toBe(409);
    expect(await readFile(journalPath)).toEqual(journal);
  });

  it.runIf(process.platform === 'linux' && existsSync('/usr/bin/flock'))('recovers only after a separate kernel lock owner exits and serializes competing writers', async () => {
    const file = path.join(dataDir, 'sidebar-state.json');
    const initial = await (await get()).json();
    const seeded = await post({ revision: initial.revision, change: { kind: 'project', cwd, name: 'Before crash' } });
    expect(seeded.status).toBe(200);
    const before = (await seeded.json()).state;
    const bytes = await readFile(file);
    const storeUrl = new URL('../../dist/runtime/sidebar-state.js', import.meta.url).href;
    const environment = { LC_ALL: 'C' };
    const holder = spawn(process.execPath, ['--input-type=module', '-e', `
      import { writeSync } from 'node:fs';
      const { SidebarStateStore } = await import(process.argv[1]);
      await new SidebarStateStore(process.argv[2]).acknowledgeRead(() => {
        writeSync(1, 'locked\\n');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
        throw new Error('Unexpected wakeup');
      });`, storeUrl, file], { env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
    const exited = new Promise<NodeJS.Signals | null>(resolve => holder.once('close', (_code, signal) => resolve(signal)));
    const ready = new Promise<void>((resolve, reject) => {
      let text = '', stderr = '';
      holder.stdout.on('data', part => { text += String(part); if (text.includes('locked\n')) resolve(); });
      holder.stderr.on('data', part => { stderr += String(part); });
      holder.once('error', reject);
      holder.once('close', (code, signal) => reject(new Error(`Lock fixture exited before admission: ${code ?? signal}; ${stderr}`)));
    });
    try {
      await ready;
      const marker = file + '.lock', identity = await lstat(marker);
      const originalMarker = await readFile(marker);
      expect(holder.kill('SIGSTOP')).toBe(true);
      await utimes(marker, 1, 1); // An old marker is not evidence of owner death.
      const change = { kind: 'project', cwd, name: 'Recovered via HTTP' };
      const refused = await post({ revision: before.revision, change });
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({ code: 'sidebar-state-busy' });
      expect(await readFile(file)).toEqual(bytes);
      expect(await (await get()).json()).toEqual(before);

      expect(holder.kill('SIGKILL')).toBe(true);
      expect(await exited).toBe('SIGKILL');
      const other = { ...change, name: 'Recovered via peer' };
      const [http, peer] = await Promise.all([
        post({ revision: before.revision, change }),
        promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
          const { SidebarStateStore } = await import(process.argv[1]);
          try {
            const result = await new SidebarStateStore(process.argv[2]).mutate(process.argv[3], JSON.parse(process.argv[4]));
            console.log(JSON.stringify({ status: 200, state: result.state }));
          } catch (error) {
            if (error.status !== 409) throw error;
            console.log(JSON.stringify({ status: error.status, code: error.code }));
          }`, storeUrl, file, before.revision, JSON.stringify(other)], { env: environment }),
      ]);
      const peerResult = JSON.parse(peer.stdout);
      expect([http.status, peerResult.status].sort()).toEqual([200, 409]);
      const httpResult = await http.json();
      const winning = http.ok ? httpResult.state : peerResult.state;
      const rejected = http.ok ? peerResult : httpResult;
      expect(['sidebar-state-busy', 'sidebar-state-conflict']).toContain(rejected.code);
      expect(await (await get()).json()).toEqual(winning);
      expect(winning.families).toEqual(before.families);
      expect(winning.reads).toEqual(before.reads);
      expect(winning.projects).toContainEqual({ cwd, name: http.ok ? change.name : other.name });
      expect((await lstat(marker)).ino).toBe(identity.ino);
      expect(await readFile(marker)).toEqual(originalMarker);
    } finally {
      holder.kill('SIGKILL');
      await exited;
    }
  });

  it('joins an admitted read publication after client disconnect before concurrent stops resolve', async () => {
    const held = await heldRead();
    try {
      await held.disconnect();
      let settled = false;
      const stopping = stop().then(() => { settled = true; });
      const concurrent = stop();
      await held.otherOwnersClosed();
      expect(settled).toBe(false);
      let concurrentSettled = false;
      void concurrent.then(() => { concurrentSettled = true; });
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(concurrentSettled).toBe(false);
      held.release();
      await Promise.all([stopping, concurrent, held.acknowledged]);
      const disk = JSON.parse(await readFile(path.join(dataDir, 'sidebar-state.json'), 'utf8'));
      expect(disk.reads).toContainEqual({ sessionId: held.receipt.sessionId, messageId: held.receipt.messageId, epoch: held.receipt.epoch, sequence: expect.any(Number) });
    } finally { await held.restore(); }
  });

  it('rejects a shutdown that exhausts its sidebar join bound without cancelling the admitted publication', async () => {
    const held = await heldRead();
    try {
      await held.disconnect();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const stopping = stop();
      const rejected = expect(stopping).rejects.toThrow('Sidebar writes did not settle before server shutdown.');
      await held.otherOwnersClosed();
      await vi.advanceTimersByTimeAsync(6_000);
      await rejected;
      vi.useRealTimers();
      held.release(); await held.acknowledged;
      const disk = JSON.parse(await readFile(path.join(dataDir, 'sidebar-state.json'), 'utf8'));
      expect(disk.reads).toContainEqual({ sessionId: held.receipt.sessionId, messageId: held.receipt.messageId, epoch: held.receipt.epoch, sequence: expect.any(Number) });
      await expect(stop()).resolves.toBeUndefined();
    } finally { vi.useRealTimers(); await held.restore(); }
  });
});
