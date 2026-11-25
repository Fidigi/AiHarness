import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it.each([
  ['regular', undefined], ['fullscreen', undefined], ['regular', 'release-notes'], ['fullscreen', 'release-notes'],
] as const)('native terminal lifecycle (%s, %s)', async (mode, scenario) => {
  const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./fixtures/terminal-interactions.mjs', import.meta.url)), mode, ...(scenario ? [scenario] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 25_000);
    child.stdout.on('data', chunk => { stdout += chunk; }); child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
  expect(result, JSON.stringify(result)).toMatchObject({ code: 0, signal: null });
  expect(result.stdout).toContain(`${scenario ? 'TERMINAL_NOTES_OK' : 'TERMINAL_DIALOG_OK'} ${mode}`);
}, 30_000);
