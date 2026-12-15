import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const LAUNCHER = '/usr/local/libexec/ai-harness-plantuml';
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_BYTES = 1024 * 1024;
export const MAX_PLANTUML_SOURCE_BYTES = 32 * 1024;
type Failure = 'unavailable' | 'invalid' | 'timeout' | 'aborted';
type Preview = { status: Failure } | { status: 'ready'; png: Buffer };

/** One diagram. No preprocessor directives, filenames or ambient reference inputs. */
export function plantUmlSource(raw: string): string | undefined {
  if (Buffer.byteLength(raw) > MAX_PLANTUML_SOURCE_BYTES || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\p{Cf}]/u.test(raw)) return undefined;
  const source = raw.replace(/\r\n?/gu, '\n').trim();
  const rows = source.split('\n');
  if (!source || rows.length > 512 || rows.some(row => row.trimStart().startsWith('!'))) return undefined;
  const start = /^@start([a-z]{1,20})$/iu.exec(rows[0]!);
  const control = rows.map(row => row.trim()).filter(row => /^@(?:start|end)/iu.test(row));
  if (!control.length) return `@startuml\n${source}\n@enduml\n`;
  if (!start || control.length !== 2 || rows.at(-1)?.toLowerCase() !== `@end${start[1]!.toLowerCase()}`) return undefined;
  return `${source}\n`;
}

async function sandbox(cwd: string, source: string, signal: AbortSignal): Promise<Preview> {
  if (signal.aborted) return { status: 'aborted' };
  return new Promise(resolve => {
    const child = spawn(LAUNCHER, [], { cwd, env: {}, detached: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    let size = 0, failure: Failure | undefined;
    const retire = (reason: Failure): void => {
      if (failure) return;
      failure = reason;
      if (child.pid !== undefined) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already exited. */ }
      }
    };
    const abort = () => retire('aborted');
    const timer = setTimeout(() => retire('timeout'), 5_000).unref();
    signal.addEventListener('abort', abort, { once: true });
    child.once('error', () => { failure ??= 'unavailable'; });
    child.stdin.on('error', () => { /* Early renderer rejection can close stdin. */ });
    child.stdout.on('data', (buffer: Buffer) => {
      if (failure) return;
      size += buffer.length;
      if (size > MAX_BYTES) retire('invalid');
      else chunks.push(buffer);
    });
    child.once('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (failure) resolve({ status: failure });
      else if (code === 125) resolve({ status: 'unavailable' });
      else if (code !== 0) resolve({ status: 'invalid' });
      else resolve({ status: 'ready', png: Buffer.concat(chunks, size) });
    });
    if (signal.aborted) abort();
    child.stdin.end(source);
  });
}

export async function renderPlantUml(source: string, signal: AbortSignal): Promise<Preview> {
  if (process.platform !== 'linux') return { status: 'unavailable' };
  if (signal.aborted) return { status: 'aborted' };
  let cwd: string | undefined;
  try {
    cwd = await mkdtemp(path.join(os.tmpdir(), 'aih-plantuml-'));
    const result = await sandbox(cwd, source, signal);
    if (result.status !== 'ready') return result;
    if (signal.aborted) return { status: 'aborted' };
    const { png } = result;
    if (png.length < 33 || !png.subarray(0, 8).equals(PNG) || png.toString('ascii', 12, 16) !== 'IHDR'
      || png.readUInt32BE(16) > 2048 || png.readUInt32BE(20) > 2048) return { status: 'invalid' };
    const { default: sharp } = await import('sharp');
    const image = sharp(png, { limitInputPixels: 2048 ** 2, failOn: 'warning' });
    const meta = await image.metadata();
    if (meta.format !== 'png' || (meta.pages ?? 1) !== 1) return { status: 'invalid' };
    const clean = await image.png().toBuffer();
    if (signal.aborted) return { status: 'aborted' };
    return clean.length <= MAX_BYTES ? { status: 'ready', png: clean } : { status: 'invalid' };
  } catch { return { status: 'invalid' }; }
  finally { if (cwd) await rm(cwd, { recursive: true, force: true }).catch(() => undefined); }
}
