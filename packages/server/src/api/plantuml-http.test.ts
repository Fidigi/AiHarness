import { access, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { plantUmlSource } from '../runtime/plantuml.js';

const source = 'Alice -> Bob: Local fixture';
const auth = 'plantuml-disposable-user', token = 'plantuml-disposable-provider-secret';
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
let root: string, base: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-plantuml-http-'));
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', auth); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'plantuml-disposable-admin');
  vi.stubEnv('OPENAI_API_KEY', token);
  vi.stubEnv('AI_HARNESS_OPENAI_API_KEY_COMMAND', `touch ${JSON.stringify(path.join(root, 'unexpected-bootstrap'))}`);
  const host = await start({ host: '127.0.0.1', port: 0, dataDir: path.join(root, 'data'), defaultCwd: root, allowedRoots: [root], offline: true });
  base = `http://127.0.0.1:${host.port}/api/diagrams/plantuml`;
});
afterAll(async () => { await stop(); vi.unstubAllEnvs(); if (root) await rm(root, { recursive: true, force: true }); });

function post(value: string, headers: Record<string, string> = {}) {
  return fetch(base, { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8', Authorization: `Bearer ${auth}`, ...headers }, body: value });
}

it('limits admission to one plantuml document and refuses preprocessor directives or embedded controls', () => {
  expect(plantUmlSource(source)).toBe(`@startuml\n${source}\n@enduml\n`);
  expect(plantUmlSource('@startmindmap\r\n* topic\r\n@endmindmap')).toBe('@startmindmap\n* topic\n@endmindmap\n');
  for (const value of ['', '@startuml filename.png\n@enduml', '@startuml\n@enduml\n@startuml\n@enduml', 'Alice -> Bob: \x1b',
    '\u2003!include example.txt', 'Alice -> Bob: a\n'.repeat(513)]) expect(plantUmlSource(value)).toBeUndefined();
});

it('returns a decoded, metadata-free PNG under ordinary auth, without bootstrapping providers', async () => {
  const result = await post(source);
  expect(result.status, result.status === 200 ? undefined : await result.clone().text()).toBe(200);
  expect(result.headers.get('content-type')).toMatch(/^image\/png/);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(result.headers.get('x-content-type-options')).toBe('nosniff');
  expect(result.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
  const bytes = Buffer.from(await result.arrayBuffer());
  expect(bytes.subarray(0, 8)).toEqual(png);
  expect(bytes.includes(Buffer.from('Local fixture'))).toBe(false);
  const { default: sharp } = await import('sharp');
  const metadata = await sharp(bytes).metadata();
  expect(metadata).toMatchObject({ format: 'png', width: expect.any(Number), height: expect.any(Number) });
  expect(metadata.width! * metadata.height!).toBeGreaterThan(200);
  expect(metadata.comments).toBeUndefined();
  await expect(access(path.join(root, 'unexpected-bootstrap'))).rejects.toMatchObject({ code: 'ENOENT' });
});

// Contain the renderer's unchanged 5s deadline plus HTTP admission/response cleanup.
it('enforces origin, auth, request budgets and safe failures without reflecting source or credentials', async () => {
  expect((await post(source, { Authorization: '' })).status).toBe(401);
  expect((await post(source, { Origin: 'https://untrusted.invalid' })).status).toBe(403);
  expect((await post('{}', { 'Content-Type': 'application/json' })).status).toBe(415);
  expect((await post('x'.repeat(32 * 1024 + 1))).status).toBe(413);
  for (const value of [`Alice -> Bob: ${token}`, `!include https://not-requested.invalid/probe\n${source}`, 'this is not a diagram PRIVATE_SOURCE']) {
    const response = await post(value);
    expect(response.status).toBe(422);
    expect(await response.text()).toBe('{"code":"PLANTUML_INVALID"}');
  }
}, 10_000);
