import { interceptExtensionShell } from '../extensions/shell-hooks.js';
import { AgentAbortError } from '../agent/agent-errors.js';
import type { ShellCommandReplacement } from './shell-command-runtime.js';
import { lstat, stat } from 'node:fs/promises';
import nodePath from 'node:path';
import { Worker } from 'node:worker_threads';
import type {
  ExtensionRuntimeContext,
  ExtensionTool,
  ExtensionToolResult,
} from '../extensions/extension-registry.js';
import type { ExtensionRegistry } from '../extensions/extension-registry.js';
import { readStableDirectoryEntries } from '../security/stable-directory.js';
import { atomicWriteStableFile } from '../security/stable-file.js';
import { withWorkspaceFileMutation } from '../security/file-mutation.js';
import type { WorkspaceManager } from '../security/workspace-manager.js';
import { readBoundedResourceText } from '../resources/resource-manager.js';
import { readSideChat, SIDE_CHAT_TOOLS } from '../sessions/side-chat.js';
import {
  DEFAULT_GREP_LINE_LENGTH,
  DEFAULT_TOOL_MAX_BYTES,
  DEFAULT_TOOL_MAX_LINES,
  formatToolBytes,
  truncateToolHead,
  truncateToolLine,
  type ToolTruncation,
} from './truncation.js';
import {
  executeProcess,
  boundedUtf8Tail,
  executeShellCommand,
  formatProcessOutput as processOutput,
  ProcessAbortedError,
  type ProcessExecutionResult as ProcessResult,
} from './process-execution.js';

const MAX_INPUT_PATH = 20_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_WRITE_BYTES = 1_000_000;
const MAX_SEARCH_FILE_BYTES = 5 * 1024 * 1024;
const MAX_SEARCH_FILES = 100_000;
const MAX_SEARCH_DIRECTORIES = 100_000;
const MAX_DIRECTORY_SCAN_ENTRIES = 100_000;
const MAX_GREP_SCAN_BYTES = 64 * 1024 * 1024;
const MAX_GREP_REGEX_MS = 5_000;
const MAX_PROCESS_CAPTURE = 10 * 1024 * 1024;
const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;

/** Default tool names. grep/find/ls are registered but are not part of this default selection. */
export const DEFAULT_CODING_TOOL_NAMES = ['read', 'bash', 'edit', 'write'] as const;
export const READ_ONLY_CODING_TOOL_NAMES = ['read', 'grep', 'find', 'ls'] as const;

const sideChatToolNames = new Set<string>(SIDE_CHAT_TOOLS);
const sideChatExecutors = new WeakMap<ExtensionRegistry, Map<string, ExtensionTool['execute']>>();

/** Intersect the host-admitted tools with the original native registrations and a saved ceiling. */
export function selectSideChatTools(registry: ExtensionRegistry, admitted: readonly string[],
  ceiling?: readonly string[], projectCwd?: string): string[] {
  const native = sideChatExecutors.get(registry);
  if (!native) return [];
  const allowed = new Set(admitted), saved = ceiling === undefined ? undefined : new Set(ceiling);
  return registry.getTools({ projectCwd }).flatMap(tool => native.get(tool.name) === tool.execute
    && allowed.has(tool.name) && (saved === undefined || saved.has(tool.name)) ? [tool.name] : []);
}

export interface WorkspaceToolOptions {
  /** Registry owner used for lifecycle and policy filtering. */
  extensionId?: string;
  /** Safety ceiling applied even when a model omits the optional shell timeout. */
  commandTimeoutMs?: number;
  /** Reloadable shell settings supplied by the host runtime. */
  shellPath?: string | (() => string | undefined);
  shellCommandPrefix?: string | (() => string | undefined);
}

interface SearchFile {
  absolutePath: string;
  relativePath: string;
}

type ToolExecutor = (
  input: unknown,
  context: ExtensionRuntimeContext,
  signal?: AbortSignal,
) => Promise<ExtensionToolResult>;

function objectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Tool input must be an object.');
  }
  return input as Record<string, unknown>;
}

function stringInput(
  input: Record<string, unknown>,
  key: string,
  options: { max?: number; allowEmpty?: boolean } = {},
): string {
  const value = input[key];
  const max = options.max ?? MAX_INPUT_PATH;
  if (typeof value !== 'string' || value.length > max || (!options.allowEmpty && !value.trim())) {
    throw new Error(`Tool parameter "${key}" is invalid.`);
  }
  return value;
}

function optionalString(input: Record<string, unknown>, key: string, max = MAX_INPUT_PATH): string | undefined {
  const value = input[key];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > max) throw new Error(`Tool parameter "${key}" is invalid.`);
  return value;
}

function boundedInteger(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
  name: string,
): number {
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || Number(value) < minimum || Number(value) > maximum) {
    throw new Error(`Tool parameter "${name}" must be an integer from ${minimum} to ${maximum}.`);
  }
  return Number(value);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Operation aborted.');
}

function inside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${nodePath.sep}`);
}

async function workspaceRoot(
  workspaceManager: WorkspaceManager,
  context: ExtensionRuntimeContext,
): Promise<string> {
  if (!context.cwd) throw new Error('The active workspace is missing from the tool context.');
  return workspaceManager.resolve(context.cwd, { kind: 'directory' });
}

async function workspacePath(
  workspaceManager: WorkspaceManager,
  context: ExtensionRuntimeContext,
  input: string,
  options: { mustExist?: boolean; kind?: 'file' | 'directory' | 'any'; publication?: boolean } = {},
): Promise<string> {
  const cwd = await workspaceRoot(workspaceManager, context);
  const resolved = options.publication
    ? await workspaceManager.resolveDestination(input, { base: cwd, kind: options.kind })
    : await workspaceManager.resolve(input, {
        base: cwd,
        mustExist: options.mustExist,
        kind: options.kind,
      });
  if (!inside(cwd, resolved)) throw new Error('Path is outside the active workspace.');
  return resolved;
}

async function requireTrust(context: ExtensionRuntimeContext, workspaceManager: WorkspaceManager, signal?: AbortSignal): Promise<void> {
  const trusted = context.isProjectTrusted
    ? await context.isProjectTrusted(await workspaceRoot(workspaceManager, context))
    : context.projectTrusted;
  if (!trusted) {
    throw new Error('Trust the active workspace before using a mutating or command tool.');
  }
  throwIfAborted(signal);
}

function relativeDisplay(root: string, target: string): string {
  return nodePath.relative(root, target).split(nodePath.sep).join('/') || '.';
}

function headOutput(content: string): { content: string; truncation?: ToolTruncation } {
  const truncation = truncateToolHead(content);
  if (!truncation.truncated) return { content };
  if (truncation.firstLineExceedsLimit) {
    return {
      content: `[The first line exceeds the ${formatToolBytes(DEFAULT_TOOL_MAX_BYTES)} output limit.]`,
      truncation,
    };
  }
  return {
    content: `${truncation.content}\n\n[Output truncated at ${truncation.outputLines} lines / ${formatToolBytes(DEFAULT_TOOL_MAX_BYTES)}.]`,
    truncation,
  };
}

const REGEX_WORKER_SOURCE = String.raw`
  const { parentPort, workerData } = require('node:worker_threads');
  const expression = new RegExp(workerData.pattern, workerData.ignoreCase ? 'i' : '');
  parentPort.on('message', ({ id, text, limit }) => {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const indexes = [];
    for (let index = 0; index < lines.length && indexes.length < limit; index++) {
      if (expression.test(lines[index])) indexes.push(index);
    }
    parentPort.postMessage({ id, indexes });
  });
`;

class BoundedRegexMatcher {
  private readonly worker: Worker;
  private readonly pending = new Map<number, {
    resolve: (indexes: number[]) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();
  private nextId = 1;
  private closed = false;
  private readonly aborted: () => void;

  constructor(pattern: string, ignoreCase: boolean, private readonly signal?: AbortSignal) {
    this.worker = new Worker(REGEX_WORKER_SOURCE, { eval: true, workerData: { pattern, ignoreCase } });
    this.worker.unref();
    this.worker.on('message', (message: { id?: unknown; indexes?: unknown }) => {
      if (!Number.isSafeInteger(message.id) || !Array.isArray(message.indexes)) return;
      const pending = this.pending.get(Number(message.id));
      if (!pending) return;
      this.pending.delete(Number(message.id));
      clearTimeout(pending.timer);
      const indexes = message.indexes.filter((value): value is number => Number.isSafeInteger(value) && value >= 0);
      pending.resolve(indexes);
    });
    this.worker.on('error', () => this.fail(new Error('Regular expression evaluation failed.')));
    this.aborted = () => this.fail(new Error('Operation aborted.'));
    signal?.addEventListener('abort', this.aborted, { once: true });
  }

  match(text: string, limit: number, deadline: number): Promise<number[]> {
    if (this.signal?.aborted) return Promise.reject(new Error('Operation aborted.'));
    if (this.closed) return Promise.reject(new Error('Regular expression evaluation failed.'));
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      this.fail(new Error('Regular expression evaluation exceeded its time limit.'));
      return Promise.reject(new Error('Regular expression evaluation exceeded its time limit.'));
    }
    const id = this.nextId++;
    return new Promise<number[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const error = new Error('Regular expression evaluation exceeded its time limit.');
        reject(error);
        this.fail(error);
      }, remaining);
      this.pending.set(id, { resolve, reject, timer });
      try { this.worker.postMessage({ id, text, limit }); }
      catch {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error('Regular expression evaluation failed.'));
      }
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.signal?.removeEventListener('abort', this.aborted);
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Regular expression evaluation was closed.'));
    }
    this.pending.clear();
    void this.worker.terminate().catch(() => undefined);
  }

  private fail(error: Error): void {
    if (this.closed) return;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
    this.close();
  }
}

async function gitAwareFiles(
  root: string,
  signal?: AbortSignal,
): Promise<SearchFile[] | undefined> {
  try {
    const result = await executeProcess({
      executable: 'git',
      args: ['-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.'],
      cwd: root,
      signal,
      timeoutMs: 10_000,
      maxCaptureBytes: MAX_PROCESS_CAPTURE,
    });
    if (result.exitCode !== 0 || result.captureTruncated) return undefined;
    const files: SearchFile[] = [];
    let cursor = 0;
    while (cursor < result.output.length && files.length < MAX_SEARCH_FILES) {
      throwIfAborted(signal);
      const separator = result.output.indexOf('\0', cursor);
      const end = separator < 0 ? result.output.length : separator;
      const relative = result.output.slice(cursor, end);
      cursor = end + 1;
      if (!relative) continue;
      const absolutePath = nodePath.resolve(root, relative);
      if (!inside(root, absolutePath)) continue;
      try {
        const info = await lstat(absolutePath);
        if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) continue;
      } catch { continue; }
      files.push({ absolutePath, relativePath: relative.split(nodePath.sep).join('/') });
    }
    return files;
  } catch (error) {
    if (signal?.aborted) throw error;
    return undefined;
  }
}

async function walkedFiles(root: string, signal?: AbortSignal): Promise<SearchFile[]> {
  const files: SearchFile[] = [];
  const directories = [root];
  let scannedDirectories = 0;
  let scannedEntries = 0;
  while (directories.length && files.length < MAX_SEARCH_FILES && scannedEntries < MAX_SEARCH_FILES) {
    throwIfAborted(signal);
    const directory = directories.pop()!;
    if (++scannedDirectories > MAX_SEARCH_DIRECTORIES) break;
    const listing = await readStableDirectoryEntries(directory, MAX_SEARCH_FILES - scannedEntries, signal);
    scannedEntries += listing.entries.length;
    for (const entry of listing.entries) {
      throwIfAborted(signal);
      if (files.length >= MAX_SEARCH_FILES) break;
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const absolutePath = nodePath.join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (directories.length + scannedDirectories < MAX_SEARCH_DIRECTORIES) directories.push(absolutePath);
      } else if (entry.isFile()) {
        files.push({ absolutePath, relativePath: relativeDisplay(root, absolutePath) });
      }
    }
    if (listing.truncated) break;
  }
  return files;
}

async function searchFiles(
  workspaceManager: WorkspaceManager,
  context: ExtensionRuntimeContext,
  requestedPath: string,
  signal?: AbortSignal,
): Promise<{ root: string; isSingleFile: boolean; files: SearchFile[] }> {
  const target = await workspacePath(workspaceManager, context, requestedPath, { kind: 'any' });
  const info = await stat(target);
  if (info.isFile()) {
    return {
      root: nodePath.dirname(target),
      isSingleFile: true,
      files: [{ absolutePath: target, relativePath: nodePath.basename(target) }],
    };
  }
  if (!info.isDirectory()) throw new Error('Search path must be a regular file or directory.');
  const files = await gitAwareFiles(target, signal) ?? await walkedFiles(target, signal);
  files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  return { root: target, isSingleFile: false, files };
}

function globMatches(relativePath: string, pattern: string): boolean {
  try {
    const candidate = pattern.includes('/') ? relativePath : nodePath.posix.basename(relativePath);
    return nodePath.posix.matchesGlob(candidate, pattern);
  } catch {
    throw new Error(`Invalid glob pattern: ${pattern}`);
  }
}

function normalizeEditInput(raw: unknown): { path: string; edits: Array<{ oldText: string; newText: string }> } {
  const input = objectInput(raw);
  const filePath = stringInput(input, 'path');
  let rawEdits = input.edits;
  if (typeof rawEdits === 'string') {
    try { rawEdits = JSON.parse(rawEdits) as unknown; }
    catch { throw new Error('Tool parameter "edits" is not valid JSON.'); }
  }
  if (rawEdits && typeof rawEdits === 'object' && !Array.isArray(rawEdits)) rawEdits = [rawEdits];
  if (!Array.isArray(rawEdits) || rawEdits.length === 0 || rawEdits.length > 100) {
    throw new Error('Tool parameter "edits" must contain from 1 to 100 replacements.');
  }
  const edits = rawEdits.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Edit ${index + 1} is invalid.`);
    }
    const values = entry as Record<string, unknown>;
    if (typeof values.oldText !== 'string' || !values.oldText || typeof values.newText !== 'string') {
      throw new Error(`Edit ${index + 1} must contain non-empty oldText and string newText.`);
    }
    if (values.oldText.length > MAX_WRITE_BYTES || values.newText.length > MAX_WRITE_BYTES) {
      throw new Error(`Edit ${index + 1} is too large.`);
    }
    return { oldText: values.oldText, newText: values.newText };
  });
  return { path: filePath, edits };
}

function applyExactEdits(
  original: string,
  edits: Array<{ oldText: string; newText: string }>,
  displayPath: string,
): string {
  const bom = original.startsWith('\ufeff') ? '\ufeff' : '';
  const withoutBom = bom ? original.slice(1) : original;
  const lineEnding = withoutBom.includes('\r\n') ? '\r\n' : '\n';
  const normalized = withoutBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const located = edits.map((edit, index) => {
    const oldText = edit.oldText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const newText = edit.newText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const start = normalized.indexOf(oldText);
    const duplicate = start < 0 ? -1 : normalized.indexOf(oldText, start + oldText.length);
    if (start < 0) throw new Error(`Edit ${index + 1} did not match ${displayPath}.`);
    if (duplicate >= 0) throw new Error(`Edit ${index + 1} oldText is not unique in ${displayPath}.`);
    return { start, end: start + oldText.length, newText, index };
  }).sort((left, right) => left.start - right.start || left.end - right.end);

  for (let index = 1; index < located.length; index++) {
    if (located[index].start < located[index - 1].end) {
      throw new Error(`Edits ${located[index - 1].index + 1} and ${located[index].index + 1} overlap.`);
    }
  }

  let result = normalized;
  for (const edit of [...located].sort((left, right) => right.start - left.start)) {
    result = `${result.slice(0, edit.start)}${edit.newText}${result.slice(edit.end)}`;
  }
  return bom + (lineEnding === '\r\n' ? result.replace(/\n/g, '\r\n') : result);
}

/**
 * Register the workspace-scoped coding tools shared by the CLI and detached Web runtime.
 * Every path is canonicalized against the active context cwd at execution time.
 */
export async function registerWorkspaceTools(
  registry: ExtensionRegistry,
  workspaceManager: WorkspaceManager,
  options: WorkspaceToolOptions = {},
): Promise<void> {
  const extensionId = options.extensionId ?? 'builtin:workspace-tools';
  const commandTimeoutMs = options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
  if (!Number.isInteger(commandTimeoutMs) || commandTimeoutMs < 1_000 || commandTimeoutMs > 30 * 60_000) {
    throw new Error('Workspace tool command timeout is invalid.');
  }

  await registry.load(extensionId, api => {
    const readParameters = {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the file to read (relative or absolute).' },
        offset: { type: 'number', description: 'Line number to start reading from (1-indexed).' },
        limit: { type: 'number', description: 'Maximum number of lines to read.' },
      },
      required: ['path'],
      additionalProperties: false,
    };
    const executeRead: ToolExecutor = async (raw, context, signal) => {
      throwIfAborted(signal);
      const input = objectInput(raw);
      const requestedPath = stringInput(input, 'path');
      const offset = boundedInteger(input.offset, 1, 1, Number.MAX_SAFE_INTEGER, 'offset');
      const limit = input.limit === undefined
        ? undefined
        : boundedInteger(input.limit, DEFAULT_TOOL_MAX_LINES, 1, 100_000, 'limit');
      const filePath = await workspacePath(workspaceManager, context, requestedPath, { kind: 'file' });
      const source = await readBoundedResourceText(filePath, MAX_FILE_BYTES);
      throwIfAborted(signal);
      const lines = source.split('\n');
      const start = offset - 1;
      if (start >= lines.length) throw new Error(`Offset ${offset} is beyond the end of the file (${lines.length} lines).`);
      const end = limit === undefined ? lines.length : Math.min(lines.length, start + limit);
      const selected = lines.slice(start, end).join('\n');
      const truncation = truncateToolHead(selected);
      let content = truncation.content;
      if (truncation.firstLineExceedsLimit) {
        content = `[Line ${offset} exceeds the ${formatToolBytes(DEFAULT_TOOL_MAX_BYTES)} limit.]`;
      } else if (truncation.truncated) {
        const lastLine = offset + truncation.outputLines - 1;
        content += `\n\n[Showing lines ${offset}-${lastLine} of ${lines.length}. Use offset=${lastLine + 1} to continue.]`;
      } else if (end < lines.length) {
        content += `\n\n[${lines.length - end} more lines in file. Use offset=${end + 1} to continue.]`;
      }
      const session = context.onProgress && context.currentSessionId ? context.sessionManager.get(context.currentSessionId) : undefined;
      if (session && readSideChat(session)) {
        await context.onProgress?.({ version: 1, content: 'Requested lines prepared.', details: { lines: end - start } });
      }
      return {
        content,
        details: {
          path: relativeDisplay(await workspaceRoot(workspaceManager, context), filePath),
          offset,
          lines: end - start,
          ...(truncation.truncated ? { truncation } : {}),
        },
      };
    };
    api.registerTool({
      name: 'read', readOnly: true,
      description: `Read a text file. Output is truncated to ${DEFAULT_TOOL_MAX_LINES} lines or ${formatToolBytes(DEFAULT_TOOL_MAX_BYTES)}. Use offset/limit to continue.`,
      parameters: readParameters,
      execute: executeRead,
    });

    const writeParameters = {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the file to create or overwrite.' },
        content: { type: 'string', description: 'Complete file content.' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    };
    const executeWrite: ToolExecutor = async (raw, context, signal) => {
      await requireTrust(context, workspaceManager, signal);
      const input = objectInput(raw);
      const requestedPath = stringInput(input, 'path');
      const content = stringInput(input, 'content', { max: MAX_WRITE_BYTES, allowEmpty: true });
      if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
        throw new Error(`Content exceeds the ${formatToolBytes(MAX_WRITE_BYTES)} write limit.`);
      }
      const root = await workspaceRoot(workspaceManager, context);
      const target = nodePath.resolve(root, requestedPath);
      if (!inside(root, target)) throw new Error('Path is outside the active workspace.');
      return withWorkspaceFileMutation(target, async () => {
        throwIfAborted(signal);
        await requireTrust(context, workspaceManager, signal);
        await workspaceManager.ensureDirectory(nodePath.dirname(target), { base: root });
        const filePath = await workspacePath(workspaceManager, context, requestedPath, {
          mustExist: false, kind: 'file', publication: true,
        });
        if (filePath !== target) throw new Error('The publication path changed.');
        await atomicWriteStableFile(filePath, content, { overwrite: true, maxBytes: MAX_WRITE_BYTES,
          beforeCommit: () => requireTrust(context, workspaceManager, signal) });
        throwIfAborted(signal);
        return { content: `Successfully wrote ${relativeDisplay(root, filePath)}.` };
      });
    };
    api.registerTool({
      name: 'write',
      description: "Create or overwrite a text file and create missing parent directories. Requires a trusted workspace.",
      parameters: writeParameters,
      execute: executeWrite,
    });

    const editParameters = {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the existing file to edit.' },
        edits: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              oldText: { type: 'string', description: 'Exact unique text from the original file.' },
              newText: { type: 'string', description: 'Replacement text.' },
            },
            required: ['oldText', 'newText'],
            additionalProperties: false,
          },
        },
      },
      required: ['path', 'edits'],
      additionalProperties: false,
    };
    const executeEdit: ToolExecutor = async (raw, context, signal) => {
      await requireTrust(context, workspaceManager, signal);
      const input = normalizeEditInput(raw);
      const filePath = await workspacePath(workspaceManager, context, input.path, { kind: 'file' });
      const root = await workspaceRoot(workspaceManager, context);
      return withWorkspaceFileMutation(filePath, async () => {
        throwIfAborted(signal);
        const original = await readBoundedResourceText(filePath, MAX_FILE_BYTES);
        throwIfAborted(signal);
        const updated = applyExactEdits(original, input.edits, relativeDisplay(root, filePath));
        if (Buffer.byteLength(updated, 'utf8') > MAX_WRITE_BYTES) {
          throw new Error(`Edited file exceeds the ${formatToolBytes(MAX_WRITE_BYTES)} write limit.`);
        }
        await atomicWriteStableFile(filePath, updated, { overwrite: true, maxBytes: MAX_WRITE_BYTES,
          beforeCommit: () => requireTrust(context, workspaceManager, signal) });
        throwIfAborted(signal);
        return {
          content: `Successfully replaced ${input.edits.length} block(s) in ${relativeDisplay(root, filePath)}.`,
          details: { path: relativeDisplay(root, filePath), replacements: input.edits.length },
        };
      });
    };
    api.registerTool({
      name: 'edit',
      description: 'Edit one file using exact, unique, non-overlapping replacements against the original content. Requires a trusted workspace.',
      parameters: editParameters,
      execute: executeEdit,
    });

    const lsParameters = {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory to list (default: current workspace).' },
        limit: { type: 'number', description: 'Maximum entries (default: 500).' },
      },
      additionalProperties: false,
    };
    const executeLs: ToolExecutor = async (raw, context, signal) => {
      const input = objectInput(raw);
      const limit = boundedInteger(input.limit, 500, 1, 5_000, 'limit');
      const directory = await workspacePath(workspaceManager, context, optionalString(input, 'path') ?? '.', { kind: 'directory' });
      throwIfAborted(signal);
      const listing = await readStableDirectoryEntries(directory, MAX_DIRECTORY_SCAN_ENTRIES, signal);
      const entries: Array<{ name: string; directory: boolean }> = [];
      for (const entry of listing.entries) {
        throwIfAborted(signal);
        entries.push({ name: entry.name, directory: entry.isDirectory() });
      }
      const scanTruncated = listing.truncated;
      entries.sort((left, right) => left.name.toLocaleLowerCase().localeCompare(right.name.toLocaleLowerCase()));
      const limited = entries.slice(0, limit).map(entry => `${entry.name}${entry.directory ? '/' : ''}`);
      const bounded = headOutput(limited.join('\n') || '(empty directory)');
      const reachedLimit = scanTruncated || entries.length > limit;
      return {
        content: `${bounded.content}${reachedLimit ? `\n\n[${limit} entries limit reached.]` : ''}`,
        details: {
          entries: limited.length,
          ...(reachedLimit ? { entryLimitReached: limit } : {}),
          ...(bounded.truncation ? { truncation: bounded.truncation } : {}),
        },
      };
    };
    api.registerTool({
      name: 'ls', readOnly: true,
      description: `List a directory alphabetically, including dotfiles. Output is bounded to 500 entries or ${formatToolBytes(DEFAULT_TOOL_MAX_BYTES)} by default.`,
      parameters: lsParameters,
      execute: executeLs,
    });

    const findParameters = {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: "Glob such as '*.ts' or 'src/**/*.spec.ts'." },
        path: { type: 'string', description: 'Directory to search (default: current workspace).' },
        limit: { type: 'number', description: 'Maximum results (default: 1000).' },
      },
      required: ['pattern'],
      additionalProperties: false,
    };
    const executeFind: ToolExecutor = async (raw, context, signal) => {
      const input = objectInput(raw);
      const pattern = stringInput(input, 'pattern', { max: 1_000 });
      const limit = boundedInteger(input.limit, 1_000, 1, 5_000, 'limit');
      // Validate before walking a potentially large tree.
      globMatches('validation-path', pattern);
      const source = await searchFiles(workspaceManager, context, optionalString(input, 'path') ?? '.', signal);
      const matches: string[] = [];
      for (const file of source.files) {
        throwIfAborted(signal);
        if (!globMatches(file.relativePath, pattern)) continue;
        matches.push(file.relativePath);
        if (matches.length >= limit) break;
      }
      if (!matches.length) return { content: 'No files found matching pattern.' };
      matches.sort((left, right) => left.localeCompare(right));
      const bounded = headOutput(matches.join('\n'));
      const reachedLimit = matches.length >= limit;
      return {
        content: `${bounded.content}${reachedLimit ? `\n\n[${limit} results limit reached.]` : ''}`,
        details: {
          results: matches.length,
          ...(reachedLimit ? { resultLimitReached: limit } : {}),
          ...(bounded.truncation ? { truncation: bounded.truncation } : {}),
        },
      };
    };
    api.registerTool({
      name: 'find', readOnly: true,
      description: `Find files by glob pattern. Git repositories respect .gitignore. Results are bounded to 1000 paths or ${formatToolBytes(DEFAULT_TOOL_MAX_BYTES)} by default.`,
      parameters: findParameters,
      execute: executeFind,
    });

    const grepParameters = {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regular expression or literal search text.' },
        path: { type: 'string', description: 'File or directory to search (default: current workspace).' },
        glob: { type: 'string', description: "Optional file glob such as '*.ts'." },
        ignoreCase: { type: 'boolean', description: 'Case-insensitive search.' },
        literal: { type: 'boolean', description: 'Treat pattern as literal text.' },
        context: { type: 'number', description: 'Context lines before and after each match.' },
        limit: { type: 'number', description: 'Maximum matches (default: 100).' },
      },
      required: ['pattern'],
      additionalProperties: false,
    };
    const executeGrep: ToolExecutor = async (raw, context, signal) => {
      const input = objectInput(raw);
      const pattern = stringInput(input, 'pattern', { max: 20_000, allowEmpty: true });
      const glob = optionalString(input, 'glob', 1_000);
      if (glob) globMatches('validation-path', glob);
      const ignoreCase = input.ignoreCase === true;
      const literal = input.literal === true;
      const contextLines = boundedInteger(input.context, 0, 0, 20, 'context');
      const limit = boundedInteger(input.limit, 100, 1, 5_000, 'limit');
      if (!literal) {
        try { new RegExp(pattern, ignoreCase ? 'i' : undefined); }
        catch (error) { throw new Error(`Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`); }
      }
      const literalPattern = ignoreCase ? pattern.toLocaleLowerCase() : pattern;
      const source = await searchFiles(workspaceManager, context, optionalString(input, 'path') ?? '.', signal);
      const regexMatcher = literal ? undefined : new BoundedRegexMatcher(pattern, ignoreCase, signal);
      const regexDeadline = Date.now() + MAX_GREP_REGEX_MS;
      try {
      const output: string[] = [];
      let matches = 0;
      let linesTruncated = false;
      let scanTruncated = false;
      let scannedBytes = 0;
      for (const file of source.files) {
        throwIfAborted(signal);
        if (glob && !globMatches(file.relativePath, glob)) continue;
        const safeFile = await workspacePath(workspaceManager, context, file.absolutePath, { kind: 'file' });
        let text: string;
        try {
          const info = await lstat(safeFile);
          if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1
            || info.size > MAX_SEARCH_FILE_BYTES) continue;
          if (scannedBytes + info.size > MAX_GREP_SCAN_BYTES) {
            scanTruncated = true;
            break;
          }
          text = await readBoundedResourceText(safeFile, MAX_SEARCH_FILE_BYTES);
          scannedBytes += Buffer.byteLength(text);
        } catch { continue; }
        const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
        const regexMatches = regexMatcher
          ? new Set(await regexMatcher.match(text, limit - matches, regexDeadline))
          : undefined;
        for (let index = 0; index < lines.length; index++) {
          const candidate = ignoreCase ? lines[index].toLocaleLowerCase() : lines[index];
          if (regexMatches ? !regexMatches.has(index) : !candidate.includes(literalPattern)) continue;
          matches++;
          const start = Math.max(0, index - contextLines);
          const end = Math.min(lines.length - 1, index + contextLines);
          for (let lineIndex = start; lineIndex <= end; lineIndex++) {
            const truncated = truncateToolLine(lines[lineIndex]);
            linesTruncated ||= truncated.truncated;
            const separator = lineIndex === index ? ':' : '-';
            output.push(`${file.relativePath}${separator}${lineIndex + 1}${separator} ${truncated.content}`);
          }
          if (matches >= limit) break;
        }
        if (matches >= limit) break;
      }
      if (!matches) return {
        content: scanTruncated
          ? `No matches found before the ${formatToolBytes(MAX_GREP_SCAN_BYTES)} scan limit.`
          : 'No matches found.',
        ...(scanTruncated ? { details: { matches: 0, scanLimitReached: MAX_GREP_SCAN_BYTES } } : {}),
      };
      const bounded = headOutput(output.join('\n'));
      const notices: string[] = [];
      if (matches >= limit) notices.push(`${limit} matches limit reached`);
      if (linesTruncated) notices.push(`Some lines were truncated to ${DEFAULT_GREP_LINE_LENGTH} characters`);
      if (scanTruncated) notices.push(`Search stopped at the ${formatToolBytes(MAX_GREP_SCAN_BYTES)} scan limit`);
      return {
        content: `${bounded.content}${notices.length ? `\n\n[${notices.join('. ')}.]` : ''}`,
        details: {
          matches,
          ...(matches >= limit ? { matchLimitReached: limit } : {}),
          ...(linesTruncated ? { linesTruncated: true } : {}),
          ...(scanTruncated ? { scanLimitReached: MAX_GREP_SCAN_BYTES } : {}),
          ...(bounded.truncation ? { truncation: bounded.truncation } : {}),
        },
      };
      } finally {
        regexMatcher?.close();
      }
    };
    api.registerTool({
      name: 'grep', readOnly: true,
      description: `Search text files with a regex or literal string. Git repositories respect .gitignore. Results are bounded to 100 matches or ${formatToolBytes(DEFAULT_TOOL_MAX_BYTES)} by default.`,
      parameters: grepParameters,
      execute: executeGrep,
    });

    const shellParameters = {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute.' },
        timeout: { type: 'number', description: `Optional timeout in seconds (maximum ${commandTimeoutMs / 1_000}).` },
        excludeFromContext: { type: 'boolean', description: 'Store the command output without adding it to later model context.' },
      },
      required: ['command'],
      additionalProperties: false,
    };
    const shellExecutor = (shell: 'default' | 'powershell'): ToolExecutor => async (raw, context, signal) => {
      await requireTrust(context, workspaceManager, signal);
      const input = objectInput(raw);
      const command = stringInput(input, 'command', { max: 100_000 });
      const excludedFromContext = input.excludeFromContext !== false;
      const requestedTimeout = input.timeout === undefined
        ? commandTimeoutMs
        : Number(input.timeout) * 1_000;
      if (!Number.isFinite(requestedTimeout) || requestedTimeout <= 0 || requestedTimeout > commandTimeoutMs) {
        throw new Error(`Tool parameter "timeout" must be greater than zero and at most ${commandTimeoutMs / 1_000} seconds.`);
      }
      const cwd = await workspaceRoot(workspaceManager, context);
      const configuredShellPath = typeof options.shellPath === 'function'
        ? options.shellPath() : options.shellPath;
      const commandPrefix = typeof options.shellCommandPrefix === 'function'
        ? options.shellCommandPrefix() : options.shellCommandPrefix;
      const powershell = shell === 'powershell' || (process.platform === 'win32' && !configuredShellPath);
      await requireTrust(context, workspaceManager, signal);
      const startedAt = Date.now();
      let result: ProcessResult;
      const operator = registry.isOperatorShellContext(context);
      const finishOutput = (truncated: boolean) => registry.finishOperatorOutput(context, truncated)
        ?? { fullOutputPath: truncated ? context.processOutputPath : undefined, fullOutputError: undefined };
      let operationSignal = signal, remainingTimeout = requestedTimeout, capturedBytes = 0, captureTruncated = false;
      const captured: Buffer[] = [];
      const capturedOutput = () => Buffer.concat(captured,capturedBytes).toString('utf8');
      const output = async (chunk: string): Promise<void> => {
        const bytes = Buffer.from(chunk); captured.push(bytes); capturedBytes += bytes.length;
        const tail = boundedUtf8Tail(captured,capturedBytes,MAX_PROCESS_CAPTURE);
        capturedBytes = tail.bytes; captureTruncated ||= tail.truncated;
        await context.onProcessOutput?.(chunk);
      };
      const snapshot = (exitCode: number, timedOut = false): ProcessResult => ({output:capturedOutput(),exitCode,
        durationMs:Date.now()-startedAt,captureTruncated,timedOut});
      try {
        let replacement: ShellCommandReplacement | undefined, expired = false;
        if (operator) {
          const deadline = AbortSignal.timeout(requestedTimeout);
          operationSignal = AbortSignal.any([...(signal ? [signal] : []), deadline]);
          const admission = registry.operatorShellAdmissionSignal(context);
          const interceptSignal = admission ? AbortSignal.any([operationSignal,admission]) : operationSignal;
          const sessionId = context.currentSessionId, session = sessionId ? context.sessionManager.get(sessionId) : undefined;
          try {
            if (!sessionId || !session) throw new AgentAbortError();
            replacement = await interceptExtensionShell(registry, {
              sessionId,cwd,command,excludedFromContext,signal:interceptSignal,timeoutMs:requestedTimeout,
              write: async (chunk, channel = 'stdout') => {
                if (interceptSignal.aborted) throw new AgentAbortError();
                if (typeof chunk !== 'string' || !['stdout','stderr'].includes(channel)) throw new Error('Invalid shell output.');
                await output(chunk);
              },
            }, {...context,cwd}, async () => {
              await requireTrust(context,workspaceManager,interceptSignal);
              return context.sessionManager.get(sessionId) === session && await workspaceRoot(workspaceManager,context) === cwd;
            });
          } catch (error) {
            if (deadline.aborted && !signal?.aborted) expired = true;
            else if (error instanceof AgentAbortError) throw new ProcessAbortedError(snapshot(130));
            else throw error;
          }
          remainingTimeout -= Date.now()-startedAt;
          expired ||= remainingTimeout <= 0;
        }
        if (expired) result = snapshot(124,true);
        else if (replacement) {
          if (replacement.output) await output(replacement.output);
          result = snapshot(replacement.exitCode);
        } else result = powershell
          ? await executeProcess({
            executable: 'powershell.exe',
            args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command],
            cwd,
            signal: operationSignal,
            timeoutMs: remainingTimeout,
            detached: true,
            onOutput: operator ? output : context.onProcessOutput,
            agentEnvironment: true,
          })
          : await executeShellCommand({
            command,
            commandPrefix,
            shellPath: configuredShellPath,
            cwd,
            signal: operationSignal,
            timeoutMs: remainingTimeout,
            onOutput: operator ? output : context.onProcessOutput,
            agentEnvironment: true,
          });
        if (operator && !expired && !replacement) result = {...result,output:capturedOutput(),captureTruncated:result.captureTruncated||captureTruncated,durationMs:Date.now()-startedAt};
      } catch (error) {
        const abortedResult = error instanceof ProcessAbortedError ? error.result : undefined;
        const partial = abortedResult ? processOutput(abortedResult) : undefined;
        const { fullOutputPath, fullOutputError } = await finishOutput(Boolean(partial?.details.truncated));
        if (context.currentSessionId) {
          await context.sessionManager.addCommand(context.currentSessionId, {
            command,
            cwd,
            status: signal?.aborted || operator && error instanceof ProcessAbortedError ? 'cancelled' : 'failed',
            output: partial?.content ?? (error instanceof Error ? error.message : String(error)),
            ...(abortedResult ? { exitCode: abortedResult.exitCode } : {}),
            durationMs: abortedResult?.durationMs ?? Date.now() - startedAt,
            excludedFromContext,
            ...(partial ? { truncated: Boolean(partial.details.truncated) } : {}),
            ...(fullOutputPath ? { downloadPath: fullOutputPath } : {}),
            ...(fullOutputError ? { fullOutputError } : {}),
          });
        }
        throw error;
      }
      const formatted = processOutput(result);
      const { fullOutputPath, fullOutputError } = await finishOutput(formatted.details.truncated);
      if (context.currentSessionId) {
        await context.sessionManager.addCommand(context.currentSessionId, {
          command,
          cwd,
          status: result.exitCode === 0 ? 'completed' : 'failed',
          output: formatted.content,
          exitCode: result.exitCode,
          durationMs: result.durationMs,
          excludedFromContext,
          truncated: Boolean(formatted.details.truncated),
          ...(fullOutputPath ? { downloadPath: fullOutputPath } : {}),
          ...(fullOutputError ? { fullOutputError } : {}),
        });
      }
      return {
        content: formatted.content,
        isError: result.exitCode !== 0,
        details: {
          ...formatted.details,
          ...(fullOutputPath ? { fullOutputPath } : {}),
          ...(fullOutputError ? { fullOutputError } : {}),
        },
      };
    };
    const executeBash = shellExecutor('default');
    api.registerTool({
      name: 'bash',
      description: `Execute a shell command in the trusted workspace. Combined output is bounded to the last ${DEFAULT_TOOL_MAX_LINES} lines or ${formatToolBytes(DEFAULT_TOOL_MAX_BYTES)}.`,
      parameters: shellParameters,
      execute: executeBash,
    });
    if (process.platform === 'win32') {
      api.registerTool({
        name: 'powershell',
        description: 'Execute a PowerShell command in the trusted workspace.',
        parameters: shellParameters,
        execute: shellExecutor('powershell'),
      });
    }
    if (extensionId === 'builtin:workspace-tools') {
      // Capture the registry's executed wrappers, not names supplied by plugins or a client.
      const native = registry.getTools().filter(tool => tool.extensionId === extensionId && sideChatToolNames.has(tool.name));
      sideChatExecutors.set(registry, new Map(native.map(tool => [tool.name, tool.execute])));
    }
  });
}
