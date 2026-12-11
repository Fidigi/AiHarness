// ============================================================
// AI Provider Tests - Real API + Mock implementations
// ============================================================

import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  OpenAiProvider,
  type AiProvider,
  OpenAiResponsesProvider,
  OpenAiMixedProvider,
  OpenAICodexProvider,
  getOpenAiResponsesTransportStats,
  resetOpenAiResponsesTransportStats,
  AnthropicProvider,
  GeminiProvider,
  VertexGeminiProvider,
  BedrockProvider,
  LocalProvider,
  MockProvider,
  normalizeProviderUsage,
  ProviderFactory,
} from './index';
import { closeProviderNetworkDispatchers, createProviderNetworkScope, PROVIDER_NETWORK_SCOPE, type ProviderWebSocket } from './provider-network.js';
import type { ProviderOAuthCredential } from './credentials.js';
import type { Message, ProviderConfig } from '../types';

// ===================================================================
// Helper functions
// ===================================================================

afterEach(async () => {
  resetOpenAiResponsesTransportStats();
  await closeProviderNetworkDispatchers();
});

function createMessage(role: 'user' | 'assistant', content: string): Message {
  return {
    id: `msg-${Math.random().toString(36).slice(2)}`,
    role,
    content,
    timestamp: new Date(),
  };
}

class ScriptedProviderWebSocket implements ProviderWebSocket {
  readyState = 0;
  readonly sent: Array<Record<string, unknown>> = [];
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();
  private sendIndex = 0;

  constructor(private readonly scripts: Array<Array<Record<string, unknown>> | 'error'>) {
    queueMicrotask(() => {
      this.readyState = 1;
      this.emit('open', {});
    });
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data));
    const script = this.scripts[this.sendIndex++] ?? [];
    queueMicrotask(() => {
      if (script === 'error') {
        this.emit('error', new Error('untrusted remote detail'));
        return;
      }
      for (const event of script) {
        if (event.__socketError === true) this.emit('error', new Error('untrusted remote detail'));
        else this.emit('message', { data: JSON.stringify(event) });
      }
    });
  }

  close(code = 1000, reason = ''): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close', { code, reason, wasClean: true });
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

describe('Codex explicit WebSocket transport', () => {
  const replay = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/codex-continuation-reference.json', import.meta.url), 'utf8')) as {
    events: Array<Record<string, unknown>>; finalEvents: Array<Record<string, unknown>>; tools: NonNullable<ChatOptionsForCodex['tools']>;
  };
  type ChatOptionsForCodex = import('./openai-codex.js').OpenAICodexChatOptions;
  const grammar = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/codex-constrained-reference.json', import.meta.url), 'utf8')) as { events: Array<Record<string, unknown>> };
  const reference = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/codex-websocket-reference.json', import.meta.url), 'utf8')) as {
    rows: Array<{ mode: string; model: string; sessionId: string; tools: NonNullable<ChatOptionsForCodex['tools']>; frames: Array<Record<string, unknown>> }>;
  };
  function credential(account = 'fixture-codex-account', suffix = 'original'): ProviderOAuthCredential {
    return { version: 1, type: 'oauth', accessToken: 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: account } })).toString('base64url') + '.' + suffix,
      refreshToken: 'disposable-refresh', expiresAt: Date.now() + 3600000, subscription: { provider: 'openai-codex', accountId: account } };
  }
  function fixture(scripts = [replay.events, replay.finalEvents, replay.finalEvents], transport: ProviderConfig['transport'] = 'websocket-cached') {
    let current: ProviderOAuthCredential | undefined = credential();
    const sockets: ScriptedProviderWebSocket[] = [], scope = createProviderNetworkScope();
    const factory = vi.fn((_url: string, _options: { headers: Record<string, string> }) => {
      const socket = new ScriptedProviderWebSocket(scripts); sockets.push(socket); return socket;
    });
    const fetcher = vi.fn(async (url: unknown) => {
      expect(String(url)).toBe('https://chatgpt.com/backend-api/codex/models?client_version=0.167.2');
      return Response.json({ models: [{ slug: 'gpt-6.1-sol', visibility: 'list' }, { slug: 'gpt-5.5', visibility: 'list' }] });
    });
    global.fetch = fetcher;
    const config = { type: 'openai-codex', model: 'gpt-6.1-sol', transport, webSocketFactory: factory, requestTimeoutMs: 2000,
      [PROVIDER_NETWORK_SCOPE]: scope };
    const provider = new OpenAICodexProvider(config, async () => current);
    return { provider, config, factory, sockets, fetcher, scope, replace: (value: ProviderOAuthCredential | undefined) => { current = value; } };
  }
  const assistant = (response: import('./index.js').ChatResponse): Message => ({ ...response, id: 'assistant', role: 'assistant', timestamp: new Date(2) });

  it.each(reference.rows)('binds the independently captured $mode private/tool/final cached chain', async row => {
    const f = fixture([row.mode === 'function' ? replay.events : grammar.events, replay.finalEvents, replay.finalEvents]);
    const user = { ...createMessage('user', 'probe'), timestamp: new Date(1) }, options = { sessionId: row.sessionId, tools: row.tools };
    const first = await f.provider.chat([user], options);
    const history: Message[] = [user, assistant(first), { id: 'result', role: 'tool', name: 'echo', toolCallId: first.toolCalls![0].id, content: 'result', timestamp: new Date(3) }];
    const final = await f.provider.chat(history, options);
    await f.provider.chat([...history, assistant(final), createMessage('user', 'continue')], options);
    expect(f.sockets).toHaveLength(1); expect(f.sockets[0].sent).toEqual(row.frames);
    expect(f.factory.mock.calls[0][0]).toBe('wss://chatgpt.com/backend-api/codex/responses');
    expect(f.factory.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer ' + credential().accessToken,
      'chatgpt-account-id': 'fixture-codex-account', 'OpenAI-Beta': 'responses_websockets=2026-02-06', 'session-id': row.sessionId });
    expect(f.fetcher).toHaveBeenCalledTimes(3);
  });

  it('isolates account, rotating token, session, model, facade and reset generations', async () => {
    const f = fixture([replay.finalEvents, replay.finalEvents]), user = createMessage('user', 'probe'), options = { sessionId: 'shared-session' };
    await f.provider.chat([user], options); await f.provider.chat([user], options);
    expect(f.sockets).toHaveLength(1); expect(f.sockets[0].sent).toHaveLength(2);
    f.replace(credential('fixture-codex-account', 'rotated')); await f.provider.chat([user], options);
    f.replace(credential('other-account')); await f.provider.chat([user], options);
    f.replace(undefined); await expect(f.provider.chat([user], options)).rejects.toThrow('OpenAI Codex request failed.');
    expect(f.sockets).toHaveLength(3);
    f.replace(credential()); await f.provider.chat([user], options);
    await new OpenAICodexProvider(f.config, async () => credential()).chat([user], options);
    await f.provider.chat([user], { sessionId: 'different-session' });
    await f.provider.chat([user], { ...options, model: 'gpt-5.5' });
    expect(f.sockets).toHaveLength(7);
    await closeProviderNetworkDispatchers(f.scope); expect(f.sockets.every(socket => socket.readyState === 3)).toBe(true);
    await f.provider.chat([user], options); expect(f.sockets).toHaveLength(8);
    for (const socket of f.sockets) expect(socket.sent[0].previous_response_id).toBeUndefined();
    expect(f.factory.mock.calls.map(([, init]) => init.headers['chatgpt-account-id'])).toEqual([
      'fixture-codex-account', 'fixture-codex-account', 'other-account', ...Array(5).fill('fixture-codex-account')]);
    expect(f.factory.mock.calls[1][1].headers.Authorization).toBe('Bearer ' + credential('fixture-codex-account', 'rotated').accessToken);
  });

  it('does not revive a withdrawn continuation when the same token is later supplied again', async () => {
    const f = fixture([replay.finalEvents]), user = createMessage('user', 'probe'), options = { sessionId: 'withdrawn' };
    const first = await f.provider.chat([user], options);
    f.replace(undefined); await expect(f.provider.chat([user], options)).rejects.toThrow('OpenAI Codex request failed.');
    f.replace(credential()); await f.provider.chat([user, assistant(first), createMessage('user', 'continue')], options);
    expect(f.sockets).toHaveLength(2); expect(f.sockets[1].sent[0].previous_response_id).toBeUndefined();
  });

  it('keeps concurrent account turns on separate sockets even when the old consumer settles late', async () => {
    const f = fixture([replay.finalEvents, replay.finalEvents]), user = createMessage('user', 'probe'), options = { sessionId: 'concurrent-account' };
    let entered!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
    const first = f.provider.streamChat([user], async () => { entered(); await held; }, undefined, error => { throw error; }, options);
    try {
      await ready; f.replace(credential('other-account'));
      const current = await f.provider.chat([user], options);
      release(); await first;
      await f.provider.chat([user, assistant(current), createMessage('user', 'continue')], options);
      expect(f.sockets).toHaveLength(2); expect(f.sockets[0].sent).toHaveLength(1); expect(f.sockets[1].sent).toHaveLength(2);
      expect(f.sockets[1].sent[1].previous_response_id).toBe('resp_final');
      expect(f.factory.mock.calls.map(([, init]) => init.headers['chatgpt-account-id'])).toEqual(['fixture-codex-account', 'other-account']);
    } finally { release(); await first; }
  });

  it.each(['caller', 'scope'] as const)('retires a waiting socket on %s cancellation and allows only fresh continuation', async kind => {
    const f = fixture([[]]), caller = new AbortController(), complete = vi.fn(), failure = vi.fn();
    const pending = f.provider.streamChat([createMessage('user', 'probe')], () => {}, complete, failure, { signal: caller.signal, sessionId: 'cancelled' });
    await vi.waitFor(() => expect(f.sockets[0]?.sent).toHaveLength(1));
    if (kind === 'caller') caller.abort(); else await closeProviderNetworkDispatchers(f.scope);
    await pending; expect(complete).not.toHaveBeenCalled(); expect(failure).toHaveBeenCalledOnce(); expect(f.sockets[0].readyState).toBe(3);
    f.factory.mockImplementationOnce(() => { const socket = new ScriptedProviderWebSocket([replay.finalEvents]); f.sockets.push(socket); return socket; });
    await f.provider.chat([createMessage('user', 'next')], { sessionId: 'cancelled' });
    expect(f.sockets).toHaveLength(2); expect(f.sockets[1].sent[0].previous_response_id).toBeUndefined();
    expect(f.fetcher).toHaveBeenCalledTimes(2);
  });

  it('retries a missing delta once as full input on a fresh socket without SSE fallback', async () => {
    const f = fixture([replay.events, [{ type: 'error', error: { code: 'previous_response_not_found' } }]]);
    const user = createMessage('user', 'probe'), options = { sessionId: 'lost-continuation', tools: replay.tools };
    const first = await f.provider.chat([user], options);
    f.factory.mockImplementationOnce(() => { const socket = new ScriptedProviderWebSocket([replay.finalEvents]); f.sockets.push(socket); return socket; });
    await f.provider.chat([user, assistant(first), { id: 'result', role: 'tool', toolCallId: first.toolCalls![0].id, content: 'result', timestamp: new Date(3) }], options);
    expect(f.sockets).toHaveLength(2); expect(f.sockets[0].sent[1].previous_response_id).toBe('resp_native');
    expect(f.sockets[0].readyState).toBe(3); expect(f.sockets[1].sent[0].previous_response_id).toBeUndefined();
    expect(JSON.stringify(f.sockets[1].sent[0])).toContain('opaque-empty'); expect(f.fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps explicit uncached sockets ephemeral and never silently falls back to SSE', async () => {
    const f = fixture([replay.finalEvents], 'websocket'), user = createMessage('user', 'probe');
    await f.provider.chat([user], { sessionId: 'ephemeral' }); await f.provider.chat([user], { sessionId: 'ephemeral' });
    expect(f.sockets).toHaveLength(2); expect(f.sockets.every(socket => socket.readyState === 3)).toBe(true);
    f.factory.mockImplementation(() => { const socket = new ScriptedProviderWebSocket(['error']); f.sockets.push(socket); return socket; });
    for (let attempt = 0; attempt < 2; attempt++) await expect(f.provider.chat([user], { sessionId: 'ephemeral' })).rejects.toThrow('OpenAI Codex request failed.');
    expect(f.sockets).toHaveLength(4); expect(f.fetcher).toHaveBeenCalledTimes(4);
  });
});

describe('OpenAiResponsesProvider transport', () => {
  it('keeps native encrypted WebSocket replay full and separates physical owner/model cache identities', async () => {
    const output = [{ type: 'reasoning', id: 'rs_ws', summary: [{ type: 'summary_text', text: 'visible' }], encrypted_content: 'opaque-ws' },
      { type: 'message', id: 'msg_ws', content: [{ type: 'output_text', text: 'answer', annotations: [] }] }];
    const terminal = [{ type: 'response.completed', response: { id: 'resp_ws', status: 'completed', output } }];
    const sockets: ScriptedProviderWebSocket[] = [], factory = vi.fn(() => {
      const socket = new ScriptedProviderWebSocket([terminal, terminal]); sockets.push(socket); return socket;
    });
    const config = { apiKey: 'disposable-native', model: 'gpt-5', transport: 'websocket-cached' as const,
      baseUrl: 'https://native.example/v1', webSocketFactory: factory, requestTimeoutMs: 2000 };
    const owner = new OpenAiMixedProvider({ ...config, type: 'owner-a' }), other = new OpenAiMixedProvider({ ...config, type: 'owner-b' });
    const user = createMessage('user', 'start'), options = { sessionId: 'native-identity', cacheRetention: 'none' as const };
    const response = await owner.chat([user], options);
    const history: Message[] = [user, { ...createMessage('assistant', response.content), provider: response.provider, api: response.api,
      model: response.model, blocks: response.blocks }, createMessage('user', 'next')];
    await owner.chat(history, options);
    expect(factory).toHaveBeenCalledTimes(1); expect(sockets[0].sent).toHaveLength(2);
    expect(sockets[0].sent[1].previous_response_id).toBeUndefined(); expect(JSON.stringify(sockets[0].sent[1].input)).toContain('opaque-ws');
    await other.chat(history, options);
    owner.setConfiguredModel('gpt-4o'); await owner.chat(history, options);
    expect(factory).toHaveBeenCalledTimes(3);
    for (const socket of sockets.slice(1)) {
      expect(socket.sent[0].previous_response_id).toBeUndefined(); expect(JSON.stringify(socket.sent[0].input)).not.toContain('opaque-ws');
      expect(JSON.stringify(socket.sent[0].input)).toContain('visible');
    }
    expect(getOpenAiResponsesTransportStats('native-identity')).toMatchObject({ websocketConnectionsCreated: 3, websocketConnectionsReused: 1, deltaRequests: 0, fullContextRequests: 4 });
  });
  it('reuses a session socket and sends a bounded previous-response delta', async () => {
    let socket!: ScriptedProviderWebSocket;
    const factory = vi.fn(() => socket = new ScriptedProviderWebSocket([
      [
        { type: 'response.output_text.delta', delta: 'first answer' },
        { type: 'response.completed', response: { id: 'response-1', model: 'responses-model', usage: { input_tokens: 2, output_tokens: 2, total_tokens: 4 } } },
      ],
      [
        { type: 'response.output_text.delta', delta: 'second answer' },
        { type: 'response.completed', response: { id: 'response-2', model: 'responses-model' } },
      ],
    ]));
    const provider = new OpenAiResponsesProvider({
      type: 'custom-responses',
      apiKey: 'runtime-key',
      baseUrl: 'https://responses.example/v1',
      model: 'responses-model',
      transport: 'websocket-cached',
      customHeaders: {
        'session-id': 'untrusted-session',
        'x-client-request-id': 'untrusted-request',
        'OpenAI-Beta': 'untrusted-beta',
      },
      webSocketFactory: factory,
      requestTimeoutMs: 2_000,
      httpIdleTimeoutMs: 2_000,
      websocketConnectTimeoutMs: 100,
    });
    const firstChunks: string[] = [];
    await provider.streamChat(
      [createMessage('user', 'first question')],
      chunk => firstChunks.push(chunk),
      undefined,
      error => { throw error; },
      { sessionId: 'session-websocket' },
    );
    const secondChunks: string[] = [];
    await provider.streamChat(
      [
        createMessage('user', 'first question'),
        createMessage('assistant', 'first answer'),
        createMessage('user', 'second question'),
      ],
      chunk => secondChunks.push(chunk),
      undefined,
      error => { throw error; },
      { sessionId: 'session-websocket' },
    );

    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory.mock.calls[0]?.[1].headers).toMatchObject({
      'session-id': 'session-websocket',
      'x-client-request-id': 'session-websocket',
      'OpenAI-Beta': 'responses_websockets=2026-02-06',
    });
    expect(firstChunks.join('')).toBe('first answer');
    expect(secondChunks.join('')).toBe('second answer');
    expect(socket.sent[1]).toMatchObject({
      type: 'response.create',
      previous_response_id: 'response-1',
      input: [{ role: 'user', content: 'second question' }],
    });
    expect(getOpenAiResponsesTransportStats('session-websocket')).toMatchObject({
      websocketConnectionsCreated: 1,
      websocketConnectionsReused: 1,
      fullContextRequests: 1,
      deltaRequests: 1,
      sseFallbacks: 0,
    });
  });

  it('does not replay a request over SSE after any WebSocket response event', async () => {
    const factory = vi.fn(() => new ScriptedProviderWebSocket([[
      { type: 'response.created', response: { id: 'started-1' } },
      { __socketError: true },
    ]]));
    const fetcher = vi.fn();
    global.fetch = fetcher;
    const provider = new OpenAiResponsesProvider({
      type: 'custom-responses', apiKey: 'runtime-key', baseUrl: 'https://responses.example/v1',
      transport: 'websocket', webSocketFactory: factory,
      websocketConnectTimeoutMs: 100, requestTimeoutMs: 2_000, httpIdleTimeoutMs: 2_000,
    });
    let failure: Error | undefined;

    await provider.streamChat(
      [createMessage('user', 'do not replay')],
      () => undefined,
      undefined,
      error => { failure = error; },
      { sessionId: 'started-session' },
    );

    expect(failure).toMatchObject({ message: 'The provider WebSocket connection failed.' });
    expect(factory).toHaveBeenCalledTimes(1); expect(factory.mock.results[0].value.sent).toHaveLength(1);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('falls back to SSE only before WebSocket output starts and remembers the bounded fallback', async () => {
    const factory = vi.fn(() => new ScriptedProviderWebSocket(['error']));
    global.fetch = vi.fn().mockImplementation(async () => new Response([
      'data: {"type":"response.output_text.delta","delta":"fallback"}',
      'data: {"type":"response.completed","response":{"id":"sse-1"}}',
      '',
    ].join('\n'), { status: 200 }));
    const provider = new OpenAiResponsesProvider({
      type: 'custom-responses', apiKey: 'runtime-key', baseUrl: 'https://responses.example/v1',
      transport: 'websocket', webSocketFactory: factory,
      websocketConnectTimeoutMs: 100, requestTimeoutMs: 2_000, httpIdleTimeoutMs: 2_000,
    });
    const run = async (): Promise<string> => {
      const chunks: string[] = [];
      await provider.streamChat(
        [createMessage('user', 'question')],
        chunk => chunks.push(chunk),
        undefined,
        error => { throw error; },
        { sessionId: 'fallback-session' },
      );
      return chunks.join('');
    };

    await expect(run()).resolves.toBe('fallback');
    await expect(run()).resolves.toBe('fallback');
    expect(factory).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(getOpenAiResponsesTransportStats('fallback-session')).toMatchObject({
      websocketFailures: 1,
      sseFallbacks: 2,
      fallbackActive: true,
    });
  });
});

// ===================================================================
// MockProvider Tests (no external dependencies needed)
// ===================================================================

describe('provider usage normalization', () => {
  it('bounds malformed values and preserves unpriced usage', () => {
    expect(normalizeProviderUsage({
      promptTokens: -10,
      completionTokens: 4,
      cacheReadTokens: Number.NaN,
      cacheWriteTokens: 2,
      totalTokens: 1,
      costUsd: Number.POSITIVE_INFINITY,
    })).toEqual({
      inputTokens: 0,
      outputTokens: 4,
      cacheReadTokens: 0,
      cacheWriteTokens: 2,
      totalTokens: 6,
    });
  });
});

describe('MockProvider', () => {
  let provider: MockProvider;
  const config: ProviderConfig = { type: 'mock' as any, apiKey: 'test-key' };

  beforeEach(() => {
    provider = new MockProvider(config);
  });

  describe('validateConfig()', () => {
    it('should always return true', () => {
      expect(provider.validateConfig()).toBe(true);
    });
  });

  describe('chat()', () => {
    it('should return a mock response when no custom responses are set', async () => {
      provider.reset();
      const messages = [createMessage('user', 'Hello')];
      const result = await provider.chat(messages);

      expect(result.content).toBe('[Mock AI Response]');
      expect(result.model).toBe('mock-model');
    });

    it('should return custom responses in order', async () => {
      provider.addResponse('First response');
      provider.addResponse('Second response');
      provider.reset();

      const result1 = await provider.chat([createMessage('user', 'Q1')]);
      expect(result1.content).toBe('First response');

      const result2 = await provider.chat([createMessage('user', 'Q2')]);
      expect(result2.content).toBe('Second response');

      // Should cycle back to first response
      const result3 = await provider.chat([createMessage('user', 'Q3')]);
      expect(result3.content).toBe('First response');
    });

    it('should include usage information', async () => {
      provider.addResponse('Hello world');
      const messages = [createMessage('user', 'Hi'), createMessage('assistant', 'Hello'), createMessage('user', 'World')];
      const result = await provider.chat(messages);

      expect(result.usage).toBeDefined();
      expect(result.usage?.promptTokens).toBeGreaterThan(0);
    });

    it('should handle empty messages array gracefully', async () => {
      const result = await provider.chat([]);
      // Should not throw, just return mock response
      expect(typeof result.content).toBe('string');
    });
  });

  describe('streamChat()', () => {
    let chunks: string[];

    beforeEach(() => {
      chunks = [];
      provider.reset();
    });

    const collectChunks = async (p: MockProvider, messages: Message[]) => {
      await p.streamChat(
        messages,
        (chunk) => chunks.push(chunk),
        () => {},
        (error) => { throw error; },
      );
    };

    it('should stream response character by character', async () => {
      const testResponse = 'Hello World';
      provider.addResponse(testResponse);

      await collectChunks(provider, [createMessage('user', 'Hi')]);

      // All chunks should join to form the full response
      expect(chunks.join('')).toBe(testResponse);
    });

    it('should emit message_start event at the beginning', async () => {
      provider.addResponse('Test');
      let hasStartEvent = false;

      await provider.streamChat(
        [createMessage('user', 'Hi')],
        (chunk, event) => {
          if (event?.type === 'message_start') hasStartEvent = true;
          chunks.push(chunk);
        },
      );

      expect(hasStartEvent).toBe(true);
    });

    it('should call onComplete with response data', async () => {
      provider.addResponse('Complete test');
      let completeCalled = false;
      let completeData: any;

      await provider.streamChat(
        [createMessage('user', 'Hi')],
        (chunk) => chunks.push(chunk),
        (response) => {
          completeCalled = true;
          completeData = response;
        },
      );

      expect(completeCalled).toBe(true);
      expect(completeData?.content).toBe('Complete test');
    });

    it('should handle onError for errors', async () => {
      let errorCaught: Error | null = null;

      await provider.streamChat(
        [createMessage('user', 'Hi')],
        () => {},
        undefined,
        (error) => { errorCaught = error; },
      );

      expect(errorCaught).toBeNull(); // Mock should not throw
    });

    it('should track call count correctly', async () => {
      provider.addResponse('Resp1');
      provider.addResponse('Resp2');
      await collectChunks(provider, [createMessage('user', 'Q')]);
      await collectChunks(provider, [createMessage('user', 'Q')]);

      expect(provider.getCallCount()).toBe(2);
    });
  });

  describe('reset()', () => {
    let testChunks: string[];

    beforeEach(() => {
      testChunks = [];
      provider.reset();
    });

    const collectTestChunks = async (p: MockProvider, messages: Message[]) => {
      await p.streamChat(
        messages,
        (chunk) => testChunks.push(chunk),
        () => {},
        (error) => { throw error; },
      );
    };

    it('should reset the response index', async () => {
      provider.addResponse('First');
      provider.addResponse('Second');

      await collectTestChunks(provider, [createMessage('user', 'Q')]); // First
      expect(testChunks.join('')).toBe('First');

      provider.reset();
      testChunks = [];
      await collectTestChunks(provider, [createMessage('user', 'Q')]); // Should be First again
      expect(testChunks.join('')).toBe('First');
    });
  });
});

// ===================================================================
// Reasoning normalization
// ===================================================================

describe('provider reasoning normalization', () => {
  it('preserves explicit OpenAI-compatible reasoning summaries in chat responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      model: 'reasoner', choices: [{ index: 0, message: { role: 'assistant', content: 'Answer', reasoning_content: 'Safe summary' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const provider = new OpenAiProvider({ type: 'openai', apiKey: 'test' });
      await expect(provider.chat([createMessage('user', 'Question')])).resolves.toMatchObject({
        content: 'Answer', reasoning: 'Safe summary', model: 'reasoner',
      });
    } finally { vi.unstubAllGlobals(); }
  });

  it('streams OpenAI and Anthropic reasoning deltas separately from answer text', async () => {
    const openAiBody = [
      'data: {"choices":[{"delta":{"reasoning_content":"Plan "}}]}',
      'data: {"choices":[{"delta":{"content":"Answer"}}]}',
      'data: [DONE]', '',
    ].join('\n');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(openAiBody, { status: 200 })));
    const openAiEvents: string[] = [];
    let openAiComplete: unknown;
    await new OpenAiProvider({ type: 'openai', apiKey: 'test' }).streamChat(
      [createMessage('user', 'Question')],
      (chunk, event) => openAiEvents.push(`${event?.type}:${chunk || (event?.data as { content?: string })?.content || ''}`),
      response => { openAiComplete = response; },
    );
    expect(openAiEvents).toEqual(['reasoning_delta:Plan ', 'text_delta:Answer']);
    expect(openAiComplete).toMatchObject({ content: 'Answer', reasoning: 'Plan ' });

    const anthropicBody = [
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Check "}}',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Done"}}', '',
    ].join('\n');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(anthropicBody, { status: 200 })));
    const anthropicEvents: string[] = [];
    let anthropicComplete: unknown;
    await new AnthropicProvider({ type: 'anthropic', apiKey: 'test' }).streamChat(
      [createMessage('user', 'Question')],
      (chunk, event) => anthropicEvents.push(`${event?.type}:${chunk || (event?.data as { content?: string })?.content || ''}`),
      response => { anthropicComplete = response; },
    );
    expect(anthropicEvents).toEqual(['reasoning_delta:Check ', 'text_delta:Done']);
    expect(anthropicComplete).toMatchObject({ content: 'Done', reasoning: 'Check ' });
    vi.unstubAllGlobals();
  });
});

// ===================================================================
// ProviderFactory Tests
// ===================================================================

describe('ProviderFactory', () => {
  it('should create OpenAiProvider for openai type', () => {
    const provider = ProviderFactory.create({ type: 'openai', apiKey: 'test' } as any);
    expect(provider).toBeInstanceOf(OpenAiProvider);
  });

  it('should create AnthropicProvider for anthropic type', () => {
    const provider = ProviderFactory.create({ type: 'anthropic', apiKey: 'test' } as any);
    expect(provider).toBeInstanceOf(AnthropicProvider);
  });

  it('creates all enterprise cloud providers', () => {
    expect(ProviderFactory.create({ type: 'azure', apiKey: 'key', baseUrl: 'https://azure.example', deployment: 'gpt' } as any)).toBeInstanceOf(OpenAiProvider);
    expect(ProviderFactory.create({ type: 'vertex', apiKey: 'token', project: 'project' } as any)).toBeInstanceOf(VertexGeminiProvider);
    expect(ProviderFactory.create({ type: 'bedrock', accessKeyId: 'access', secretAccessKey: 'secret' } as any)).toBeInstanceOf(BedrockProvider);
  });

  it('should create MockProvider for mock type', () => {
    const provider = ProviderFactory.create({ type: 'mock', apiKey: 'test' } as any);
    expect(provider).toBeInstanceOf(MockProvider);
  });

  it('should create LocalProvider for local type', () => {
    const provider = ProviderFactory.create({ type: 'local', baseUrl: 'http://router:8888' } as any);
    expect(provider).toBeInstanceOf(LocalProvider);
  });

  it('should throw error for unsupported type', () => {
    expect(() => ProviderFactory.create({ type: 'unsupported' as any, apiKey: 'test' })).toThrow(
      'Unsupported provider type: unsupported',
    );
  });

  describe('getDefaultModel()', () => {
    it('should return default model for openai', () => {
      expect(ProviderFactory.getDefaultModel('openai')).toBe('gpt-4o');
    });

    it('should return default model for anthropic', () => {
      expect(ProviderFactory.getDefaultModel('anthropic')).toBe('claude-3-haiku-20240307');
    });

    it('should return mock-model for mock type', () => {
      expect(ProviderFactory.getDefaultModel('mock')).toBe('mock-model-v1');
    });

    it('should return local-model for local type', () => {
      expect(ProviderFactory.getDefaultModel('local')).toBe('local-model');
    });
  });
});

describe('multimodal provider adapters', () => {
  const imageMessage: Message = {
    id: 'image-message',
    role: 'user',
    content: 'Describe this image',
    timestamp: new Date(),
    blocks: [
      { type: 'text', text: 'Describe this image' },
      { type: 'image', mediaType: 'image/png', name: 'pixel.png', size: 3, url: 'data:image/png;base64,AQID' },
    ],
  };

  it.each(['openai', 'responses', 'anthropic', 'gemini', 'bedrock'])('projects %s tool images after the complete result batch without mutating history', async name => {
    const factories: Record<string, () => AiProvider> = {
      openai: () => new OpenAiProvider({ type: 'openai', apiKey: 'key' }),
      responses: () => new OpenAiResponsesProvider({ type: 'openai', apiKey: 'key', transport: 'sse' }),
      anthropic: () => new AnthropicProvider({ type: 'anthropic', apiKey: 'key' }),
      gemini: () => new GeminiProvider({ type: 'google', apiKey: 'key' }),
      bedrock: () => new BedrockProvider({ type: 'bedrock', accessKeyId: 'fixture', secretAccessKey: 'fixture', region: 'us-east-1', model: 'fixture' }),
    };
    const messages: Message[] = [{ ...createMessage('assistant', ''), toolCalls: ['a', 'b'].map(id => ({ id: `tool-${id}`, name: 'read', input: {} })) },
      { ...imageMessage, role: 'tool', id: 'result-a', toolCallId: 'tool-a', name: 'read', content: 'Image result' },
      { id: 'result-b', role: 'tool', content: 'Second result', timestamp: new Date(), toolCallId: 'tool-b', name: 'read',
        blocks: [{ type: 'image', mediaType: 'image/png', name: 'other.png', size: 3, url: 'data:image/png;base64,BAMH' }] }];
    const original = JSON.stringify(messages);
    global.fetch = vi.fn().mockResolvedValue(new Response(name === 'responses'
      ? 'data: {"type":"response.output_text.delta","delta":"ok"}\n\ndata: {"type":"response.completed","response":{"id":"tool-image"}}\n\n'
      : JSON.stringify({
      choices: [{ message: { content: 'ok' } }], content: [{ type: 'text', text: 'ok' }], output_text: 'ok',
      output: name === 'bedrock' ? { message: { content: [{ text: 'ok' }] } } : [],
      candidates: [{ content: { parts: [{ text: 'ok' }] } }],
    }), { status: 200, headers: { 'Content-Type': name === 'responses' ? 'text/event-stream' : 'application/json' } }));
    await factories[name]().chat(messages);
    const body = String((global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body);
    expect(body).toContain('Second result'); expect(body).toContain('Tool images for tool-a');
    for (const image of ['AQID', 'BAMH']) { expect(body).toContain(image); expect(body.indexOf(image)).toBeGreaterThan(body.indexOf('Second result')); }
    expect(JSON.stringify(messages)).toBe(original);
  });

  it('maps image blocks to OpenAI image_url content', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      model: 'gpt-4o', choices: [{ message: { role: 'assistant', content: 'image' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await new OpenAiProvider({ type: 'openai', apiKey: 'key' }).chat([imageMessage]);
    const request = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body)).messages[0].content).toEqual([
      { type: 'text', text: 'Describe this image' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } },
    ]);
  });

  it('maps image blocks to Anthropic base64 sources', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      model: 'claude', content: [{ type: 'text', text: 'image' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await new AnthropicProvider({ type: 'anthropic', apiKey: 'key' }).chat([imageMessage]);
    const request = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body)).messages[0].content).toEqual([
      { type: 'text', text: 'Describe this image' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' }, cache_control: { type: 'ephemeral' } },
    ]);
  });

  it('maps image blocks to Gemini inlineData parts', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'image' }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await new GeminiProvider({ type: 'google', apiKey: 'key', model: 'gemini-2.0-flash' }).chat([imageMessage]);
    const request = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body)).contents[0].parts).toEqual([
      { text: 'Describe this image' },
      { inlineData: { mimeType: 'image/png', data: 'AQID' } },
    ]);
  });
});

// ===================================================================
// OpenAiProvider Tests (unit tests with mocked fetch)
// ===================================================================

describe('OpenAiProvider', () => {
  let provider: OpenAiProvider;
  const config: ProviderConfig = { type: 'openai' as any, apiKey: 'sk-test-key-123' };

  beforeEach(() => {
    provider = new OpenAiProvider(config);
    vi.clearAllMocks();
  });

  describe('validateConfig()', () => {
    it('should return true when apiKey is present', () => {
      expect(provider.validateConfig()).toBe(true);
    });

    it('should return false when apiKey is missing', () => {
      const noKeyProvider = new OpenAiProvider({ type: 'openai' as any } as any);
      expect(noKeyProvider.validateConfig()).toBe(false);
    });
  });

  describe('chat()', () => {
    it('should throw error when API key is missing', async () => {
      const noKeyProvider = new OpenAiProvider({ type: 'openai' } as any);
      await expect(noKeyProvider.chat([createMessage('user', 'Hello')])).rejects.toThrow(
        'OpenAI API key is required',
      );
    });

    it('should call the correct API endpoint', async () => {
      const mockResponse = {
        id: 'chatcmpl-123',
        object: 'chat.completion',
        model: 'gpt-4o',
        choices: [{ index: 0, message: { role: 'assistant', content: 'Hello! How can I help you?' } }],
        usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      });

      const result = await provider.chat([createMessage('user', 'Hello')]);

      expect(global.fetch).toHaveBeenCalledWith(
        `${OpenAiProvider.DEFAULT_BASE_URL}/chat/completions`,
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer sk-test-key-123',
          }),
        }),
      );

      expect(result.content).toBe('Hello! How can I help you?');
      expect(result.model).toBe('gpt-4o');
    });

    it('does not allow custom headers to replace the runtime authorization', async () => {
      provider = new OpenAiProvider({
        ...config,
        customHeaders: { Authorization: 'Bearer untrusted', 'X-Custom': 'allowed' },
      });
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { role: 'assistant', content: 'ok' } }],
        }),
      });

      await provider.chat([createMessage('user', 'Hello')]);

      expect(global.fetch).toHaveBeenCalledWith(
        `${OpenAiProvider.DEFAULT_BASE_URL}/chat/completions`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer sk-test-key-123',
            'X-Custom': 'allowed',
          }),
        }),
      );
    });

    it('bounds JSON returned by lightweight custom fetch shims', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { role: 'assistant', content: 'x'.repeat(16 * 1024 * 1024) } }],
        }),
      });

      await expect(provider.chat([createMessage('user', 'Hello')])).rejects.toThrow(
        'The provider response exceeded the output limit.',
      );
    });

    it('normalizes cache tokens out of OpenAI input usage', async () => {
      global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
        model: 'o3',
        choices: [{ message: { role: 'assistant', content: 'Done' } }],
        usage: {
          prompt_tokens: 100,
          completion_tokens: 20,
          total_tokens: 120,
          prompt_tokens_details: { cached_tokens: 40, cache_write_tokens: 10 },
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

      await expect(provider.chat([createMessage('user', 'Hello')])).resolves.toMatchObject({
        usage: {
          promptTokens: 50,
          completionTokens: 20,
          cacheReadTokens: 40,
          cacheWriteTokens: 10,
          totalTokens: 120,
        },
      });
    });

    it('should handle API errors', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: () => Promise.resolve('{ "error": { "message": "Invalid API key" } }'),
      });

      await expect(provider.chat([createMessage('user', 'Hello')])).rejects.toThrow(
        /OpenAI API error \(401\)/,
      );
    });

    it('should handle empty response', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ choices: [] }),
      });

      await expect(provider.chat([createMessage('user', 'Hello')])).rejects.toThrow(
        /No content in OpenAI response/,
      );
    });

    it('should include system prompt when provided', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          choices: [{ message: { role: 'assistant', content: 'Test' } }],
        }),
      });

      await provider.chat([createMessage('user', 'Hello')], { systemPrompt: 'You are a helpful assistant.' });

      const callArgs = (global.fetch as any).mock.calls[0];
      const body = JSON.parse(callArgs[1].body);
      expect(body.messages[0].role).toBe('system');
    });

    it('should send tool schemas and normalize tool calls', async () => {
      global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
        model: 'gpt-4o',
        choices: [{ message: {
          role: 'assistant',
          content: null,
          tool_calls: [{
            id: 'call-1',
            type: 'function',
            function: { name: 'sum', arguments: '{"a":2,"b":3}' },
          }],
        } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

      const result = await provider.chat([createMessage('user', 'Add')], {
        tools: [{
          name: 'sum',
          description: 'Add numbers',
          parameters: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } } },
        }],
      });

      expect(result.toolCalls).toEqual([{ id: 'call-1', name: 'sum', input: { a: 2, b: 3 } }]);
      const request = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
      const body = JSON.parse(request.body as string);
      expect(body.tools[0].function.name).toBe('sum');
      expect(body.tool_choice).toBe('auto');
    });

    it('should retry on rate limit errors (429)', async () => {
      provider = new OpenAiProvider({ ...config, providerMaxRetries: 2, providerMaxRetryDelayMs: 1 });
      let callCount = 0;
      global.fetch = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount < 3) {
          return new Response(JSON.stringify({ error: 'Rate limited' }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'Success!' } }],
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      await provider.chat([createMessage('user', 'Hello')]);
      expect(callCount).toBe(3); // Failed twice, succeeded on third attempt
    });

    it('should retry on server errors (503)', async () => {
      provider = new OpenAiProvider({ ...config, providerMaxRetries: 1, providerMaxRetryDelayMs: 1 });
      let callCount = 0;
      global.fetch = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount < 2) {
          return new Response(JSON.stringify({ error: 'Service unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'Recovered!' } }],
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      await provider.chat([createMessage('user', 'Hello')]);
      expect(callCount).toBe(2);
    });
  });

  describe('streamChat()', () => {
    it('should throw error when API key is missing', async () => {
      const noKeyProvider = new OpenAiProvider({ type: 'openai' } as any);
      await expect(noKeyProvider.streamChat(
        [createMessage('user', 'Hello')],
        () => {},
      )).rejects.toThrow('OpenAI API key is required');
    });

    it('should stream response chunks correctly', async () => {
      const mockStream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(
            'data: {"id":"1","choices":[{"delta":{"content":"H"}}]}\n' +
            'data: {"id":"2","choices":[{"delta":{"content":"i"}}]}\n' +
            'data: [DONE]\n'
          ));
          controller.close();
        },
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: mockStream,
      });

      const chunks: string[] = [];
      await provider.streamChat(
        [createMessage('user', 'Hello')],
        (chunk) => chunks.push(chunk),
      );

      expect(chunks.join('')).toBe('Hi');
    });

    it('should call onComplete with full content', async () => {
      const mockStream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(
            'data: {"choices":[{"delta":{"content":"Full"}}]}\n' +
            'data: {"choices":[{"delta":{"content":" response"}}]}\n' +
            'data: [DONE]\n'
          ));
          controller.close();
        },
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: mockStream,
      });

      let onCompleteCalled = false;
      await provider.streamChat(
        [createMessage('user', 'Hello')],
        () => {},
        (response) => {
          onCompleteCalled = true;
          expect(response?.content).toBe('Full response');
        },
      );

      expect(onCompleteCalled).toBe(true);
    });

    it('should assemble fragmented streaming tool calls', async () => {
      const mockStream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","function":{"name":"sum","arguments":"{\\"a\\":"}}]}}]}\n' +
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"2}"}}]}}]}\n' +
            'data: [DONE]\n',
          ));
          controller.close();
        },
      });
      global.fetch = vi.fn().mockResolvedValue(new Response(mockStream, { status: 200 }));
      let completed: any;

      await provider.streamChat(
        [createMessage('user', 'Use a tool')],
        () => {},
        response => { completed = response; },
        undefined,
        { tools: [{ name: 'sum', description: 'Add', parameters: { type: 'object' } }] },
      );

      expect(completed.toolCalls).toEqual([{ id: 'call-1', name: 'sum', input: { a: 2 } }]);
    });

    it('should handle API errors in streaming', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: () => Promise.resolve('{ "error": "Rate limit exceeded" }'),
      });

      let errorCaught: Error | null = null;
      await provider.streamChat(
        [createMessage('user', 'Hello')],
        () => {},
        undefined,
        (error) => { errorCaught = error; },
      );

      expect(errorCaught).not.toBeNull();
    });
  });
});

// ===================================================================
// LocalProvider Tests (OpenAI-compatible Ollama / llama.cpp)
// ===================================================================

describe('LocalProvider', () => {
  beforeEach(() => vi.clearAllMocks());

  it('accepts a local endpoint without an API key', () => {
    const provider = new LocalProvider({ type: 'local', baseUrl: 'http://router:8888' } as ProviderConfig);
    expect(provider.validateConfig()).toBe(true);
  });

  it('rejects malformed endpoint URLs', () => {
    const provider = new LocalProvider({ type: 'local', baseUrl: 'not a URL' } as ProviderConfig);
    expect(provider.validateConfig()).toBe(false);
  });

  it('normalizes the endpoint and uses the configured model', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      model: 'qwen-local',
      choices: [{ message: { role: 'assistant', content: 'Réponse locale' } }],
      usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const provider = new LocalProvider({
      type: 'local',
      baseUrl: 'http://router:8888/',
      apiKey: 'llama-cpp',
      model: 'qwen-local',
    } as ProviderConfig);

    const response = await provider.chat([createMessage('user', 'Bonjour')]);

    expect(global.fetch).toHaveBeenCalledWith(
      'http://router:8888/v1/chat/completions',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer llama-cpp' }),
      }),
    );
    const request = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
    expect(JSON.parse(request.body as string).model).toBe('qwen-local');
    expect(response.content).toBe('Réponse locale');
  });

  it('discovers OpenAI-compatible and Ollama model catalogues', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: 'qwen-35b' }],
      models: [{ name: 'llama3.2' }, { model: 'mistral' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const provider = new LocalProvider({ type: 'local', baseUrl: 'http://router:8888/v1' } as ProviderConfig);

    await expect(provider.getAvailableModels()).resolves.toEqual(['qwen-35b', 'llama3.2', 'mistral']);
    expect(global.fetch).toHaveBeenCalledWith(
      'http://router:8888/v1/models',
      expect.objectContaining({ headers: {} }),
    );
  });

  it('streams chunks from the local OpenAI-compatible endpoint', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"Local"}}]}\n' +
          'data: {"choices":[{"delta":{"content":" stream"}}]}\n' +
          'data: [DONE]\n',
        ));
        controller.close();
      },
    });
    global.fetch = vi.fn().mockResolvedValue(new Response(body, { status: 200 }));
    const provider = new LocalProvider({ type: 'local', baseUrl: 'http://router:8888' } as ProviderConfig);
    const chunks: string[] = [];

    await provider.streamChat([createMessage('user', 'Hello')], chunk => chunks.push(chunk));

    expect(chunks.join('')).toBe('Local stream');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://router:8888/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});

// ===================================================================
// GeminiProvider Tests
// ===================================================================

describe('GeminiProvider', () => {
  let provider: GeminiProvider;

  beforeEach(() => {
    vi.restoreAllMocks();
    provider = new GeminiProvider({ type: 'google' as any, apiKey: 'gemini-key', model: 'gemini-2.0-flash' });
  });

  it('normalizes text, usage, function calls, and tool schemas', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [
        { text: 'Je vérifie. ' },
        { functionCall: { name: 'weather', args: { city: 'Paris' } } },
      ] } }],
      usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 3, totalTokenCount: 7 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await provider.chat([createMessage('user', 'Météo ?')], {
      tools: [{ name: 'weather', description: 'Météo', parameters: { type: 'object' } }],
    });

    expect(result).toMatchObject({
      content: 'Je vérifie. ',
      usage: { promptTokens: 4, completionTokens: 3, totalTokens: 7 },
      toolCalls: [{ name: 'weather', input: { city: 'Paris' } }],
    });
    const [url, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toContain(':generateContent?key=gemini-key');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.tools[0].functionDeclarations[0].name).toBe('weather');
  });

  it('maps assistant tool calls and tool results to Gemini parts', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Terminé' }] } }],
    }), { status: 200 }));
    const messages: Message[] = [
      createMessage('user', 'Calcule'),
      { ...createMessage('assistant', ''), toolCalls: [{ id: 'c1', name: 'sum', input: { a: 1, b: 2 } }] },
      { ...createMessage('user', '3'), role: 'tool', name: 'sum', toolCallId: 'c1' },
    ];

    await provider.chat(messages);

    const body = JSON.parse(((global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit).body as string);
    expect(body.contents[1].parts[0].functionCall).toEqual({ name: 'sum', args: { a: 1, b: 2 } });
    expect(body.contents[2].parts[0].functionResponse.name).toBe('sum');
  });

  it('streams SSE records and reports tool calls', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"candidates":[{"content":{"parts":[{"text":"Bon"}]}}]}\n\n'));
        controller.enqueue(new TextEncoder().encode('data: {"candidates":[{"content":{"parts":[{"text":"jour"},{"functionCall":{"name":"clock","args":{}}}]}}]}\n\n'));
        controller.close();
      },
    });
    global.fetch = vi.fn().mockResolvedValue(new Response(stream, { status: 200 }));
    const chunks: string[] = [];
    let completed: any;

    await provider.streamChat(
      [createMessage('user', 'Heure ?')],
      chunk => { if (chunk) chunks.push(chunk); },
      response => { completed = response; },
    );

    expect(chunks.join('')).toBe('Bonjour');
    expect(completed.toolCalls[0]).toMatchObject({ name: 'clock', input: {} });
  });

  it('requires an API key', async () => {
    const noKey = new GeminiProvider({ type: 'google' as any });
    await expect(noKey.chat([])).rejects.toThrow('Gemini API key is required');
  });
});

// ===================================================================
// AnthropicProvider Tests (unit tests with mocked fetch)
// ===================================================================

describe('AnthropicProvider', () => {
  let provider: AnthropicProvider;
  const config: ProviderConfig = { type: 'anthropic' as any, apiKey: 'sk-ant-test-key' };

  beforeEach(() => {
    provider = new AnthropicProvider(config);
    vi.clearAllMocks();
  });

  describe('validateConfig()', () => {
    it('should return true when apiKey is present', () => {
      expect(provider.validateConfig()).toBe(true);
    });

    it('should return false when apiKey is missing', () => {
      const noKeyProvider = new AnthropicProvider({ type: 'anthropic' } as any);
      expect(noKeyProvider.validateConfig()).toBe(false);
    });
  });

  describe('chat()', () => {
    it('should throw error when API key is missing', async () => {
      const noKeyProvider = new AnthropicProvider({ type: 'anthropic' } as any);
      await expect(noKeyProvider.chat([createMessage('user', 'Hello')])).rejects.toThrow(
        'Anthropic API key is required',
      );
    });

    it('should call the correct API endpoint with proper headers', async () => {
      const mockResponse = {
        id: 'msg_123',
        type: 'message',
        model: 'claude-3-haiku-20240307',
        content: [{ type: 'text', text: 'Hello from Claude!' }],
        usage: { input_tokens: 5, output_tokens: 6 },
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      });

      const result = await provider.chat([createMessage('user', 'Hello')]);

      expect(global.fetch).toHaveBeenCalledWith(
        `${AnthropicProvider.DEFAULT_BASE_URL}/v1/messages`,
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'x-api-key': 'sk-ant-test-key',
            'anthropic-version': AnthropicProvider.API_VERSION,
          }),
        }),
      );

      expect(result.content).toBe('Hello from Claude!');
    });

    it('should send Anthropic tools and parse tool_use blocks', async () => {
      global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
        model: 'claude-test',
        content: [{ type: 'tool_use', id: 'tool-1', name: 'weather', input: { city: 'Paris' } }],
        usage: { input_tokens: 5, output_tokens: 3 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

      const result = await provider.chat([createMessage('user', 'Weather?')], {
        tools: [{ name: 'weather', description: 'Get weather', parameters: { type: 'object' } }],
      });

      expect(result.toolCalls).toEqual([{ id: 'tool-1', name: 'weather', input: { city: 'Paris' } }]);
      const request = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
      expect(JSON.parse(request.body as string).tools[0]).toMatchObject({
        name: 'weather',
        input_schema: { type: 'object' },
      });
    });

    it('should handle API errors', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: () => Promise.resolve('{ "type": "error", "message": "Invalid request" }'),
      });

      await expect(provider.chat([createMessage('user', 'Hello')])).rejects.toThrow(
        /Anthropic API error \(401\)/,
      );
    });

    it('should handle empty response content', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ content: [] }),
      });

      await expect(provider.chat([createMessage('user', 'Hello')])).rejects.toThrow(
        /No text or tool content in Anthropic response/,
      );
    });

    it('should include system prompt when provided', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          content: [{ type: 'text', text: 'Test' }],
        }),
      });

      await provider.chat([createMessage('user', 'Hello')], { systemPrompt: 'You are a helpful assistant.' });

      const callArgs = (global.fetch as any).mock.calls[0];
      const body = JSON.parse(callArgs[1].body);
      expect(body.system).toBe('You are a helpful assistant.');
    });
  });

  describe('streamChat()', () => {
    it('should throw error when API key is missing', async () => {
      const noKeyProvider = new AnthropicProvider({ type: 'anthropic' } as any);
      await expect(noKeyProvider.streamChat(
        [createMessage('user', 'Hello')],
        () => {},
      )).rejects.toThrow('Anthropic API key is required');
    });

    it('should stream response chunks correctly', async () => {
      const mockStream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(
            'event: message_start\ndata: {"type":"message_start"}\n' +
            'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}\n' +
            'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":" World"}}\n' +
            'event: message_stop\n'
          ));
          controller.close();
        },
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: mockStream,
      });

      const chunks: string[] = [];
      await provider.streamChat(
        [createMessage('user', 'Hello')],
        (chunk) => { if (chunk) chunks.push(chunk); },
      );

      expect(chunks.join('')).toBe('Hello World');
    });

    it('should assemble streaming tool_use input', async () => {
      const mockStream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(
            'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"tool-1","name":"weather","input":{}}}\n' +
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\":"}}\n' +
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\\"Paris\\"}"}}\n' +
            'event: message_stop\ndata: {"type":"message_stop"}\n',
          ));
          controller.close();
        },
      });
      global.fetch = vi.fn().mockResolvedValue(new Response(mockStream, { status: 200 }));
      let completed: any;

      await provider.streamChat(
        [createMessage('user', 'Weather?')],
        () => {},
        response => { completed = response; },
        undefined,
        { tools: [{ name: 'weather', description: 'Weather', parameters: { type: 'object' } }] },
      );

      expect(completed.toolCalls).toEqual([{ id: 'tool-1', name: 'weather', input: { city: 'Paris' } }]);
    });

    it('should call onComplete with full content and usage', async () => {
      const mockStream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(
            'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":10}}}\n' +
            'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Test"}}\n' +
            'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":4}}\n' +
            'event: message_stop\n'
          ));
          controller.close();
        },
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: mockStream,
      });

      let onCompleteCalled = false;
      await provider.streamChat(
        [createMessage('user', 'Hello')],
        () => {},
        (response) => {
          onCompleteCalled = true;
          expect(response?.content).toBe('Test');
          expect(response?.usage?.promptTokens).toBe(10);
          expect(response?.usage?.completionTokens).toBe(4);
        },
      );

      expect(onCompleteCalled).toBe(true);
    });
  });
});

describe('BedrockProvider', () => {
  it('signs Converse requests and parses tool calls', async () => {
    const provider = new BedrockProvider({
      type: 'bedrock' as any,
      accessKeyId: 'AKIDEXAMPLE',
      secretAccessKey: 'secret',
      sessionToken: 'token',
      region: 'eu-west-1',
      model: 'anthropic.claude-3-haiku-20240307-v1:0',
    });
    global.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      output: { message: { content: [
        { text: 'Je vérifie.' },
        { toolUse: { toolUseId: 'call-1', name: 'weather', input: { city: 'Paris' } } },
      ] } },
      usage: { inputTokens: 8, outputTokens: 4, totalTokens: 12 },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const response = await provider.chat([createMessage('user', 'Météo ?')], {
      tools: [{ name: 'weather', description: 'Météo', parameters: { type: 'object' } }],
    });

    expect(response.content).toBe('Je vérifie.');
    expect(response.toolCalls).toEqual([{ id: 'call-1', name: 'weather', input: { city: 'Paris' } }]);
    expect(response.usage?.totalTokens).toBe(12);
    const [url, request] = vi.mocked(global.fetch).mock.calls[0];
    expect(String(url)).toContain('bedrock-runtime.eu-west-1.amazonaws.com/model/anthropic.claude-3-haiku-20240307-v1%3A0/converse');
    expect(new Headers(request?.headers).get('authorization')).toContain('Credential=AKIDEXAMPLE/');
    expect(new Headers(request?.headers).get('x-amz-security-token')).toBe('token');
    const body = JSON.parse(String(request?.body));
    expect(body.toolConfig.tools[0].toolSpec.name).toBe('weather');
  });

  it('requires AWS credentials', async () => {
    const oldAccessKey = process.env.AWS_ACCESS_KEY_ID;
    const oldSecret = process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    try {
      const provider = new BedrockProvider({ type: 'bedrock' as any });
      expect(provider.validateConfig()).toBe(false);
      await expect(provider.chat([createMessage('user', 'Hello')])).rejects.toThrow('credentials');
    } finally {
      if (oldAccessKey) process.env.AWS_ACCESS_KEY_ID = oldAccessKey;
      if (oldSecret) process.env.AWS_SECRET_ACCESS_KEY = oldSecret;
    }
  });
});

// ===================================================================
// Integration: Provider usage pattern tests
// ===================================================================

describe('Provider Usage Patterns', () => {
  it('MockProvider should work in a typical chat flow (non-streaming)', async () => {
    const provider = new MockProvider({ type: 'mock' as any }, ['Hi there!']);
    const messages = [
      createMessage('user', 'Hello'),
    ];

    const response = await provider.chat(messages);
    expect(response.content).toBe('Hi there!');
  });

  it('MockProvider should work in a typical chat flow (streaming)', async () => {
    const provider = new MockProvider({ type: 'mock' as any }, ['Streaming works!']);
    const messages = [createMessage('user', 'Hello')];

    let streamedContent = '';
    await provider.streamChat(
      messages,
      (chunk) => { streamedContent += chunk; },
    );

    expect(streamedContent).toBe('Streaming works!');
  });

  it('should handle multi-turn conversation with MockProvider', async () => {
    const provider = new MockProvider({ type: 'mock' as any }, [
      'Hello! How can I help you?',
      "I'm glad to hear that!",
      'You are welcome!',
    ]);

    // Turn 1
    let response = await provider.chat([createMessage('user', 'Hi')]);
    expect(response.content).toBe('Hello! How can I help you?');

    // Simulate adding assistant response and user follow-up
    const messages = [
      createMessage('user', 'Hi'),
      { ...response, role: 'assistant' } as Message,
      createMessage('user', "That's great"),
    ];

    response = await provider.chat(messages);
    expect(response.content).toBe("I'm glad to hear that!");
  });
});
