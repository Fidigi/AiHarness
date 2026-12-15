import { spawn } from 'node:child_process';
import { constants, type BigIntStats } from 'node:fs';
import { access, lstat, mkdir, open, statfs, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { openStableDirectoryHandle } from '@ai-harness/core';

const FLOCK = '/usr/bin/flock';
const MARKER = Buffer.from('aiharness-sidebar-kernel-lock-v1\n');
// ext2/3/4, XFS, Btrfs, tmpfs and overlayfs. Do not infer locking on network/FUSE mounts.
const LOCAL_FILESYSTEMS = new Set([0xef53, 0x58465342, 0x9123683e, 0x01021994, 0x794c7630]);
const busy = () => Object.assign(new Error('sidebar-state-busy'), { code: 'sidebar-state-busy', status: 409 });
const same = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;

async function supportsKernelLock(directory: string): Promise<boolean> {
  if (process.platform !== 'linux' || !LOCAL_FILESYSTEMS.has((await statfs(directory)).type >>> 0)) return false;
  return access(FLOCK, constants.X_OK).then(() => true, () => false);
}

function flock(parent: FileHandle): Promise<void> {
  // The inherited fd shares the parent's open file description. The lock is
  // held by that description, not by the short-lived helper or its PID.
  return new Promise((resolve, reject) => {
    const child = spawn(FLOCK, ['-n', '-x', '3'], {
      stdio: ['ignore', 'ignore', 'ignore', parent.fd], env: { LC_ALL: 'C' },
      signal: AbortSignal.timeout(2_000), killSignal: 'SIGKILL',
    });
    child.once('error', () => reject(busy()));
    child.once('exit', code => { if (code === 0) resolve(); else reject(busy()); });
  });
}

export async function withSidebarLock<T>(file: string, operation: (verify: () => Promise<void>) => Promise<T>): Promise<T> {
  const directory = path.dirname(path.resolve(file));
  let parent: FileHandle | undefined, marker: FileHandle | undefined;
  let legacy: string | undefined, verify: (() => Promise<void>) | undefined, admitted = false;
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    parent = await openStableDirectoryHandle(directory);
    const parentIdentity = await parent.stat({ bigint: true });
    const anchor = process.platform === 'linux' ? `/proc/self/fd/${parent.fd}` : directory;
    const name = path.join(anchor, `${path.basename(file)}.lock`);
    const kernel = await supportsKernelLock(anchor);
    if (kernel) await flock(parent);

    // Retain a versioned marker on supported hosts. An older writer still sees
    // an occupied .lock and refuses rather than using a different protocol.
    const noFollow = constants.O_NOFOLLOW | constants.O_NONBLOCK;
    try {
      marker = await open(name, constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | noFollow, 0o600);
      if (kernel) { await marker.writeFile(MARKER); await marker.sync(); }
      else legacy = name;
    } catch (error) {
      if (!kernel || marker || (error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (!(await lstat(name)).isFile()) throw busy();
      marker = await open(name, constants.O_RDONLY | noFollow);
    }
    const identity = await marker.stat({ bigint: true });
    if (!identity.isFile() || identity.nlink !== 1n) throw busy();
    if (kernel) {
      const uid = process.getuid?.();
      if (uid === undefined || identity.uid !== BigInt(uid) || (identity.mode & 0o777n) !== 0o600n
        || identity.size !== BigInt(MARKER.length)) throw busy();
      const data = Buffer.alloc(MARKER.length);
      if ((await marker.read(data, 0, data.length, 0)).bytesRead !== data.length || !data.equals(MARKER)) throw busy();
    }
    verify = async () => {
      try {
        const [currentParent, currentMarker] = await Promise.all([lstat(directory, { bigint: true }), lstat(name, { bigint: true })]);
        if (!currentParent.isDirectory() || !same(parentIdentity, currentParent) || !currentMarker.isFile()
          || !same(identity, currentMarker) || currentMarker.nlink !== 1n || currentMarker.ctimeNs !== identity.ctimeNs) throw busy();
      } catch { throw busy(); }
    };
    await verify();
    admitted = true;
    return await operation(verify);
  } catch (error) {
    if (admitted) throw error;
    throw busy();
  } finally {
    await marker?.close().catch(() => undefined);
    if (legacy && verify) {
      // Never unlink a replacement pathname. An unverifiable lock stays put.
      await verify().then(() => unlink(legacy!), () => undefined).catch(() => undefined);
    }
    await parent?.close().catch(() => undefined);
  }
}
