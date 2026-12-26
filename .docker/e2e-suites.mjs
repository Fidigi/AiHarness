import { mkdir, rename, writeFile } from 'node:fs/promises';
import { attempt } from './test-accounting.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// These files require their owning production-preview or independent static host.
// They are excluded from Vite development discovery, never from the full runner.
export const dedicatedSpecs = Object.freeze([
  'interaction-single-asset-load.spec.ts', 'interaction-queue.spec.ts',
  'interaction-admission.spec.ts', 'interaction-asset-load.spec.ts',
  'settings-locale-asset-load.spec.ts', 'workspace-asset-load.spec.ts',
  'pane-lifetime.spec.ts', 'linked-modal-boundary.spec.ts',
  'tool-progress.spec.ts', 'demo.spec.ts',
]);
export const suites = Object.freeze([
  ['standard', 'playwright.config.ts'],
  ['interactions', 'e2e/interaction-queue.config.ts'],
  ['locale', 'e2e/settings-locale-asset-load.config.ts'],
  ['workspace', 'e2e/workspace-asset-load.config.ts'],
  ['pane', 'e2e/pane-lifetime.config.ts'],
  ['linked', 'e2e/linked-modal-boundary.config.ts'],
  ['title', 'e2e/session-title-production.config.ts'],
  ['progress', 'e2e/tool-progress.config.ts'],
  ['demo', 'demo/playwright.config.ts'],
].map(([name, config]) => Object.freeze({ name, config })));

// Each CI job has its own checkout/container/server/quota. Only the standard
// fullyParallel suite is sharded; serial/owning-host suites stay whole.
export const ciPartitions = Object.freeze([
  ['interactions'],
  ['linked', 'pane'],
  ['locale', 'workspace', 'title'],
  ['progress', 'demo'],
].map((names, index) => Object.freeze({
  index: index + 1, total: 4, suites: Object.freeze(names),
})));

// Pull requests reuse the validated CI-01 layout: five Standard shards and Progress alone.
export const ciBrowserPilotPartitions = Object.freeze([
  [],
  ['demo', 'title'],
  [],
  ['pane', 'locale'],
  ['linked', 'interactions', 'workspace'],
  ['progress'],
].map((names, index) => Object.freeze({
  index: index + 1, total: 6, suites: Object.freeze(names),
  standardShard: index < 5 ? `${index + 1}/5` : null,
})));

async function execute(command, args, env) {
  // Only the Docker dispatcher needs the Linux supervisor, not host report readers.
  const { spawnOwned } = await import('../tests/fixtures/owned-process.mjs');
  try {
    // Wait for detached preview servers to retire before another suite binds their ports.
    const { code, signal } = await spawnOwned(command, args, {
      cwd: process.cwd(), stdio: 'inherit', env: { ...process.env, ...env },
    }).result;
    if (signal) console.error(`E2E subprocess terminated by ${signal} (exitCode=null).`);
    return { status: code ?? (signal === 'SIGINT' ? 130 : 1), code, signal };
  } catch (error) {
    // Never put argv, paths, environment or the native error message in reports.
    if (error.process?.phase === 'retirement' && !error.code) {
      console.error('E2E subprocess retirement could not be verified.');
      return { status: 1, code: null, signal: null };
    }
    const spawnErrorCode = typeof error.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
      ? error.code : 'UNKNOWN';
    console.error(`E2E subprocess could not start (${spawnErrorCode}).`);
    return { status: 1, code: null, signal: null, spawnErrorCode };
  }
}

/** No arguments runs every whole-file lifetime. Explicit arguments retain focused
 * Playwright operation; --ci-partition=N/4 or N/6 selects a complete isolated CI job. */
export async function runE2e(args, run = execute, publish = async () => {}) {
  const owners = args.filter(arg => arg.startsWith('--suite'));
  const owner = owners.length === 1 && /^--suite=([a-z]+)$/.exec(owners[0])?.[1];
  if (owners.length && (!owner || !suites.some(suite => suite.name === owner)
    || args.some(arg => arg.startsWith('--ci-partition') || arg === '--all-suites'))) {
    throw new Error('Expected exactly one declared --suite=owner, without aggregate/partition selectors');
  }
  const selectors = args.filter(arg => arg.startsWith('--ci-partition'));
  let partition;
  if (selectors.length) {
    const match = selectors.length === 1 && /^--ci-partition=([1-6])\/([46])$/.exec(selectors[0]);
    if (!match || Number(match[1]) > Number(match[2])) throw new Error('Expected exactly one --ci-partition=N/4 or N/6 within its matrix');
    partition = (match[2] === '6' ? ciBrowserPilotPartitions : ciPartitions)[Number(match[1]) - 1];
  }
  const flags = args.filter(arg => arg !== '--all-suites' && !selectors.includes(arg) && !owners.includes(arg));
  if (owner && flags.some(arg => arg !== '--list' && !/^--reporter=\S+$/.test(arg))) {
    throw new Error('Whole-suite selection cannot filter or override owning configuration, workers or retries');
  }
  if (partition && (args.includes('--all-suites')
    || flags.some(arg => arg !== '--list' && !/^--reporter=\S+$/.test(arg)))) {
    throw new Error('CI partitions cannot filter tests or override owning configurations, shards, workers or retries');
  }
  const all = !!owner || !!partition || args.length === 0 || args.includes('--all-suites');
  if (all && flags.some(arg => arg === '--config' || arg.startsWith('--config='))) {
    throw new Error('--all-suites cannot replace the owning configurations');
  }
  const plan = owner ? suites.filter(suite => suite.name === owner) : partition ? suites.filter(suite =>
    (suite.name === 'standard' && partition.standardShard !== null) || partition.suites.includes(suite.name))
    : all ? suites : [{ name: 'focused' }];
  const results = [], phases = [];
  const receipt = { version: 1, attempt: attempt(), status: 1, finished: false,
    plannedSuites: plan.map(suite => suite.name), results, phases,
    ...(partition ? { partition: { index: partition.index, total: partition.total } } : {}) };
  await publish(receipt); // Persist the invocation plan before preparation, not after bodies.
  const finish = async status => {
    receipt.status = status; receipt.finished = true;
    receipt.uninvokedSuites = receipt.plannedSuites.filter(name => !phases.some(phase => phase.kind === 'browser' && phase.owner === name));
    await publish(receipt); return receipt;
  };
  // Keep numeric injected runners compatible, but preserve real process evidence.
  const invoke = async (command, argv, env, kind, owner = null) => {
    const phase = { kind, owner, state: 'running', startedAt: new Date().toISOString() };
    phases.push(phase); await publish(receipt);
    const start = performance.now();
    const result = await run(command, argv, env);
    const outcome = typeof result === 'number' ? { status: result } : result;
    Object.assign(phase, { state: 'finished', finishedAt: new Date().toISOString(),
      controllerWaitDurationMs: performance.now() - start, ...outcome });
    await publish(receipt); return outcome;
  };
  const build = await invoke('npm', ['run', 'build'], {}, 'build');
  if (build.status) { results.push({ name: 'build', ...build }); return finish(build.status); }
  for (const { name, config } of plan) {
    const artifact = `${partition ? `partition-${partition.index}/` : ''}${name}`;
    // Reporter environment paths must be absolute: JSON resolves relative names
    // from each config directory, which would strand preview/demo reports outside
    // the directories collected by Make and uploaded by GitHub.
    const env = { PLAYWRIGHT_HTML_OUTPUT_DIR: path.resolve(`playwright-report/${artifact}`),
      PLAYWRIGHT_JSON_OUTPUT_NAME: path.resolve(`test-results/${artifact}/report.json`) };
    if (name === 'demo' || config === 'demo/playwright.config.ts'
      || flags.some(arg => arg.includes('demo/playwright.config'))) {
      env.DEMO_BASE = process.env.DEMO_BASE ?? '/AiHarness/';
      // Policy tests build several bases. Rebuild the selected base last.
      const preparation = [
        [process.execPath, ['--test', 'demo/tests/demo.test.mjs']],
        [process.execPath, ['--test', '.docker/test-fonts.test.mjs']],
        [process.execPath, ['scripts/run-typescript.mjs', '--noEmit', '-p', 'demo/tsconfig.json']],
        [process.execPath, ['demo/scripts/build.mjs']],
      ];
      let failed;
      for (const [index, [command, argv]] of preparation.entries()) {
        const outcome = await invoke(command, argv, env, ['policy', 'fonts', 'types', 'demo-build'][index], name);
        if (outcome.status) { failed = outcome; break; }
      }
      if (failed) { results.push({ name, ...failed }); continue; }
    }
    const shard = partition && name === 'standard' ? partition.standardShard ?? `${partition.index}/${partition.total}` : undefined;
    // Cancellation can lose the first Standard report at either CI width.
    if (shard === '1/4' || shard === '1/5') env.AIH_E2E_CASE_PROGRESS = '1';
    console.log(`E2E suite: ${name}${shard ? ` (shard ${shard})` : ''}`);
    // Scope the existing TypeScript JIT mitigation to Playwright's own transform
    // host, not application servers or Chromium. Native exits remain failures.
    const outcome = await invoke(process.execPath, [
      '--no-maglev', '--no-turbofan', 'node_modules/@playwright/test/cli.js', 'test',
      ...(config ? [`--config=${config}`] : []), ...flags,
      ...(shard ? [`--shard=${shard}`] : []),
      ...(partition ? ['--update-snapshots=none'] : []),
      '--workers=1', '--retries=0', ...(all ? [`--output=test-results/${artifact}`] : []),
    ], env, 'browser', name);
    results.push({ name, ...outcome, ...(shard ? { shard } : {}) });
  }
  return finish(results.find(result => result.status)?.status ?? 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const result = await runE2e(process.argv.slice(2), execute, async receipt => {
    await mkdir('test-results', { recursive: true });
    const temporary = `test-results/.e2e-suites-${receipt.attempt.invocationId}.tmp`;
    await writeFile(temporary, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    await rename(temporary, 'test-results/e2e-suites.json');
  });
  process.exitCode = result.status;
}
