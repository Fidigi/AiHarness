import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, lstat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { prepare, campaign } from './run-repro.mjs';
import { ciPartitions } from './e2e-suites.mjs';

const image = `sha256:${'a'.repeat(64)}`;
async function probe(options, check) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-repro-')), output = path.join(root, 'results');
  const calls = []; let pass = 0, inspections = 0, discovering = false;
  const status = () => options.exits?.[pass - 1] ?? 0;
  const run = async (command, args) => {
    calls.push({ command, args });
    if (command === 'bash') {
      pass++; const dir = args[3]; await mkdir(dir);
      await writeFile(path.join(dir, 'container.json'), JSON.stringify({ imageId: image, exitCode: status() }));
      await writeFile(path.join(dir, 'export.json'), JSON.stringify({ runnerExitCode: status(), report: status() === 139 ? 'unavailable' : 'copied',
        outcomes: status() === 139 || options.missingOutcomes ? 'unavailable' : 'copied' }));
      if (status() !== 139) await writeFile(path.join(dir, 'vitest.json'), JSON.stringify({ numTotalTests: 1,
        testResults: [{ name: '/app/synthetic.test.ts', assertionResults: options.partial ? []
          : [{ ancestorTitles: [], title: 'synthetic', status: options.pending ? 'pending' : status() || options.failedCases ? 'failed' : 'passed' }] }] }));
      if (status() !== 139 && !options.missingOutcomes) await writeFile(path.join(dir, 'outcomes.json'), JSON.stringify({
        version: 1, unhandledErrors: options.unhandled ? 1 : 0, cases: options.partial ? []
          : [{ file: '/app/synthetic.test.ts', id: 'one', name: 'synthetic', mode: 'run',
            state: options.pending ? 'pending' : status() || options.failedCases ? 'failed' : 'passed' }],
      }));
      return { status: status(), output: '' };
    }
    if (command === process.execPath && args[0] === '.docker/e2e-artifacts.mjs') {
      if (args[1] === '--check-tools') return { status: options.toolsMissing ? 1 : 0, output: '' };
      if (options.collectorMissing) return { status: 125, output: '' };
      const dir = path.join(args[3], 'test-results'); await mkdir(dir, { recursive: true });
      await mkdir(path.join(args[3], 'playwright-report'), { recursive: true });
      await writeFile(path.join(dir, 'e2e-container.json'), JSON.stringify({ imageId: options.mismatch ? 'other-image' : image, exitCode: status() }));
      await writeFile(path.join(dir, 'e2e-export.json'), JSON.stringify({ runnerExitCode: status(), exportFailed: !!options.missing,
        requiredReports: !options.missing, finalExitCode: status() || (options.missing ? 1 : 0) }));
      await writeFile(path.join(dir, 'e2e-suites.json'), '{"status":0}');
      for (const name of ['standard', ...ciPartitions[(options.partition ?? 1) - 1].suites]) {
        const report = path.join(dir, `partition-${options.partition ?? 1}/${name}`); await mkdir(report, { recursive: true });
        if (!(options.missing && name === 'standard')) await writeFile(path.join(report, 'report.json'), '{"stats":{"expected":1}}');
      }
      return { status: status() || (options.missing ? 1 : 0), output: '' };
    }
    if (args[0] === 'image') return { status: 0, output: ++inspections === options.disappearAt ? 'unavailable' : image };
    if (args[0] === 'info') return { status: 0, output: '{"cpus":4,"memoryBytes":7000000000}' };
    if (args[0] === 'create') {
      discovering = args.includes('.docker/unit-inventory.mjs');
      if (!discovering) pass++;
      return { status: options.createExit ?? 0, output: '' };
    }
    if (args[0] === 'start') return { status: discovering ? options.discoveryExit ?? 0 : status(), output: '' };
    if (args[0] === 'inspect') return { status: 0, output: JSON.stringify({ imageId: options.mismatch ? 'other-image' : image, exitCode: status() }) };
    if (args[0] === 'cp') {
      const dir = args.at(-1);
      if (args[1].endsWith('/unit-inventory.json')) {
        if (options.inventoryLink) { await symlink('/nonexistent/synthetic-credential-store', dir); return { status: 0, output: '' }; }
        await writeFile(dir, JSON.stringify({ complete: true, partition: options.partition ?? 1,
          modules: [{ file: '/app/synthetic.test.ts', collectionFailed: false,
            cases: [{ id: 'one', name: 'synthetic', mode: 'run' }] }] }));
        return { status: 0, output: '' };
      }
      throw new Error('E2E evidence must use the shared bounded collector, not raw Docker copy.');
    }
    return { status: 0, output: '' };
  };
  try { await check({ root, output, calls, run }); }
  finally { await rm(root, { recursive: true, force: true }); }
}

test('unit first failure survives two later greens on the exact frozen image', async () => {
  await probe({ exits: [1, 0, 0], partition: 3 }, async ({ output, calls, run }) => {
    await prepare(image, 'unit', '3', output, run); assert.equal(await campaign(output, run), 1);
    const result = JSON.parse(await readFile(path.join(output, 'campaign.json')));
    assert.deepEqual(result.passes.map(p => p.runnerExitCode), [1, 0, 0]);
    const units = calls.filter(c => c.command === 'bash'); assert.equal(units.length, 3);
    assert(units.every(c => c.args[1] === image));
    assert(units.every(c => c.args.slice(-2).join(' ') === '--shard=3/4 --retry=0'));
    assert.equal(new Set(units.map(c => c.args[2])).size, 3);
    assert(result.passes.every(p => p.resourcesUnavailable && p.resourceSamples === 0));
  });
});

test('simulated native139 keeps unavailable evidence and cannot become a green campaign', async () => {
  await probe({ exits: [139, 0, 0] }, async ({ output, run }) => {
    await prepare(image, 'unit', 1, output, run); assert.equal(await campaign(output, run), 1);
    const result = JSON.parse(await readFile(path.join(output, 'campaign.json')));
    assert.deepEqual(result.passes.map(p => p.exitCode), [139, 0, 0]);
    assert.equal(result.passes[0].collectionFailed, true);
    assert.equal(result.passes[0].reportedCases, null); assert.equal(result.passes[0].unreportedCases, 1);
    assert(result.passes.slice(1).every(p => !p.collectionFailed && p.reportedCases === 1));
    assert.equal(JSON.parse(await readFile(path.join(output, 'pass-1/unit/export.json'))).report, 'unavailable');
  });
});

test('unit discovery failure stops before bodies and partial nominal success remains failed', async () => {
  await probe({ discoveryExit: 139 }, async ({ output, calls, run }) => {
    await assert.rejects(prepare(image, 'unit', 1, output, run));
    const receipt = JSON.parse(await readFile(path.join(output, 'inventory-export.json')));
    assert.equal(receipt.runnerExitCode, 139); assert(!calls.some(c => c.command === 'bash'));
  });
  await probe({ inventoryLink: true }, async ({ output, calls, run }) => {
    await assert.rejects(prepare(image, 'unit', 1, output, run));
    await assert.rejects(lstat(path.join(output, 'unit-inventory.json')));
    assert(!calls.some(c => c.command === 'bash'));
  });
  for (const failure of [{ partial: true }, { pending: true }, { missingOutcomes: true }]) await probe(failure, async ({ output, run }) => {
    await prepare(image, 'unit', 1, output, run); assert.equal(await campaign(output, run), 1);
    const result = JSON.parse(await readFile(path.join(output, 'campaign.json')));
    assert(result.passes.every(p => p.runnerExitCode === 0 && p.unreportedCases === 1 && p.collectionFailed));
    if (failure.pending) assert(result.passes.every(p => p.rawReportedCases === 1 && p.reportedCases === 0));
    if (failure.missingOutcomes) assert(result.passes.every(p => p.reportedCases === null));
  });
  await probe({ failedCases: true }, async ({ output, run }) => {
    await prepare(image, 'unit', 1, output, run); assert.equal(await campaign(output, run), 1);
    const result = JSON.parse(await readFile(path.join(output, 'campaign.json')));
    assert(result.passes.every(p => p.runnerExitCode === 0 && p.reportedFailures === 1 && !p.collectionFailed && p.exitCode === 1));
  });
  await probe({ unhandled: true }, async ({ output, run }) => {
    await prepare(image, 'unit', 1, output, run); assert.equal(await campaign(output, run), 1);
    const result = JSON.parse(await readFile(path.join(output, 'campaign.json')));
    assert(result.passes.every(p => p.runnerExitCode === 0 && p.reportedCases === 1 && p.collectionFailed));
  });
});

test('all four E2E partitions use complete canonical ownership in three fresh containers', async () => {
  for (const partition of [1, 2, 3, 4]) await probe({ partition }, async ({ output, calls, run }) => {
    await prepare(image, 'e2e', partition, output, run); assert.equal(await campaign(output, run), 0);
    const creates = calls.filter(c => c.args[0] === 'create'); assert.equal(creates.length, 3);
    assert(creates.every(c => c.args.includes('--pull=never') && c.args.includes('--shm-size=1g')));
    assert(creates.every(c => c.args.slice(-3).join(' ') === `node .docker/run-e2e.mjs --ci-partition=${partition}/4`));
    assert(creates.every(c => c.args.includes(image) && !c.args.some(a => /--grep|--last-failed|--update/.test(a))));
    const collectors = calls.filter(c => c.command === process.execPath && c.args[0] === '.docker/e2e-artifacts.mjs' && c.args[1] !== '--check-tools');
    assert.equal(collectors.length, 3);
    assert.equal(calls.filter(c => c.args[0] === 'rm').length, 0); // Collector owns successful retirement.
  });
});

test('E2E missing report or wrong container identity fails even nominal runner success', async () => {
  for (const failure of [{ missing: true }, { mismatch: true }, { collectorMissing: true }]) await probe(failure, async ({ output, run }) => {
    await prepare(image, 'e2e', 1, output, run); assert.equal(await campaign(output, run), 1);
    const result = JSON.parse(await readFile(path.join(output, 'campaign.json')));
    assert(result.passes.every(p => p.runnerExitCode === 0 && p.collectionFailed && p.exitCode === 1));
  });
});

test('immutable identity loss stops safely and records remaining passes as not-run', async () => {
  await probe({ toolsMissing: true }, async ({ output, calls, run }) => {
    await assert.rejects(prepare(image, 'e2e', 1, output, run), /collection tools/);
    assert(!calls.some(c => c.args[0] === 'create'));
  });
  await probe({ disappearAt: 2 }, async ({ output, calls, run }) => {
    await prepare(image, 'unit', 1, output, run); assert.equal(await campaign(output, run), 1);
    const result = JSON.parse(await readFile(path.join(output, 'campaign.json')));
    assert(result.passes.every(p => p.status === 'not-run')); assert.equal(result.passes[0].reason, 'image-unavailable');
    assert(!calls.some(c => c.command === 'bash' || (c.args[0] === 'create' && !c.args.includes('.docker/unit-inventory.mjs'))));
    assert.equal(calls.filter(c => c.args[0] === 'create' && c.args.includes('.docker/unit-inventory.mjs')).length, 1);
  });
});

test('invalid selectors and stale plan/ledger never overwrite earlier evidence', async () => {
  await probe({}, async ({ root, output, run }) => {
    for (const args of [['mutable:tag', 'unit', 1], [image, 'other', 1], [image, 'unit', 0]]) {
      await assert.rejects(prepare(...args, output, run));
    }
    await prepare(image, 'unit', 1, output, run); const original = await readFile(path.join(output, 'plan.json'));
    await assert.rejects(prepare(image, 'unit', 1, output, run)); assert.deepEqual(await readFile(path.join(output, 'plan.json')), original);
    assert.equal(await campaign(output, run), 0); const result = await readFile(path.join(output, 'campaign.json'));
    await assert.rejects(campaign(output, run)); assert.deepEqual(await readFile(path.join(output, 'campaign.json')), result);
    assert(output.startsWith(root));
  });
});

test('manual workflow freezes one archive, publishes plans first and preserves failed matrices', async () => {
  const source = await readFile('.github/workflows/ci.yml', 'utf8');
  assert.match(source, /reproducibility:\n[\s\S]*type: boolean\n        default: false/);
  assert.match(source, /contents: read/); assert.doesNotMatch(source, /pull_request_target|contents: write/);
  const ordinary = source.slice(0, source.indexOf('  repro-image:'));
  assert.equal((ordinary.match(/if: \$\{\{ !inputs.reproducibility \}\}/g) ?? []).length, 4);
  assert.match(ordinary, /Excluded ordinary CI gate/);
  const repeated = source.slice(source.indexOf('  repro-test:'), source.indexOf('  repro-success:'));
  assert.match(repeated, /fail-fast: false/); assert.match(repeated, /kind: \[unit, e2e\]/); assert.match(repeated, /partition: \[1, 2, 3, 4\]/);
  assert.match(repeated, /sha256sum --check archive.sha256/); assert.doesNotMatch(repeated, /docker build|make test-e2e|make test /);
  assert(repeated.indexOf('Publish plan before') < repeated.indexOf('Execute exactly three'));
  assert.match(repeated, /if: \$\{\{ !cancelled\(\) \}\}/); assert.match(repeated, /github.run_attempt/);
  assert.match(source, /needs: \[repro-image, repro-test\]/);
  for (const file of ['.docker/run-repro.mjs', '.docker/run-repro.test.mjs']) assert((await readFile(file)).length > 0);
});
