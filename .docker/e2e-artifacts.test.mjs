import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, link, mkdir, mkdtemp, readdir, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { inspectListing, recordSource, wireLimit } from './e2e-artifacts.mjs';
import { attempt } from './test-accounting.mjs';

const run = promisify(execFile);
const report = JSON.stringify({ errors: [], suites: [{ specs: [{ id: 'synthetic', tests: [{ projectName: 'chromium',
  status: 'expected', expectedStatus: 'passed', results: [{ status: 'passed', retry: 0, duration: 1 }] }] }] }],
  stats: { expected: 1, unexpected: 0, skipped: 0, flaky: 0, duration: 1 } });
async function probe(options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-e2e-export-'));
  try {
    const source = path.join(root, 'source'), bin = path.join(root, 'bin'), calls = path.join(root, 'calls.jsonl');
    for (const dir of ['.docker', 'build-inputs', 'bin', 'source/playwright-report/focused', 'source/test-results/focused', 'source/.e2e-updated-baselines']) await mkdir(path.join(root, dir), { recursive: true });
    await copyFile(new URL('../Makefile', import.meta.url), path.join(root, 'Makefile'));
    for (const file of ['e2e-artifacts.mjs', 'e2e-suites.mjs', 'test-accounting.mjs', 'unit-inventory.mjs', 'prepare-plantuml.sh', 'plantuml.sha256', 'replay-ci.sh']) await copyFile(new URL(file, import.meta.url), path.join(root, '.docker', file));
    await copyFile('/usr/local/share/ai-harness/plantuml.jar', path.join(root, 'build-inputs', 'plantuml.jar'));
    await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    await writeFile(path.join(source, 'playwright-report/focused/index.html'), 'synthetic native HTML');
    await writeFile(path.join(source, 'test-results/focused/report.json'), report);
    await writeFile(path.join(source, 'test-results/café "quoted".txt'), 'bounded Unicode path');
    let results = [{ name: 'focused', status: options.exit ?? 0 }];
    const partition = options.browserPilot?.partition ?? (options.partition ? { index: 2, total: 4 } : undefined);
    if (partition) {
      const owners = options.browserPilot?.owners ?? ['standard', 'linked'];
      results = owners.map(name => ({ name, status: name === 'linked' ? options.exit ?? 0 : 0,
        ...(name === 'standard' && options.browserPilot ? { shard: options.browserPilot.standardShard } : {}) }));
      for (const name of owners) {
        const suffix = `partition-${partition.index}/${name}`;
        await mkdir(path.join(source, 'playwright-report', suffix), { recursive: true });
        await mkdir(path.join(source, 'test-results', suffix), { recursive: true });
        await writeFile(path.join(source, 'playwright-report', suffix, 'index.html'), 'HTML');
        await writeFile(path.join(source, 'test-results', suffix, 'report.json'), report);
      }
      if (options.partition === 'missing') await rm(path.join(source, 'test-results/partition-2/linked/report.json'));
      if (options.partition === 'missing-first') await rm(path.join(source, 'test-results/partition-2/standard/report.json'));
    }
    await writeFile(path.join(source, 'test-results/e2e-suites.json'), JSON.stringify({ status: options.exit ?? 0, results,
      attempt: attempt(), finished: true, plannedSuites: results.map(suite => suite.name), uninvokedSuites: [],
      phases: [{ kind: 'build', state: 'finished', status: 0, controllerWaitDurationMs: 1 },
        ...results.map(suite => ({ kind: 'browser', owner: suite.name, state: 'finished', status: suite.status, controllerWaitDurationMs: 1 }))],
      ...(partition ? { partition } : {}) }));
    const target = partition ? `partition-${partition.index}/linked` : 'focused';
    if (['missing-evidence', 'expected-failure', 'unexpected-pass'].includes(options.mode)) await writeFile(path.join(source, 'test-results', target, 'report.json'), JSON.stringify({
      errors: [], stats: { expected: options.mode === 'expected-failure' ? 1 : 0,
        unexpected: options.mode === 'expected-failure' ? 0 : 1, skipped: 0, flaky: 0 },
      suites: [{ specs: [{ id: 'synthetic', tests: [{ projectName: 'chromium',
        status: options.mode === 'expected-failure' ? 'expected' : 'unexpected',
        expectedStatus: options.mode === 'missing-evidence' ? 'passed' : 'failed',
        results: [{ status: options.mode === 'unexpected-pass' ? 'passed' : 'failed', retry: 0, duration: 1, attachments: options.mode !== 'missing-evidence' ? [] : [
          { name: 'trace', path: '/app/test-results/missing/trace.zip' }, { name: 'screenshot', path: '/app/test-results/missing/failure.png' },
        ] }],
      }] }] }],
    }));
    if (['inconsistent', 'not-run'].includes(options.mode)) {
      const value = JSON.parse(report);
      if (options.mode === 'inconsistent') value.stats.expected++;
      else {
        value.stats.expected = 0; value.stats.skipped = 1;
        value.suites[0].specs[0].tests[0].status = 'skipped';
        value.suites[0].specs[0].tests[0].results = [{ status: 'skipped', retry: 0, duration: 0 }];
      }
      await writeFile(path.join(source, 'test-results/focused/report.json'), JSON.stringify(value));
    }
    if (options.mode === 'missing-json') await rm(path.join(source, 'test-results/focused/report.json'));
    if (options.mode === 'missing-html') await rm(path.join(source, 'playwright-report/focused/index.html'));
    if (options.baseline) {
      const dir = 'e2e/synthetic.spec.ts-snapshots';
      await mkdir(path.join(source, '.e2e-updated-baselines', dir), { recursive: true });
      await writeFile(path.join(source, '.e2e-updated-baselines', dir, 'changed.png'), 'new synthetic bytes');
      await mkdir(path.join(root, dir), { recursive: true });
      await writeFile(path.join(root, dir, 'untouched.png'), 'keep unrelated');
      if (options.baseline === 'linked') {
        await writeFile(path.join(root, 'outside'), 'outside stays unchanged');
        await symlink(path.join(root, 'outside'), path.join(root, dir, 'changed.png'));
      }
    }
    await recordSource(source, options.exit ?? 0);
    if (options.mode === 'source-rejected') {
      const value = JSON.parse(await readFile(path.join(source, '.e2e-source.json')));
      value.trees['playwright-report'] = false;
      await writeFile(path.join(source, '.e2e-source.json'), JSON.stringify(value));
    }
    if (options.mode === 'symlink') await symlink('/nonexistent/synthetic-secret', path.join(source, 'test-results/linked'));
    if (options.mode === 'hardlink') await link(path.join(source, 'test-results/focused/report.json'), path.join(source, 'test-results/linked'));
    for (const name of ['playwright-report', 'test-results', '.e2e-updated-baselines', '.e2e-source.json']) {
      await run('tar', ['--create', '--file', path.join(root, name + '.tar'), ...(options.mode === 'traversal' && name === 'test-results' ? ['--transform=s,^test-results,../escape,'] : []), '-C', source, name]);
    }
    await writeFile(path.join(bin, 'docker'), `#!/usr/bin/env node
import fs from 'node:fs';
const args=process.argv.slice(2);fs.appendFileSync(process.env.CALLS,JSON.stringify(args)+'\\n');
switch(args[0]){
 case 'build':break;
 case 'create':process.exit(Number(process.env.CREATE_EXIT));break;
 case 'start':process.exit(Number(process.env.TEST_EXIT));break;
 case 'inspect':process.stdout.write(JSON.stringify({imageId:'sha256:synthetic',status:'exited',exitCode:Number(process.env.TEST_EXIT),oomKilled:false}));break;
 case 'image':if(args[1]==='inspect')process.stdout.write('sha256:'+'1'.repeat(64));break;
 case 'info':process.stdout.write('{}');break;
 case 'kill':case 'rm':break;
 case 'cp':{
  if(process.env.MODE==='copy-failure')process.exit(1);
  const name=args[1].split('/').at(-1);
  if(args.at(-1)!=='-')process.exit(1);
  if(name==='test-results'&&process.env.MODE==='wire'){
   let remaining=${wireLimit + 131072};const chunk=Buffer.alloc(65536);
   function send(){while(remaining>0){remaining-=chunk.length;if(!process.stdout.write(chunk)){process.stdout.once('drain',send);return;}}}send();break;
  }
  let data=fs.readFileSync(process.env.ROOT+'/'+name+'.tar');
  if(name==='test-results'&&process.env.MODE==='truncated')data=data.subarray(0,600);
  process.stdout.write(data,()=>process.exit(name==='test-results'&&process.env.MODE==='partial'?1:0));break;
 }
 default:process.exit(2);
}
`, { mode: 0o755 });
    if (options.noTar) await writeFile(path.join(bin, 'tar'), '#!/bin/sh\nexit 2\n', { mode: 0o755 });
    const command = options.outputArgument ? process.execPath : 'make';
    const args = options.outputArgument ? [path.resolve('.docker/e2e-artifacts.mjs'), 'synthetic-container', String(options.exit ?? 0), root]
      : [options.replay ? 'replay-ci' : 'test-e2e'];
    const outcome = await run(command, args, { cwd: root, maxBuffer: 1024 * 1024, timeout: 60000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PLANTUML_OFFLINE: '1', CALLS: calls, ROOT: root,
        PERF_TIMING: options.timing ? '1' : '', CI_PHASE_TIMING: options.phaseTiming ? '1' : '',
        TMPDIR: root, REPLAY_LANE: 'e2e', REPLAY_SHARD: '6/6', REPLAY_IMAGE: options.replay ?? '', REPLAY_REVISION: 'a'.repeat(40),
        MODE: options.mode ?? '', CREATE_EXIT: String(options.createExit ?? 0), TEST_EXIT: String(options.exit ?? 0) } })
      .then(() => ({ code: 0 }), error => ({ code: error.code }));
    const output = (await readdir(root)).find(name => name.startsWith('aih-ci-replay.')) ?? '';
    const read = file => readFile(path.join(root, file), 'utf8').catch(() => undefined);
    const evidence = file => read(path.join(output, file));
    return { ...outcome, calls: (await read('calls.jsonl') ?? '').trim().split('\n').filter(Boolean).map(JSON.parse),
      receipt: await evidence('test-results/e2e-export.json').then(value => value && JSON.parse(value)),
      accounting: await evidence('test-results/e2e-accounting.json').then(value => value && JSON.parse(value)),
      html: await read('playwright-report/focused/index.html'), json: await read('test-results/focused/report.json'),
      changed: await read('e2e/synthetic.spec.ts-snapshots/changed.png'), untouched: await read('e2e/synthetic.spec.ts-snapshots/untouched.png'), outside: await read('outside') };
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('opt-in export clocks separate inspection,tree transfer/validation,accounting and retirement without changing native authority', async () => {
  assert.equal((await probe()).receipt.timing, undefined);
  for (const exit of [0, 37]) {
    const result = await probe({ timing: exit === 0, phaseTiming: exit !== 0, exit });
    assert.equal(result.receipt.finalExitCode, exit);
    const { clock, events } = result.receipt.timing;
    assert.equal(clock, 'node.performance.now');
    for (const phase of ['collector-before-receipt', 'inspection', 'source-archive-validate',
      'archive-validate-publish:test-results', 'archive-validate-publish:playwright-report',
      'archive-validate-publish:.e2e-updated-baselines', 'accounting-and-required-evidence', 'retirement']) {
      const rows = events.filter(row => row.phase === phase);
      assert.deepEqual(rows.map(row => row.event), ['start', 'end']);
      assert.ok(rows.every(row => Number.isFinite(row.elapsedMs)) && rows[1].elapsedMs >= rows[0].elapsedMs);
    }
  }
});

test('CI replay refuses a mutable image and preserves shard ownership and export errors without rebuilding', async () => {
  const invalid = await probe({ replay: 'test-latest' });
  assert.notEqual(invalid.code, 0);
  assert.deepEqual(invalid.calls, []);
  const replay = 'sha256:' + '1'.repeat(64);
  const browserPilot = { partition: { index: 6, total: 6 }, owners: ['progress'] };
  for (const mode of [undefined, 'copy-failure']) {
    const result = await probe({ replay, browserPilot, mode });
    assert.equal(result.code, mode ? 2 : 0);
    assert.equal(result.receipt.runnerExitCode, 0);
    assert.equal(result.receipt.exportFailed, !!mode);
    assert.ok(!result.calls.some(args => args[0] === 'build'));
    const create = result.calls.find(args => args[0] === 'create');
    assert.deepEqual(create.slice(-4), [replay, 'node', '.docker/run-e2e.mjs', '--ci-partition=6/6']);
    assert.ok(create.includes('--pull=never'));
  }
});

test('nominal success fails when copy transport fails', async () => {
  const result = await probe({ mode: 'copy-failure' });
  assert.notEqual(result.code, 0);
  assert.equal(result.receipt.runnerExitCode, 0); assert.equal(result.receipt.exportFailed, true);
});
test('Make retains actual tar HTML/JSON and native container receipt before removal', async () => {
  const result = await probe(); assert.equal(result.code, 0);
  assert.equal(result.receipt.requiredReports, true); assert.equal(result.receipt.exportFailed, false);
  assert.equal(result.receipt.browserExitCode, 0); assert.equal(result.json, report); assert.ok(result.html);
  assert.equal(result.accounting.complete, true); assert.equal(result.accounting.suites[0].plannedCases, 1);
  assert.equal(result.accounting.plannedCases, 1); assert.equal(result.accounting.unreportedCases, 0);
  assert.deepEqual(result.accounting.unaccountedSuites, []);
  assert.ok(result.calls.findIndex(a => a[0] === 'cp') < result.calls.findIndex(a => a[0] === 'rm'));
  const directed = await probe({outputArgument:true}); assert.equal(directed.code,0); assert.equal(directed.json,report);
});
test('six-browser export requires the actual owning suites and Standard shard, with no Standard on progress', async () => {
  const mixed = { partition: { index: 2, total: 6 }, owners: ['standard', 'title', 'demo'], standardShard: '2/5' };
  const progress = { partition: { index: 6, total: 6 }, owners: ['progress'] };
  for (const browserPilot of [mixed, progress]) {
    const result = await probe({ browserPilot });
    assert.equal(result.code, 0);
    assert.equal(result.receipt.requiredReports, true);
    assert.equal(result.accounting.complete, true);
    assert.deepEqual(result.accounting.plannedSuites, browserPilot.owners);
  }
  for (const browserPilot of [{ ...mixed, standardShard: '2/6' }, { ...mixed, owners: ['standard', 'title'] },
    { ...progress, owners: ['standard', 'progress'], standardShard: '1/5' }]) {
    const result = await probe({ browserPilot });
    assert.equal(result.code, 2);
    assert.equal(result.receipt.runnerExitCode, 0);
    assert.equal(result.receipt.exportFailed, true);
    assert.equal(result.accounting.complete, false);
  }
});
test('native nonzero outranks successful or failed artifact collection', async () => {
  for (const mode of ['', 'copy-failure']) { const result = await probe({ exit: 37, mode }); assert.equal(result.code, 2); assert.equal(result.receipt.runnerExitCode, 37); assert.equal(result.receipt.finalExitCode, 37); }
});
test('missing required native JSON or HTML cannot produce a green export', async () => {
  for (const mode of ['missing-json', 'missing-html']) {
    const result = await probe({ mode }); assert.equal(result.code, 2); assert.equal(result.receipt.requiredReports, false);
    assert.deepEqual(result.accounting.unaccountedSuites, ['focused']); assert.equal(result.accounting.plannedCases, null);
  }
  for (const mode of ['inconsistent', 'not-run']) {
    const result = await probe({ mode }); assert.equal(result.code, 2); assert.equal(result.receipt.runnerExitCode, 0);
    assert.equal(result.receipt.exportFailed, true); assert.equal(result.accounting.complete, false);
    assert.ok(result.json); assert.ok(result.html); // Invalid/incomplete evidence stays inspectable.
  }
});
test('partial and truncated streams remain failed without inventing reports', async () => {
  const partial = await probe({ mode: 'partial' }); assert.equal(partial.code, 2); assert.equal(partial.receipt.trees['test-results'].disposition, 'partial'); assert.equal(partial.json, report);
  const truncated = await probe({ mode: 'truncated' }); assert.equal(truncated.code, 2); assert.equal(truncated.json, undefined);
});
test('archive symlinks and hardlinks are rejected before extraction', async () => {
  for (const mode of ['symlink', 'hardlink']) { const result = await probe({ mode }); assert.equal(result.code, 2); assert.equal(result.receipt.trees['test-results'].disposition, 'unavailable-or-rejected'); }
});
test('archive traversal is refused while the other safe tree remains available', async () => {
  const result = await probe({ mode: 'traversal' }); assert.equal(result.code, 2); assert.equal(result.json, undefined); assert.ok(result.html);
});
test('file,total,entry and depth limits accept exact boundaries and reject excess', () => {
  const row = (name, size = 0, type = '-') => `${type}rw-r--r-- 0/0 ${size} 2026-12-06 00:00:00 ${JSON.stringify(name)}\n`;
  const root = row('test-results/', 0, 'd');
  assert.throws(() => inspectListing('-rwsr-xr-x 0/0 1 2026-12-06 00:00:00 "test-results/unsafe"\n', 'test-results'));
  inspectListing(root + row('test-results/a', 67108864), 'test-results');
  assert.throws(() => inspectListing(root + row('test-results/a', 67108865), 'test-results'));
  const total = root + [1,2,3,4].map(n => row('test-results/'+n,67108864)).join('');
  inspectListing(total, 'test-results'); assert.throws(() => inspectListing(total + row('test-results/excess',1), 'test-results'));
  const entries = root + Array.from({length:10000},(_,n)=>row('test-results/'+n)).join('');
  inspectListing(entries,'test-results'); assert.throws(()=>inspectListing(entries+row('test-results/excess'),'test-results'));
  inspectListing(root + row('test-results/'+'d/'.repeat(23)+'a'),'test-results');
  assert.throws(()=>inspectListing(root+row('test-results/'+'d/'.repeat(24)+'a'),'test-results'));
});
test('wire ceiling aborts an oversized Docker stream, not just its published files', async () => {
  const result = await probe({mode:'wire'}); assert.equal(result.code,2); assert.equal(result.receipt.trees['test-results'].disposition,'unavailable-or-rejected');
});
test('failed creation never inspects or removes a pre-existing container', async () => {
  const result = await probe({createExit:125}); assert.equal(result.code,2); assert.equal(result.receipt.runnerExitCode,125); assert.ok(!result.calls.some(a=>['inspect','cp','rm'].includes(a[0])));
});
test('only complete changed baseline bytes are restored, never unrelated images', async () => {
  const result = await probe({baseline:true}); assert.equal(result.code,0); assert.equal(result.changed,'new synthetic bytes'); assert.equal(result.untouched,'keep unrelated');
});
test('linked host baseline destinations are refused without modifying their target', async () => {
  const result = await probe({baseline:'linked'}); assert.equal(result.code,2); assert.equal(result.outside,'outside stays unchanged');
});
test('source-side validation refuses original links and oversized files before Docker serialization', async t => {
  const root=await mkdtemp(path.join(os.tmpdir(),'aih-e2e-source-'));t.after(()=>rm(root,{recursive:true,force:true}));
  for(const name of ['playwright-report','test-results','.e2e-updated-baselines'])await mkdir(path.join(root,name));
  const file=path.join(root,'test-results/file');await writeFile(file,'synthetic');await link(file,path.join(root,'outside'));
  assert.equal(await recordSource(root,37),false);const result=JSON.parse(await readFile(path.join(root,'.e2e-source.json')));assert.equal(result.runnerExitCode,37);assert.equal(result.trees['test-results'],false);
  await rm(path.join(root,'.e2e-source.json'));await rm(path.join(root,'outside'));await truncate(file,67108865);
  assert.equal(await recordSource(root,0),false);
});
test('wrapper preserves child37 when later snapshot collection fails', async t => {
  const root=await mkdtemp(path.join(os.tmpdir(),'aih-e2e-wrapper-'));t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(path.join(root,'e2e/synthetic.spec.ts-snapshots'),{recursive:true});await mkdir(path.join(root,'bin'));
  await writeFile(path.join(root,'bin/npm'),'#!/bin/sh\nprintf synthetic > outside\nln outside e2e/synthetic.spec.ts-snapshots/linked.png\nexit 37\n',{mode:0o755});
  const result=await run(process.execPath,[path.resolve('.docker/run-e2e.mjs')],{cwd:root,env:{...process.env,PATH:path.join(root,'bin')+':'+process.env.PATH}}).then(()=>0,e=>e.code);
  assert.equal(result,37);assert.equal(JSON.parse(await readFile(path.join(root,'.e2e-source.json'))).runnerExitCode,37);
});
test('a rejected source tree is not copied even if a transport could flatten its links', async () => {
  const result=await probe({mode:'source-rejected'});assert.equal(result.code,2);assert.ok(!result.calls.some(a=>a[0]==='cp'&&a[1].endsWith('/playwright-report')));assert.equal(result.json,report);
});
test('every owning suite in a partition needs its own native JSON and HTML', async () => {
  assert.equal((await probe({partition:'complete'})).code,0);assert.equal((await probe({partition:'missing'})).code,2);
  const partial = await probe({ partition: 'missing-first' });
  assert.equal(partial.code, 2);
  assert.equal(partial.receipt.requiredReports, false);
  assert.equal(partial.receipt.exportFailed, true);
  assert.equal(partial.accounting.complete, false);
  assert.deepEqual(partial.accounting.unaccountedSuites, ['standard']);
  assert.deepEqual(partial.accounting.suites.map(suite => suite.name), ['linked']);
  assert.equal(partial.accounting.suites[0].nativeDispositions.expected, 1);
  assert.equal(partial.accounting.plannedCases, null);
  assert.equal(partial.accounting.unreportedCases, null);
});
test('missing host GNU tar fails before build, container creation or output removal', async () => {
  const result=await probe({noTar:true});assert.equal(result.code,2);assert.deepEqual(result.calls,[]);
});
test('missing referenced first-failure trace or screenshot is explicit, never complete evidence', async () => {
  const result=await probe({exit:1,mode:'missing-evidence'});assert.equal(result.code,2);
  assert.equal(result.receipt.runnerExitCode,1);assert.equal(result.receipt.finalExitCode,1);
  assert.equal(result.receipt.requiredReports,true);assert.equal(result.receipt.exportFailed,true);
  assert.deepEqual(result.receipt.failureEvidence,{available:0,unavailable:2});
  const partial = await probe({ partition: 'missing-first', exit: 1, mode: 'missing-evidence' });
  assert.equal(partial.code, 2);
  assert.equal(partial.receipt.finalExitCode, 1);
  assert.deepEqual(partial.accounting.unaccountedSuites, ['standard']);
  assert.equal(partial.accounting.suites[0].nativeDispositions.unexpected, 1);
  assert.deepEqual(partial.receipt.failureEvidence, { available: 0, unavailable: 2 });
  const expected=await probe({mode:'expected-failure'});assert.equal(expected.code,0);
  assert.deepEqual(expected.receipt.failureEvidence,{available:0,unavailable:0});
  const unexpected=await probe({mode:'unexpected-pass',exit:1});assert.equal(unexpected.receipt.exportFailed,true);
  assert.deepEqual(unexpected.receipt.failureEvidence,{available:0,unavailable:1});
});
