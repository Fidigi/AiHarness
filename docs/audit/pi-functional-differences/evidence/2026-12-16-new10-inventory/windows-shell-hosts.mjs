// Real host protocols in a disposable Linux container. Only the platform, executable inventory and child boundary are simulated.
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
const git = 'D:\\Tools\\git.exe', shell = 'D:\\Apps\\Git\\bin\\bash.exe';
const command = 'printf START; # ' + 'x'.repeat(9000) + '\nprintf END';
function simulate() {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform'), { spawn } = cp, { access } = fs, paths = process.env.PATH;
  const calls = [];
  fs.access = async (file, ...args) => {
    if (file === git || file === shell) return;
    if (/^[A-Z]:/i.test(String(file))) throw new Error('Unlisted Windows path');
    return access(file, ...args);
  };
  cp.spawn = (file, args, options) => {
    assert([git, shell].includes(file)); calls.push(file);
    if (file === git) {
      assert.deepEqual(args, ['var', 'GIT_SHELL_PATH']); assert.equal(options.env.AI_HARNESS_BASH_COMMAND, undefined);
    } else {
      assert.equal(args.length, 2); assert.equal(args[0], '-c'); assert(args[1].includes('unset AI_HARNESS_BASH_COMMAND'));
      assert.equal(options.env.AI_HARNESS_BASH_COMMAND, command);
    }
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    queueMicrotask(() => { child.stdout.write(file === git ? 'D:/Apps/Git/usr/bin/sh.exe\r\n' : 'STARTEND'); child.emit('close', 0); });
    return child;
  };
  Object.defineProperty(process, 'platform', { value: 'win32' }); process.env.PATH = 'D:\\Tools';
  syncBuiltinESMExports();
  return { calls, restore() { cp.spawn = spawn; fs.access = access; process.env.PATH = paths;
    Object.defineProperty(process, 'platform', platform); syncBuiltinESMExports(); } };
}
if (process.env.AIH_WINDOWS_FIXTURE === 'rpc') {
  const { calls } = simulate();
  process.on('exit', () => assert.deepEqual(calls, [git, shell]));
} else {
  const root = await fs.mkdtemp('/tmp/aih-command-'), cwd = `${root}/work`;
  await fs.mkdir(cwd);
  try {
    const child = cp.spawn(process.execPath, ['--import', import.meta.url, process.env.AIH_RPC_CLI ?? '/app/packages/cli/dist/index.js', '--approve', '--offline', '--no-extensions', '--no-context-files',
      '--mode', 'rpc', '--session-dir', `${root}/sessions`, '--session-id', 'shell-rpc', '--provider', 'mock', '--model', 'mock-model', '--tools', 'bash'], {
      cwd, env: { HOME: root, AI_HARNESS_AGENT_DIR: `${root}/agent`, PATH: process.env.PATH, AIH_WINDOWS_FIXTURE: 'rpc' }, timeout: 15000 });
    const closed = once(child, 'close'); let response, stderr = '';
    child.stderr.setEncoding('utf8').on('data', data => { stderr += data; });
    child.stdin.write(JSON.stringify({ type: 'bash', id: 'check', command }) + '\n');
    for await (const line of createInterface({ input: child.stdout })) {
      const event = JSON.parse(line);
      if (event.type === 'response' && event.id === 'check') { response = event; child.stdin.end(); }
    }
    assert.deepEqual(await closed, [0, null], stderr.slice(-600)); assert.equal(response?.success, true, response?.error);
    assert.equal(response.data.output, 'STARTEND'); assert.equal(response.data.exitCode, 0);
    const journal = await fs.readFile(`${root}/sessions/shell-rpc.jsonl`, 'utf8');
    assert(journal.includes('STARTEND')); assert(!journal.includes('usr/bin/sh.exe'));
    console.log('RPC OK');
    const { start, stop } = await import('/app/packages/server/dist/index.js');
    process.env.AI_HARNESS_MASTER_KEY = 'synthetic-only-local-command-server';
    process.env.AI_HARNESS_AUTH_TOKEN = 'synthetic-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'synthetic-admin';
    const server = await start({ port: 0, host: '127.0.0.1', dataDir: `${root}/data`, allowedRoots: [cwd], defaultCwd: cwd });
    const base = `http://127.0.0.1:${server.port}`, headers = { 'content-type': 'application/json', authorization: 'Bearer synthetic-admin' };
    const post = (url, body) => fetch(base + url, { method: 'POST', headers, body: JSON.stringify(body) });
    const fixture = simulate();
    try {
      const { id: sessionId } = await (await post('/api/sessions', { cwd })).json(); assert(sessionId);
      const run = () => post('/api/agent/commands', { cwd, sessionId, command, excludedFromContext: true });
      assert.equal((await run()).status, 409); assert.deepEqual(fixture.calls, []);
      assert.equal((await post('/api/workspaces/trust', { cwd, confirm: true })).status, 200);
      const accepted = await run(); assert.equal(accepted.status, 202); const { id } = await accepted.json();
      let snapshot;
      for (let i = 0; i < 100; i++) {
        snapshot = await (await fetch(`${base}/api/agent/commands/${id}`, { headers })).json();
        if (snapshot.status !== 'running') break; await delay(10);
      }
      assert.equal(snapshot.status, 'completed'); assert.equal(snapshot.output, 'STARTEND'); assert.equal(snapshot.excludedFromContext, true);
      assert.deepEqual(fixture.calls, [git, shell]); console.log('authenticated HTTP refusal and dispatch OK');
    } finally { fixture.restore(); await stop(); }
  } finally { await fs.rm(root, { force: true, recursive: true }); }
}
