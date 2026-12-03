import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, readFile, symlink, rm, access } from 'node:fs/promises';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateInventory, reconcileUnits } from './unit-inventory.mjs';

const inventory = { complete: true, partition: 1, modules: [{ file: '/app/a.test.ts', collectionFailed: false,
  cases: [ ['one', 'same', 'run'], ['two', 'same', 'run'], ['skip', 'skip', 'skip'], ['todo', 'todo', 'todo'] ]
    .map(([id, title, mode]) => ({ id, name: `literal > suite > ${title}`, mode })) }] };
const report = titles => ({ numTotalTests: titles.length, testResults: [{ name: '/app/a.test.ts',
  assertionResults: titles.map(([title, status]) => ({ ancestorTitles: ['literal > suite'], title, status })) }] });

test('public Vitest collection expands all modes without running hooks/bodies', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-native-inventory-'));
  try {
    await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    await symlink(path.resolve('node_modules'), path.join(root, 'node_modules'), 'dir');
    const source = `import {describe,it,beforeAll} from 'vitest';
import {writeFileSync} from 'node:fs';
writeFileSync(${JSON.stringify(path.join(root, 'imported'))}, 'yes');
beforeAll(()=>writeFileSync(${JSON.stringify(path.join(root, 'hook-ran'))}, 'unexpected'));
describe('literal > suite',()=>{
 it.each([1,1])('same %s',()=>writeFileSync(${JSON.stringify(path.join(root, 'body-ran'))}, 'unexpected'));
 it.skip('skip',()=>{});it.todo('todo');
});`;
    // Native sharding rejects fewer input files than the four declared shards.
    for (let n = 0; n < 4; n++) await writeFile(path.join(root, `fixture-${n}.test.mjs`), source);
    const output = path.join(root, 'inventory.json');
    await promisify(execFile)(process.execPath, [fileURLToPath(new URL('./unit-inventory.mjs', import.meta.url)), '1', output],
      { cwd: root, env: { ...process.env, CI: 'true' }, timeout: 30000 });
    const result = validateInventory(JSON.parse(await readFile(output, 'utf8')));
    assert.equal(result.modules.length, 1); assert.equal(result.modules[0].cases.length, 4);
    assert.deepEqual(result.modules[0].cases.map(c => c.mode), ['run', 'run', 'skip', 'todo']);
    assert.equal(result.modules[0].cases[0].name, result.modules[0].cases[1].name);
    await access(path.join(root, 'imported'));
    await assert.rejects(access(path.join(root, 'hook-ran'))); await assert.rejects(access(path.join(root, 'body-ran')));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('native identity multisets retain duplicate occurrences and actual skipped/todo dispositions', () => {
  const actual = report([['same', 'passed'], ['same', 'failed'], ['skip', 'pending'], ['todo', 'todo']]);
  const result = reconcileUnits(inventory, actual);
  assert.equal(result.planned, 4); assert.equal(result.reported, 4); assert.equal(result.matched, 4);
  assert.equal(result.invalidReport, false); assert.deepEqual(result.missing, []); assert.deepEqual(result.unexpected, []);
  assert.deepEqual(result.statuses, { passed: 1, failed: 1, pending: 1, todo: 1 });
});

test('unavailable or malformed reports preserve planned cases as unreported,never invented passes/skips', () => {
  for (const native of [undefined, {}, { testResults: [{ name: '/app/a.test.ts' }] }]) {
    const result = reconcileUnits(inventory, native);
    assert.equal(result.reported, null); assert.equal(result.invalidReport, true);
    assert.equal(result.missing.length, 4); assert.deepEqual(result.statuses, {});
    assert.equal(result.missing[1].id, 'two'); assert.equal(result.missing[2].mode, 'skip');
  }
});

test('partial,extra and contradictory native results cannot hide a missing duplicate or changed scope', () => {
  const partial = reconcileUnits(inventory, report([['same', 'passed']]));
  assert.equal(partial.matched, 1); assert.equal(partial.missing.length, 3); assert.equal(partial.missing[0].id, 'two');
  const extra = reconcileUnits(inventory, report([['same', 'passed'], ['same', 'passed'], ['same', 'passed']]));
  assert.equal(extra.matched, 2); assert.equal(extra.unexpected.length, 1); assert.equal(extra.missing.length, 2);
  const contradictory = report([['same', 'passed']]); contradictory.numTotalTests = 4;
  assert.equal(reconcileUnits(inventory, contradictory).invalidReport, true);
});

test('incomplete,empty or malformed discovery is not accepted as an executable case manifest', () => {
  for (const value of [undefined, { ...inventory, complete: false }, { complete: true, modules: [] },
    { complete: true, modules: [{ file: '/app/a.test.ts', cases: [] }] },
    { complete: true, modules: [{ file: '/app/a.test.ts', cases: [{}] }] }]) assert.throws(() => validateInventory(value));
  assert.equal(validateInventory(inventory), inventory);
});
