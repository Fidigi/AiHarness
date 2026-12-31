import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { prepareRasterPreview, readBoundedResourceText, terminalText } from '@ai-harness/core';

export function isWsl(): boolean {
  if (process.platform !== 'linux') return false;
  if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP || process.env.WSLENV) return true;
  try { return /microsoft|wsl/i.test(readFileSync('/proc/version', 'utf8')); }
  catch { return false; }
}

/** Never run Git or follow a worktree pointer outside the approved workspace. */
export async function mountedBranch(cwd: string): Promise<string | undefined> {
  if (!/^\/mnt\/[a-z](?:\/|$)/i.test(cwd)) return;
  try {
    const head = (await readBoundedResourceText(path.join(cwd, '.git', 'HEAD'), 1024)).trimEnd();
    if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(head)) return 'detached';
    const name = /^ref: refs\/heads\/(\S+)$/u.exec(head)?.[1];
    if (name && name.length <= 256 && terminalText(name) === name) return name;
  } catch { /* Missing, linked or changing metadata has no display authority. */ }
  return undefined;
}

// Use stdout instead of giving Windows a writable path or interpolating Linux input into a script.
const windowsImage = `Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$clip = [System.Windows.Forms.Clipboard]
if ($clip::ContainsImage()) {
  $buffer = New-Object System.IO.MemoryStream
  $clip::GetImage().Save($buffer, [System.Drawing.Imaging.ImageFormat]::Png)
  [Console]::Write('image:' + [Convert]::ToBase64String($buffer.ToArray()))
}`;
const windowsText = ` elseif ($clip::ContainsText()) {
  [Console]::Write('text:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($clip::GetText())))
}`;
const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const maxImage = 3 * 1024 * 1024 - 64;

/** One physical paste. A failed transfer must not silently paste different clipboard contents. */
export async function readWslClipboard(signal: AbortSignal): Promise<string | { bytes: Buffer; extension: string } | undefined> {
  const { PATH, DISPLAY, WAYLAND_DISPLAY, XDG_RUNTIME_DIR, XAUTHORITY, WSL_INTEROP } = process.env;
  const env = { PATH: PATH?.split(':').filter(path.isAbsolute).join(':'), DISPLAY, WAYLAND_DISPLAY, XDG_RUNTIME_DIR, XAUTHORITY, WSL_INTEROP };
  const read = (command: string, args: string[], maxBuffer: number) => new Promise<Buffer | undefined>((resolve, reject) => {
    signal.throwIfAborted();
    const child = execFile(command, args, { cwd: '/', env, signal, encoding: 'buffer', maxBuffer, timeout: 3000, killSignal: 'SIGKILL' },
      (error, stdout) => {
        if (error?.killed || error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') reject(error);
        else resolve(error ? undefined : stdout);
      });
    child.stdin?.end();
  });
  const wayland = await read('wl-paste', ['--list-types'], 4096);
  const listing = wayland ?? await read('xclip', ['-selection', 'clipboard', '-t', 'TARGETS', '-o'], 4096);
  const types = listing?.toString().trim().split(/\r?\n/) ?? [];
  const transfer = (type: string, limit: number) => wayland
    ? read('wl-paste', ['--type', type, '--no-newline'], limit)
    : read('xclip', ['-selection', 'clipboard', '-t', type, '-o'], limit);
  let mime = imageTypes.find(type => types.includes(type));
  let bytes: Buffer | undefined;
  if (mime) bytes = await transfer(mime, maxImage);
  else {
    const text = types.find(type => /^text\/plain(?:;\s*charset=utf-8)?$|^UTF8_STRING$/i.test(type));
    const script = text ? windowsImage : windowsImage + windowsText;
    const windows = (await read('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], 4 * 1024 * 1024))?.toString().trim();
    if (windows?.startsWith('image:') || (!text && windows?.startsWith('text:'))) {
      const encoded = windows.slice(windows.indexOf(':') + 1);
      bytes = Buffer.from(encoded, 'base64');
      if (bytes.toString('base64') !== encoded) return;
      if (windows.startsWith('image:')) mime = 'image/png';
    } else if (text) bytes = await transfer(text, 65_536);
  }
  if (!bytes?.length || signal.aborted) return;
  if (!mime) {
    if (bytes.length > 65_536) return;
    return terminalText(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n')).replace(/\t/g, ' ');
  }
  if (bytes.length > maxImage) return;
  const url = `data:${mime};base64,${bytes.toString('base64')}`;
  if (!await prepareRasterPreview({ type: 'image', mediaType: mime, url }, signal)) return;
  return { bytes, extension: mime.slice(6) };
}

const images = new Map<string, number>();

/** Called only after final draft and trust checks; retain paths for the interactive process lifetime. */
export function saveClipboardImage(image: { bytes: Buffer; extension: string }, remaining: number): string {
  const file = `/tmp/ai-harness-clipboard-${randomUUID()}.${image.extension}`;
  if (images.size >= 16 || file.length > remaining || !imageTypes.includes(`image/${image.extension}`)) {
    throw new Error('Clipboard image limit reached.');
  }
  const fd = openSync(file, 'wx', 0o600);
  try {
    if (!images.size) process.once('exit', () => {
      for (const [name, ino] of images) {
        try { if (lstatSync(name).ino === ino) unlinkSync(name); } catch { /* Already removed or unavailable. */ }
      }
    });
    // Track the opened file even if a partial write fails. Never publish a partial path.
    images.set(file, fstatSync(fd).ino);
    writeFileSync(fd, image.bytes);
    return file;
  } finally { closeSync(fd); }
}
