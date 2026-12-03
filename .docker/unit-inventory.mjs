import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function validateInventory(value) {
  if (value?.complete !== true || !Array.isArray(value.modules) || !value.modules.length
    || !value.modules.every(m => m.collectionFailed !== true && typeof m.file === 'string' && Array.isArray(m.cases)
      && m.cases.every(c => typeof c.name === 'string' && typeof c.id === 'string' && typeof c.mode === 'string'))
    || !value.modules.some(m => m.cases.length)) throw new Error('Complete native unit inventory unavailable.');
  return value;
}

export function reconcileUnits(inventory, report) {
  validateInventory(inventory);
  const planned = inventory.modules.flatMap(m => m.cases.map(c => ({ file: m.file, ...c })));
  const remaining = new Map();
  const key = c => JSON.stringify([c.file, c.name]);
  for (const c of planned) { const k = key(c); if (!remaining.has(k)) remaining.set(k, []); remaining.get(k).push(c); }
  const valid = Array.isArray(report?.testResults) && report.testResults.every(f => typeof f.name === 'string'
    && Array.isArray(f.assertionResults) && f.assertionResults.every(t => Array.isArray(t.ancestorTitles)
      && t.ancestorTitles.every(n => typeof n === 'string') && typeof t.title === 'string'
      && ['passed', 'failed', 'pending', 'skipped', 'todo'].includes(t.status)));
  const cases = valid ? report.testResults.flatMap(f => f.assertionResults.map(t => ({
    file: f.name, name: [...t.ancestorTitles, t.title].join(' > '), status: t.status,
  }))) : undefined;
  const unexpected = [], statuses = {};
  for (const c of cases ?? []) {
    statuses[c.status] = (statuses[c.status] ?? 0) + 1;
    const queue = remaining.get(key(c));
    if (queue?.length) queue.shift(); else unexpected.push(c);
  }
  const missing = [...remaining.values()].flat();
  const invalidReport = !valid || report.numTotalTests !== cases.length;
  return { planned: planned.length, reported: cases?.length ?? null,
    matched: planned.length - missing.length, missing, unexpected, statuses, invalidReport };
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
