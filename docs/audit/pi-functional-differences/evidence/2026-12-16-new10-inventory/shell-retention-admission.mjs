// Disposable cwd, no network. Use a regular file as TMPDIR to force ENOTDIR, never alter host permissions.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { executeBashWithOperations } from './node_modules/@earendil-works/pi-coding-agent/dist/core/bash-executor.js';
import { createLocalBashOperations } from './node_modules/@earendil-works/pi-coding-agent/dist/core/tools/bash.js';
import { SessionManager } from '/app/packages/core/dist/index.js';
import { InteractiveShellController } from '/app/packages/cli/dist/cli/shell-controller.js';

const root = await mkdtemp('/tmp/retention-'), cwd = `${root}/work`, regular = `${root}/not-a-directory`;
const long = 'x'.repeat(60000) + 'END\n\n';
const approved = process.argv.includes('--approved');
async function rpc(command, sessionId, fault) {
  const child = spawn(process.execPath, [...(fault ? ['--import', `${root}/${fault}.mjs`] : []), '/app/packages/cli/dist/index.js', '--approve', '--offline', '--no-extensions', '--no-context-files',
    '--mode', 'rpc', '--session-dir', `${root}/sessions`, '--session-id', sessionId, '--provider', 'mock', '--model', 'mock-model', '--tools', 'bash'], {
    cwd, env: { HOME: root, AI_HARNESS_AGENT_DIR: `${root}/agent`, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR }, timeout: 10000 });
  const closed = once(child, 'close'); let response, stderr = '';
  child.stderr.setEncoding('utf8').on('data', data => { stderr += data; });
  const lines = createInterface({ input: child.stdout });
  child.stdin.write(JSON.stringify({ type: command ? 'bash' : 'get_messages', id: 'check', command }) + '\n');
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
      const command = `printf ran >> ${marker}; ` + (large ? `node -e "process.stdout.write('x'.repeat(60000)+'END\\\\n\\\\n')"` : 'printf short');
      let ok, truncated, file, reason, tail;
      if (host === 'pi') {
        const result = await executeBashWithOperations(command, cwd, createLocalBashOperations({ shellPath: '/bin/bash' }));
        ok = result.exitCode === 0; truncated = result.truncated; file = result.fullOutputPath; reason = result.fullOutputError; tail = result.output;
      } else if (host === 'rpc') {
        const result = await rpc(command, marker);
        ok = result.success && result.data.exitCode === 0; truncated = result.data?.truncated; file = result.data?.fullOutputPath;
        reason = result.data?.fullOutputError ?? result.error; tail = result.data?.output;
        if (approved) {
          const messages = (await rpc(undefined, marker)).data.messages;
          assert.equal(messages.length, 1); const [record] = messages;
          assert.equal(record.role, 'bashExecution'); assert.equal(record.output, tail);
          assert.equal(record.fullOutputError, reason); assert.equal(record.fullOutputPath, file);
          assert.equal(record.exitCode, 0); assert.equal(record.truncated, large);
        }
      } else {
        summary = undefined; assert(await controller.handle(host + command));
        const entry = sessions.get(session.id).commands.at(-1); assert.equal(entry.excludedFromContext, host === '!!');
        ok = summary.status === 'completed' && summary.exitCode === 0; truncated = summary.truncated; file = summary.fullOutputPath;
        reason = summary.fullOutputError ?? (!ok ? entry.output : undefined); tail = entry.output;
      }
      const ran = existsSync(`${cwd}/${marker}`), hasEnd = tail?.includes(large ? 'END' : 'short') === true;
      console.log(JSON.stringify({ host, blocked, large, ran, ok, hasEnd, truncated, retained: !!file, error: !!reason, includesTempPath: reason?.includes(regular) ?? false }));
      assert.equal(ok, approved || !blocked || host === 'pi'); assert.equal(ran, ok);
      if (ran) assert.equal(await readFile(`${cwd}/${marker}`, 'utf8'), 'ran');
      if (ok) {
        assert.equal(truncated, large); assert.equal(!!file, large && !blocked);
        // #12350 is a separate predecessor gap in the bounded RPC response, not in the file.
        assert.equal(hasEnd, approved || !(large && host === 'rpc'));
        if (approved && host !== 'pi') assert.equal(reason, blocked && large ? 'ENOTDIR' : undefined);
        if (file) assert.equal((await readFile(file, 'utf8')) === long, true);
        if (blocked && large) assert.match(reason, /ENOTDIR/);
      } else { assert(!file); assert(reason.includes(regular)); }
    }
  }
  assert.equal(await readFile(regular, 'utf8'), 'untouched'); await controller.close();
  if (approved) {
    process.env.TMPDIR = `${root}/faults`; await mkdir(process.env.TMPDIR);
    for (const [phase, code] of [['writeFile', 'ENOSPC'], ['close', 'EIO'], ['open', 'EEXIST']]) {
      await writeFile(`${root}/${phase}.mjs`, `import fs from 'node:fs/promises'; import { syncBuiltinESMExports } from 'node:module';
        const open = fs.open, phase = '${phase}';
        fs.open = async (target, ...args) => {
          if (!String(target).endsWith('/output.log')) return open(target, ...args);
          const error = Object.assign(new Error('synthetic capture failure'), { code: '${code}' });
          if (phase === 'open') throw error;
          const handle = await open(target, ...args), original = handle[phase].bind(handle);
          handle[phase] = async (...values) => { await original(...values); throw error; };
          return handle;
        }; syncBuiltinESMExports();`);
      const marker = `fault-${phase}`;
      const result = await rpc(`printf ran >> ${marker}; node -e "process.stdout.write('x'.repeat(60000)+'END')"; exit 7`, marker, phase);
      if (phase === 'open') {
        assert.equal(result.success, false); assert(!existsSync(`${cwd}/${marker}`));
      } else {
        assert.equal(await readFile(`${cwd}/${marker}`, 'utf8'), 'ran');
        const [stored] = (await rpc(undefined, marker)).data.messages;
        for (const item of [result.data, stored]) {
          assert.equal(item.exitCode, 7); assert.equal(item.truncated, true); assert(item.output.includes('END'));
          assert.equal(item.fullOutputError, code); assert(!('fullOutputPath' in item)); assert(!JSON.stringify(item).includes('synthetic capture failure'));
        }
      }
      assert.deepEqual((await readdir(process.env.TMPDIR)).filter(name => name.startsWith('ai-harness-bash-')), []);
      console.log(JSON.stringify({ phase, code, ran: result.success, clean: true }));
    }
  }
} finally { await rm(root, { force: true, recursive: true }); }
