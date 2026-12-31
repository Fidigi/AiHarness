import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { piDefaultModelDelta } from '../../../../tests/fixtures/pi-default-model-delta.js';
import { start, stop } from '../index.js';

it('uses the native dialect defaults for unpinned runs and keeps explicitly registered earlier IDs after restart', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-model-default-http-'));
  const cwd = path.join(root, 'work'), dataDir = path.join(root, 'private');
  const key = 'synthetic-http-model-default';
  const calls: Array<{ url?: string; auth?: string; model?: string }> = [];
  const upstream = createServer(async (request, response) => {
    try {
      let raw = ''; for await (const chunk of request) { raw += chunk; if (raw.length > 200_000) throw new Error('fixture body limit'); }
      const body = JSON.parse(raw);
      calls.push({ url: request.url, auth: (request.headers.authorization ?? request.headers['cf-aig-authorization']) as string, model: body.model });
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end(`data: ${JSON.stringify({ model: body.model, choices: [{ index: 0, delta: { content: 'Native default proof' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`);
    } catch { response.statusCode = 500; response.end('Invalid synthetic fixture'); }
  });
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('AI_HARNESS_MASTER_KEY', 'synthetic-http-model-default-master');
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'default-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'default-admin');
  vi.stubEnv('AI_HARNESS_AGENT_DIR', path.join(root, 'agent')); vi.stubEnv('AI_HARNESS_DEFAULT_MODEL', undefined);
  try {
    await mkdir(cwd);
    for (const restored of [false, true]) {
      const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
      const base = `http://127.0.0.1:${server.port}`, headers = { 'Content-Type': 'application/json', Authorization: 'Bearer default-admin' };
      const post = (route: string, body: unknown) => fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
      if (!restored) expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
      for (const row of piDefaultModelDelta) {
        const provider = `default-${row.dialect}`, prefix = `/${row.dialect}`;
        if (!restored) {
          const answer = await post('/api/provider-registry/custom', { id: provider, name: provider, dialect: row.dialect, apiKey: key,
            baseUrl: `http://127.0.0.1:${(upstream.address() as { port: number }).port}${prefix}` });
          expect(answer.status).toBe(201); expect(await answer.text()).not.toContain(key);
        }
        const expected = restored ? row.previous : row.model, before = calls.length;
        const answer = await post('/api/agent/runs', { cwd, provider, input: 'Select the model', autoCompaction: false, toolPreset: 'chat-only', maxRetries: 0 });
        expect(answer.status).toBe(202);
        const { run } = await answer.json();
        await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(response => response.json())).toMatchObject({ phase: 'completed' }));
        expect(calls.slice(before)).toEqual([{ url: `${prefix}${row.path}`, auth: `Bearer ${key}`, model: expected }]);
        const journal = await readFile(path.join(dataDir, 'sessions', `${run.sessionId}.jsonl`), 'utf8');
        const entries = journal.trim().split('\n').map(line => JSON.parse(line));
        expect(entries).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider, model: expected, api: row.api }));
        if (row.dialect === 'groq' && !restored) {
          expect(entries.find(entry => entry.role === 'assistant')?.usage.costUsd).toBeCloseTo((2 * 0.33 + 0.71) / 1e6, 12);
        }
        expect(journal).not.toContain(key);
        if (!restored) {
          const saved = await post('/api/provider-registry/models', { provider, id: row.previous }); expect(saved.status).toBe(201);
        }
      }
      await stop();
    }
  } finally { await stop(); upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve())); vi.unstubAllEnvs(); await rm(root, { force: true, recursive: true }); }
}, 30_000);
