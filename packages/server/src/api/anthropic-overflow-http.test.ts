import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { getSessionAccounting, type SessionEntry } from '@ai-harness/core';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

it('compacts and replays only the admitted Anthropic HTTP context overflow, with once-only usage', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-anthropic-overflow-'));
  const cwd = path.join(root, 'work'), model = 'claude-sonnet-4-6';
  const overflow = { type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long: 250000 tokens > 200000 maximum; private fixture diagnostic' } };
  const received: { body: { model: string; stream?: boolean; messages: unknown[]; system?: unknown; tools?: unknown[] }; key: unknown; url?: string }[] = [];
  let scenario: 'success' | 'repeat' | 'disabled' | 'visible' | 'size' | 'plugin', streams = 0;
  const upstream = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString());
    received.push({ body, key: request.headers['x-api-key'], url: request.url });
    if (body.stream !== true) {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ id: 'summary', type: 'message', role: 'assistant', model,
        content: [{ type: 'text', text: 'Earlier facts retained' }], stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 3 } }));
    } else if ((++streams === 1 && scenario !== 'visible') || scenario === 'repeat') {
      const failure = scenario === 'size' ? { message: 'failed to parse request: private fixture diagnostic', code: '' }
        : scenario === 'plugin' ? { error: { code: 'plugin_request_too_large', message: 'private fixture diagnostic' } } : overflow;
      response.writeHead(scenario === 'size' ? 413 : 400, { 'Content-Type': 'application/json' }).end(JSON.stringify(failure));
    } else {
      const events = [
        { type: 'message_start', message: { id: 'foreground', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 4 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: scenario === 'visible' ? 'Visible partial' : 'Recovered answer' } },
        ...(scenario === 'visible' ? [overflow] : [
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
          { type: 'message_stop' },
        ]),
      ];
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.end(events.map(event => scenario === 'size'
        ? `event: ${event.type}\rdata:${JSON.stringify(event).replace(',', ',\rdata: ')}\r\r`
        : `data: ${JSON.stringify(event)}\n\n`).join(''));
    }
  });
  let services!: RuntimeServices;
  try {
    await mkdir(cwd);
    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
    vi.stubEnv('ANTHROPIC_API_KEY', 'synthetic-overflow-key');
    vi.stubEnv('ANTHROPIC_BASE_URL', `http://127.0.0.1:${(upstream.address() as { port: number }).port}`);
    vi.stubEnv('ANTHROPIC_MODEL', model);
    vi.stubEnv('AI_HARNESS_DEFAULT_PROVIDER', 'anthropic');
    vi.stubEnv('AI_HARNESS_DEFAULT_MODEL', model);
    vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'synthetic-overflow-client');
    vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', undefined);
    const server = await start({ host: '127.0.0.1', port: 0, defaultCwd: cwd, dataDir: path.join(root, 'data'), allowedRoots: [cwd],
      runtimeServicesFactory: async (proxy, options) => (services = await createRuntimeServices(proxy, options)) });
    const base = `http://127.0.0.1:${server.port}`;
    const headers = { Authorization: 'Bearer synthetic-overflow-client', Origin: base, 'Content-Type': 'application/json' };
    expect((await fetch(`${base}/api/sessions`, { headers })).status).toBe(200);
    await services.trustManager.trust(cwd);
    const manager = services.sessionManager;
    manager.setCompactionSettings({ enabled: true, keepRecentTokens: 12 });
    for (const mode of ['success', 'repeat', 'disabled', 'visible', 'size', 'plugin'] as const) {
      scenario = mode;
      received.length = 0; streams = 0;
      const session = await manager.create({ cwd, model, autoCompaction: mode !== 'disabled' });
      // Isolate explicit provider refusal from proactive threshold compaction.
      manager.setCompactionContextWindow(200_000, session.id);
      for (let i = 0; i < 3; i++) {
        await manager.addMessage(session.id, { role: 'user', content: `old-${i}: ${'x'.repeat(2000)}` }, { skipAutoCompaction: true });
        await manager.addMessage(session.id, { role: 'assistant', content: `reply-${i}` }, { skipAutoCompaction: true });
      }
      const input = `Current prompt: ${mode}`;
      const response = await fetch(`${base}/api/agent/runs`, { method: 'POST', headers, body: JSON.stringify({
        // Isolate overflow admission for an ordinary 400; generic retries are a separate policy.
        sessionId: session.id, cwd, provider: 'anthropic', model, toolPreset: 'chat-only', input, maxRetries: mode === 'plugin' ? 0 : 2,
      }) });
      expect(response.status, mode).toBe(202);
      const { run } = await response.json();
      const final = await services.agentRuntime.wait(run.id);
      const succeeded = mode === 'success' || mode === 'size';
      expect(final?.phase, JSON.stringify({ mode, error: final?.error,
        requests: received.map(({ body, url }) => ({ stream: body.stream, model: body.model, url })),
        compaction: services.agentRuntime.journal.replay(session.id).events.filter(event => event.type.startsWith('compaction.')),
      })).toBe(succeeded ? 'completed' : 'failed');
      const recovered = succeeded || mode === 'repeat';
      expect(received.map(row => row.body.stream === true), mode).toEqual(recovered ? [true, false, true] : [true]);
      expect(received.every(row => row.body.model === model && row.key === 'synthetic-overflow-key' && row.url === '/v1/messages')).toBe(true);
      if (recovered) {
        expect(received[1]?.body.tools ?? []).toEqual([]);
        expect(JSON.stringify(received[0]?.body.messages)).toContain('old-0:');
        expect(JSON.stringify(received[2]?.body.messages)).not.toContain('old-0:');
        expect(JSON.stringify(received[2]?.body.system)).toContain('Earlier facts retained');
        expect(JSON.stringify(received[2]?.body.messages)).toContain(input);
      }
      const journal = await readFile(services.sessionStore.getSessionFilePath(session.id)!, 'utf8');
      const entries: SessionEntry[] = journal.trim().split('\n').map(line => JSON.parse(line));
      expect(entries.filter(entry => entry.type === 'compaction')).toHaveLength(recovered ? 1 : 0);
      expect(entries.filter(entry => entry.type === 'message' && entry.role === 'user' && entry.content === input)).toHaveLength(1);
      expect(entries.filter(entry => entry.type === 'message' && entry.role === 'user' && entry.content.startsWith('old-'))).toHaveLength(3);
      expect(entries.filter(entry => entry.type === 'message' && entry.content === 'Recovered answer')).toHaveLength(succeeded ? 1 : 0);
      expect(entries.filter(entry => entry.type === 'message' && entry.content === 'Visible partial')).toHaveLength(mode === 'visible' ? 1 : 0);
      const usage = getSessionAccounting(entries, session.activeLeafId).active.usage;
      if (recovered) expect(usage.totalTokens).toBe(succeeded ? 18 : 12);
      const events = services.agentRuntime.journal.replay(session.id).events;
      expect(events.filter(event => event.type === 'retry.scheduled')).toEqual([]);
      expect(events.filter(event => event.type === 'run.completed' || event.type === 'run.failed')).toHaveLength(1);
      if (mode === 'visible') expect(events.filter(event => event.type === 'message.delta').map(event => event.data))
        .toEqual([expect.objectContaining({ content: 'Visible partial' })]);
      expect(journal + JSON.stringify(events)).not.toContain('private fixture diagnostic');
    }
  } finally {
    await stop();
    upstream.closeAllConnections();
    await new Promise<void>(resolve => upstream.close(() => resolve()));
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
