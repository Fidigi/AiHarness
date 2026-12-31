import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, opendirSync, readFileSync,
  renameSync, rmdirSync, unlinkSync, type Stats } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { openStableDirectoryHandle, withWorkspacePathMutation } from '@ai-harness/core';
import type { RuntimeServices } from '../runtime/services.js';
import { captureFileWriter, requireCapability } from '../security/request-security.js';
import { sessionCopyRequest } from './session-copy-request.js';

const MAX_TREE_ENTRIES = 2048;
const MAX_TREE_DEPTH = 24;
const MAX_CONFIRMATIONS = 128;
const CONFIRMATION_MS = 2 * 60_000;

function rejected(status: number, code: string): never {
  throw Object.assign(new Error('File operation refused.'), { status, code });
}
const changed = () => rejected(409, 'FILE_ENTRY_CHANGED');
const forbidden = () => rejected(403, 'FILE_ENTRY_PROTECTED');
const collision = () => rejected(409, 'FILE_ENTRY_EXISTS');
const invalid = () => rejected(400, 'INVALID_FILE_OPERATION');
const limit = () => rejected(413, 'FILE_TREE_LIMIT');
const contains = (parent: string, candidate: string): boolean => {
  const relative = path.relative(parent, candidate);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};
const gitName = (name: string) => /^(?:\.git|git~[1-9])(?:[. ]*)$/iu.test(name);
function nameOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value === '.' || value === '..' || Buffer.byteLength(value) > 255
    || /[. ]$/u.test(value) || /[\\/<>:"|?*\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/u.test(value)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(value)) return invalid();
  if (gitName(value)) return forbidden();
  return value;
}
function relativePath(value: unknown, rootAllowed = false): string {
  if (rootAllowed && value === '.') return value;
  if (typeof value !== 'string' || Buffer.byteLength(value) > 4096) return invalid();
  const parts = value.split('/');
  if (parts.length > 64) return invalid();
  return parts.map(nameOf).join('/');
}
function inspect(target: string): Stats | undefined {
  try { return lstatSync(target); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return undefined; }
}
const identity = (stat: Stats) => `${stat.dev}:${stat.ino}`;
const stamp = (stat: Stats) => [identity(stat), stat.mode, stat.nlink, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const managedEntryRevision = (cwd: string, relative: string, stat: Stats) => digest(JSON.stringify([cwd, relative, stamp(stat)]));
const fdPath = (fd: number, fallback: string) => process.platform === 'linux' ? `/proc/self/fd/${fd}` : fallback;
function mount(fd: number): string | undefined {
  if (process.platform !== 'linux') return undefined;
  return /^mnt_id:\s+(\d+)$/mu.exec(readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8'))?.[1] ?? forbidden();
}

async function directory(services: RuntimeServices, cwd: string, relative: string) {
  const absolute = path.join(cwd, relative);
  if (await services.workspaceManager.resolve(absolute, { kind: 'directory' }) !== absolute
    || !await services.trustManager.isTrusted(absolute)) return forbidden();
  const handle = await openStableDirectoryHandle(absolute).catch(changed);
  try {
    const stat = await handle.stat();
    const verify = () => {
      const current = inspect(absolute);
      if (!current?.isDirectory() || identity(current) !== identity(stat)) return changed();
    };
    verify();
    return { absolute, anchored: fdPath(handle.fd, absolute), stat, mount: mount(handle.fd), verify, close: () => handle.close() };
  } catch (error) { await handle.close(); throw error; }
}

function isBareRepository(directory: string): boolean {
  return !!(inspect(path.join(directory, 'HEAD'))?.isFile() && inspect(path.join(directory, 'objects'))?.isDirectory()
    && inspect(path.join(directory, 'refs'))?.isDirectory());
}

type Tree = { name: string; tag: string; children?: Tree[] };
type Scan = { count: number; device: number; mount?: string };
function openChild(target: string, stat: Stats, scan: Scan): number {
  const fd = openSync(target, constants.O_RDONLY | constants.O_DIRECTORY | (constants.O_NOFOLLOW ?? 0));
  try {
    if (stamp(fstatSync(fd)) !== stamp(stat)) return changed();
    if (mount(fd) !== scan.mount) return forbidden();
    return fd;
  } catch (error) { closeSync(fd); throw error; }
}
function tree(parent: string, name: string, scan: Scan, depth = 0): Tree {
  if (depth > MAX_TREE_DEPTH || ++scan.count > MAX_TREE_ENTRIES) return limit();
  if (gitName(name)) return forbidden();
  const target = path.join(parent, name), stat = inspect(target);
  if (!stat) return changed();
  if (stat.dev !== scan.device || !stat.isDirectory() && !stat.isFile() && !stat.isSymbolicLink()) return forbidden();
  const node: Tree = { name, tag: stamp(stat) };
  if (!stat.isDirectory()) return node;
  const fd = openChild(target, stat, scan);
  try {
    const anchored = fdPath(fd, target);
    // Bare Git repositories have no .git child. Do not manage their directory either.
    if (isBareRepository(anchored)) return forbidden();
    const entries = opendirSync(anchored);
    try {
      const children: Tree[] = [];
      for (let entry = entries.readSync(); entry; entry = entries.readSync()) {
        // Do not mistake a lossy UTF-8 decode for the name of a different entry.
        if (entry.name.includes('\uFFFD')) return invalid();
        children.push(tree(anchored, entry.name, scan, depth + 1));
      }
      node.children = children.sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1);
    } finally { entries.closeSync(); }
    if (stamp(fstatSync(fd)) !== node.tag) return changed();
    return node;
  } finally { closeSync(fd); }
}

/** Delete only entries actually observed. rmdir never erases an unconfirmed late child. */
function removeTree(parent: string, node: Tree, scan: Scan): void {
  const target = path.join(parent, node.name), stat = inspect(target);
  if (!stat || stamp(stat) !== node.tag) return changed();
  if (!node.children) { unlinkSync(target); return; }
  const fd = openChild(target, stat, scan);
  try {
    const anchored = fdPath(fd, target);
    for (const child of node.children) removeTree(anchored, child, scan);
    const now = inspect(target);
    if (!now?.isDirectory() || identity(now) !== identity(stat)) return changed();
    rmdirSync(target);
  } finally { closeSync(fd); }
}

function protectNestedGit(cwd: string, directory: string) {
  for (let current = directory; current !== cwd; current = path.dirname(current)) {
    // Directory paths have already been confined and checked for symbolic parents.
    if (inspect(path.join(current, '.git')) || inspect(path.join(current, '.GIT'))) return forbidden();
  }
}

type Ticket = { cwd: string; source: string; snapshot: string; expires: number; caller: NonNullable<ReturnType<typeof captureFileWriter>> };
export function createFileManagementRouter(servicesPromise: Promise<RuntimeServices>,
  projectPaths: () => Promise<string[]>, invalidateWatches: (source: string) => void): Router {
  const router = Router(), tickets = new Map<string, Ticket>();
  router.post('/manage', requireCapability('files:write'), async (request, response, next) => {
    const lifetime = sessionCopyRequest(request, response);
    try {
      const caller = captureFileWriter(request);
      if (!caller?.current()) return forbidden();
      const body = request.body;
      if (!request.is('application/json') || !body || Array.isArray(body) || typeof body.cwd !== 'string') return invalid();
      const action: unknown = body.action;
      const fields = action === 'mkdir' ? ['directory', 'name'] : action === 'move' ? ['source', 'revision', 'directory', 'name']
        : action === 'prepare-delete' ? ['source', 'revision'] : action === 'delete' ? ['source', 'confirmation', 'confirm'] : undefined;
      if (!fields || Object.keys(body).some(field => field !== 'cwd' && field !== 'action' && !fields.includes(field))) return invalid();
      const source = action === 'mkdir' ? undefined : relativePath(body.source);
      const destination = action === 'mkdir' || action === 'move' ? relativePath(body.directory, true) : undefined;
      const name = destination === undefined ? undefined : nameOf(body.name);
      if (action === 'delete' ? body.confirm !== true || typeof body.confirmation !== 'string' || !/^[\da-f-]{36}$/u.test(body.confirmation)
        : source !== undefined && (typeof body.revision !== 'string' || !/^[\da-f]{64}$/u.test(body.revision))) return invalid();
      const services = await servicesPromise;
      const cwd = await services.workspaceManager.resolve(body.cwd, { kind: 'directory' });
      if (cwd !== body.cwd || cwd.split(path.sep).some(gitName)) return forbidden();
      const oldPath = source && path.join(cwd, source), nextPath = destination !== undefined && name !== undefined ? path.join(cwd, destination, name) : undefined;
      const ticket = action === 'delete' ? tickets.get(body.confirmation) : undefined;
      if (action === 'delete') {
        if (!ticket || ticket.expires <= Date.now() || ticket.cwd !== cwd || ticket.source !== source || !ticket.caller.matches(request)) {
          return rejected(409, 'FILE_CONFIRMATION_REQUIRED');
        }
        tickets.delete(body.confirmation);
      }
      const close = services.workspaceManager.retainCheckoutUse(cwd);
      try {
        await withWorkspacePathMutation([oldPath, nextPath].filter((value): value is string => !!value), async () => {
          lifetime.signal.throwIfAborted();
          const defaultCwd = await services.workspaceManager.getDefaultCwd().catch(() => undefined);
          const protections = [...services.workspaceManager.getAllowedRoots(), ...await projectPaths(),
            ...(defaultCwd ? [defaultCwd] : []), ...services.sessionManager.list().flatMap(session => session.cwd ? [session.cwd] : [])];
          if (!await services.trustManager.isTrusted(cwd)) return forbidden();
          const root = await directory(services, cwd, '.');
          let parent: Awaited<ReturnType<typeof directory>> | undefined;
          let targetDirectory: Awaited<ReturnType<typeof directory>> | undefined;
          let releaseDirectory: (() => void) | undefined;
          try {
            if (source) {
              const dirname = path.posix.dirname(source);
              parent = dirname === '.' ? root : await directory(services, cwd, dirname);
            }
            if (destination !== undefined) targetDirectory = destination === '.' ? root
              : source && destination === path.posix.dirname(source) ? parent : await directory(services, cwd, destination);
            if (!await services.trustManager.isTrusted(cwd)) return forbidden();
            protections.push(...services.trustManager.listDecisions().map(decision => decision.path));
            const protectedPath = (target: string) => protections.some(root => root !== cwd && contains(cwd, root) && contains(root, target));
            if (oldPath && (protectedPath(oldPath) || protections.some(root => contains(oldPath, root)))
              || nextPath && protectedPath(nextPath)) return forbidden();
            lifetime.signal.throwIfAborted();
            if (!caller.current() || isBareRepository(root.anchored)) return forbidden();
            for (const dir of new Set([root, parent, targetDirectory])) {
              if (!dir) continue;
              dir.verify();
              if (dir.stat.dev !== root.stat.dev || dir.mount !== root.mount || !services.trustManager.isTrustedSync(dir.absolute)) return forbidden();
            }
            if (parent) protectNestedGit(cwd, parent.absolute);
            if (targetDirectory) protectNestedGit(cwd, targetDirectory.absolute);
            if (action === 'mkdir') {
              mkdirSync(path.join(targetDirectory!.anchored, name!));
              response.status(201).json({ path: path.posix.join(destination!, name!) });
              return;
            }
            const leaf = path.posix.basename(source!), target = path.join(parent!.anchored, leaf);
            const stat = inspect(target);
            if (!stat || !ticket && managedEntryRevision(cwd, source!, stat) !== body.revision) return changed();
            if (stat.isDirectory() && action !== 'prepare-delete') releaseDirectory = services.workspaceManager.reserveDirectoryMutation(oldPath!);
            const scan = { count: 0, device: parent!.stat.dev, mount: parent!.mount };
            const plan = tree(parent!.anchored, leaf, scan);
            if (plan.tag !== stamp(stat)) return changed();
            const snapshot = digest(JSON.stringify([identity(parent!.stat), plan]));
            if (action === 'prepare-delete') {
              const now = Date.now();
              for (const [id, pending] of tickets) if (pending.expires <= now) tickets.delete(id);
              if (tickets.size >= MAX_CONFIRMATIONS) return rejected(429, 'FILE_CONFIRMATION_LIMIT');
              const confirmation = randomUUID();
              tickets.set(confirmation, { cwd, source: source!, snapshot, expires: now + CONFIRMATION_MS, caller });
              response.json({ path: source, confirmation, count: scan.count, directory: !!plan.children });
            } else if (action === 'delete') {
              if (!ticket || ticket.expires <= Date.now() || ticket.snapshot !== snapshot) return changed();
              try { removeTree(parent!.anchored, plan, scan); }
              finally { invalidateWatches(oldPath!); }
              response.json({ path: source });
            } else {
              if (plan.children && contains(oldPath!, targetDirectory!.absolute)) return invalid();
              const dest = path.join(targetDirectory!.anchored, name!);
              if (nextPath !== oldPath) {
                if (inspect(dest)) return collision();
                // No yield between the destination absence check and rename. This
                // coordinates native writers, not external filesystem processes.
                renameSync(target, dest);
                invalidateWatches(oldPath!);
              }
              response.json({ path: path.posix.join(destination!, name!) });
            }
          } finally {
            releaseDirectory?.();
            await Promise.all([...new Set([root, parent, targetDirectory])].map(dir => dir?.close()));
          }
        });
      } finally { close(); }
    } catch (error) {
      if (!lifetime.signal.aborted) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code === 'EEXIST') next(Object.assign(new Error('Destination exists.'), { status: 409, code: 'FILE_ENTRY_EXISTS' }));
        else if (code === 'EXDEV') next(Object.assign(new Error('Cannot move between filesystems.'), { status: 409, code: 'FILE_CROSS_DEVICE' }));
        else if (code && ['ENOENT', 'ENOTDIR', 'ENOTEMPTY', 'EBUSY', 'ELOOP'].includes(code)) {
          next(Object.assign(new Error('The filesystem changed.'), { status: 409, code: 'FILE_ENTRY_CHANGED' }));
        } else next(error);
      }
    } finally { lifetime.dispose(); }
  });
  return router;
}
