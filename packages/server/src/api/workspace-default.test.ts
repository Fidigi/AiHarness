import express from 'express';
import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectTrustManager, WorkspaceManager, type Session } from '@ai-harness/core';
import { createWorkspaceRouter } from './workspace-routes.js';
import { authenticationMiddleware, requireCapability } from '../security/request-security.js';
import type { RuntimeServices } from '../runtime/services.js';

const roots: string[] = [];
afterEach(async () => { vi.unstubAllEnvs(); await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });
async function fixture(kind: 'relative' | 'missing' | 'file' | 'escape' = 'relative', projectPaths?: () => Promise<string[]>) {
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'admin');
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-default-http-'));
  roots.push(root);
  const home = path.join(root, 'home'); const cwd = path.join(home, 'project'); const outside = path.join(root, 'outside');
  await mkdir(cwd, { recursive: true }); await mkdir(outside);
  await writeFile(path.join(home, 'file'), 'file'); await symlink(outside, path.join(home, 'escape'));
  const defaultCwd = kind === 'relative' ? path.relative(process.cwd(), cwd) : path.join(home, kind);
  const workspaceManager = new WorkspaceManager({ allowedRoots: [home], defaultCwd, homeDir: home });
  await workspaceManager.initialize();
  const trustManager = new ProjectTrustManager(path.join(root, 'trust.json')); await trustManager.load();
  const app = express(); app.use(express.json()); app.use(authenticationMiddleware());
  const sessions: Session[] = [];
  const services = Object.assign({ workspaceManager, trustManager } as RuntimeServices,
    { sessionManager: { list: () => sessions, lastConversationMessageAt: () => undefined }, agentRuntime: { listRunning: () => [] } });
  app.use('/api/workspaces', requireCapability('workspace:read'), createWorkspaceRouter(Promise.resolve(services), {}, projectPaths));
  return { app, cwd, home, root, trustManager, sessions };
}
const get = (app: express.Express) => request(app).get('/api/workspaces/default').set('Authorization', 'Bearer user');
const validate = (app: express.Express, cwd: string) => request(app).post('/api/workspaces/validate').set('Authorization', 'Bearer user').send({ cwd });

describe('default workspace HTTP contract', () => {
  it('uses identical canonical descriptors for configured defaults, relative and home inputs; never grants trust', async () => {
    const f = await fixture();
    const initial = await get(f.app).expect(200).expect('Cache-Control', 'no-store');
    expect(initial.body).toMatchObject({ cwd: f.cwd, displayPath: '~/project', operationTrusted: false });
    expect((await validate(f.app, f.cwd).expect(200)).body).toEqual(initial.body);
    expect((await validate(f.app, '~/project').expect(200)).body).toEqual(initial.body);
    expect((await validate(f.app, '.').expect(200)).body).toEqual(initial.body);
    expect(await f.trustManager.isTrusted(f.cwd)).toBe(false);
    await request(f.app).get('/api/workspaces/default').expect(401);
  });

  it('only publishes allowed checkout titles, with bounded pages and no trust or transcript fields', async () => {
    const f = await fixture();
    execFileSync('git', ['init', '-q', '-b', 'main', f.cwd]);
    const paths = [path.join(f.root, 'outside'), f.cwd, ...Array.from({ length: 12 }, (_, i) => path.join(f.home, `missing-${i}`))];
    for (const [i, cwd] of paths.entries()) f.sessions.push({ id: `library-${i}`, title: `Title ${i}`, cwd,
      messages: [], createdAt: new Date(0), updatedAt: new Date(0), metadata: { privateNote: 'not library data' } });
    const list = (offset: string) => request(f.app).get('/api/workspaces/session-library').query({ offset }).set('Authorization', 'Bearer user');
    await request(f.app).get('/api/workspaces/session-library').expect(401);
    await list('-1').expect(400);
    const first = (await list('0').expect(200).expect('Cache-Control', 'no-store')).body;
    expect(first.next).toBe(12);
    const second = (await list(String(first.next)).expect(200)).body;
    expect(second.next).toBeUndefined();
    const groups = [...first.checkouts, ...second.checkouts];
    expect(groups.map(g => g.cwd)).toEqual(paths.slice(1));
    expect(groups[0]).toMatchObject({ missing: false, projectId: `cwd:${f.cwd}`, sessions: [{ id: 'library-1', title: 'Title 1' }] });
    expect(groups.slice(1).every(g => g.missing)).toBe(true);
    expect(JSON.stringify(groups)).not.toMatch(/outside|privateNote|messages/);
    expect(await f.trustManager.isTrusted(f.cwd)).toBe(false);
    const approve = (role: 'user' | 'admin') => request(f.app).post('/api/workspaces/trust')
      .set('Authorization', `Bearer ${role}`).send({ cwd: f.cwd, confirm: true });
    await approve('user').expect(403);
    expect(await f.trustManager.isTrusted(f.cwd)).toBe(false);
    await approve('admin').expect(200);
    const allowed = (await list('0').expect(200)).body.checkouts[0];
    expect(allowed).toMatchObject({ cwd: f.cwd, projectId: expect.stringMatching(/^[a-f0-9]{24}$/), branch: 'main' });
  });

  it('rechecks saved empty checkout paths and preserves session groups when organisation is unreadable', async () => {
    const saved: string[] = []; let unavailable = false;
    const f = await fixture('relative', async () => { if (unavailable) throw Error('unreadable'); return saved; });
    saved.push(f.cwd, f.home, path.join(f.root, 'outside'), path.join(f.home, 'escape'), path.join(f.home, 'missing'));
    f.sessions.push({ id: 'existing', cwd: f.home, messages: [], createdAt: new Date(0), updatedAt: new Date(0) });
    const list = () => request(f.app).get('/api/workspaces/session-library').set('Authorization', 'Bearer user').expect(200);
    expect((await list()).body).toMatchObject({ checkouts: [{ cwd: f.cwd, missing: false, sessions: [] },
      { cwd: f.home, sessions: [{ id: 'existing' }] }] });
    expect(await f.trustManager.isTrusted(f.cwd)).toBe(false);
    unavailable = true;
    expect((await list()).body).toMatchObject({ savedProjectsUnavailable: true, checkouts: [{ cwd: f.home, sessions: [{ id: 'existing' }] }] });
  });

  it('charges saved paths to the same 64-record budget without reading a later session cwd', async () => {
    const saved: string[] = [], f = await fixture('relative', async () => saved);
    saved.push(f.cwd);
    const summary = { messages: [], createdAt: new Date(0), updatedAt: new Date(0) };
    for (let i = 0; i < 64; i++) f.sessions.push({ ...summary, id: `row-${i}`, cwd: f.home });
    const laterCwd = vi.fn(() => f.cwd);
    f.sessions.push({ ...summary, id: 'later', get cwd() { return laterCwd(); } });
    const list = (offset: number) => request(f.app).get('/api/workspaces/session-library').query({ offset }).set('Authorization', 'Bearer user').expect(200);
    const first = (await list(0)).body; expect(first.next).toBe(64); expect(laterCwd).not.toHaveBeenCalled();
    expect(first.checkouts[0]).toMatchObject({ cwd: f.cwd, sessions: [] }); expect(first.checkouts[1].sessions).toHaveLength(63);
    const next = (await list(first.next)).body; expect(next.next).toBeUndefined();
    expect(next.checkouts[1]).toMatchObject({ cwd: f.cwd, sessions: [{ id: 'later' }] });
  });

  it.each([
    ['missing', 404, 'not-found'], ['file', 400, 'wrong-kind'], ['escape', 403, 'outside-allowed-roots'],
  ] as const)('reports a fixed %s failure and allows explicit valid recovery', async (kind, status, code) => {
    const f = await fixture(kind);
    const result = await get(f.app).expect(status).expect('Cache-Control', 'no-store');
    expect(result.body.code).toBe(code);
    expect(JSON.stringify(result.body)).not.toContain(f.root);
    expect((await validate(f.app, path.join(f.home, kind)).expect(status)).body).toEqual(result.body);
    const recovered = await validate(f.app, f.cwd).expect(200).expect('Cache-Control', 'no-store');
    expect(recovered.body).toMatchObject({ cwd: f.cwd, displayPath: '~/project', operationTrusted: false });
  });

  it('returns current failure after a previously valid default disappears, without leaking a path or substituting home', async () => {
    const f = await fixture();
    await get(f.app).expect(200);
    await rm(f.cwd, { recursive: true });
    const missing = await get(f.app).expect(404);
    expect(missing.body).toEqual({ code: 'not-found', error: 'The workspace path was not found.' });
    expect((await validate(f.app, f.home).expect(200)).body).toMatchObject({ cwd: f.home, displayPath: '~', operationTrusted: false });
  });
});
