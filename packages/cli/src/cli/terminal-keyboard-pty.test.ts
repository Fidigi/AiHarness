import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn as spawnPty } from 'node-pty';
import { expect, it, vi } from 'vitest';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));

it.each([['regular', 'kitty'], ['fullscreen', 'xterm']] as const)('negotiates %s %s keys in a real PTY', async (mode, protocol) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-terminal-protocol-'));
  const cwd = path.join(root, 'work'), agent = path.join(root, 'agent');
  let terminal: ReturnType<typeof spawnPty> | undefined;
  let output = '', exited: number | undefined;
  try {
    await mkdir(cwd); await mkdir(agent);
    if (mode === 'fullscreen') await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ terminal: { showTerminalProgress: true } }));
    terminal = spawnPty(process.execPath, [cli, '--offline', '--no-approve', '--no-extensions', '--no-context-files', '--no-session',
      '--model', 'mock/mock-model', '--verbose', '--theme', 'dark', '--tui-mode', mode], { cwd, cols: 160, rows: 30,
      env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent, TERM: 'xterm-256color', NO_COLOR: '1' } });
    terminal.onData(chunk => { output += chunk; }); terminal.onExit(event => { exited = event.exitCode; });
    const wait = (marker: string) => vi.waitFor(() => expect(output, `exit ${exited}`).toContain(marker), { timeout: 2_000 });
    await wait('\x1b[>7u\x1b[?u\x1b[c');
    terminal.write(protocol === 'kitty' ? '\x1b[?7u\x1b[?1;2c' : '\x1b[?1;2c');
    if (protocol === 'xterm') await wait('\x1b[>4;2m');
    terminal.write('DRAFT_BEFORE'); await wait('DRAFT_BEFORE');
    const encode = (code: number, modifier = 1) => protocol === 'kitty' ? `\x1b[${code};${modifier}u` : `\x1b[27;${modifier};${code}~`;
    terminal.write(encode(13, 2)); // Shift+Enter is a newline, not Send.
    terminal.write('DRAFT_AFTER'); await wait('DRAFT_AFTER');
    if (protocol === 'kitty') terminal.write('\x1b[13;1:3u');
    terminal.write(encode(117, 5)); // Existing Ctrl+U action clears the whole multiline draft.
    expect(output).not.toContain('[Mock AI Response]');
    if (mode === 'fullscreen') {
      terminal.write('progress fixture'); terminal.write(encode(13));
      await wait('\x1b]9;4;3\x07'); await wait('[Mock AI Response]'); await wait('\x1b]9;4;0\x07');
      expect(output.indexOf('\x1b]9;4;3\x07')).toBeLessThan(output.indexOf('\x1b]9;4;0\x07'));
    }
    terminal.write('/quit'); await wait('/quit');
    terminal.write(encode(13));
    await vi.waitFor(() => expect(exited).toBe(0), { timeout: 2_000 });
    if (mode === 'regular') expect(output).not.toMatch(/\[Mock AI Response\]|\x1b\]9;4;/u);
    expect(output).toContain(protocol === 'kitty' ? '\x1b[<1u' : '\x1b[>4;0m');
    if (mode === 'fullscreen') expect(output.indexOf('\x1b[>4;0m')).toBeLessThan(output.indexOf('\x1b[?1049l'));
  } finally {
    if (terminal && exited === undefined) terminal.kill();
    await rm(root, { recursive: true, force: true });
  }
});
