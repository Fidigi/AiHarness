import { lstat, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteStableFile, retainAgentWork } from '@ai-harness/core';

const lossMarker = '.terminal-lost';

/** A pending bit only: never persist an error, workspace or session identifier. */
export async function recordTerminalLoss(agentDir: string): Promise<void> {
  try {
    await mkdir(agentDir, { recursive: true, mode: 0o700 });
    await atomicWriteStableFile(path.join(agentDir, lossMarker), '', { maxBytes: 0, mode: 0o600 });
  } catch { /* Already pending or unavailable. Cleanup must still settle. */ }
}

export async function takeTerminalLoss(agentDir: string): Promise<boolean> {
  try {
    if (!(await lstat(agentDir)).isDirectory()) return false;
    const file = path.join(agentDir, lossMarker), info = await lstat(file);
    if (!info.isFile() || info.nlink !== 1 || info.size !== 0 || process.platform !== 'win32' && (info.mode & 0o077)) return false;
    await unlink(file);
    return Date.now() - info.mtimeMs <= 7 * 24 * 60 * 60_000;
  } catch { return false; }
}

/** Process-lifetime handler, installed only on the interactive TTY path. */
export function watchTerminalLoss(settle: () => Promise<void>): void {
  let lost = false;
  const onError = (error: NodeJS.ErrnoException): void => {
    if (!['EIO', 'EPIPE', 'ENOTCONN', 'ENOTTY'].includes(error?.code ?? '')) throw error;
    if (lost) return;
    lost = true;
    const exit = () => process.exit(129);
    setTimeout(exit, 5000);
    // Cleanup, pending UI callbacks and exit listeners must not write to the dead terminal.
    const discard: typeof process.stdout.write = (_chunk, encodingOrCallback?, callback?) => {
      const done = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback;
      if (typeof done === 'function') queueMicrotask(() => done());
      return true;
    };
    process.stdout.write = discard;
    if (process.stderr.isTTY) process.stderr.write = discard;
    void settle().then(exit, exit);
  };
  for (const stream of [process.stdin, process.stdout, process.stderr]) if (stream.isTTY) stream.on('error', onError);
}

export interface CliCloseable {
  close(): void;
}

export interface CliDisposable {
  dispose(): void;
}

export interface CliExtensionShutdown {
  shutdown(): void | Promise<void>;
}

export interface CliJsonOutputLifecycle {
  flush(): void | Promise<void>;
  restore(): void;
}

export interface CliEarlyExitResources {
  input?: CliCloseable;
  filteredInput?: CliDisposable;
  themeProbe?: CliCloseable;
  extensions?: CliExtensionShutdown;
  jsonOutput?: CliJsonOutputLifecycle;
  closeNetwork?: () => void | Promise<void>;
  additional?: readonly (() => void | Promise<void>)[];
  timeoutMs?: number;
  /** Active run owners must join cleanup and surface failure, not time out into success. */
  requireSettlement?: boolean;
}

/** Run all post-initialization cleanup branches without letting one failure block the others. */
export async function cleanupCliEarlyExit(resources: CliEarlyExitResources): Promise<void> {
  const releaseWork = resources.requireSettlement ? retainAgentWork() : () => undefined;
  const failures: unknown[] = [];
  try { resources.input?.close(); } catch (error) { failures.push(error); }
  try { resources.filteredInput?.dispose(); } catch (error) { failures.push(error); }
  try { resources.themeProbe?.close(); } catch (error) { failures.push(error); }

  const settled = Promise.allSettled([
    Promise.resolve().then(() => resources.extensions?.shutdown()),
    Promise.resolve().then(() => resources.closeNetwork?.()),
    Promise.resolve().then(() => resources.jsonOutput?.flush()),
    ...(resources.additional ?? []).map(operation => Promise.resolve().then(operation)),
  ]);
  const requestedTimeout = resources.timeoutMs ?? 5_000;
  const timeoutMs = Number.isSafeInteger(requestedTimeout) && requestedTimeout >= 0
    ? Math.min(requestedTimeout, 30_000)
    : 5_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (resources.requireSettlement) {
      if (timeoutMs > 0) {
        timer = setTimeout(() => failures.push(new Error('CLI cleanup deadline exceeded.')), timeoutMs);
        timer.unref?.();
      }
      for (const result of await settled) if (result.status === 'rejected') failures.push(result.reason);
      if (failures.length) throw new AggregateError(failures, 'CLI owned cleanup failed.');
    } else if (timeoutMs === 0) await settled;
    else await Promise.race([
      settled,
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    try {
      try { resources.jsonOutput?.restore(); } catch (error) {
        if (resources.requireSettlement) throw new AggregateError([...failures, error], 'CLI owned cleanup failed.');
      }
    } finally { releaseWork(); }
  }
}
