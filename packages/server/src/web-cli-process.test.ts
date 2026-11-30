import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const executable = fileURLToPath(new URL('../dist/web-cli.js', import.meta.url));
let root: string, environment: NodeJS.ProcessEnv, records: string;
const children = new Map<ChildProcess, Promise<number | null>>();

async function listen(server: ReturnType<typeof createServer>, port = 0) {
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return (server.address() as { port: number }).port;
}
async function freePort() {
  const server = createServer();
  const port = await listen(server);
  await new Promise<void>(resolve => { server.close(() => resolve()); });
  return port;
}
function run(args: string[], extra?: NodeJS.ProcessEnv) {
  return new Promise<{ code: number | string | null; stdout: string; stderr: string }>(resolve => {
    execFile(process.execPath, ['--no-maglev', executable, ...args], {
      cwd: root, env: { ...environment, ...extra }, timeout: 20_000, encoding: 'utf8',
    }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? null : 0, stdout, stderr }));
  });
}
async function launch(port: number) {
  const child = spawn(process.execPath, ['--no-maglev', executable, '--no-open', '--port', String(port)], {
    cwd: root, env: { ...environment, AI_HARNESS_DATA_DIR: path.join(root, `data-${port}`) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const finished = new Promise<number | null>((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); });
  children.set(child, finished);
  let output = '';
  child.stdout.on('data', chunk => { output += String(chunk); });
  child.stderr.on('data', chunk => { output += String(chunk); });
  await expect.poll(() => output, { timeout: 10_000 }).toContain(`[Web] AiHarness Web disponible sur http://127.0.0.1:${port}`);
  return { child, finished, url: `http://127.0.0.1:${port}` };
}

describe.skipIf(process.platform !== 'linux')('emitted Web launcher lifecycle', () => {
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'aih-web-cli-'));
    records = path.join(root, `ai-harness-web-${process.getuid!()}`);
    await mkdir(path.join(root, 'bin'));
    environment = { HOME: root, TMPDIR: root, PATH: `${path.join(root, 'bin')}:${process.env.PATH}`, LANG: 'C',
      AI_HARNESS_AGENT_DIR: path.join(root, 'agent'), AI_HARNESS_OFFLINE: '1', AI_HARNESS_WEB_HOSTNAME: '127.0.0.1',
      AI_HARNESS_AUTH_TOKEN: 'launcher-disposable-user', AI_HARNESS_ADMIN_TOKEN: 'launcher-disposable-admin' };
  });
  afterEach(async () => {
    for (const [child, finished] of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await finished.catch(() => undefined);
    }
    children.clear();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('lists exact instances, refuses ambiguity, opens one address and gracefully stops just one launcher', async () => {
    expect(await run(['status'], { AI_HARNESS_WEB_PORT: 'invalid' })).toMatchObject({ code: 0, stdout: expect.stringContaining('Aucune instance') });
    await expect(stat(records)).rejects.toMatchObject({ code: 'ENOENT' });
    const firstPort = await freePort(), first = await launch(firstPort);
    const secondPort = await freePort(), second = await launch(secondPort);
    const listing = await run(['status']);
    expect(listing.code).toBe(0);
    expect(listing.stdout).toContain(`${first.url} (PID ${first.child.pid})`);
    expect(listing.stdout).toContain(`${second.url} (PID ${second.child.pid})`);
    expect((await stat(records)).mode & 0o777).toBe(0o700);
    const names = await readdir(records);
    for (const name of names) expect((await stat(path.join(records, name))).mode & 0o777).toBe(0o600);
    const receipt = JSON.parse(await readFile(path.join(records, names[0]!), 'utf8'));
    await new Promise<void>((resolve, reject) => {
      const socket = createConnection({ host: '127.0.0.1', port: receipt.control });
      socket.setTimeout(2_000, () => socket.destroy(new Error('Control did not refuse the invalid proof.')));
      socket.once('data', () => socket.write(`stop ${'0'.repeat(64)}\n`));
      socket.once('error', reject); socket.once('close', () => resolve());
    });
    expect(await run(['stop'])).toMatchObject({ code: 1, stderr: expect.stringContaining('--port') });
    expect((await fetch(first.url + '/health')).ok).toBe(true);
    expect((await fetch(second.url + '/health')).ok).toBe(true);
    const marker = path.join(root, 'open.log');
    await writeFile(path.join(root, 'bin', 'xdg-open'), `#!/bin/sh\nprintf '%s\\n%s' "$1" "\${AI_HARNESS_ADMIN_TOKEN-unset}" > ${JSON.stringify(marker)}\n`, { mode: 0o700 });
    expect(await run(['open', '-p', String(secondPort)])).toMatchObject({ code: 0, stdout: expect.stringContaining(second.url) });
    await expect.poll(async () => readFile(marker, 'utf8').catch(() => '')).toBe(`${second.url}\nunset`);
    expect(await run(['stop', `--port=${firstPort}`])).toMatchObject({ code: 0, stdout: expect.stringContaining(first.url) });
    expect(await first.finished).toBe(0);
    expect(await readdir(records)).toHaveLength(1);
    expect((await fetch(second.url + '/health')).ok).toBe(true);
    second.child.kill('SIGTERM');
    expect(await second.finished).toBe(0);
    expect(await readdir(records)).toEqual([]);
  }, 45_000);

  it('retains a crash receipt and never sends an action to a recycled port', async () => {
    const port = await freePort(), instance = await launch(port);
    const [name] = await readdir(records);
    const filename = path.join(records, name!);
    const bytes = await readFile(filename, 'utf8');
    const receipt = JSON.parse(bytes);
    instance.child.kill('SIGKILL');
    expect(await instance.finished).toBeNull();
    let contacts = 0, received = '';
    const unrelated = createServer(socket => {
      contacts++;
      socket.on('error', () => {});
      socket.on('data', bytes => { received += String(bytes); });
      socket.end(`${'a'.repeat(32)} ${'b'.repeat(64)}\n`);
    });
    await listen(unrelated, receipt.control);
    try {
      expect(await run(['status'])).toMatchObject({ code: 0, stdout: expect.stringContaining('Aucune instance') });
      expect(await run(['stop', '--port', String(port)])).toMatchObject({ code: 1 });
      expect(contacts).toBe(2); expect(received).toBe('');
      expect(await readFile(filename, 'utf8')).toBe(bytes);
      await chmod(records, 0o755);
      expect(await run(['status'])).toMatchObject({ code: 1, stderr: expect.stringContaining('non privé') });
      expect(contacts).toBe(2);
    } finally { await new Promise<void>(resolve => { unrelated.close(() => resolve()); }); }
  }, 30_000);

  it('checks the official publication on demand without starting a server or installing', async () => {
    const marker = path.join(root, 'release-request');
    const fixture = path.join(root, 'release-fixture.mjs');
    await writeFile(fixture, `import { appendFile } from 'node:fs/promises';
      globalThis.fetch = async (url, init) => {
        if (url !== 'https://api.github.com/repos/Fidigi/AiHarness/releases/latest' || init.method !== 'GET'
          || init.redirect !== 'error' || init.credentials !== 'omit' || Object.keys(init.headers).length !== 2) throw new Error('Unexpected request');
        await appendFile(${JSON.stringify(marker)}, 'GET\\n');
        return Response.json({ tag_name: 'v99.0.0', html_url: 'https://ignore.invalid', body: 'PRIVATE_REMOTE_TEXT' });
      };`);
    const mock = { NODE_OPTIONS: `--import=${pathToFileURL(fixture).href}`, AI_HARNESS_WEB_PORT: 'invalid',
      AI_HARNESS_UPDATE_CHECK_URL: 'https://ignore.invalid/test' };
    expect(await run(['update'], mock)).toMatchObject({ code: 1 });
    expect(await run(['update', '--check'], mock)).toMatchObject({ code: 1, stderr: expect.stringContaining('désactivée') });
    await expect(stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    const checked = await run(['update', '--check'], { ...mock, AI_HARNESS_OFFLINE: '0' });
    expect(checked).toMatchObject({ code: 0, stdout: expect.stringContaining('→ 99.0.0') });
    expect(checked.stdout).toContain('https://github.com/Fidigi/AiHarness/releases/tag/v99.0.0');
    expect(checked.stdout).not.toContain('PRIVATE_REMOTE_TEXT');
    expect(checked.stdout).not.toContain('ignore.invalid');
    expect(await readFile(marker, 'utf8')).toBe('GET\n');
    await expect(stat(records)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await readdir(root)).sort()).toEqual(['bin', 'release-fixture.mjs', 'release-request']);
  });
});
