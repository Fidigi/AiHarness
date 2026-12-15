import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { request } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, start, stop } from '../index.js';
import { permitsBasicWebLogin } from '../security/request-security.js';

const username = 'fixture-reader', password = 'disposable-basic:secret';
const credentials = (value = password) => `Basic ${Buffer.from(`${username}:${value}`).toString('base64')}`;
let root: string | undefined;
afterEach(async () => {
  await stop();
  vi.unstubAllEnvs();
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

async function host(basic: boolean, proxy = false, admin?: string) {
  vi.stubEnv('AI_HARNESS_WEB_BASIC_USER', basic ? username : undefined);
  vi.stubEnv('AI_HARNESS_WEB_BASIC_PASSWORD', basic ? password : undefined);
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', undefined);
  vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', admin);
  vi.stubEnv('AI_HARNESS_TRUST_PROXY', proxy ? '1' : undefined);
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-basic-web-'));
  const cwd = path.join(root, 'work');
  await mkdir(cwd);
  const server = await start({ host: '127.0.0.1', port: 0, defaultCwd: cwd, allowedRoots: [cwd], dataDir: path.join(root, 'data') });
  return `http://127.0.0.1:${server.port}`;
}

it('leaves the native unauthenticated loopback behavior untouched when Basic is not configured', async () => {
  const base = await host(false);
  expect(await (await fetch(base + '/api/auth/status')).json()).toEqual({ required: false, authenticated: true, role: 'admin' });
  const endpoint = await fetch(base + '/api/auth/basic');
  expect(endpoint.status).toBe(404);
  expect(endpoint.headers.has('www-authenticate')).toBe(false);
  expect((await fetch(base + '/api/sessions')).status).toBe(200);
});

it('refuses incomplete or weak Basic settings before composition', () => {
  vi.stubEnv('AI_HARNESS_WEB_BASIC_USER', username);
  vi.stubEnv('AI_HARNESS_WEB_BASIC_PASSWORD', undefined);
  expect(() => createApp()).toThrow('Basic Web access');
  vi.stubEnv('AI_HARNESS_WEB_BASIC_PASSWORD', 'short');
  expect(() => createApp()).toThrow('Basic Web access');
});

it('requires native TLS or an explicitly trusted loopback proxy before offering a Basic challenge', async () => {
  const base = await host(true);
  expect(await (await fetch(base + '/api/auth/status')).json()).toEqual({ required: true, authenticated: false });
  const rejected = await fetch(base + '/api/auth/basic', { headers: { 'X-Forwarded-Proto': 'https', Authorization: credentials() } });
  expect(rejected.status).toBe(403);
  expect(rejected.headers.has('www-authenticate')).toBe(false);
  expect(rejected.headers.get('set-cookie')).toBeNull();
  const peer = { headers: { host: 'localhost', 'x-forwarded-proto': 'https' }, socket: { remoteAddress: '192.0.2.1' } };
  expect(permitsBasicWebLogin(peer as Parameters<typeof permitsBasicWebLogin>[0], true)).toBe(false);
});

it('exchanges Basic for a user cookie under trusted HTTPS without authorizing direct API access or admin', async () => {
  const base = await host(true, true, 'disposable-basic-test-admin'), url = base + '/api/auth/basic';
  const proxy = { 'X-Forwarded-Proto': 'https' };
  const status = (headers: Record<string, string> = {}) => fetch(base + '/api/auth/status', { headers: { ...proxy, ...headers } }).then(r => r.json());
  expect(await status()).toMatchObject({ required: true, authenticated: false, basicAuthAvailable: true });
  const upgradeStatus = await new Promise<number | undefined>((resolve, reject) => {
    const upgrade = request(base + '/api/chat/ws', { headers: {
      ...proxy, Authorization: credentials(), Connection: 'Upgrade', Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
    } }, response => { response.resume(); resolve(response.statusCode); });
    upgrade.on('upgrade', (_response, socket) => { socket.destroy(); reject(new Error('Retired route upgraded')); });
    upgrade.on('error', reject).end();
  });
  expect(upgradeStatus).toBe(401);
  const noAuth = await fetch(url, { headers: proxy });
  expect(noAuth.status).toBe(401);
  expect(noAuth.headers.get('www-authenticate')).toBe('Basic realm="AiHarness", charset="UTF-8"');
  expect(noAuth.headers.get('cache-control')).toBe('no-store');
  expect((await fetch(url, { headers: { ...proxy, Authorization: credentials('incorrect') } })).status).toBe(401);
  for (const headers of [{ Origin: 'https://foreign.invalid' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    const rejected = await fetch(url, { headers: { ...proxy, ...headers, Authorization: credentials() } });
    expect(rejected.status).toBe(403);
    expect(rejected.headers.has('set-cookie')).toBe(false);
  }
  const head = await fetch(url, { method: 'HEAD', headers: { ...proxy, Authorization: credentials() } });
  expect(head.status).toBe(405); expect(head.headers.has('set-cookie')).toBe(false);
  expect((await fetch(base + '/api/sessions', { headers: { ...proxy, Authorization: credentials() } })).status).toBe(401);
  const signed = await fetch(url, { headers: { ...proxy, 'Sec-Fetch-Site': 'same-origin', Authorization: credentials() }, redirect: 'manual' });
  expect(signed.status).toBe(303);
  expect(signed.headers.get('location')).toBe('/');
  const received = signed.headers.get('set-cookie')!;
  expect(received).toMatch(/Secure/u); expect(received).toMatch(/HttpOnly/u); expect(received).toMatch(/SameSite=Strict/u);
  expect(received).not.toContain(password);
  const Cookie = received.split(';')[0]!;
  expect(await status({ Cookie })).toMatchObject({ authenticated: true, role: 'user' });
  expect((await fetch(base + '/api/sessions', { headers: { Cookie } })).status).toBe(200);
  expect((await fetch(base + '/api/configuration/scope', { method: 'PATCH', headers: { Cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: 'global', values: { notices: { cacheMisses: true } } }) })).status).toBe(403);
  const native = await fetch(base + '/api/auth/login', { method: 'POST', headers: { ...proxy, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'disposable-basic-test-admin' }) });
  expect(await native.json()).toMatchObject({ authenticated: true, role: 'admin' });
  expect((await fetch(base + '/api/auth/logout', { method: 'POST', headers: { ...proxy, Cookie } })).status).toBe(200);
  expect(await status({ Cookie, Authorization: credentials() })).toMatchObject({ authenticated: false });
});
