import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { spawn as spawnPty } from 'node-pty';
import { expect, it, vi } from 'vitest';
import { JsonlSessionStore, SessionManager } from '@ai-harness/core';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));

it.each([undefined, 'resume-hint'] as const)('prints the configured fullscreen exit output (%s) to primary scrollback', async fullscreenExitOutput => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-fullscreen-exit-'));
  const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
  let terminal: ReturnType<typeof spawnPty> | undefined;
  let exited: number | undefined, output = '';
  try {
    await mkdir(cwd); await mkdir(agent);
    await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ quietStartup: true, fullscreenExitOutput,
      fullscreenScrollbar: 'auto', fullscreenWheelScrollLines: 2, terminal: { hyperlinks: fullscreenExitOutput !== 'resume-hint' },
      editorPaddingX: 2, outputPad: fullscreenExitOutput === 'resume-hint' ? 0 : 1,
      showHardwareCursor: fullscreenExitOutput === 'resume-hint', autocompleteMaxVisible: 3,
      ...(fullscreenExitOutput === 'resume-hint' ? { fullscreenCopyOnSelect: false } : {}) }));
    const store = new JsonlSessionStore(sessions), manager = new SessionManager({ store });
    const session = await manager.create({ cwd, title: 'Exit fixture' });
    await manager.addMessage(session.id, { role: 'user', content: 'EARLIEST_WHEEL_MARKER\n' + Array.from({ length: 30 }, (_, row) => `SCROLL_MARKER_${row}`).join('\n') });
    await manager.addMessage(session.id, { role: 'user', content: 'VISIBLE_EXIT_QUESTION' });
    await manager.appendCustomMessage(session.id, 'private', 'PRIVATE_EXIT_CONTEXT', { display: false });
    await manager.addMessage(session.id, { role: 'assistant', content: 'VISIBLE_EXIT_ANSWER\n[safe](https://example.invalid/docs) [blocked](file:///tmp/test)' });
    const file = store.getSessionFilePath(session.id)!, before = await readFile(file);
    // Capture the Wayland request, then refuse it to exercise the existing OSC 52 fallback.
    const copy = path.join(root, 'clipboard.json');
    await writeFile(path.join(agent, 'wl-copy'), `#!${process.execPath}
      const fs = require('node:fs');
      fs.writeFileSync(${JSON.stringify(copy)}, JSON.stringify([process.argv.slice(2), fs.readFileSync(0, 'utf8')]));
      process.exitCode = 1;`, { mode: 0o700 });
    terminal = spawnPty(process.execPath, [cli, '--offline', '--no-approve', '--no-extensions', '--no-context-files', '--model', 'mock/mock-model',
      '--session-dir', sessions, '--session-id', session.id, '--verbose', '--tui-mode', 'fullscreen', '--theme', 'dark'], {
      cwd, cols: 120, rows: 24, env: { PATH: agent, WAYLAND_DISPLAY: 'synthetic-only', HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent, TERM: 'xterm-256color', NO_COLOR: '1' },
    });
    terminal.onData(chunk => { output += chunk; }); terminal.onExit(event => { exited = event.exitCode; });
    const wait = (marker: string) => vi.waitFor(() => expect(output, `exit: ${exited}`).toContain(marker), { timeout: 2_000 });
    await wait('editor ready · Enter send');
    await wait('VISIBLE_EXIT_ANSWER');
    if (fullscreenExitOutput === 'resume-hint') expect(output).not.toContain('\x1b]8;;https://example.invalid/docs');
    else await wait('\x1b]8;;https://example.invalid/docs\x1b\\');
    expect(output).not.toContain('\x1b]8;;file:');
    terminal.write('/\t'); await wait('/help');
    terminal.write('\u0015UNSENT_EXIT_DRAFT'); await wait('UNSENT_EXIT_DRAFT');
    const visible = () => output.slice(output.lastIndexOf('\x1b[2J\x1b[H'));
    expect(visible()).not.toContain('EARLIEST_WHEEL_MARKER');
    expect(visible()).not.toContain('┃');
    const top = () => Number(/SCROLL_MARKER_(\d+)/u.exec(visible())?.[1]);
    const tailTop = top(); expect(tailTop).toBeGreaterThan(10);
    terminal.write('\x1b[<72;5;');
    terminal.write('4M'); // Alt+wheel: fixed two lines × five, framed even when split.
    await vi.waitFor(() => expect(top()).toBe(tailTop - 10));
    expect(visible()).toContain('┃');
    expect(visible()).toContain('UNSENT_EXIT_DRAFT');
    expect(visible()).not.toContain('72;5');
    terminal.write('\x1b[<0;120;3M\x1b[<32;120;3M\x1b[<0;120;3m');
    await vi.waitFor(() => expect(visible()).toContain('EARLIEST_WHEEL_MARKER'));
    terminal.write('\x1b[<73;5;4M\x1b[<73;5;4M\x1b[<73;5;4M\x1b[<73;5;4M');
    await vi.waitFor(() => expect(visible()).toContain('VISIBLE_EXIT_ANSWER'));
    const lines = stripVTControlCharacters(visible()).split('\n');
    const row = lines.findIndex(line => line.includes('VISIBLE_EXIT_ANSWER')) + 1;
    const column = lines[row - 1]!.indexOf('VISIBLE_EXIT_ANSWER') + 1;
    expect(column).toBe(fullscreenExitOutput === 'resume-hint' ? 12 : 13);
    const end = column + 'VISIBLE_EXIT_ANSWER'.length - 1;
    const payload = `\x1b]52;c;${Buffer.from('VISIBLE_EXIT_ANSWER').toString('base64')}\x07`;
    terminal.write(`\x1b[<0;${column};${row}M\x1b[<32;${end};${row}M`);
    await vi.waitFor(() => expect(visible()).toContain('\x1b[7mVISIBLE_EXIT_ANSWER\x1b[27m'));
    expect(output).not.toContain(payload);
    const beforeRelease = output.length;
    terminal.write(`\x1b[<0;${end};${row}m`);
    if (fullscreenExitOutput === 'resume-hint') {
      await vi.waitFor(() => expect(output.slice(beforeRelease)).toContain('\x1b[7mVISIBLE_EXIT_ANSWER'));
      expect(output).not.toContain(payload);
      terminal.write('\x18'); // Ctrl+X copies the selection rather than editing the draft.
    }
    await wait(payload);
    expect(JSON.parse(await readFile(copy, 'utf8'))).toEqual([['-t', 'text/plain'], 'VISIBLE_EXIT_ANSWER']);
    expect(visible()).toContain('UNSENT_EXIT_DRAFT');
    terminal.kill('SIGTERM');
    await vi.waitFor(() => expect(exited, output.slice(-1000)).toBe(0), { timeout: 2_000 });
    const leave = '\x1b[?1049l';
    expect(output.split(leave)).toHaveLength(2);
    expect(output).toContain('\x1b[?1006h');
    expect(output.slice(0, output.indexOf(leave))).toContain('\x1b[?1006l');
    const primary = output.split(leave)[1]!;
    expect(primary).toContain(`--session '${file}' --session-dir '${sessions}'`);
    expect(primary).not.toMatch(/PRIVATE_EXIT_CONTEXT|UNSENT_EXIT_DRAFT|editor ready/u);
    if (fullscreenExitOutput === 'resume-hint') expect(primary).not.toMatch(/VISIBLE_EXIT_(QUESTION|ANSWER)/u);
    else expect(primary).toMatch(/Vous: VISIBLE_EXIT_QUESTION[\s\S]*Assistant: VISIBLE_EXIT_ANSWER/u);
    expect(await readFile(file)).toEqual(before);
  } finally {
    if (terminal && exited === undefined) terminal.kill();
    await rm(root, { recursive: true, force: true });
  }
});
