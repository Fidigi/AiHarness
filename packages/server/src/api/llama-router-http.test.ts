import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { configuredLlamaRouter } from '../runtime/llama-router.js';

const admin = 'llama-disposable-admin', user = 'llama-disposable-user', key = 'llama-disposable-router';
const received: Array<{ path?: string; method?: string; key?: string; body?: unknown }> = [];
let status = 'unloaded', fault: 'redirect' | 'oversized' | 'single' | undefined;
let hold: Promise<void> | undefined, release: (() => void) | undefined;
let root: string, base: string, origin: string;
const upstream = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
  received.push({ path: request.url, method: request.method, key: request.headers.authorization, ...(body ? { body } : {}) });
  if (request.url === '/models' && request.method === 'GET') {
    await hold;
    if (fault === 'redirect') { response.writeHead(302, { location: '/must-not-follow' }).end(); return; }
    if (fault === 'oversized') { response.end('x'.repeat(512 * 1024 + 1)); return; }
    response.end(JSON.stringify({ data: [{ id: 'fixture.gguf', ...(fault === 'single' ? {} : { status: { value: status } }),
      source: '/private/path/model.gguf', config: { apiKey: key } }] })); return;
  }
  if (request.url === '/models/load') status = 'loaded';
  if (request.url === '/models/unload') status = 'unloaded';
  response.statusCode = 200; response.end('{}');
});

beforeAll(async () => {
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-llama-http-'));
  const url = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', user); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', admin);
  vi.stubEnv('AI_HARNESS_LLAMA_ROUTER_URL', `${url}/v1`); vi.stubEnv('AI_HARNESS_LLAMA_ROUTER_KEY', key);
  const host = await start({ host: '127.0.0.1', port: 0, dataDir: path.join(root, 'data'), defaultCwd: root, allowedRoots: [root] });
  origin = `http://127.0.0.1:${host.port}`;
  base = `${origin}/api/llama-router`;
});
beforeEach(() => { received.length = 0; status = 'unloaded'; fault = undefined; hold = undefined; release = undefined; });
afterAll(async () => {
  release?.(); await stop(); upstream.closeAllConnections();
  await new Promise<void>(resolve => upstream.close(() => resolve()));
  vi.unstubAllEnvs(); if (root) await rm(root, { recursive: true, force: true });
});
const headers = { authorization: `Bearer ${admin}`, 'content-type': 'application/json' };
function action(input: Record<string, unknown>, more = {}) {
  return fetch(`${base}/models/action`, { method: 'POST', headers: { ...headers, ...more }, body: JSON.stringify(input) });
}

it('keeps operator control explicit and passive connection metadata local', async () => {
  for (const invalid of [undefined, 'http://localhost:8080', 'http://example.invalid:8080', 'http://127.0.0.1/path',
    'http://pw@127.0.0.1', 'http://127.0.0.1/?q=1']) expect(configuredLlamaRouter(invalid, key)).toBeUndefined();
  expect((await fetch(`${base}/connection`)).status).toBe(401);
  expect((await fetch(`${base}/connection`, { headers: { authorization: `Bearer ${user}` } })).status).toBe(403);
  expect(await (await fetch(`${base}/connection`, { headers })).json()).toEqual({ configured: true });
  expect(received).toEqual([]);
});

it('projects the router catalog and changes only an admitted current model', async () => {
  const models = await fetch(`${base}/models`, { headers });
  expect(models.headers.get('cache-control')).toBe('no-store');
  expect(await models.json()).toEqual({ models: [{ id: 'fixture.gguf', status: 'unloaded' }] });
  const load = { action: 'load', model: 'fixture.gguf', confirm: true };
  expect((await action(load, { authorization: `Bearer ${user}` })).status).toBe(403);
  expect((await action(load, { origin: 'https://wrong.invalid' })).status).toBe(403);
  expect((await action({ ...load, url: 'https://wrong.invalid' })).status).toBe(400);
  expect((await action({ ...load, model: 'unknown.gguf' })).status).toBe(409);
  expect((await action(load)).status).toBe(202);
  expect((await action(load)).status).toBe(409);
  expect((await action({ ...load, action: 'unload' })).status).toBe(202);
  expect(received.filter(row => row.method === 'POST')).toEqual(['/models/load', '/models/unload'].map(path => ({
    path, method: 'POST', key: `Bearer ${key}`, body: { model: 'fixture.gguf' },
  })));
  expect(received.every(row => row.key === `Bearer ${key}`)).toBe(true);
});

it('does not follow redirects, return remote details or control a single-model server', async () => {
  for (const mode of ['redirect', 'oversized', 'single'] as const) {
    fault = mode;
    const result = await action({ action: 'load', model: 'fixture.gguf', confirm: true });
    expect(result.status).toBe(502);
    expect(await result.json()).toEqual({ code: 'LLAMA_ROUTER_UPSTREAM' });
  }
  expect(received.map(row => row.path)).toEqual(['/models', '/models', '/models']);
});

it('excludes concurrent changes and withdraws a logged-out preflight before upstream mutation', async () => {
  const login = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers, body: JSON.stringify({ token: admin }) });
  expect(login.ok).toBe(true);
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  hold = new Promise<void>(resolve => { release = resolve; });
  const load = { action: 'load', model: 'fixture.gguf', confirm: true };
  const first = action(load, { authorization: '', cookie });
  try {
    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect((await action(load)).status).toBe(409);
    expect((await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: { cookie } })).ok).toBe(true);
  } finally { release?.(); }
  expect((await first).status).toBe(403);
  expect(received.map(row => row.path)).toEqual(['/models']);
});
