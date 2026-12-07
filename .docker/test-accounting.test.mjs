import assert from 'node:assert/strict';
import test from 'node:test';
import { attempt, unitAccounting, browserAccounting } from './test-accounting.mjs';

const identity = { invocationId: 'synthetic-fixture', contextValid: true, context: null };
const file = '/app/fixture.test.ts';
function unit(pending = false) {
  const cases = [
    { file, id: 'one', name: 'one', mode: 'run', state: 'passed' },
    { file, id: 'skip', name: 'skip', mode: 'skip', state: 'skipped' },
    ...(pending ? [{ file, id: 'unfinished', name: 'unfinished', mode: 'run', state: 'pending' }] : []),
  ].map(test => ({ ...test, nativeDiagnostic: test.state === 'pending' ? null : {
    durationMs: 0, startTime: 0, retryCount: 0, repeatCount: 0 } }));
  return {
    events: [{ kind: 'plan', version: 1, attempt: identity, files: [file] }, { kind: 'collected', file, cases },
      { kind: 'run-end-observed', unhandledErrors: 0 }],
    report: { success: true, numTotalTests: cases.length, testResults: [{ name: file,
      assertionResults: cases.map(test => ({ ancestorTitles: [], title: test.name, status: test.state === 'skipped' ? 'pending' : test.state })) }] },
    outcomes: { version: 1, attempt: identity, unhandledErrors: 0, cases, modules: [{ file, state: 'passed', errors: 0,
      nativeDiagnostic: { environmentSetupDuration: 0, prepareDuration: 0, collectDuration: 0, setupDuration: 0, duration: 0 } }] },
  };
}
const account = (fixture, exit = 0) => unitAccounting(fixture.events, fixture.report, fixture.outcomes, exit);

function browser(tests, errors = []) {
  return { errors, suites: [{ specs: [{ id: 'one', tests }] }], stats: {
    ...Object.fromEntries(['expected', 'unexpected', 'flaky', 'skipped'].map(status => [status, tests.filter(test => test.status === status).length])),
    duration: 1,
  } };
}
const browserCase = { projectName: 'chromium', expectedStatus: 'passed', status: 'expected',
  results: [{ status: 'passed', retry: 0, duration: 1 }] };

test('attempt identity accepts only the existing public context and separates local invocations', () => {
  const bound = attempt('a'.repeat(40) + ':123:2');
  assert.deepEqual(bound.context, { source: 'a'.repeat(40), runId: '123', runAttempt: '2' });
  assert.equal(bound.contextValid, true);
  assert.notEqual(attempt('').invocationId, attempt('').invocationId);
  assert.equal(attempt('').context, null);
  const invalid = attempt('synthetic-untrusted-value');
  assert.equal(invalid.contextValid, false); assert.equal(invalid.context, null);
  assert.ok(!JSON.stringify(invalid).includes('synthetic-untrusted-value'));
});

test('unit accounting pairs terminal states without turning pending or native failure into success', () => {
  const healthy = account(unit());
  assert.equal(healthy.complete, true); assert.equal(healthy.hasFailures, false); assert.equal(healthy.timingsComplete, true);
  assert.equal(healthy.plannedCases, 2); assert.equal(healthy.pairedTerminalCases, 2);
  assert.deepEqual(healthy.nativeDispositions, { passed: 1, skipped: 1 });
  assert.equal(healthy.bodyEntryProven, false); assert.equal(healthy.independentPrebodyCensus, false);
  const noSkipDuration = unit(); noSkipDuration.outcomes.cases[1].nativeDiagnostic = null;
  assert.equal(account(noSkipDuration).complete, true); // Native absence stays null, not an invented zero.
  const lost = account(unit(true), 1);
  assert.equal(lost.complete, false); assert.equal(lost.plannedCases, 3); assert.equal(lost.pairedTerminalCases, 2);
  assert.equal(lost.unreportedCases.length, 1); assert.equal(lost.unreportedCases[0].id, 'unfinished');
  assert.equal(account(unit(true)).hasFailures, true); // Even a synthetic native0 cannot clear pending.
  const native = account(unit(), 137);
  assert.equal(native.complete, true); assert.equal(native.hasFailures, true); assert.equal(native.runnerExitCode, 137);
  const cleanup = unit(); cleanup.outcomes.modules[0].state = 'failed'; cleanup.report.success = false;
  assert.equal(account(cleanup, 1).complete, true); assert.equal(account(cleanup, 1).failedModules, 1);
});

test('unavailable collection, truncated plans, missing timings and inconsistent reports remain explicit', () => {
  const unknown = unit(); unknown.events = unknown.events.slice(0, 1); unknown.outcomes = null;
  const result = account(unknown);
  assert.equal(result.complete, false); assert.equal(result.plannedCases, null); assert.equal(result.knownCases, null);
  assert.deepEqual(result.unreportedFiles, [file]); assert.equal(result.pairedTerminalCases, null);
  for (const mutate of [
    fixture => fixture.events.pop(),
    fixture => fixture.report.numTotalTests++,
    fixture => fixture.outcomes.cases.push(fixture.outcomes.cases[0]),
    fixture => delete fixture.outcomes.modules[0].nativeDiagnostic,
    fixture => fixture.outcomes.attempt = { ...identity, invocationId: 'foreign' },
    fixture => fixture.events[0].files.push('/app/not-collected.test.ts'),
  ]) {
    const fixture = unit(); mutate(fixture);
    assert.equal(account(fixture).complete, false); assert.equal(account(fixture).hasFailures, true);
  }
});

test('browser accounting preserves repeats, expected failures, skips, not-run and missing catalogs separately', () => {
  const healthy = browserAccounting(browser([browserCase, browserCase]));
  assert.equal(healthy.complete, true); assert.equal(healthy.plannedCases, 2);
  assert.deepEqual(healthy.cases.map(test => test.testIndex), [0, 1]);
  const expectedFailure = { ...browserCase, expectedStatus: 'failed', results: [{ status: 'failed', retry: 0, duration: 1 }] };
  assert.equal(browserAccounting(browser([expectedFailure])).hasFailures, false);
  const skip = { ...browserCase, expectedStatus: 'skipped', status: 'skipped', results: [] };
  assert.equal(browserAccounting(browser([skip])).complete, true);
  const notRun = browserAccounting(browser([{ ...skip, expectedStatus: 'passed' }]));
  assert.equal(notRun.complete, false); assert.equal(notRun.unreportedCases, 1);
  const setup = browserAccounting({ suites: [], errors: [{ message: 'synthetic setup failure' }],
    stats: { expected: 0, unexpected: 0, skipped: 0, flaky: 0 } });
  assert.equal(setup.complete, false); assert.equal(setup.plannedCases, null); assert.equal(setup.unreportedCases, null);
  assert.equal(setup.globalErrors, 1);
  const inconsistent = browser([browserCase]); inconsistent.stats.expected++;
  assert.equal(browserAccounting(inconsistent).valid, false);
  const nativeLost = browserAccounting(browser([{ ...browserCase, status: 'unexpected',
    results: [{ status: 'interrupted', retry: 0, duration: 0 }] }], [{ message: 'synthetic worker loss' }]));
  assert.equal(nativeLost.complete, false); assert.equal(nativeLost.hasFailures, true);
  assert.equal(nativeLost.cases[0].bodyEntryProven, false);
});
