import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { WebSocket as UndiciWebSocket } from 'undici';
import { createServer } from 'node:http';
import { createConnection } from 'node:net';
import type { Duplex } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  acquireProviderWebSocket,
  closeProviderNetworkDispatchers,
  createProviderNetworkScope,
  PROVIDER_NETWORK_SCOPE,
  type ProviderWebSocket,
} from './provider-network.js';
import {
  OpenAiResponsesProvider,
  OpenAiMixedProvider,
  OpenAICodexProvider,
  getOpenAiResponsesTransportStats,
  resetOpenAiResponsesTransportStats,
} from './index.js';
import type { Message, ProviderConfig } from '../types/index.js';
import { ExtensionRegistry } from '../extensions/extension-registry.js';
import { withExtensionProviderTransport } from '../extensions/provider-transport-hooks.js';

function serverFrame(payload: unknown): Buffer {
  const content = Buffer.from(JSON.stringify(payload));
  if (content.length < 126) return Buffer.concat([Buffer.from([0x81, content.length]), content]);
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 126;
  header.writeUInt16BE(content.length, 2);
  return Buffer.concat([header, content]);
}

function decodeClientFrame(source: Buffer): { payload: string; bytes: number; opcode: number } | undefined {
  if (source.length < 2) return undefined;
  const opcode = source[0]! & 0x0f;
  let length = source[1]! & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (source.length < 4) return undefined;
    length = source.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (source.length < 10) return undefined;
    length = Number(source.readBigUInt64BE(2));
    offset = 10;
  }
  const masked = Boolean(source[1]! & 0x80);
  if (!masked || source.length < offset + 4 + length) return undefined;
  const mask = source.subarray(offset, offset + 4);
  offset += 4;
  const payload = Buffer.from(source.subarray(offset, offset + length));
  for (let index = 0; index < payload.length; index++) payload[index] ^= mask[index % 4]!;
  return { payload: payload.toString('utf8'), bytes: offset + length, opcode };
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for the WebSocket condition.');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

function message(id: string, role: Message['role'], content: string): Message {
  return { id, role, content, timestamp: new Date() };
}

afterEach(async () => {
  resetOpenAiResponsesTransportStats();
  await closeProviderNetworkDispatchers();
});

describe('Codex real WebSocket transport', () => {
  it.each(['unchanged', 'cap', 'effort', 'inline-prompt'] as const)('keeps private Codex deltas on the account socket until scope reset (%s)', async variant => {
    const capped = variant === 'cap', managed = variant === 'effort', inline = variant === 'inline-prompt';
    const model = inline ? 'gpt-6.2-sol' : 'gpt-6.1-sol';
    const replay = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/codex-continuation-reference.json', import.meta.url), 'utf8')) as {
      events: Array<Record<string, unknown>>; finalEvents: Array<Record<string, unknown>>;
    };
    const reference = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/codex-websocket-reference.json', import.meta.url), 'utf8')) as {
      rows: Array<{ mode: string; sessionId: string; tools: NonNullable<import('./openai-codex.js').OpenAICodexChatOptions['tools']>; frames: Array<Record<string, unknown>> }>;
    };
    const row = reference.rows.find(row => row.mode === 'function')!, scope = createProviderNetworkScope();
    const accountId = 'fixture-codex-account', accessToken = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: accountId } })).toString('base64url') + '.fixture';
    const requests: Array<Record<string, unknown>> = [], upgrades: Array<{ account: string | string[] | undefined; bearer: string | undefined; beta: string | string[] | undefined }> = [];
    const sockets = new Set<Duplex>(), server = createServer((_request, response) => { response.writeHead(500).end(); });
    server.on('upgrade', (request, socket) => {
      upgrades.push({ account: request.headers['chatgpt-account-id'], bearer: request.headers.authorization, beta: request.headers['openai-beta'] });
      sockets.add(socket); socket.once('close', () => sockets.delete(socket));
      const accept = createHash('sha1').update(`${String(request.headers['sec-websocket-key'])}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '\r\n'].join('\r\n'));
      let pending = Buffer.alloc(0);
      socket.on('data', chunk => {
        pending = Buffer.concat([pending, chunk]);
        while (true) {
          const frame = decodeClientFrame(pending); if (!frame) break; pending = pending.subarray(frame.bytes);
          if (frame.opcode === 0x8) { socket.write(Buffer.from([0x88, 0])); socket.end(); continue; }
          requests.push(JSON.parse(frame.payload) as Record<string, unknown>);
          for (const event of requests.length === 1 || requests.length === 4 ? replay.events : replay.finalEvents) socket.write(serverFrame(event));
        }
      });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('Test server did not bind.');
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
      expect(String(url)).toBe('https://chatgpt.com/backend-api/codex/models?client_version=0.167.2');
      return Response.json({ models: [{ slug: model, visibility: 'list' }] });
    });
    const provider = new OpenAICodexProvider({ type: 'openai-codex', model, transport: 'websocket-cached', [PROVIDER_NETWORK_SCOPE]: scope,
      requestTimeoutMs: 5000, websocketConnectTimeoutMs: 2000, webSocketFactory: (url: string, init: { headers: Record<string, string> }) => {
        expect(url).toBe('wss://chatgpt.com/backend-api/codex/responses');
        // Only this fixed loopback peer is used; production endpoint admission is unchanged.
        return new UndiciWebSocket(`ws://127.0.0.1:${address.port}/codex/responses`, init as ConstructorParameters<typeof UndiciWebSocket>[1]) as unknown as ProviderWebSocket;
      } }, async () => ({ version: 1, type: 'oauth', accessToken, refreshToken: 'disposable-ws-refresh', expiresAt: Date.now() + 3600000, subscription: { provider: 'openai-codex', accountId } }));
    const user = message('user', 'user', 'probe'), options = { tools: row.tools, sessionId: row.sessionId,
      ...(inline ? { systemPrompt: 'Pinned instructions' } : {}) };
    const assistant = (response: import('./index.js').ChatResponse): Message => ({ ...response, id: 'assistant', role: 'assistant', timestamp: new Date(2) });
    try {
      const opts = (maxTokens: number, thinking: 'low' | 'high') => capped ? { ...options, maxTokens } : managed ? { ...options, thinking } : options;
      const saved = (reply: import('./index.js').ChatResponse): Message => ({ ...assistant(reply),
        ...(managed ? { metadata: { providerThinkingLevel: reply.providerThinkingLevel } } : {}),
      });
      const first = await provider.chat([user], opts(256, 'low'));
      const history: Message[] = [user, saved(first), { id: 'result', role: 'tool', name: 'echo', toolCallId: first.toolCalls![0].id, content: 'result', timestamp: new Date(3) }];
      const final = await provider.chat(history, opts(64, 'high'));
      const next = [...history, saved(final), message('next', 'user', 'continue')];
      const third = await provider.chat(next, opts(32, 'high'));
      const expected = row.frames.map((frame, index) => {
        if (inline) {
          const { instructions: _instructions, ...rest } = frame;
          return { ...rest, model, input: index === 0 ? [{ role: 'developer', content: 'Pinned instructions' }, ...frame.input as unknown[]] : frame.input };
        }
        if (capped) return { ...frame, max_output_tokens: [256, 64, 32][index] };
        if (managed) return { ...frame, reasoning: { effort: 'low', summary: 'auto' }, input: index === 1 ? [...frame.input as unknown[],
          { type: 'configuration_update', reasoning: { effort: 'high' } }] : frame.input };
        return frame;
      });
      if (managed) expect([first, final, third].map(reply => reply.providerThinkingLevel)).toEqual(['low', 'high', 'high']);
      expect(requests).toEqual(expected); expect(upgrades).toHaveLength(1); expect(sockets.size).toBe(1);
      if (capped || inline) {
        await provider.chat([...next, assistant(third), message('changed', 'user', 'continue again')], { ...opts(128, 'high'), systemPrompt: 'Changed instructions' });
        expect(requests[3]).not.toHaveProperty('previous_response_id');
        if (inline) {
          expect(requests[3]).not.toHaveProperty('instructions');
          expect((requests[3].input as unknown[])[0]).toEqual({ role: 'developer', content: 'Changed instructions' });
        } else expect(requests[3]).toMatchObject({ instructions: 'Changed instructions', max_output_tokens: 128 });
        expect(requests[3]).toMatchObject({ input: expect.arrayContaining([
          expect.objectContaining({ type: 'function_call', name: 'echo', call_id: 'call_native', status: 'completed' }),
          expect.objectContaining({ type: 'function_call_output', call_id: 'call_native', output: 'result' }),
        ]) });
      }
      await closeProviderNetworkDispatchers(scope); await waitForCondition(() => sockets.size === 0);
      await provider.chat([user], opts(256, 'low')); expect(upgrades).toHaveLength(2); expect(requests.at(-1)).toEqual(expected[0]);
      expect(upgrades).toEqual(Array(2).fill({ account: accountId, bearer: 'Bearer ' + accessToken, beta: 'responses_websockets=2026-02-06' }));
      expect(fetcher).toHaveBeenCalledTimes(capped || inline ? 5 : 4);
    } finally {
      fetcher.mockRestore(); await closeProviderNetworkDispatchers(scope, { permanent: true });
      for (const socket of sockets) socket.destroy(); await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});

describe('OpenAI Responses real WebSocket transport', () => {
  it('handshakes with an RFC 6455 server, reuses the session socket, and sends a continuation delta', async () => {
    const requests: Array<Record<string, unknown>> = [];
    const upgrades: Array<{ path: string | undefined; authorization: string | undefined }> = [];
    const nativeOutput = [{ type: 'reasoning', id: 'rs_ws', summary: [{ type: 'summary_text', text: 'visible' }], encrypted_content: 'opaque-ws' },
      { type: 'message', id: 'msg_ws', phase: 'final_answer', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'answer', annotations: [] }] }];
    let httpRequests = 0;
    const sockets = new Set<Duplex>();
    const server = createServer((_request, response) => {
      httpRequests++; response.writeHead(500).end();
    });
    server.on('upgrade', (request, socket) => {
      upgrades.push({ path: request.url, authorization: request.headers.authorization });
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
      const key = String(request.headers['sec-websocket-key']);
      const accept = createHash('sha1')
        .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ].join('\r\n'));
      let pending = Buffer.alloc(0);
      socket.on('data', chunk => {
        pending = Buffer.concat([pending, chunk]);
        while (true) {
          const frame = decodeClientFrame(pending);
          if (!frame) break;
          pending = pending.subarray(frame.bytes);
          if (frame.opcode === 0x8) {
            socket.write(Buffer.from([0x88, 0x00]));
            socket.end();
            continue;
          }
          const body = JSON.parse(frame.payload) as Record<string, unknown>;
          requests.push(body);
          const sequence = requests.length;
          socket.write(serverFrame({ type: 'response.created', response: { id: `response-${sequence}` } }));
          if (sequence === 3) continue; // Exercise a started response that becomes idle.
          if (body.model === 'gpt-5' || body.model === 'gpt-4o') {
            socket.write(serverFrame({ type: 'response.completed', response: { id: `response-${sequence}`, status: 'completed', model: 'untrusted-alias', output: nativeOutput,
              service_tier: 'flex', usage: { input_tokens: 2, output_tokens: 1, total_tokens: 3 } } }));
            continue;
          }
          socket.write(serverFrame({ type: 'response.output_text.delta', delta: `answer-${sequence}` }));
          socket.write(serverFrame({
            type: 'response.completed',
            response: { id: `response-${sequence}`, model: 'gpt-test', usage: { input_tokens: 2, output_tokens: 1 } },
          }));
        }
      });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind.');

    const provider = new OpenAiResponsesProvider({
      type: 'openai' as ProviderConfig['type'],
      apiKey: 'test-key',
      model: 'gpt-test',
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      transport: 'websocket-cached',
      websocketConnectTimeoutMs: 2_000,
      requestTimeoutMs: 5_000,
      httpIdleTimeoutMs: 50,
    });
    const registry = new ExtensionRegistry(), observed: string[] = [];
    await registry.load('ws-observation', api => { api.before('before:provider:request', event => ({ payload: { ...event.payload, metadata: { nativeWire: 'WS_BODY' } } })); api.on('provider:transport:event', event => {
      expect(event.transport).toBe('websocket'); expect(event.api).toBe('openai-responses');
      expect(Object.isFrozen(event.data)).toBe(true); observed.push((event.data as { type: string }).type);
    }); });
    try {
      await expect(withExtensionProviderTransport({ registry, scope: { sessionId: 'real-session', cwd: process.cwd(), provider: 'openai', model: 'gpt-test' },
        signal: new AbortController().signal, authorize: () => true, current() {} }, () => provider.chat([message('u1', 'user', 'hello')], { sessionId: 'real-session' })))
        .resolves.toMatchObject({ content: 'answer-1' });
      expect(observed).toEqual(['response.created', 'response.output_text.delta', 'response.completed']);
      await expect(withExtensionProviderTransport({ registry, scope: { sessionId: 'real-session', cwd: process.cwd(), provider: 'openai', model: 'gpt-test' },
        signal: new AbortController().signal, authorize: () => true, current() {} }, () => provider.chat([
        message('u1', 'user', 'hello'),
        message('a1', 'assistant', 'answer-1'),
        message('u2', 'user', 'again'),
      ], { sessionId: 'real-session' }))).resolves.toMatchObject({ content: 'answer-2' });

      expect(sockets.size).toBe(1);
      expect(requests).toHaveLength(2);
      expect(requests[0]).toMatchObject({ type: 'response.create', metadata: { nativeWire: 'WS_BODY' } });
      expect(requests[1]).toMatchObject({
        type: 'response.create',
        previous_response_id: 'response-1',
        input: [{ role: 'user', content: 'again' }],
      });
      expect(getOpenAiResponsesTransportStats('real-session')).toMatchObject({
        websocketConnectionsCreated: 1,
        websocketConnectionsReused: 1,
        fullContextRequests: 1,
        deltaRequests: 1,
      });
      await expect(provider.chat([
        message('u1', 'user', 'hello'),
        message('a1', 'assistant', 'answer-1'),
        message('u3', 'user', 'stall now'),
      ], { sessionId: 'real-session' })).rejects.toThrow(
        'The provider WebSocket response was idle for too long.',
      );
      await waitForCondition(() => sockets.size === 0);

      // Rich native replay stays full on the reused real socket; generic plaintext deltas grant no private authority.
      const config = { apiKey: 'disposable-native', model: 'gpt-5', baseUrl: `http://127.0.0.1:${address.port}/v1`,
        transport: 'websocket-cached' as const, websocketConnectTimeoutMs: 2_000, requestTimeoutMs: 5_000, httpIdleTimeoutMs: 50 };
      const owner = new OpenAiMixedProvider({ ...config, type: 'owner-a' }), foreign = new OpenAiMixedProvider({ ...config, type: 'owner-b' });
      const user = message('native-user', 'user', 'start'), options = { sessionId: 'real-native-session', cacheRetention: 'none' as const };
      const result = await owner.chat([user], options);
      expect(result).toMatchObject({ provider: 'owner-a', api: 'openai-responses', model: 'gpt-5', content: 'answer', usage: { totalTokens: 3 } });
      expect(result.usage?.costUsd).toBeCloseTo(0.00000625, 12);
      expect(result.blocks).toEqual([{ type: 'reasoning', text: 'visible', thinkingSignature: JSON.stringify(nativeOutput[0]) },
        { type: 'text', text: 'answer', textSignature: JSON.stringify({ v: 1, id: 'msg_ws', phase: 'final_answer' }) }]);
      const history: Message[] = [user, { ...message('native-assistant', 'assistant', result.content), provider: result.provider,
        api: result.api, model: result.model, blocks: result.blocks }, message('native-next', 'user', 'next')];
      const originalHistory = structuredClone(history);
      await owner.chat(history, options); expect(requests).toHaveLength(5); expect(upgrades).toHaveLength(2); expect(sockets.size).toBe(1);
      expect(requests[3].input).toEqual([{ role: 'user', content: 'start' }]);
      expect(requests[4].input).toEqual([{ role: 'user', content: 'start' }, ...nativeOutput, { role: 'user', content: 'next' }]);
      await foreign.chat(history, options); owner.setConfiguredModel('gpt-4o');
      expect((await owner.chat(history, options)).usage?.costUsd).toBeCloseTo(0.0000075, 12);
      const visibleInput = [{ role: 'user', content: 'start' },
        { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'visible', annotations: [] }], status: 'completed', id: 'msg_aih_1' },
        { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'answer', annotations: [] }], status: 'completed', id: 'msg_aih_1_1' },
        { role: 'user', content: 'next' }];
      expect(requests).toHaveLength(7); expect(requests[5].input).toEqual(visibleInput); expect(requests[6].input).toEqual(visibleInput);
      expect(requests.slice(3).map(body => body.model)).toEqual(['gpt-5', 'gpt-5', 'gpt-5', 'gpt-4o']);
      for (const body of requests.slice(3)) { expect(body.previous_response_id).toBeUndefined(); expect(body.service_tier).toBeUndefined(); }
      expect(upgrades).toEqual([{ path: '/v1/responses', authorization: 'Bearer test-key' },
        ...Array(3).fill({ path: '/v1/responses', authorization: 'Bearer disposable-native' })]);
      expect(httpRequests).toBe(0); expect(history).toEqual(originalHistory);
      expect(getOpenAiResponsesTransportStats('real-native-session')).toMatchObject({ websocketConnectionsCreated: 3,
        websocketConnectionsReused: 1, fullContextRequests: 4, deltaRequests: 0, sseFallbacks: 0 });
    } finally {
      await registry.unloadAll();
      await closeProviderNetworkDispatchers();
      await waitForCondition(() => sockets.size === 0);
      for (const socket of sockets) socket.destroy();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it('performs a real WebSocket upgrade through the configured CONNECT proxy', async () => {
    const targetSockets = new Set<Duplex>();
    const target = createServer();
    target.on('upgrade', (request, socket) => {
      targetSockets.add(socket);
      socket.once('close', () => targetSockets.delete(socket));
      const key = String(request.headers['sec-websocket-key']);
      const accept = createHash('sha1')
        .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ].join('\r\n'));
      let pending = Buffer.alloc(0);
      socket.on('data', chunk => {
        pending = Buffer.concat([pending, chunk]);
        const frame = decodeClientFrame(pending);
        if (frame?.opcode === 0x8) {
          socket.write(Buffer.from([0x88, 0x00]));
          socket.end();
        }
      });
    });
    await new Promise<void>(resolve => target.listen(0, '127.0.0.1', resolve));
    const targetAddress = target.address();
    if (!targetAddress || typeof targetAddress === 'string') throw new Error('Target did not bind.');

    let connectRequests = 0;
    const proxySockets = new Set<Duplex>();
    const proxy = createServer();
    proxy.on('connect', (request, client, head) => {
      connectRequests += 1;
      const [host, port] = String(request.url).split(':');
      const upstream = createConnection(Number(port), host, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length > 0) upstream.write(head);
        client.pipe(upstream).pipe(client);
      });
      proxySockets.add(client);
      proxySockets.add(upstream);
      client.once('close', () => proxySockets.delete(client));
      upstream.once('close', () => proxySockets.delete(upstream));
    });
    await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
    const proxyAddress = proxy.address();
    if (!proxyAddress || typeof proxyAddress === 'string') throw new Error('Proxy did not bind.');

    try {
      const lease = await acquireProviderWebSocket(
        `ws://127.0.0.1:${targetAddress.port}/responses`,
        { Authorization: 'Bearer test-key' },
        {
          transport: 'websocket',
          httpProxy: `http://127.0.0.1:${proxyAddress.port}`,
          httpIdleTimeoutMs: 2_000,
          websocketConnectTimeoutMs: 2_000,
          requestTimeoutMs: 5_000,
          maxRetries: 0,
          maxRetryDelayMs: 1_000,
        },
      );
      expect(lease.socket.readyState).toBe(1);
      expect(connectRequests).toBe(1);
      lease.release({ keep: false });
      await waitForCondition(() => targetSockets.size === 0);
    } finally {
      await closeProviderNetworkDispatchers();
      for (const socket of [...targetSockets, ...proxySockets]) socket.destroy();
      await Promise.all([
        new Promise<void>(resolve => target.close(() => resolve())),
        new Promise<void>(resolve => proxy.close(() => resolve())),
      ]);
    }
  });

  for (const transport of ['websocket-cached', 'auto'] as const) for (const text of ['', 'Visible prefix']) {
    it(`${transport} rejects malformed final arguments without SSE replay and retires the connection (text=${!!text})`, async () => {
      let httpRequests = 0, websocketRequests = 0, connections = 0;
      const sockets = new Set<Duplex>();
      const server = createServer((_request, response) => { httpRequests++; response.writeHead(500).end(); });
      server.on('upgrade', (request, socket) => {
        connections++; sockets.add(socket); socket.once('close', () => sockets.delete(socket));
        const accept = createHash('sha1').update(`${String(request.headers['sec-websocket-key'])}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
        socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '\r\n'].join('\r\n'));
        let pending = Buffer.alloc(0);
        socket.on('data', chunk => {
          pending = Buffer.concat([pending, chunk]);
          while (true) {
            const frame = decodeClientFrame(pending); if (!frame) break;
            pending = pending.subarray(frame.bytes);
            if (frame.opcode === 0x8) { socket.write(Buffer.from([0x88, 0x00])); socket.end(); continue; }
            websocketRequests++;
            socket.write(serverFrame({ type: 'response.created', response: { id: `r-${websocketRequests}` } }));
            if (websocketRequests === 1) {
              if (text) socket.write(serverFrame({ type: 'response.output_text.delta', delta: text }));
              socket.write(serverFrame({ type: 'response.completed', response: { id: 'r-1', output: [
                { type: 'function_call', call_id: 'first', name: 'effect', arguments: '{}' },
                { type: 'function_call', call_id: 'second', name: 'effect', arguments: '{"private-malformed-argument":' },
              ] } }));
            } else {
              socket.write(serverFrame({ type: 'response.output_text.delta', delta: 'Recovered' }));
              socket.write(serverFrame({ type: 'response.completed', response: { id: 'r-2' } }));
            }
          }
        });
      });
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
      const provider = new OpenAiResponsesProvider({ type: 'openai', apiKey: 'disposable', transport,
        baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, httpIdleTimeoutMs: 2_000 });
      try {
        let failure: Error | undefined, complete = false, streamed = '', toolCalls = 0;
        await provider.streamChat([message('u', 'user', 'Use tools')], (chunk, event) => {
          streamed += chunk; if (event?.type === 'tool_call') toolCalls++;
        }, () => { complete = true; }, error => { failure = error; }, { sessionId: 'invalid-json-ws' });
        expect(failure?.message).toBe('The provider tool arguments were invalid JSON.');
        expect(complete).toBe(false); expect(streamed).toBe(text); expect(toolCalls).toBe(0);
        await waitForCondition(() => sockets.size === 0);
        expect(httpRequests).toBe(0); expect(websocketRequests).toBe(1);
        await expect(provider.chat([message('retry-user', 'user', 'New explicit request')], { sessionId: 'invalid-json-ws' }))
          .resolves.toMatchObject({ content: 'Recovered' });
        expect(websocketRequests).toBe(2); expect(connections).toBe(2); expect(httpRequests).toBe(0);
        expect(getOpenAiResponsesTransportStats('invalid-json-ws')).toMatchObject({ sseFallbacks: 0, deltaRequests: 0, websocketConnectionsCreated: 2 });
      } finally {
        await closeProviderNetworkDispatchers();
        for (const socket of sockets) socket.destroy();
        await new Promise<void>(resolve => server.close(() => resolve()));
      }
    });
  }
});
