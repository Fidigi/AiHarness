import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  assertFixtureImportsAreAiHarnessOwned,
  assertProcessScenario,
  fixtureRoot,
  loadManifest,
  normalizeFixture,
  readExpected,
  runProcessScenario,
  runRuntimeProbe,
  runSessionScenario,
  runTypeProbe,
} from './harness.js';

const manifest = await loadManifest();
const targetCriteria = [
  ...Array.from({ length: 10 }, (_, index) => `CLI-RUN-${String(index + 1).padStart(2, '0')}`),
  'CLI-SES-03',
  'CLI-SES-04',
  'CLI-EXT-02',
  'CLI-MOD-09',
  'CLI-TOOL-06',
  ...Array.from({ length: 8 }, (_, index) => `CLI-AUT-${String(index + 1).padStart(2, '0')}`),
];

describe('functional parity harness contract', () => {
  it('maps every requested audit criterion to at least one executable scenario', () => {
    const scenarios = [
      ...manifest.processScenarios,
      ...manifest.sessionScenarios,
      ...manifest.sdkScenarios,
    ];
    const ids = scenarios.map(scenario => scenario.id);
    const covered = new Set(scenarios.flatMap(scenario => scenario.criteria));

    expect(manifest.version).toBe(1);
    expect(new Set(ids).size).toBe(ids.length);
    expect(targetCriteria.filter(criterion => !covered.has(criterion))).toEqual([]);
    expect([...covered].filter(criterion => !targetCriteria.includes(criterion))).toEqual([]);
  });

  it('keeps public probes independent from non-AiHarness package interfaces', async () => {
    await expect(assertFixtureImportsAreAiHarnessOwned()).resolves.toBeUndefined();
  });
});

describe.each(manifest.processScenarios)('$id', scenario => {
  it(scenario.description, async ({ signal, task }) => {
    const entered = performance.now();
    const start = process.env.PERF_TIMING === '1' ? entered : undefined;
    let verificationStart: number | undefined, cleanupStart: number | undefined;
    try {
      const result = await runProcessScenario(scenario, signal, entered + task.timeout - 1_000);
      if (start !== undefined) verificationStart = performance.now();
      try {
        const fixtures = await assertProcessScenario(scenario, result);
        expect(result.code, `${scenario.id}: stderr=${result.stderr.slice(-4_000)}`).toBe(scenario.expected.exitCode);
        expect(fixtures.actual).toEqual(fixtures.expected);
        if (scenario.expected.stdout.endsWith('.jsonl')) {
          expect(result.stdout.endsWith('\n')).toBe(result.stdout.length > 0);
          for (const line of result.stdout.trimEnd().split('\n').filter(Boolean)) {
            expect(() => JSON.parse(line)).not.toThrow();
          }
        }
      } finally {
        if (start !== undefined) cleanupStart = performance.now();
        await result.cleanup();
      }
    } finally {
      if (start !== undefined) {
        const end = performance.now();
        console.info('[parity-callback-phase]', JSON.stringify({
          testId: task.id, scenarioId: scenario.id,
          processScenarioMs: (verificationStart ?? end) - start,
          verificationMs: verificationStart !== undefined && cleanupStart !== undefined ? cleanupStart - verificationStart : null,
          cleanupMs: cleanupStart === undefined ? null : end - cleanupStart,
        }));
      }
    }
  }, 30_000);
});

describe('parity subprocess ownership', () => {
  it('removes its workspace after preparation fails without removing caller-owned siblings', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-parity-setup-owner-'));
    const temporaryDirectory = vi.spyOn(os, 'tmpdir').mockReturnValue(root);
    try {
      await writeFile(path.join(root, 'caller-owned'), 'preserve');
      const scenario = { ...manifest.processScenarios[0], workspaceFiles: [
        { source: '__rel05_missing_workspace_input__', destination: 'nested/input' },
      ] };
      await expect(runProcessScenario(scenario)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await readdir(root)).toEqual(['caller-owned']);
      expect(await readFile(path.join(root, 'caller-owned'), 'utf8')).toBe('preserve');
    } finally {
      temporaryDirectory.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('joins caller withdrawal before deleting the process-scenario workspace', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-parity-owner-'));
    const preload = path.join(root, 'preload.mjs'), marker = path.join(root, 'witness.json');
    const controller = new AbortController();
    let pending: Promise<unknown> | undefined;
    try {
      const child = "process.send(process.pid);setInterval(()=>{},1000);";
      await writeFile(preload, `import{spawn}from'node:child_process';import{writeFileSync,readFileSync}from'node:fs';const child=spawn(process.execPath,['-e',${JSON.stringify(child)}],{detached:true,stdio:['ignore','ignore','ignore','ipc'],env:{PATH:process.env.PATH}});await new Promise(resolve=>child.once('message',pid=>{const stat=readFileSync('/proc/'+pid+'/stat','utf8');writeFileSync(${JSON.stringify(marker)},JSON.stringify({pid,identity:stat.slice(stat.lastIndexOf(')')+2).split(' ')[19],cwd:process.cwd()}));resolve()}));await new Promise(()=>{});`);
      const scenario = { ...manifest.processScenarios[0], environment: { NODE_OPTIONS: `--import=${preload}` } };
      const result = runProcessScenario(scenario, controller.signal).then(() => undefined, error => error);
      pending = result;
      let witness: { pid: number; identity: string; cwd: string } | undefined;
      for (let count = 0; count < 250 && !witness; count++) {
        witness = await readFile(marker, 'utf8').then(value => JSON.parse(value), () => undefined);
        if (!witness) await new Promise(resolve => setTimeout(resolve, 10));
      }
      expect(witness).toBeDefined(); controller.abort('synthetic-private-owner-reason');
      const error = await result;
      expect(error).toMatchObject({ name: 'AbortError', process: { retired: true, reapedDescendants: 1 } });
      expect(error.message + JSON.stringify(error.process)).not.toContain('synthetic-private-owner-reason');
      await expect(readFile(`/proc/${witness!.pid}/stat`)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(path.join(witness!.cwd, 'package.json'))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(witness!.cwd)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { controller.abort(); await pending; await rm(root, { recursive: true, force: true }); }
  }, 10_000);

  it('keeps runtime JSON/channels exact while reaping an inherited-pipe detached descendant', async ({ signal, task }) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-sdk-owner-'));
    const file = path.join(root, 'probe.mjs'), marker = path.join(root, 'child');
    try {
      const child = "process.send(process.pid);setInterval(()=>{},1000);";
      await writeFile(file, `import{spawn}from'node:child_process';import{writeFileSync}from'node:fs';const child=spawn(process.execPath,['-e',${JSON.stringify(child)}],{detached:true,stdio:['ignore','inherit','inherit','ipc']});child.once('message',pid=>{writeFileSync(${JSON.stringify(marker)},String(pid));process.stderr.write('synthetic-stderr');process.stdout.write(JSON.stringify({owned:true}),()=>process.exit(0))});`);
      expect(await runRuntimeProbe(path.relative(fixtureRoot, file), signal, performance.now() + task.timeout - 1_000)).toEqual({ code: 0, stdout: { owned: true }, stderr: 'synthetic-stderr' });
      const pid = Number(await readFile(marker, 'utf8'));
      await expect(readFile(`/proc/${pid}/stat`)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(root, { recursive: true, force: true }); }
  }, 10_000);
});

describe.each(manifest.sessionScenarios)('$id', scenario => {
  it(scenario.description, async () => {
    const actual = `${JSON.stringify(await runSessionScenario(scenario), null, 2)}\n`;
    const expected = await readExpected(scenario.expected);
    expect(normalizeFixture(actual, scenario.expected)).toBe(normalizeFixture(expected, scenario.expected));
  });
});

describe.each(manifest.sdkScenarios)('$id', scenario => {
  it(scenario.description, async ({ signal, task }) => {
    const actual = scenario.kind === 'types'
      ? runTypeProbe(scenario.input)
      : await runRuntimeProbe(scenario.input, signal, performance.now() + task.timeout - 1_000);
    const expected = await readFile(path.join(fixtureRoot, scenario.expected), 'utf8');
    const encoded = `${JSON.stringify(actual, null, 2)}\n`;

    expect(normalizeFixture(encoded, scenario.expected)).toBe(normalizeFixture(expected, scenario.expected));
    if (scenario.expectSuccess !== undefined) {
      const success = scenario.kind === 'types'
        ? actual.success
        : actual.code === 0;
      expect(success).toBe(scenario.expectSuccess);
    }
  });
});
