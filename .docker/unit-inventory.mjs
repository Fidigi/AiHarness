import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function validateInventory(value) {
  if (value?.complete !== true || !Array.isArray(value.modules) || !value.modules.length
    || !value.modules.every(m => m.collectionFailed !== true && typeof m.file === 'string' && Array.isArray(m.cases)
      && m.cases.every(c => typeof c.name === 'string' && typeof c.id === 'string' && typeof c.mode === 'string'))
    || !value.modules.some(m => m.cases.length)) throw new Error('Complete native unit inventory unavailable.');
  const identities = value.modules.flatMap(m => m.cases.map(c => JSON.stringify([m.file, c.id])));
  if (new Set(identities).size !== identities.length) throw new Error('Duplicate native unit inventory identity.');
  return value;
}

export function reconcileUnits(inventory, report, outcomes) {
  validateInventory(inventory);
  const planned = inventory.modules.flatMap(m => m.cases.map(c => ({ file: m.file, ...c })));
  const identity = c => JSON.stringify([c.file, c.id]);
  const name = c => JSON.stringify([c.file, c.name]);
  const remaining = new Map(planned.map(c => [identity(c), c]));
  const valid = Array.isArray(report?.testResults) && report.testResults.every(f => typeof f.name === 'string'
    && Array.isArray(f.assertionResults) && f.assertionResults.every(t => Array.isArray(t.ancestorTitles)
      && t.ancestorTitles.every(n => typeof n === 'string') && typeof t.title === 'string'
      && ['passed', 'failed', 'pending', 'skipped', 'todo'].includes(t.status)));
  const cases = valid ? report.testResults.flatMap(f => f.assertionResults.map(t => ({
    file: f.name, name: [...t.ancestorTitles, t.title].join(' > '), status: t.status,
  }))) : undefined;
  const finalStates = outcomes?.version === 1 && Number.isInteger(outcomes.unhandledErrors) && outcomes.unhandledErrors >= 0
    && Array.isArray(outcomes.cases) && outcomes.cases.every(c => typeof c.file === 'string' && typeof c.id === 'string'
      && typeof c.name === 'string' && typeof c.mode === 'string' && ['passed', 'failed', 'skipped', 'pending'].includes(c.state));
  const unexpected = [], statuses = {}, native = new Map(), seen = new Set();
  for (const c of cases ?? []) { const k = name(c); if (!native.has(k)) native.set(k, []); native.get(k).push(c); }
  let reported = valid && finalStates ? 0 : null;
  let invalidReport = !valid || !finalStates || report.numTotalTests !== cases?.length;
  if (valid && finalStates) for (const c of outcomes.cases) {
    const queue = native.get(name(c));
    const index = queue?.findIndex(t => c.state === 'skipped' ? ['pending', 'skipped', 'todo'].includes(t.status) : t.status === c.state) ?? -1;
    if (index < 0 || seen.has(identity(c))) { invalidReport = true; unexpected.push(c); continue; }
    seen.add(identity(c)); queue.splice(index, 1);
    const expected = remaining.get(identity(c));
    if (!expected || expected.name !== c.name) unexpected.push(c);
    if (c.state === 'pending') continue; // Collected is not a terminal result.
    reported++;
    const status = c.state === 'skipped' && c.mode === 'todo' ? 'todo' : c.state;
    statuses[status] = (statuses[status] ?? 0) + 1;
    if (expected?.name === c.name) remaining.delete(identity(c));
  }
  if (valid && finalStates) unexpected.push(...[...native.values()].flat());
  const missing = [...remaining.values()];
  return { planned: planned.length, rawReported: cases?.length ?? null, reported,
    matched: planned.length - missing.length, missing, unexpected, statuses,
    unhandledErrors: finalStates ? outcomes.unhandledErrors : null, invalidReport };
}

export async function collectUnits(partition, output) {
  if (!/^[1-4]$/.test(String(partition))) throw new Error('Expected unit partition1..4.');
  // Vitest5 list defaults to static estimates and its dynamic CLI omits skip/todo.
  // Public collection expands tables/imports but never runs hooks/test callbacks.
  const { createVitest } = await import('vitest/node');
  const ctx = await createVitest({ watch: false, reporters: [], shard: `${partition}/4` });
  try {
    const result = await ctx.collect([], { staticParse: false });
    const modules = result.testModules.map(m => ({ file: m.moduleId,
      collectionFailed: m.state() === 'failed' || m.errors().length > 0,
      cases: [...m.children.allTests()].map(t => ({ id: t.id, name: t.fullName, mode: t.options.mode })),
    }));
    const complete = result.unhandledErrors.length === 0 && modules.length > 0
      && modules.every(m => !m.collectionFailed) && modules.some(m => m.cases.length);
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify({ complete, partition: Number(partition),
      unhandledErrors: result.unhandledErrors.length, modules }, null, 2) + '\n', { flag: 'wx' });
    if (!complete) process.exitCode = 1;
  } finally { await ctx.close(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const [partition, output, ...extra] = process.argv.slice(2);
    if (!output || extra.length) throw new Error('Expected unit partition and new output path.');
    await collectUnits(partition, output);
  } catch {
    console.error('Unit discovery failed; retain native discovery/container evidence,do not infer executed cases.');
    process.exitCode = 1;
  }
}
