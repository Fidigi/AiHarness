// Offline only. Exercise the released loss handler and the native held-save boundary independently.
import assert from 'node:assert/strict';
import { spawn as spawnProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { readCrashLog, takeUnnotifiedCrash } from './node_modules/@earendil-works/pi-coding-agent/dist/core/crash-log.js';
import { collectBugReportDiagnostics } from './node_modules/@earendil-works/pi-coding-agent/dist/core/bug-report.js';
const { spawn } = createRequire('/app/package.json')('node-pty');
const marker = 'synthetic-terminal-detail', duration = 5300, approved = process.argv.includes('--approved');
if (process.argv[2] === 'released') {
  const { InteractiveMode } = await import('./node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js');
  const root = process.env.PI_CODING_AGENT_DIR;
  const context = Object.assign(Object.create(InteractiveMode.prototype), {
    runtimeHost: { async dispose() { await writeFile(`${root}/entered`, 'yes'); await delay(duration); await writeFile(`${root}/settled`, 'yes'); } },
    isShuttingDown: false, terminalLost: false,
  });
  Object.defineProperty(context, 'session', { value: { sessionFile: `${root}/first.jsonl`, sessionManager: { getCwd: () => `${root}/first` } } });
  context.handleTerminalLost(Object.assign(new Error(marker), { code: 'EIO' }));
} else {
  const exists = file => readFile(file).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
  const root = await mkdtemp('/tmp/terminal-loss-');
  try {
    const child = spawnProcess(process.execPath, [fileURLToPath(import.meta.url), 'released'], {
      env: { HOME: root, PI_CODING_AGENT_DIR: root, PI_OFFLINE: '1', PATH: process.env.PATH }, timeout: 12000, stdio: ['ignore', 'ignore', 'inherit'] });
    assert.deepEqual(await once(child, 'close'), [129, null]);
    assert(await exists(`${root}/entered`)); assert(!await exists(`${root}/settled`));
    const file = `${root}/crashes.json`, notice = takeUnnotifiedCrash(file);
    assert.equal(notice.kind, 'terminal_lost'); assert.equal(notice.message, marker); assert.equal(takeUnnotifiedCrash(file), undefined);
    const report = collectBugReportDiagnostics({ getEntries: () => [], getSessionId: () => 'different-session' }, readCrashLog(file));
    assert.equal(report.crashes[0].cwd, `${root}/first`); assert.equal(report.crashes[0].sessionFile, `${root}/first.jsonl`);
    assert(report.crashes[0].stack.includes(marker)); assert.equal(report.crashes[0].message, marker);
    console.log({ releasedExit: 129, cleanupComplete: false, firstNotice: true, subsequentReportHasPriorPaths: true });
    for (const mode of ['regular', 'fullscreen']) for (const event of ['SIGTERM','EIO']) {
      const cwd = `${root}/${mode}-${event}`, entered = `${cwd}/entered`, saved = `${cwd}/saved`, stopped = `${cwd}/stopped`;
      await mkdir(cwd);
      const agent = `${root}/agent-${mode}-${event}`; await mkdir(agent);
      await writeFile(`${agent}/hold.mjs`, `import { JsonlSessionStore } from 'file:///app/packages/core/dist/index.js';
        import { writeFile } from 'node:fs/promises'; import { writeFileSync } from 'node:fs'; import { setTimeout as delay } from 'node:timers/promises';
        export default api => {
          const save = JsonlSessionStore.prototype.saveSession; let held = false;
          JsonlSessionStore.prototype.saveSession = async function(...args) {
            if (held || !args[0].messages.some(x=>x.role==='user')) return save.apply(this,args);
            held = true; await writeFile(${JSON.stringify(entered)},'1');
            setImmediate(()=>{
              const start = performance.now();
              process.once('exit', () => writeFileSync(${JSON.stringify(`${cwd}/elapsed`)}, String(performance.now()-start)));
              ${event === 'EIO' ? `process.stdout.emit('error',Object.assign(new Error('${marker}'),{code:'EIO'}))` : `process.kill(process.pid,'SIGTERM')`} });
            await delay(${duration}); const value = await save.apply(this,args); await writeFile(${JSON.stringify(saved)},'1'); return value;
          };
          api.on('system:shutdown', async ()=>{await writeFile(${JSON.stringify(stopped)},'1')});
        };`);
      const terminal = spawn(process.execPath, ['/app/packages/cli/dist/index.js','--offline','--no-approve','--no-extensions','-e',`${agent}/hold.mjs`,
        '--no-context-files','--no-tools','--model','mock/mock-model','--session-dir',`${cwd}/sessions`,'--session-id','loss','--tui-mode', mode, 'synthetic input'],
        { cwd, cols: 100, rows: 30, env: { HOME: cwd, AI_HARNESS_AGENT_DIR: agent, PATH: process.env.PATH, TERM: 'xterm-256color', NO_COLOR: '1' } });
      let output = '';
      terminal.onData(chunk => { output += chunk; assert(output.length < 100000); });
      const exit = await new Promise(resolve => {
        const timer = setTimeout(() => terminal.kill('SIGKILL'), 12000);
        terminal.onExit(result => { clearTimeout(timer); resolve(result); });
      });
      assert(await exists(entered), JSON.stringify({ exit, output: output.slice(-1500) }));
      const observed = { mode, event, exit, saved: await exists(saved), stopped: await exists(stopped), diagnostic: output.includes(marker) };
      const elapsed = Number(await readFile(`${cwd}/elapsed`, 'utf8'));
      console.log({ ...observed, elapsed }); assert.equal(exit.signal ?? 0, 0);
      assert.equal(observed.saved, event === 'SIGTERM'); assert.equal(observed.stopped, event === 'SIGTERM');
      assert.equal(exit.exitCode, event === 'SIGTERM' ? 0 : approved ? 129 : 1);
      if (approved) {
        const notice = `${agent}/.terminal-lost`;
        assert(!observed.diagnostic); assert.equal(await exists(notice), event === 'EIO');
        if (event === 'EIO') {
          assert(elapsed >= 4990 && elapsed < duration); assert.equal((await readFile(notice)).length, 0);
        } else assert(elapsed >= duration - 20);
      }
    }
    if (approved) for (const mode of ['regular', 'fullscreen']) {
      for (const test of ['shell', 'race', 'other']) {
        const cwd = `${root}/${mode}-${test}`, agent = `${cwd}-agent`;
        await mkdir(cwd); await mkdir(agent);
        await writeFile(`${cwd}/runner.cjs`, `const fs = require('node:fs');
          process.on('SIGTERM', () => { fs.writeFileSync('cancelled','1'); process.exit(0) });
          fs.writeFileSync('started', '1'); setTimeout(() => process.exit(1), 9000);`);
        await writeFile(`${agent}/events.mjs`, `import { appendFileSync, existsSync } from 'node:fs';
          const failure = () => Object.assign(new Error('synthetic-nonterminal-error'), {code:'EIO'});
          export default api => {
            const poll = setInterval(() => {
              if (!existsSync('started')) return;
              clearInterval(poll);
              if ('${test}' === 'other') throw failure();
              if ('${test}' === 'race') process.emit('SIGTERM');
              process.stderr.emit('error', failure());
              process.stdout.emit('error', failure());
            }, 10);
            api.on('system:shutdown', async () => { appendFileSync('shutdown','1'); });
          };`);
        const tty = spawn(process.execPath, ['/app/packages/cli/dist/index.js','--offline','--approve','--no-extensions','-e',`${agent}/events.mjs`,
          '--no-context-files','--model','mock/mock-model','--session-dir',`${cwd}/sessions`,'--session-id','loss','--tui-mode',mode,'--theme','dark'],
          { cwd, cols: 80, rows: 20, env: { HOME: cwd, AI_HARNESS_AGENT_DIR: agent, PATH: process.env.PATH, TERM:'xterm-256color', NO_COLOR:'1' } });
        let output = '', ready = false;
        tty.onData(chunk => {
          output += chunk; assert(output.length < 100000);
          if (ready || !output.includes('editor ready')) return;
          ready = true;
          if (test === 'other') void writeFile(`${cwd}/started`, '1'); else tty.write('\x1b[200~!exec node runner.cjs\x1b[201~\r');
        });
        const exit = await new Promise(resolve => {
          const timer = setTimeout(() => tty.kill('SIGKILL'), 12000);
          tty.onExit(result => { clearTimeout(timer); resolve(result); });
        });
        const receipt = { mode, test, exit, cancelled: await exists(`${cwd}/cancelled`), notice: await exists(`${agent}/.terminal-lost`) };
        console.log(receipt);
        assert(ready && await exists(`${cwd}/started`), output.slice(-500));
        assert.equal(exit.signal ?? 0, 0); assert.equal(exit.exitCode, test === 'other' ? 1 : 129);
        assert.equal(receipt.notice, test === 'shell'); assert.equal(receipt.cancelled, test !== 'other');
        assert.equal(output.includes('synthetic-nonterminal-error'), test === 'other');
        if (test !== 'other') assert.equal(await readFile(`${cwd}/shutdown`, 'utf8'), '1');
      }
    }
  } finally { await rm(root, { force: true, recursive: true }); }
}
