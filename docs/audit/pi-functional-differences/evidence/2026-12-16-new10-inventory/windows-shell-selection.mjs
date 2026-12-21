// Linux simulation only. All Windows lookups and launches are intercepted. --approved also tests the fixed runners in Linux Bash.
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import * as old from './old/utils/shell.ts';
import * as current from './new/utils/shell.ts';
import { ShellCommandRuntime } from '/app/packages/core/dist/tools/shell-command-runtime.js';
import { ProviderCredentialService } from '/app/packages/core/dist/providers/credentials.js';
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
const approved = process.argv.includes('--approved'), probes = [];
let nativeRunner, piRunner;
const original = { spawn: cp.spawn, spawnSync: cp.spawnSync, access: fs.promises.access, accessSync: fs.accessSync, platform: Object.getOwnPropertyDescriptor(process, 'platform') };
try {
  process.env.SystemRoot = 'C:\\Windows'; process.env.COMSPEC = cmd; process.env.ProgramFiles = 'C:\\Program Files'; delete process.env['ProgramFiles(x86)'];
  Object.defineProperty(process, 'platform', { value: 'win32' });
  fs.accessSync = file => { if (![custom, system, shim, store].includes(file)) throw new Error('No synthetic executable'); };
  process.env.PATH = 'D:\\Tools;C:\\Windows\\System32'; process.env.AI_HARNESS_TEST_SECRET = 'synthetic-only';
  fs.promises.access = async file => fs.accessSync(file);
  cp.spawnSync = (file, args) => {
    lookups.push([file, ...args]);
    if (file === 'where') return { status: 0, stdout: ({ 'git.exe': shim, 'bash.exe': system })[args[0]] + '\r\n' };
    assert.equal(file, shim); assert.deepEqual(args, ['var', 'GIT_SHELL_PATH']);
    return { status: 0, stdout: 'D:/Applications/Git/usr/bin/sh.exe\r\n' };
  };
  cp.spawn = (file, args, options) => {
    assert(!Object.hasOwn(options.env, 'AI_HARNESS_TEST_SECRET'));
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    if (file === shim) {
      assert.deepEqual(args, ['var', 'GIT_SHELL_PATH']); assert(!Object.hasOwn(options.env, 'AI_HARNESS_BASH_COMMAND'));
      probes.push(file);
    } else launches.push({ file, args, options });
    queueMicrotask(() => {
      if (file === shim) child.stdout.write('D:/Applications/Git/usr/bin/sh.exe\r\n');
      if (file === cmd && args.at(-1) === 'credential-fixture') child.stdout.write('temporary-fake-key');
      child.emit('close', 0);
    }); return child;
  };
  syncBuiltinESMExports();
  assert.deepEqual(old.getShellConfig(), { shell: system, args: ['-s'], commandTransport: 'stdin' });
  assert.deepEqual(lookups.splice(0), [['where','bash.exe']]);
  const selected = current.getShellConfig();
  assert.deepEqual(lookups.splice(0), [['where','git.exe'],[shim,'var','GIT_SHELL_PATH']]);
  piRunner = selected.args;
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
    if (approved) {
      const runtime = new ShellCommandRuntime(sessions, { shellPath });
      for (const excludedFromContext of [false, true]) {
        const { id } = runtime.start({ command, cwd, excludedFromContext, sessionId: session.id });
        const result = await runtime.wait(id);
        assert.equal(result.exitCode, 0); assert.equal(result.output, ''); assert.equal(result.excludedFromContext, excludedFromContext);
      }
      await runtime.shutdown();
    } else await executeShellCommand({ cwd, shellPath, command, timeoutMs: 2000 });
    for (const name of ['bash', 'powershell']) {
      const result = await registry.executeTool(name, { command }, context);
      assert.equal(result.isError, false);
    }
    const rpc = await registry.executeOperatorShell({ command }, context);
    assert.equal(rpc.isError, false);
    const ps = ['powershell.exe', '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command];
    const explicit = [custom, '-lc', command];
    if (approved) {
      assert.deepEqual(launches.map(call => call.file), [custom, custom, custom, 'powershell.exe', custom]);
      assert.equal(probes.length, shellPath ? 0 : 4); probes.length = 0;
      for (const { file, args, options } of launches) {
        if (file === custom) {
          nativeRunner ??= args; assert.deepEqual(args, nativeRunner);
          assert.equal(args.length, 2); assert.equal(args[0], '-c'); assert(!args.includes(command));
          assert.equal(options.env.AI_HARNESS_BASH_COMMAND, command);
        } else assert.deepEqual([file, ...args], ps);
      }
    } else assert.deepEqual(launches.map(({ file, args }) => [file, ...args]), [shellPath ? explicit : [cmd, '/d', '/s', '/c', command], shellPath ? explicit : ps, ps, shellPath ? explicit : ps]);
    for (const { options } of launches) assert.equal(options.stdio[0], 'ignore');
    console.log({ configured: !!shellPath, shells: launches.map(call => call.file), commandBytes: Buffer.byteLength(command) });
    launches.length = 0; await registry.shutdown();
  }
  if (approved) {
    const credentials = new ProviderCredentialService(), env = { AI_HARNESS_OPENAI_API_KEY_COMMAND: 'credential-fixture' };
    assert.equal(await credentials.resolve('openai', { env, allowCommands: false }), undefined);
    assert.equal(launches.length, 0);
    assert.equal((await credentials.resolve('openai', { env })).credential.apiKey, 'temporary-fake-key');
    assert.deepEqual(launches.map(({ file, args }) => [file, ...args]), [[cmd, '/d', '/s', '/c', 'credential-fixture']]);
    assert.equal(probes.length, 0);
  }
  assert.deepEqual(lookups, []); console.log({ old: 'WSL stdin', current: 'Git Bash env', nativeLaunches: approved ? 11 : 8, denied: 2 });
} finally {
  cp.spawn = original.spawn; cp.spawnSync = original.spawnSync; fs.accessSync = original.accessSync; fs.promises.access = original.access;
  Object.defineProperty(process, 'platform', original.platform); syncBuiltinESMExports(); await rm(cwd, { force: true, recursive: true });
}
if (approved) {
  for (const [args, key] of [[piRunner, current.SHELL_COMMAND_ENV_VAR], [nativeRunner, 'AI_HARNESS_BASH_COMMAND']]) {
    for (const [script, code, output] of [
      [`printf START; # ${'a '.repeat(10000)}\nprintf DONE`, 0, 'STARTDONE'], ['true\nfalse', 1, ''], ['--', 127, ''],
      ['printf "%s" "$?";exit 7', 7, '0'], [`printf '%s' "\${${key}-unset}"; env | grep -c ${key}`, 1, 'unset0\n'],
    ]) {
      const result = cp.spawnSync('/bin/bash', args, { timeout: 5000, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', [key]: script } });
      assert.equal(result.status, code); assert.equal(result.stdout, output);
    }
    const missing = cp.spawnSync('/bin/bash', [...args, 'printf forbidden'], { timeout: 5000, encoding: 'utf8', env: {} });
    assert.equal(missing.status, 127); assert.equal(missing.stdout, ''); assert(missing.stderr.includes(key));
  }
  console.log({ linuxBashRunnerPairs: 6 });
}
