import { execFileSync } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

const admin = 'manage-fixture-admin', reader = 'manage-fixture-reader';
let root: string, cwd: string, origin: string, services: RuntimeServices;
const post = (body: object, signal: AbortSignal, url = '/api/files/manage', token = admin) => fetch(`${origin}${url}`, {
  signal, method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd, ...body }),
});
const fileRequest = (route: string, file: string, signal: AbortSignal, token = admin) => fetch(`${origin}/api/files${route}?${new URLSearchParams({ cwd, path: file })}`, {
  signal, headers: { Authorization: `Bearer ${token}` },
});
async function revision(source: string, signal: AbortSignal): Promise<string> {
  const response = await fileRequest('', path.posix.dirname(source), signal);
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.manage).toBe(true);
  const rev = result.entries.find((entry: { path: string }) => entry.path === source)?.revision;
  expect(rev).toMatch(/^[a-f0-9]{64}$/u);
  return rev;
}
async function error(response: Response, status: number, code: string) {
  expect(response.status, JSON.stringify(await response.clone().json())).toBe(status);
  expect(await response.json()).toMatchObject({ code });
}

beforeAll(async () => {
  vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', admin); vi.stubEnv('AI_HARNESS_AUTH_TOKEN', reader);
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-file-management-'));
  cwd = path.join(root, 'work');
  await mkdir(path.join(cwd, 'container', 'nested-root'), { recursive: true });
  const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd,
    allowedRoots: [cwd, path.join(cwd, 'container', 'nested-root')], enableMockProvider: true,
    runtimeServicesFactory: async (proxy, options) => services = await createRuntimeServices(proxy, options) });
  origin = `http://127.0.0.1:${server.port}`;
  expect((await post({ confirm: true }, new AbortController().signal, '/api/workspaces/trust')).status).toBe(200);
});
afterAll(async () => { await stop(); vi.unstubAllEnvs(); await rm(root, { force: true, recursive: true }); });

it('creates folders and renames/moves entries without replacing any destination', async ({ signal }) => {
  const folder = { action: 'mkdir', directory: '.', name: 'dossier été' };
  expect((await post(folder, signal, undefined, reader)).status).toBe(403);
  expect((await fetch(`${origin}/api/files/manage`, { signal, method: 'POST', headers: {
    Origin: 'https://other.invalid', Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json',
  }, body: JSON.stringify({ cwd, ...folder }) })).status).toBe(403);
  const readonly = await (await fileRequest('', '.', signal, reader)).json();
  expect(readonly).not.toHaveProperty('manage');
  expect(readonly.entries[0]).not.toHaveProperty('revision');
  expect((await post(folder, signal)).status).toBe(201);
  await error(await post(folder, signal), 409, 'FILE_ENTRY_EXISTS');
  expect((await post({ ...folder, directory: folder.name, name: 'bad/name' }, signal)).status).toBe(400);
  expect((await post({ ...folder, directory: folder.name, name: 'empty' }, signal)).status).toBe(201);
  await writeFile(path.join(cwd, 'original.txt'), 'original');
  await writeFile(path.join(cwd, 'occupied.txt'), 'occupied');
  const source = 'original.txt', move = { action: 'move', source, revision: await revision(source, signal), directory: '.', name: 'occupied.txt' };
  await error(await post(move, signal), 409, 'FILE_ENTRY_EXISTS');
  expect(await readFile(path.join(cwd, 'occupied.txt'), 'utf8')).toBe('occupied');
  const renamed = await post({ ...move, name: 'renamed.txt' }, signal);
  expect(await renamed.json()).toEqual({ path: 'renamed.txt' });
  const moved = await post({ ...move, source: 'renamed.txt', revision: await revision('renamed.txt', signal), directory: folder.name, name: 'renamed.txt' }, signal);
  expect(await moved.json()).toEqual({ path: `${folder.name}/renamed.txt` });
  expect(await readFile(path.join(cwd, folder.name, 'renamed.txt'), 'utf8')).toBe('original');
  await expect(lstat(path.join(cwd, source))).rejects.toMatchObject({ code: 'ENOENT' });
  const directoryMove = { ...move, source: folder.name, revision: await revision(folder.name, signal), directory: `${folder.name}/empty` };
  expect((await post(directoryMove, signal)).status).toBe(400);
});

it('requires a one-use confirmation bound to caller, path and unchanged recursive contents', async ({ signal }) => {
  const source = 'delete-tree', target = path.join(cwd, source), nested = path.join(target, 'nested');
  await mkdir(nested, { recursive: true });
  await writeFile(path.join(nested, 'file.txt'), 'confirmed bytes');
  await writeFile(path.join(cwd, 'other-delete.txt'), 'other');
  const outside = path.join(root, 'outside.txt'); await writeFile(outside, 'outside');
  await symlink(outside, path.join(target, 'outside-link'));
  const prepare = async () => {
    const response = await post({ action: 'prepare-delete', source, revision: await revision(source, signal) }, signal);
    expect(response.status).toBe(200);
    const data = await response.json(); expect(data).toMatchObject({ path: source, count: 4, directory: true });
    return { action: 'delete', source, confirmation: data.confirmation, confirm: true };
  };
  const first = await prepare();
  expect((await post({ ...first, confirm: false }, signal)).status).toBe(400);
  await error(await post({ ...first, source: 'other-delete.txt' }, signal), 409, 'FILE_CONFIRMATION_REQUIRED');
  const login = await fetch(`${origin}/api/auth/login`, { signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: admin }) });
  expect(login.status).toBe(200);
  await error(await fetch(`${origin}/api/files/manage`, { signal, method: 'POST',
    headers: { Cookie: login.headers.getSetCookie()[0]!.split(';')[0]!, 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd, ...first }) }),
  409, 'FILE_CONFIRMATION_REQUIRED');
  await writeFile(path.join(nested, 'file.txt'), 'intervening bytes');
  await error(await post(first, signal), 409, 'FILE_ENTRY_CHANGED');
  expect(await readFile(path.join(nested, 'file.txt'), 'utf8')).toBe('intervening bytes');
  const confirmed = await prepare();
  expect((await post(confirmed, signal)).status).toBe(200);
  await error(await post(confirmed, signal), 409, 'FILE_CONFIRMATION_REQUIRED');
  await expect(lstat(target)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readFile(outside, 'utf8')).toBe('outside');
  expect(await readFile(path.join(cwd, 'other-delete.txt'), 'utf8')).toBe('other');
});

it('protects checkout/project roots, .git, and symbolic parents while treating a leaf link as an entry', async ({ signal }) => {
  const guard = path.join(cwd, 'guard'), outside = path.join(root, 'external-directory');
  await mkdir(guard); await mkdir(outside);
  await writeFile(path.join(outside, 'data'), 'safe');
  execFileSync('git', ['init', '-q', guard]);
  execFileSync('git', ['-C', guard, '-c', 'user.email=fixture@example.invalid', '-c', 'user.name=Fixture', 'commit', '-q', '--allow-empty', '-m', 'fixture']);
  const worktree = path.join(cwd, 'linked-worktree');
  execFileSync('git', ['-C', guard, 'worktree', 'add', '-q', '--detach', worktree, 'HEAD']);
  await mkdir(path.join(cwd, 'project'));
  expect((await post({ cwd: path.join(cwd, 'project'), confirm: true }, signal, '/api/workspaces/trust')).status).toBe(200);
  await symlink(outside, path.join(cwd, 'link-out'));
  await symlink(path.join(cwd, 'project'), path.join(cwd, 'link-in'));
  for (const source of ['guard', 'linked-worktree', 'container', 'project']) {
    const rev = await revision(source, signal);
    await error(await post({ action: 'prepare-delete', source, revision: rev }, signal), 403, 'FILE_ENTRY_PROTECTED');
    await error(await post({ action: 'move', source, revision: rev, directory: '.', name: 'forbidden' }, signal), 403, 'FILE_ENTRY_PROTECTED');
  }
  const leased = path.join(cwd, 'in-use'); await mkdir(leased);
  const release = services.workspaceManager.retainCheckoutUse(leased);
  try {
    await error(await post({ action: 'move', source: 'in-use', revision: await revision('in-use', signal), directory: '.', name: 'unused' }, signal),
      409, 'WORKTREE_OCCUPIED');
  } finally { release(); }
  await mkdir(path.join(cwd, 'deep', ...Array<string>(25).fill('sub')), { recursive: true });
  await error(await post({ action: 'prepare-delete', source: 'deep', revision: await revision('deep', signal) }, signal), 413, 'FILE_TREE_LIMIT');
  for (const directory of ['guard/.git', 'guard', 'linked-worktree', 'link-in']) {
    await error(await post({ action: 'mkdir', directory, name: 'forbidden' }, signal), 403, 'FILE_ENTRY_PROTECTED');
  }
  expect((await post({ action: 'mkdir', directory: 'link-out', name: 'forbidden' }, signal)).status).toBe(403);
  const refused = path.join(cwd, 'refused'); await mkdir(refused);
  await services.trustManager.refuse(refused);
  await error(await post({ cwd: refused, action: 'mkdir', directory: '.', name: 'forbidden' }, signal), 403, 'FILE_ENTRY_PROTECTED');
  for (const source of ['.', '../external-directory', '/absolute', 'folder\\entry']) {
    expect((await post({ action: 'prepare-delete', source, revision: '0'.repeat(64) }, signal)).status).toBe(400);
  }
  const stale = await revision('link-out', signal);
  await rename(path.join(cwd, 'link-out'), path.join(cwd, 'spare-link'));
  await symlink(path.join(outside, 'missing'), path.join(cwd, 'link-out'));
  const expected = { action: 'move', source: 'link-out', directory: '.', name: 'renamed-link' };
  await error(await post({ ...expected, revision: stale }, signal), 409, 'FILE_ENTRY_CHANGED');
  expect((await post({ ...expected, revision: await revision('link-out', signal) }, signal)).status).toBe(200);
  expect(await readlink(path.join(cwd, 'renamed-link'))).toBe(path.join(outside, 'missing'));
  expect(await readFile(path.join(outside, 'data'), 'utf8')).toBe('safe');
});

it('orders a directory move behind a native agent edit, invalidates the old watch, and watches the new path', async ({ signal }) => {
  const source = 'moving-tree', file = `${source}/watched.txt`;
  await mkdir(path.join(cwd, source)); await writeFile(path.join(cwd, file), 'before');
  const queued = { action: 'move', source, revision: await revision(source, signal), directory: '.', name: 'moved-tree' };
  const holding = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>(), admitted = Promise.withResolvers<void>();
  const original = services.workspaceManager.retainCheckoutUse.bind(services.workspaceManager);
  const intake = vi.spyOn(services.workspaceManager, 'retainCheckoutUse').mockImplementation(directory => {
    const release = original(directory); admitted.resolve(); return release;
  });
  const edit = services.extensionRegistry.getTools().find(tool => tool.name === 'edit')!;
  let checks = 0;
  const agent = edit.execute({ path: file, edits: [{ oldText: 'before', newText: 'agent' }] }, {
    cwd, sessionManager: services.sessionManager, notify() {}, isProjectTrusted: async directory => {
      if (++checks === 2) { holding.resolve(); await finish.promise; }
      return services.trustManager.isTrusted(directory);
    },
  }, signal);
  let pending: Promise<Response> | undefined;
  try {
    await Promise.race([holding.promise, Promise.resolve(agent).then(() => { throw new Error('Edit did not reach publication guard'); })]);
    pending = post(queued, signal);
    await admitted.promise;
    expect((await post({ action: 'mkdir', directory: '.', name: 'independent' }, signal)).status).toBe(201);
    expect(await readFile(path.join(cwd, file), 'utf8')).toBe('before');
    finish.resolve(); await agent;
    // Atomic agent edit changed the directory entry revision; no stale move.
    await error(await pending, 409, 'FILE_ENTRY_CHANGED');
    const currentWatch = await fileRequest('/watch', file, signal); expect(currentWatch.status).toBe(200);
    expect((await post({ ...queued, revision: await revision(source, signal) }, signal)).status).toBe(200);
    expect(await currentWatch.text()).toContain('event: file.unavailable');
    const next = await fileRequest('/watch', 'moved-tree/watched.txt', signal);
    expect(next.status).toBe(200); await next.body?.cancel();
    expect(await readFile(path.join(cwd, 'moved-tree/watched.txt'), 'utf8')).toBe('agent');
  } finally { finish.resolve(); await Promise.allSettled([agent, pending]); intake.mockRestore(); }
});
