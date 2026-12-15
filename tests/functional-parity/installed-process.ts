import { expect, TestRunner } from 'vitest';
import { spawnOwned, type OwnedResult } from '../fixtures/owned-process.mjs';

// Private harness utility: captured child channels and legacy result shape stay exact.
const byteLimit = 1024 * 1024;
let timingSequence = 0;
export interface Result { code: number | null; stdout: string; stderr: string }

/** Scope the build-tool JIT mitigation to the exact resolved TypeScript entry. */
export function compilerNodeArgs(command: string, args: readonly string[], compiler: string, buildInfoFile?: string): string[] {
  if (command !== process.execPath || args[0] !== compiler) return [...args];
  // Reuse strict declaration checks only within one disposable consumer. TypeScript
  // invalidates this cache for changed sources, declarations and compiler options.
  const cache = buildInfoFile && args.includes('--noEmit') ? ['--incremental', '--tsBuildInfoFile', buildInfoFile] : [];
  return ['--no-maglev', '--no-turbofan', ...args, ...cache];
}

export function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, input = '', timeoutMs = 20_000,
  signal?: AbortSignal, deadline = Infinity): Promise<Result> {
  return new Promise((resolve, reject) => {
    const remaining = Math.min(timeoutMs, deadline - performance.now());
    if (remaining <= 0) throw new Error('Process deadline: caller budget exhausted before admission.');
    const testName = expect.getState().currentTestName?.slice(0, 512);
    const current = TestRunner.getCurrentTest();
    const caller = current?.context.signal;
    const context = process.env.COVERAGE_CONTEXT;
    // Capture admission identity/opt-in, never a later displayed test or argv/env dump.
    const timing = process.env.PERF_TIMING === '1' ? { sequence: ++timingSequence,
      testId: current?.id && current.id.length <= 128 ? current.id : null,
      context: context && context.length <= 128 && /^[a-f0-9]{40}:\d+:\d+$/.test(context) ? context : null } : undefined;
    function publish(record: Partial<OwnedResult> | undefined, outcome: 'native-result' | 'helper-failure' | 'owner-failure'): void {
      if (!timing) return;
      const milliseconds = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
      const executionMs = milliseconds(record?.executionMs), cleanupMs = milliseconds(record?.cleanupMs);
      console.info('[installed-process-phase]', JSON.stringify({ ...timing, outcome,
        code: record?.code ?? null, signal: record?.signal ?? null, retired: record?.retired === true,
        executionMs, cleanupMs, timingsComplete: executionMs !== null && cleanupMs !== null }));
    }
    const owner = signal && caller ? AbortSignal.any([signal, caller]) : signal ?? caller;
    const owned = spawnOwned(command, args, { cwd, env, signal: owner });
    const { child } = owned;
    let stdout = '';
    let stderr = '';
    let bytes = 0;
    let failure: Error | undefined;
    const timer = setTimeout(() => fail(new Error('Process deadline: child execution.')), remaining);
    function fail(error: Error): void {
      if (failure || owner?.aborted) return;
      failure = error;
      clearTimeout(timer);
      owned.stop();
    }
    function collect(channel: 'stdout' | 'stderr', chunk: Buffer): void {
      if (failure || owner?.aborted) return;
      bytes += chunk.length;
      if (bytes > byteLimit) return fail(new Error('Process byte budget: captured channels.'));
      if (channel === 'stdout') stdout += chunk.toString('utf8');
      else stderr += chunk.toString('utf8');
    }
    child.stdout.on('data', chunk => collect('stdout', chunk));
    child.stderr.on('data', chunk => collect('stderr', chunk));
    child.stdin.on('error', error => { if ((error as NodeJS.ErrnoException).code !== 'EPIPE') fail(error); });
    owned.result.then(result => {
      clearTimeout(timer);
      const { code, signal } = result;
      publish(result, failure ? 'helper-failure' : 'native-result');
      if (signal !== null) console.error('[installed-process] Native child termination.', { code, signal, testName });
      if (failure) reject(Object.assign(failure, { process: { phase: failure.message.startsWith('Process deadline:') ? 'deadline' : 'capture', ...result } }));
      else resolve({ code, stdout, stderr });
    }, error => {
      clearTimeout(timer);
      publish(error.process, 'owner-failure');
      reject(failure ? Object.assign(failure, { process: { ...error.process,
        phase: failure.message.startsWith('Process deadline:') ? 'deadline' : 'capture' } }) : error);
    });
    child.stdin.end(input);
  });
}
