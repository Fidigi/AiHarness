import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { globSync } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const validContext = value => /^[a-f0-9]{40}:\d+:\d+$/.test(value ?? '');
async function bytes(file) {
  const stat = await lstat(file);
  assert.ok(stat.isFile() && stat.nlink === 1 && stat.size <= 67108864, 'Unsafe coverage input.');
  return readFile(file);
}
const json = async file => JSON.parse(await bytes(file));
export async function manifest(root, config) {
  const list = (include, exclude) => [...globSync(include, { cwd: root, exclude })].sort();
  const tests = list(config.test.include, config.test.exclude);
  const sources = list(config.test.coverage.include, config.test.coverage.exclude);
  assert.ok(tests.length && sources.length);
  const hash = createHash('sha256');
  for (const file of [...new Set([...tests, ...sources, 'package.json', 'package-lock.json',
    'vitest.config.ts', 'vitest.coverage-ci.config.ts', '.docker/coverage-ci.mjs', '.docker/coverage-shard.mjs'])].sort()) {
    hash.update(file + '\0'); hash.update(await bytes(path.join(root, file))); hash.update('\0');
  }
  return { root: path.resolve(root), tests, sources, digest: hash.digest('hex') };
}

// Corroborate public terminal states with untouched native JSON, not success:true.
function terminalCases(report, outcomes, files) {
  assert.equal(outcomes.version, 1); assert.equal(outcomes.unhandledErrors, 0);
  assert.ok(Array.isArray(report.testResults) && Array.isArray(outcomes.cases));
  assert.deepEqual(report.testResults.map(f => f.name).sort(), [...files].sort());
  const names = new Map(), ids = new Set(); let total = 0, failed = 0;
  for (const file of report.testResults) for (const test of file.assertionResults) {
    assert.ok(['passed', 'failed', 'pending', 'skipped', 'todo'].includes(test.status));
    const key = JSON.stringify([file.name, [...test.ancestorTitles, test.title].join(' > '), test.status]);
    names.set(key, (names.get(key) ?? 0) + 1); total++;
  }
  for (const test of outcomes.cases) {
    assert.ok(['passed', 'failed', 'skipped'].includes(test.state));
    if (test.state === 'failed') failed++;
    const id = JSON.stringify([test.file, test.id]); assert.ok(!ids.has(id)); ids.add(id);
    const statuses = test.state === 'skipped' ? ['pending', 'skipped', 'todo'] : [test.state];
    const key = statuses.map(s => JSON.stringify([test.file, test.name, s])).find(k => names.get(k) > 0);
    assert.ok(key); names.set(key, names.get(key) - 1);
  }
  assert.equal(outcomes.cases.length, total); assert.equal(report.numTotalTests, total);
  assert.ok([...names.values()].every(n => n === 0));
  assert.equal(report.numFailedTests, failed);
  return { total, failed };
}
export async function validateInputs(input, context, expected) {
  assert.ok(validContext(context));
  const attempt = context.split(':')[2], folders = Array.from({ length: 4 }, (_, i) => `unit-results-partition-${i + 1}-attempt-${attempt}`);
  assert.deepEqual((await readdir(input)).sort(), folders);
  const assigned = new Set(), blobs = [], timings = []; let cases = 0, failedCases = 0; let version;
  for (const [i, folder] of folders.entries()) {
    const children = await readdir(path.join(input, folder));
    assert.equal(children.length, 1); assert.match(children[0], /^\d+$/);
    const directory = path.join(input, folder, children[0]), coverage = path.join(directory, 'coverage');
    const meta = await json(path.join(coverage, 'shard.json'));
    assert.equal(meta.version, 1); assert.equal(meta.context, context); assert.equal(meta.root, expected.root);
    assert.equal(meta.digest, expected.digest); assert.equal(meta.shard.index, i + 1); assert.equal(meta.shard.count, 4);
    assert.ok(typeof meta.vitestVersion === 'string'); version ??= meta.vitestVersion; assert.equal(meta.vitestVersion, version);
    assert.ok(Number.isFinite(meta.startedAt) && Number.isFinite(meta.finishedAt) && meta.finishedAt >= meta.startedAt);
    assert.deepEqual(meta.discoveredFiles, expected.tests);
    assert.ok(Array.isArray(meta.files) && meta.files.length);
    for (const file of meta.files) { assert.ok(expected.tests.includes(file) && !assigned.has(file)); assigned.add(file); }
    const disposition = await json(path.join(directory, 'export.json')), container = await json(path.join(directory, 'container.json'));
    assert.ok([0, 1].includes(disposition.runnerExitCode)); assert.equal(disposition.exportFailed, false);
    assert.equal(disposition.report, 'copied'); assert.equal(disposition.outcomes, 'copied'); assert.equal(disposition.coverage, 'partial');
    assert.equal(container.exitCode, disposition.runnerExitCode); assert.equal(container.oomKilled, false);
    const terminal = terminalCases(await json(path.join(directory, 'vitest.json')), await json(path.join(directory, 'outcomes.json')),
      meta.files.map(file => path.join(expected.root, file)));
    // Exit1 is diagnostic input only when every result is terminal and at least
    // one failed case is corroborated. Setup/native-loss exits are not waived.
    assert.equal(disposition.runnerExitCode, terminal.failed ? 1 : 0);
    cases += terminal.total; failedCases += terminal.failed;
    const blob = path.join(coverage, 'blob.json'), content = await bytes(blob);
    assert.ok(content.length > 0); assert.equal(createHash('sha256').update(content).digest('hex'), meta.blobSha256);
    blobs.push(blob);
    timings.push({ partition: i + 1, runnerExitCode: disposition.runnerExitCode, failedCases: terminal.failed,
      containerSeconds: (Date.parse(container.finishedAt) - Date.parse(container.startedAt)) / 1000 });
    assert.ok(Number.isFinite(timings.at(-1).containerSeconds) && timings.at(-1).containerSeconds >= 0);
  }
  assert.deepEqual([...assigned].sort(), expected.tests);
  return { blobs, cases, failedCases, timings, version };
}

export function summary(data, sources, root) {
  assert.deepEqual(Object.keys(data).filter(f => f !== 'total').sort(), sources.map(f => path.join(root, f)).sort());
  const metrics = ['statements', 'branches', 'functions', 'lines'], packages = {};
  for (const name of ['core', 'cli', 'server', 'web']) {
    const result = Object.fromEntries(metrics.map(m => [m, { total: 0, covered: 0 }]));
    for (const file of sources.filter(f => f.startsWith(`packages/${name}/src/`))) for (const metric of metrics) {
      const value = data[path.join(root, file)][metric];
      assert.ok(Number.isInteger(value.total) && Number.isInteger(value.covered) && value.covered >= 0 && value.covered <= value.total);
      result[metric].total += value.total; result[metric].covered += value.covered;
    }
    packages[name] = result;
  }
  for (const metric of metrics) {
    assert.equal(Object.values(packages).reduce((n, p) => n + p[metric].total, 0), data.total[metric].total);
    assert.equal(Object.values(packages).reduce((n, p) => n + p[metric].covered, 0), data.total[metric].covered);
  }
  const percent = v => v.total ? `${(100 * v.covered / v.total).toFixed(2)}% (${v.covered}/${v.total})` : 'n/a (0/0)';
  return ['# Opt-in unit coverage', '', 'In-process TS/TSX only; not browser/installed-child instrumentation.', '',
    '| Scope | Statements | Branches | Functions | Lines |', '|---|---|---|---|---|',
    ...Object.entries({ total: data.total, ...packages }).map(([name, values]) => `| ${name} | ${metrics.map(m => percent(values[m])).join(' | ')} |`)].join('\n') + '\n';
}

export function mergeExitCode(result, failedCases) {
  return (result.code ?? 1) || (failedCases ? 1 : 0);
}

async function merge(input, output) {
  const root = process.cwd(), context = process.env.COVERAGE_CONTEXT;
  const { default: config } = await import(pathToFileURL(path.join(root, 'vitest.config.ts')).href);
  const expected = await manifest(root, config), validated = await validateInputs(input, context, expected);
  const blobs = path.join(root, 'coverage-merge-blobs'); await mkdir(blobs);
  for (const [i, file] of validated.blobs.entries()) await copyFile(file, path.join(blobs, `blob-${i + 1}.json`));
  const started = Date.now();
  const result = await new Promise(resolve => {
    const child = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', '--merge-reports=' + blobs, '--coverage',
      '--coverage.reportsDirectory=' + output, ...['json', 'json-summary', 'html', 'lcov'].map(name => '--coverage.reporter=' + name)], { stdio: 'inherit' });
    child.once('error', () => resolve({ code: null, signal: null, spawnFailed: true }));
    child.once('close', (code, signal) => resolve({ code, signal, spawnFailed: false }));
  });
  process.exitCode = mergeExitCode(result, validated.failedCases);
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, 'merge.json'), JSON.stringify({ kind: 'coverage-merge-replay', context, ...result,
    exitCode: process.exitCode, diagnostic: validated.failedCases > 0, failedTerminalCases: validated.failedCases,
    elapsedSeconds: (Date.now() - started) / 1000, reportedTerminalCases: validated.cases, timings: validated.timings }) + '\n');
  // Threshold failure still leaves the native reports; do not erase its exit.
  const text = summary(await json(path.join(output, 'coverage-summary.json')), expected.sources, root);
  const status = validated.failedCases
    ? `**DIAGNOSTIC ONLY: ${validated.failedCases} failed terminal test(s). Tests and CI remain failed.**`
    : 'All input test cases are terminal with no failed cases; coverage thresholds remain required.';
  await writeFile(path.join(output, 'summary.md'), status + '\n\n' + text +
    `\nContext: \`${context}\`. Native merge code: ${result.code}; signal: ${result.signal}; final exit: ${process.exitCode}.\n` +
    'A nonzero native merge exit alone does not distinguish replayed test failures from threshold failures.\n\n' +
    '| Partition | Native test exit | Failed cases | Container seconds (tests + coverage) |\n|---|---|---|---|\n' +
    validated.timings.map(t => `| ${t.partition} | ${t.runnerExitCode} | ${t.failedCases} | ${t.containerSeconds.toFixed(3)} |`).join('\n') + '\n');
  process.exitCode = mergeExitCode(result, validated.failedCases);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [command, input, output, ...extra] = process.argv.slice(2);
  if (command !== 'merge' || !input || !output || extra.length) process.exitCode = 2;
  else await merge(path.resolve(input), path.resolve(output)).catch(() => {
    console.error('CI coverage merge incomplete or invalid; retain native receipts, never infer complete coverage.'); process.exitCode ||= 1;
  });
}
