import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { configuredLlamaRouter } from '../runtime/llama-router.js';

const admin = 'llama-disposable-admin', user = 'llama-disposable-user', key = 'llama-disposable-router';
const inferenceKey = 'llama-disposable-inference';
const repository = 'author/model-GGUF', selected = `${repository}:Q4_K_M`;
const hubKey = 'llama-disposable-hub', hubCalls: Array<{ path: string; key: string | null }> = [];
let downloadStatus: string | undefined;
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
      source: '/private/path/model.gguf', config: { apiKey: key }, context_length: 65536 },
      ...(downloadStatus ? [{ id: selected, status: { value: downloadStatus } }] : [])] })); return;
  }
  if (request.url === '/props' && request.method === 'GET') { response.end('{"models_autoload":true}'); return; }
  if (request.url === '/v1/chat/completions' && request.method === 'POST') {
    status = 'loaded';
    response.setHeader('Content-Type', 'text/event-stream');
    response.end(`data: ${JSON.stringify({ model: body.model, choices: [{ delta: { content: 'Router inferred' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    return;
  }
  if (request.url === '/models' && request.method === 'POST' && body?.model === selected) downloadStatus = 'downloading';
  if (request.url === '/models/load') status = 'loaded';
  if (request.url === '/models/unload' && body?.model === selected) downloadStatus = undefined;
  else if (request.url === '/models/unload') status = 'unloaded';
  response.statusCode = 200; response.end('{}');
});

beforeAll(async () => {
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-llama-http-'));
  const url = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`;
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', user); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', admin);
  vi.stubEnv('AI_HARNESS_LLAMA_ROUTER_URL', `${url}/v1`); vi.stubEnv('AI_HARNESS_LLAMA_ROUTER_KEY', key);
  vi.stubEnv('AI_HARNESS_LLAMA_HF_TOKEN', hubKey);
  vi.stubEnv('LOCAL_BASE_URL', undefined); vi.stubEnv('LOCAL_API_KEY', undefined);
  vi.stubEnv('LLAMA_BASE_URL', `${url}/v1`); vi.stubEnv('LLAMA_API_KEY', inferenceKey);
  const fetchLoopback = fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const address = new URL(input instanceof Request ? input.url : input);
    if (address.origin !== 'https://huggingface.co') {
      if (address.hostname !== '127.0.0.1') throw new Error('Fixture forbids external requests.');
      return fetchLoopback(input, init);
    }
    hubCalls.push({ path: address.pathname, key: new Headers(init?.headers).get('authorization') });
    if (address.pathname === '/api/models') return Response.json([{ id: repository }]);
    if (address.pathname === `/api/models/${repository}`) return Response.json({ id: repository, gated: 'manual',
      siblings: [{ rfilename: 'synthetic-Q4_K_M.gguf', size: 123 }] });
    return new Response(null, { status: 404 });
  });
  const host = await start({ host: '127.0.0.1', port: 0, dataDir: path.join(root, 'data'), defaultCwd: root, allowedRoots: [root] });
  origin = `http://127.0.0.1:${host.port}`;
  base = `${origin}/api/llama-router`;
});
beforeEach(() => { received.length = 0; hubCalls.length = 0; status = 'unloaded'; fault = undefined; hold = undefined; release = undefined; });
afterAll(async () => {
  release?.(); await stop(); upstream.closeAllConnections();
  await new Promise<void>(resolve => upstream.close(() => resolve()));
  vi.unstubAllGlobals(); vi.unstubAllEnvs(); if (root) await rm(root, { recursive: true, force: true });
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
  expect(await (await fetch(`${base}/connection`, { headers })).json()).toEqual({ configured: true, hub: true });
  expect(received).toEqual([]);
  expect(hubCalls).toEqual([]);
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

it('offers an unloaded inference model with its trained context without granting router management', async () => {
  const userHeaders = { authorization: `Bearer ${user}`, 'content-type': 'application/json' };
  const post = (route: string, body: unknown, auth = userHeaders) => fetch(origin + route, { method: 'POST', headers: auth, body: JSON.stringify(body) });
  expect((await fetch(`${base}/models`, { headers: userHeaders })).status).toBe(403);
  expect((await post('/api/llama-router/models/action', { action: 'load', model: 'fixture.gguf', confirm: true })).status).toBe(403);
  expect(received).toEqual([]);
  const response = await fetch(`${origin}/api/models`, { headers: userHeaders });
  expect(response.status).toBe(200);
  const catalogue = await response.text();
  expect(JSON.parse(catalogue).providers.find((entry: { provider: string }) => entry.provider === 'local')?.models)
    .toContainEqual(expect.objectContaining({ id: 'fixture.gguf', available: true, contextWindow: 65536, maxOutputTokens: 65536 }));
  expect(catalogue).not.toContain(key); expect(catalogue).not.toContain(inferenceKey); expect(catalogue).not.toContain('/private/path');
  expect(received.map(row => [row.method, row.path, row.key])).toEqual([
    ['GET', '/models', `Bearer ${inferenceKey}`], ['GET', '/props', `Bearer ${inferenceKey}`],
  ]);
  expect((await post('/api/workspaces/trust', { cwd: root, confirm: true }, headers)).status).toBe(200);
  const started = await post('/api/agent/runs', { cwd: root, provider: 'local', model: 'fixture.gguf', input: 'Infer locally',
    toolPreset: 'chat-only', autoCompaction: false });
  expect(started.status).toBe(202);
  const { run } = await started.json() as { run: { id: string; sessionId: string } };
  await vi.waitFor(async () => expect(await fetch(`${origin}/api/agent/runs/${run.id}`, { headers: userHeaders }).then(result => result.json())).toMatchObject({ phase: 'completed' }));
  const history = await fetch(`${origin}/api/agent/sessions/${run.sessionId}/state`, { headers: userHeaders }).then(result => result.text());
  expect(history).toContain('Router inferred');
  expect(received.filter(row => row.method === 'POST')).toEqual([expect.objectContaining({ path: '/v1/chat/completions',
    key: `Bearer ${inferenceKey}`, body: expect.objectContaining({ model: 'fixture.gguf' }) })]);
  expect(hubCalls).toEqual([]);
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

it('admits only an offered gated GGUF and cancels only the same caller’s active download', async () => {
  const post = (path: string, body: object, withHeaders: Record<string, string> = headers) => fetch(base + path, { method: 'POST', headers: withHeaders, body: JSON.stringify(body) });
  expect((await post('/hub/search', { query: key })).status).toBe(400);
  expect(hubCalls).toEqual([]);
  expect(await (await post('/hub/search', { query: 'fixture' })).json()).toEqual({ repositories: [repository] });
  expect(await (await post('/hub/details', { repository })).json()).toEqual({ gated: 'manual', quantizations: [{ name: 'Q4_K_M', bytes: 123 }] });
  const input = { repository, quantization: 'Q4_K_M', confirm: true };
  expect((await post('/downloads', input)).status).toBe(409);
  expect((await post('/downloads', { ...input, quantization: 'F16', confirmGated: true })).status).toBe(409);
  expect(received.filter(row => row.method === 'POST')).toEqual([]);
  const started = await post('/downloads', { ...input, confirmGated: true });
  expect(started.status, started.status !== 202 ? await started.clone().text() : undefined).toBe(202);
  const { download } = await started.json();
  expect(download).toMatchObject({ model: selected, state: 'accepted' });
  expect(await (await fetch(`${base}/models`, { headers })).json()).toMatchObject({ download: { id: download.id, state: 'downloading' } });
  const login = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers, body: JSON.stringify({ token: admin }) });
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  expect(await (await fetch(`${base}/models`, { headers: { cookie } })).json()).not.toHaveProperty('download');
  const cancel = `/downloads/${download.id}/cancel`;
  expect((await post(cancel, { confirm: true }, { ...headers, authorization: '', cookie })).status).toBe(404);
  const stopped = await post(cancel, { confirm: true });
  expect(stopped.status).toBe(202);
  expect(await stopped.json()).toMatchObject({ download: { state: 'cancel-requested' } });
  expect(await (await fetch(`${base}/models`, { headers })).json()).toMatchObject({ download: { state: 'cancelled' } });
  expect(received.filter(row => row.method === 'POST')).toEqual(['/models', '/models/unload'].map(path => ({
    path, method: 'POST', key: `Bearer ${key}`, body: { model: selected },
  })));
  expect(hubCalls.every(row => row.key === `Bearer ${hubKey}`)).toBe(true);
  const restarted = await post('/downloads', { ...input, confirmGated: true });
  expect(restarted.status).toBe(202);
  const next = (await restarted.json()).download;
  expect(next.id).not.toBe(download.id);
  expect(await (await fetch(`${base}/models`, { headers })).json()).toMatchObject({ download: { state: 'downloading' } });
  downloadStatus = 'unloaded';
  expect(await (await fetch(`${base}/models`, { headers })).json()).toMatchObject({ download: { id: next.id, state: 'complete' } });
  expect((await post(`/downloads/${next.id}/cancel`, { confirm: true })).status).toBe(409);
  expect(received.filter(row => row.method === 'POST').map(row => row.path)).toEqual(['/models', '/models/unload', '/models']);
});

it('keeps loopback management but disables all Hub calls when the host is offline', async () => {
  await stop();
  vi.stubEnv('AI_HARNESS_OFFLINE', '1');
  const host = await start({ host: '127.0.0.1', port: 0, dataDir: path.join(root, 'offline-data'), defaultCwd: root, allowedRoots: [root] });
  base = `http://127.0.0.1:${host.port}/api/llama-router`;
  expect(await (await fetch(`${base}/connection`, { headers })).json()).toEqual({ configured: true });
  expect((await fetch(`${base}/models`, { headers })).status).toBe(200);
  expect((await fetch(`${base}/hub/search`, { method: 'POST', headers, body: JSON.stringify({ query: 'fixture' }) })).status).toBe(404);
  expect(hubCalls).toEqual([]);
});
