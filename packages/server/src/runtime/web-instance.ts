import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createConnection, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { atomicWriteStableFile, readStableDirectoryEntries } from '@ai-harness/core';

const local = '127.0.0.1';
const recordName = /^web-v1-[a-f0-9]{32}\.json$/u;
const keyPattern = /^[a-f0-9]{64}$/u;
const limit = 1024;
const readTime = 1_000;
const stopTime = 15_000;

type Action = 'status' | 'stop';
interface RecordData { control: number; key: string }
export interface WebInstanceStatus { pid: number; port: number; url: string; stopping: boolean }
export interface WebInstance { status: WebInstanceStatus; refresh(): Promise<WebInstanceStatus>; stop(): Promise<void> }

function validPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 65_535;
}

/** Authority for this user and runtime directory only. Never inspect or signal a PID. */
async function runDirectory(create: boolean): Promise<string | undefined> {
  const uid = process.getuid?.();
  if (uid === undefined) throw new Error('La gestion des instances requiert des permissions Unix.');
  const parent = await realpath(tmpdir());
  // Refuse any ancestor another user could replace, including a shared
  // non-sticky writable temporary directory. Resolve platform tmp aliases first.
  for (let candidate = parent; ; candidate = path.dirname(candidate)) {
    const row = await lstat(candidate);
    if (!row.isDirectory() || row.uid !== uid && row.uid !== 0 || (row.mode & 0o022) !== 0 && (row.mode & 0o1000) === 0) {
      throw new Error('Répertoire temporaire non fiable pour le contrôle Web.');
    }
    if (candidate === path.dirname(candidate)) break;
  }
  const directory = path.join(parent, `ai-harness-web-${uid}`);
  if (create) await mkdir(directory, { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  const row = await lstat(directory).catch(error => {
    if (!create && error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (!row) return undefined;
  if (!row.isDirectory() || row.uid !== uid || (row.mode & 0o077) !== 0) {
    throw new Error('Répertoire de contrôle Web non privé.');
  }
  return directory;
}

async function readRecord(filename: string): Promise<RecordData | undefined> {
  try {
    const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const before = await file.stat();
      if (!before.isFile() || before.uid !== process.getuid?.() || before.nlink !== 1 || (before.mode & 0o077) !== 0
        || before.size < 1 || before.size > limit) return undefined;
      const bytes = Buffer.alloc(before.size + 1);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
      const after = await file.stat(), link = await lstat(filename);
      if (bytesRead !== before.size || !link.isFile() || link.ino !== before.ino || link.dev !== before.dev
        || after.size !== before.size || after.ctimeMs !== before.ctimeMs || after.mtimeMs !== before.mtimeMs) return undefined;
      const value = JSON.parse(bytes.subarray(0, bytesRead).toString()) as Partial<RecordData> | null;
      if (validPort(value?.control) && typeof value.key === 'string' && keyPattern.test(value.key)) {
        return { control: value.control, key: value.key };
      }
    } finally { await file.close(); }
  } catch { /* Malformed, linked, stale or retired record: not a target. */ }
  return undefined;
}

function mac(key: string, value: string): string {
  return createHmac('sha256', Buffer.from(key, 'hex')).update(value).digest('hex');
}

function authentic(value: string, expected: string): boolean {
  return keyPattern.test(value) && timingSafeEqual(Buffer.from(value, 'hex'), Buffer.from(expected, 'hex'));
}

function readLine(socket: Socket, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(failed, timeout);
    function cleanup() {
      clearTimeout(timer); socket.off('data', data); socket.off('close', failed);
    }
    function failed() { cleanup(); reject(new Error('Réponse du contrôle Web indisponible.')); }
    function data(chunk: Buffer) {
      if (buffer.length + chunk.length > limit) { failed(); return; }
      buffer = Buffer.concat([buffer, chunk]);
      const eol = buffer.indexOf(10);
      if (eol < 0) return;
      if (eol + 1 !== buffer.length) { failed(); return; }
      cleanup(); resolve(buffer.subarray(0, eol).toString());
    }
    socket.on('data', data); socket.once('close', failed);
  });
}

function statusValue(value: unknown): value is WebInstanceStatus {
  const row = value as Partial<WebInstanceStatus> | null;
  if (!row || typeof row.pid !== 'number' || !Number.isSafeInteger(row.pid) || row.pid <= 0
    || !validPort(row.port) || typeof row.stopping !== 'boolean' || typeof row.url !== 'string') return false;
  const url = URL.parse(row.url);
  return !/[\p{Cc}\p{Cf}]/u.test(row.url) && !!url && url.protocol === 'http:' && !url.username && !url.password && !url.search && !url.hash
    && url.pathname === '/' && Number(url.port || '80') === row.port;
}

async function ask(record: RecordData, action: Action): Promise<unknown> {
  const socket = createConnection({ host: local, port: record.control });
  socket.on('error', () => socket.destroy());
  try {
    const greeting = await readLine(socket, readTime);
    const [nonce, greetingProof] = greeting.split(' ');
    if (greeting.length !== 97 || !nonce || !/^[a-f0-9]{32}$/u.test(nonce) || !greetingProof
      || !authentic(greetingProof, mac(record.key, `challenge:${nonce}`))) throw new Error('Identité du lanceur invalide.');
    const reply = readLine(socket, action === 'stop' ? stopTime : readTime);
    socket.write(`${action} ${mac(record.key, `request:${nonce}:${action}`)}\n`);
    const line = await reply;
    const separator = line.lastIndexOf(' ');
    const body = line.slice(0, separator);
    if (separator < 0 || !authentic(line.slice(separator + 1), mac(record.key, `reply:${nonce}:${action}:${body}`))) {
      throw new Error('Identité du lanceur non vérifiée.');
    }
    return JSON.parse(body);
  } finally { socket.destroy(); }
}

export async function listWebInstances(): Promise<WebInstance[]> {
  const root = await runDirectory(false);
  if (!root) return [];
  const snapshot = await readStableDirectoryEntries(root, 128);
  if (snapshot.truncated) throw new Error('Trop de reçus dans le répertoire de contrôle Web.');
  const instances: WebInstance[] = [];
  // Evaluate records in limited batches, leaving stale files untouched.
  const names = snapshot.entries.filter(row => row.isFile() && recordName.test(row.name));
  for (let offset = 0; offset < names.length; offset += 16) {
    await Promise.all(names.slice(offset, offset + 16).map(async row => {
      const filename = path.join(root, row.name);
      const record = await readRecord(filename);
      if (!record) return;
      try {
        const status = await ask(record, 'status');
        if (!statusValue(status)) return;
        const current = async (action: Action): Promise<unknown> => {
          const latest = await readRecord(filename);
          if (!latest || latest.control !== record.control || latest.key !== record.key) throw new Error('Le reçu de cette instance a changé.');
          return ask(latest, action);
        };
        instances.push({ status, async refresh() {
          const value = await current('status');
          if (!statusValue(value) || value.pid !== status.pid || value.port !== status.port || value.url !== status.url) {
            throw new Error('Identité du lanceur non vérifiée.');
          }
          return value;
        }, async stop() {
          if (await current('stop') !== 'stopped') throw new Error('L’arrêt de cette instance n’a pas été confirmé.');
        } });
      } catch { /* A stale port or an unverified peer is not a running instance. */ }
    }));
  }
  return instances.sort((a, b) => a.status.port - b.status.port || a.status.pid - b.status.pid);
}

/** Private control plane for the physical Web launcher. Never mounted in Express. */
export async function publishWebInstance(port: number, url: string, stop: () => Promise<void>, exited: (success: boolean) => void) {
  const root = (await runDirectory(true))!;
  const filename = path.join(root, `web-v1-${randomBytes(16).toString('hex')}.json`);
  const key = randomBytes(32).toString('hex');
  const sockets = new Set<Socket>();
  let stopping: Promise<void> | undefined;
  let closing: Promise<void> | undefined;
  let published: RecordData | undefined;
  const server = createServer(socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    void respond(socket).catch(() => socket.destroy());
  });
  server.maxConnections = 16;
  async function respond(socket: Socket) {
    const nonce = randomBytes(16).toString('hex');
    const pending = readLine(socket, readTime);
    socket.write(`${nonce} ${mac(key, `challenge:${nonce}`)}\n`);
    const received = await pending;
    const [action, proof] = received.split(' ');
    if (!published || (action !== 'status' && action !== 'stop') || !proof || received.length !== action.length + 65
      || !authentic(proof, mac(key, `request:${nonce}:${action}`))) { socket.destroy(); return; }
    let value: WebInstanceStatus | 'stopped' | 'failed' = { pid: process.pid, port, url, stopping: Boolean(stopping) };
    if (action === 'stop') {
      value = await (stopping ??= Promise.resolve().then(stop)).then(() => 'stopped' as const, () => 'failed' as const);
    }
    const body = JSON.stringify(value), response = `${body} ${mac(key, `reply:${nonce}:${action}:${body}`)}\n`;
    if (action === 'stop') {
      // The caller can disappear after admission; shutdown still owns settlement.
      if (!socket.destroyed) {
        await new Promise<void>(resolve => { socket.once('close', resolve); socket.end(response, resolve); });
      }
      await close();
      exited(value === 'stopped');
    } else socket.end(response);
  }
  function close(): Promise<void> {
    return closing ??= (async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>(resolve => { server.close(() => resolve()); });
      const owned = await readRecord(filename);
      if (published && owned?.key === key && owned.control === published.control) await unlink(filename).catch(() => {});
    })();
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject); server.listen(0, local, () => { server.off('error', reject); resolve(); });
    });
    server.on('error', () => { void close(); });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Le contrôle local Web est indisponible.');
    published = { control: address.port, key };
    await atomicWriteStableFile(filename, JSON.stringify(published), { overwrite: false, mode: 0o600, maxBytes: limit });
    server.unref();
    return { close };
  } catch (error) { await close(); throw error; }
}
