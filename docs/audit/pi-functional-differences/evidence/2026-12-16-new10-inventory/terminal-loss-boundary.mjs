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
const marker = 'synthetic-terminal-detail', duration = 5300;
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
        import { writeFile } from 'node:fs/promises'; import { setTimeout as delay } from 'node:timers/promises';
        export default api => {
          const save = JsonlSessionStore.prototype.saveSession; let held = false;
          JsonlSessionStore.prototype.saveSession = async function(...args) {
            if (held || !args[0].messages.some(x=>x.role==='user')) return save.apply(this,args);
            held = true; await writeFile(${JSON.stringify(entered)},'1');
            setImmediate(()=>{ ${event === 'EIO' ? `process.stdout.emit('error',Object.assign(new Error('${marker}'),{code:'EIO'}))` : `process.kill(process.pid,'SIGTERM')`} });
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
      console.log(observed); assert.equal(exit.signal ?? 0, 0);
      assert.equal(observed.saved, event === 'SIGTERM'); assert.equal(observed.stopped, event === 'SIGTERM');
      assert.equal(exit.exitCode, event === 'SIGTERM' ? 0 : 1);
    }
  } finally { await rm(root, { force: true, recursive: true }); }
}
