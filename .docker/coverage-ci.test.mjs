import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import base from '../vitest.config.ts';
import CoverageShard from './coverage-shard.mjs';
import { manifest, summary, validateInputs } from './coverage-ci.mjs';
import * as coverage from './coverage-ci.mjs';
import { selectUnitShard } from './unit-shard-plan.mjs';

const context = 'a'.repeat(40) + ':321:1';
async function fixture(t, count = 4) {
  const input = await mkdtemp(path.join(os.tmpdir(), 'aih-coverage-input-'));
  t.after(() => rm(input, { recursive: true, force: true }));
  const expected = { root: '/app', digest: 'synthetic-source-digest', sources: ['packages/core/src/value.ts'],
    tests: Array.from({ length: count }, (_, i) => `packages/core/src/${i + 1}.test.ts`) };
  const directories = [];
  for (let index = 1; index <= count; index++) {
    const directory = path.join(input, `unit-results-partition-${index}-attempt-1`, '123'); directories.push(directory);
    await mkdir(path.join(directory, 'coverage'), { recursive: true });
    const files = [expected.tests[index - 1]], name = '/app/' + files[0];
    const blob = ['synthetic blob, not a native integration pass', index];
    const values = {
      'coverage/shard.json': { version: 1, context, root: '/app', digest: expected.digest, vitestVersion: '5.0.3', shard: { index, count }, discoveredFiles: expected.tests, files, startedAt: 1, finishedAt: 2 },
      'export.json': { runnerExitCode: 0, report: 'copied', outcomes: 'copied', exportFailed: false, coverage: 'partial' },
      'container.json': { exitCode: 0, oomKilled: false, startedAt: '2026-12-05T00:00:00Z', finishedAt: '2026-12-05T00:00:01Z' },
      'vitest.json': { success: true, numTotalTests: 1, numFailedTests: 0,
        coverageMap: { '/app/packages/core/src/value.ts': { s: { 0: 1 }, f: { 0: 1 }, b: { 0: [1, 0] } } }, testResults: [{ name, assertionResults: [{ ancestorTitles: ['scope'], title: 'case', status: 'passed' }] }] },
      'outcomes.json': { version: 1, unhandledErrors: 0, cases: [{ file: name, id: 'id', name: 'scope > case', mode: 'run', state: 'passed' }] },
      'coverage/blob.json': blob,
    };
    values['coverage/shard.json'].blobSha256 = createHash('sha256').update(JSON.stringify(blob)).digest('hex');
    for (const [file, value] of Object.entries(values)) await writeFile(path.join(directory, file), JSON.stringify(value));
  }
  return { input, expected, directories };
}
async function change(directory, file, mutate) {
  const target = path.join(directory, file), value = JSON.parse(await readFile(target, 'utf8'));
  mutate(value); await writeFile(target, JSON.stringify(value));
}

test('push and PR require coverage; manual coverage remains opt-in and mutually exclusive', async () => {
  const workflow = await readFile('.github/workflows/ci.yml', 'utf8');
  assert.match(workflow, /coverage:\n        description:[^\n]*\n        type: boolean\n        default: false/);
  assert.match(workflow, /inputs.coverage && inputs.reproducibility/);
  const inputJob = workflow.split('\n  plantuml:\n')[1].split('\n  typecheck:\n')[0];
  assert.match(inputJob, /outputs:\n      coverage: \$\{\{ \(github\.event_name == 'push' \|\| github\.event_name == 'pull_request' \|\| inputs\.coverage \|\| steps\.unit-topology\.outputs\.pilot_width != '' \|\| steps\.browser-topology\.outputs\.pilot_width != ''\) && 'true' \|\| 'false' \}\}/);
  const unitJob = workflow.split('\n  test:\n')[1].split('\n  test-e2e:\n')[0];
  assert.match(unitJob, /needs: plantuml/);
  assert.match(unitJob, /if \[\[ '\$\{\{ needs\.plantuml\.outputs\.coverage \}\}' == 'true' \]\]; then\n\s+args="\$args --coverage --config=vitest\.coverage-ci\.config\.ts"/);
  const mergeJob = workflow.split('\n  coverage:\n')[1].split('\n  ci-success:\n')[0];
  assert.match(mergeJob, /needs: \[plantuml, test\]/);
  assert.match(mergeJob, /always\(\) && needs\.plantuml\.outputs\.coverage == 'true' && !inputs\.reproducibility && needs\.plantuml\.result == 'success'/);
  const gate = workflow.split('\n  ci-success:\n')[1].split('\n  repro-build:\n')[0];
  assert.match(gate, /needs: \[plantuml, typecheck, test, test-e2e, build-prod, coverage\]/);
  assert.match(gate, /\(needs\.plantuml\.outputs\.coverage == 'false' \|\| needs\.coverage\.result == 'success'\)/);
  assert.match(workflow, /pattern: unit-results-partition-\*-attempt-\$\{\{ github.run_attempt \}\}/);
  assert.match(workflow, /GITHUB_STEP_SUMMARY/); assert.match(workflow, /contents: read/);
  assert.match(workflow, /needs\.test\.result == 'success'/);
  assert.doesNotMatch(workflow, /continue-on-error/);
  assert.doesNotMatch(workflow, /pull_request_target|workflow_run|contents: write|id-token:/);
  assert.equal((workflow.match(/partition: \[1, 2, 3, 4\]/g) ?? []).length, 1); // Reproducibility remains fixed.
  assert.ok(!(await readFile('vitest.config.ts', 'utf8')).includes('COVERAGE_CONTEXT'));
});

test('only explicit manual unit comparisons can select 4, 6 or 8 stock producers and their matching merge', async t => {
  const workflow = await readFile('.github/workflows/ci.yml', 'utf8');
  const topology = workflow.split('      - name: Resolve unit matrix\n')[1].split('      - name: Resolve browser matrix')[0];
  assert.match(topology, /REQUESTED_WIDTH: \$\{\{ github.event_name == 'workflow_dispatch'/);
  assert.match(workflow, /inputs\.unit_partitions != 'default' && \(inputs\.coverage \|\| inputs\.reproducibility \|\| inputs\.performance \|\| \(inputs\.browser_partitions && inputs\.browser_partitions != 'default'\)\)/);
  assert.match(workflow, /inputs\.browser_partitions != 'default' && \(inputs\.coverage \|\| inputs\.reproducibility \|\| inputs\.performance\)/);
  assert.match(workflow, /default: 'default'\n        options: \['default', '4', '6', '8'\]/);
  assert.match(workflow, /'CI-01 comparison result'.*'CI success'/);
  assert.doesNotMatch(workflow, /CI_WEIGHTED_UNITS:/);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aih-unit-matrix-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = path.join(directory, 'output');
  const script = topology.split('        run: |\n')[1];
  for (const [request, expected] of [['', 4], ['default', 4], ['4', 4], ['6', 6], ['8', 8], ['7', null], ['6; exit 0', null]]) {
    await writeFile(output, '');
    const result = spawnSync('bash', ['-e', '-c', script], { env: { ...process.env, REQUESTED_WIDTH: request, GITHUB_OUTPUT: output } });
    assert.equal(result.status, expected === null ? 1 : 0);
    const text = await readFile(output, 'utf8');
    assert.equal(text, expected === null ? '' : `count=${expected}\nmatrix=${JSON.stringify(Array.from({ length: expected }, (_, i) => i + 1))}\npilot_width=${['4', '6', '8'].includes(request) ? request : ''}\n`);
  }
  const producer = workflow.split('\n  test:\n')[1].split('\n  test-e2e:\n')[0];
  const merge = workflow.split('\n  coverage:\n')[1].split('\n  ci-success:\n')[0];
  assert.match(producer, /partition: \$\{\{ fromJSON\(needs\.plantuml\.outputs\.unit_matrix\) \}\}/);
  assert.match(producer, /max-parallel: \$\{\{ fromJSON\(needs\.plantuml\.outputs\.unit_count\) \}\}/);
  assert.match(producer, /args='--shard=\$\{\{ matrix\.partition \}\}\/\$\{\{ needs\.plantuml\.outputs\.unit_count \}\}'/);
  for (const job of [producer, merge]) assert.match(job, /CI_UNIT_PARTITIONS: \$\{\{ needs\.plantuml\.outputs\.pilot_width \}\}/);
});

test('only the partial config defers thresholds, preserving all source/test/runtime scope', async () => {
  const previous = process.env.COVERAGE_CONTEXT; process.env.COVERAGE_CONTEXT = context;
  try {
    const { default: partial } = await import('../vitest.coverage-ci.config.ts');
    assert.deepEqual(partial.test.include, base.test.include); assert.deepEqual(partial.test.exclude, base.test.exclude);
    assert.deepEqual(partial.test.coverage, { ...base.test.coverage, thresholds: undefined, reporter: [] });
    assert.deepEqual(base.test.coverage.thresholds, { statements: 68, branches: 55, functions: 70, lines: 70 });
    assert.equal(partial.test.maxWorkers, base.test.maxWorkers);
  } finally { if (previous === undefined) delete process.env.COVERAGE_CONTEXT; else process.env.COVERAGE_CONTEXT = previous; }
});

test('uncovered probes retain native empty source entries but never discard nonempty or mismatched mappings', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aih-empty-source-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'types.ts'), probe = `${file}?cache=42&vitest-uncovered-coverage=true`;
  const source = 'export type Name = string;'; await writeFile(file, source);
  const instrumenter = base.test.coverage.instrumenter({ coverageVariable: '__coverage__',
    coverageGlobalScope: 'globalThis', coverageGlobalScopeFunc: false, ignoreClassMethods: [] });
  const map = { version: 3, sources: [file], sourcesContent: [source], names: [], mappings: 'AAAA' };
  instrumenter.instrumentSync('export {};', probe, map);
  const empty = instrumenter.lastFileCoverage(); assert.equal(empty.path, file);
  assert.deepEqual(empty.s, {}); assert.deepEqual(empty.f, {}); assert.deepEqual(empty.b, {});
  instrumenter.instrumentSync('export {};', probe, { ...map, sourcesContent: ['different source'] });
  assert.equal(instrumenter.lastFileCoverage().path, probe);
  instrumenter.instrumentSync('export const name = "x";', probe, map);
  const nonempty = instrumenter.lastFileCoverage(); assert.equal(nonempty.path, probe);
  assert.ok(Object.keys(nonempty.s).length); assert.ok(nonempty.inputSourceMap);
});

test('four native receipts and disjoint file plans corroborate terminal cases', async t => {
  const f = await fixture(t), result = await validateInputs(f.input, context, f.expected);
  assert.equal(result.cases, 4); assert.equal(result.blobs.length, 4);
  assert.deepEqual(result.timings.map(t => t.containerSeconds), [1, 1, 1, 1]);
});

test('wider merges require every producer of the selected width', async t => {
  const previous = process.env.CI_UNIT_PARTITIONS;
  t.after(() => { if (previous === undefined) delete process.env.CI_UNIT_PARTITIONS; else process.env.CI_UNIT_PARTITIONS = previous; });
  for (const count of [6, 8]) {
    const f = await fixture(t, count);
    delete process.env.CI_UNIT_PARTITIONS;
    await assert.rejects(validateInputs(f.input, context, f.expected));
    process.env.CI_UNIT_PARTITIONS = String(count);
    await assert.rejects(validateInputs(f.input, context, f.expected), /vitest\.json\.gz/);
    for (const directory of f.directories) {
      const report = path.join(directory, 'vitest.json');
      await writeFile(`${report}.gz`, gzipSync(await readFile(report)));
      await rm(report);
    }
    assert.equal((await validateInputs(f.input, context, f.expected)).cases, count);
    if (count === 8) {
      const file = path.join(f.directories[0], 'vitest.json.gz'), valid = await readFile(file);
      await writeFile(file, gzipSync(Buffer.alloc(64 * 1024 ** 2 + 1)));
      await assert.rejects(validateInputs(f.input, context, f.expected), { code: 'ERR_BUFFER_TOO_LARGE' });
      await writeFile(file, valid);
    }
    await change(f.directories[0], 'coverage/shard.json', meta => { meta.shard.count = 4; });
    await assert.rejects(validateInputs(f.input, context, f.expected));
    await change(f.directories[0], 'coverage/shard.json', meta => { meta.shard.count = count; });
    await rm(path.dirname(f.directories.at(-1)), { recursive: true });
    await assert.rejects(validateInputs(f.input, context, f.expected));
  }
});

test('weighted selection and merge require the exact checkout inventory and designated lane', async t => {
  const f = await fixture(t), root = path.join(f.input, 'plan');
  const file = path.join(root, '.docker/unit-shard-plan.json');
  await mkdir(path.dirname(file), { recursive: true });
  const lanes = f.expected.tests.map(file => [file]);
  await writeFile(file, JSON.stringify(lanes));
  const specs = f.expected.tests.map(file => ({ moduleId: path.join(root, file) }));
  const config = { root, shard: { index: 2, count: 4 } };
  const { selected, digest } = selectUnitShard(specs, config);
  assert.deepEqual(selected, [specs[1]]);
  assert.throws(() => selectUnitShard(specs.slice(1), config), /differs from the discovered files/);
  await writeFile(file, JSON.stringify([lanes[0], lanes[0], ...lanes.slice(2)]));
  assert.throws(() => selectUnitShard(specs, config), /Duplicate file/);
  await rm(root, { recursive: true });

  const weighted = { ...f.expected, layout: { digest, lanes } };
  await assert.rejects(validateInputs(f.input, context, weighted), /Unexpected unit layout digest/);
  for (const dir of f.directories) await change(dir, 'coverage/shard.json', meta => { meta.layoutDigest = digest; });
  assert.equal((await validateInputs(f.input, context, weighted)).cases, 4);
  await assert.rejects(validateInputs(f.input, context, f.expected), /Unexpected unit layout digest/);
  await assert.rejects(validateInputs(f.input, context, {
    ...weighted, layout: { digest, lanes: [lanes[1], lanes[0], ...lanes.slice(2)] },
  }), /Wrong unit lane ownership/);
  await change(f.directories[0], 'coverage/shard.json', meta => { meta.layoutDigest = 'stale'; });
  await assert.rejects(validateInputs(f.input, context, weighted), /Unexpected unit layout digest/);
});

test('complete terminal failures are diagnostic inputs, not successful tests', async t => {
  const f = await fixture(t), directory = f.directories[0];
  await change(directory, 'export.json', r => { r.runnerExitCode = 1; });
  await change(directory, 'container.json', r => { r.exitCode = 1; });
  await change(directory, 'vitest.json', r => { r.success = false; r.numFailedTests = 1; r.testResults[0].assertionResults[0].status = 'failed'; });
  await change(directory, 'outcomes.json', r => { r.cases[0].state = 'failed'; });
  const result = await validateInputs(f.input, context, f.expected);
  assert.equal(result.cases, 4); assert.equal(result.failedCases, 1);
  assert.equal(result.timings[0].runnerExitCode, 1); assert.equal(result.timings[0].failedCases, 1);
  assert.equal(JSON.parse(await readFile(path.join(directory, 'export.json'), 'utf8')).runnerExitCode, 1);
});

test('diagnostic publication never overrides producer or native merge failure', () => {
  assert.equal(coverage.mergeExitCode({ code: 0 }, 0), 0);
  assert.equal(coverage.mergeExitCode({ code: 0 }, 1), 1);
  assert.equal(coverage.mergeExitCode({ code: 0 }, 0, 1), 1);
  assert.equal(coverage.mergeExitCode({ code: 7 }, 0, 1), 7);
  assert.equal(coverage.mergeExitCode({ code: 1 }, 0), 1);
  assert.equal(coverage.mergeExitCode({ code: 7 }, 1), 7);
  assert.equal(coverage.mergeExitCode({ code: null, signal: 'SIGSEGV' }, 0), 1);
});

test('negative producer counters remain diagnostic even when final counts are positive', async t => {
  const f = await fixture(t), file = '/app/packages/core/src/value.ts';
  await change(f.directories[0], 'vitest.json', r => { r.coverageMap[file].b[0][1] = -2; });
  const result = await validateInputs(f.input, context, f.expected);
  assert.equal(result.failedCases, 0);
  assert.equal(result.integrity[0].issueCount, 1);
  assert.deepEqual(result.integrity[0].samples[0], { file: f.expected.sources[0], metric: 'b', counter: '0', branch: 1, value: -2, reason: 'negative' });
  const merged = coverage.counterIntegrity({ [file]: { s: { 0: 4 }, f: { 0: 4 }, b: { 0: [4, 3] } } }, f.expected.sources, '/app');
  assert.equal(merged.valid, true);
  assert.equal(coverage.mergeExitCode({ code: 0 }, 0, result.integrity.reduce((n, p) => n + p.issueCount, 0)), 1);
  assert.equal(JSON.parse(await readFile(path.join(f.directories[0], 'vitest.json'), 'utf8')).coverageMap[file].b[0][1], -2);
  assert.equal(JSON.parse(await readFile(path.join(f.directories[0], 'export.json'), 'utf8')).runnerExitCode, 0);
});

test('raw counter integrity checks all metrics and bounds diagnostics without changing values', () => {
  const file = '/app/packages/core/src/value.ts', sources = ['packages/core/src/value.ts'];
  const data = { [file]: { s: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i, -1])), f: { 0: null }, b: { 0: [-2, 0.5] } } };
  const before = JSON.stringify(data), result = coverage.counterIntegrity(data, sources, '/app');
  assert.equal(result.valid, false); assert.equal(result.issueCount, 33);
  assert.equal(result.samples.length, 20); assert.equal(result.truncated, true);
  assert.equal(JSON.stringify(data), before);
  for (const map of [undefined, {}, { [file]: { s: {}, f: {}, b: { 0: null } } },
    { [file]: { s: { 0: { valueOf: null, toString: null } }, f: {}, b: {} } }]) {
    assert.equal(coverage.counterIntegrity(map, sources, '/app').valid, false);
  }
  assert.equal(coverage.counterIntegrity({ [file]: { s: { 0: 0 }, f: {}, b: { 0: [0, 2] } } }, sources, '/app').valid, true);
});

test('missing, duplicate, stale and native-loss partitions never become diagnostic coverage', async t => {
  const mutations = [
    f => rm(f.directories[3], { recursive: true }),
    f => change(f.directories[0], 'export.json', r => { r.runnerExitCode = 137; }),
    f => change(f.directories[0], 'export.json', r => { r.runnerExitCode = 1; }),
    async f => {
      await change(f.directories[0], 'export.json', r => { r.runnerExitCode = 1; });
      await change(f.directories[0], 'container.json', r => { r.exitCode = 1; });
    },
    async f => {
      await change(f.directories[0], 'vitest.json', r => { r.numFailedTests = 1; r.testResults[0].assertionResults[0].status = 'failed'; });
      await change(f.directories[0], 'outcomes.json', r => { r.cases[0].state = 'failed'; });
    },
    f => change(f.directories[0], 'vitest.json', r => { r.numFailedTests = 1; }),
    f => change(f.directories[0], 'container.json', r => { r.exitCode = 139; }),
    f => change(f.directories[0], 'container.json', r => { r.oomKilled = true; }),
    f => change(f.directories[0], 'outcomes.json', r => { r.cases[0].state = 'pending'; }),
    f => change(f.directories[0], 'outcomes.json', r => { r.unhandledErrors = 1; }),
    f => change(f.directories[0], 'coverage/shard.json', r => { r.files = [f.expected.tests[1]]; }),
    f => change(f.directories[0], 'coverage/shard.json', r => { r.context = 'b'.repeat(40) + ':321:1'; }),
    f => change(f.directories[0], 'coverage/shard.json', r => { r.digest = 'stale'; }),
    f => change(f.directories[0], 'coverage/shard.json', r => { r.discoveredFiles.pop(); }),
    f => writeFile(path.join(f.directories[0], 'coverage/blob.json'), 'different blob'),
    f => change(f.directories[0], 'coverage/shard.json', r => { r.vitestVersion = 'wrong-version'; }),
    f => change(f.directories[0], 'coverage/shard.json', r => { r.finishedAt = null; }),
    async f => { const blob = path.join(f.directories[0], 'coverage/blob.json'); await rm(blob); await symlink('/nonexistent/synthetic-secret', blob); },
  ];
  for (const mutate of mutations) { const f = await fixture(t); await mutate(f); await assert.rejects(validateInputs(f.input, context, f.expected)); }
});

test('package summaries sum counters rather than averaging percentages and reject missing sources', () => {
  const sources = ['packages/core/src/a.ts', 'packages/web/src/b.tsx'];
  const metrics = (total, covered) => Object.fromEntries(['lines', 'branches', 'functions', 'statements'].map(k => [k, { total, covered }]));
  const data = { total: metrics(10, 8), '/app/packages/core/src/a.ts': metrics(2, 1), '/app/packages/web/src/b.tsx': metrics(8, 7) };
  const text = summary(data, sources, '/app');
  assert.match(text, /80.00% \(8\/10\)/); assert.match(text, /50.00% \(1\/2\)/); assert.match(text, /87.50% \(7\/8\)/);
  assert.match(text, /n\/a \(0\/0\)/);
  assert.throws(() => summary(data, sources.slice(0, 1), '/app'));
});

test('reporter separates unsharded discovery from native terminal module ownership', async t => {
  const output = await mkdtemp(path.join(os.tmpdir(), 'aih-coverage-lifecycle-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  const previous = process.env.COVERAGE_CONTEXT; process.env.COVERAGE_CONTEXT = context;
  try {
    const reporter = new CoverageShard(), root = process.cwd();
    reporter.onInit({ version: '5.0.3', config: { root, shard: { index: 1, count: 4 }, coverage: { reportsDirectory: output } } });
    const specs = ['first', 'second'].map(name => ({ moduleId: path.join(root, `packages/core/src/${name}.test.ts`) }));
    await reporter.onTestRunStart(specs);
    reporter.blob = { onTestRunEnd: () => writeFile(path.join(output, 'blob.json'), 'synthetic lifecycle blob') };
    await reporter.onTestRunEnd([specs[0]], []);
    const meta = JSON.parse(await readFile(path.join(output, 'shard.json'), 'utf8'));
    assert.deepEqual(meta.files, ['packages/core/src/first.test.ts']);
    assert.deepEqual(meta.discoveredFiles, ['packages/core/src/first.test.ts', 'packages/core/src/second.test.ts']);
  } finally { if (previous === undefined) delete process.env.COVERAGE_CONTEXT; else process.env.COVERAGE_CONTEXT = previous; }
});

test('source fingerprint includes unimported TSX and test bytes, excluding declarations', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-coverage-source-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'packages/web/src'), { recursive: true }); await mkdir(path.join(root, '.docker'));
  for (const file of ['package.json', 'package-lock.json', 'vitest.config.ts', 'vitest.coverage-ci.config.ts', '.docker/coverage-ci.mjs', '.docker/coverage-shard.mjs',
    'packages/web/src/unused.tsx', 'packages/web/src/a.test.tsx', 'packages/web/src/vite-env.d.ts']) await writeFile(path.join(root, file), 'synthetic');
  const before = await manifest(root, base);
  assert.deepEqual(before.sources, ['packages/web/src/unused.tsx']); assert.deepEqual(before.tests, ['packages/web/src/a.test.tsx']);
  await writeFile(path.join(root, 'packages/web/src/unused.tsx'), 'changed');
  assert.notEqual((await manifest(root, base)).digest, before.digest);
});
