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
    const output = options.parity ? path.join(root, 'unit-test-results', 'parity-fixture') : path.join(root, 'results');
    await mkdir(bin);
    if (options.parity || options.plantuml) {
      await mkdir(path.join(root, '.docker'));
      for (const file of ['run-unit.sh', 'prepare-plantuml.sh', 'install-plantuml.mjs', 'plantuml.sha256']) {
        await copyFile(new URL(file, import.meta.url), path.join(root, '.docker', file));
      }
      await copyFile(new URL('../Makefile', import.meta.url), path.join(root, 'Makefile'));
      await copyFile('/usr/local/share/ai-harness/plantuml.jar', path.join(root, 'reference.jar'));
      if (options.parity || options.cache) {
        await mkdir(path.join(root, 'build-inputs'));
        const jar = path.join(root, 'build-inputs', 'plantuml.jar');
        if (options.cache === 'symlink') await symlink(path.join(root, 'reference.jar'), jar);
        else if (options.cache === 'bad') await writeFile(jar, 'synthetic corrupt cache');
        else await copyFile(path.join(root, 'reference.jar'), jar);
      }
    }
    await writeFile(path.join(bin, 'docker'), `#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync, symlinkSync, truncateSync } from 'node:fs';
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
    if (process.env.PREPARE) {
      if (args[1].includes(':/usr/local/share/')) writeFileSync(args.at(-1), process.env.BAD_JAR ? 'synthetic corrupt export' : readFileSync(process.env.JAR_FILE));
      break;
    }
    const file = args.at(-1), mode = args[1].endsWith('/outcomes.json') ? process.env.OUTCOMES_MODE : process.env.REPORT_MODE;
    if (mode === 'missing') process.exit(1);
    if (mode === 'symlink') symlinkSync('/nonexistent/synthetic-credential-store', file);
    else { writeFileSync(file, '{"numTotalTests":1}'); if (mode === 'oversized') truncateSync(file, 67108865); }
    break;
  }
  case 'rm': break;
  default: process.exit(2);
}
`, { mode: 0o755 });
    // The executable mock is ESM without relying on the fixture directory's package type.
    await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    if (options.existing) { await mkdir(output); await writeFile(path.join(output, 'prior'), 'unchanged'); }
    const command = options.parity || options.plantuml ? 'make' : 'bash';
    const args = options.plantuml ? [options.build ? 'build-test' : 'prepare-plantuml'] : options.parity
      ? ['test-parity', 'IMAGE_TEST_RUN=synthetic-image', 'CONTAINER_PREFIX=synthetic', 'RUN_ID=fixture']
      : [runner, 'synthetic-image', 'synthetic-container', output, '--shard=3/4', 'path with spaces.test.ts'];
    const run = () => execute(command, args, { cwd: root,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PROBE_LOG: log,
        CREATE_EXIT: String(options.createExit ?? 0), TEST_EXIT: String(options.exit ?? 0), REPORT_MODE: options.report ?? 'present',
        OUTCOMES_MODE: options.outcomes ?? options.report ?? 'present',
        PREPARE: options.plantuml ? '1' : '', JAR_FILE: path.join(root, 'reference.jar'), BAD_JAR: options.badExport ? '1' : '',
        PLANTUML_OFFLINE: options.offline || options.parity ? '1' : '0' },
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
      prior: await read('prior').catch(() => undefined) };
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('success retains JSON, selected container identity and exact unchanged test arguments', async () => {
  const result = await probe();
  assert.equal(result.code, 0);
  assert.deepEqual(result.receipt, { runnerExitCode: 0, report: 'copied', outcomes: 'copied', exportFailed: false });
  assert.ok(result.outcomes);
  assert.equal(result.container.imageId, 'sha256:synthetic');
  const create = result.calls.find(args => args[0] === 'create');
  assert.deepEqual(create.slice(create.indexOf('npm')), ['npm', 'test', '--', '--shard=3/4', 'path with spaces.test.ts', '--reporter=default', '--reporter=json', '--reporter=/app/.docker/unit-outcomes.mjs', '--outputFile.json=/app/test-results/unit/vitest.json']);
  assert.ok(!create.includes('--rm'));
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
  assert.deepEqual(result.receipt, { runnerExitCode: 137, report: 'unavailable', outcomes: 'unavailable', exportFailed: true });
  assert.equal(result.report, undefined); assert.equal(result.container.exitCode, 137);
});

test('missing, linked or oversized reports fail an otherwise successful export', async () => {
  for (const report of ['missing', 'symlink', 'oversized']) {
    const result = await probe({ report });
    assert.equal(result.code, 1); assert.equal(result.receipt.runnerExitCode, 0);
    assert.equal(result.receipt.exportFailed, true); assert.equal(result.report, undefined);
    const sidecar = await probe({ outcomes: report });
    assert.equal(sidecar.code, 1); assert.equal(sidecar.receipt.runnerExitCode, 0);
    assert.equal(sidecar.receipt.report, 'copied'); assert.ok(sidecar.report);
    assert.equal(sidecar.receipt.exportFailed, true); assert.equal(sidecar.outcomes, undefined);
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
  assert.match(unit, /--shard=\$\{\{ matrix.partition \}\}\/4/);
  assert.match(unit, /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(unit, /unit-results-partition-.*github.run_attempt/);
  assert.match(unit, /path: unit-test-results\//);
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.doesNotMatch(workflow, /pull_request_target|contents: write/);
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
