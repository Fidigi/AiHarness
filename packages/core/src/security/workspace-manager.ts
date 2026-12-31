import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { lstat, mkdir, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { filteredProcessEnvironment } from '../tools/process-execution.js';
import { openStableDirectoryHandle, readStableDirectoryEntries } from './stable-directory.js';

const execFileAsync = promisify(execFile);
const gitEnvironment = (): NodeJS.ProcessEnv => ({ ...filteredProcessEnvironment(), LC_ALL: 'C' });
export const WORKSPACE_BROWSE_ENTRY_LIMIT = 500;

export type WorkspacePathKind = 'any' | 'file' | 'directory';

export interface WorkspaceDescriptor {
  id: string;
  cwd: string;
  /** Display only; cwd remains the canonical path used for persistence and authority. */
  displayPath?: string;
  name: string;
  trusted: boolean;
  /** Persisted effective allow suitable for trust-requiring operations. */
  operationTrusted?: boolean;
  git?: {
    /** Display grouping only, for top-level checkouts with an allowed common Git directory. */
    projectId?: string;
    projectName?: string;
    root: string;
    branch?: string;
    detached: boolean;
  };
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymbolicLink: boolean;
}

export interface GitWorktree {
  path: string;
  main?: boolean;
  head?: string;
  branch?: string;
  bare: boolean;
  detached: boolean;
  locked?: string;
  prunable?: string;
}

export class WorkspacePathError extends Error {
  constructor(
    readonly code: 'INVALID_PATH' | 'OUTSIDE_ALLOWED_ROOTS' | 'NOT_FOUND' | 'WRONG_KIND' | 'ALREADY_EXISTS' | 'FORCE_REQUIRED' | 'MAIN_WORKTREE' | 'LOCKED_WORKTREE' | 'WORKTREE_OCCUPIED' | 'GIT_ERROR',
    message: string,
  ) {
    super(message);
    this.name = 'WorkspacePathError';
  }
}

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function validBoundedPath(input: string): boolean {
  return typeof input === 'string' && input.length > 0 && !input.includes('\0')
    && Buffer.byteLength(input, 'utf8') <= 4_096 && input.split(/[\\/]/u).length <= 64;
}

function expandHome(input: string, homeDir: string): string {
  if (input === '~') return homeDir;
  if (input.startsWith(`~${path.sep}`) || input.startsWith('~/')) {
    return path.join(homeDir, input.slice(2));
  }
  return input;
}

/** Canonical path boundary shared by workspaces, files, Git, tools and terminals. */
export class WorkspaceManager {
  private roots: string[] = [];
  private configuredRootPaths: string[] = [];
  private initialized = false;
  private readonly configuredRoots: string[];
  private readonly homeDir: string;
  private readonly defaultPath: string;
  private readonly launchCwd = process.cwd();
  private canonicalHome?: string;
  private readonly checkoutUsers = new Set<{ cwd: string }>();
  private readonly removing = new Set<string>();

  /** A process-local lifetime, not a trust grant. Register before the owner's first await/spawn. */
  retainCheckoutUse(cwd: string): () => void {
    if ([...this.removing].some(target => inside(target, cwd))) throw this.occupied();
    // Prior async validation may predate a completed removal or path replacement.
    if (!validBoundedPath(cwd) || !path.isAbsolute(cwd) || !this.roots.some(root => inside(root, cwd))) {
      throw Object.assign(new WorkspacePathError('OUTSIDE_ALLOWED_ROOTS', 'Répertoire non autorisé.'), { status: 403 });
    }
    let actual: string;
    try { actual = realpathSync(cwd); } catch { throw Object.assign(new WorkspacePathError('NOT_FOUND', 'Répertoire indisponible.'), { status: 409 }); }
    if (actual !== cwd) throw Object.assign(new WorkspacePathError('INVALID_PATH', 'Le répertoire a changé.'), { status: 409 });
    const use = { cwd };
    this.checkoutUsers.add(use);
    return () => { this.checkoutUsers.delete(use); };
  }

  /** Exclude new managed cwd users while moving or removing a confined directory. */
  reserveDirectoryMutation(target: string): () => void {
    if ([...this.checkoutUsers].some(use => inside(target, use.cwd))
      || [...this.removing].some(other => inside(other, target) || inside(target, other))) throw this.occupied();
    this.removing.add(target);
    return () => { this.removing.delete(target); };
  }

  private occupied(): WorkspacePathError {
    return Object.assign(new WorkspacePathError('WORKTREE_OCCUPIED', 'Le worktree est utilisé.'), { status: 409 });
  }

  constructor(options: { allowedRoots?: string[]; defaultCwd?: string; homeDir?: string } = {}) {
    this.homeDir = options.homeDir ?? os.homedir();
    this.defaultPath = options.defaultCwd ?? process.cwd();
    this.configuredRoots = options.allowedRoots?.length ? options.allowedRoots : [this.defaultPath];
  }

  async initialize(): Promise<void> {
    const canonical: string[] = [];
    const configuredPaths: string[] = [];
    for (const configured of this.configuredRoots) {
      const expanded = path.resolve(this.launchCwd, expandHome(configured, this.homeDir));
      configuredPaths.push(expanded);
      try {
        const resolved = await realpath(expanded);
        if ((await stat(resolved)).isDirectory()) canonical.push(resolved);
      } catch {
        throw new WorkspacePathError('NOT_FOUND', `Racine de workspace introuvable : ${expanded}`);
      }
    }
    this.canonicalHome = await realpath(this.homeDir).catch(() => undefined);
    this.roots = [...new Set(canonical)].sort();
    this.configuredRootPaths = configuredPaths;
    this.initialized = true;
  }

  /** Configured roots only. Scoped linked-directory consent never expands this authority. */
  getAllowedRoots(): readonly string[] {
    this.assertInitialized();
    return this.roots;
  }

  async getDefaultCwd(): Promise<string> {
    this.assertInitialized();
    if (!validBoundedPath(this.defaultPath)) throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    // Resolve a relative configured default once, not relative to itself.
    const configured = path.resolve(this.launchCwd, expandHome(this.defaultPath, this.homeDir));
    if (!validBoundedPath(configured)) throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    // A declared root may itself be a symlink. Only that explicit lexical scope
    // may be canonicalized here; final authority remains the initialized roots.
    if (!this.roots.some(root => inside(root, configured))
      && this.configuredRootPaths.some(root => inside(root, configured))) {
      const canonical = await realpath(configured).catch(() => {
        throw new WorkspacePathError('NOT_FOUND', 'Chemin introuvable.');
      });
      return this.resolve(canonical, { kind: 'directory' });
    }
    return this.resolve(configured, { kind: 'directory' });
  }

  async resolve(
    input: string,
    options: { base?: string; mustExist?: boolean; kind?: WorkspacePathKind } = {},
  ): Promise<string> {
    this.assertInitialized();
    if (!validBoundedPath(input)) {
      throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    }
    const expanded = expandHome(input, this.homeDir);
    const base = options.base
      ? await this.resolve(options.base, { kind: 'directory' })
      : path.isAbsolute(expanded) ? this.launchCwd : await this.canonicalConfiguredDefault();
    const absolute = path.resolve(base, expanded);
    if (!validBoundedPath(absolute)) throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    // Reject lexical escapes before realpath/lstat so an untrusted path cannot probe
    // filesystem metadata outside the configured roots.
    if (!this.roots.some(root => inside(root, absolute))) {
      throw new WorkspacePathError('OUTSIDE_ALLOWED_ROOTS', 'Chemin hors des racines autorisées.');
    }
    const mustExist = options.mustExist ?? true;
    let canonical: string;

    try {
      canonical = await realpath(absolute);
    } catch {
      if (mustExist) throw new WorkspacePathError('NOT_FOUND', 'Chemin introuvable.');
      canonical = await this.resolveFuturePath(absolute);
    }

    if (!validBoundedPath(canonical)) throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    if (!this.roots.some(root => inside(root, canonical))) {
      throw new WorkspacePathError('OUTSIDE_ALLOWED_ROOTS', 'Chemin hors des racines autorisées.');
    }

    if (mustExist && options.kind && options.kind !== 'any') {
      const info = await stat(canonical);
      if (options.kind === 'directory' && !info.isDirectory()) {
        throw new WorkspacePathError('WRONG_KIND', 'Le chemin doit désigner un répertoire.');
      }
      if (options.kind === 'file' && !info.isFile()) {
        throw new WorkspacePathError('WRONG_KIND', 'Le chemin doit désigner un fichier.');
      }
    }
    return canonical;
  }

  /** Resolve a file publication target without following its final path component. */
  async resolveDestination(
    input: string,
    options: { base?: string; kind?: WorkspacePathKind } = {},
  ): Promise<string> {
    this.assertInitialized();
    if (!validBoundedPath(input)) {
      throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    }
    const expanded = expandHome(input, this.homeDir);
    const base = options.base
      ? await this.resolve(options.base, { kind: 'directory' })
      : path.isAbsolute(expanded) ? this.launchCwd : await this.canonicalConfiguredDefault();
    const absolute = path.resolve(base, expanded);
    if (!validBoundedPath(absolute)) throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    if (!this.roots.some(root => inside(root, absolute))) {
      throw new WorkspacePathError('OUTSIDE_ALLOWED_ROOTS', 'Chemin hors des racines autorisées.');
    }
    const lexicalParent = path.dirname(absolute);
    const canonicalParent = await this.resolve(lexicalParent, { kind: 'directory' });
    if (path.resolve(lexicalParent) !== canonicalParent) {
      throw new WorkspacePathError('INVALID_PATH', 'Les parents symboliques sont interdits pour cette destination.');
    }
    const name = path.basename(absolute);
    if (!name || name === '.' || name === '..') {
      throw new WorkspacePathError('INVALID_PATH', 'Destination invalide.');
    }
    const destination = path.join(canonicalParent, name);
    if (!this.roots.some(root => inside(root, destination))) {
      throw new WorkspacePathError('OUTSIDE_ALLOWED_ROOTS', 'Chemin hors des racines autorisées.');
    }
    const existing = await lstat(destination).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    });
    if (existing?.isSymbolicLink()) {
      throw new WorkspacePathError('INVALID_PATH', 'La destination ne peut pas être un lien symbolique.');
    }
    if (existing && options.kind && options.kind !== 'any') {
      if (options.kind === 'file' && !existing.isFile()) {
        throw new WorkspacePathError('WRONG_KIND', 'Le chemin doit désigner un fichier.');
      }
      if (options.kind === 'directory' && !existing.isDirectory()) {
        throw new WorkspacePathError('WRONG_KIND', 'Le chemin doit désigner un répertoire.');
      }
    }
    return destination;
  }

  /** Resolve an existing ordinary file without accepting symbolic or hard links. */
  async resolveStableFile(input: string, options: { base?: string } = {}): Promise<string> {
    const destination = await this.resolveDestination(input, { base: options.base, kind: 'file' });
    const info = await lstat(destination).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new WorkspacePathError('NOT_FOUND', 'Chemin introuvable.');
      }
      throw error;
    });
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) {
      throw new WorkspacePathError('INVALID_PATH', 'Le fichier doit être un fichier ordinaire sans lien.');
    }
    const canonical = await realpath(destination);
    if (canonical !== destination || !this.roots.some(root => inside(root, canonical))) {
      throw new WorkspacePathError('INVALID_PATH', 'Le fichier doit rester dans une racine autorisée.');
    }
    return destination;
  }

  /** Persisted checkout identity only; computing it grants no filesystem access. */
  static idForCanonicalPath(cwd: string): string {
    return createHash('sha256').update(cwd).digest('hex').slice(0, 24);
  }

  async describe(cwd: string, trusted: boolean): Promise<WorkspaceDescriptor> {
    const canonical = await this.resolve(cwd, { kind: 'directory' });
    const git = trusted ? await this.gitInfo(canonical) : undefined;
    return {
      id: WorkspaceManager.idForCanonicalPath(canonical),
      cwd: canonical,
      displayPath: this.canonicalHome && inside(this.canonicalHome, canonical)
        ? (canonical === this.canonicalHome ? '~' : `~/${path.relative(this.canonicalHome, canonical).split(path.sep).join('/')}`)
        : canonical,
      name: path.basename(canonical) || canonical,
      trusted,
      ...(git ? { git } : {}),
    };
  }

  async browse(input: string, parent = false): Promise<{
    cwd: string;
    parent?: string;
    entries: DirectoryEntry[];
    truncated: boolean;
  }> {
    const requested = await this.resolve(input, { kind: 'directory' });
    const cwd = parent
      ? await this.resolve(path.dirname(requested), { kind: 'directory' })
      : requested;
    const entries: DirectoryEntry[] = [];
    const listing = await readStableDirectoryEntries(cwd, WORKSPACE_BROWSE_ENTRY_LIMIT);
    for (const entry of listing.entries) {
      const entryPath = path.join(cwd, entry.name);
      const symbolic = entry.isSymbolicLink();
      let isDirectory = entry.isDirectory();
      if (symbolic) {
        try {
          const target = await realpath(entryPath);
          isDirectory = this.roots.some(root => inside(root, target)) && (await stat(target)).isDirectory();
        } catch {
          isDirectory = false;
        }
      }
      entries.push({ name: entry.name, path: entryPath, isDirectory, isSymbolicLink: symbolic });
    }
    entries.sort((left, right) => Number(right.isDirectory) - Number(left.isDirectory)
      || left.name.localeCompare(right.name));
    const parentPath = path.dirname(cwd);
    return {
      cwd,
      ...(parentPath !== cwd && this.roots.some(root => inside(root, parentPath)) ? { parent: parentPath } : {}),
      entries,
      truncated: listing.truncated,
    };
  }

  /** Create exactly one direct child under a canonical allowed directory. */
  async createDirectory(parent: string, name: string): Promise<string> {
    const reservedWindowsName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name);
    if (!name || name !== name.trim() || name === '.' || name === '..' || name.endsWith('.')
      || reservedWindowsName || Buffer.byteLength(name, 'utf8') > 255
      || /[\\/<>:"|?*\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/u.test(name)) {
      throw new WorkspacePathError('INVALID_PATH', 'Nom de répertoire invalide.');
    }
    const canonicalParent = await this.resolve(parent, { kind: 'directory' });
    const parentHandle = await openStableDirectoryHandle(canonicalParent).catch(() => {
      throw new WorkspacePathError('INVALID_PATH', 'Le répertoire parent est instable.');
    });
    try {
      const parentOpened = await parentHandle.stat();
      const parentBefore = await lstat(canonicalParent);
      if (!parentOpened.isDirectory() || !parentBefore.isDirectory() || parentBefore.isSymbolicLink()
        || parentOpened.dev !== parentBefore.dev || parentOpened.ino !== parentBefore.ino) {
        throw new WorkspacePathError('INVALID_PATH', 'Le répertoire parent est instable.');
      }
      const anchoredParent = process.platform === 'linux'
        ? `/proc/self/fd/${parentHandle.fd}` : canonicalParent;
      const anchoredDestination = path.join(anchoredParent, name);
      const existing = await lstat(anchoredDestination).catch(error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      });
      if (existing) {
        throw new WorkspacePathError('ALREADY_EXISTS', 'Un fichier ou répertoire porte déjà ce nom.');
      }
      try { await mkdir(anchoredDestination, { mode: 0o755 }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new WorkspacePathError('ALREADY_EXISTS', 'Un fichier ou répertoire porte déjà ce nom.');
        }
        throw new WorkspacePathError('INVALID_PATH', 'Création du répertoire impossible.');
      }
      const [created, parentAfter, parentPathAfter] = await Promise.all([
        lstat(anchoredDestination), parentHandle.stat(), lstat(canonicalParent),
      ]);
      if (!created.isDirectory() || created.isSymbolicLink()
        || parentAfter.dev !== parentOpened.dev || parentAfter.ino !== parentOpened.ino
        || !parentPathAfter.isDirectory() || parentPathAfter.isSymbolicLink()
        || parentPathAfter.dev !== parentOpened.dev || parentPathAfter.ino !== parentOpened.ino) {
        throw new WorkspacePathError('INVALID_PATH', 'Le répertoire créé est instable.');
      }
      await parentHandle.sync().catch(() => undefined);
      return path.join(canonicalParent, name);
    } finally {
      await parentHandle.close().catch(() => undefined);
    }
  }

  /** Create missing directory components without traversing symbolic links. */
  async ensureDirectory(input: string, options: { base?: string } = {}): Promise<string> {
    this.assertInitialized();
    if (!validBoundedPath(input)) throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    const base = options.base
      ? await this.resolve(options.base, { kind: 'directory' })
      : await this.canonicalConfiguredDefault();
    const absolute = path.resolve(base, expandHome(input, this.homeDir));
    if (!validBoundedPath(absolute)) throw new WorkspacePathError('INVALID_PATH', 'Chemin invalide.');
    if (!inside(base, absolute) || !this.roots.some(root => inside(root, absolute))) {
      throw new WorkspacePathError('OUTSIDE_ALLOWED_ROOTS', 'Chemin hors des racines autorisées.');
    }
    const relative = path.relative(base, absolute);
    if (!relative) return base;
    let current = base;
    for (const component of relative.split(path.sep).filter(Boolean)) {
      const candidate = path.join(current, component);
      const existing = await lstat(candidate).catch(error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      });
      if (!existing) {
        current = await this.createDirectory(current, component);
        continue;
      }
      if (!existing.isDirectory() || existing.isSymbolicLink()) {
        throw new WorkspacePathError('INVALID_PATH', 'Chemin hors des parents ordinaires autorisés.');
      }
      const resolved = await this.resolve(candidate, { kind: 'directory' });
      if (resolved !== candidate) {
        throw new WorkspacePathError('INVALID_PATH', 'Les parents symboliques sont interdits.');
      }
      current = resolved;
    }
    return current;
  }

  async gitInfo(cwd: string): Promise<WorkspaceDescriptor['git'] | undefined> {
    const canonical = await this.resolve(cwd, { kind: 'directory' });
    try {
      const [{ stdout: rootOutput }, { stdout: branchOutput }] = await Promise.all([
        execFileAsync('git', ['-C', canonical, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], {
          timeout: 5_000, env: gitEnvironment(),
        }),
        execFileAsync('git', ['-C', canonical, 'symbolic-ref', '--quiet', '--short', 'HEAD'], {
          timeout: 5_000, env: gitEnvironment(),
        })
          .catch(() => ({ stdout: '' })),
      ]);
      const [top, common] = rootOutput.trimEnd().split('\n');
      const root = await this.resolve(top!, { kind: 'directory' });
      const branch = branchOutput.trim() || undefined;
      const commonDir = root === canonical && common ? await this.resolve(common, { kind: 'directory' }).catch(() => undefined) : undefined;
      return { root, branch, detached: !branch, ...(commonDir ? {
        projectId: createHash('sha256').update(`git-project\0${commonDir}`).digest('hex').slice(0, 24),
        projectName: path.basename(path.basename(commonDir) === '.git' ? path.dirname(commonDir) : commonDir),
      } : {}) };
    } catch {
      return undefined;
    }
  }

  async listWorktrees(cwd: string): Promise<GitWorktree[]> {
    const canonical = await this.resolve(cwd, { kind: 'directory' });
    try {
      const { stdout } = await execFileAsync('git', ['-C', canonical, 'worktree', 'list', '--porcelain'], {
        timeout: 10_000, env: gitEnvironment(),
      });
      const records = stdout.trim().split(/\n\s*\n/).filter(Boolean);
      const worktrees: GitWorktree[] = [];
      for (const [index, record] of records.slice(0, 500).entries()) {
        const values = new Map<string, string>();
        for (const line of record.split('\n')) {
          const separator = line.indexOf(' ');
          values.set(separator < 0 ? line : line.slice(0, separator), separator < 0 ? '' : line.slice(separator + 1));
        }
        const worktreePath = values.get('worktree');
        if (!worktreePath) continue;
        let safePath: string;
        try {
          safePath = await this.resolve(worktreePath, { kind: 'directory' });
        } catch {
          continue;
        }
        worktrees.push({
          path: safePath,
          main: index === 0, // Git reports the main worktree first, before allowed-root filtering.
          head: values.get('HEAD'),
          branch: values.get('branch')?.replace(/^refs\/heads\//, ''),
          bare: values.has('bare'),
          detached: values.has('detached'),
          locked: values.get('locked'),
          prunable: values.get('prunable'),
        });
      }
      return worktrees;
    } catch {
      throw new WorkspacePathError('GIT_ERROR', 'Liste des worktrees indisponible.');
    }
  }

  async createWorktree(input: {
    cwd: string;
    path: string;
    branch: string;
    createBranch?: boolean;
    startPoint?: string;
  }): Promise<void> {
    const cwd = await this.resolve(input.cwd, { kind: 'directory' });
    const destination = await this.resolve(input.path, { mustExist: false });
    if (Buffer.byteLength(input.branch) > 255 || !/^[A-Za-z0-9._/-]+$/.test(input.branch)
      || input.branch.startsWith('-')) {
      throw new WorkspacePathError('INVALID_PATH', 'Nom de branche invalide.');
    }
    const startPoint = input.startPoint || 'HEAD';
    if (Buffer.byteLength(startPoint) > 255 || !/^[A-Za-z0-9._/-]+$/.test(startPoint)
      || startPoint.startsWith('-')) {
      throw new WorkspacePathError('INVALID_PATH', 'Point de départ Git invalide.');
    }
    const args = ['-C', cwd, 'worktree', 'add'];
    if (input.createBranch) args.push('-b', input.branch, destination, startPoint);
    else args.push(destination, input.branch);
    try {
      await execFileAsync('git', args, { timeout: 30_000, env: gitEnvironment() });
    } catch {
      throw new WorkspacePathError('GIT_ERROR', 'Création du worktree impossible.');
    }
  }

  async removeWorktree(cwd: string, worktreePath: string, force = false, beforeMutation?: () => Promise<void>): Promise<void> {
    const canonicalCwd = await this.resolve(cwd, { kind: 'directory' });
    const target = await this.resolve(worktreePath, { kind: 'directory' });
    const identity = await stat(target);
    const known = await this.listWorktrees(canonicalCwd);
    const entry = known.find(item => item.path === target);
    if (!entry) {
      throw new WorkspacePathError('GIT_ERROR', 'Worktree inconnu pour ce dépôt.');
    }
    if (entry.main) throw new WorkspacePathError('MAIN_WORKTREE', 'Le worktree principal ne peut pas être supprimé.');
    if (entry.locked !== undefined) throw new WorkspacePathError('LOCKED_WORKTREE', 'Le worktree est verrouillé.');
    const release = this.reserveDirectoryMutation(target);
    try { await this.removeUnoccupied(canonicalCwd, target, force, identity, beforeMutation); }
    finally { release(); }
  }

  private async removeUnoccupied(canonicalCwd: string, target: string, force: boolean, identity: { dev: number; ino: number }, beforeMutation?: () => Promise<void>): Promise<void> {
    if (!force) {
      try {
        const { stdout } = await execFileAsync('git', ['-C', target, 'status', '--porcelain', '--untracked-files=normal'], {
          timeout: 10_000,
          env: gitEnvironment(),
        });
        if (stdout.trim()) {
          throw new WorkspacePathError('FORCE_REQUIRED', 'Le worktree contient des modifications locales.');
        }
      } catch (error) {
        if (error instanceof WorkspacePathError) throw error;
        throw new WorkspacePathError('GIT_ERROR', 'État du worktree indisponible.');
      }
    }
    await beforeMutation?.();
    const now = await lstat(target);
    if (!now.isDirectory() || now.dev !== identity.dev || now.ino !== identity.ino || await this.resolve(target, { kind: 'directory' }) !== target) {
      throw new WorkspacePathError('GIT_ERROR', 'Le worktree a changé.');
    }
    try {
      await execFileAsync('git', ['-C', canonicalCwd, 'worktree', 'remove', ...(force ? ['--force'] : []), target], {
        timeout: 30_000,
        env: gitEnvironment(),
      });
    } catch (error) {
      const details = error as Error & { stderr?: string };
      if (!force && /force|modified|untracked|dirty/i.test(`${details.message}\n${details.stderr ?? ''}`)) {
        throw new WorkspacePathError('FORCE_REQUIRED', 'La suppression exige une confirmation forcée.');
      }
      throw new WorkspacePathError('GIT_ERROR', 'Suppression du worktree impossible.');
    }
  }

  private async resolveFuturePath(absolute: string): Promise<string> {
    let ancestor = absolute;
    const suffix: string[] = [];
    while (true) {
      try {
        await lstat(ancestor);
        break;
      } catch {
        const parent = path.dirname(ancestor);
        if (parent === ancestor) throw new WorkspacePathError('NOT_FOUND', 'Parent du chemin introuvable.');
        suffix.unshift(path.basename(ancestor));
        ancestor = parent;
      }
    }
    const canonicalAncestor = await realpath(ancestor);
    return path.resolve(canonicalAncestor, ...suffix);
  }

  private async canonicalConfiguredDefault(): Promise<string> {
    // Relative inputs have no safe implicit base when the default is unavailable.
    return this.getDefaultCwd();
  }

  private assertInitialized(): void {
    if (!this.initialized) throw new Error('WorkspaceManager.initialize() must be awaited before use.');
  }
}
