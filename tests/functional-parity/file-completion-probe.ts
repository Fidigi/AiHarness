import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { JsonlSessionStore } from '@ai-harness/core';
import { spawn } from 'node-pty';
import { expect, vi } from 'vitest';

export async function probeFileCompletion(command: string, prefix: string[], directory: string, searchPath: string,
  mode: 'regular' | 'fullscreen', trusted = true): Promise<void> {
  const root = await mkdtemp(path.join(directory, 'files-tty-'));
  const cwd = path.join(root, 'work'), sessions = path.join(root, 'sessions');
  await mkdir(path.join(cwd, 'docs'), { recursive: true });
  const env = { PATH: searchPath, HOME: root, AI_HARNESS_AGENT_DIR: path.join(root, 'agent'), TERM: 'xterm-256color', NO_COLOR: '1' };
  execFileSync('git', ['init', '-q'], { cwd, env });
  await writeFile(path.join(cwd, '.gitignore'), '-u-ignored.txt\n');
  for (const name of ['-test.txt', '-u-a.txt', '-u-b.txt', '-u-ignored.txt', 'docs/two words.md']) {
    await writeFile(path.join(cwd, name), 'NOT_PROMPT_CONTENT');
  }
  await symlink(path.join(cwd, '-u-a.txt'), path.join(cwd, '-u-link.txt'));
  await symlink(root, path.join(cwd, '-u-loop'));
  const tty = spawn(command, [...prefix, trusted ? '--approve' : '--no-approve', '--offline', '--no-extensions', '--no-context-files',
    '--no-tools', '--model', 'mock/mock-model', '--session-dir', sessions, '--session-id', 'files', '--theme', 'dark', '--tui-mode', mode],
    { cwd, env, cols: 140, rows: 35 });
  let output = '', exit: number | undefined;
  tty.onData(chunk => { output += chunk; }); tty.onExit(event => { exit = event.exitCode; });
  const visible = () => stripVTControlCharacters(output);
  const wait = (text: string) => vi.waitFor(() => expect(visible().includes(text), text).toBe(true), { timeout: 5000 });
  try {
    await wait('editor ready · Enter send');
    tty.write('see @-u');
    if (!trusted) {
      await wait('see @-u'); tty.write('\t'); await new Promise(resolve => setTimeout(resolve, 350));
      expect(visible()).not.toContain('.txt');
    } else {
      await wait('> -u-a.txt'); await wait('-u-b.txt');
      tty.write('\x1b[A'); await wait('> -u-b.txt');
      output = ''; tty.write('\x1b[B'); await wait('> -u-a.txt');
      expect(visible()).not.toMatch(/ignored\.txt|-u-link|-u-loop|NOT_PROMPT_CONTENT/u);
      tty.write('\x1b[B'); await wait('> -u-b.txt');
      tty.write('\r'); await wait('see @-u-b.txt ');
      tty.write('@-test'); await wait('> -test.txt'); tty.write('\t'); await wait('see @-u-b.txt @-test.txt ');
      output = ''; tty.write('\x1a'); await wait('> -test.txt');
      tty.write('\x1b'); await new Promise(resolve => setTimeout(resolve, 200));
      tty.write('X'); await wait('see @-u-b.txt @-testX');
      output = ''; tty.write('\x7f'); await wait('> -test.txt'); tty.write('\t'); await wait('see @-u-b.txt @-test.txt ');
      tty.write('@two'); await wait('> docs/two words.md'); tty.write('\x1b\r');
      await wait('see @-u-b.txt @-test.txt @"docs/two words.md"');
      expect(visible()).not.toContain('[Mock AI Response]');
    }
    tty.write('\r'); await wait('[Mock AI Response]');
    await vi.waitFor(() => expect(visible().lastIndexOf('editor ready · Enter send')).toBeGreaterThan(visible().lastIndexOf('[Mock AI Response]')));
    tty.write('/quit\r'); await vi.waitFor(() => expect(exit).toBe(0));
    const session = await new JsonlSessionStore(sessions).loadSession('files');
    expect(session?.messages.filter(m => m.role === 'user').map(m => m.content)).toEqual([
      trusted ? 'see @-u-b.txt @-test.txt @"docs/two words.md"' : 'see @-u',
    ]);
  } finally {
    if (exit === undefined) tty.kill('SIGKILL');
    await rm(root, { force: true, recursive: true });
  }
}
