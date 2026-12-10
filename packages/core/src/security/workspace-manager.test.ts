import { execFile } from 'node:child_process';
import { link, mkdtemp, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspacePathError } from './workspace-manager.js';
import { WORKSPACE_BROWSE_ENTRY_LIMIT, WorkspaceManager } from './workspace-manager.js';

const execFileAsync = promisify(execFile);
const directories: string[] = [];
async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aih-workspace-'));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('WorkspaceManager', () => {
  it('canonicalizes paths, expands home, and blocks traversal and escaping symlinks', async () => {
    const base = await temporaryDirectory();
    const root = path.join(base, 'allowed');
    const outside = path.join(base, 'outside');
    await mkdir(path.join(root, 'nested'), { recursive: true });
    await mkdir(outside);
    await writeFile(path.join(root, 'nested', 'file.txt'), 'safe');
    await symlink(outside, path.join(root, 'escape'));
    await symlink(path.join(root, 'nested', 'file.txt'), path.join(root, 'linked-file'));
    await link(path.join(root, 'nested', 'file.txt'), path.join(root, 'hardlinked-file'));
    const manager = new WorkspaceManager({ allowedRoots: [root], defaultCwd: root, homeDir: root });
    await manager.initialize();

    await expect(manager.resolve('~/nested/file.txt', { kind: 'file' })).resolves.toBe(path.join(root, 'nested', 'file.txt'));
    await expect(manager.resolve('../outside')).rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'OUTSIDE_ALLOWED_ROOTS' });
    await expect(manager.resolve(path.join(root, 'escape'))).rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'OUTSIDE_ALLOWED_ROOTS' });
    await expect(manager.resolveDestination('linked-file', { kind: 'file' }))
      .rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'INVALID_PATH' });
    await expect(manager.resolveStableFile('hardlinked-file'))
      .rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'INVALID_PATH' });
    await expect(manager.resolveDestination('../outside/new.txt', { kind: 'file' }))
      .rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'OUTSIDE_ALLOWED_ROOTS' });
    await expect(manager.resolveDestination('new.txt', { kind: 'file' }))
      .resolves.toBe(path.join(root, 'new.txt'));
    await expect(manager.ensureDirectory('deep/tree', { base: root }))
      .resolves.toBe(path.join(root, 'deep', 'tree'));

    const created = await manager.createDirectory(root, 'created');
    expect(created).toBe(path.join(root, 'created'));
    await expect(manager.createDirectory(root, 'created')).rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'ALREADY_EXISTS' });
    await expect(manager.createDirectory(root, '../outside')).rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'INVALID_PATH' });
    await expect(manager.createDirectory(root, 'CON.txt')).rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'INVALID_PATH' });
    await expect(manager.createDirectory(root, 'trailing.')).rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'INVALID_PATH' });
    await expect(manager.createDirectory(path.join(root, 'escape'), 'unsafe')).rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'OUTSIDE_ALLOWED_ROOTS' });

    const listing = await manager.browse(root);
    expect(listing.entries.find(entry => entry.name === 'created')).toMatchObject({ isDirectory: true, isSymbolicLink: false });
    expect(listing.entries.find(entry => entry.name === 'escape')).toMatchObject({ isSymbolicLink: true, isDirectory: false });
    expect(listing.parent).toBeUndefined();
    expect(listing.truncated).toBe(false);
  });

  it('rejects overlong and overly deep paths before any filesystem probe', async () => {
    const root = await temporaryDirectory();
    const manager = new WorkspaceManager({ allowedRoots: [root], defaultCwd: root });
    await manager.initialize();
    for (const value of ['x'.repeat(4_097), Array(65).fill('x').join('/')]) {
      await expect(manager.resolve(value)).rejects.toMatchObject({ code: 'INVALID_PATH' });
      await expect(manager.resolveDestination(value)).rejects.toMatchObject({ code: 'INVALID_PATH' });
      await expect(manager.ensureDirectory(value)).rejects.toMatchObject({ code: 'INVALID_PATH' });
    }
    expect(manager.getAllowedRoots()).toEqual([root]);
  });

  it('bounds directory browsing and reports truncation', async () => {
    const root = await temporaryDirectory();
    await Promise.all(Array.from({ length: WORKSPACE_BROWSE_ENTRY_LIMIT + 1 }, (_, index) =>
      mkdir(path.join(root, `directory-${String(index).padStart(4, '0')}`))));
    const manager = new WorkspaceManager({ allowedRoots: [root], defaultCwd: root });
    await manager.initialize();

    const listing = await manager.browse(root);
    expect(listing.entries).toHaveLength(WORKSPACE_BROWSE_ENTRY_LIMIT);
    expect(listing.truncated).toBe(true);
  });

  it('detects Git state and safely creates, lists, and removes worktrees', async () => {
    const base = await temporaryDirectory();
    const repository = path.join(base, 'repository');
    const worktree = path.join(base, 'feature-worktree');
    await mkdir(repository);
    await execFileAsync('git', ['init', '-b', 'main', repository]);
    await execFileAsync('git', ['-C', repository, 'config', 'user.email', 'test@example.invalid']);
    await execFileAsync('git', ['-C', repository, 'config', 'user.name', 'Test']);
    await writeFile(path.join(repository, 'README.md'), '# test\n');
    await execFileAsync('git', ['-C', repository, 'add', 'README.md']);
    await execFileAsync('git', ['-C', repository, 'commit', '-m', 'initial']);

    const manager = new WorkspaceManager({ allowedRoots: [base], defaultCwd: repository });
    await manager.initialize();
    await expect(manager.describe(repository, false)).resolves.toEqual(expect.not.objectContaining({ git: expect.anything() }));
    await expect(manager.describe(repository, true)).resolves.toMatchObject({
      trusted: true,
      git: { root: repository, branch: 'main', detached: false },
    });

    await manager.createWorktree({ cwd: repository, path: worktree, branch: 'feature/test', createBranch: true });
    expect(await manager.listWorktrees(repository)).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: repository, main: true }),
      expect.objectContaining({ path: worktree, branch: 'feature/test', main: false }),
    ]));
    const main = await manager.describe(repository, true), linked = await manager.describe(worktree, true);
    expect(linked.id).not.toBe(main.id);
    expect(main.git?.projectId).toMatch(/^[a-f0-9]{24}$/);
    expect(linked.git?.projectId).toBe(main.git?.projectId);
    await mkdir(path.join(repository, 'nested'));
    expect((await manager.describe(path.join(repository, 'nested'), true)).git?.projectId).toBeUndefined();
    // A second checkout of an existing branch shares display identity, not cwd authority.
    const other = path.join(base, 'other-worktree');
    await execFileAsync('git', ['-C', repository, 'branch', 'review']);
    await manager.createWorktree({ cwd: worktree, path: other, branch: 'review' });
    const review = await manager.describe(other, true);
    expect(review.git).toMatchObject({ root: other, branch: 'review', projectId: main.git!.projectId });
    expect(new Set([main.id, linked.id, review.id]).size).toBe(3);
    await execFileAsync('git', ['-C', other, 'switch', '--detach', 'HEAD']);
    const detached = (await manager.listWorktrees(repository)).find(tree => tree.path === other);
    expect(detached).toMatchObject({ main: false, detached: true }); expect(detached?.branch).toBeUndefined();
    const restricted = new WorkspaceManager({ allowedRoots: [worktree], defaultCwd: worktree });
    await restricted.initialize();
    expect((await restricted.describe(worktree, true)).git?.projectId).toBeUndefined();
    expect(await restricted.listWorktrees(worktree)).toEqual([expect.objectContaining({ path: worktree, main: false })]);
    await expect(restricted.browse(worktree, true)).rejects.toMatchObject({ code: 'OUTSIDE_ALLOWED_ROOTS' });
    expect((await manager.describe(base, true)).git).toBeUndefined();
    const bare = path.join(base, 'child.git');
    await execFileAsync('git', ['clone', '--bare', '--no-hardlinks', repository, bare]);
    expect((await manager.describe(bare, true)).git).toBeUndefined();
    await execFileAsync('git', ['-C', repository, '-c', 'protocol.file.allow=always', 'submodule', 'add', bare, 'child']);
    const child = await manager.describe(path.join(repository, 'child'), true);
    expect(child.git?.projectId).toMatch(/^[a-f0-9]{24}$/);
    expect(child.git?.projectId).not.toBe(main.git?.projectId);
    const worktreeLink = path.join(base, 'feature-worktree-link');
    await symlink(worktree, worktreeLink);
    await writeFile(path.join(worktree, 'local-change.txt'), 'not committed');
    await expect(manager.removeWorktree(repository, worktreeLink)).rejects
      .toMatchObject<Partial<WorkspacePathError>>({ code: 'FORCE_REQUIRED' });
    const branchHead = (await execFileAsync('git', ['-C', worktree, 'rev-parse', 'HEAD'])).stdout.trim();
    const nested = path.join(worktree, 'nested'); await mkdir(nested);
    const stop = manager.retainCheckoutUse(nested), otherUser = manager.retainCheckoutUse(repository);
    await expect(manager.removeWorktree(repository, worktreeLink, true)).rejects.toMatchObject({ code: 'WORKTREE_OCCUPIED' });
    stop();
    const parked = `${worktree}-parked`;
    await expect(manager.removeWorktree(repository, worktreeLink, true, async () => {
      await rename(worktree, parked); await mkdir(worktree);
    })).rejects.toMatchObject({ code: 'GIT_ERROR' });
    await rm(worktree, { recursive: true }); await rename(parked, worktree);
    await manager.removeWorktree(repository, worktreeLink, true, async () => {
      expect(() => manager.retainCheckoutUse(nested)).toThrow('Le worktree est utilisé.');
    });
    otherUser();
    expect((await manager.listWorktrees(repository)).some(item => item.path === worktree)).toBe(false);
    expect((await execFileAsync('git', ['-C', repository, 'rev-parse', '--verify', 'refs/heads/feature/test'])).stdout.trim()).toBe(branchHead);

    await expect(manager.createWorktree({ cwd: repository, path: worktree, branch: '--unsafe', createBranch: true }))
      .rejects.toMatchObject<Partial<WorkspacePathError>>({ code: 'INVALID_PATH' });
  });
});
