import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [archive, owner, expected, imageId] = process.argv.slice(2);
const root = join(archive, 'test-results');
const read = file => JSON.parse(readFileSync(join(root, file), 'utf8'));
const suites = read('e2e-suites.json');
const accounting = read('e2e-accounting.json');
const container = read('e2e-container.json');
const exported = read('e2e-export.json');
const report = read(`${owner}/report.json`);
const [suite] = accounting.suites;
const count = Number(expected);
assert.equal(suites.attempt.invocationId, accounting.attempt.invocationId);
assert.deepEqual(suites.plannedSuites, [owner]);
assert.deepEqual(accounting.plannedSuites, [owner]);
assert.deepEqual(suites.uninvokedSuites, []);
assert.equal(suites.finished, true);
assert.equal(suites.status, 0);
assert.deepEqual(suites.results, [{ name: owner, status: 0, code: 0, signal: null }]);
assert.deepEqual(suites.phases.map(p => [p.kind, p.owner, p.state, p.status, p.code, p.signal]), [
  ['build', null, 'finished', 0, 0, null], ['browser', owner, 'finished', 0, 0, null],
]);
assert.equal(container.imageId, imageId);
assert.equal(container.exitCode, 0);
assert.equal(container.oomKilled, false);
assert.equal(exported.runnerExitCode, 0);
assert.equal(exported.browserExitCode, 0);
assert.equal(exported.finalExitCode, 0);
assert.equal(exported.requiredReports, true);
assert.equal(exported.exportFailed, false);
assert.deepEqual(exported.failureEvidence, { available: 0, unavailable: 0 });
assert.equal(exported.trees['.e2e-updated-baselines'].entries, 0);
assert.equal(exported.trees['playwright-report'].disposition, 'copied');
assert.equal(exported.trees['test-results'].disposition, 'copied');
assert.ok(readFileSync(join(archive, 'playwright-report', owner, 'index.html')).length);
assert.equal(accounting.suites.length, 1);
assert.equal(suite.name, owner);
assert.equal(suite.complete, true);
assert.equal(suite.valid, true);
assert.equal(suite.hasFailures, false);
assert.equal(suite.plannedCases, count);
assert.equal(suite.cases.length, count);
assert.equal(suite.unreportedCases, 0);
assert.equal(suite.globalErrors, 0);
assert.deepEqual(suite.nativeDispositions, { expected: count, unexpected: 0, flaky: 0, skipped: 0 });
assert.equal(report.config.workers, 1);
assert.equal(report.stats.expected, count);
for (const key of ['skipped', 'unexpected', 'flaky']) assert.equal(report.stats[key], 0);
const tests = [];
function collect(s) {
  for (const spec of s.specs ?? []) for (const test of spec.tests) tests.push([spec.title, test]);
  for (const group of s.suites ?? []) collect(group);
}
for (const group of report.suites) collect(group);
assert.equal(tests.length, count);
for (const [title, test] of tests) {
  assert.equal(test.projectName, 'chromium');
  assert.equal(test.results.length, 1);
  assert.equal(test.results[0].retry, 0);
  assert.equal(test.results[0].status, 'passed');
  console.log(`${owner}: ${title}`);
}
console.log(`${owner}: ${count}/${count}; attempt ${suites.attempt.invocationId}; image ${imageId}; phase/container/export exit 0`);
