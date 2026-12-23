import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, readFile, symlink, rm, access } from 'node:fs/promises';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateInventory, reconcileUnits } from './unit-inventory.mjs';
import { unitAccounting } from './test-accounting.mjs';

const inventory = { complete: true, partition: 1, modules: [{ file: '/app/a.test.ts', collectionFailed: false,
  cases: [ ['one', 'same', 'run'], ['two', 'same', 'run'], ['skip', 'skip', 'skip'], ['todo', 'todo', 'todo'] ]
    .map(([id, title, mode]) => ({ id, name: `literal > suite > ${title}`, mode })) }] };
const report = titles => ({ numTotalTests: titles.length, testResults: [{ name: '/app/a.test.ts',
  assertionResults: titles.map(([title, status]) => ({ ancestorTitles: ['literal > suite'], title, status })) }] });
const outcomes = states => ({ version: 1, unhandledErrors: 0,
  cases: inventory.modules[0].cases.slice(0, states.length).map((c, i) => ({ file: '/app/a.test.ts', ...c, state: states[i] })) });

for (const loss of [false, true]) test(`native collection and final states preserve ${loss ? 'worker-loss uncertainty' : 'duplicates,skip,todo,runtime-skip and failure'}`, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-native-inventory-'));
  try {
    await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    await symlink(path.resolve('node_modules'), path.join(root, 'node_modules'), 'dir');
    const marker = name => JSON.stringify(path.join(root, name));
    const source = `import {describe,it,beforeAll,expect} from 'vitest';
import {writeFileSync} from 'node:fs';
writeFileSync(${marker('imported')}, 'yes');
beforeAll(()=>writeFileSync(${marker('hook-ran')}, 'yes'));
${loss ? `it.skip('skip',()=>{});it.todo('todo');
it('controlled own-worker SIGKILL',()=>{writeFileSync(${marker('kill-enter')},'yes');process.kill(process.pid,'SIGKILL');});
it('unreported after worker loss',()=>writeFileSync(${marker('late-body')},'unexpected'));`
      : `describe('literal > suite',()=>{
 it.each([1,1])('same %s',()=>writeFileSync(${marker('body-ran')},'yes'));
 it.skip('skip',()=>{});it.todo('todo');
 it('runtime skip',context=>context.skip());
 it('controlled assertion failure',()=>expect(1).toBe(2));
});`}`;
    // Native sharding rejects fewer input files than the four declared shards.
    for (let n = 0; n < 4; n++) await writeFile(path.join(root, `fixture-${n}.test.mjs`), source);
    const output = path.join(root, 'inventory.json');
    const execute = promisify(execFile), options = { cwd: root, env: { ...process.env, CI: 'true' }, timeout: 30000 };
    await execute(process.execPath, [fileURLToPath(new URL('./unit-inventory.mjs', import.meta.url)), '1', output], options);
    const result = validateInventory(JSON.parse(await readFile(output, 'utf8')));
    assert.equal(result.modules.length, 1); assert.equal(result.modules[0].cases.length, loss ? 4 : 6);
    assert.deepEqual(result.modules[0].cases.map(c => c.mode), loss ? ['skip', 'todo', 'run', 'run'] : ['run', 'run', 'skip', 'todo', 'run', 'run']);
    if (!loss) assert.equal(result.modules[0].cases[0].name, result.modules[0].cases[1].name);
    await access(path.join(root, 'imported'));
    await assert.rejects(access(path.join(root, 'hook-ran'))); await assert.rejects(access(path.join(root, 'body-ran')));
    const { code: nativeExit, signal, killed } = await execute(process.execPath, [path.resolve('node_modules/vitest/vitest.mjs'), 'run', '--shard=1/4',
      '--maxWorkers=1', '--retry=0', '--reporter=json', `--reporter=${fileURLToPath(new URL('./unit-outcomes.mjs', import.meta.url))}`,
      `--outputFile.json=${path.join(root, 'native.json')}`], options).then(() => ({ code: 0 }), error => error);
    assert.equal(nativeExit, 1, JSON.stringify({ code: nativeExit, signal: signal ?? null, killed: killed === true }));
    const native = JSON.parse(await readFile(path.join(root, 'native.json'), 'utf8'));
    const terminal = JSON.parse(await readFile(path.join(root, 'test-results/unit/outcomes.json'), 'utf8'));
    const accounting = reconcileUnits(result, native, terminal);
    const progress = (await readFile(path.join(root, 'test-results/unit/progress.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    const observed = unitAccounting(progress, native, terminal, nativeExit);
    const plan = progress.find(event => event.kind === 'plan');
    assert.equal(plan.discoveredFiles.length, 4); assert.equal(plan.files.length, 1);
    assert.deepEqual(plan.shard, { index: 1, count: 4 });
    assert.equal(observed.complete, !loss); assert.equal(observed.hasFailures, true);
    assert.equal(observed.plannedCases, loss ? 4 : 6); assert.equal(observed.bodyEntryProven, false);
    assert.equal(observed.timingsComplete, true);
    assert.equal(accounting.invalidReport, false); assert.deepEqual(accounting.unexpected, []);
    await access(path.join(root, 'hook-ran'));
    if (loss) {
      assert.equal(native.success, true); assert.equal(terminal.unhandledErrors, 1);
      assert.equal(accounting.rawReported, 4); assert.equal(accounting.reported, 2);
      assert.deepEqual(accounting.statuses, { skipped: 1, todo: 1 });
      assert.equal(accounting.missing.length, 2); assert(accounting.missing.every(c => c.mode === 'run'));
      await access(path.join(root, 'kill-enter')); await assert.rejects(access(path.join(root, 'late-body')));
    } else {
      assert.equal(accounting.rawReported, 6); assert.equal(accounting.reported, 6);
      assert.deepEqual(accounting.statuses, { passed: 2, skipped: 2, todo: 1, failed: 1 });
      assert.deepEqual(accounting.missing, []); assert.equal(accounting.unhandledErrors, 0);
      await access(path.join(root, 'body-ran'));
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('native setup and cleanup failures retain distinct module and case evidence without inventing body entry', async () => {
  for (const phase of ['beforeAll', 'afterAll']) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-native-hook-accounting-'));
    try {
      await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
      await symlink(path.resolve('node_modules'), path.join(root, 'node_modules'), 'dir');
      await writeFile(path.join(root, 'setup.mjs'), 'globalThis.syntheticSetupLoaded = true;');
      await writeFile(path.join(root, 'vitest.config.mjs'), 'export default { test: { setupFiles: ["./setup.mjs"] } };');
      const marker = name => JSON.stringify(path.join(root, name));
      await writeFile(path.join(root, 'fixture.test.mjs'), `import {it,expect,${phase}} from 'vitest';import{writeFileSync}from'node:fs';
${phase}(()=>{writeFileSync(${marker('hook-witness')},'yes');throw new Error('synthetic ${phase} failure');});
it('synthetic case',()=>{writeFileSync(${marker('body-witness')},'yes');expect(globalThis.syntheticSetupLoaded).toBe(true);});`);
      const execute = promisify(execFile);
      const status = await execute(process.execPath, [path.resolve('node_modules/vitest/vitest.mjs'), 'run', '--maxWorkers=1', '--retry=0',
        '--reporter=json', `--reporter=${fileURLToPath(new URL('./unit-outcomes.mjs', import.meta.url))}`,
        `--outputFile.json=${path.join(root, 'native.json')}`], { cwd: root, env: { ...process.env, CI: 'true' }, timeout: 30000 })
        .then(() => 0, error => error.code);
      assert.equal(status, 1);
      const native = JSON.parse(await readFile(path.join(root, 'native.json'), 'utf8'));
      const terminal = JSON.parse(await readFile(path.join(root, 'test-results/unit/outcomes.json'), 'utf8'));
      const progress = (await readFile(path.join(root, 'test-results/unit/progress.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
      const observed = unitAccounting(progress, native, terminal, status);
      assert.equal(observed.complete, true); assert.equal(observed.hasFailures, true); assert.equal(observed.failedModules, 1);
      assert.equal(observed.timingsComplete, true); assert.equal(observed.bodyEntryProven, false);
      assert.ok(progress.some(event => event.kind === 'hook-observed' && event.hook === phase && event.event === 'start'));
      await access(path.join(root, 'hook-witness'));
      if (phase === 'beforeAll') await assert.rejects(access(path.join(root, 'body-witness')));
      else { await access(path.join(root, 'body-witness')); assert.equal(terminal.cases[0].state, 'passed'); }
    } finally { await rm(root, { recursive: true, force: true }); }
  }
});

test('discovery error detail is bounded,own-data only and cannot mask hostile fields', async () => {
  const { discoveryError } = await import('./unit-inventory.mjs');
  let reads = 0;
  const error = { name: 'SyntheticError', stack: 'x'.repeat(5000), environment: 'not-for-diagnostics' };
  Object.defineProperty(error, 'message', { get() { reads++; throw new Error('Must not execute getter'); } });
  error.cause = error;
  const detail = discoveryError(error);
  assert.equal(reads, 0); assert.equal(detail.name, 'SyntheticError');
  assert.equal(detail.stack.length, 4096); assert.equal(detail.stackTruncated, true);
  assert.equal(detail.message, undefined); assert.equal(detail.environment, undefined);
  assert.equal(detail.cause.cause.causeTruncated, true);
  assert.equal(discoveryError(new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('unavailable'); } })).unavailable, true);
  assert.deepEqual(discoveryError('opaque thrown value'), { thrownType: 'string' });
});

test('native collection failures retain associated error/cause without executing hooks or bodies', async () => {
  for (const loss of [false, true]) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-failed-inventory-'));
    try {
      await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
      await symlink(path.resolve('node_modules'), path.join(root, 'node_modules'), 'dir');
      const marker = JSON.stringify(path.join(root, 'must-not-run'));
      const source = `import {it,beforeAll} from 'vitest';import {writeFileSync} from 'node:fs';
beforeAll(()=>writeFileSync(${marker},'hook'));it('not executed by discovery',()=>writeFileSync(${marker},'body'));
${loss ? "process.kill(process.pid,'SIGKILL');" : "throw new Error('synthetic-import-diagnostic',{cause:new Error('synthetic-native-cause')});"}`;
      for (let n = 0; n < 4; n++) await writeFile(path.join(root, `fixture-${n}.test.mjs`), source);
      const output = path.join(root, 'inventory.json');
      let termination;
      const exit = await promisify(execFile)(process.execPath,
        [fileURLToPath(new URL('./unit-inventory.mjs', import.meta.url)), '1', output],
        { cwd: root, env: { ...process.env, CI: 'true' }, timeout: 30000 }).then(() => 0, error => {
          termination = { signal: error.signal ?? null, killed: error.killed === true };
          return error.code;
        });
      const inventoryPresent = await access(output).then(() => true, () => false);
      assert.equal(exit, 1, JSON.stringify({ scenario: loss ? 'worker-loss' : 'import-error', inventoryPresent, code: exit, ...termination }));
      const result = JSON.parse(await readFile(output, 'utf8'));
      assert.equal(result.complete, false); assert.throws(() => validateInventory(result));
      assert.ok(result.discoveryErrors?.length > 0, 'Native collection error detail must be retained.');
      assert.equal(result.discoveryErrorsTruncated, 0);
      assert.equal(result.discoveryErrorCount, result.discoveryErrors.length);
      if (loss) {
        assert.equal(result.unhandledErrors, 1);
        assert.equal(result.discoveryErrors[0].phase, 'unhandled-collection');
        assert.match(JSON.stringify(result.discoveryErrors), /signal SIGKILL/);
      } else {
        assert.ok(result.modules.some(m => m.collectionFailed && m.collectionErrors > 0));
        assert.ok(result.discoveryErrors.some(e => e.phase === 'module-collection' && e.file.endsWith('.test.mjs')));
        assert.match(JSON.stringify(result.discoveryErrors), /synthetic-import-diagnostic/);
        assert.match(JSON.stringify(result.discoveryErrors), /synthetic-native-cause/);
      }
      await assert.rejects(access(path.join(root, 'must-not-run')));
    } finally { await rm(root, { recursive: true, force: true }); }
  }
});

test('native identities retain duplicate names and confirmed skipped/todo dispositions', () => {
  const actual = report([['same', 'passed'], ['same', 'failed'], ['skip', 'pending'], ['todo', 'todo']]);
  const result = reconcileUnits(inventory, actual, outcomes(['passed', 'failed', 'skipped', 'skipped']));
  assert.equal(result.planned, 4); assert.equal(result.reported, 4); assert.equal(result.matched, 4);
  assert.equal(result.invalidReport, false); assert.deepEqual(result.missing, []); assert.deepEqual(result.unexpected, []);
  assert.deepEqual(result.statuses, { passed: 1, failed: 1, skipped: 1, todo: 1 });
});

test('JSON pending placeholders never become terminal results or invented skips', () => {
  const actual = report([['same', 'pending'], ['same', 'pending'], ['skip', 'pending'], ['todo', 'pending']]);
  const result = reconcileUnits(inventory, actual, outcomes(['pending', 'pending', 'skipped', 'skipped']));
  assert.equal(result.reported, 2); assert.equal(result.rawReported, 4); assert.equal(result.matched, 2);
  assert.deepEqual(result.missing.map(c => c.id), ['one', 'two']);
  assert.deepEqual(result.statuses, { skipped: 1, todo: 1 });
  assert.equal(result.invalidReport, false);
});

test('unavailable or malformed reports/final states preserve planned cases as unreported', () => {
  const actual = report([['same', 'passed'], ['same', 'passed'], ['skip', 'pending'], ['todo', 'pending']]);
  for (const [native, terminal] of [[undefined, outcomes([])], [{}, outcomes([])],
    [{ testResults: [{ name: '/app/a.test.ts' }] }, outcomes([])], [actual, undefined], [actual, {}],
    [actual, { ...outcomes(['passed']), cases: [{ state: 'unknown' }] }]]) {
    const result = reconcileUnits(inventory, native, terminal);
    assert.equal(result.reported, null); assert.equal(result.invalidReport, true);
    assert.equal(result.missing.length, 4); assert.deepEqual(result.statuses, {});
    assert.equal(result.missing[1].id, 'two'); assert.equal(result.missing[2].mode, 'skip');
  }
});

test('partial,extra,duplicated or contradictory native states cannot change scope', () => {
  const partial = reconcileUnits(inventory, report([['same', 'passed']]), outcomes(['passed']));
  assert.equal(partial.matched, 1); assert.equal(partial.missing.length, 3); assert.equal(partial.missing[0].id, 'two');
  const extraStates = outcomes(['passed', 'passed']);
  extraStates.cases.push({ ...extraStates.cases[0], id: 'extra' });
  const extra = reconcileUnits(inventory, report([['same', 'passed'], ['same', 'passed'], ['same', 'passed']]), extraStates);
  assert.equal(extra.matched, 2); assert.equal(extra.unexpected.length, 1); assert.equal(extra.missing.length, 2);
  extraStates.cases[2].id = 'one';
  assert.equal(reconcileUnits(inventory, report([['same', 'passed'], ['same', 'passed'], ['same', 'passed']]), extraStates).invalidReport, true);
  const contradictory = report([['same', 'passed']]); contradictory.numTotalTests = 4;
  assert.equal(reconcileUnits(inventory, contradictory, outcomes(['passed'])).invalidReport, true);
  assert.equal(reconcileUnits(inventory, report([['same', 'passed']]), outcomes(['failed'])).invalidReport, true);
});

test('incomplete,empty or malformed discovery is not accepted as an executable case manifest', () => {
  for (const value of [undefined, { ...inventory, complete: false }, { complete: true, modules: [] },
    { complete: true, modules: [{ file: '/app/a.test.ts', cases: [] }] },
    { complete: true, modules: [{ file: '/app/a.test.ts', cases: [{}] }] },
    { ...inventory, modules: [inventory.modules[0], inventory.modules[0]] }]) assert.throws(() => validateInventory(value));
  assert.equal(validateInventory(inventory), inventory);
});
