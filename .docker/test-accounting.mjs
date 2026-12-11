import { randomUUID } from 'node:crypto';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reconcileUnits } from './unit-inventory.mjs';

// Only the existing public SHA/run/attempt tuple, never arbitrary environment.
export function attempt(context = process.env.COVERAGE_CONTEXT) {
  const match = context && /^([a-f0-9]{40}):([0-9]+):([0-9]+)$/.exec(context);
  return { invocationId: randomUUID(), contextValid: !context || !!match,
    context: match ? { source: match[1], runId: match[2], runAttempt: match[3] } : null };
}

export function unitAccounting(events, report, outcomes, runnerExitCode) {
  const plans = events.filter(event => event.kind === 'plan');
  const plan = plans.length === 1 ? plans[0] : undefined;
  const files = Array.isArray(plan?.files) && plan.files.every(file => typeof file === 'string') ? plan.files : null;
  const collected = events.filter(event => event.kind === 'collected');
  const modules = collected.map(module => ({ file: module.file, cases: module.cases }));
  const unreportedFiles = files?.filter(file => !modules.some(module => module.file === file)) ?? null;
  let accounting = null;
  try { accounting = reconcileUnits({ complete: true, modules }, report, outcomes); } catch { /* Unknown collection is not zero cases. */ }
  const ends = events.filter(event => event.kind === 'run-end-observed');
  const timing = (value, keys) => !!value && keys.every(key => Number.isFinite(value[key]) && value[key] >= 0);
  const timingsComplete = Array.isArray(outcomes?.modules) && outcomes.modules.every(module => timing(module.nativeDiagnostic,
    ['environmentSetupDuration', 'prepareDuration', 'collectDuration', 'setupDuration', 'duration']))
    && Array.isArray(outcomes?.cases) && outcomes.cases.every(test => test.state === 'pending'
      || test.state === 'skipped' && test.nativeDiagnostic === null || timing(test.nativeDiagnostic,
        ['durationMs', 'startTime', 'retryCount', 'repeatCount']));
  const complete = plan?.version === 1 && ends.length === 1 && ends[0].unhandledErrors === outcomes?.unhandledErrors
    && timingsComplete && !!files?.length && new Set(files).size === files.length && unreportedFiles.length === 0
    && modules.length === files.length && modules.every(module => files.includes(module.file))
    && !!accounting && !accounting.invalidReport && !accounting.missing.length && !accounting.unexpected.length
    && plan.attempt?.contextValid === true && JSON.stringify(plan.attempt) === JSON.stringify(outcomes?.attempt)
    && Array.isArray(outcomes?.modules) && outcomes.modules.length === files.length
    && files.every(file => outcomes.modules.filter(module => module.file === file).length === 1)
    && outcomes.modules.every(module => ['passed', 'failed', 'skipped'].includes(module.state));
  const failedModules = Array.isArray(outcomes?.modules) ? outcomes.modules.filter(module => module.state === 'failed').length : null;
  const hasFailures = runnerExitCode !== 0 || !complete || accounting.unhandledErrors !== 0
    || !!accounting.statuses.failed || failedModules !== 0 || report?.success !== true;
  return { version: 1, kind: 'unit', attempt: plan?.attempt ?? null, runnerExitCode,
    complete, hasFailures, timingsComplete, plannedFiles: files, unreportedFiles,
    // Collection observations may be buffered; this is NOT an independent prebody census.
    catalogAuthority: 'observed-native-collection', independentPrebodyCensus: false,
    plannedCases: files && unreportedFiles.length === 0 ? accounting?.planned ?? null : null,
    knownCases: accounting?.planned ?? null, pairedTerminalCases: accounting?.reported ?? null,
    unreportedCases: accounting?.missing ?? null, unexpectedCases: accounting?.unexpected ?? null,
    nativeDispositions: accounting?.statuses ?? null, unhandledErrors: accounting?.unhandledErrors ?? null,
    failedModules, bodyEntryProven: false,
    // A native skipped disposition can be declared, filtered or runtime-skipped.
    // It is distinct from pending/unreported, not a claim of executed skip/body entry.
    skippedAuthority: 'native-terminal-disposition-not-body-entry' };
}

export function browserAccounting(report) {
  const cases = [];
  const visit = suites => {
    if (!Array.isArray(suites)) throw new Error('Unavailable browser case catalog.');
    for (const suite of suites) {
      for (const spec of suite.specs ?? []) for (const [testIndex, test] of (spec.tests ?? []).entries()) {
        if (typeof spec.id !== 'string' || typeof test.projectName !== 'string' || !Array.isArray(test.results)
          || !['expected', 'unexpected', 'flaky', 'skipped'].includes(test.status)) throw new Error('Invalid native browser case.');
        const unreported = test.expectedStatus !== 'skipped' && (test.status === 'skipped' || test.results.length === 0);
        // Native JSON has no repeatEachIndex: preserve its test occurrence, do
        // not collapse repeated invocations into a single project/spec verdict.
        cases.push({ id: spec.id, project: test.projectName, testIndex, nativeDisposition: test.status,
          expectedStatus: test.expectedStatus, unreported,
          attempts: test.results.map(result => ({ retry: result.retry, status: result.status, durationMs: result.duration })),
          bodyEntryProven: false });
      }
      visit(suite.suites ?? []);
    }
  };
  visit(report?.suites);
  const identities = cases.map(test => JSON.stringify([test.id, test.project, test.testIndex]));
  const dispositions = Object.fromEntries(['expected', 'unexpected', 'flaky', 'skipped'].map(status => [status,
    cases.filter(test => test.nativeDisposition === status).length]));
  const valid = !!report?.stats && new Set(identities).size === cases.length
    && Object.entries(dispositions).every(([status, count]) => report.stats[status] === count)
    && cases.every(test => test.attempts.every(result => Number.isInteger(result.retry) && result.retry >= 0
      && Number.isFinite(result.durationMs) && result.durationMs >= 0
      && ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'].includes(result.status)));
  const unreported = cases.filter(test => test.unreported).length;
  const globalErrors = Array.isArray(report?.errors) ? report.errors.length : null;
  return { version: 1, valid, complete: valid && cases.length > 0 && !unreported && globalErrors === 0,
    hasFailures: !valid || !cases.length || !!unreported || globalErrors !== 0 || !!dispositions.unexpected || !!dispositions.flaky,
    // No catalog on setup/collection failure means unknown, not zero expected cases.
    plannedCases: cases.length || null, unreportedCases: cases.length ? unreported : null,
    nativeDispositions: dispositions, globalErrors, cases,
    nativeRunDurationMs: report?.stats?.duration ?? null, bodyEntryProven: false };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [directory, status, ...extra] = process.argv.slice(2);
  try {
    if (!directory || extra.length || !/^\d+$/.test(status)) throw new Error('Expected unit output and native status.');
    const read = async name => {
      try {
        const file = path.join(directory, name), stat = await lstat(file);
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > 67108864) return null;
        return await readFile(file, 'utf8');
      } catch { return null; }
    };
    const json = async name => { try { return JSON.parse(await read(name)); } catch { return null; } };
    let events = [];
    try { events = (await read('progress.jsonl')).trim().split('\n').map(JSON.parse); } catch { /* Retain unavailable/malformed bytes separately. */ }
    const result = unitAccounting(events, await json('vitest.json'), await json('outcomes.json'), Number(status));
    await writeFile(path.join(directory, 'accounting.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    process.exitCode = !result.complete || Number(status) === 0 && result.hasFailures ? 1 : 0;
  } catch {
    console.error('Unit accounting unavailable; never infer complete or passing cases.');
    process.exitCode = 1;
  }
}
