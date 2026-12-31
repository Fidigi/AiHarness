import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { spawn as spawnPty } from 'node-pty';
import { JsonlSessionStore, SessionManager } from '@ai-harness/core';
import { expect, vi } from 'vitest';

const token = 'disposable-osc7577-test-token';
const resumeHeader = '\x1b]7577;';
const statusHeader = '\x1b]7501;';

export async function probeTerminalProgram(command: string, prefix: string[], directory: string, searchPath: string,
  mode: 'regular' | 'fullscreen', fallback = false): Promise<void> {
  const root = await mkdtemp(path.join(directory, 'resume-'));
  const cwd = path.join(root, 'work,space'), agent = path.join(root, 'profile space');
  const sessionDir = path.join(root, 'journals'), proof = path.join(root, 'child-env.txt'), extension = path.join(agent, 'probe.mjs');
  const launches: Array<{ pty: ReturnType<typeof spawnPty>; exited?: { exitCode: number; signal?: number } }> = [];
  try {
    await mkdir(cwd); await mkdir(agent);
    await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ theme: 'dark', fullscreenExitOutput: 'resume-hint' }));
    const archive = new JsonlSessionStore(path.join(root, 'archive journals'));
    const store = new JsonlSessionStore(sessionDir), manager = new SessionManager({ store: archive });
    const source = await manager.create({ cwd, title: 'Resume fixture' });
    await manager.addMessage(source.id, { role: 'user', content: 'Saved resume fixture text' });
    await writeFile(extension, `import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
export default api => api.registerCommand('resume-probe', { description: 'Exercise terminal status', handler: async (_args, ctx) => {
  const child = execFileSync(process.execPath, ['-e', 'process.stdout.write(String(process.env.OSC7577_TOKEN))'], { encoding: 'utf8' });
  writeFileSync(${JSON.stringify(proof)}, JSON.stringify([process.env.OSC7577_TOKEN ?? null, child]));
  await ctx.requestInteraction({ kind: 'confirm', title: 'PRIVATE test dialog title' });
  await ctx.requestInteraction({ kind: 'input', title: 'PRIVATE test auth title', blockedKind: 'auth' });
  await ctx.requestInteraction({ kind: 'input', title: 'PRIVATE test question title' });
} });`);
    const env = { PATH: searchPath, HOME: root, TMPDIR: root, TERM: 'xterm-256color', NO_COLOR: '1' };
    function start(args: string[], extra: NodeJS.ProcessEnv) {
      const pty = spawnPty(command, [...prefix, ...args], { cwd, env: { ...env, ...extra }, cols: 160, rows: 35 });
      const child: typeof launches[number] = { pty }; launches.push(child);
      let output = '';
      pty.onData(text => { output += text; });
      pty.onExit(exit => { child.exited = exit; });
      const wait = (text: string, raw = false) => vi.waitFor(() => expect(raw ? output : stripVTControlCharacters(output)).toContain(text), { timeout: 10_000 });
      const stop = async (signal?: string) => {
        if (signal) pty.kill(signal); else pty.write('/quit\r');
        await vi.waitFor(() => expect(child.exited, stripVTControlCharacters(output)).toMatchObject({ exitCode: 0 }), { timeout: 10_000 });
      };
      return { pty, wait, stop, output: () => output,
        reports: () => [...output.matchAll(/\x1b\]7577;([^\x1b]+)\x1b\\/gu)].map(match => match[1]!) };
    }
    const restrictions = ['--offline', '--no-approve', '--no-extensions', '--no-mcp', '--no-skills', '--no-prompt-templates',
      '--no-context-files', '--tools', 'read', '--exclude-tools', 'bash', '--model', 'mock/mock-model', '--tui-mode', mode, '--extension', extension];
    const original = [...restrictions, '--session-dir', sessionDir, '--session', archive.getSessionFilePath(source.id)!];
    const supplied = { AI_HARNESS_AGENT_DIR: agent, OSC7577_TOKEN: token, AI_HARNESS_PROGRAM_STATUS: '1' };
    if (fallback) {
      for (const [extra, extraArgs] of [
        [{ AI_HARNESS_PROGRAM_RESUME: '0' }, []], [{ TMUX: 'synthetic-multiplexer' }, []], [{ OSC7577_TOKEN: '' }, []],
        [{}, ['--system-prompt', 'Synthetic private override']], [{ NODE_OPTIONS: '--no-warnings' }, []],
      ] as const) {
        const pane = start([...original, ...extraArgs], { ...supplied, ...extra });
        await pane.wait('editor ready · Enter send');
        await pane.stop();
        expect(pane.output()).not.toContain(resumeHeader);
        if ('TMUX' in extra) expect(pane.output()).not.toContain(statusHeader);
      }
      const headless = spawnSync(command, [...prefix, '--offline', '--no-approve', '--no-extensions', '--no-session',
        '--model', 'mock/mock-model', '--print', 'synthetic headless input'], { cwd, env: { ...env, ...supplied }, encoding: 'utf8', timeout: 10_000 });
      expect(headless).toMatchObject({ status: 0, stdout: '[Mock AI Response]\n', stderr: '' });
      return;
    }
    const pane = start(original, supplied);
    await pane.wait('editor ready · Enter send');
    await pane.wait(resumeHeader, true);
    expect(pane.reports()).toHaveLength(1);
    const decode = (report: string) => {
      const [body, digest] = report.split(':mac=');
      expect(body).toMatch(/^pid=\d+:time=\d+:/u);
      expect(digest).toBe(createHash('sha256').update(`${body}:${token}`).digest('hex'));
      const fields = Object.fromEntries(body!.split(':').map(field => [field.slice(0, field.indexOf('=')), field.slice(field.indexOf('=') + 1)]));
      const from64 = (value: string) => Buffer.from(value, 'base64').toString('utf8');
      return { fields, argv: fields.argv?.split(',').map(from64), directory: fields.cwd ? from64(fields.cwd) : undefined };
    };
    const first = decode(pane.reports()[0]!);
    expect(first.argv).toEqual(['ai-harness', '--agent-dir', agent, '--session', archive.getSessionFilePath(source.id),
      ...restrictions, '--session-dir', sessionDir]);
    expect(first.directory).toBe(cwd);
    pane.pty.write('/resume-probe\r');
    await pane.wait(`${statusHeader}state=blocked:app=ai-harness:kind=permission`, true);
    expect(JSON.parse(await readFile(proof, 'utf8'))).toEqual([null, 'undefined']);
    pane.pty.write('\x1b');
    await pane.wait(`${statusHeader}state=blocked:app=ai-harness:kind=auth`, true);
    pane.pty.write('\x1b');
    await pane.wait(`${statusHeader}state=blocked:app=ai-harness:kind=question`, true);
    pane.pty.write('\x1b');
    await vi.waitFor(() => expect(pane.output().match(/\x1b\]7501;state=idle:app=ai-harness/gu)).toHaveLength(4), { timeout: 10_000 });
    pane.pty.write('/new\r');
    await pane.wait('clear=1:mac=', true);
    expect(decode(pane.reports()[1]!).fields.clear).toBe('1');
    expect(pane.reports()).toHaveLength(2);
    pane.pty.write('Fresh durable resume text\r');
    await pane.wait('[Mock AI Response]');
    await vi.waitFor(() => expect(pane.reports()).toHaveLength(3), { timeout: 10_000 });
    const resumed = decode(pane.reports()[2]!);
    expect(resumed.directory).toBe(cwd);
    expect(resumed.argv?.slice(5)).toEqual([...restrictions, '--session-dir', sessionDir]);
    expect(resumed.argv?.[4]).not.toBe(first.argv?.[4]);
    expect(path.dirname(resumed.argv![4]!)).toBe(sessionDir);
    await pane.stop('SIGTERM');
    expect(pane.reports()).toHaveLength(3);
    const status = [...pane.output().matchAll(/\x1b\]7501;([^\x1b]+)\x1b\\/gu)].map(match => match[1]);
    expect(status).toEqual(['state=idle:app=ai-harness', 'state=blocked:app=ai-harness:kind=permission',
      'state=idle:app=ai-harness', 'state=blocked:app=ai-harness:kind=auth', 'state=idle:app=ai-harness',
      'state=blocked:app=ai-harness:kind=question', 'state=idle:app=ai-harness', 'state=clear']);
    expect(pane.output()).not.toContain(token);
    const relaunched = start(resumed.argv!.slice(1), { OSC7577_TOKEN: token });
    await relaunched.wait('editor ready · Enter send');
    if (mode === 'regular') {
      relaunched.pty.write('/tree\r');
      await relaunched.wait('Session tree');
      await relaunched.wait('[user] Fresh durable resume text');
      const beforeClose = relaunched.output().length;
      relaunched.pty.write('\x1b');
      const journal = await store.loadSession(path.basename(resumed.argv![4]!, '.jsonl'));
      expect(journal?.messages[0]?.content).toBe('Fresh durable resume text');
      await vi.waitFor(() => expect(stripVTControlCharacters(relaunched.output().slice(beforeClose))).toContain(`${journal!.title}:`), { timeout: 10_000 });
    } else await relaunched.wait('Fresh durable resume text');
    expect(decode(relaunched.reports()[0]!).argv).toEqual(resumed.argv);
    await relaunched.stop();
    expect(decode(relaunched.reports().at(-1)!).fields.clear).toBe('1');
    expect(relaunched.output()).not.toContain(statusHeader);

    await mkdir(path.join(cwd, '.ai-harness'));
    await writeFile(path.join(cwd, '.ai-harness', 'settings.json'), '{}');
    for (const enabled of [false, true]) {
      const startup = start(['--offline', '--model', 'mock/mock-model', '--tui-mode', mode],
        { AI_HARNESS_AGENT_DIR: agent, ...(enabled ? { AI_HARNESS_PROGRAM_STATUS: '1' } : {}) });
      const states = () => [...startup.output().matchAll(/\x1b\]7501;([^\x1b]+)\x1b\\/gu)].map(match => match[1]);
      await startup.wait('Select an option [5]:');
      const blocked = 'state=blocked:app=ai-harness:kind=permission';
      expect(states()).toEqual(enabled ? [blocked] : []);
      startup.pty.write('5\r');
      await startup.wait('editor ready · Enter send');
      await startup.stop();
      expect(states()).toEqual(enabled ? [blocked, 'state=clear', 'state=idle:app=ai-harness', 'state=clear'] : []);
    }
  } finally {
    for (const child of launches) if (!child.exited) child.pty.kill();
    await rm(root, { force: true, recursive: true });
  }
}
