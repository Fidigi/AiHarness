import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attempt } from './test-accounting.mjs';
import { validateInventory, reconcileUnits, discoveryError } from './unit-inventory.mjs';

// Fixed whole-file owners,not a configurable benchmark/test framework.
export const owners = [
  ['tests/functional-parity/installed-process.test.ts', 17],
  ['tests/functional-parity/functional-parity.test.ts', 30],
  ['packages/cli/src/cli/anthropic-tool-history-process.test.ts', 1],
];
const cli = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
let stopping = false, interrupt = () => {};
// The outer watchdog can signal both this PID and its process group. Keep
// handling TERM until retirement and the final receipt are complete.
if (cli) process.on('SIGTERM', () => {
  if (stopping) return;
  stopping = true;
  interrupt();
});
const digest = value => createHash('sha256').update(JSON.stringify(value) ?? 'undefined').digest('hex');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const save = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + '\n');
const requireEvidence = (condition, message) => { if (!condition) throw new Error(message); };

export function catalogIdentity(inventory) {
  validateInventory(inventory);
  requireEvidence(inventory.modules.length === owners.length, 'Unexpected owner count.');
  return owners.map(([file, count]) => {
    const modules = inventory.modules.filter(module => module.file === `/app/${file}`);
    requireEvidence(modules.length === 1 && modules[0].cases.length === count
      && modules[0].cases.every(test => test.mode === 'run'), 'Selected case catalog changed.');
    return { file, cases: modules[0].cases.map(({ id, name, mode }) => ({ id, name, mode })) };
  });
}

async function collect(output) {
  const { createVitest } = await import('vitest/node');
  const ctx = await createVitest({ watch: false, reporters: [], maxWorkers: 1, retry: 0 });
  let inventory;
  try {
    const native = await ctx.collect(owners.map(([file]) => file), { staticParse: false });
    inventory = { version: 1, complete: native.unhandledErrors.length === 0, unhandledErrors: native.unhandledErrors.length,
      discoveryErrors: native.unhandledErrors.slice(0, 20).map(error => discoveryError(error)), modules: native.testModules.map(module => ({
        file: module.moduleId, collectionFailed: module.state() === 'failed' || module.errors().length > 0,
        collectionErrors: module.errors().map(error => discoveryError(error)),
        cases: [...module.children.allTests()].map(test => ({ id: test.id, name: test.fullName, mode: test.options.mode })),
      })) };
    if (inventory.modules.some(module => module.collectionFailed)) inventory.complete = false;
    const read = async file => readFile(file, 'utf8').then(value => value.trim()).catch(() => null);
    inventory.provenance = { versions: process.versions, platform: process.platform, arch: process.arch,
      kernel: os.release(), visibleCpus: os.cpus().length, availableParallelism: os.availableParallelism(),
      totalMemoryBytes: os.totalmem(), cpuModels: [...new Set(os.cpus().map(cpu => cpu.model))],
      cgroups: Object.fromEntries(await Promise.all(['cpu.max', 'memory.max', 'pids.max'].map(async name =>
        [name, await read(`/sys/fs/cgroup/${name}`)]))),
      vitest: JSON.parse(await readFile('node_modules/vitest/package.json', 'utf8')).version,
      playwright: JSON.parse(await readFile('node_modules/@playwright/test/package.json', 'utf8')).version,
      ci: process.env.CI === 'true', maxWorkers: ctx.config.maxWorkers, retry: ctx.config.retry };
    inventory.sourceFiles = await Promise.all(owners.map(async ([file]) => ({ file,
      sha256: createHash('sha256').update(await readFile(file)).digest('hex') })));
    await mkdir(path.dirname(output), { recursive: true });
    await save(output, inventory); // Keep incomplete catalogs;never translate absence into zero.
    catalogIdentity(inventory);
    requireEvidence(inventory.provenance.ci && inventory.provenance.maxWorkers === 1
      && inventory.provenance.retry === 0, 'Unexpected native worker policy.');
  } finally { await ctx.close(); }
}

// Commands own a Linux process group. This is not a malicious-descendant/D-state
// confinement claim. The separate labelled Docker lease is also retired below.
export function execute(command, args, log, timeoutMs) {
  return new Promise((resolve, reject) => {
    const stream = createWriteStream(log, { flags: 'wx' });
    const child = spawn(command, args, { detached: true, env: { ...process.env, PERF_TIMING: '1' } });
    let stdout = '', stderr = '', timedOut = false, kill;
    const signal = value => { try { process.kill(-child.pid, value); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
    const expire = () => {
      if (timedOut) return;
      timedOut = true; signal('SIGTERM'); kill = setTimeout(() => signal('SIGKILL'), 1000);
    };
    interrupt = expire;
    const timer = setTimeout(expire, timeoutMs);
    child.stdout.on('data', data => { if (stdout.length < 65536) stdout += data.toString(); stream.write(data); });
    child.stderr.on('data', data => { if (stderr.length < 65536) stderr += data.toString(); stream.write(data); });
    child.on('error', error => { clearTimeout(timer); clearTimeout(kill); if (interrupt === expire) interrupt = () => {}; stream.end(); reject(error); });
    child.on('close', (code, nativeSignal) => {
      clearTimeout(timer); clearTimeout(kill);
      if (interrupt === expire) interrupt = () => {};
      if (timedOut) signal('SIGKILL');
      stream.end(() => resolve({ status: timedOut ? 124 : code ?? 1, signal: nativeSignal,
        timedOut, stdout: stdout.slice(0, 65536), stderr: stderr.slice(0, 65536) }));
    });
    stream.on('error', error => { signal('SIGKILL'); reject(error); });
  });
}

export function transportSpans(events) {
  const phases = ['create', 'runner', 'inspect', 'report-transport', 'accounting', 'retirement'];
  return phases.map(phase => {
    const rows = events.filter(event => event.phase === phase);
    requireEvidence(rows.length === 2 && rows[0].event === 'start' && rows[1].event === 'end'
      && rows.every(row => Number.isFinite(row.uptimeSeconds)) && rows[1].uptimeSeconds >= rows[0].uptimeSeconds,
    'Incomplete monotonic transport timing.');
    return { phase, seconds: rows[1].uptimeSeconds - rows[0].uptimeSeconds };
  });
}

export async function compare(image, baseline, output, run = execute) {
  await mkdir(output, { recursive: false }); // Refuse stale output,including a previous failed invocation.
  // CLI budget includes its module/startup/output-admission time. Imported
  // synthetic controls have their own invocation clock,not the test worker age.
  const started = cli ? 0 : performance.now(), deadline = started + 480000;
  const identity = attempt();
  const receipt = { version: 1, attempt: identity, imageId: null, baseline,
    clock: 'node.performance.now', budgetMs: 480000, cleanupReserveMs: 5000,
    runner: { name: process.env.RUNNER_NAME ?? null, os: process.env.RUNNER_OS ?? null,
      arch: process.env.RUNNER_ARCH ?? null, kernel: os.release(), visibleCpus: os.cpus().length,
      cpuModels: [...new Set(os.cpus().map(cpu => cpu.model))], totalMemoryBytes: os.totalmem(),
      availableParallelism: os.availableParallelism(), controllerNode: process.versions.node },
    catalogSha256: null, plannedCasesPerPass: null, complete: false, commands: [],
    interpretation: 'Three serial fresh containers after ordinary unit shard 1;not a speedup experiment,body CPU or billing. Whole ordinary baseline requires separate terminal reconciliation of every job.',
    passes: [1, 2, 3].map(index => ({ index, disposition: 'not-run', nativeExitCode: null,
      controllerExitCode: null, plannedCases: null, durationMs: null })) };
  let lease, commandIndex = 0;
  const checkpoint = () => save(path.join(output, 'comparison.json'), receipt);
  const command = async (executable, args, allowFailure = false) => {
    const remaining = deadline - performance.now() - receipt.cleanupReserveMs;
    requireEvidence(!stopping && remaining > 1000, 'Comparison deadline exhausted.');
    const begin = performance.now();
    const result = await run(executable, args, path.join(output, `command-${++commandIndex}.log`), remaining - 1000);
    receipt.commands.push({ index: commandIndex, command: [executable, ...args], status: result.status,
      signal: result.signal, timedOut: result.timedOut, durationMs: performance.now() - begin });
    await checkpoint();
    if (!allowFailure) requireEvidence(result.status === 0, result.timedOut ? 'Comparison command timed out.' : 'Comparison command failed.');
    return result.stdout;
  };
  await checkpoint();
  try {
    requireEvidence(identity.contextValid && identity.context, 'Missing immutable public source/run/attempt identity.');
    const source = await command('git', ['rev-parse', 'HEAD', 'HEAD^{tree}']);
    [receipt.sourceCommit, receipt.sourceTree] = source.trim().split('\n');
    requireEvidence(identity.context.source === receipt.sourceCommit, 'Checkout/context mismatch.');
    const native = await json(path.join(baseline, 'container.json'));
    const exported = await json(path.join(baseline, 'export.json'));
    const accounted = await json(path.join(baseline, 'accounting.json'));
    const resources = await json(path.join(baseline, 'runtime-container.json'));
    const baselineProgress = (await readFile(path.join(baseline, 'progress.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    const baselinePlan = baselineProgress.find(event => event.kind === 'plan');
    requireEvidence(native.exitCode === 0 && native.oomKilled === false && exported.finalExitCode === 0
      && exported.runnerExitCode === 0 && exported.exportFailed === false && accounted.complete === true
      && accounted.hasFailures === false && digest(accounted.attempt?.context) === digest(identity.context)
      && baselinePlan?.shard?.index === 1 && baselinePlan.shard.count === 4, 'Incomplete ordinary shard-1 baseline.');
    receipt.baselineTransportSpans = transportSpans((await readFile(path.join(baseline, 'transport.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse));
    receipt.imageId = (await command('docker', ['image', 'inspect', '--format', '{{.Id}}', image])).trim();
    requireEvidence(/^sha256:[a-f0-9]{64}$/.test(receipt.imageId) && receipt.imageId === native.imageId
      && resources.imageId === native.imageId, 'Baseline/image mismatch.');
    receipt.resources = resources;
    lease = `aih-timing-${identity.invocationId}-catalog`;
    await command('docker', ['create', '--init', '--name', lease, '--label', `ai-harness.timing=${lease}`,
      '-e', 'CI=true', receipt.imageId, 'node', '.docker/timing-comparison.mjs', '--collect', '/app/test-results/unit/catalog.json']);
    await command('docker', ['start', '--attach', lease], true);
    const preflight = receipt.commands.at(-1);
    await command('docker', ['cp', `${lease}:/app/test-results/unit/catalog.json`, path.join(output, 'catalog.json')]);
    await command('docker', ['rm', '-f', lease]);
    lease = null;
    requireEvidence(preflight.status === 0, 'Native catalog collection failed;retained separately.');
    const inventory = await json(path.join(output, 'catalog.json'));
    receipt.catalogSha256 = digest(catalogIdentity(inventory));
    receipt.plannedCasesPerPass = 48;
    receipt.provenance = inventory.provenance;
    receipt.sourceFiles = inventory.sourceFiles;
    for (const row of receipt.passes) row.plannedCases = 48;
    await checkpoint();
    for (const row of receipt.passes) {
      const directory = path.join(output, `pass-${row.index}`), begin = performance.now();
      const remaining = deadline - performance.now() - receipt.cleanupReserveMs;
      requireEvidence(!stopping && remaining > 1000, 'Comparison deadline exhausted before next pass.');
      lease = `aih-timing-${identity.invocationId}-${row.index}`;
      row.disposition = 'running';
      await checkpoint();
      const result = await run('bash', ['.docker/run-unit.sh', receipt.imageId, lease, directory,
        ...owners.map(([file]) => file), '--maxWorkers=1', '--retry=0'],
      path.join(output, `pass-${row.index}.log`), remaining - 1000);
      row.durationMs = performance.now() - begin;
      row.controllerExitCode = result.status;
      row.signal = result.signal;
      row.timedOut = result.timedOut;
      const exportReceipt = await json(path.join(directory, 'export.json')).catch(() => null);
      row.nativeExitCode = exportReceipt?.runnerExitCode ?? null;
      row.disposition = 'failed';
      await checkpoint();
      requireEvidence(result.status === 0 && exportReceipt?.finalExitCode === 0
        && exportReceipt.runnerExitCode === 0 && exportReceipt.exportFailed === false, 'Comparison native/collection failure.');
      const state = await json(path.join(directory, 'container.json'));
      requireEvidence(state.imageId === receipt.imageId && state.exitCode === 0 && state.oomKilled === false
        && digest(await json(path.join(directory, 'runtime-container.json'))) === digest(resources), 'Comparison resource/image mismatch.');
      const report = await json(path.join(directory, 'vitest.json'));
      const outcomes = await json(path.join(directory, 'outcomes.json'));
      const accounting = await json(path.join(directory, 'accounting.json'));
      const reconciled = reconcileUnits(inventory, report, outcomes);
      requireEvidence(report.success === true && accounting.complete === true && accounting.hasFailures === false
        && digest(accounting.attempt?.context) === digest(identity.context) && accounting.attempt.invocationId !== identity.invocationId
        && accounting.attempt.invocationId !== accounted.attempt.invocationId
        && !receipt.passes.some(previous => previous.invocationId === accounting.attempt.invocationId)
        && reconciled.reported === 48 && reconciled.statuses.passed === 48
        && reconciled.missing.length === 0 && reconciled.unexpected.length === 0 && !reconciled.invalidReport
        && reconciled.unhandledErrors === 0 && outcomes.cases.every(test => test.nativeDiagnostic?.retryCount === 0
          && test.nativeDiagnostic?.repeatCount === 0), 'Comparison catalog/report mismatch.');
      row.invocationId = accounting.attempt.invocationId;
      row.transportSpans = transportSpans((await readFile(path.join(directory, 'transport.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse));
      row.disposition = 'passed';
      lease = null; // Canonical export receipt proved its owned docker rm succeeded.
      await checkpoint();
    }
    requireEvidence(!stopping && performance.now() <= deadline, 'Comparison deadline exhausted after collection.');
    receipt.complete = true;
  } catch (error) {
    receipt.error = { name: error.name, message: error.message?.slice(0, 512) };
  } finally {
    if (lease) {
      // Never retire a container merely because a colliding name exists.
      try {
        const state = await run('docker', ['inspect', '--format', '{{json .Config.Labels}}', lease],
          path.join(output, 'cleanup-inspect.log'), 1000);
        receipt.cleanup = { inspectExitCode: state.status,
          absent: state.status === 1 && /No such (object|container)/.test(state.stderr ?? '') ? true : null, retired: false };
        if (state.status === 0 && JSON.parse(state.stdout)?.['ai-harness.timing'] === lease) {
          const retired = await run('docker', ['rm', '-f', lease], path.join(output, 'cleanup-remove.log'), 2000);
          receipt.cleanup.retired = retired.status === 0;
        }
      } catch { receipt.cleanup = { absent: null, retired: false }; }
    }
    for (const row of receipt.passes) if (row.disposition === 'running') row.disposition = 'failed';
    receipt.durationMs = performance.now() - started;
    receipt.finalExitCode = receipt.complete ? 0 : receipt.passes.find(row => row.controllerExitCode)?.controllerExitCode
      || receipt.commands.find(row => row.status)?.status || 1;
    await checkpoint();
  }
  return receipt;
}

if (cli) {
  try {
    if (process.argv[2] === '--collect') await collect(process.argv[3]);
    else process.exitCode = (await compare(...process.argv.slice(2))).finalExitCode;
  } catch (error) { console.error('TIMING_COMPARISON_INCOMPLETE:', error.message); process.exitCode = 1; }
}
