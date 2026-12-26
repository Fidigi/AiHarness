import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getSystemErrorName } from 'node:util';

const supervisor = fileURLToPath(new URL('./owned-process.py', import.meta.url));
const cancelledError = () => Object.assign(new Error('Process cancelled: owner withdrew.'), { name: 'AbortError' });

// Private test transport: preserve stdin/channels/argv/env and native wait status.
// A subreaper, not a process-group guess, owns even detached descendants.
export function spawnOwned(command, args, options) {
  const { signal, ...native } = options;
  if (signal?.aborted) throw cancelledError();
  if (process.platform !== 'linux') throw new Error('Owned test subprocess requires the canonical Linux Docker profile.');
  const channels = native.stdio === 'inherit' ? ['inherit', 'inherit', 'inherit'] : [native.stdio?.[0] ?? 'pipe', 'pipe', 'pipe'];
  const child = spawn('/usr/bin/python3', [supervisor, command, ...args], {
    ...native, stdio: [...channels, 'pipe', 'pipe'],
  });
  const control = child.stdio[3], receipt = child.stdio[4];
  let requested = false, cancelled = false, metadata = '', invalid = false, launchError;
  const stop = () => {
    if (requested) return;
    requested = true;
    control.end('x');
  };
  const abort = () => { cancelled = true; stop(); };
  const controlError = () => control.destroy(); // EOF also withdraws ownership.
  const collect = chunk => {
    if (Buffer.byteLength(metadata) + chunk.length > 2048) { invalid = true; stop(); return; }
    metadata += chunk.toString('utf8');
  };
  const receiptError = () => { invalid = true; stop(); };
  control.on('error', controlError);
  receipt.on('error', receiptError);
  receipt.on('data', collect);
  const result = new Promise((resolve, reject) => {
    child.once('error', error => { launchError = error; });
    child.once('close', (code, nativeSignal) => {
      signal?.removeEventListener('abort', abort);
      receipt.removeListener('data', collect);
      receipt.removeListener('error', receiptError);
      control.removeListener('error', controlError);
      control.destroy();
      let record;
      try { record = JSON.parse(metadata); } catch { /* Missing is not retired. */ }
      let error = launchError;
      if (!error && (invalid || record?.retired !== true || record.code !== code || record.signal !== nativeSignal)) {
        error = new Error('Process retirement: native lifetime receipt unavailable or inconsistent.');
      }
      if (!error && record.execErrno) error = Object.assign(new Error('Process spawn failed.'), { code: getSystemErrorName(-record.execErrno) });
      if (!error && cancelled) error = cancelledError();
      if (error) reject(Object.assign(error, { process: { phase: cancelled ? 'cancel' : record?.execErrno ? 'spawn' : 'retirement',
        code, signal: nativeSignal, retired: record?.retired === true,
        reapedDescendants: record?.reapedDescendants ?? null, cleanupMs: record?.cleanupMs ?? null } }));
      else resolve(record);
    });
  });
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  return { child, stop, result };
}
