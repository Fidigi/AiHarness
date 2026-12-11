import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile, lstat, statfs, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ciPartitions } from './e2e-suites.mjs';
import { validateInventory, reconcileUnits } from './unit-inventory.mjs';

const receiptFormat = '{"imageId":{{json .Image}},"status":{{json .State.Status}},"exitCode":{{json .State.ExitCode}},"oomKilled":{{json .State.OOMKilled}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}}}';
function execute(command, args, log) {
  return new Promise(resolve => {
    const stream = log ? createWriteStream(log) : undefined;
    let output = '';
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', data => { if (stream) { stream.write(data); process.stdout.write(data); } else output += data; });
    child.stderr.on('data', data => { if (stream) { stream.write(data); process.stderr.write(data); } });
    child.once('error', () => { stream?.end(); resolve({ status: 125, output }); });
    child.once('close', (code, signal) => {
      const status = code ?? (signal === 'SIGINT' ? 130 : 125);
      if (stream) stream.end(() => resolve({ status, output }));
      else resolve({ status, output });
    });
  });
}
const save = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + '\n');
async function availableReport(file) {
  try { const stat = await lstat(file); return stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= 67108864; }
  catch { return false; }
}
function parameters(image, kind, partition) {
  if (!/^sha256:[a-f0-9]{64}$/.test(image) || !['unit', 'e2e'].includes(kind) || !/^[1-4]$/.test(String(partition))) {
    throw new Error('Expected immutable image ID, unit|e2e and partition 1..4.');
  }
  return { image, kind, partition: Number(partition) };
}

export async function prepare(image, kind, partition, output, run = execute) {
  const values = parameters(image, kind, partition);
  if (kind === 'e2e' && (await run(process.execPath, ['.docker/e2e-artifacts.mjs', '--check-tools'])).status) {
    throw new Error('E2E collection tools are unavailable.');
  }
  await mkdir(output); // Refuse existing evidence, never clear another run.
  const plan = { ...values, passes: [1, 2, 3], workers: 1, retries: 0,
    isolation: 'Fresh container per pass; default bridge; no artificial load or host mounts.',
    order: 'Passes 1,2,3 regardless of assertion/native failure; immutable image and ordinary native sequencers. OS cache/load are not reset.',
    preparation: 'Existing E2E product/Demo preparation remains part of each invocation; image is never rebuilt.',
    scope: kind === 'unit' ? `Complete Vitest shard ${partition}/4` : ['standard', ...ciPartitions[values.partition - 1].suites],
    inventory: kind === 'unit' ? 'Native case collection in a separate container before all three passes;hooks/bodies not executed. Import side effects remain isolated.'
      : 'Three planned partition invocations,not independent browser case discovery. Missing native reports stay unavailable.' };
  await save(path.join(output, 'plan.json'), plan);
  const identity = await run('docker', ['image', 'inspect', image, '--format', '{{.Id}}']);
  if (identity.status || identity.output.trim() !== image) throw new Error('Frozen image is unavailable or mismatched.');
  const host = await run('docker', ['info', '--format', '{"serverVersion":{{json .ServerVersion}},"kernel":{{json .KernelVersion}},"os":{{json .OperatingSystem}},"architecture":{{json .Architecture}},"cpus":{{json .NCPU}},"memoryBytes":{{json .MemTotal}}}']);
  if (host.status) throw new Error('Cannot retain runner resource provenance.');
  await writeFile(path.join(output, 'host.json'), host.output);
  if (kind === 'unit') {
    const name = `aih-repro-inventory-${partition}-${process.pid}`;
    let status = 125, created = false, collected = true;
    try {
      status = (await run('docker', ['create', '--pull=never', '--name', name, '-e', 'CI=true', image,
        'node', '.docker/unit-inventory.mjs', String(partition), '/app/test-results/unit-inventory.json'])).status;
      if (!status) {
        created = true;
        status = (await run('docker', ['start', '--attach', name], path.join(output, 'inventory-console.log'))).status;
        const receipt = await run('docker', ['inspect', '--format', receiptFormat, name]);
        if (receipt.status) collected = false;
        else {
          await writeFile(path.join(output, 'inventory-container.json'), receipt.output);
          if (JSON.parse(receipt.output).imageId !== image) collected = false;
        }
        if ((await run('docker', ['cp', `${name}:/app/test-results/unit-inventory.json`,
          path.join(output, 'unit-inventory.json')])).status) collected = false;
      }
    } catch { collected = false; }
    finally { if (created && (await run('docker', ['rm', '-f', name])).status) collected = false; }
    if (!await availableReport(path.join(output, 'unit-inventory.json'))) {
      collected = false;
      await rm(path.join(output, 'unit-inventory.json'), { recursive: true, force: true });
    }
    await save(path.join(output, 'inventory-export.json'), { runnerExitCode: status, collectionFailed: !collected });
    if (status || !collected) throw new Error('Unit discovery failed before any planned test invocation.');
    const inventory = validateInventory(JSON.parse(await readFile(path.join(output, 'unit-inventory.json'), 'utf8')));
    if (inventory.partition !== Number(partition)) throw new Error('Unit inventory partition mismatch.');
  }
}

export async function campaign(output, run = execute) {
  const plan = JSON.parse(await readFile(path.join(output, 'plan.json'), 'utf8'));
  parameters(plan.image, plan.kind, plan.partition);
  if (JSON.stringify(plan.passes) !== '[1,2,3]') throw new Error('Campaign requires exactly three declared passes.');
  const ledger = { image: plan.image, kind: plan.kind, partition: plan.partition,
    passes: plan.passes.map(pass => ({ pass, status: 'not-run' })), status: 1 };
  const ledgerPath = path.join(output, 'campaign.json');
  await writeFile(ledgerPath, JSON.stringify(ledger, null, 2) + '\n', { flag: 'wx' });
  const expectedScope = plan.kind === 'unit' ? `Complete Vitest shard ${plan.partition}/4`
    : ['standard', ...ciPartitions[plan.partition - 1].suites];
  if (JSON.stringify(plan.scope) !== JSON.stringify(expectedScope)) throw new Error('Campaign scope does not match the canonical partition.');
  const inventory = plan.kind === 'unit'
    ? validateInventory(JSON.parse(await readFile(path.join(output, 'unit-inventory.json'), 'utf8'))) : undefined;
  let failed = false;
  for (const row of ledger.passes) {
    const dir = path.join(output, `pass-${row.pass}`);
    await mkdir(dir); // An interrupted/stale campaign cannot be resumed over evidence.
    const space = await statfs(output);
    if (Number(space.bavail) * Number(space.bsize) < 2 * 1024 ** 3) {
      row.reason = 'disk-safety'; failed = true; break;
    }
    const identity = await run('docker', ['image', 'inspect', plan.image, '--format', '{{.Id}}']);
    if (identity.status || identity.output.trim() !== plan.image) {
      row.reason = 'image-unavailable'; failed = true; break;
    }
    row.status = 'running'; await save(ledgerPath, ledger);
    const name = `aih-repro-${plan.kind}-${plan.partition}-${process.pid}-${row.pass}`;
    // Best-effort, value-free metrics. No synthetic load generator; unavailable
    // samples are retained explicitly and never interpreted as a zero load.
    let sampling = false, resourceSamples = 0;
    const sample = async () => {
      if (sampling) return; sampling = true;
      try {
        const result = await run('docker', ['stats', '--no-stream', '--format', '{{json .}}', name]);
        const state = await run('docker', ['inspect', '--format', '{{.State.Status}}', name]);
        const running = !result.status && !state.status && state.output.trim() === 'running';
        await save(path.join(dir, `resources-${Date.now()}.json`), {
          observedAt: new Date().toISOString(), status: result.status, running,
          sample: running ? JSON.parse(result.output) : null,
        });
        if (running) resourceSamples++;
      } catch {
        try { await save(path.join(dir, 'resources-unavailable.json'), { unavailable: true }); } catch { /* Disk failure is reflected by the ledger/next safety check. */ }
      }
      finally { sampling = false; }
    };
    const timer = setInterval(sample, 5000);
    let status = 125, collected = true, created = false;
    try {
      if (plan.kind === 'unit') {
        // Reuse the canonical bounded JSON/container exporter and original exits.
        const result = await run('bash', ['.docker/run-unit.sh', plan.image, name, path.join(dir, 'unit'),
          `--shard=${plan.partition}/4`, '--retry=0'], path.join(dir, 'console.log'));
        status = result.status;
        const receipt = JSON.parse(await readFile(path.join(dir, 'unit/container.json'), 'utf8'));
        const exported = JSON.parse(await readFile(path.join(dir, 'unit/export.json'), 'utf8'));
        if (receipt.imageId !== plan.image || exported.exportFailed || exported.report !== 'copied' || exported.outcomes !== 'copied') collected = false;
      } else {
        const creation = await run('docker', ['create', '--pull=never', '--name', name, '-e', 'CI=true',
          '-e', `COVERAGE_CONTEXT=${process.env.COVERAGE_CONTEXT ?? ''}`, '--shm-size=1g',
          plan.image, 'node', '.docker/run-e2e.mjs', `--ci-partition=${plan.partition}/4`]);
        status = creation.status;
        if (!status) {
          created = true;
          status = (await run('docker', ['start', '--attach', name], path.join(dir, 'console.log'))).status;
          const collection = await run(process.execPath, ['.docker/e2e-artifacts.mjs', name, String(status), dir]);
          const exported = JSON.parse(await readFile(path.join(dir, 'test-results/e2e-export.json'), 'utf8'));
          // A complete collector receipt follows its own container retirement.
          created = false;
          if (exported.runnerExitCode !== status || exported.exportFailed || !exported.requiredReports
            || collection.status !== exported.finalExitCode) collected = false;
          const receipt = await readFile(path.join(dir, 'test-results/e2e-container.json'), 'utf8');
          await writeFile(path.join(dir, 'container.json'), receipt);
          if (JSON.parse(receipt).imageId !== plan.image) collected = false;
          for (const suite of plan.scope) {
            if (!await availableReport(path.join(dir, `test-results/partition-${plan.partition}/${suite}/report.json`))) collected = false;
          }
          if (!await availableReport(path.join(dir, 'test-results/e2e-suites.json'))) collected = false;
        }
      }
    } catch { collected = false; }
    finally {
      clearInterval(timer);
      // Let an in-flight metadata sample finish before publishing this pass.
      while (sampling) await new Promise(resolve => setTimeout(resolve, 10));
      if (created && (await run('docker', ['rm', '-f', name])).status) collected = false;
    }
    if (inventory) {
      let report, outcomes;
      if (await availableReport(path.join(dir, 'unit/vitest.json'))) {
        try { report = JSON.parse(await readFile(path.join(dir, 'unit/vitest.json'), 'utf8')); } catch { /* Retain invalid native bytes,not fabricated case results. */ }
      }
      if (await availableReport(path.join(dir, 'unit/outcomes.json'))) {
        try { outcomes = JSON.parse(await readFile(path.join(dir, 'unit/outcomes.json'), 'utf8')); } catch { /* Missing final states leave cases unreported. */ }
      }
      const accounting = reconcileUnits(inventory, report, outcomes);
      await save(path.join(dir, 'unit-accounting.json'), accounting);
      row.plannedCases = accounting.planned; row.rawReportedCases = accounting.rawReported; row.reportedCases = accounting.reported;
      row.unreportedCases = accounting.missing.length; row.unexpectedCases = accounting.unexpected.length;
      row.reportedFailures = accounting.statuses.failed ?? 0;
      if (accounting.invalidReport || accounting.unhandledErrors || accounting.missing.length || accounting.unexpected.length) collected = false;
    }
    row.status = 'finished'; row.runnerExitCode = status; row.collectionFailed = !collected;
    row.resourceSamples = resourceSamples; row.resourcesUnavailable = resourceSamples === 0;
    row.exitCode = status || (collected && !row.reportedFailures ? 0 : 1);
    failed ||= row.exitCode !== 0;
    await save(ledgerPath, ledger);
  }
  ledger.status = failed || ledger.passes.some(row => row.status !== 'finished') ? 1 : 0;
  await save(ledgerPath, ledger);
  return ledger.status;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const [mode, ...args] = process.argv.slice(2);
    if (mode === 'prepare' && args.length === 4) await prepare(...args);
    else if (mode === 'run' && args.length === 1) process.exitCode = await campaign(args[0]);
    else throw new Error('Expected prepare IMAGE KIND PARTITION OUTPUT or run OUTPUT.');
  } catch {
    console.error('Reproducibility campaign setup/collection failed; retain available plan and receipts.');
    process.exitCode = 1;
  }
}
