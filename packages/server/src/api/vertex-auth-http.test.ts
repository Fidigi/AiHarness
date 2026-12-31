import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { EncryptedCredentialStore, ProviderCredentialService } from '@ai-harness/core';
import { getProxy, start, stop } from '../index.js';
it.each(['cloud-key', 'legacy-bearer', 'stored-bearer'] as const)('preserves builtin Vertex %s provenance/base/model through real HTTP without discovery credential leakage', async kind => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-vertex-http-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'data'), endpoint = 'https://synthetic-vertex-http.test/prefix', model = kind === 'legacy-bearer' ? 'gemini-4-carbon' : kind === 'cloud-key' ? 'gemini-4-hydrogen' : 'gemini-2.5-flash', master = 'synthetic-vertex-master', secret = 'opaque-synthetic-vertex-key', original = globalThis.fetch; await mkdir(cwd); await mkdir(dataDir);
  for (const key of ['GOOGLE_VERTEX_ACCESS_TOKEN', 'GOOGLE_CLOUD_API_KEY', 'GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION', 'GOOGLE_APPLICATION_CREDENTIALS', 'AI_HARNESS_VERTEX_API_KEY_COMMAND']) vi.stubEnv(key, undefined); if (kind === 'cloud-key') vi.stubEnv('GOOGLE_CLOUD_API_KEY', secret); else { vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'synthetic-project'); if (kind === 'legacy-bearer') { vi.stubEnv('GOOGLE_VERTEX_ACCESS_TOKEN', secret); vi.stubEnv('GOOGLE_CLOUD_API_KEY', 'lower-priority-key'); } else { const service = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(dataDir, 'credentials.enc'), master) }); await service.load(); await service.setApiKey('vertex', secret); } }
  vi.stubEnv('VERTEX_BASE_URL', endpoint); vi.stubEnv('VERTEX_MODEL', model); vi.stubEnv('AI_HARNESS_MASTER_KEY', master); vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'vertex-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'vertex-admin'); const calls: string[] = []; vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => { const target = String(url); if (target.startsWith('http://127.0.0.1:')) return original(url, init); calls.push(target); expect(target).toBe(`${endpoint}${kind === 'cloud-key' ? '/v1/publishers/google' : ''}/models/${model}:streamGenerateContent?alt=sse`); expect(target).not.toContain(secret); if (kind !== 'stored-bearer') expect(JSON.parse(String(init?.body)).generationConfig).toMatchObject({ maxOutputTokens: 65536, thinkingConfig: { thinkingLevel: kind === 'cloud-key' ? 'XHIGH' : 'LOW' } }); const headers = new Headers(init?.headers); expect(headers.get(kind === 'cloud-key' ? 'x-goog-api-key' : 'authorization')).toBe(kind === 'cloud-key' ? secret : 'Bearer ' + secret); expect(headers.has(kind === 'cloud-key' ? 'authorization' : 'x-goog-api-key')).toBe(false); return new Response('data: ' + JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'Vertex API ready', thoughtSignature: 'private-vertex-http-signature' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 2, totalTokenCount: 10 } }) + '\n\n', { headers: { 'content-type': 'text/event-stream' } }); });
  try { const application = await start({ port: 0, host: '127.0.0.1', dataDir, defaultCwd: cwd, allowedRoots: [cwd] }), base = `http://127.0.0.1:${application.port}`, headers = { authorization: 'Bearer vertex-admin', 'content-type': 'application/json' }, request = (route: string, body?: unknown, method = 'POST') => original(base + route, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const status = await request('/api/provider-registry/auth', undefined, 'GET').then(result => result.json()) as Array<{ type: string; connected: boolean; environmentVariable?: string; method: string; reconnectSupported: boolean; disconnectSupported: boolean }>; const vertex = status.find(row => row.type === 'vertex')!; expect(vertex.connected).toBe(true); if (kind !== 'stored-bearer') { expect(vertex.environmentVariable).toBe(kind === 'cloud-key' ? 'GOOGLE_CLOUD_API_KEY' : 'GOOGLE_VERTEX_ACCESS_TOKEN'); expect(vertex.disconnectSupported).toBe(false); expect((await request('/api/provider-registry/auth/vertex', undefined, 'DELETE')).status).toBe(409); } if (kind === 'cloud-key') expect(vertex).toMatchObject({ method: 'environment', reconnectSupported: false }); expect((await request('/api/provider-registry/auth/vertex/test', {})).status).toBe(409); expect(calls).toEqual([]); expect(getProxy().getAgentProvider('vertex')?.getConfiguredModel()).toBe(model); expect((await request('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200); expect((await request('/api/tools', { enabledTools: [], toolPreset: 'chat-only', powershellEnabled: false, codemodeEnabled: false }, 'PATCH')).status).toBe(200); const result = await request('/api/agent/runs', { cwd, provider: 'vertex', model, input: 'Vertex HTTP probe', thinking: kind === 'cloud-key' ? 'xhigh' : 'off', autoCompaction: false }); expect(result.status).toBe(202); const { run } = await result.json() as { run: { id: string; sessionId: string } }; await vi.waitFor(async () => expect(await request('/api/agent/runs/' + run.id, undefined, 'GET').then(response => response.json())).toMatchObject({ phase: 'completed' }), { timeout: 5000 }); expect(calls).toHaveLength(1); expect(JSON.stringify(status) + await readFile(path.join(dataDir, 'sessions', run.sessionId + '.jsonl'), 'utf8')).not.toContain(secret); } finally { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30000);
it('correlates an unsigned read on a prefixed Gemini deployment over authenticated Vertex HTTP', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-vertex-alias-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'data');
  const model = 'vendor-gemini-4-argon', key = 'synthetic-vertex-alias-key', original = globalThis.fetch;
  await mkdir(cwd); await writeFile(path.join(cwd, 'probe.txt'), 'alias-read-ok');
  for (const [name, value] of Object.entries({ GOOGLE_VERTEX_ACCESS_TOKEN: undefined, GOOGLE_APPLICATION_CREDENTIALS: undefined,
    GOOGLE_CLOUD_API_KEY: key, VERTEX_BASE_URL: 'https://vertex-alias.test', VERTEX_MODEL: model,
    AI_HARNESS_AUTH_TOKEN: 'alias-user', AI_HARNESS_ADMIN_TOKEN: 'alias-admin' })) vi.stubEnv(name, value);
  let calls = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).startsWith('http://127.0.0.1:')) return original(url, init);
    expect(String(url)).toBe(`https://vertex-alias.test/v1/publishers/google/models/${model}:streamGenerateContent?alt=sse`);
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe(key);
    const body = JSON.parse(String(init?.body));
    if (++calls === 2) {
      expect(body.contents.at(-2).parts[0].functionCall.id).toBe('read-alias');
      expect(body.contents.at(-1).parts[0].functionResponse).toMatchObject({ id: 'read-alias', response: { output: expect.stringContaining('alias-read-ok') } });
      expect(String(init?.body)).not.toContain('dG9vbA==');
    }
    const part = calls === 1 ? { functionCall: { id: 'read-alias', name: 'read', args: { path: 'probe.txt' } }, thoughtSignature: 'dG9vbA==' } : { text: 'Read complete' };
    return new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [part] }, finishReason: 'STOP' }] })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  });
  try {
    const server = await start({ host: '127.0.0.1', port: 0, defaultCwd: cwd, dataDir, allowedRoots: [cwd] });
    const base = `http://127.0.0.1:${server.port}`, headers = { Authorization: 'Bearer alias-admin', Origin: base, 'Content-Type': 'application/json' };
    const post = (route: string, body: unknown) => original(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
    expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
    const response = await post('/api/agent/runs', { cwd, provider: 'vertex', model, toolPreset: 'read-only', input: 'Read probe.txt', maxRetries: 0 });
    expect(response.status).toBe(202);
    const { run } = await response.json() as { run: { id: string; sessionId: string } };
    await vi.waitFor(async () => expect(await original(`${base}/api/agent/runs/${run.id}`, { headers }).then(r => r.json())).toMatchObject({ phase: 'completed' }), { timeout: 5000 });
    expect(calls).toBe(2);
    const journal = await readFile(path.join(dataDir, 'sessions', run.sessionId + '.jsonl'), 'utf8');
    expect(journal).toContain('Read complete'); expect(journal).not.toContain(key); expect(journal).not.toContain('dG9vbA==');
  } finally { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30_000);

it.each(['vertex', 'google'] as const)('does not retry a blocked %s prompt, but recovers a malformed response before output over HTTP', async provider => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-vertex-outcome-http-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'data');
  const endpoint = 'https://synthetic-vertex.test/prefix', model = provider === 'google' ? 'gemini-4-argon' : 'gemini-2.5-flash';
  const key = 'disposable-vertex-outcome-key', diagnostic = 'disposable-private-block-diagnostic';
  const original = globalThis.fetch;
  await mkdir(cwd);
  for (const name of ['GOOGLE_VERTEX_ACCESS_TOKEN', 'GOOGLE_APPLICATION_CREDENTIALS', 'AI_HARNESS_VERTEX_API_KEY_COMMAND']) vi.stubEnv(name, undefined);
  for (const [name, value] of Object.entries({ ...(provider === 'google' ? { GEMINI_API_KEY: key, GEMINI_MODEL: model }
    : { GOOGLE_CLOUD_API_KEY: key, VERTEX_BASE_URL: endpoint, VERTEX_MODEL: model }),
    AI_HARNESS_AUTH_TOKEN: 'synthetic-vertex-client', AI_HARNESS_ADMIN_TOKEN: 'synthetic-vertex-admin' })) vi.stubEnv(name, value);
  const lanes = ['blocked', 'MALFORMED_RESPONSE', 'ESCALATION', 'PUP_LIMITED_DISABLED', 'MISSING_THOUGHT_SIGNATURE'] as const;
  let scenario: typeof lanes[number] = 'blocked', calls = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).startsWith('http://127.0.0.1:')) return original(url, init);
    const prefix = provider === 'google' ? 'https://generativelanguage.googleapis.com/v1beta' : `${endpoint}/v1/publishers/google`;
    expect(String(url)).toBe(`${prefix}/models/${model}:streamGenerateContent?alt=sse`);
    if (provider === 'google') expect(JSON.parse(String(init?.body)).generationConfig.maxOutputTokens).toBe(32768);
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe(key);
    calls++;
    const event = scenario === 'blocked' ? { promptFeedback: { blockReason: 'SAFETY', blockReasonMessage: diagnostic,
      safetyRatings: [{ category: 'HARM_CATEGORY_HARASSMENT', probability: 'HIGH' }, { category: diagnostic }] } }
      : calls === 1 ? { candidates: [{ finishReason: scenario }] }
      : { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Recovered Vertex answer' }] } }],
        usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 2, totalTokenCount: 10 } };
    return new Response(`data: ${JSON.stringify(event)}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  });
  try {
    const server = await start({ host: '127.0.0.1', port: 0, defaultCwd: cwd, dataDir, allowedRoots: [cwd] });
    const base = `http://127.0.0.1:${server.port}`;
    const headers = { Authorization: 'Bearer synthetic-vertex-admin', Origin: base, 'Content-Type': 'application/json' };
    expect((await original(`${base}/api/workspaces/trust`, { method: 'POST', headers, body: JSON.stringify({ cwd, confirm: true }) })).status).toBe(200);
    for (const lane of lanes) {
      const recover = lane === 'MALFORMED_RESPONSE';
      scenario = lane; calls = 0;
      const response = await original(`${base}/api/agent/runs`, { method: 'POST', headers, body: JSON.stringify({ cwd,
        provider, model, input: 'Synthetic Google outcome', toolPreset: 'chat-only', autoCompaction: false, maxRetries: 1 }) });
      expect(response.status).toBe(202);
      const { run } = await response.json() as { run: { id: string; sessionId: string } };
      const state = await vi.waitFor(async () => {
        const snapshot = await original(`${base}/api/agent/runs/${run.id}`, { headers }).then(result => result.json());
        expect(snapshot).toMatchObject({ phase: recover ? 'completed' : 'failed' });
        return snapshot;
      }, { timeout: 5000 });
      expect(calls).toBe(recover ? 2 : 1);
      const journal = await readFile(path.join(dataDir, 'sessions', run.sessionId + '.jsonl'), 'utf8');
      const entries = journal.trim().split('\n').map(line => JSON.parse(line));
      const assistants = entries.filter(row => row.role === 'assistant');
      if (!recover) {
        expect(JSON.stringify(state)).toContain(lane === 'blocked'
          ? 'Google prompt blocked: SAFETY. Safety rating: HARM_CATEGORY_HARASSMENT (HIGH)' : `Provider stopped with: ${lane}`);
        expect(assistants).toEqual([]);
      } else {
        expect(assistants).toMatchObject([{ provider, model, content: 'Recovered Vertex answer', usage: { totalTokens: 10,
          ...(provider === 'google' ? { costUsd: expect.closeTo(0.000072, 12) } : {}) } }]);
      }
      expect(entries.some(row => row.type === 'compaction')).toBe(false);
      expect(journal + JSON.stringify(state)).not.toContain(diagnostic);
      expect(journal + JSON.stringify(state)).not.toContain(key);
    }
  } finally { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30_000);

it('persists only explicitly selected Vertex Cloud-key mode through HTTP restart, keeps old Bearer defaults and rejects invalid mode before mutation', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-stored-vertex-http-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'data'), endpoint = 'https://synthetic-stored-vertex.test/prefix', model = 'gemini-2.5-flash', secret = 'same-opaque-vertex-secret', master = 'synthetic-stored-vertex-master', original = globalThis.fetch, signature = Buffer.from('stored-vertex-private-signature').toString('base64'); await mkdir(cwd);
  for (const key of ['GOOGLE_VERTEX_ACCESS_TOKEN', 'GOOGLE_CLOUD_API_KEY', 'GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION', 'GOOGLE_APPLICATION_CREDENTIALS', 'AI_HARNESS_VERTEX_API_KEY_COMMAND']) vi.stubEnv(key, undefined); for (const [key, value] of Object.entries({ VERTEX_BASE_URL: endpoint, VERTEX_MODEL: model, AI_HARNESS_MASTER_KEY: master, AI_HARNESS_AUTH_TOKEN: 'vertex-user', AI_HARNESS_ADMIN_TOKEN: 'vertex-admin' })) vi.stubEnv(key, value);
  let calls = 0, cloud = true; vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => { if (String(url).startsWith('http://127.0.0.1:')) return original(url, init); expect(String(url)).toBe(endpoint + (cloud ? '/v1/publishers/google' : '') + '/models/' + model + ':streamGenerateContent?alt=sse'); const headers = new Headers(init?.headers); expect(headers.get(cloud ? 'x-goog-api-key' : 'authorization')).toBe(cloud ? secret : 'Bearer ' + secret); expect(headers.has(cloud ? 'authorization' : 'x-goog-api-key')).toBe(false); if (calls++) expect(JSON.stringify(JSON.parse(String(init?.body)).contents)).toContain(signature); return new Response('data: ' + JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'stored-vertex-ready ' + secret, thoughtSignature: signature }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 2, totalTokenCount: 10 } }) + '\n\n', { headers: { 'content-type': 'text/event-stream' } }); });
  const config = { port: 0, host: '127.0.0.1', dataDir, defaultCwd: cwd, allowedRoots: [cwd] }; let base = '';
  const request = (route: string, body?: unknown, method = 'POST', token = 'vertex-admin') => original(base + route, { method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const run = async (sessionId?: string) => { const result = await request('/api/agent/runs', { cwd, provider: 'vertex', model, input: 'stored Vertex probe', thinking: 'off', autoCompaction: false, ...(sessionId ? { sessionId } : {}) }); expect(result.status).toBe(202); const { run } = await result.json() as { run: { id: string; sessionId: string } }; await vi.waitFor(async () => expect(await request('/api/agent/runs/' + run.id, undefined, 'GET').then(response => response.json())).toMatchObject({ phase: 'completed' }), { timeout: 5000 }); return run.sessionId; };
  try {
    base = `http://127.0.0.1:${(await start(config)).port}`; const body = { type: 'vertex', apiKey: secret, baseUrl: endpoint, model, vertexAuthMode: 'api-key' };
    expect((await request('/api/config', body, 'POST', 'vertex-user')).status).toBe(403); for (const bad of [{ ...body, vertexAuthMode: 'invalid' }, { ...body, vertexAuthMode: true }, { ...body, type: 'google' }]) expect((await request('/api/config', bad)).status).toBe(400); expect(calls).toBe(0); expect(getProxy().isConfigured('vertex')).toBe(false);
    expect((await request('/api/config', body)).status).toBe(200); const metadata = await request('/api/provider-registry/auth', undefined, 'GET').then(result => result.json()); expect(JSON.stringify(metadata)).not.toContain(secret); expect(calls).toBe(0); await request('/api/workspaces/trust', { cwd, confirm: true }); await request('/api/tools', { enabledTools: [], toolPreset: 'chat-only', powershellEnabled: false, codemodeEnabled: false }, 'PATCH'); const id = await run(); const before = await readFile(path.join(dataDir, 'sessions', id + '.jsonl'), 'utf8'); await stop(); base = `http://127.0.0.1:${(await start(config)).port}`; await request('/api/provider-registry/auth', undefined, 'GET'); expect(calls).toBe(1); await run(id); expect(calls).toBe(2);
    const reload = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(dataDir, 'credentials.enc'), master) }); await reload.load(); expect(reload.readStoredCredential('vertex')).toMatchObject({ type: 'api-key', vertexAuthMode: 'api-key' }); const encrypted = await readFile(path.join(dataDir, 'credentials.enc')); expect((await request('/api/config', { ...body, vertexAuthMode: null })).status).toBe(400); expect(await readFile(path.join(dataDir, 'credentials.enc'))).toEqual(encrypted);
    cloud = false; expect((await request('/api/config', { type: 'vertex', apiKey: secret, baseUrl: endpoint, model })).status).toBe(200); await run(id); await reload.load(); expect(reload.readStoredCredential('vertex')).toEqual({ version: 1, type: 'api-key', apiKey: secret }); const journal = await readFile(path.join(dataDir, 'sessions', id + '.jsonl'), 'utf8'), rows = journal.trim().split('\n').map(line => JSON.parse(line)); expect(rows.find(row => row.type === 'metadata').usage.totalTokens).toBe(30); expect(journal).toContain(signature); expect(journal + JSON.stringify(metadata)).not.toContain(secret); for (const row of before.trim().split('\n').map(line => JSON.parse(line)).filter(row => row.type !== 'metadata')) expect(rows.find(item => item.id === row.id)).toEqual(row);
  } finally { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30000);
