// Linux simulation only. All Windows lookups and all process launches are intercepted.
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import * as old from './old/utils/shell.ts';
import * as current from './new/utils/shell.ts';
import { executeShellCommand } from '/app/packages/core/dist/tools/process-execution.js';
import { registerWorkspaceTools } from '/app/packages/core/dist/tools/workspace-tools.js';
import { WorkspaceManager } from '/app/packages/core/dist/security/workspace-manager.js';
import { SessionManager } from '/app/packages/core/dist/sessions/session-manager.js';
import { ExtensionRegistry } from '/app/packages/core/dist/extensions/extension-registry.js';
const cwd = await mkdtemp('/tmp/aih-shell-'), workspace = new WorkspaceManager({ allowedRoots: [cwd], defaultCwd: cwd });
await workspace.initialize();
const system = 'C:\\Windows\\System32\\bash.exe', custom = 'D:\\Applications\\Git\\bin\\bash.exe';
const shim = 'D:\\Tools\\git.exe', cmd = 'C:\\Windows\\System32\\cmd.exe', store = 'C:\\User\\WindowsApps\\bash.exe';
const lookups = [], launches = [], sessions = new SessionManager(), command = 'echo marker\n' + 'x'.repeat(9000) + '\necho end';
const session = await sessions.create({ cwd });
const context = { sessionManager: sessions, currentSessionId: session.id, cwd, projectTrusted: true, notify() {} };
const original = { spawn: cp.spawn, spawnSync: cp.spawnSync, accessSync: fs.accessSync, platform: Object.getOwnPropertyDescriptor(process, 'platform') };
try {
  process.env.SystemRoot = 'C:\\Windows'; process.env.COMSPEC = cmd; process.env.ProgramFiles = 'C:\\Program Files'; delete process.env['ProgramFiles(x86)'];
  Object.defineProperty(process, 'platform', { value: 'win32' });
  fs.accessSync = file => { if (![custom, system, shim, store].includes(file)) throw new Error('No synthetic executable'); };
  cp.spawnSync = (file, args) => {
    lookups.push([file, ...args]);
    if (file === 'where') return { status: 0, stdout: ({ 'git.exe': shim, 'bash.exe': system })[args[0]] + '\r\n' };
    assert.equal(file, shim); assert.deepEqual(args, ['var', 'GIT_SHELL_PATH']);
    return { status: 0, stdout: 'D:/Applications/Git/usr/bin/sh.exe\r\n' };
  };
  cp.spawn = (file, args, options) => {
    launches.push({ file, args, options });
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    queueMicrotask(() => child.emit('close', 0)); return child;
  };
  syncBuiltinESMExports();
  assert.deepEqual(old.getShellConfig(), { shell: system, args: ['-s'], commandTransport: 'stdin' });
  assert.deepEqual(lookups.splice(0), [['where','bash.exe']]);
  const selected = current.getShellConfig();
  assert.deepEqual(lookups.splice(0), [['where','git.exe'],[shim,'var','GIT_SHELL_PATH']]);
  assert.equal(selected.shell, custom); assert.equal(selected.commandTransport, 'env');
  assert.equal(selected.args[0], '-c'); assert(selected.args[1].includes(`unset ${current.SHELL_COMMAND_ENV_VAR}`));
  assert.deepEqual(old.getShellConfig(custom), { shell: custom, args: ['-c'] });
  assert.deepEqual(current.getShellConfig(custom), selected);
  assert.deepEqual(current.getShellConfig(system), { shell: system, args: ['-s'], commandTransport: 'stdin' });
  assert.deepEqual(current.getShellConfig(store), { shell: store, args: ['-c'] });
  for (const shellPath of [undefined, custom]) {
    const registry = new ExtensionRegistry(); registry.attachSessionManager(sessions);
    await registerWorkspaceTools(registry, workspace, { shellPath });
    const denied = await registry.executeTool('bash', { command }, { ...context, projectTrusted: false }).catch(() => ({ isError: true }));
    assert.equal(denied.isError, true); assert.equal(launches.length, 0);
    await executeShellCommand({ cwd, shellPath, command, timeoutMs: 2000 });
    for (const name of ['bash', 'powershell']) {
      const result = await registry.executeTool(name, { command }, context);
      assert.equal(result.isError, false);
    }
    const rpc = await registry.executeOperatorShell({ command }, context);
    assert.equal(rpc.isError, false);
    const ps = ['powershell.exe', '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command];
    const explicit = [custom, '-lc', command];
    assert.deepEqual(launches.map(({ file, args }) => [file, ...args]), [shellPath ? explicit : [cmd, '/d', '/s', '/c', command], shellPath ? explicit : ps, ps, shellPath ? explicit : ps]);
    for (const { options } of launches) assert.equal(options.stdio[0], 'ignore');
    console.log({ configured: !!shellPath, shells: launches.map(call => call.file), commandBytes: Buffer.byteLength(command) });
    launches.length = 0; await registry.shutdown();
  }
  assert.deepEqual(lookups, []); console.log({ old: 'WSL stdin', current: 'Git Bash env', nativeLaunches: 8, denied: 2 });
} finally {
  cp.spawn = original.spawn; cp.spawnSync = original.spawnSync; fs.accessSync = original.accessSync;
  Object.defineProperty(process, 'platform', original.platform); syncBuiltinESMExports(); await rm(cwd, { force: true, recursive: true });
}
