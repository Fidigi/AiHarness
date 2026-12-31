import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const runner = path.join(import.meta.dirname, 'run-unit.sh');
async function probe(options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-unit-export-'));
  try {
    const bin = path.join(root, 'bin'), log = path.join(root, 'docker.jsonl');
    const output = options.merge ? path.join(root, 'merged') : options.partial ? path.join(root, 'unit-test-results', 'fixture') : options.coverage ? path.join(root, 'unit-test-results', 'coverage-fixture')
      : options.parity ? path.join(root, 'unit-test-results', 'parity-fixture') : path.join(root, 'results');
    await mkdir(bin);
    if (options.parity || options.plantuml || options.coverage || options.partial || options.merge) {
      await mkdir(path.join(root, '.docker'));
      for (const file of ['run-unit.sh', 'test-accounting.mjs', 'unit-inventory.mjs', 'coverage-tree.sh', 'run-coverage-merge.sh', 'prepare-plantuml.sh', 'install-plantuml.mjs', 'plantuml.sha256']) {
        await copyFile(new URL(file, import.meta.url), path.join(root, '.docker', file));
      }
      await copyFile(new URL('../Makefile', import.meta.url), path.join(root, 'Makefile'));
      await copyFile('/usr/local/share/ai-harness/plantuml.jar', path.join(root, 'reference.jar'));
      if (options.parity || options.coverage || options.partial || options.merge || options.cache) {
        await mkdir(path.join(root, 'build-inputs'));
        const jar = path.join(root, 'build-inputs', 'plantuml.jar');
        if (options.cache === 'symlink') await symlink(path.join(root, 'reference.jar'), jar);
        else if (options.cache === 'bad') await writeFile(jar, 'synthetic corrupt cache');
        else await copyFile(path.join(root, 'reference.jar'), jar);
      }
    }
    if (options.merge) {
      await mkdir(path.join(root, 'inputs'));
      if (['4', '6', '8'].includes(options.width)) {
        for (let i = 1; i <= Number(options.width); i++) {
          const slot = path.join(root, 'inputs', `unit-results-partition-${i}-attempt-1`, '123');
          await mkdir(path.join(slot, 'coverage'), { recursive: true });
          for (const f of ['container.json', 'export.json', 'outcomes.json', 'vitest.json', 'coverage/shard.json', 'coverage/blob.json']) {
            await writeFile(path.join(slot, f), JSON.stringify({ synthetic: f }));
          }
        }
      }
    }
    await writeFile(path.join(bin, 'docker'), `#!/usr/bin/env node
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, linkSync, truncateSync } from 'node:fs';
const args = process.argv.slice(2), [command] = args;
appendFileSync(process.env.PROBE_LOG, JSON.stringify(args) + '\\n');
switch (command) {
  case 'build': break;
  case 'run': process.exit(Number(process.env.TEST_EXIT || 0)); break;
  case 'create': process.exit(Number(process.env.CREATE_EXIT || 0)); break;
  case 'start': process.exit(Number(process.env.TEST_EXIT || 0)); break;
  case 'inspect':
    process.stdout.write(JSON.stringify({ imageId: 'sha256:synthetic', status: 'exited', exitCode: Number(process.env.TEST_EXIT || 0), oomKilled: false })); break;
  case 'cp': {
    if (args.at(-1).endsWith(':/app/coverage-input')) break;
    if (process.env.PREPARE) {
      if (args[1].includes(':/usr/local/share/')) writeFileSync(args.at(-1), process.env.BAD_JAR ? 'synthetic corrupt export' : readFileSync(process.env.JAR_FILE));
      break;
    }
    if (args[1].endsWith('/coverage')) {
      const directory = args.at(-1), mode = process.env.COVERAGE_MODE;
      if (mode === 'missing') process.exit(1);
      if (mode === 'rootlink') { symlinkSync('/nonexistent/synthetic-coverage', directory); break; }
      mkdirSync(directory);
      if (mode === 'blob') {
        writeFileSync(directory + '/blob.json', 'synthetic blob');
        writeFileSync(directory + '/shard.json', '{}');
        break;
      }
      if (mode === 'merge') for (const name of ['coverage-summary.json', 'lcov.info', 'summary.md', 'merge.json']) writeFileSync(directory + '/' + name, '{}');
      writeFileSync(directory + '/coverage-final.json', '{"synthetic":true}');
      if (mode !== 'partial') writeFileSync(directory + '/index.html', '<html>synthetic coverage</html>');
      if (mode === 'symlink') symlinkSync('/nonexistent/synthetic-coverage', directory + '/linked');
      if (mode === 'hardlink') linkSync(directory + '/coverage-final.json', directory + '/linked');
      if (mode === 'oversized') truncateSync(directory + '/coverage-final.json', 67108865);
      if (mode === 'deep') mkdirSync(directory + '/deep'.repeat(25), { recursive: true });
      if (mode === 'entries') for (let i = 0; i < 10001; i++) writeFileSync(directory + '/entry-' + i, '');
      if (mode === 'total') for (let i = 0; i < 4; i++) { const file = directory + '/large-' + i; writeFileSync(file, ''); truncateSync(file, 67108864); }
      if (mode === 'copyfail') process.exit(1);
      break;
    }
    const file = args.at(-1), name = args[1].split('/').at(-1);
    const mode = name === 'outcomes.json' ? process.env.OUTCOMES_MODE : name === 'progress.jsonl' ? process.env.PROGRESS_MODE : process.env.REPORT_MODE;
    const attempt = { invocationId: 'synthetic-fixture', contextValid: true, context: null };
    const test = { file: '/app/a.test.ts', id: 'one', name: 'one', mode: 'run', state: process.env.PENDING ? 'pending' : 'passed',
      nativeDiagnostic: { durationMs: 1, startTime: 1, retryCount: 0, repeatCount: 0 } };
    const values = {
      'vitest.json': { success: true, numTotalTests: mode === 'inconsistent' ? 2 : 1,
        testResults: [{ name: test.file, assertionResults: [{ ancestorTitles: [], title: test.name, status: test.state }] }] },
      'outcomes.json': { version: 1, attempt, unhandledErrors: 0, cases: [test], modules: [{ file: test.file, state: 'passed', errors: 0,
        nativeDiagnostic: { environmentSetupDuration: 0, prepareDuration: 0, collectDuration: 0, setupDuration: 0, duration: 1 } }] },
    };
    const progress = [{ version: 1, kind: 'plan', attempt, files: [test.file] },
      { kind: 'collected', file: test.file, cases: [test] }, { kind: 'run-end-observed', unhandledErrors: 0 }];
    if (mode === 'missing') process.exit(1);
    if (mode === 'symlink') symlinkSync('/nonexistent/synthetic-credential-store', file);
    else { writeFileSync(file, name === 'progress.jsonl' ? progress.map(value => JSON.stringify(value)).join('\\n') + '\\n' : JSON.stringify(values[name])); if (mode === 'oversized') truncateSync(file, 67108865); }
    break;
  }
  case 'rm': break;
  default: process.exit(2);
}
`, { mode: 0o755 });
    // The executable mock is ESM without relying on the fixture directory's package type.
    await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    if (options.existing) { await mkdir(output); await writeFile(path.join(output, 'prior'), 'unchanged'); }
    const command = options.parity || options.plantuml || options.coverage || options.partial || options.merge ? 'make' : 'bash';
    const args = options.partial ? ['test', 'IMAGE_TEST_RUN=synthetic-image', 'CONTAINER_PREFIX=synthetic', 'RUN_ID=fixture',
      `TEST_ARGS=--shard=${options.shard ?? '1/4'} --coverage --config=vitest.coverage-ci.config.ts`]
      : options.merge ? ['test-coverage-merge', 'IMAGE_TEST_RUN=synthetic-image', 'CONTAINER_PREFIX=synthetic', 'RUN_ID=fixture', 'COVERAGE_INPUT=inputs', 'COVERAGE_OUTPUT=merged']
      : options.coverage ? ['test-coverage', 'IMAGE_TEST_RUN=synthetic-image', 'CONTAINER_PREFIX=synthetic', 'RUN_ID=fixture']
      : options.plantuml ? [options.build ? 'build-test' : 'prepare-plantuml'] : options.parity
      ? ['test-parity', 'IMAGE_TEST_RUN=synthetic-image', 'CONTAINER_PREFIX=synthetic', 'RUN_ID=fixture']
      : [runner, 'synthetic-image', 'synthetic-container', output, '--shard=3/4', 'path with spaces.test.ts'];
    const run = () => execute(command, args, { cwd: root,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PROBE_LOG: log,
        CREATE_EXIT: String(options.createExit ?? 0), TEST_EXIT: String(options.exit ?? 0), REPORT_MODE: options.report ?? 'present',
        OUTCOMES_MODE: options.outcomes ?? options.report ?? 'present', PROGRESS_MODE: options.progress ?? options.report ?? 'present', PENDING: options.pending ? '1' : '', COVERAGE_MODE: options.coverageReport ?? (options.partial ? 'blob' : options.merge ? 'merge' : 'present'),
        COVERAGE_CONTEXT: 'a'.repeat(40) + ':123:1', PERF_TIMING: options.timing === true ? '1' : options.timing || '',
        CI_PHASE_TIMING: options.phaseTiming ? '1' : '',
        CI_WEIGHTED_UNITS: options.weighted ?? '', CI_UNIT_PARTITIONS: options.width ?? '',
        PREPARE: options.plantuml ? '1' : '', JAR_FILE: path.join(root, 'reference.jar'), BAD_JAR: options.badExport ? '1' : '',
        PLANTUML_OFFLINE: options.offline || options.parity || options.coverage || options.partial || options.merge ? '1' : '0' },
    }).then(value => ({ ...value, code: 0 }), error => ({ code: error.code, stderr: error.stderr }));
    const result = await run();
    if (options.twice && result.code === 0) assert.equal((await run()).code, 0);
    const read = name => readFile(path.join(output, name), 'utf8');
    const calls = await readFile(log, 'utf8').then(text => text.trim().split('\n').map(JSON.parse), () => []);
    return { ...result, calls,
      jar: await readFile(path.join(root, 'build-inputs', 'plantuml.jar')).catch(() => undefined),
      receipt: await read('export.json').then(JSON.parse, () => undefined),
      container: await read('container.json').then(JSON.parse, () => undefined),
      report: await read('vitest.json').catch(() => undefined),
      outcomes: await read('outcomes.json').catch(() => undefined),
      accounting: await read('accounting.json').then(JSON.parse, () => undefined),
      transport: await read('transport.jsonl').then(value => value.trim().split('\n').map(JSON.parse), () => undefined),
      coverageJson: await read('coverage/coverage-final.json').catch(() => undefined),
      coverageIndex: await read('coverage/index.html').catch(() => undefined),
      prior: await read('prior').catch(() => undefined) };
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('opt-in monotonic transport spans keep native authority while default profiles remain uninstrumented', async () => {
  const { transportSpans } = await import('./timing-comparison.mjs');
  for (const timing of [undefined, '0', 'true']) {
    const result = await probe({ timing });
    assert.equal(result.transport, undefined);
    assert.ok(!result.calls.find(args => args[0] === 'create').some(arg => arg.startsWith('PERF_TIMING=')));
  }
  const ordinary = await probe({ phaseTiming: true, exit: 37 });
  assert.equal(ordinary.code, 37); assert.equal(ordinary.receipt.runnerExitCode, 37);
  assert.equal(transportSpans(ordinary.transport).length, 6);
  assert.ok(!ordinary.calls.find(args => args[0] === 'create').some(arg => /^(?:CI_PHASE_TIMING|PERF_TIMING)=/.test(arg)));
  for (const exit of [0, 37]) {
    const result = await probe({ timing: true, exit });
    assert.equal(result.code, exit); assert.equal(result.receipt.runnerExitCode, exit);
    assert.equal(result.receipt.exportFailed, false); assert.equal(transportSpans(result.transport).length, 6);
    const create = result.calls.find(args => args[0] === 'create');
    assert.ok(create.includes('ai-harness.timing=synthetic-container'));
    assert.equal(create.filter(arg => arg === 'PERF_TIMING=1').length, 1);
    assert.equal(create[create.indexOf('PERF_TIMING=1') - 1], '-e');
    assert.ok(!create.some(arg => arg.startsWith('PROBE_LOG=') || arg.startsWith('PATH=') || arg.startsWith('REPORT_MODE=')));
  }
});

test('opt-in partial coverage keeps its blob/context and native exits without pretending HTML exists', async () => {
  for (const exit of [0, 1, 137]) {
    const result = await probe({ partial: true, exit });
    assert.equal(result.code, exit === 0 ? 0 : 2);
    assert.equal(result.receipt.runnerExitCode, exit);
    assert.equal(result.receipt.coverage, 'partial');
    assert.equal(result.receipt.exportFailed, false);
    assert.equal(result.coverageIndex, undefined);
    const create = result.calls.find(args => args[0] === 'create');
    assert.ok(create.includes('COVERAGE_CONTEXT=' + 'a'.repeat(40) + ':123:1'));
    assert.ok(create.includes('--reporter=/app/.docker/coverage-shard.mjs'));
    assert.ok(create.includes('--coverage.reportsDirectory=/app/test-results/unit/coverage'));
  }
  const missing = await probe({ partial: true, coverageReport: 'missing' });
  assert.equal(missing.code, 2); assert.equal(missing.receipt.exportFailed, true);
});

test('weighted unit routing is explicit and forwarded only to partial coverage and its merge', async () => {
  for (const options of [{ partial: true }, { merge: true }]) {
    for (const weighted of ['', '1']) {
      const result = await probe({ ...options, weighted });
      assert.equal(result.code, 0);
      assert.deepEqual(result.calls.find(args => args[0] === 'create').filter(arg => arg.startsWith('CI_WEIGHTED_UNITS=')),
        weighted ? ['CI_WEIGHTED_UNITS=1'] : []);
    }
  }
  for (const options of [{ weighted: '1' }, { partial: true, weighted: 'true' }, { merge: true, weighted: 'true' }]) {
    const result = await probe(options);
    assert.notEqual(result.code, 0);
    assert.ok(!result.calls.some(args => args[0] === 'create'));
  }
});

test('a stock-width comparison forwards one matching partition count or refuses before a container starts', async () => {
  for (const width of ['4', '6', '8']) {
    for (const options of [{ partial: true, shard: `${width}/${width}` }, { merge: true }]) {
      const result = await probe({ ...options, width });
      assert.equal(result.code, 0);
      assert.ok(result.calls.find(args => args[0] === 'create').includes(`CI_UNIT_PARTITIONS=${width}`));
    }
  }
  for (const options of [{ partial: true, shard: '1/4', width: '6' }, { partial: true, shard: '7/6', width: '6' },
    { width: '8' }, { merge: true, width: '7' }, { partial: true, width: '4', weighted: '1' }, { merge: true, width: '8', weighted: '1' }]) {
    const result = await probe(options);
    assert.notEqual(result.code, 0);
    assert.ok(!result.calls.some(args => args[0] === 'create'));
  }
});

test('Make coverage merge exports before deletion and keeps simulated nonzero dispositions', async () => {
  const phases = ['input-validation', 'create', 'input-copy', 'runner', 'inspect', 'report-copy', 'report-validation', 'retirement'];
  const checkTiming = (result, expected) => {
    assert.deepEqual(result.transport?.map(({ phase, event }) => `${phase}:${event}`),
      expected.flatMap(phase => [`${phase}:start`, `${phase}:end`]));
    assert.ok(result.transport.every((row, i) => Number.isFinite(row.uptimeSeconds)
      && (!i || row.uptimeSeconds >= result.transport[i - 1].uptimeSeconds)));
  };
  for (const [exit, timing] of [[0, undefined], [0, true], [1, true], [137, true]]) {
    const result = await probe({ merge: true, exit, timing });
    assert.equal(result.code, exit === 0 ? 0 : 2);
    assert.equal(result.receipt.kind, 'coverage-merge-replay');
    assert.equal(result.receipt.runnerExitCode, exit);
    assert.equal(result.receipt.coverage, 'copied');
    assert.equal(result.receipt.exportFailed, false);
    const create = result.calls.find(args => args[0] === 'create');
    assert.ok(create.includes('.docker/coverage-ci.mjs'));
    assert.ok(!create.includes('npm') && !create.some(arg => arg.startsWith('PERF_TIMING=')));
    if (timing) checkTiming(result, phases);
    else assert.equal(result.transport, undefined);
    assert.ok(result.calls.findIndex(args => args[0] === 'cp' && args[1].endsWith('/coverage')) < result.calls.findIndex(args => args[0] === 'rm'));
  }
  const unsafe = await probe({ merge: true, coverageReport: 'symlink', timing: 'true' });
  assert.equal(unsafe.code, 2); assert.equal(unsafe.receipt.coverage, 'rejected');
  assert.equal(unsafe.transport, undefined);
  const missing = await probe({ merge: true, coverageReport: 'missing', exit: 137, timing: true });
  assert.equal(missing.receipt.runnerExitCode, 137); assert.equal(missing.receipt.exportFailed, true);
  checkTiming(missing, phases.filter(phase => phase !== 'report-validation'));
});

test('success retains JSON, selected container identity and exact unchanged test arguments', async () => {
  const result = await probe();
  assert.equal(result.code, 0);
  assert.deepEqual(result.receipt, { runnerExitCode: 0, finalExitCode: 0, report: 'copied', outcomes: 'copied', progress: 'copied', accounting: 'copied', accountingFailed: false, exportFailed: false });
  assert.ok(result.outcomes);
  assert.equal(result.container.imageId, 'sha256:synthetic');
  const create = result.calls.find(args => args[0] === 'create');
  assert.deepEqual(create.slice(create.indexOf('npm')), ['npm', 'test', '--', '--shard=3/4', 'path with spaces.test.ts', '--reporter=default', '--reporter=json', '--reporter=/app/.docker/unit-outcomes.mjs', '--outputFile.json=/app/test-results/unit/vitest.json']);
  assert.ok(!create.includes('--rm')); assert.ok(create.includes('--init'));
  assert.ok(result.calls.findIndex(args => args[0] === 'cp') < result.calls.findIndex(args => args[0] === 'rm'));
  assert.doesNotMatch(result.calls.find(args => args[0] === 'inspect')[2], /\.Env|\.Args|\.Config/);
});

test('Make parity retains its full scope and exports simulated success/failure before removal', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.scripts.test, 'vitest run');
  assert.equal(manifest.scripts['test:parity'], 'vitest run tests/functional-parity');
  for (const exit of [0, 1]) {
    const result = await probe({ parity: true, exit });
    assert.equal(result.code, exit === 0 ? 0 : 2);
    assert.equal(result.receipt?.runnerExitCode, exit);
    assert.equal(result.receipt.report, 'copied');
    const create = result.calls.find(args => args[0] === 'create');
    assert.deepEqual(create.slice(create.indexOf('npm')), ['npm', 'test', '--', 'tests/functional-parity',
      '--reporter=default', '--reporter=json', '--reporter=/app/.docker/unit-outcomes.mjs', '--outputFile.json=/app/test-results/unit/vitest.json']);
    assert.ok(create.includes('synthetic-parity-fixture'));
    assert.ok(result.calls.findIndex(args => args[0] === 'cp') < result.calls.findIndex(args => args[0] === 'rm'));
    assert.ok(!result.calls.some(args => args[0] === 'run'));
  }
});

test('ordinary failure still exports its report and preserves the failing exit', async () => {
  const result = await probe({ exit: 1 });
  assert.equal(result.code, 1); assert.equal(result.receipt.runnerExitCode, 1);
  assert.equal(result.receipt.report, 'copied'); assert.ok(result.report);
});

test('missing report after a simulated137 disposition never invents results or erases that exit', async () => {
  const result = await probe({ exit: 137, report: 'missing' });
  assert.equal(result.code, 137);
  assert.deepEqual(result.receipt, { runnerExitCode: 137, finalExitCode: 137, report: 'unavailable', outcomes: 'unavailable', progress: 'unavailable', accounting: 'copied', accountingFailed: true, exportFailed: true });
  assert.equal(result.report, undefined); assert.equal(result.container.exitCode, 137);
});

test('missing, linked, oversized, pending or inconsistent reports fail an otherwise successful export', async () => {
  for (const options of [{ pending: true }, { report: 'inconsistent' }]) {
    const result = await probe(options);
    assert.equal(result.code, 1); assert.equal(result.receipt.runnerExitCode, 0);
    assert.equal(result.receipt.accountingFailed, true); assert.equal(result.accounting.complete, false);
    assert.equal(result.receipt.finalExitCode, 1);
  }
  for (const report of ['missing', 'symlink', 'oversized']) {
    const result = await probe({ report });
    assert.equal(result.code, 1); assert.equal(result.receipt.runnerExitCode, 0);
    assert.equal(result.receipt.exportFailed, true); assert.equal(result.report, undefined);
    const sidecar = await probe({ outcomes: report });
    assert.equal(sidecar.code, 1); assert.equal(sidecar.receipt.runnerExitCode, 0);
    assert.equal(sidecar.receipt.report, 'copied'); assert.ok(sidecar.report);
    assert.equal(sidecar.receipt.exportFailed, true); assert.equal(sidecar.outcomes, undefined);
    const progress = await probe({ progress: report });
    assert.equal(progress.code, 1); assert.equal(progress.receipt.progress === 'copied', false);
  }
});

test('failed creation preserves setup status and never removes a pre-existing container', async () => {
  const result = await probe({ createExit: 125 });
  assert.equal(result.code, 125); assert.equal(result.receipt.runnerExitCode, 125);
  assert.deepEqual(result.calls.map(args => args[0]), ['create']);
});

test('existing output is refused without deleting prior evidence or invoking Docker', async () => {
  const result = await probe({ existing: true });
  assert.notEqual(result.code, 0); assert.equal(result.prior, 'unchanged'); assert.deepEqual(result.calls, []);
});

test('CI retains available per-attempt artifacts after failed unit jobs with read-only permissions', async () => {
  const workflow = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const unit = workflow.slice(workflow.indexOf('  test:'), workflow.indexOf('  test-e2e:'));
  assert.match(unit, /fail-fast: false/);
  assert.match(unit, /--shard=\$\{\{ matrix.partition \}\}\/\$\{\{ needs\.plantuml\.outputs\.unit_count \}\}/);
  assert.match(unit, /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(unit, /unit-results-partition-.*github.run_attempt/);
  assert.match(unit, /path: unit-test-results\//);
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.doesNotMatch(workflow, /pull_request_target|contents: write/);
});

test('Make coverage retains full scope and generated reports after success or failure', async () => {
  for (const exit of [0, 1]) {
    const result = await probe({ coverage: true, exit });
    assert.equal(result.code, exit === 0 ? 0 : 2);
    assert.equal(result.receipt?.runnerExitCode, exit);
    assert.equal(result.receipt.coverage, 'copied');
    assert.equal(result.receipt.exportFailed, false);
    assert.equal(result.coverageJson, '{"synthetic":true}');
    assert.equal(result.coverageIndex, '<html>synthetic coverage</html>');
    const create = result.calls.find(args => args[0] === 'create');
    assert.deepEqual(create.slice(create.indexOf('npm')), ['npm', 'test', '--', '--coverage', '--reporter=default', '--reporter=json',
      '--reporter=/app/.docker/unit-outcomes.mjs', '--outputFile.json=/app/test-results/unit/vitest.json',
      '--coverage.reportsDirectory=/app/test-results/unit/coverage']);
    assert.ok(!result.calls.some(args => args[0] === 'run'));
    assert.ok(result.calls.findIndex(a => a[0] === 'cp' && a[1].endsWith('/coverage')) < result.calls.findIndex(a => a[0] === 'rm'));
  }
});

test('missing or incomplete coverage fails nominal success while retaining safe partial bytes', async () => {
  for (const [coverageReport, expected] of [['missing', 'unavailable'], ['partial', 'incomplete'], ['copyfail', 'incomplete']]) {
    const result = await probe({ coverage: true, coverageReport });
    assert.equal(result.code, 2); assert.equal(result.receipt.runnerExitCode, 0);
    assert.equal(result.receipt.coverage, expected); assert.equal(result.receipt.exportFailed, true);
    assert.equal(result.coverageJson, coverageReport === 'missing' ? undefined : '{"synthetic":true}');
    assert.equal(result.coverageIndex, coverageReport === 'copyfail' ? '<html>synthetic coverage</html>' : undefined);
  }
});

test('coverage rejects unsafe roots,links,oversized,deep,large or excessive trees without retaining them', async () => {
  for (const coverageReport of ['rootlink', 'symlink', 'hardlink', 'oversized', 'deep', 'entries', 'total']) {
    const result = await probe({ coverage: true, coverageReport });
    assert.equal(result.code, 2); assert.equal(result.receipt.runnerExitCode, 0);
    assert.equal(result.receipt.coverage, 'rejected'); assert.equal(result.receipt.exportFailed, true);
    assert.equal(result.coverageJson, undefined); assert.equal(result.coverageIndex, undefined);
  }
});

test('coverage absence never replaces the original simulated native failure', async () => {
  for (const exit of [1, 137]) {
    const result = await probe({ coverage: true, coverageReport: 'missing', exit });
    assert.equal(result.code, 2); assert.equal(result.receipt.runnerExitCode, exit);
    assert.equal(result.container.exitCode, exit); assert.equal(result.receipt.coverage, 'unavailable');
    assert.equal(result.receipt.exportFailed, true); assert.equal(result.coverageJson, undefined);
  }
});

test('verified PlantUML cache builds without an acquisition container', async () => {
  const result = await probe({ plantuml: true, cache: 'valid', offline: true, build: true });
  assert.equal(result.code, 0); assert.ok(result.jar);
  assert.deepEqual(result.calls.map(args => args[0]), ['build']);
});

test('missing offline,corrupt or linked PlantUML inputs fail closed without Docker or fallback', async () => {
  for (const options of [{ offline: true }, { cache: 'bad' }, { cache: 'symlink' }]) {
    const result = await probe({ plantuml: true, ...options });
    assert.equal(result.code, 2); assert.deepEqual(result.calls, []);
    if (options.cache === 'bad') assert.equal(result.jar.toString(), 'synthetic corrupt cache');
  }
});

test('one PlantUML acquisition exports verified bytes before removal and the next preparation reuses them', async () => {
  const result = await probe({ plantuml: true, twice: true });
  assert.equal(result.code, 0); assert.ok(result.jar);
  assert.equal(result.calls.filter(a => a[0] === 'create').length, 1);
  assert.equal(result.calls.filter(a => a[0] === 'start').length, 1);
  assert.ok(result.calls.findIndex(a => a[0] === 'cp' && a[1].includes(':/usr/local/share/')) < result.calls.findIndex(a => a[0] === 'rm'));
  assert.ok(!result.calls.some(a => a[0] === 'run'));
});

test('failed PlantUML acquisition or corrupt export publishes no input and never retries', async () => {
  for (const options of [{ exit: 23 }, { badExport: true }]) {
    const result = await probe({ plantuml: true, ...options });
    assert.equal(result.code, 2); assert.equal(result.jar, undefined);
    assert.equal(result.calls.filter(a => a[0] === 'start').length, 1);
    assert.equal(result.calls.filter(a => a[0] === 'rm').length, 1);
    if (options.exit) assert.match(result.stderr, /acquisition exit=23/);
  }
});

test('CI acquires one pinned PlantUML input and every image consumer is offline', async () => {
  const workflow = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(workflow, /env:\n  PLANTUML_OFFLINE: '1'/, 'CI consumers must prohibit network fallback.');
  const prepare = workflow.slice(workflow.indexOf('  plantuml:'), workflow.indexOf('  typecheck:'));
  assert.equal((prepare.match(/make prepare-plantuml/g) ?? []).length, 1);
  assert.match(prepare, /hashFiles\('\.docker\/plantuml.sha256'\)/);
  assert.doesNotMatch(prepare, /restore-keys|retry|sleep|curl|wget/);
  assert.match(prepare, /PLANTUML_OFFLINE: '0'/);
  assert.match(prepare, /path: build-inputs\/plantuml.jar/);
  for (const job of ['typecheck', 'test', 'test-e2e', 'build-prod', 'repro-image']) {
    const body = workflow.slice(workflow.indexOf(`  ${job}:`)).split(/\n  [a-z][a-z-]+:/)[0];
    assert.match(body, /needs: plantuml/);
    assert.match(body, /uses: actions\/download-artifact@v6/);
    assert.match(body, /name: plantuml-input-attempt-\$\{\{ github.run_attempt \}\}/);
    assert.match(body, /path: build-inputs\//);
  }
  assert.match(workflow, /needs.plantuml.result == 'success'/);
  assert.match(workflow, /permissions:\n  contents: read/);
  for (const file of ['test', 'prod']) {
    const dockerfile = await readFile(new URL(`Dockerfile.${file}`, import.meta.url), 'utf8');
    assert.match(dockerfile, /COPY build-inputs\/plantuml.jar \/tmp\/plantuml.jar/);
    assert.match(dockerfile, /node \/tmp\/install-plantuml.mjs --staged/);
  }
});
