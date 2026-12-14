import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { owners, catalogIdentity, transportSpans, compare, execute } from './timing-comparison.mjs';

const source = 'a'.repeat(40), tree = 'b'.repeat(40), image = 'sha256:' + 'c'.repeat(64);
const context = { source, runId: '123', runAttempt: '1' };
const resources = { imageId: image, cpuNano: 0, cpuPeriod: 0, cpuQuota: 0, cpuset: '', memoryBytes: 0,
  pidsLimit: null, shmBytes: 67108864, networkMode: 'default', init: true };
const inventory = () => ({ complete: true, unhandledErrors: 0, modules: owners.map(([file, count]) => ({
  file: '/app/' + file, collectionFailed: false, cases: Array.from({ length: count }, (_, n) => ({
    id: `${file}:${n}`, name: `synthetic case ${n}`, mode: 'run',
  })),
})) });
const timing = () => ['create', 'runner', 'inspect', 'report-transport', 'accounting', 'retirement']
  .flatMap((phase, n) => [{ phase, event: 'start', uptimeSeconds: n }, { phase, event: 'end', uptimeSeconds: n + 0.01 }]);
const save = (file, value) => writeFile(file, JSON.stringify(value));
const events = (file, rows) => writeFile(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
async function fixture(t, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-timing-control-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const prior = process.env.COVERAGE_CONTEXT;
  if (prior !== `${source}:123:1`) {
    process.env.COVERAGE_CONTEXT = `${source}:123:1`;
    t.after(() => { if (prior === undefined) delete process.env.COVERAGE_CONTEXT; else process.env.COVERAGE_CONTEXT = prior; });
  }
  const baseline = path.join(root, 'baseline'), output = path.join(root, 'comparison');
  await mkdir(baseline);
  await save(path.join(baseline, 'container.json'), { imageId: image, exitCode: 0, oomKilled: false });
  await save(path.join(baseline, 'export.json'), { finalExitCode: 0, runnerExitCode: 0, exportFailed: false });
  await save(path.join(baseline, 'accounting.json'), { complete: !options.baseline, hasFailures: false,
    attempt: { invocationId: 'ordinary-baseline', context } });
  await save(path.join(baseline, 'runtime-container.json'), resources);
  await events(path.join(baseline, 'progress.jsonl'), [{ kind: 'plan', shard: { index: 1, count: 4 } }]);
  await events(path.join(baseline, 'transport.jsonl'), timing());
  const calls = [];
  const run = async (command, args, log, timeout) => {
    calls.push({ command, args, log, timeout });
    assert.ok(timeout > 0 && timeout <= 480000);
    const result = { status: 0, signal: null, timedOut: false, stdout: '', stderr: '' };
    if (command === 'git') result.stdout = `${options.source ? tree : source}\n${tree}\n`;
    else if (command === 'docker') {
      if (args[0] === 'image') result.stdout = options.image ? 'sha256:' + 'd'.repeat(64) : image;
      if (args[0] === 'start' && options.collectionExit) result.status = 37;
      if (args[0] === 'cp') {
        const native = inventory();
        if (options.catalog) native.modules[0].cases.pop();
        await save(args.at(-1), native);
      }
      if (args[0] === 'inspect') { result.status = 1; result.stderr = 'Error: No such object: synthetic-owned-container'; }
    } else if (command === 'bash') {
      const directory = args[3], index = Number(path.basename(directory).split('-').at(-1));
      await mkdir(directory);
      assert.equal(args[1], image); assert.ok(args[2].endsWith(`-${index}`));
      assert.deepEqual(args.slice(4), [...owners.map(([file]) => file), '--maxWorkers=1', '--retry=0']);
      const fail = options.failure && index === 1;
      const accounting = { complete: true, hasFailures: false,
        attempt: { invocationId: options.failure === 'reused-baseline' && fail ? 'ordinary-baseline' : `comparison-${index}`, context } };
      const native = inventory();
      const outcomes = { version: 1, unhandledErrors: 0, cases: native.modules.flatMap(module =>
        module.cases.map(test => ({ ...test, file: module.file, state: 'passed',
          nativeDiagnostic: { retryCount: fail && options.failure === 'retried' ? 1 : 0, repeatCount: 0 } }))) };
      const report = { success: true, numTotalTests: 48, testResults: native.modules.map(module => ({ name: module.file,
        assertionResults: module.cases.map(test => ({ ancestorTitles: [], title: test.name, status: 'passed' })),
      })) };
      if (fail && options.failure === 'native') result.status = 37;
      if (fail && options.failure === 'timeout') { result.status = 124; result.timedOut = true; result.signal = 'SIGKILL'; }
      if (fail && options.failure === 'pending') { outcomes.cases[0].state = 'pending'; report.testResults[0].assertionResults[0].status = 'pending'; }
      if (fail && options.failure === 'collection') accounting.complete = false;
      await save(path.join(directory, 'export.json'), { finalExitCode: result.status, runnerExitCode: result.status, exportFailed: false });
      await save(path.join(directory, 'container.json'), { imageId: fail && options.failure === 'image' ? 'different-image' : image, exitCode: 0, oomKilled: false });
      await save(path.join(directory, 'runtime-container.json'), { ...resources, ...(fail && options.failure === 'resources' ? { memoryBytes: 1 } : {}) });
      await save(path.join(directory, 'vitest.json'), report);
      await save(path.join(directory, 'outcomes.json'), outcomes);
      await save(path.join(directory, 'accounting.json'), accounting);
      await events(path.join(directory, 'transport.jsonl'), timing());
      options.afterPass?.();
    } else assert.fail(command);
    return result;
  };
  return { root, baseline, output, calls, run };
}

test('fixed native catalog refuses changed owners,counts,modes,incomplete and duplicate identities', () => {
  assert.equal(catalogIdentity(inventory()).flatMap(module => module.cases).length, 48);
  for (const change of [value => { value.complete = false; }, value => { value.modules.pop(); },
    value => { value.modules[0].cases.pop(); }, value => { value.modules[0].cases[0].mode = 'skip'; },
    value => { value.modules[0].cases[0].id = value.modules[0].cases[1].id; }]) {
    const value = inventory(); change(value); assert.throws(() => catalogIdentity(value));
  }
});

test('monotonic centisecond spans require exact pairs and never clamp signed regressions', () => {
  assert.equal(transportSpans(timing()).length, 6);
  for (const change of [value => value.pop(), value => value.push(value[0]),
    value => { value[1].uptimeSeconds = -1; }, value => { value[1].uptimeSeconds = null; }]) {
    const value = timing(); change(value); assert.throws(() => transportSpans(value));
  }
});

test('comparison executes exactly three disjoint canonical invocations after its same-image baseline and refuses stale evidence', async t => {
  const f = await fixture(t), result = await compare('synthetic-tag', f.baseline, f.output, f.run);
  assert.equal(result.finalExitCode, 0, JSON.stringify(result)); assert.equal(result.complete, true);
  assert.equal(result.plannedCasesPerPass, 48); assert.equal(result.sourceCommit, source); assert.equal(result.sourceTree, tree);
  assert.deepEqual(result.passes.map(row => row.disposition), ['passed', 'passed', 'passed']);
  assert.equal(new Set(f.calls.filter(call => call.command === 'bash').map(call => call.args[2])).size, 3);
  assert.equal(f.calls.filter(call => call.command === 'docker' && call.args[0] === 'create').length, 1);
  assert(f.calls.every(call => !call.args.includes('--shard=1/4'))); // Selection does not create four more shards.
  await assert.rejects(compare('synthetic-tag', f.baseline, f.output, f.run), { code: 'EEXIST' });
});

test('first native,timeout,pending,collection,image,resource,UUID or retry failure retains failure and admits no later body', async t => {
  for (const failure of ['native', 'timeout', 'pending', 'collection', 'image', 'resources', 'reused-baseline', 'retried']) {
    const f = await fixture(t, { failure }), result = await compare('synthetic-tag', f.baseline, f.output, f.run);
    assert.equal(result.complete, false, failure); assert.notEqual(result.finalExitCode, 0, failure);
    assert.equal(result.finalExitCode, failure === 'native' ? 37 : failure === 'timeout' ? 124 : 1, failure);
    assert.deepEqual(result.passes.map(row => row.disposition), ['failed', 'not-run', 'not-run']);
    assert.equal(f.calls.filter(call => call.command === 'bash').length, 1);
    assert.equal(JSON.parse(await readFile(path.join(f.output, 'pass-1/vitest.json'))).success, true);
    assert.equal(result.passes[1].nativeExitCode, null);
  }
});

test('baseline,checkout,image and catalog rejection preserve unknown counts and native collection failures without admitting bodies', async t => {
  for (const options of [{ baseline: true }, { source: true }, { image: true }, { catalog: true }, { collectionExit: true }]) {
    const f = await fixture(t, options), result = await compare('synthetic-tag', f.baseline, f.output, f.run);
    assert.equal(result.complete, false); assert.notEqual(result.finalExitCode, 0);
    assert.equal(result.plannedCasesPerPass, null); assert.equal(f.calls.filter(call => call.command === 'bash').length, 0);
    assert(result.passes.every(row => row.nativeExitCode === null && row.plannedCases === null));
    if (options.collectionExit) {
      assert.equal(result.finalExitCode, 37);
      assert.equal(JSON.parse(await readFile(path.join(f.output, 'catalog.json'))).modules.length, 3);
    }
  }
});

test('one cumulative eight-minute clock stops before the next body instead of restarting a fresh budget', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const f = await fixture(t, { afterPass: () => { now = 479500; } });
  const result = await compare('synthetic-tag', f.baseline, f.output, f.run);
  assert.equal(result.complete, false); assert.match(result.error.message, /deadline exhausted/);
  assert.equal(f.calls.filter(call => call.command === 'bash').length, 1);
  assert.deepEqual(result.passes.map(row => row.disposition), ['passed', 'not-run', 'not-run']);
});

test('actual controller command timeout kills and joins its SIGTERM-refusing synthetic direct child', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-timing-timeout-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const result = await execute(process.execPath, ['-e', 'process.stdout.write(String(process.pid));process.on("SIGTERM",()=>{});setInterval(()=>{},1000);'], path.join(root, 'native.log'), 1000);
  assert.equal(result.status, 124); assert.equal(result.timedOut, true); assert.equal(result.signal, 'SIGKILL');
  const pid = Number(result.stdout); assert.ok(pid > 0);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }); // Not a general descendant-tree claim.
});

test('actual outer watchdog interrupts a stubborn synthetic CLI preflight and admits no case', async t => {
  const f = await fixture(t), bin = path.join(f.root, 'bin');
  await mkdir(bin);
  const ready = path.join(f.root, 'git-ready'), watchdog = path.join(f.root, 'watchdog-pid');
  const duplicate = path.join(f.root, 'duplicate-term-sent');
  await writeFile(path.join(bin, 'git'), `#!/usr/bin/env node
const { writeFileSync } = require('node:fs');
const controller = process.ppid;
let sent = false;
process.on('SIGTERM', () => {
  // The controller has forwarded its first TERM. Exercise a second delivery
  // without depending on whether GNU timeout's direct and group signals coalesce.
  if (sent || controller <= 1 || process.ppid !== controller) return;
  sent = true;
  process.kill(controller, 'SIGTERM');
  writeFileSync(${JSON.stringify(duplicate)}, 'sent');
});
writeFileSync(${JSON.stringify(ready)}, String(process.pid));
setInterval(() => {}, 1000);
`, { mode: 0o755 });
  const prior = process.env.PATH;
  process.env.PATH = `${bin}:${prior}`;
  let result, gitPid = 0;
  try {
    // Drive GNU timeout's expiry signal only after the stubborn preflight is
    // ready. Startup speed must not determine which cancellation path is tested.
    const running = execute('sh', ['-c', 'echo "$$" > "$1"; shift; exec timeout --signal=TERM --kill-after=5s 0s "$@"',
      'watchdog', watchdog, process.execPath, path.resolve('.docker/timing-comparison.mjs'),
      'synthetic-image', f.baseline, f.output], path.join(f.root, 'outer.log'), 8000);
    let closed = false;
    const finished = () => { closed = true; };
    running.then(finished, finished);
    try {
      while (!closed && !gitPid) {
        gitPid = Number(await readFile(ready, 'utf8').catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return '';
        }));
        if (!gitPid) await sleep(10);
      }
      assert.ok(Number.isInteger(gitPid) && gitPid > 1, 'Synthetic git did not signal readiness.');
      const watchdogPid = Number(await readFile(watchdog, 'utf8'));
      assert.ok(Number.isInteger(watchdogPid) && watchdogPid > 1);
      process.kill(watchdogPid, 'SIGALRM');
    } finally { result = await running; }
  } finally { process.env.PATH = prior; }
  assert.equal(result.status, 124); assert.equal(result.timedOut, false); // GNU parent,not this control's fallback timer.
  const receipt = JSON.parse(await readFile(path.join(f.output, 'comparison.json')));
  assert.equal(receipt.complete, false); assert.equal(receipt.commands.length, 1);
  assert.equal(receipt.commands[0].status, 124); assert.equal(receipt.commands[0].timedOut, true);
  assert.equal(receipt.commands[0].signal, 'SIGKILL');
  assert.equal(await readFile(duplicate, 'utf8'), 'sent');
  assert.throws(() => process.kill(gitPid, 0), { code: 'ESRCH' });
  assert(receipt.passes.every(row => row.disposition === 'not-run' && row.nativeExitCode === null));
});

test('workflow is default-off,exclusive,one existing partition after baseline and inside unchanged 70/90 minute ceilings', async () => {
  const workflow = await readFile('.github/workflows/ci.yml', 'utf8');
  assert.match(workflow, /performance:\n        description:[^\n]*\n        type: boolean\n        default: false/);
  assert.match(workflow, /inputs.performance && \(inputs.coverage \|\| inputs.reproducibility\)/);
  assert.match(workflow, /PERF_TIMING: \$\{\{ \(inputs\.performance \|\| \(inputs\.unit_partitions && inputs\.unit_partitions != 'default'\) \|\| \(inputs\.browser_partitions && inputs\.browser_partitions != 'default'\)\) && '1' \|\| '' \}\}/);
  const block = workflow.split('\n  test:\n')[1].split('\n  test-e2e:\n')[0];
  assert.match(block, /timeout-minutes: 90/); assert.match(block, /timeout-minutes: 70/);
  assert.match(block, /inputs.performance.*== 'true' &&.*matrix.partition.*== '1'/);
  assert.match(block, /SECONDS \+ 510 >= 4200/);
  assert.match(block, /timeout --signal=TERM --kill-after=5s 475s node \.docker\/timing-comparison.mjs/);
  assert.ok(block.indexOf('make test IMAGE_TEST_RUN=') < block.indexOf('node .docker/timing-comparison.mjs'));
  assert.match(block, /else\n            make test TEST_ARGS="\$args"/);
  assert.match(block, /unit-test-results\/timing-comparison/); assert.match(block, /^\s*retention-days: [1-3]$/m);
  assert.match(workflow, /permissions:\n  contents: read/);
  const makefile = await readFile('Makefile', 'utf8');
  const e2e = makefile.split('\ntest-e2e:')[1].split('\n.PHONY: shell')[0];
  assert.match(e2e, /if \[ "\$\$\{PERF_TIMING:-\}" = 1 \]; then timing_env="-e PERF_TIMING=1"; fi/);
  assert.match(e2e, /-e "COVERAGE_CONTEXT=\$\$\{COVERAGE_CONTEXT:-\}" \$\$timing_env/);
});
