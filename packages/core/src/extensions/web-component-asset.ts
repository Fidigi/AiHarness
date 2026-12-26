import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import path from 'node:path';
import { openStableDirectoryHandle } from '../security/stable-directory.js';
import type { TerminalComponentRequestOptions } from './terminal-component.js';

const MAX_MODULE_BYTES = 256 * 1024;
export interface WebComponentOwner {
  moduleFile: string;
  signal: AbortSignal;
  toolCallId?: string;
}
// Created only by the actual command/tool registration wrapper, never by a
// browser request, request option, factory, or arbitrary context transform.
export const webComponentOwners = new WeakMap<TerminalComponentRequestOptions, WebComponentOwner>();

export async function readWebComponentAsset(owner: WebComponentOwner, name: string): Promise<string | undefined> {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}\.(?:js|mjs)$/u.test(name)
    || name === path.basename(owner.moduleFile) || owner.signal.aborted) return undefined;
  const parentPath = path.dirname(owner.moduleFile);
  const parent = await openStableDirectoryHandle(parentPath).catch(() => undefined);
  if (!parent) return undefined;
  try {
    const directory = process.platform === 'linux' ? `/proc/self/fd/${parent.fd}` : parentPath;
    const file = await open(path.join(directory, name), constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
    try {
      const before = await file.stat({ bigint: true });
      if (!before.isFile() || before.nlink !== 1n || before.size < 1n || before.size > BigInt(MAX_MODULE_BYTES)) return undefined;
      const data = Buffer.alloc(Number(before.size));
      const { bytesRead } = await file.read(data, 0, data.length, 0);
      const [after, leaf, dir, parentNow] = await Promise.all([file.stat({ bigint: true }),
        lstat(path.join(directory, name), { bigint: true }), parent.stat({ bigint: true }), lstat(parentPath, { bigint: true })]);
      if (owner.signal.aborted || bytesRead !== data.length || !leaf.isFile() || leaf.nlink !== 1n
        || leaf.dev !== before.dev || leaf.ino !== before.ino || after.size !== before.size
        || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs
        || !parentNow.isDirectory() || parentNow.dev !== dir.dev || parentNow.ino !== dir.ino) return undefined;
      return new TextDecoder('utf-8', { fatal: true }).decode(data);
    } finally { await file.close(); }
  } catch { return undefined; }
  finally { await parent.close(); }
}
