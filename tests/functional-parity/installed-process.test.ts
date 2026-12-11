import os from 'node:os';
import { ChildProcess, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, TestRunner, vi } from 'vitest';
import { compilerNodeArgs, run } from './installed-process.js';

const output = 'synthetic-private-stdout';
const diagnostic = 'synthetic-private-stderr';
const script = (finish: string): string => `process.stdout.write(${JSON.stringify(output)}, () => process.stderr.write(${JSON.stringify(diagnostic)}, () => { ${finish} }));`;
function timingRecord(calls: unknown[][]) {
  expect(calls).toHaveLength(1);
  expect(calls[0]![0]).toBe('[installed-process-phase]');
  const record = JSON.parse(String(calls[0]![1]));
  expect(Object.keys(record).sort()).toEqual(['cleanupMs', 'code', 'context', 'executionMs', 'outcome', 'retired', 'sequence', 'signal', 'testId', 'timingsComplete']);
  expect(Number.isInteger(record.sequence) && record.sequence > 0).toBe(true);
  return record;
}

describe('installed child native termination evidence', () => {
  it.each(['deadline', 'bytes'] as const)('joins actual close before rejecting %s and permits fixture retirement', async reason => {
    const marker = `synthetic-installed-retirement-${reason}`;
    const nativeEmit = ChildProcess.prototype.emit;
    let child: ChildProcess | undefined;
    let closed = false;
    let retired = Promise.resolve();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const close = vi.spyOn(ChildProcess.prototype, 'emit').mockImplementation(function (this: ChildProcess, event, ...args) {
      if (event === 'close' && this.spawnargs.at(-1) === marker && !child) {
        child = this; closed = true; retired = Promise.resolve();
      }
      return nativeEmit.call(this, event, ...args);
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
    } finally { await retired; close.mockRestore(); error.mockRestore(); }
  });

  it('keeps spawn failure fatal while retiring its native close', async () => {
    vi.stubEnv('PERF_TIMING', '1');
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      await expect(run('/synthetic-missing-installed-command', [], os.tmpdir(), process.env)).rejects.toMatchObject({ code: 'ENOENT' });
      const record = timingRecord(info.mock.calls);
      expect(record).toMatchObject({ code: 127, signal: null, retired: true, outcome: 'owner-failure', executionMs: null, timingsComplete: false });
      expect(Number.isFinite(record.cleanupMs) && record.cleanupMs >= 0).toBe(true);
      expect(JSON.stringify(record)).not.toContain('synthetic-missing-installed-command');
    } finally { info.mockRestore(); vi.unstubAllEnvs(); }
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
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const testId = TestRunner.getCurrentTest()!.id;
    const context = 'a'.repeat(40) + ':123:1';
    try {
      for (const timing of [undefined, '1']) {
        info.mockClear(); vi.stubEnv('PERF_TIMING', timing); vi.stubEnv('COVERAGE_CONTEXT', context);
        const pending = run(process.execPath, ['-e', script(`process.exitCode = ${code};`), 'synthetic-private-argv'], os.tmpdir(), {
          ...process.env, AIH_SYNTHETIC_PRIVATE_VALUE: 'synthetic-private-environment',
        }, 'synthetic-private-stdin');
        vi.stubEnv('PERF_TIMING', '0'); vi.stubEnv('COVERAGE_CONTEXT', 'synthetic-private-later-context');
        expect(await pending).toEqual({ code, stdout: output, stderr: diagnostic });
        expect(error).not.toHaveBeenCalled();
        if (timing !== '1') expect(info).not.toHaveBeenCalled();
        else {
          const record = timingRecord(info.mock.calls);
          expect(record).toMatchObject({ context, testId, code, signal: null, retired: true, outcome: 'native-result', timingsComplete: true });
          expect(Number.isFinite(record.executionMs) && record.executionMs >= 0).toBe(true);
          expect(Number.isFinite(record.cleanupMs) && record.cleanupMs >= 0).toBe(true);
          for (const value of [output, diagnostic, 'synthetic-private', os.tmpdir()]) expect(JSON.stringify(record)).not.toContain(value);
        }
      }
    } finally { info.mockRestore(); error.mockRestore(); vi.unstubAllEnvs(); }
  });

  it.each(['SIGTERM', 'SIGINT'] as const)('retains real %s without command/input/environment/output data in its receipt', async signal => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const state = expect.getState();
    const owner = state.currentTestName;
    const getState = vi.spyOn(expect, 'getState').mockReturnValue(state);
    const current = TestRunner.getCurrentTest();
    const task = vi.spyOn(TestRunner, 'getCurrentTest');
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubEnv('PERF_TIMING', '1');
    try {
      const pending = run(process.execPath, ['-e', script(`process.kill(process.pid, ${JSON.stringify(signal)});`), 'synthetic-private-argv'], os.tmpdir(), {
        ...process.env, AIH_SYNTHETIC_PRIVATE_VALUE: 'synthetic-private-environment',
      }, 'synthetic-private-stdin');
      // A late close must retain its launch owner, not the next displayed test.
      getState.mockReturnValue({ ...state, currentTestName: 'unrelated later test' });
      task.mockReturnValue({ ...current!, id: 'unrelated-later-task' });
      const result = await pending;
      getState.mockRestore(); task.mockRestore();
      expect(result).toEqual({ code: null, stdout: output, stderr: diagnostic });
      expect(error).toHaveBeenCalledExactlyOnceWith('[installed-process] Native child termination.', { code: null, signal, testName: owner });
      const record = timingRecord(info.mock.calls);
      expect(record).toMatchObject({ testId: current!.id, code: null, signal, retired: true, outcome: 'native-result', timingsComplete: true });
      expect(Number.isFinite(record.executionMs) && record.executionMs >= 0).toBe(true);
      expect(Number.isFinite(record.cleanupMs) && record.cleanupMs >= 0).toBe(true);
      for (const value of [output, diagnostic, 'synthetic-private', 'unrelated-later-task']) expect(JSON.stringify(record)).not.toContain(value);
    } finally { task.mockRestore(); info.mockRestore(); getState.mockRestore(); error.mockRestore(); vi.unstubAllEnvs(); }
  });
});

// Real children, including an escaped session, not a mock kill-return witness.
async function processIdentity(pid: number): Promise<string | undefined> {
  const stat = await readFile(`/proc/${pid}/stat`, 'utf8').catch(() => undefined);
  return stat?.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
}
async function waitFor<T>(read: () => Promise<T | undefined>): Promise<T> {
  const until = Date.now() + 2500;
  do { const value = await read(); if (value !== undefined) return value; await new Promise(resolve => setTimeout(resolve, 10)); } while (Date.now() < until);
  throw new Error('Synthetic process witness unavailable.');
}
function tree(root: string, finish: 'deadline' | 'bytes' | 0 | 7): string {
  const grandchild = "process.send(process.pid);setInterval(()=>{},1000);";
  const child = `const c=require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(grandchild)}],{detached:true,stdio:['ignore','inherit','inherit','ipc']});c.on('message',pid=>process.send({child:process.pid,grandchild:pid}));setInterval(()=>{},1000);`;
  const action = finish === 'bytes' ? 'process.stdout.write(Buffer.alloc(1024*1024+1));setInterval(()=>{},1000);'
    : typeof finish === 'number' ? `process.exit(${finish});` : 'setInterval(()=>{},1000);';
  return `const fs=require('node:fs');const c=require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(child)}],{stdio:['ignore','inherit','inherit','ipc']});c.on('message',row=>{const pids=[process.pid,row.child,row.grandchild].map(pid=>{const stat=fs.readFileSync('/proc/'+pid+'/stat','utf8');return{pid,identity:stat.slice(stat.lastIndexOf(')')+2).split(' ')[19]}});fs.writeFileSync(${JSON.stringify(path.join(root, 'pids.json'))},JSON.stringify(pids));${action}});`;
}
async function witnesses(root: string): Promise<Array<{ pid: number; identity: string | undefined }>> {
  return waitFor(() => readFile(path.join(root, 'pids.json'), 'utf8').then(value => JSON.parse(value) as Array<{ pid: number; identity: string }>, () => undefined));
}
async function cleanupWitnesses(rows: Array<{ pid: number; identity: string | undefined }>): Promise<void> {
  for (const row of rows) if (row.identity && await processIdentity(row.pid) === row.identity) {
    try { process.kill(row.pid, 'SIGKILL'); } catch { /* Already retired; never target a reused PID. */ }
  }
}

describe('owned test process trees', () => {
  it('shares a caller deadline across sequential commands and leaves measured retirement margin', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-owned-budget-'));
    const deadline = performance.now() + 1200;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    let rows: Awaited<ReturnType<typeof witnesses>> = [];
    try {
      expect(await run(process.execPath, ['-e', 'setTimeout(()=>{},100)'], root, process.env, '', 20_000, undefined, deadline))
        .toEqual({ code: 0, stdout: '', stderr: '' });
      const failure = run(process.execPath, ['-e', tree(root, 'deadline')], root, process.env, '', 20_000, undefined, deadline).then(() => undefined, error => error);
      rows = await witnesses(root);
      const error = await failure;
      expect(error.message).toMatch(/Process deadline:/);
      expect(error.process).toMatchObject({ retired: true, signal: 'SIGKILL', reapedDescendants: 2 });
      expect(error.process.cleanupMs).toBeLessThan(200);
      const overshootMs = performance.now() - deadline;
      expect(overshootMs).toBeLessThan(200);
      console.info('[installed-deadline-phase]', JSON.stringify({ cleanupMs: error.process.cleanupMs, overshootMs, reserveMs: 200 }));
      for (const row of rows) expect(await processIdentity(row.pid)).not.toBe(row.identity);
    } finally { log.mockRestore(); await cleanupWitnesses(rows); await rm(root, { recursive: true, force: true }); }
  }, 5000);

  it('refuses child admission after the cumulative caller budget is exhausted', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-owned-expired-'));
    const marker = path.join(root, 'unexpected');
    try {
      await expect(run(process.execPath, ['-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)},'late')`], root, process.env,
        '', 20_000, undefined, performance.now() - 1)).rejects.toThrow('caller budget exhausted before admission');
      await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it.each(['deadline', 'bytes'] as const)('reaps children and detached grandchildren before %s rejection', async reason => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-owned-tree-'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    let rows: Awaited<ReturnType<typeof witnesses>> = [];
    try {
      const pending = run(process.execPath, ['-e', tree(root, reason)], root, process.env, '', reason === 'deadline' ? 2000 : 20_000);
      // Observe rejection immediately while waiting for the readiness witness.
      const failure = pending.then(() => undefined, error => error);
      rows = await witnesses(root);
      const error = await failure;
      expect(error).toBeInstanceOf(Error); expect(error.message).toMatch(reason === 'deadline' ? /Process deadline:/ : /Process byte budget:/);
      expect(error.process).toMatchObject({ retired: true, code: null, signal: 'SIGKILL', reapedDescendants: 2 });
      for (const row of rows) expect(await processIdentity(row.pid)).not.toBe(row.identity);
      expect(JSON.stringify(error.process)).not.toContain(root);
      expect(await run(process.execPath, ['-e', 'process.stdout.write("next")'], root, process.env)).toEqual({ code: 0, stdout: 'next', stderr: '' });
    } finally { await cleanupWitnesses(rows); log.mockRestore(); await rm(root, { recursive: true, force: true }); }
  }, 10_000);

  it.each([0, 7] as const)('preserves native%s and exact channels after reaping inherited-pipe descendants', async code => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-owned-exit-'));
    let rows: Awaited<ReturnType<typeof witnesses>> = [];
    try {
      const pending = run(process.execPath, ['-e', tree(root, code)], root, process.env);
      rows = await witnesses(root);
      expect(await pending).toEqual({ code, stdout: '', stderr: '' });
      for (const row of rows) if (row.identity) expect(await processIdentity(row.pid)).not.toBe(row.identity);
    } finally { await cleanupWitnesses(rows); await rm(root, { recursive: true, force: true }); }
  }, 10_000);

  it('joins a withdrawn caller before returning AbortError without its reason or captured data', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-owned-abort-'));
    const controller = new AbortController();
    const current = TestRunner.getCurrentTest();
    const context = vi.spyOn(TestRunner, 'getCurrentTest').mockReturnValue({ ...current!, context: { ...current!.context, signal: controller.signal } });
    let rows: Awaited<ReturnType<typeof witnesses>> = [];
    try {
      const failure = run(process.execPath, ['-e', tree(root, 'deadline')], root, process.env).then(() => undefined, error => error);
      context.mockRestore(); rows = await witnesses(root); controller.abort(new Error('synthetic-private-cancel-reason'));
      const error = await failure;
      expect(error).toMatchObject({ name: 'AbortError', process: { phase: 'cancel', retired: true, reapedDescendants: 2 } });
      expect(JSON.stringify(error) + error.message).not.toContain('synthetic-private-cancel-reason');
      for (const row of rows) expect(await processIdentity(row.pid)).not.toBe(row.identity);
    } finally { controller.abort(); context.mockRestore(); await cleanupWitnesses(rows); await rm(root, { recursive: true, force: true }); }
  }, 10_000);

  it('does not spawn for a previously withdrawn caller', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-owned-preabort-'));
    const controller = new AbortController(); controller.abort('synthetic-private-reason');
    try {
      await expect(run(process.execPath, ['-e', tree(root, 'deadline')], root, process.env, '', 20_000, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
      await expect(readFile(path.join(root, 'pids.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it('retires and reaps its supervised tree after the Node owner is killed', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-owned-parent-loss-'));
    const module = pathToFileURL(path.resolve('tests/fixtures/owned-process.mjs')).href;
    const ownerFile = path.join(root, 'owner.mjs');
    await writeFile(ownerFile, `import{spawnOwned}from${JSON.stringify(module)};import{writeFileSync}from'node:fs';const owned=spawnOwned(process.execPath,['-e',${JSON.stringify(tree(root, 'deadline'))}],{cwd:${JSON.stringify(root)},env:process.env});writeFileSync(${JSON.stringify(path.join(root, 'supervisor'))},String(owned.child.pid));owned.result.catch(()=>{});`);
    const owner = spawn(process.execPath, [ownerFile], { stdio: 'ignore' });
    const closed = new Promise(resolve => owner.once('close', resolve));
    let rows: Awaited<ReturnType<typeof witnesses>> = [];
    try {
      rows = await witnesses(root);
      const supervisor = Number(await readFile(path.join(root, 'supervisor'), 'utf8'));
      rows.push({ pid: supervisor, identity: await processIdentity(supervisor) });
      expect(rows.every(row => row.identity)).toBe(true);
      owner.kill('SIGKILL'); await closed;
      await waitFor(async () => (await Promise.all(rows.map(row => processIdentity(row.pid)))).every((identity, index) => identity !== rows[index].identity) ? true : undefined);
    } finally { if (owner.exitCode === null && owner.signalCode === null) owner.kill('SIGKILL'); await closed; await cleanupWitnesses(rows); await rm(root, { recursive: true, force: true }); }
  }, 10_000);
});
