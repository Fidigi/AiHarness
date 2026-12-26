import { EventEmitter } from 'node:events';
import { truncateToolTail } from './truncation.js';
import { access, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  executeBashCommand,
  executeProcess,
  executeShellCommand,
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

const installed = vi.hoisted(() => new Set<string>());
const output = vi.hoisted(() => ({ handle: undefined as import('node:fs/promises').FileHandle | undefined, path: '' }));
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, access: async (file: string) => {
    if (installed.has(file)) return;
    if (process.platform === 'win32' && installed.size) throw new Error('Missing fixture');
    return actual.access(file);
  }, open: async (...args: Parameters<typeof actual.open>) => {
    const handle = await actual.open(...args);
    if (String(args[0]).endsWith('/output.log')) { output.handle = handle; output.path = String(args[0]); }
    return handle;
  } };
});

describe('Windows Bash dispatch', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const git = 'D:\\Tools\\git.exe', bash = 'D:\\Apps\\Git\\bin\\bash.exe', wsl = 'C:\\Windows\\System32\\bash.exe';
  const input = { cwd: '/synthetic', command: 'true\nfalse', timeoutMs: 2000 };
  let gitOutput: string, stdin: string;
  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    vi.stubEnv('PATH', '.;D:\\Tools;C:\\Windows\\System32'); vi.stubEnv('SystemRoot', 'C:\\Windows');
    vi.stubEnv('ProgramFiles', 'C:\\Program Files'); vi.stubEnv('COMSPEC', 'cmd.exe');
    vi.stubEnv('AI_HARNESS_TEST_SECRET', 'synthetic-only');
    installed.add(git); installed.add(bash); installed.add(wsl);
    gitOutput = 'D:/Apps/Git/usr/bin/sh.exe\r\n'; stdin = '';
    childProcessMocks.spawn.mockReset().mockImplementation((file: string) => {
      const child = Object.assign(uncooperativeChild(), { stdin: new PassThrough(), unref: vi.fn() });
      child.stdin.on('data', chunk => { stdin += String(chunk); });
      queueMicrotask(() => { if (file === git) child.stdout.write(gitOutput); child.emit('close', 0); });
      return child;
    });
  });
  afterEach(() => { Object.defineProperty(process, 'platform', platform); installed.clear(); vi.unstubAllEnvs(); });

  it('finds Git before WSL without sending the command or secrets to the probe', async () => {
    const result = await executeBashCommand({ ...input, commandPrefix: 'prefix', agentEnvironment: true });
    const calls = childProcessMocks.spawn.mock.calls;
    expect(calls).toHaveLength(2); expect(calls[0]!.slice(0, 2)).toEqual([git, ['var', 'GIT_SHELL_PATH']]);
    expect(calls[0]![2].env).not.toHaveProperty('AI_HARNESS_BASH_COMMAND');
    expect(calls[1]![0]).toBe(bash); expect(calls[1]![1][0]).toBe('-c');
    expect(calls[1]![1][1]).toContain('unset AI_HARNESS_BASH_COMMAND');
    expect(calls[1]![2].env).toMatchObject({ AI_HARNESS_BASH_COMMAND: 'prefix\ntrue\nfalse', AI_HARNESS_AGENT: '1' });
    for (const call of calls) expect(call[2].env).not.toHaveProperty('AI_HARNESS_TEST_SECRET');
    expect(result.output).toBe(''); expect(stdin).toBe('');
  });

  it('prefers explicit and Program Files shells; leaves generic command callers on COMSPEC', async () => {
    const standard = 'C:\\Program Files\\Git\\bin\\bash.exe', alias = 'C:\\User\\WindowsApps\\bash.exe';
    installed.add(standard);
    await executeBashCommand({ ...input, shellPath: bash }); await executeBashCommand(input);
    await executeBashCommand({ ...input, shellPath: alias }); await executeBashCommand({ ...input, shellPath: 'custom.exe' });
    await executeShellCommand(input);
    const calls = childProcessMocks.spawn.mock.calls;
    expect(calls.map(call => call[0])).toEqual([bash, standard, alias, 'custom.exe', 'cmd.exe']);
    expect(calls[2]![1]).toEqual(['-c', input.command]); expect(calls[3]![1]).toEqual(['-lc', input.command]);
    expect(calls[4]![1]).toEqual(['/d', '/s', '/c', input.command]);
    for (const call of calls.slice(2)) expect(call[2].env).not.toHaveProperty('AI_HARNESS_BASH_COMMAND');
  });

  it.each(['D:/Other/usr/bin/sh.exe', 'relative/usr/bin/sh.exe', 'D:/Tools/sh.exe', 'x\nD:/Apps/Git/usr/bin/sh.exe'])(
    'falls back to legacy WSL stdin on an unusable Git reply: %s', async reply => {
      gitOutput = reply;
      await executeBashCommand(input);
      expect(childProcessMocks.spawn.mock.calls.map(call => call.slice(0, 2))).toEqual([[git, ['var', 'GIT_SHELL_PATH']], [wsl, ['-s']]]);
      expect(stdin).toBe(input.command);
    });

  it('never launches the script after cancellation or an exhausted discovery budget', async () => {
    const controller = new AbortController();
    childProcessMocks.spawn.mockImplementationOnce(() => {
      const child = uncooperativeChild();
      queueMicrotask(() => { child.stderr.write('private Git diagnostic'); controller.abort(); child.emit('close', 1); });
      return child;
    });
    await expect(executeBashCommand({ ...input, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError', result: { output: '' } });
    expect(childProcessMocks.spawn.mock.calls.map(call => call.slice(0, 2))).toEqual([
      [git, ['var', 'GIT_SHELL_PATH']], ['taskkill.exe', ['/PID', '42424', '/T']],
    ]);
    childProcessMocks.spawn.mockClear();
    const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(input.timeoutMs);
    try { expect(await executeBashCommand(input)).toMatchObject({ exitCode: 124, timedOut: true }); }
    finally { clock.mockRestore(); }
    expect(childProcessMocks.spawn).not.toHaveBeenCalled();
  });

  it('refuses missing Bash, cancelled and invalid requests without a fallback process', async () => {
    await expect(executeBashCommand({ ...input, command: 'x'.repeat(1024 * 1024) })).rejects.toThrow('Process invocation is invalid.');
    await expect(executeBashCommand({ ...input, command: 'x\0y' })).rejects.toThrow('Process invocation is invalid.');
    await expect(executeBashCommand({ ...input, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    installed.delete(git); installed.delete(wsl); installed.add('git.exe');
    await expect(executeBashCommand(input)).rejects.toThrow('No Bash executable');
    expect(childProcessMocks.spawn).not.toHaveBeenCalled();
  });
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
