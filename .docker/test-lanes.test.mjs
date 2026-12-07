import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { manifest, partition, vitestLanes, otherLanes } from './test-lanes.mjs';
import { suites } from './e2e-suites.mjs';

// Existing E2E controls cover owner/retry policy. These add the previously absent
// cross-runner exhaustive partition and executable Vitest-lane wiring checks.
test('lane manifest partitions configured files and names distinct browser host repetitions', async () => {
  const { default: base } = await import('../vitest.config.ts');
  assert.equal(manifest.version, 1);
  vitestLanes(base.test); otherLanes();
  assert.deepEqual(Object.keys(manifest.vitest), ['source', 'http', 'emitted', 'process', 'installed']);
  assert.deepEqual(Object.entries(manifest.browser).map(([name, row]) => ({ name, config: row.config })), suites);
  assert.deepEqual(manifest.vitest.installed.files, ['tests/functional-parity/installed-executable.test.ts']);
  assert.deepEqual(manifest.browserRepetitions.map(({ file, owners }) => ({ file, owners })), [
    { file: 'e2e/linked-directories.spec.ts', owners: ['standard', 'linked'] },
  ]);
  assert.ok(readFileSync(manifest.browser.standard.config, 'utf8').includes('node --no-maglev ../../node_modules/vite/bin/vite.js'));
  assert.ok(readFileSync(manifest.browser.linked.config, 'utf8').includes('node packages/server/dist/web-cli.js'));
});

test('lane drift, duplicate ownership, stale paths and unsafe manifest paths fail closed', () => {
  const good = { source: { files: ['a.test.ts'] }, http: { files: ['b.test.ts'] } };
  partition(good, ['b.test.ts', 'a.test.ts']);
  for (const bad of [
    { source: { files: ['a.test.ts'] } },
    { source: { files: ['a.test.ts', 'a.test.ts'] } },
    { source: { files: ['a.test.ts', 'stale.test.ts'] } },
    { source: { files: ['../a.test.ts', 'b.test.ts'] } },
    { source: { files: ['/a.test.ts', 'b.test.ts'] } },
  ]) assert.throws(() => partition(bad, ['a.test.ts', 'b.test.ts']), /manifest/);
  manifest.browser.linked.files.push('e2e/app.spec.ts');
  try { assert.throws(() => otherLanes(), /repetition/); }
  finally { manifest.browser.linked.files.pop(); }
  const index = manifest.browser.linked.files.indexOf('e2e/linked-directories.spec.ts');
  manifest.browser.linked.files.splice(index, 1);
  try { assert.throws(() => otherLanes(), /repetition/); }
  finally { manifest.browser.linked.files.splice(index, 0, 'e2e/linked-directories.spec.ts'); }
});

test('lane entrypoints keep aggregate, collector, coverage and physical authority distinct', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(pkg.scripts.test, 'vitest run');
  assert.equal(pkg.scripts['test:lanes'], 'vitest run --config=vitest.lanes.config.ts');
  const config = readFileSync('vitest.lanes.config.ts', 'utf8');
  assert.match(config, /\.\.\.base/); assert.match(config, /include: \[\]/); assert.match(config, /vitestLanes\(base.test!\)/);
  const make = readFileSync('Makefile', 'utf8');
  assert.match(make, /--config=vitest.lanes.config.ts --project=\$\(LANE\)/);
  assert.match(make, /unit-test-results\/lane-\$\(LANE\)-\$\(RUN_ID\)/);
  assert.ok(manifest.profiles.parity.includes('subset'));
  assert.ok(manifest.profiles.demo.includes('separate'));
  assert.ok(manifest.profiles.desktop.includes('outside'));
  const installed = readFileSync(manifest.vitest.installed.files[0], 'utf8');
  assert.ok(installed.includes('expect(outside(await realpath(artifactRoot), await realpath(checkout))).toBe(true)'));
  assert.ok(installed.includes("['pack', '--json', '--offline'"));
  assert.ok(installed.includes("consumer, 'node_modules', '.bin'"));
});

test('control-lane listing is metadata only and unknown control selectors are errors', () => {
  const result = spawnSync(process.execPath, ['.docker/test-lanes.mjs', 'list'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), manifest);
  const bad = spawnSync(process.execPath, ['.docker/test-lanes.mjs', 'node', 'unknown'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
});
