import os from 'node:os';
import { ChildProcess } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { compilerNodeArgs, run } from './installed-process.js';

const output = 'synthetic-private-stdout';
const diagnostic = 'synthetic-private-stderr';
const script = (finish: string): string => `process.stdout.write(${JSON.stringify(output)}, () => process.stderr.write(${JSON.stringify(diagnostic)}, () => { ${finish} }));`;

describe('installed child native termination evidence', () => {
  it.each(['deadline', 'bytes'] as const)('joins actual close before rejecting %s and permits fixture retirement', async reason => {
    const marker = `synthetic-installed-retirement-${reason}`;
    const nativeKill = ChildProcess.prototype.kill;
    let child: ChildProcess | undefined;
    let closed = false;
    let retired = Promise.resolve();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const kill = vi.spyOn(ChildProcess.prototype, 'kill').mockImplementation(function (this: ChildProcess, signal) {
      if (this.spawnargs.at(-1) === marker && !child) {
        child = this;
        retired = new Promise<void>(resolve => this.once('close', () => { closed = true; resolve(); }));
      }
      return nativeKill.call(this, signal);
    });
    try {
      const body = `${reason === 'bytes' ? 'process.stdout.write(Buffer.alloc(1024 * 1024 + 1));' : ''} setInterval(() => {}, 1000);`;
      await expect(run(process.execPath, ['-e', body, marker], os.tmpdir(), process.env, '', reason === 'deadline' ? 500 : 20_000))
        .rejects.toThrow(reason === 'deadline' ? 'Process deadline:' : 'Process byte budget:');
      expect(closed).toBe(true);
      expect(child?.signalCode).toBe('SIGKILL');
      let alive = false;
      try { process.kill(child!.pid!, 0); alive = true; }
      catch (failure) { expect(failure).toMatchObject({ code: 'ESRCH' }); }
      expect(alive).toBe(false);
      expect(error).toHaveBeenCalledWith('[installed-process] Native child termination.', expect.objectContaining({ code: null, signal: 'SIGKILL' }));
    } finally { await retired; kill.mockRestore(); error.mockRestore(); }
  });

  it('keeps spawn failure fatal while retiring its native close', async () => {
    await expect(run('/synthetic-missing-installed-command', [], os.tmpdir(), process.env)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('flags only the exact TypeScript process without mutating compiler or application argv', () => {
    const compiler = '/resolved/typescript/bin/tsc';
    const args = Object.freeze([compiler, '--noEmit', 'consumer with spaces.ts']);
    expect(compilerNodeArgs(process.execPath, args, compiler)).toEqual(['--no-maglev', '--no-turbofan', ...args]);
    expect(compilerNodeArgs('npm', args, compiler)).toEqual(args);
    expect(compilerNodeArgs(process.execPath, ['consumer.mjs', '--strict'], compiler)).toEqual(['consumer.mjs', '--strict']);
    expect(compilerNodeArgs(process.execPath, args, compiler, '/consumer/check.tsbuildinfo'))
      .toEqual(['--no-maglev', '--no-turbofan', ...args, '--incremental', '--tsBuildInfoFile', '/consumer/check.tsbuildinfo']);
    expect(compilerNodeArgs(process.execPath, [compiler, 'emit.ts'], compiler, '/consumer/check.tsbuildinfo'))
      .toEqual(['--no-maglev', '--no-turbofan', compiler, 'emit.ts']);
    expect(compilerNodeArgs(process.execPath, ['app.mjs'], compiler, '/consumer/check.tsbuildinfo')).toEqual(['app.mjs']);
    expect(args).toEqual([compiler, '--noEmit', 'consumer with spaces.ts']);
  });

  it.each([0, 7])('preserves ordinary exit %s and exact captured channels without a signal receipt', async code => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = await run(process.execPath, ['-e', script(`process.exitCode = ${code};`)], os.tmpdir(), process.env);
      expect(result).toEqual({ code, stdout: output, stderr: diagnostic });
      expect(error).not.toHaveBeenCalled();
    } finally { error.mockRestore(); }
  });

  it.each(['SIGTERM', 'SIGINT'] as const)('retains real %s without command/input/environment/output data in its receipt', async signal => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const state = expect.getState();
    const owner = state.currentTestName;
    const getState = vi.spyOn(expect, 'getState').mockReturnValue(state);
    try {
      const pending = run(process.execPath, ['-e', script(`process.kill(process.pid, ${JSON.stringify(signal)});`), 'synthetic-private-argv'], os.tmpdir(), {
        ...process.env, AIH_SYNTHETIC_PRIVATE_VALUE: 'synthetic-private-environment',
      }, 'synthetic-private-stdin');
      // A late close must retain its launch owner, not the next displayed test.
      getState.mockReturnValue({ ...state, currentTestName: 'unrelated later test' });
      const result = await pending;
      getState.mockRestore();
      expect(result).toEqual({ code: null, stdout: output, stderr: diagnostic });
      expect(error).toHaveBeenCalledExactlyOnceWith('[installed-process] Native child termination.', { code: null, signal, testName: owner });
    } finally { getState.mockRestore(); error.mockRestore(); }
  });
});
