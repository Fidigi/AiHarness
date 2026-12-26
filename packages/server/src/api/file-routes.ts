import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants, watch as watchFileSystem } from 'node:fs';
import { access, lstat, open } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import { Router, type Request } from 'express';
import {
  atomicWriteStableFile,
  filteredProcessEnvironment,
  openStableDirectoryHandle,
  readStableDirectoryEntries,
  readStableDirectorySnapshot,
  StableFileError,
  withWorkspaceFileMutation,
  type CredentialRedactionStream,
} from '@ai-harness/core';
import type { RuntimeServices } from '../runtime/services.js';
import { captureFileWriter, requireCapability } from '../security/request-security.js';
import { SseChannel } from './sse-channel.js';
import { docxPreview, DocumentPreviewError } from './docx-preview.js';
import { htmlPreview } from './html-preview.js';
import { FILE_TRANSFER_BYTES, MAX_UPLOAD_FILES, readMultipartUpload } from './file-upload.js';
import { sessionCopyRequest } from './session-copy-request.js';
import { createFileManagementRouter, managedEntryRevision } from './file-management.js';

const execFileAsync = promisify(execFile);
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const MAX_EDIT_BYTES = 256 * 1024;
const SOURCE_PAGE_BYTES = 256 * 1024;
const MAX_SOURCE_READS = 32;
const SOURCE_READ_TTL_MS = 5 * 60_000;
const MAX_PAGED_SOURCE_BYTES = 64 * 1024 * 1024;
const MAX_LEGACY_UPLOAD_BYTES = 6 * 1024 * 1024;
const MAX_INDEX_ENTRIES = 100_000;
const MAX_DIRECTORY_ENTRIES = 10_000;
const MAX_FILE_WATCHERS = 128;
const MAX_CONCURRENT_DOWNLOADS = 4;
const gitEnvironment = (): NodeJS.ProcessEnv => ({ ...filteredProcessEnvironment(), LC_ALL: 'C' });

function isWithin(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${path.sep}`);
}

async function workspaceRequest(
  services: RuntimeServices,
  request: Request,
  kind: 'file' | 'directory' | 'any' = 'any',
  mustExist = true,
): Promise<{ cwd: string; target: string; relativePath: string }> {
  const cwdInput = typeof request.query.cwd === 'string' ? request.query.cwd : request.body?.cwd;
  if (typeof cwdInput !== 'string') throw Object.assign(new Error('cwd requis.'), { status: 400 });
  const cwd = await services.workspaceManager.resolve(cwdInput, { kind: 'directory' });
  if (!await services.trustManager.isTrusted(cwd)) {
    throw Object.assign(new Error('Workspace non approuvé.'), { status: 409, code: 'PROJECT_TRUST_REQUIRED' });
  }
  const input = typeof request.query.path === 'string'
    ? request.query.path
    : typeof request.body?.path === 'string' ? request.body.path : '.';
  const target = await services.workspaceManager.resolve(input, { base: cwd, kind, mustExist });
  if (!isWithin(cwd, target)) throw Object.assign(new Error('Chemin hors du workspace actif.'), { status: 403 });
  return { cwd, target, relativePath: path.relative(cwd, target) || '.' };
}

function fuzzyScore(candidate: string, query: string): number | undefined {
  if (!query) return 0;
  const value = candidate.toLocaleLowerCase();
  const exact = value.indexOf(query);
  if (exact >= 0) return exact * 2 + candidate.length / 10_000;
  let cursor = 0;
  let gap = 0;
  for (const character of query) {
    const found = value.indexOf(character, cursor);
    if (found < 0) return undefined;
    gap += found - cursor;
    cursor = found + 1;
  }
  return 1_000 + gap + candidate.length / 10_000;
}

function rankPaths(values: string[], query: string): string[] {
  return values
    .map(value => ({ value, score: fuzzyScore(value, query) }))
    .filter((entry): entry is { value: string; score: number } => entry.score !== undefined)
    .sort((left, right) => left.score - right.score || left.value.localeCompare(right.value))
    .map(entry => entry.value);
}

function languageFor(filePath: string): string {
  const extension = path.extname(filePath).slice(1).toLowerCase();
  return ({
    ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
    py: 'python', rb: 'ruby', rs: 'rust', go: 'go', java: 'java',
    json: 'json', md: 'markdown', css: 'css', html: 'html', yml: 'yaml', yaml: 'yaml',
    sh: 'shell', bash: 'shell', zsh: 'shell', toml: 'toml', xml: 'xml', svg: 'svg',
  } as Record<string, string>)[extension] ?? 'text';
}

type GitStatusEntry = {
  path: string;
  originalPath?: string;
  status: string;
  staged: boolean;
  additions?: number;
  deletions?: number;
};

function boundedNulRecords(output: string, limit: number): { records: string[]; truncated: boolean } {
  const records: string[] = [];
  let cursor = 0;
  while (cursor < output.length && records.length <= limit) {
    const separator = output.indexOf('\0', cursor);
    const end = separator < 0 ? output.length : separator;
    const value = output.slice(cursor, end);
    cursor = end + 1;
    if (value) records.push(value);
  }
  return { records: records.slice(0, limit), truncated: records.length > limit || cursor < output.length };
}

function parseGitStatus(output: string): GitStatusEntry[] {
  const { records } = boundedNulRecords(output, MAX_INDEX_ENTRIES * 2);
  const result: GitStatusEntry[] = [];
  for (let index = 0; index < records.length && result.length < MAX_INDEX_ENTRIES; index++) {
    const record = records[index];
    const code = record.slice(0, 2);
    const filePath = record.slice(3);
    const renamed = code.includes('R') || code.includes('C');
    const originalPath = renamed ? records[++index] : undefined;
    result.push({
      path: filePath,
      ...(originalPath ? { originalPath } : {}),
      status: code === '??' ? 'untracked' : code.includes('D') ? 'deleted'
        : code.includes('A') ? 'added' : code.includes('U') ? 'conflict' : renamed ? 'renamed' : 'modified',
      staged: code[0] !== ' ' && code[0] !== '?',
    });
  }
  return result;
}

async function gitStatus(cwd: string): Promise<{
  repository: boolean;
  files: GitStatusEntry[];
  total: number;
  additions: number;
  deletions: number;
}> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', cwd, 'status', '--porcelain=v1', '-z'], {
      timeout: 10_000,
      maxBuffer: 5 * 1024 * 1024,
      encoding: 'utf8',
      env: gitEnvironment(),
    });
    const files = parseGitStatus(stdout);
    const stats = new Map<string, { additions?: number; deletions?: number }>();
    try {
      const { stdout: diff } = await execFileAsync('git', ['-C', cwd, 'diff', '--numstat', 'HEAD'], {
        timeout: 10_000, env: gitEnvironment(),
      });
      for (const line of diff.trim().split('\n').filter(Boolean)) {
        const [added, deleted, ...nameParts] = line.split('\t');
        const filePath = nameParts.join('\t');
        const additions = added === '-' ? undefined : Number(added) || 0;
        const deletions = deleted === '-' ? undefined : Number(deleted) || 0;
        stats.set(filePath, { additions, deletions });
      }
    } catch { /* Initial repositories may not have HEAD yet. */ }
    let additions = 0;
    let deletions = 0;
    for (const file of files) {
      Object.assign(file, stats.get(file.path));
      additions += file.additions ?? 0;
      deletions += file.deletions ?? 0;
    }
    return { repository: true, files, total: files.length, additions, deletions };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && (error.code === 128 || error.code === 'ENOENT')) {
      return { repository: false, files: [], total: 0, additions: 0, deletions: 0 };
    }
    throw error;
  }
}

async function readStableDownload(target: string, maxBytes = FILE_TRANSFER_BYTES,
  range?: { offset: number; count: number; revision?: string }, signal?: AbortSignal): Promise<{
  bytes: Buffer;
  size: number;
  modifiedAt: string;
  revision: string;
  mode: number;
}> {
  const parentPath = path.dirname(target);
  const parentHandle = await openStableDirectoryHandle(parentPath).catch(() => {
    throw Object.assign(new Error('Répertoire de fichier instable.'), { status: 409 });
  });
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const parentOpened = await parentHandle.stat();
    const parentBefore = await lstat(parentPath);
    if (!parentOpened.isDirectory() || !parentBefore.isDirectory() || parentBefore.isSymbolicLink()
      || parentOpened.dev !== parentBefore.dev || parentOpened.ino !== parentBefore.ino) {
      throw Object.assign(new Error('Répertoire de fichier instable.'), { status: 409 });
    }
    const anchoredTarget = process.platform === 'linux'
      ? `/proc/self/fd/${parentHandle.fd}/${path.basename(target)}`
      : target;
    const before = await lstat(anchoredTarget);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1) {
      throw Object.assign(new Error('Fichier indisponible pour le téléchargement.'), { status: 409 });
    }
    if (before.size > maxBytes) {
      throw Object.assign(new Error('Fichier trop volumineux pour le téléchargement.'), {
        status: 413,
        stableSize: before.size,
        stableModifiedAt: before.mtime.toISOString(),
      });
    }
    handle = await open(
      anchoredTarget,
      fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
    );
    const opened = await handle.stat();
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== before.dev || opened.ino !== before.ino
      || opened.size !== before.size || opened.size > maxBytes) {
      throw Object.assign(new Error('Le fichier a changé pendant son ouverture.'), { status: 409 });
    }
    const revision = [parentOpened.dev, parentOpened.ino, opened.dev, opened.ino, opened.size, opened.mtimeMs, opened.ctimeMs].join(':');
    const start = range?.offset ?? 0;
    if ((range?.revision && range.revision !== revision) || start > opened.size) {
      throw Object.assign(new Error('Le fichier a changé depuis la lecture précédente.'), { status: 409, code: 'FILE_SOURCE_CHANGED' });
    }
    signal?.throwIfAborted();
    const bytes = Buffer.allocUnsafe(Math.min(opened.size - start, range?.count ?? opened.size));
    let offset = 0;
    while (offset < bytes.length) {
      signal?.throwIfAborted();
      const result = await handle.read(bytes, offset, bytes.length - offset, start + offset);
      if (result.bytesRead === 0) break;
      offset += result.bytesRead;
    }
    const [after, targetAfter, parentAfter, parentPathAfter] = await Promise.all([
      handle.stat(), lstat(anchoredTarget), parentHandle.stat(), lstat(parentPath),
    ]);
    if (offset !== bytes.length || after.dev !== opened.dev || after.ino !== opened.ino
      || after.nlink !== 1 || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs
      || after.ctimeMs !== opened.ctimeMs || !targetAfter.isFile() || targetAfter.isSymbolicLink()
      || targetAfter.nlink !== 1 || targetAfter.dev !== after.dev || targetAfter.ino !== after.ino
      || targetAfter.size !== after.size || targetAfter.mtimeMs !== after.mtimeMs
      || targetAfter.ctimeMs !== after.ctimeMs || parentAfter.dev !== parentOpened.dev
      || parentAfter.ino !== parentOpened.ino || !parentPathAfter.isDirectory()
      || parentPathAfter.isSymbolicLink() || parentPathAfter.dev !== parentOpened.dev
      || parentPathAfter.ino !== parentOpened.ino) {
      throw Object.assign(new Error('Le fichier a changé pendant sa lecture.'), { status: 409 });
    }
    return { bytes, size: after.size, modifiedAt: after.mtime.toISOString(), revision, mode: after.mode };
  } finally {
    await handle?.close().catch(() => undefined);
    await parentHandle.close().catch(() => undefined);
  }
}

function textEncoding(bytes: Buffer): 'utf-16le' | 'utf-16be' | 'utf-8' | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  return bytes.subarray(0, 8_192).includes(0) ? undefined : 'utf-8';
}

type SourcePage = { content: string; nextOffset: number; size: number; modifiedAt: string; binary?: true };
type SourceRead = {
  target: string; cwd: string; revision: string; decoder: TextDecoder; redactor: CredentialRedactionStream;
  offset: number; page: SourcePage; busy: boolean; expiresAt: number;
};

function containsKnownCredential(services: RuntimeServices, bytes: Buffer): boolean {
  const redactor = services.createTextRedactor();
  const decoder = new TextDecoder('utf-8');
  const chunkBytes = 64 * 1024;
  for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
    redactor.push(decoder.decode(bytes.subarray(offset, offset + chunkBytes), { stream: true }));
    if (redactor.redacted) return true;
  }
  redactor.push(decoder.decode());
  redactor.flush();
  return redactor.redacted;
}

function isEditPath(cwd: string, target: string, input: unknown): boolean {
  return typeof input === 'string' && !/[\\:\u0000-\u001f\u007f]/u.test(input)
    && input.split('/').every(part => part && part !== '.' && part !== '..')
    && !target.split(path.sep).some(part => part.toLowerCase() === '.git')
    && path.join(cwd, input) === target;
}

async function canEditPath(services: RuntimeServices, cwd: string, target: string, input: unknown): Promise<boolean> {
  const parent = path.dirname(target);
  return isEditPath(cwd, target, input) && (parent === cwd || await services.trustManager.isTrusted(parent));
}

function editSnapshot(services: RuntimeServices, cwd: string, target: string, source: Awaited<ReturnType<typeof readStableDownload>>) {
  if (source.size > MAX_EDIT_BYTES) return { reason: 'size' } as const;
  if ((source.mode & 0o7000) !== 0 || (source.mode & 0o222) === 0 || services.redactText(target) !== target) return { reason: 'access' } as const;
  if (source.bytes.includes(0) || path.extname(target).toLowerCase() === '.pdf') return { reason: 'encoding' } as const;
  let content: string;
  try { content = new TextDecoder('utf-8', { fatal: true }).decode(source.bytes); }
  catch { return { reason: 'encoding' } as const; }
  const crlf = content.includes('\r');
  if (crlf && /\r(?!\n)|(?<!\r)\n/u.test(content)) return { reason: 'encoding' } as const;
  if (containsKnownCredential(services, source.bytes)) return { reason: 'redacted' } as const;
  const base = createHash('sha256').update(JSON.stringify([cwd, target, source.revision, source.mode])).update(source.bytes).digest('hex');
  const bom = source.bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]));
  return { base, crlf, bom, content: crlf ? content.replace(/\r\n/gu, '\n') : content } as const;
}

const editConflict = () => Object.assign(new Error('Le fichier a changé depuis son ouverture.'), { status: 409, code: 'FILE_EDIT_CONFLICT' });

function availableUploadPath(directory: string, name: string, occupied: Set<string>): string {
  const extension = path.extname(name);
  const stem = path.basename(name, extension);
  for (let suffix = 1; suffix <= 10_000; suffix++) {
    const candidate = path.join(directory, `${stem} (${suffix})${extension}`);
    if (!occupied.has(candidate)) return candidate;
  }
  throw Object.assign(new Error('Impossible de choisir un nom de fichier libre.'), { status: 409 });
}

function readLegacyUpload(input: unknown): Array<{ name: unknown; bytes: Buffer }> {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_UPLOAD_FILES) {
    throw Object.assign(new Error('Entre 1 et 20 fichiers sont requis.'), { status: 400 });
  }
  let total = 0;
  return input.map(file => {
    const content: unknown = file?.content;
    if (typeof content !== 'string' || content.length > 12 * 1024 * 1024
      || content.length % 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(content)) {
      throw Object.assign(new Error('Upload invalide.'), { status: 400 });
    }
    const bytes = Buffer.from(content, 'base64');
    if (bytes.toString('base64') !== content) throw Object.assign(new Error('Upload invalide.'), { status: 400 });
    total += bytes.length;
    if (bytes.length > MAX_LEGACY_UPLOAD_BYTES || total > 9 * 1024 * 1024) {
      throw Object.assign(new Error('Fichier ou lot uploadé trop volumineux.'), { status: 413 });
    }
    return { name: file.name, bytes };
  });
}

async function writeStableUpload(destination: string, bytes: Buffer, overwrite: boolean, signal: AbortSignal, beforeCommit: () => Promise<void>): Promise<void> {
  try {
    await atomicWriteStableFile(destination, bytes, {
      overwrite,
      maxBytes: FILE_TRANSFER_BYTES,
      mode: 0o600,
      signal,
      beforeCommit,
    });
  } catch (error) {
    if (!(error instanceof StableFileError)) throw error;
    throw Object.assign(new Error(error.code === 'target-exists'
      ? 'Le fichier existe déjà.' : 'La destination d’upload est instable.'), {
      status: error.code === 'invalid-content' ? 413 : 409,
      ...(error.code === 'target-exists' ? { code: 'FILE_EXISTS' } : {}),
    });
  }
}

export function createFileRouter(servicesPromise: Promise<RuntimeServices>, projectPaths: () => Promise<string[]>): Router {
  const router = Router();
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store').set('X-Content-Type-Options', 'nosniff');
    next();
  });
  const managedWatches = new Set<{ target: string; invalidate: () => void }>();
  router.use(createFileManagementRouter(servicesPromise, projectPaths, source => {
    for (const watch of managedWatches) if (isWithin(source, watch.target)) watch.invalidate();
  }));
  let activeWatchers = 0;
  let activeDownloads = 0;
  let uploading = false;
  const sourceReads = new Map<string, SourceRead>();

  router.get('/', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const { cwd, target, relativePath } = await workspaceRequest(services, request, 'directory');
      const listing = await readStableDirectorySnapshot(target, MAX_DIRECTORY_ENTRIES);
      const entries = listing.entries.filter(({ entry }) => entry.name !== '.git' && entry.name !== '.DS_Store');
      const status = await gitStatus(cwd);
      const statusByPath = new Map(status.files.map(file => [file.path, file]));
      const changedDirectories = new Set<string>();
      for (const file of status.files) {
        const parts = file.path.split('/');
        for (let index = 1; index < parts.length; index++) {
          changedDirectories.add(parts.slice(0, index).join('/'));
        }
      }
      const manage = captureFileWriter(request)?.current() === true;
      response.json({
        cwd,
        path: relativePath,
        truncated: listing.truncated,
        ...(manage ? { manage: true } : {}),
        entries: entries.map(({ entry, stats }) => {
          const entryPath = path.relative(cwd, path.join(target, entry.name)).split(path.sep).join('/');
          const exact = statusByPath.get(entryPath);
          return {
            name: entry.name,
            path: entryPath,
            isDirectory: stats.isDirectory(),
            isSymbolicLink: stats.isSymbolicLink(),
            hidden: entry.name.startsWith('.'),
            ...(manage ? { revision: managedEntryRevision(cwd, entryPath, stats) } : {}),
            ...(exact ? { gitStatus: exact.status }
              : stats.isDirectory() && changedDirectories.has(entryPath) ? { gitStatus: 'changed' } : {}),
          };
        }).sort((left, right) => Number(right.isDirectory) - Number(left.isDirectory) || left.name.localeCompare(right.name)),
      });
    } catch (error) { next(error); }
  });

  router.get('/content', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const { cwd, target, relativePath } = await workspaceRequest(services, request, 'file');
      const writer = captureFileWriter(request);
      let stable;
      try {
        stable = await readStableDownload(target, MAX_SOURCE_BYTES);
      } catch (error) {
        const boundedError = error as {
          status?: unknown;
          stableSize?: unknown;
          stableModifiedAt?: unknown;
        };
        if (boundedError.status !== 413 || typeof boundedError.stableSize !== 'number'
          || typeof boundedError.stableModifiedAt !== 'string') throw error;
        response.status(413).json({
          error: 'Fichier trop volumineux pour l’aperçu.',
          path: relativePath.split(path.sep).join('/'),
          name: path.basename(target),
          size: boundedError.stableSize,
          modifiedAt: boundedError.stableModifiedAt,
          language: languageFor(target),
          binary: false,
          tooLarge: true,
          downloadable: boundedError.stableSize <= FILE_TRANSFER_BYTES,
          sourcePageable: boundedError.stableSize <= MAX_PAGED_SOURCE_BYTES,
          ...(writer?.current() ? { edit: { reason: 'size' } } : {}),
        });
        return;
      }
      const { bytes } = stable;
      const encoding = textEncoding(bytes);
      const content = encoding ? new TextDecoder(encoding).decode(bytes) : undefined;
      const binary = content === undefined;
      const editable = writer ? await canEditPath(services, cwd, target, request.query.path) : false;
      const edit = writer?.current() ? editable ? editSnapshot(services, cwd, target, stable) : { reason: 'access' } as const : undefined;
      response.json({
        path: relativePath.split(path.sep).join('/'),
        name: path.basename(target),
        size: stable.size,
        modifiedAt: stable.modifiedAt,
        language: languageFor(target),
        binary,
        lineCount: content === undefined ? undefined : content.split('\n').length,
        content,
        ...(edit ? { edit: 'base' in edit ? { base: edit.base } : { reason: edit.reason } } : {}),
      });
    } catch (error) { next(error); }
  });

  router.put('/content', requireCapability('files:write'), async (request, response, next) => {
    const lifetime = sessionCopyRequest(request, response);
    let releaseCheckout: (() => void) | undefined;
    try {
      const writer = captureFileWriter(request);
      const requireWriter = () => {
        lifetime.signal.throwIfAborted();
        if (!writer?.current()) throw Object.assign(new Error('Permission insuffisante.'), { status: 403 });
      };
      requireWriter();
      const { base, text } = request.body ?? {};
      if (!request.is('application/json') || typeof request.query.cwd !== 'string' || typeof request.query.path !== 'string'
        || typeof base !== 'string' || !/^[0-9a-f]{64}$/u.test(base) || typeof text !== 'string' || /[\r\0]/u.test(text)) {
        throw Object.assign(new Error('Modification de fichier invalide.'), { status: 400 });
      }
      if (Buffer.byteLength(text) > MAX_EDIT_BYTES) throw Object.assign(new Error('Fichier trop volumineux.'), { status: 413 });
      if (Buffer.from(text).toString('utf8') !== text) throw Object.assign(new Error('Texte UTF-8 invalide.'), { status: 400 });
      const services = await servicesPromise;
      const { cwd, target } = await workspaceRequest(services, request, 'file');
      if (!await canEditPath(services, cwd, target, request.query.path)) throw Object.assign(new Error('Fichier non modifiable.'), { status: 403 });
      releaseCheckout = services.workspaceManager.retainCheckoutUse(cwd);
      const readCurrent = async () => {
        requireWriter();
        const current = await workspaceRequest(services, request, 'file');
        if (current.cwd !== cwd || current.target !== target) throw editConflict();
        if (!await canEditPath(services, cwd, target, request.query.path)) throw Object.assign(new Error('Fichier non modifiable.'), { status: 403 });
        const stable = await readStableDownload(target, MAX_EDIT_BYTES, undefined, lifetime.signal).catch(error => {
          if (error?.status === 409 || error?.status === 413 || error?.code === 'ENOENT') throw editConflict();
          throw error;
        });
        const edit = editSnapshot(services, cwd, target, stable);
        if (!('base' in edit) || edit.base !== base) throw editConflict();
        return { edit, mode: stable.mode & 0o777 };
      };
      await withWorkspaceFileMutation(target, async () => {
        const { edit, mode } = await readCurrent();
        if (text === edit.content) return;
        const bytes = Buffer.from((edit.bom ? '\uFEFF' : '') + (edit.crlf ? text.replace(/\n/gu, '\r\n') : text));
        if (bytes.length > MAX_EDIT_BYTES) throw Object.assign(new Error('Fichier trop volumineux.'), { status: 413 });
        if (containsKnownCredential(services, bytes)) throw Object.assign(new Error('Le texte contient une valeur sensible active.'), {
          status: 409, code: 'CREDENTIAL_REDACTION_REQUIRED',
        });
        await atomicWriteStableFile(target, bytes, { overwrite: true, mode, maxBytes: MAX_EDIT_BYTES, signal: lifetime.signal,
          beforeCommit: async () => { await readCurrent(); requireWriter(); } });
      });
      if (!lifetime.signal.aborted) response.sendStatus(204);
    } catch (error) {
      if (!lifetime.signal.aborted) next(error instanceof StableFileError ? editConflict() : error);
    } finally { releaseCheckout?.(); lifetime.dispose(); }
  });

  router.get('/source', async (request, response, next) => {
    let read: SourceRead | undefined;
    try {
      const services = await servicesPromise;
      const { cwd, target } = await workspaceRequest(services, request, 'file');
      const { cursor, after } = request.query;
      const offset = typeof after === 'string' && /^(0|[1-9]\d{0,8})$/u.test(after) ? Number(after) : after === undefined ? 0 : -1;
      if (offset < 0 || (cursor === undefined ? offset !== 0 : typeof cursor !== 'string' || !/^[\da-f-]{36}$/u.test(cursor))) {
        response.status(400).json({ error: 'Invalid source cursor.' }); return;
      }
      const now = Date.now();
      for (const [key, value] of sourceReads) if (!value.busy && value.expiresAt <= now) sourceReads.delete(key);
      if (typeof cursor === 'string') {
        const owned = sourceReads.get(cursor);
        if (!owned || owned.target !== target || owned.cwd !== cwd || owned.busy || owned.expiresAt <= now
          || (offset !== owned.offset && (offset !== owned.page.nextOffset || offset >= owned.page.size))) {
          response.status(409).json({ error: 'Open the source again.', code: 'FILE_SOURCE_CHANGED' }); return;
        }
        read = owned;
        read.busy = true;
      }
      const repeat = read && offset === read.offset;
      const stable = await readStableDownload(target, MAX_PAGED_SOURCE_BYTES, {
        offset, count: repeat ? 0 : SOURCE_PAGE_BYTES, revision: read?.revision,
      });
      if (response.destroyed) return;
      if (stable.size <= MAX_SOURCE_BYTES) {
        response.status(409).json({ error: 'Open the source again.', code: 'FILE_SOURCE_CHANGED' }); return;
      }
      if (repeat && read) {
        read.expiresAt = Date.now() + SOURCE_READ_TTL_MS;
        response.json({ ...read.page, cursor }); return;
      }
      const { bytes, size, modifiedAt, revision } = stable;
      const nextOffset = offset + bytes.length;
      const hasMore = nextOffset < size;
      if (!read) {
        const encoding = textEncoding(bytes);
        if (!encoding) { response.json({ binary: true, content: '', nextOffset: 0, size, modifiedAt }); return; }
        if (sourceReads.size >= MAX_SOURCE_READS) {
          const idle = [...sourceReads].find(([, value]) => !value.busy);
          if (!idle) { response.status(429).json({ error: 'Too many source reads.' }); return; }
          sourceReads.delete(idle[0]);
        }
        read = { target, cwd, revision, decoder: new TextDecoder(encoding), redactor: services.createTextRedactor(),
          offset, page: { content: '', nextOffset, size, modifiedAt }, busy: false, expiresAt: 0 };
      }
      // The decoder and redactor both retain incomplete suffixes. A continuation
      // can never publish half a codepoint or bypass cross-page secret redaction.
      const content = read.redactor.push(read.decoder.decode(bytes, { stream: hasMore })) + (hasMore ? '' : read.redactor.flush());
      read.offset = offset;
      read.page = { content, nextOffset, size, modifiedAt };
      read.expiresAt = Date.now() + SOURCE_READ_TTL_MS;
      const token = typeof cursor === 'string' ? cursor : randomUUID();
      sourceReads.set(token, read);
      response.json({ ...read.page, cursor: token });
    } catch (error) { next(error); }
    finally { if (read) read.busy = false; }
  });

  router.get('/preview', async (request, response, next) => {
    let retireDocx: (() => void) | undefined;
    try {
      const services = await servicesPromise;
      const { target } = await workspaceRequest(services, request, 'file');
      const extension = path.extname(target).toLowerCase();
      const html = extension === '.html' || extension === '.htm';
      if (!html && extension !== '.pdf' && extension !== '.docx') {
        response.status(415).json({ code: 'FILE_PREVIEW_UNSUPPORTED', error: 'Unsupported document preview.' });
        return;
      }
      if (activeDownloads >= MAX_CONCURRENT_DOWNLOADS) {
        response.status(429).json({ code: 'FILE_PREVIEW_LIMIT', error: 'Too many document reads.' });
        return;
      }
      activeDownloads++;
      let released = false;
      const release = () => { if (!released) { released = true; activeDownloads--; } };
      const controller = new AbortController();
      let parsingDocx = extension === '.docx';
      retireDocx = () => { parsingDocx = false; if (response.destroyed) release(); };
      response.once('finish', release);
      response.once('close', () => { controller.abort(); if (!parsingDocx) release(); });
      const { bytes } = await readStableDownload(target, MAX_SOURCE_BYTES);
      if (controller.signal.aborted) return;
      if (html) {
        const encoding = textEncoding(bytes);
        if (!encoding) throw new DocumentPreviewError('FILE_PREVIEW_INVALID');
        response.json(htmlPreview(new TextDecoder(encoding).decode(bytes), services.redactText));
      } else if (extension === '.docx') {
        const preview = await docxPreview(bytes, { redactText: services.redactText,
          containsCredential: image => containsKnownCredential(services, image), signal: controller.signal });
        if (!controller.signal.aborted) response.json(preview);
      } else if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
        throw new DocumentPreviewError('FILE_PREVIEW_INVALID');
      } else if (containsKnownCredential(services, bytes)) {
        response.status(409).json({ code: 'CREDENTIAL_REDACTION_REQUIRED', error: 'Sensitive document read refused.' });
      } else {
        // Authenticated bytes, not a navigable HTML/PDF plugin surface. Only
        // the client canvas renderer consumes this endpoint; no inline iframe.
        response.type('application/pdf').set('Content-Disposition', 'attachment').send(bytes);
      }
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof DocumentPreviewError || (error as { status?: number })?.status === 413) {
        const code = error instanceof DocumentPreviewError ? error.code : 'FILE_PREVIEW_LIMIT';
        response.status(code === 'FILE_PREVIEW_LIMIT' ? 413 : 422).json({ code, error: 'Document preview unavailable.' });
      } else next(error);
    } finally { retireDocx?.(); }
  });

  router.get('/download', async (request, response, next) => {
    const lifetime = sessionCopyRequest(request, response);
    let buffering = true, releaseSlot: (() => void) | undefined;
    try {
      const services = await servicesPromise;
      const { target } = await workspaceRequest(services, request, 'file');
      if (activeDownloads >= MAX_CONCURRENT_DOWNLOADS) {
        throw Object.assign(new Error('Trop de téléchargements sont actifs.'), { status: 429 });
      }
      activeDownloads++;
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        activeDownloads--;
      };
      releaseSlot = release;
      response.once('finish', release);
      response.once('close', () => { if (!buffering) release(); });
      const { bytes } = await readStableDownload(target, FILE_TRANSFER_BYTES, undefined, lifetime.signal);
      lifetime.signal.throwIfAborted();
      if (containsKnownCredential(services, bytes)) {
        response.status(409).json({
          error: 'Le téléchargement a été bloqué car le fichier contient une valeur sensible active.',
          code: 'CREDENTIAL_REDACTION_REQUIRED',
        });
        return;
      }
      const downloadName = services.redactText(path.basename(target))
        .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/gu, '_');
      response.attachment(downloadName || 'download.bin');
      response.type('application/octet-stream').send(bytes);
    } catch (error) { if (!lifetime.signal.aborted) next(error); }
    finally {
      buffering = false;
      if (response.destroyed) releaseSlot?.();
      lifetime.dispose();
    }
  });

  router.get('/index', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const { cwd } = await workspaceRequest(services, request, 'directory');
      const rawQuery = typeof request.query.q === 'string' ? request.query.q : '';
      if (Buffer.byteLength(rawQuery) > 4_096 || /[\u0000-\u001f\u007f]/u.test(rawQuery)) {
        throw Object.assign(new Error('Recherche de fichiers invalide.'), { status: 400 });
      }
      const query = rawQuery.toLocaleLowerCase();
      const rawLimit = request.query.limit;
      if (rawLimit !== undefined && (typeof rawLimit !== 'string' || !/^[1-9]\d{0,3}$/u.test(rawLimit)
        || Number(rawLimit) > 2_000)) {
        throw Object.assign(new Error('Limite de recherche invalide.'), { status: 400 });
      }
      const limit = rawLimit === undefined ? 500 : Number(rawLimit);
      let files: string[];
      let sourceTruncated = false;
      try {
        const { stdout } = await execFileAsync('git', ['-C', cwd, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
          timeout: 10_000,
          maxBuffer: 10 * 1024 * 1024,
          encoding: 'utf8',
          env: gitEnvironment(),
        });
        const discovered = boundedNulRecords(stdout, MAX_INDEX_ENTRIES);
        sourceTruncated = discovered.truncated;
        files = discovered.records.filter(file => (
          !file.split('/').some(component => component === '.git' || component === '.DS_Store')
        ));
      } catch {
        let indexedEntries = 0;
        files = [];
        const directoriesToVisit: Array<{ directory: string; prefix: string }> = [{ directory: cwd, prefix: '' }];
        while (directoriesToVisit.length && indexedEntries < MAX_INDEX_ENTRIES) {
          const current = directoriesToVisit.pop()!;
          const listing = await readStableDirectoryEntries(
            current.directory,
            MAX_INDEX_ENTRIES - indexedEntries,
          );
          for (const entry of listing.entries) {
            if (['.git', '.DS_Store', 'node_modules'].includes(entry.name) || entry.isSymbolicLink()) continue;
            const relative = path.join(current.prefix, entry.name);
            indexedEntries++;
            if (entry.isDirectory()) {
              directoriesToVisit.push({ directory: path.join(current.directory, entry.name), prefix: relative });
            } else if (entry.isFile()) files.push(relative);
          }
          if (listing.truncated) {
            sourceTruncated = true;
            break;
          }
        }
        if (directoriesToVisit.length) sourceTruncated = true;
      }
      files = files.slice(0, MAX_INDEX_ENTRIES).map(file => file.split(path.sep).join('/'));
      const directorySet = new Set<string>();
      for (const file of files) {
        const parts = file.split('/');
        for (let index = 0; index < parts.length - 1 && directorySet.size < MAX_INDEX_ENTRIES; index++) {
          directorySet.add(`${parts.slice(0, index + 1).join('/')}/`);
        }
        if (directorySet.size >= MAX_INDEX_ENTRIES) {
          sourceTruncated = true;
          break;
        }
      }
      const directories = [...directorySet];
      const matches = rankPaths(files, query);
      const directoryMatches = rankPaths(directories, query);
      response.json({
        files: matches.slice(0, limit),
        directories: directoryMatches.slice(0, limit),
        truncated: sourceTruncated || matches.length > limit || directoryMatches.length > limit,
        total: matches.length,
        directoryTotal: directoryMatches.length,
      });
    } catch (error) { next(error); }
  });

  router.get('/git/status', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const { cwd } = await workspaceRequest(services, request, 'directory');
      response.json(await gitStatus(cwd));
    } catch (error) { next(error); }
  });

  router.get('/git/diff', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const { cwd, relativePath } = await workspaceRequest(services, request, 'file', false);
      let diff = '';
      let headFailed: unknown;
      try {
        const result = await execFileAsync('git', ['-C', cwd, 'diff', '--no-ext-diff', '--binary', 'HEAD', '--', relativePath], {
          timeout: 10_000,
          maxBuffer: 5 * 1024 * 1024,
          encoding: 'utf8',
          env: gitEnvironment(),
        });
        diff = result.stdout;
      } catch (error) {
        headFailed = error;
        const failure = error as { stdout?: string };
        if (typeof failure.stdout === 'string' && failure.stdout) diff = failure.stdout;
      }
      let shouldCompareToEmpty = Boolean(headFailed);
      if (!diff && !shouldCompareToEmpty) {
        const { stdout } = await execFileAsync('git', ['-C', cwd, 'status', '--porcelain=v1', '--', relativePath], {
          timeout: 10_000, encoding: 'utf8', env: gitEnvironment(),
        });
        shouldCompareToEmpty = stdout.startsWith('??');
      }
      if (!diff && shouldCompareToEmpty) {
        // Untracked files (and files in a repository without HEAD) are compared to the platform null device.
        try {
          const result = await execFileAsync('git', ['-C', cwd, 'diff', '--no-index', '--binary', '--', os.devNull, relativePath], {
            timeout: 10_000, maxBuffer: 5 * 1024 * 1024, encoding: 'utf8', env: gitEnvironment(),
          });
          diff = result.stdout;
        } catch (untrackedError) {
          const untracked = untrackedError as { stdout?: string };
          if (typeof untracked.stdout === 'string') diff = untracked.stdout;
          else throw headFailed ?? untrackedError;
        }
      }
      response.json({ path: relativePath, diff, binary: /(?:Binary files|GIT binary patch)/.test(diff) });
    } catch (error) { next(error); }
  });

  router.post('/upload', requireCapability('files:write'), async (request, response, next) => {
    const lifetime = sessionCopyRequest(request, response);
    const multipart = Boolean(request.is('multipart/form-data'));
    let owned = false, parent: Awaited<ReturnType<typeof openStableDirectoryHandle>> | undefined;
    try {
      const services = await servicesPromise;
      const { cwd, target: directory } = await workspaceRequest(services, request, 'directory');
      lifetime.signal.throwIfAborted();
      if (uploading) throw Object.assign(new Error('Un téléversement est déjà actif.'), { status: 429 });
      uploading = owned = true;
      parent = await openStableDirectoryHandle(directory);
      const identity = await parent.stat({ bigint: true });
      const checkDestination = async () => {
        lifetime.signal.throwIfAborted();
        const current = await workspaceRequest(services, request, 'directory');
        const fresh = await lstat(current.target, { bigint: true });
        lifetime.signal.throwIfAborted();
        if (current.cwd !== cwd || current.target !== directory || !fresh.isDirectory() || fresh.isSymbolicLink()
          || fresh.dev !== identity.dev || fresh.ino !== identity.ino) {
          throw Object.assign(new Error('La destination d’upload a changé.'), { status: 409 });
        }
      };
      const policy = multipart ? request.query.collision : request.body?.collision;
      const collision = policy === 'overwrite' || policy === 'rename' ? policy : 'reject';
      const files = multipart ? (await readMultipartUpload(request, lifetime.signal)).map(part => {
        const bytes = Buffer.concat(part.buffers, part.size);
        part.buffers.length = 0;
        return { name: part.name, bytes };
      }) : readLegacyUpload(request.body?.files);
      await checkDestination();
      const prepared: Array<{ destination: string; bytes: Buffer }> = [];
      const occupied = new Set<string>();
      for (const { name, bytes } of files) {
        lifetime.signal.throwIfAborted();
        if (typeof name !== 'string' || !name || name !== path.basename(name) || name === '.' || name === '..'
          || /[. ]$/u.test(name) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name)
          || Buffer.byteLength(name) > 255 || /[\\/<>:"|?*\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/u.test(name)) {
          throw Object.assign(new Error('Upload invalide.'), { status: 400 });
        }
        if (containsKnownCredential(services, bytes)) {
          throw Object.assign(new Error('L’upload contient une valeur sensible active.'), {
            status: 409,
            code: 'CREDENTIAL_REDACTION_REQUIRED',
          });
        }
        let destination = await services.workspaceManager.resolveDestination(
          path.join(directory, name),
          { base: cwd, kind: 'file' },
        );
        if (!isWithin(cwd, destination)) throw Object.assign(new Error('Destination hors workspace.'), { status: 403 });
        const duplicatedInBatch = occupied.has(destination);
        if (duplicatedInBatch && collision === 'overwrite') {
          throw Object.assign(new Error('Le lot contient des destinations dupliquées.'), { status: 409 });
        }
        let exists = duplicatedInBatch;
        if (!exists) {
          try { await access(destination); exists = true; } catch { /* Available. */ }
        }
        if (exists && collision === 'rename') {
          destination = availableUploadPath(directory, name, occupied);
          while (true) {
            lifetime.signal.throwIfAborted();
            try { await access(destination); } catch { break; }
            occupied.add(destination);
            destination = availableUploadPath(directory, name, occupied);
          }
        } else if (exists && collision === 'reject') {
          throw Object.assign(new Error(`Le fichier existe déjà : ${name}`), { status: 409, code: 'FILE_EXISTS' });
        }
        occupied.add(destination);
        prepared.push({ destination, bytes });
      }
      const written: string[] = [];
      for (const file of prepared) {
        await checkDestination();
        await withWorkspaceFileMutation(file.destination,
          () => writeStableUpload(file.destination, file.bytes, collision === 'overwrite', lifetime.signal, checkDestination));
        written.push(path.relative(cwd, file.destination).split(path.sep).join('/'));
      }
      if (!lifetime.signal.aborted) response.status(201).json({ files: written, collision });
    } catch (error) {
      if (!lifetime.signal.aborted) {
        if (multipart && !request.complete) response.set('Connection', 'close');
        next(error);
      }
    } finally {
      lifetime.dispose();
      if (owned) uploading = false;
      await parent?.close().catch(() => undefined);
    }
  });

  router.get('/watch', async (request, response, next) => {
    let releaseSlot: (() => void) | undefined, closeWatch: (() => void) | undefined;
    let watchedParentHandle: Awaited<ReturnType<typeof open>> | undefined;
    let watchedHandle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      const services = await servicesPromise;
      const { target, relativePath } = await workspaceRequest(services, request, 'file');
      if (activeWatchers >= MAX_FILE_WATCHERS) {
        throw Object.assign(new Error('Trop de fichiers sont actuellement surveillés.'), { status: 429 });
      }
      activeWatchers++;
      let released = false;
      releaseSlot = () => {
        if (released) return;
        released = true;
        activeWatchers--;
      };
      response.status(200);
      response.setHeader('Content-Type', 'text/event-stream');
      response.setHeader('Cache-Control', 'no-cache, no-transform');
      response.setHeader('Connection', 'keep-alive');
      response.setHeader('X-Accel-Buffering', 'no');
      const channel = new SseChannel(response, services.createTextRedactor());
      let revision = 0;
      const watchedParentPath = path.dirname(target);
      watchedParentHandle = await openStableDirectoryHandle(watchedParentPath).catch(() => {
        throw Object.assign(new Error('Répertoire de surveillance instable.'), { status: 409 });
      });
      const stableParentHandle = watchedParentHandle;
      const watchedParentOpened = await stableParentHandle.stat();
      const watchedParentBefore = await lstat(watchedParentPath);
      if (!watchedParentOpened.isDirectory() || !watchedParentBefore.isDirectory()
        || watchedParentBefore.isSymbolicLink() || watchedParentOpened.dev !== watchedParentBefore.dev
        || watchedParentOpened.ino !== watchedParentBefore.ino) {
        throw Object.assign(new Error('Répertoire de surveillance instable.'), { status: 409 });
      }
      const anchoredTarget = process.platform === 'linux'
        ? `/proc/self/fd/${stableParentHandle.fd}/${path.basename(target)}`
        : target;
      const watchedBefore = await lstat(anchoredTarget);
      if (!watchedBefore.isFile() || watchedBefore.isSymbolicLink() || watchedBefore.nlink !== 1) {
        throw Object.assign(new Error('Fichier indisponible pour la surveillance.'), { status: 409 });
      }
      watchedHandle = await open(
        anchoredTarget,
        fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
      );
      const watchedOpened = await watchedHandle.stat();
      if (!watchedOpened.isFile() || watchedOpened.nlink !== 1 || watchedOpened.dev !== watchedBefore.dev
        || watchedOpened.ino !== watchedBefore.ino) {
        throw Object.assign(new Error('Fichier instable pour la surveillance.'), { status: 409 });
      }
      const watchPath = process.platform === 'linux' ? `/proc/self/fd/${watchedHandle.fd}` : target;
      let debounce: NodeJS.Timeout | undefined;
      const watcher = watchFileSystem(watchPath, { persistent: false }, eventType => {
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => {
          void (async () => {
            if (response.writableEnded || response.destroyed) return;
            const [current, anchoredCurrent, parentCurrent, parentPathCurrent] = await Promise.all([
              lstat(target).catch(() => undefined),
              lstat(anchoredTarget).catch(() => undefined),
              stableParentHandle.stat().catch(() => undefined),
              lstat(watchedParentPath).catch(() => undefined),
            ]);
            if (!current?.isFile() || current.isSymbolicLink() || current.nlink !== 1
              || current.dev !== watchedOpened.dev || current.ino !== watchedOpened.ino
              || !anchoredCurrent?.isFile() || anchoredCurrent.isSymbolicLink() || anchoredCurrent.nlink !== 1
              || anchoredCurrent.dev !== watchedOpened.dev || anchoredCurrent.ino !== watchedOpened.ino
              || !parentCurrent?.isDirectory() || parentCurrent.dev !== watchedParentOpened.dev
              || parentCurrent.ino !== watchedParentOpened.ino || !parentPathCurrent?.isDirectory()
              || parentPathCurrent.isSymbolicLink() || parentPathCurrent.dev !== watchedParentOpened.dev
              || parentPathCurrent.ino !== watchedParentOpened.ino) {
              invalidate();
              return;
            }
            revision++;
            channel.send('file.changed', services.redactJson({ path: relativePath, eventType, revision }), revision);
          })().catch(() => {
            channel.close();
            cleanup();
          });
        }, 100);
      });
      const watchState = { heartbeat: undefined as NodeJS.Timeout | undefined };
      let cleaned = false;
      const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        managedWatches.delete(managedWatch);
        if (debounce) clearTimeout(debounce);
        if (watchState.heartbeat) clearInterval(watchState.heartbeat);
        watcher.close();
        void watchedHandle?.close().catch(() => undefined);
        watchedHandle = undefined;
        void watchedParentHandle?.close().catch(() => undefined);
        watchedParentHandle = undefined;
        releaseSlot?.();
      };
      const invalidate = (): void => {
        if (!response.writableEnded && !response.destroyed) {
          channel.send('file.unavailable', services.redactJson({ path: relativePath }));
          channel.close();
        }
        cleanup();
      };
      const managedWatch = { target, invalidate };
      managedWatches.add(managedWatch);
      watcher.on('error', invalidate);
      closeWatch = cleanup;
      request.once('close', cleanup);
      response.once('finish', cleanup);
      response.once('close', cleanup);
      const [watchedAfter, watchedAnchoredAfter, watchedParentAfter, watchedParentPathAfter] = await Promise.all([
        lstat(target), lstat(anchoredTarget), stableParentHandle.stat(), lstat(watchedParentPath),
      ]);
      if (!watchedAfter.isFile() || watchedAfter.isSymbolicLink() || watchedAfter.nlink !== 1
        || watchedAfter.dev !== watchedOpened.dev || watchedAfter.ino !== watchedOpened.ino
        || !watchedAnchoredAfter.isFile() || watchedAnchoredAfter.isSymbolicLink()
        || watchedAnchoredAfter.nlink !== 1 || watchedAnchoredAfter.dev !== watchedOpened.dev
        || watchedAnchoredAfter.ino !== watchedOpened.ino || !watchedParentAfter.isDirectory()
        || watchedParentAfter.dev !== watchedParentOpened.dev || watchedParentAfter.ino !== watchedParentOpened.ino
        || !watchedParentPathAfter.isDirectory() || watchedParentPathAfter.isSymbolicLink()
        || watchedParentPathAfter.dev !== watchedParentOpened.dev
        || watchedParentPathAfter.ino !== watchedParentOpened.ino) {
        cleanup();
        throw Object.assign(new Error('Fichier instable pour la surveillance.'), { status: 409 });
      }
      if (cleaned) return;
      response.flushHeaders?.();
      channel.send('connection.ready', services.redactJson({ path: relativePath, revision }));
      watchState.heartbeat = setInterval(() => {
        if (!response.writableEnded && !response.destroyed) channel.heartbeat();
      }, 15_000);
    } catch (error) {
      closeWatch?.();
      await watchedHandle?.close().catch(() => undefined);
      await watchedParentHandle?.close().catch(() => undefined);
      releaseSlot?.();
      if (!response.writableEnded && !response.destroyed) next(error);
    }
  });

  return router;
}
