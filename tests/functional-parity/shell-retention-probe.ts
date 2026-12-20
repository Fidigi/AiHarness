import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { spawn as spawnPty } from 'node-pty';
import { JsonlSessionStore } from '@ai-harness/core';
import { expect, vi } from 'vitest';

export async function probeShellRetention(command: string, prefix: string[], directory: string, searchPath: string,
  mode: 'regular' | 'fullscreen'): Promise<void> {
  const root = await mkdtemp(path.join(directory, 'shell-retention-'));
  const cwd = path.join(root, 'work'), tmp = path.join(root, 'blocked'), journals = path.join(root, 'journals');
  let terminal: ReturnType<typeof spawnPty> | undefined, exited: { exitCode: number } | undefined;
  try {
    await mkdir(cwd); await writeFile(tmp, 'untouched');
    await writeFile(path.join(cwd, 'probe.cjs'), `require('node:fs').appendFileSync('marker', 'x'); process.stdout.write('a'.repeat(54000)+'TAIL_PROOF\\n\\n');`);
    terminal = spawnPty(command, [...prefix, '--approve', '--offline', '--no-extensions', '--no-context-files', '--model', 'mock/mock-model',
      '--session-dir', journals, '--session-id', 'shell-proof', '--tui-mode', mode, '--theme', 'dark'], { cwd, cols: 160, rows: 35,
      env: { PATH: searchPath, HOME: root, TMPDIR: tmp, TERM: 'xterm-256color', NO_COLOR: '1', AI_HARNESS_AGENT_DIR: path.join(root, 'agent') } });
    let output = '';
    terminal.onData(chunk => { output += chunk; }); terminal.onExit(result => { exited = result; });
    const wait = (text: string) => vi.waitFor(() => expect(stripVTControlCharacters(output).includes(text), text).toBe(true), { timeout: 10000 });
    await wait('editor ready');
    terminal.write('!node probe.cjs\r');
    await wait(mode === 'regular' ? 'Full output unavailable: ENOTDIR' : 'sortie complète indisponible : ENOTDIR');
    expect(output).not.toContain(tmp); expect(output.includes('TAIL_PROOF')).toBe(true);
    terminal.write('/quit\r');
    await vi.waitFor(() => expect(exited).toMatchObject({ exitCode: 0 }), { timeout: 10000 });
    expect(await readFile(path.join(cwd, 'marker'), 'utf8')).toBe('x');
    const journal = await new JsonlSessionStore(journals).loadSession('shell-proof');
    expect(journal?.commands).toMatchObject([{ exitCode: 0, status: 'completed', truncated: true, fullOutputError: 'ENOTDIR' }]);
    expect(journal?.commands?.[0].downloadPath).toBeUndefined();
  } finally {
    if (!exited) terminal?.kill('SIGKILL');
    await rm(root, { force: true, recursive: true });
  }
}
