import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { spawn } from 'node-pty';
import { expect, vi } from 'vitest';
import { JsonlSessionStore } from '@ai-harness/core';

// Docker can share a WSL kernel. Exercise the original Linux key map independently.
export const plainLinuxKeys = {
  WSL_INTEROP: '', WSL_DISTRO_NAME: '', WSLENV: '',
  NODE_OPTIONS: `--import=data:text/javascript;base64,${Buffer.from(`
    import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
    const read = fs.readFileSync;
    fs.readFileSync = (name, ...args) => name === '/proc/version' ? 'Linux version 6.8.0-generic' : read(name, ...args);
    syncBuiltinESMExports();`).toString('base64')}`,
};

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVR4nGNgYPgPRmAKABf2A/1+6zfzAAAAAElFTkSuQmCC';

export async function probeWslTerminal(command: string, prefix: string[], directory: string, searchPath: string,
  mode: 'regular' | 'fullscreen', approved = true): Promise<void> {
  const root = await mkdtemp(path.join(directory, 'wsl-tty-'));
  const cwd = path.join(root, 'work'), sessions = path.join(root, 'sessions'), agent = path.join(root, 'agent');
  const marker = path.join(root, 'read'), scenario = path.join(root, 'case');
  await mkdir(cwd); await mkdir(agent); await writeFile(scenario, 'image');
  for (const helper of ['wl-paste', 'powershell.exe', 'xclip']) {
    await writeFile(path.join(root, helper), `#!/bin/sh
      test "$PWD" = / && test -z "$OPENAI_API_KEY" || exit 1
      echo ${helper} >> '${marker}'
      read -r kind < '${scenario}'
      case ${helper}:$kind in
        wl-paste:image) echo text/plain ;;
        powershell.exe:image) echo 'image:${png}' ;;
        wl-paste:text) if [ "$1" = --list-types ]; then echo text/plain; else printf 'SAFE\\033[31m\\r\\nPASTE'; fi ;;
        wl-paste:large) if [ "$1" = --list-types ]; then echo text/plain; else /usr/bin/head -c 65537 /dev/zero; fi ;;
        wl-paste:slow) if [ "$1" = --list-types ]; then echo text/plain; else /bin/sleep .3; echo STALE; fi ;;
        powershell.exe:*) echo empty ;;
        *) exit 1 ;;
      esac\n`, { mode: 0o700 });
  }
  const terminal = spawn(command, [...prefix, approved ? '--approve' : '--no-approve', '--offline', '--no-extensions', '--no-context-files',
    '--model', 'mock/mock-model', '--session-dir', sessions, '--session-id', 'wsl', '--theme', 'dark', '--tui-mode', mode],
    { cwd, cols: 140, rows: 35, env: { PATH: `${root}:${searchPath}`, HOME: root, WSLENV: 'test', TERM: 'xterm-256color',
      OPENAI_API_KEY: 'synthetic-only', NO_COLOR: '1', AI_HARNESS_AGENT_DIR: agent } });
  let output = '', exit: number | undefined;
  terminal.onData(chunk => { output += chunk; }); terminal.onExit(event => { exit = event.exitCode; });
  const visible = () => stripVTControlCharacters(output);
  const wait = (text: string) => vi.waitFor(() => expect(visible().includes(text), text).toBe(true), { timeout: 5000 });
  try {
    await wait('editor ready · Enter send');
    terminal.write('\x1bv');
    if (!approved) {
      await wait('Clipboard paste requires a trusted workspace');
      await expect(stat(marker)).rejects.toMatchObject({ code: 'ENOENT' });
      terminal.write('/quit\r'); await vi.waitFor(() => expect(exit).toBe(0)); return;
    }
    await wait('.png');
    const file = visible().match(/\/tmp\/ai-harness-clipboard-[a-f0-9-]+\.png/u)![0];
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await readFile(file)).toString('base64')).toBe(png);
    expect(await readFile(marker, 'utf8')).toBe('wl-paste\npowershell.exe\n');
    terminal.write('\x1bz'); await writeFile(scenario, 'large'); terminal.write('\x16');
    await wait('Clipboard paste unavailable');
    await writeFile(scenario, 'slow'); terminal.write('\x1bv');
    await vi.waitFor(async () => expect((await readFile(marker, 'utf8')).trim().split('\n')).toHaveLength(8));
    terminal.write('kept'); await wait('kept'); await new Promise(resolve => setTimeout(resolve, 400));
    expect(visible()).not.toContain('STALE');
    await writeFile(scenario, 'text'); terminal.write('\x16'); await wait('PASTE');
    expect(visible()).not.toContain('[Mock AI Response]');
    terminal.write('\r'); await wait('[Mock AI Response]');
    await vi.waitFor(() => expect(visible().lastIndexOf('editor ready · Enter send')).toBeGreaterThan(visible().lastIndexOf('[Mock AI Response]')));
    terminal.write('/quit\r'); await vi.waitFor(() => expect(exit).toBe(0));
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
    const saved = await new JsonlSessionStore(sessions).loadSession('wsl');
    expect(saved?.messages.filter(row => row.role === 'user').map(row => row.content)).toEqual(['keptSAFE\nPASTE']);
  } finally {
    if (exit === undefined) terminal.kill('SIGKILL');
    await rm(root, { recursive: true, force: true });
  }
}
