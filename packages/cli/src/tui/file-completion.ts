import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Only complete the mention ending at the caret, never a command or shell argument. */
export function fileToken(text: string, cursor: number): string | undefined {
  if (Buffer.byteLength(text) > 65_536 || /^[!/\-]/u.test(text.trimStart())) return;
  const before = text.slice(0, cursor);
  return /(?:^|\s)(@(?:"[^"\r\n]{0,256}|[^\s"]{0,256}))$/u.exec(before)?.[1];
}

/** Git's index can include removed paths, submodules and links. Check each component before descending. */
export async function ordinaryFile(cwd: string, name: string, signal: AbortSignal): Promise<boolean> {
  const parts = name.split('/');
  if (parts.length > 32 || parts.some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) return false;
  let current = cwd;
  for (const [i, part] of parts.entries()) {
    signal.throwIfAborted();
    current = path.join(current, part);
    const info = await lstat(current).catch(() => undefined);
    if (!info || (i === parts.length - 1 ? !info.isFile() || info.nlink !== 1 : !info.isDirectory())) return false;
  }
  return true;
}

/** No shell, query argument, fd download, or unfiltered walk if Git is unavailable. */
export async function fileSuggestions(cwd: string, token: string, signal: AbortSignal, redact: (text: string) => string): Promise<string[]> {
  if (!(await lstat(path.join(cwd, '.git'))).isDirectory()) return [];
  const { PATH, SystemRoot, HOME } = process.env;
  const { stdout } = await run('git', ['-C', cwd, '-c', 'core.fsmonitor=false', 'ls-files', '--cached', '--others',
    '--exclude-standard', '-z', '--', '.'], { cwd: path.parse(cwd).root, signal, timeout: 2000, killSignal: 'SIGKILL',
    env: { PATH: PATH?.split(path.delimiter).filter(dir => path.isAbsolute(dir)).join(path.delimiter), SystemRoot, HOME,
      GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_CEILING_DIRECTORIES: path.dirname(cwd) },
    encoding: 'buffer', maxBuffer: 2 * 1024 * 1024 });
  signal.throwIfAborted();
  const query = token.replace(/^@"?/u, '').toLowerCase();
  const matches = new Map<string, number>();
  for (const name of new TextDecoder('utf-8', { fatal: true }).decode(stdout).split('\0', 20_000)) {
    if (!name || name.length > 512 || /[\p{Cc}\p{Cf}\u2028\u2029"\\:]/u.test(name)) continue;
    const position = name.toLowerCase().indexOf(query);
    if (position >= 0) matches.set(name, position);
  }
  const ranked = [...matches].sort(([a, x], [b, y]) => x - y || a.length - b.length || a.localeCompare(b));
  const items: string[] = [];
  for (const [name] of ranked.slice(0, 100)) {
    if (redact(name) === name && await ordinaryFile(cwd, name, signal)) items.push(name);
    if (items.length === 20) break;
  }
  return items;
}
