import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { dedicatedSpecs, suites, ciPartitions, ciBrowserPilotPartitions, runE2e } from './e2e-suites.mjs';

function recorder(fail = () => 0) {
  const calls = [];
  return { calls, run: async (command, args, env) => {
    const call = { command, args, env }; calls.push(call); return fail(call);
  } };
}

test('container E2E entry point and preparation inputs survive the Docker build context', async () => {
  const packageJson = JSON.parse(await readFile('package.json', 'utf8'));
  assert.equal(packageJson.scripts['test:e2e'], 'node .docker/e2e-suites.mjs');
  for (const file of [
    '.docker/e2e-suites.mjs', '.docker/e2e-suites.d.mts', '.docker/run-e2e.mjs',
    '.docker/e2e-artifacts.mjs', '.docker/e2e-artifacts.test.mjs',
    '.docker/baseline-artifacts.mjs', '.docker/test-fonts.test.mjs', '.docker/test-fonts.conf',
    'playwright.config.ts', 'e2e/fixtures/ci-case-progress.ts', 'demo/tests/demo.test.mjs', 'demo/scripts/build.mjs',
    'demo/tsconfig.json', 'scripts/run-typescript.mjs', '.github/workflows/demo-pages.yml', '.github/workflows/ci.yml',
  ]) assert.ok((await readFile(file)).length > 0, `Missing container input: ${file}`);
});

test('every excluded development file belongs to a mandatory whole-file suite', async () => {
  const owners = new Set();
  for (const { config } of suites.filter(suite => suite.name !== 'standard')) {
    const source = await readFile(config, 'utf8');
    for (const file of dedicatedSpecs) if (source.includes(file)) owners.add(file);
    if (config === 'demo/playwright.config.ts' && source.includes("testMatch: 'demo*.spec.ts'")) owners.add('demo.spec.ts');
  }
  assert.match(await readFile('e2e/tool-progress.config.ts', 'utf8'), /npm run preview.*--port 3080/);
  const dockerfile = await readFile('.docker/Dockerfile.test', 'utf8');
  assert.match(dockerfile, /^FROM node:\d+\.\d+\.\d+-bookworm-slim@sha256:[a-f0-9]{64} AS base$/m);
  const snapshots = [...dockerfile.matchAll(/https:\/\/snapshot\.debian\.org\/archive\/(?:debian|debian-security)\/(\d{8}T\d{6}Z)\//g)];
  assert.equal(snapshots.length, 3);
  assert.equal(new Set(snapshots.map(([, date]) => date)).size, 1);
  assert.match(dockerfile, /APT::Update::Error-Mode=any update/);
  // The pane config inherits an explicitly cleared ignore list from workspace.
  assert.deepEqual([...owners].sort(), [...dedicatedSpecs].sort());
  for (const config of ['interaction-asset-load', 'tool-progress', 'settings-locale-asset-load',
    'workspace-asset-load', 'linked-modal-boundary']) {
    assert.match(await readFile(`e2e/${config}.config.ts`, 'utf8'), /testIgnore: \[\]/);
  }
});

test('default executes every owning configuration with zero retries, one worker and separate artifacts', async () => {
  const { calls, run } = recorder();
  const result = await runE2e([], run);
  assert.equal(result.status, 0);
  assert.deepEqual(result.results.map(result => result.name), suites.map(suite => suite.name));
  const browser = calls.filter(call => call.args.includes('node_modules/@playwright/test/cli.js'));
  assert.equal(browser.length, suites.length);
  for (const call of browser) {
    assert.deepEqual(call.args.slice(0, 3), ['--no-maglev', '--no-turbofan', 'node_modules/@playwright/test/cli.js']);
    assert.ok(call.args.includes('--workers=1')); assert.ok(call.args.includes('--retries=0'));
    assert.ok(call.args.some(arg => arg.startsWith('--output=test-results/')));
    assert.equal(call.env.AIH_E2E_CASE_PROGRESS, undefined);
  }
});

test('all owning configs retain active JSON and retry-zero failure traces', async () => {
  const previous = { CI: process.env.CI, DEMO_E2E: process.env.DEMO_E2E };
  process.env.CI = 'true';
  try {
    for (const file of ['../playwright.config.ts', '../demo/playwright.config.ts']) {
      const { default: config } = await import(file);
      assert.ok(config.reporter.some(([name]) => name === 'json'));
      assert.ok(config.reporter.some(([name]) => name === 'html'));
      assert.equal(config.use.trace, 'retain-on-failure');
      assert.equal(config.retries, 0);
    }
    for (const { config } of suites.filter(row => !['standard', 'demo'].includes(row.name))) {
      const source = await readFile(config, 'utf8');
      assert.match(source, /\.\.\.base/);
      assert.doesNotMatch(source, /\breporter\s*:|\btrace\s*:/);
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('failed suite remains a failure and does not erase sibling lifetimes', async () => {
  const { run } = recorder(call => call.args.includes('--config=e2e/interaction-queue.config.ts') ? 7 : 0);
  const result = await runE2e([], run);
  assert.equal(result.status, 7);
  assert.equal(result.results.length, suites.length);
  assert.equal(result.results.find(result => result.name === 'interactions').status, 7);
  assert.equal(result.results.at(-1).name, 'demo');
});

test('demo policy tests precede rebuilding the selected artifact base', async () => {
  const { calls, run } = recorder(); await runE2e([], run);
  const policy = calls.findIndex(call => call.args.includes('demo/tests/demo.test.mjs'));
  const build = calls.findIndex(call => call.args.includes('demo/scripts/build.mjs'));
  const browser = calls.findIndex(call => call.args.includes('--config=demo/playwright.config.ts'));
  assert.ok(policy > 0 && build > policy && browser > build);
  assert.equal(calls[build].env.DEMO_BASE, process.env.DEMO_BASE ?? '/AiHarness/');
});

test('explicit focused configuration is not replaced by an unrelated suite', async () => {
  const { calls, run } = recorder();
  const result = await runE2e(['--config=e2e/tool-progress.config.ts', '--workers=4', '--retries=2'], run);
  assert.deepEqual(result.results, [{ name: 'focused', status: 0 }]);
  assert.deepEqual(calls.at(-1).args.slice(-2), ['--workers=1', '--retries=0']);
  assert.equal(calls.at(-1).args.filter(arg => arg.startsWith('--config=')).length, 1);
});

test('named whole-suite lanes retain their owner, preparation and exact files without filters', async () => {
  for (const { name, config } of suites) {
    const { calls, run } = recorder();
    const result = await runE2e([`--suite=${name}`], run);
    assert.deepEqual(result.results, [{ name, status: 0 }]);
    const browser = calls.filter(call => call.args.includes('node_modules/@playwright/test/cli.js'));
    assert.equal(browser.length, 1); assert.ok(browser[0].args.includes(`--config=${config}`));
    assert.ok(browser[0].args.includes(`--output=test-results/${name}`));
    if (name === 'demo') assert.ok(calls.some(call => call.args.includes('demo/scripts/build.mjs')));
  }
  for (const args of [['--suite=unknown'], ['--suite'], ['--suite=standard', '--suite=demo'],
    ['--suite=demo', '--all-suites'], ['--suite=standard', '--ci-partition=1/4'], ['--suite=standard', '--grep=one']]) {
    const { calls, run } = recorder(); await assert.rejects(runE2e(args, run), /suite|Whole-suite/); assert.equal(calls.length, 0);
  }
});

test('all-suite flags cannot replace each owning configuration with one filtered suite', async () => {
  const { calls, run } = recorder();
  await assert.rejects(runE2e(['--all-suites', '--config=e2e/tool-progress.config.ts'], run), /owning configurations/);
  assert.equal(calls.length, 0);
});

test('CI partitions shard standard exactly once and conserve each whole dedicated owner at both widths', async () => {
  assert.deepEqual(ciBrowserPilotPartitions.map(p => p.suites), [[], ['demo', 'title'], [], ['pane', 'locale'],
    ['linked', 'interactions', 'workspace'], ['progress']]);
  const dedicated = suites.filter(suite => suite.name !== 'standard').map(suite => suite.name).sort();
  for (const [partitions, width, standardWidth] of [[ciPartitions, 4, 4], [ciBrowserPilotPartitions, 6, 5]]) {
    assert.deepEqual(partitions.map(partition => partition.index), Array.from({ length: width }, (_, i) => i + 1));
    assert.deepEqual(partitions.flatMap(partition => partition.suites).sort(), dedicated);
    const seenArtifacts = new Set();
    for (const partition of partitions) {
      assert.equal(partition.total, width);
      const standardShard = partition.index <= standardWidth ? `${partition.index}/${standardWidth}` : undefined;
      const owners = [...(standardShard ? ['standard'] : []), ...partition.suites].sort();
      const { calls, run } = recorder();
      const result = await runE2e([`--ci-partition=${partition.index}/${width}`], run);
      assert.equal(result.status, 0);
      assert.deepEqual(result.partition, { index: partition.index, total: width });
      const browser = calls.filter(call => call.args.includes('node_modules/@playwright/test/cli.js'));
      assert.equal(browser.length, owners.length);
      assert.deepEqual(result.results.map(result => result.name).sort(), owners);
      for (const call of browser) {
        const standard = call.args.includes('--config=playwright.config.ts');
        assert.deepEqual(call.args.filter(arg => arg.startsWith('--shard=')), standard ? [`--shard=${standardShard}`] : []);
        assert.equal(call.env.AIH_E2E_CASE_PROGRESS, standard && partition.index === 1 ? '1' : undefined);
        assert.deepEqual(call.args.filter(arg => arg.startsWith('--workers=')), ['--workers=1']);
        assert.deepEqual(call.args.filter(arg => arg.startsWith('--retries=')), ['--retries=0']);
        assert.deepEqual(call.args.filter(arg => arg.startsWith('--update-snapshots=')), ['--update-snapshots=none']);
        const output = call.args.find(arg => arg.startsWith('--output='));
        assert.ok(output.startsWith(`--output=test-results/partition-${partition.index}/`));
        assert.ok(!seenArtifacts.has(output)); seenArtifacts.add(output);
        assert.equal(call.env.PLAYWRIGHT_HTML_OUTPUT_DIR,
          path.resolve(output.replace('--output=test-results/', 'playwright-report/')));
        assert.equal(call.env.PLAYWRIGHT_JSON_OUTPUT_NAME, path.resolve(`${output.slice('--output='.length)}/report.json`));
      }
      assert.deepEqual(result.results.filter(r => r.shard).map(r => [r.name, r.shard]), standardShard ? [['standard', standardShard]] : []);
    }
  }
});

test('CI failures keep remaining owning suites running, including preparation and shard failures', async () => {
  for (const failed of ['standard', 'progress', 'demo-preparation']) {
    const { calls, run } = recorder(call => {
      const matches = failed === 'demo-preparation' ? call.args.includes('demo/tests/demo.test.mjs')
        : call.args.includes(`--config=${failed === 'standard' ? 'playwright.config.ts' : 'e2e/tool-progress.config.ts'}`);
      return matches ? 7 : 0;
    });
    const result = await runE2e(['--ci-partition=4/4'], run);
    assert.equal(result.status, 7);
    assert.deepEqual(result.results.map(result => result.name), ['standard', 'progress', 'demo']);
    assert.equal(result.results.find(result => result.name === (failed === 'demo-preparation' ? 'demo' : failed)).status, 7);
    assert.ok(calls.some(call => call.args.includes('--config=e2e/tool-progress.config.ts')));
  }
});

test('CI selectors fail closed before building on malformed, duplicate or filtering arguments', async () => {
  for (const args of [
    ['--ci-partition'], ['--ci-partition=0/4'], ['--ci-partition=5/4'], ['--ci-partition=1/3'],
    ['--ci-partition=1/4', '--ci-partition=2/6'], ['--ci-partition=7/6'], ['--ci-partition=1/8'], ['--ci-partition=6/6', '--grep=only'],
    ...['--all-suites', '--shard=1/4', '--workers=4', '--retries=2', '--config=playwright.config.ts',
      '-g', '--grep=only', '--project=chromium', '--last-failed', '--pass-with-no-tests', 'e2e/live-server.spec.ts']
      .map(flag => ['--ci-partition=1/4', flag]),
  ]) {
    const { calls, run } = recorder();
    await assert.rejects(runE2e(args, run), /CI partitions|ci-partition/);
    assert.equal(calls.length, 0);
  }
});

test('CI discovery and reporter flags retain all ownership and demo preparation ordering', async () => {
  const { calls, run } = recorder();
  await runE2e(['--ci-partition=4/4', '--list', '--reporter=json'], run);
  for (const call of calls.filter(call => call.args.includes('node_modules/@playwright/test/cli.js'))) {
    assert.ok(call.args.includes('--list')); assert.ok(call.args.includes('--reporter=json'));
    assert.ok(!call.args.some(arg => arg.startsWith('--ci-partition')));
  }
  const policy = calls.findIndex(call => call.args.includes('demo/tests/demo.test.mjs'));
  const typecheck = calls.findIndex(call => call.args.includes('demo/tsconfig.json'));
  const build = calls.findIndex(call => call.args.includes('demo/scripts/build.mjs'));
  const browser = calls.findIndex(call => call.args.includes('--config=demo/playwright.config.ts'));
  assert.deepEqual(calls[typecheck].args, ['scripts/run-typescript.mjs', '--noEmit', '-p', 'demo/tsconfig.json']);
  assert.ok(policy > 0 && typecheck > policy && build > typecheck && browser > build);
});

test('pull requests use six browser jobs without promoting manual comparisons or direct pushes', async t => {
  const workflow = await readFile('.github/workflows/ci.yml', 'utf8');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aih-e2e-matrix-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = path.join(directory, 'output');
  const topology = workflow.split('      - name: Resolve browser matrix\n')[1].split('      - uses: actions/checkout')[0];
  assert.match(topology, /REQUESTED_BROWSER_WIDTH: \$\{\{ github\.event_name == 'workflow_dispatch'/);
  assert.match(workflow, /browser_partitions:\n[^\n]+\n        type: choice\n        default: 'default'\n        options: \['default', '4', '6'\]/);
  const script = topology.split('        run: |\n')[1];
  for (const [event, request, expected] of [
    ['pull_request', '', ciBrowserPilotPartitions], ['push', '', ciPartitions],
    ['workflow_dispatch', '', ciPartitions], ['workflow_dispatch', 'default', ciPartitions],
    ['workflow_dispatch', '4', ciPartitions], ['workflow_dispatch', '6', ciBrowserPilotPartitions],
    ['workflow_dispatch', '8', null], ['workflow_dispatch', '6; exit 0', null],
  ]) {
    await writeFile(output, '');
    const result = spawnSync('bash', ['-e', '-c', script], {
      env: { ...process.env, GITHUB_EVENT_NAME: event, REQUESTED_BROWSER_WIDTH: request, GITHUB_OUTPUT: output },
    });
    assert.equal(result.status, expected ? 0 : 1);
    assert.equal(await readFile(output, 'utf8'), expected
      ? `count=${expected.length}\nmatrix=${JSON.stringify(expected.map(p => p.index))}\npilot_width=${['4', '6'].includes(request) ? request : ''}\n` : '');
  }
  const job = workflow.slice(workflow.indexOf('  test-e2e:'), workflow.indexOf('  build-prod:'));
  assert.match(job, /fail-fast: false/);
  assert.match(job, /max-parallel: \$\{\{ fromJSON\(needs\.plantuml\.outputs\.browser_count\) \}\}/);
  assert.match(job, /partition: \$\{\{ fromJSON\(needs\.plantuml\.outputs\.browser_matrix\) \}\}/);
  assert.match(job, /name: Run isolated Playwright partition \(Docker\)\n\s+timeout-minutes: 70/);
  assert.ok(job.includes("make test-e2e E2E_ARGS='--ci-partition=${{ matrix.partition }}/${{ needs.plantuml.outputs.browser_count }}'"));
  assert.ok(job.includes('name: playwright-report-partition-${{ matrix.partition }}-attempt-${{ github.run_attempt }}'));
  assert.match(job, /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(workflow, /needs: \[plantuml, typecheck, test, test-e2e, build-prod, coverage\]/);
  for (const name of ['plantuml', 'typecheck', 'test', 'test-e2e', 'build-prod']) {
    assert.ok(workflow.includes(`needs.${name}.result == 'success'`));
  }
});

for (const kind of ['signal', 'interrupt', 'nonzero', 'success', 'spawn-error']) {
  test(`real dispatcher preserves child termination without leaking command data (${kind})`, async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-e2e-exit-'));
    try {
      const bin = path.join(root, 'bin');
      await mkdir(bin);
      if (kind !== 'spawn-error') {
        // Only the dispatcher runs: a disposable fake build and CLI, not a
        // filtered product/browser qualification or an external npm operation.
        await writeFile(path.join(bin, 'npm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
        const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
        await mkdir(path.dirname(cli), { recursive: true });
        if (kind === 'signal') {
          // A detached preview can outlive a crashed Playwright owner and block the next suite.
          await writeFile(path.join(root, 'preview.cjs'), `
            const server = require('node:http').createServer();
            server.listen(0, '127.0.0.1', () => console.log(server.address().port));
            setTimeout(() => server.close(), 15000);
          `);
          await writeFile(cli, `
            const preview = require('node:child_process').spawn(process.execPath, ['preview.cjs'],
              { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
            preview.stdout.once('data', port => {
              require('node:fs').writeFileSync('preview.port', port);
              process.kill(process.pid, 'SIGTERM');
            });
          `);
        } else await writeFile(cli, kind === 'interrupt'
          ? `process.kill(process.pid, 'SIGINT');`
          : `process.exit(${kind === 'success' ? 0 : 7});`);
      }
      const result = spawnSync(process.execPath, [path.resolve('.docker/e2e-suites.mjs'), '--config=synthetic.config.ts'], {
        cwd: root, env: { ...process.env, PATH: bin }, encoding: 'utf8', timeout: 10_000, maxBuffer: 128 * 1024,
      });
      assert.equal(result.error, undefined); assert.equal(result.signal, null);
      assert.equal(result.status, kind === 'success' ? 0 : kind === 'nonzero' ? 7 : kind === 'interrupt' ? 130 : 1);
      const report = JSON.parse(await readFile(path.join(root, 'test-results', 'e2e-suites.json'), 'utf8'));
      assert.equal(report.results.length, 1);
      assert.equal(report.results[0].name, kind === 'spawn-error' ? 'build' : 'focused');
      assert.equal(report.results[0].status, result.status);
      assert.equal(report.results[0].code, ['spawn-error', 'signal', 'interrupt'].includes(kind) ? null : result.status);
      assert.equal(report.results[0].signal, kind === 'signal' ? 'SIGTERM' : kind === 'interrupt' ? 'SIGINT' : null);
      assert.equal(report.finished, true); assert.equal(report.attempt.contextValid, true);
      assert.ok(report.phases.every(phase => phase.state === 'finished' && Number.isFinite(phase.controllerWaitDurationMs) && phase.controllerWaitDurationMs >= 0));
      if (kind === 'spawn-error') assert.equal(report.results[0].spawnErrorCode, 'ENOENT');
      if (kind === 'signal') {
        const port = Number(await readFile(path.join(root, 'preview.port'), 'utf8'));
        assert.ok(port > 0);
        const next = createServer();
        await new Promise((resolve, reject) => next.once('error', reject).listen(port, '127.0.0.1', resolve));
        await new Promise(resolve => next.close(resolve));
      }
      assert.ok(!JSON.stringify(report).includes(root));
      assert.ok(!JSON.stringify(report).includes('synthetic.config.ts'));
      assert.ok(!JSON.stringify(report).includes('PATH'));
    } finally { await rm(root, { recursive: true, force: true }); }
  });
}

test('process receipts survive build, CI shard and preparation failures without dropping siblings', async () => {
  const receipt = { status: 1, code: null, signal: 'SIGTERM' };
  for (const stage of ['build', 'standard', 'demo-preparation']) {
    const { run } = recorder(call => (stage === 'build' ? call.command === 'npm'
      : stage === 'standard' ? call.args.includes('--config=playwright.config.ts')
        : call.args.includes('demo/tests/demo.test.mjs')) ? receipt : 0);
    const result = await runE2e(['--ci-partition=4/4'], run);
    assert.equal(result.status, 1);
    assert.deepEqual(result.results.find(row => row.name === (stage === 'demo-preparation' ? 'demo' : stage)),
      { name: stage === 'demo-preparation' ? 'demo' : stage, ...receipt, ...(stage === 'standard' ? { shard: '4/4' } : {}) });
    if (stage !== 'build') assert.deepEqual(result.results.map(row => row.name), ['standard', 'progress', 'demo']);
  }
});

test('failed build prevents starting tests and is not reported as green', async () => {
  const { calls, run } = recorder(call => call.command === 'npm' ? 9 : 0);
  const result = await runE2e([], run);
  assert.equal(result.status, 9); assert.deepEqual(result.results, [{ name: 'build', status: 9 }]);
  assert.deepEqual(result.uninvokedSuites, suites.map(suite => suite.name));
  assert.equal(result.finished, true); assert.equal(result.phases[0].kind, 'build');
  assert.equal(result.phases[0].status, 9); assert.equal(calls.length, 1);
});

test('durable E2E plan distinguishes interrupted preparation or invocation from completed case evidence', async () => {
  const snapshots = [];
  await assert.rejects(runE2e(['--suite=standard'], async command => {
    if (command === 'npm') return 0;
    throw new Error('synthetic transport loss');
  }, async receipt => snapshots.push(JSON.parse(JSON.stringify(receipt)))), /synthetic transport loss/);
  assert.deepEqual(snapshots[0].plannedSuites, ['standard']); assert.deepEqual(snapshots[0].results, []);
  const last = snapshots.at(-1);
  assert.equal(last.finished, false); assert.equal(last.status, 1); assert.deepEqual(last.results, []);
  assert.equal(last.phases[0].state, 'finished'); assert.equal(last.phases[0].status, 0);
  assert.equal(last.phases[1].kind, 'browser'); assert.equal(last.phases[1].state, 'running');
  assert.equal(last.phases[1].controllerWaitDurationMs, undefined);
  assert.ok(!JSON.stringify(last).includes('synthetic transport loss'));
});
