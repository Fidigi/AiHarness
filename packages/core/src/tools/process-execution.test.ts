import { EventEmitter } from 'node:events';
import { truncateToolTail } from './truncation.js';
import { access, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const childProcessMocks = vi.hoisted(() => ({
  spawn: vi.fn(),
}));

vi.mock('node:child_process', () => ({
  spawn: childProcessMocks.spawn,
}));

import {
  cleanupExpiredProcessOutputs,
  createShellOutputCapture,
  createTemporaryProcessOutput,
  executeProcess,
} from './process-execution.js';

function uncooperativeChild(): EventEmitter & {
  stdout: PassThrough;
  stderr: PassThrough;
  exitCode: null;
  signalCode: null;
  pid: number;
  kill: ReturnType<typeof vi.fn>;
} {
  return Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null,
    signalCode: null,
    pid: 42_424,
    kill: vi.fn(() => true),
  });
}

it('keeps the UTF-8 suffix of an oversized line before trailing blank lines only', () => {
  const line = 'é'.repeat(30_000) + 'END';
  const tail = truncateToolTail(line + '\n \n\n');
  expect(tail).toMatchObject({ partialLine: true, truncated: true, truncatedBy: 'bytes', outputLines: 3 });
  expect(tail.content).toMatch(/éEND\n \n$/); expect(tail.outputBytes).toBeLessThanOrEqual(50 * 1024);
  expect(tail.content).not.toContain('�');
  expect(truncateToolTail(line + '\nkept\n')).toMatchObject({ content: 'kept', partialLine: false });
});

describe('executeProcess forced completion', () => {
  beforeEach(() => childProcessMocks.spawn.mockReset());

  it('settles after timeout even when the child never emits close', async () => {
    const child = uncooperativeChild();
    childProcessMocks.spawn.mockReturnValue(child);
    const startedAt = Date.now();

    const result = await executeProcess({
      executable: '/bin/uncooperative',
      args: [],
      cwd: process.cwd(),
      timeoutMs: 10,
    });

    expect(result.exitCode).toBe(124);
    expect(result.timedOut).toBe(true);
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    expect(Date.now() - startedAt).toBeLessThan(3_000);
  }, 4_000);
});

const output = vi.hoisted(() => ({ handle: undefined as import('node:fs/promises').FileHandle | undefined, path: '' }));
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, open: async (...args: Parameters<typeof actual.open>) => {
    const handle = await actual.open(...args);
    if (String(args[0]).endsWith('/output.log')) { output.handle = handle; output.path = String(args[0]); }
    return handle;
  } };
});

describe('temporary process output cleanup', () => {
  it.each(['write', 'close'])('removes partial output and only returns a safe code on %s failure', async phase => {
    const capture = await createShellOutputCapture({});
    const handle = output.handle!, close = handle.close.bind(handle);
    const failure = Object.assign(new Error(`private: ${output.path}`), { code: 'ENOSPC' });
    await capture.write('prefix');
    if (phase === 'write') vi.spyOn(handle, 'writeFile').mockRejectedValueOnce(failure);
    else vi.spyOn(handle, 'close').mockImplementationOnce(async () => { await close(); throw failure; });
    await capture.write('tail'); await capture.write('more');
    expect(await capture.finalize(true)).toEqual({ fullOutputError: 'ENOSPC' });
    await expect(access(path.dirname(output.path))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('still enforces capture limits and option validation without a working temp directory', async () => {
    const tmp = vi.spyOn(os, 'tmpdir').mockReturnValue(path.join(os.tmpdir(), `missing-shell-${process.pid}`));
    try {
      await expect(createShellOutputCapture({ prefix: '../bad-' })).rejects.toThrow('prefix is invalid');
      const capture = await createShellOutputCapture({}), chunk = 'x'.repeat(1024 * 1024);
      await expect(capture.write(chunk + 'x')).rejects.toThrow('chunk is invalid');
      for (let index = 0; index < 64; index++) await capture.write(chunk);
      await expect(capture.write('x')).rejects.toThrow('exceeded its size limit');
      expect(await capture.finalize(false)).toEqual({});
    } finally { tmp.mockRestore(); }
  });

  it('removes only expired owned directories and never follows a matching symlink', async () => {
    const prefix = `aih-output-test-${process.pid}-${Date.now()}-`;
    const retentionMs = 60_000;
    const stale = await createTemporaryProcessOutput({ prefix, retentionMs });
    const fresh = await createTemporaryProcessOutput({ prefix, retentionMs });
    const staleFile = (await stale.finalize(true))!;
    const freshFile = (await fresh.finalize(true))!;
    const staleDirectory = path.dirname(staleFile);
    const freshDirectory = path.dirname(freshFile);
    const external = await mkdtemp(path.join(os.tmpdir(), 'aih-output-external-'));
    const marker = path.join(external, 'marker.txt');
    const linked = path.join(os.tmpdir(), `${prefix}linked`);
    await writeFile(marker, 'keep');
    await symlink(external, linked, process.platform === 'win32' ? 'junction' : 'dir');

    try {
      const old = new Date(Date.now() - retentionMs - 5_000);
      await utimes(staleDirectory, old, old);
      await cleanupExpiredProcessOutputs({ prefix, retentionMs });

      await expect(access(staleDirectory)).rejects.toThrow();
      await expect(access(freshDirectory)).resolves.toBeUndefined();
      await expect(access(marker)).resolves.toBeUndefined();
    } finally {
      await rm(staleDirectory, { recursive: true, force: true });
      await rm(freshDirectory, { recursive: true, force: true });
      await rm(linked, { force: true });
      await rm(external, { recursive: true, force: true });
    }
  });
});
