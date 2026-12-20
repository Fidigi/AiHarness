// Disposable cwd, no network. Use a regular file as TMPDIR to force ENOTDIR, never alter host permissions.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { executeBashWithOperations } from './node_modules/@earendil-works/pi-coding-agent/dist/core/bash-executor.js';
import { createLocalBashOperations } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/bash.js';
import { SessionManager } from '/app/packages/core/dist/index.js';
import { InteractiveShellController } from '/app/packages/cli/dist/cli/shell-controller.js';

const root = await mkdtemp('/tmp/retention-'), cwd = `${root}/work`, regular = `${root}/not-a-directory`;
const long = 'x'.repeat(60000) + 'END\n\n';
async function rpc(command) {
  const child = spawn(process.execPath, ['/app/packages/cli/dist/index.js', '--approve', '--offline', '--no-extensions', '--no-context-files',
    '--mode', 'rpc', '--no-session', '--provider', 'mock', '--model', 'mock-model', '--tools', 'bash'], {
    cwd, env: { HOME: root, AI_HARNESS_AGENT_DIR: `${root}/agent`, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR }, timeout: 10000 });
  const closed = once(child, 'close'); let response, stderr = '';
  child.stderr.setEncoding('utf8').on('data', data => { stderr += data; });
  const lines = createInterface({ input: child.stdout });
  child.stdin.write(JSON.stringify({ type: 'bash', id: 'check', command }) + '\n');
  for await (const line of lines) {
    const event = JSON.parse(line);
    if (event.type === 'response' && event.id === 'check') { response = event; child.stdin.end(); }
  }
  assert.deepEqual(await closed, [0, null], stderr.slice(-250)); assert(response); return response;
}
try {
  await mkdir(cwd); await writeFile(regular, 'untouched');
  const sessions = new SessionManager(), session = await sessions.create({ cwd });
  let summary;
  const controller = new InteractiveShellController(sessions, { startShellCommand: () => ({ write() {}, finish(value) { summary = value; } }) },
    { getSessionId: () => session.id, getCwd: () => cwd, isTrusted: () => true, reportError: message => assert.fail(message) });
  for (const blocked of [false, true]) for (const large of [false, true]) {
    process.env.TMPDIR = blocked ? regular : root;
    for (const host of ['pi', '!', '!!', 'rpc']) {
      const marker = `ran-${host === '!' ? 'single' : host === '!!' ? 'double' : host}-${Number(blocked)}-${Number(large)}`;
      const command = `printf ran > ${marker}; ` + (large ? `node -e "process.stdout.write('x'.repeat(60000)+'END\\\\n\\\\n')"` : 'printf short');
      let ok, truncated, file, reason, tail;
      if (host === 'pi') {
        const result = await executeBashWithOperations(command, cwd, createLocalBashOperations({ shellPath: '/bin/bash' }));
        ok = result.exitCode === 0; truncated = result.truncated; file = result.fullOutputPath; reason = result.fullOutputError; tail = result.output;
      } else if (host === 'rpc') {
        const result = await rpc(command);
        ok = result.success && result.data.exitCode === 0; truncated = result.data?.truncated; file = result.data?.fullOutputPath;
        reason = result.data?.fullOutputError ?? result.error; tail = result.data?.output;
      } else {
        summary = undefined; assert(await controller.handle(host + command));
        const entry = sessions.get(session.id).commands.at(-1); assert.equal(entry.excludedFromContext, host === '!!');
        ok = summary.status === 'completed' && summary.exitCode === 0; truncated = summary.truncated; file = summary.fullOutputPath;
        reason = summary.fullOutputError ?? (!ok ? entry.output : undefined); tail = entry.output;
      }
      const ran = existsSync(`${cwd}/${marker}`), hasEnd = tail?.includes(large ? 'END' : 'short') === true;
      console.log(JSON.stringify({ host, blocked, large, ran, ok, hasEnd, truncated, retained: !!file, error: !!reason, includesTempPath: reason?.includes(regular) ?? false }));
      assert.equal(ok, !blocked || host === 'pi'); assert.equal(ran, ok);
      if (ok) {
        assert.equal(truncated, large); assert.equal(!!file, large && !blocked);
        // #12350 is a separate predecessor gap in the bounded RPC response, not in the file.
        assert.equal(hasEnd, !(large && host === 'rpc'));
        if (file) assert.equal((await readFile(file, 'utf8')) === long, true);
        if (blocked && large) assert.match(reason, /ENOTDIR/);
      } else { assert(!file); assert(reason.includes(regular)); }
    }
  }
  assert.equal(await readFile(regular, 'utf8'), 'untouched'); await controller.close();
} finally { await rm(root, { force: true, recursive: true }); }
