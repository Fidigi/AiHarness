import { afterEach, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { AsyncResource } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { ExtensionRegistry, type ExtensionAPI } from './extension-registry.js';
import { withExtensionProviderTransport, copyProviderHeaders, interceptProviderHeaders } from './provider-transport-hooks.js';
import { fetchProviderResponse, acquireProviderWebSocket, createProviderNetworkScope, closeProviderNetworkDispatchers } from '../providers/provider-network.js';
import { resolveAgentProviderNetworkSettings } from '../config/agent-settings.js';
import { CredentialRedactor } from '../providers/credentials.js';
import { OpenAiProvider, OpenAiResponsesProvider } from '../providers/index.js';
import { createAgentSession } from '../sdk/agent-session.js';

const registries: ExtensionRegistry[] = [], servers: Server[] = [], sockets = new Set<import('node:stream').Duplex>();
afterEach(async () => {
  await Promise.all(registries.splice(0).map(registry => registry.unloadAll()));
  for (const socket of sockets) socket.destroy(); sockets.clear();
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); })));
});
async function fixture(responseBody = 'rotated-private-token') {
  const received: Array<{ headers: import('node:http').IncomingHttpHeaders; body: string }> = [];
  const server = createServer(async (request, response) => {
    let body = ''; for await (const chunk of request) body += chunk;
    received.push({ headers: request.headers, body }); response.end(responseBody);
  });
  servers.push(server); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/model`;
  const registry = new ExtensionRegistry(); registries.push(registry);
  let api!: ExtensionAPI; await registry.load('wire', value => { api = value; });
  const owner = new AbortController(), redactor = new CredentialRedactor(), authorize = vi.fn(() => true);
  const options = { registry, scope: { sessionId: 'native-session', cwd: process.cwd(), provider: 'synthetic', model: 'model' }, signal: owner.signal, authorize, current() {}, enroll: (value: string) => redactor.add(value) };
  const policy = resolveAgentProviderNetworkSettings({ retry: { provider: { maxRetries: 2, timeoutMs: 1000 } } });
  const request = (network = policy) => fetchProviderResponse(url, { method: 'POST', headers: { Authorization: 'Bearer original-private-token', 'x-remove': 'discard' }, body: '{"model":"model"}', signal: owner.signal }, network);
  return { received, registry, api, owner, redactor, authorize, options, request, url };
}

it('lets privileged Node read and replace actual authentication before loopback transmission, without public secret output', async () => {
  const f = await fixture(), order: string[] = [];
  f.api.before('before:provider:headers', event => {
    order.push('first'); expect(event.transport).toBe('http'); expect(event.sessionId).toBe('native-session');
    expect(event.headers.authorization).toBe('Bearer original-private-token');
    expect(Object.isFrozen(event)).toBe(true); expect(Object.isFrozen(event.headers)).toBe(true);
    return { headers: { ...event.headers, authorization: 'Bearer rotated-private-token', 'x-remove': null, 'x-native': 'owned' } };
  });
  f.api.before('before:provider:headers', event => { order.push('second'); expect(event.headers.authorization).toBe('Bearer rotated-private-token'); expect(event.headers).not.toHaveProperty('x-remove'); expect(f.redactor.redact('rotated-private-token')).toBe('[REDACTED]'); });
  const response = await withExtensionProviderTransport(f.options, f.request);
  expect(order).toEqual(['first', 'second']); expect(f.authorize).toHaveBeenCalledTimes(2);
  expect(f.received).toHaveLength(1); expect(f.received[0].headers.authorization).toBe('Bearer rotated-private-token');
  expect(f.received[0].headers['x-native']).toBe('owned'); expect(f.received[0].headers).not.toHaveProperty('x-remove');
  expect(f.received[0].body).toBe('{"model":"model"}');
  expect(f.redactor.redact(await response.text())).toBe('[REDACTED]');
  expect(f.redactor.redact('original-private-token rotated-private-token')).toBe('[REDACTED] [REDACTED]');
});

it('couples the actual SDK/runtime native provider boundary and redacts newly transmitted credentials before events and persistence', async () => {
  const body = 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'rotated-private-token' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) + '\n\ndata: [DONE]\n\n';
  const observed: unknown[] = [];
  const f = await fixture(body), config = { type: 'openai', model: 'gpt-4o', apiKey: 'original-private-token', baseUrl: f.url, transport: 'sse' as const };
  f.api.before('before:provider:headers', event => {
    observed.push({ provider: event.provider, model: event.model, transport: event.transport });
    expect(event.provider).toBe('openai'); expect(event.model).toBe('gpt-4o'); expect(event.transport).toBe('http');
    expect(event.headers.authorization).toBe('Bearer original-private-token');
    return { headers: { ...event.headers, authorization: 'Bearer rotated-private-token' } };
  });
  const provider = new OpenAiProvider(config), events: unknown[] = [];
  const sdk = await createAgentSession({ cwd: process.cwd(), provider: { kind: 'instance', name: 'openai', provider }, extensionRegistry: f.registry,
    auth: { redactor: f.redactor, secrets: ['original-private-token'] }, isProjectTrusted: () => true, runDefaults: { allowedTools: [], maxRetries: 0 } });
  sdk.subscribe(event => { events.push(event); });
  try {
    const result = await sdk.promptAndWait('ordinary native model input');
    expect(result.phase, f.redactor.redact(JSON.stringify({ result, received: f.received, events, observed }))).toBe('completed');
    expect(f.received).toHaveLength(1); expect(f.received[0].headers.authorization).toBe('Bearer rotated-private-token');
    expect(JSON.parse(f.received[0].body)).toMatchObject({ model: 'gpt-4o', stream: true });
    expect(config.apiKey).toBe('original-private-token'); expect(sdk.messages().at(-1)?.content).toBe('[REDACTED]');
    expect(JSON.stringify([sdk.messages(), sdk.exportSession(), events])).not.toMatch(/original-private-token|rotated-private-token/);
  } finally { await sdk.dispose(); }
});

it('transmits actual WebSocket upgrade authentication and keys cached connections by effective headers', async () => {
  const f = await fixture(), server = servers.at(-1)!;
  server.on('upgrade', (request, socket) => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    f.received.push({ headers: request.headers, body: 'upgrade' });
    const accept = createHash('sha1').update(String(request.headers['sec-websocket-key']) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    socket.on('data', () => socket.end(Buffer.from([0x88, 0])));
  });
  let token = 'first-private';
  f.api.before('before:provider:headers', event => {
    expect(event.transport).toBe('websocket'); expect(event.headers.authorization).toBe('Bearer original-private-token');
    return { headers: { ...event.headers, authorization: 'Bearer ' + token } };
  });
  const scope = createProviderNetworkScope(), policy = resolveAgentProviderNetworkSettings({ websocketConnectTimeoutMs: 1000 });
  const acquire = () => acquireProviderWebSocket(`ws://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/model`,
    { Authorization: 'Bearer original-private-token' }, policy, { cacheKey: 'owned-session', scope, signal: f.owner.signal });
  try {
    const first = await withExtensionProviderTransport(f.options, acquire); first.release({ keep: true });
    const reused = await withExtensionProviderTransport(f.options, acquire); expect(reused.reused).toBe(true); reused.release({ keep: true });
    token = 'second-private';
    const changed = await withExtensionProviderTransport(f.options, acquire); expect(changed.reused).toBe(false); changed.release();
    expect(f.received.map(row => row.headers.authorization)).toEqual(['Bearer first-private', 'Bearer second-private']);
    expect(f.redactor.redact('first-private second-private')).toBe('[REDACTED] [REDACTED]');
  } finally { await closeProviderNetworkDispatchers(scope, { permanent: true }); }
});

it('rechecks the captured admission after extensible cached-socket reads and before a new constructor', async () => {
  const f = await fixture(), dispose = f.api.before('before:provider:headers', () => undefined);
  const target = new EventTarget(), scope = createProviderNetworkScope(); let retire = false;
  const socket = { get readyState() { if (retire) dispose(); return 1; }, send() {},
    close() { target.dispatchEvent(new Event('close')); },
    addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target) };
  const factory = vi.fn(() => { queueMicrotask(() => target.dispatchEvent(new Event('open'))); return socket; });
  const acquire = () => acquireProviderWebSocket('ws://127.0.0.1/native', {}, resolveAgentProviderNetworkSettings({}), { cacheKey: 'cached-read', scope, factory });
  try {
    const first = await withExtensionProviderTransport(f.options, acquire); first.release({ keep: true }); retire = true;
    await expect(withExtensionProviderTransport(f.options, acquire)).rejects.toMatchObject({ name: 'AbortError' });
    expect(factory).toHaveBeenCalledTimes(1);
  } finally { await closeProviderNetworkDispatchers(scope, { permanent: true }); }
});

it('does not turn a native Responses header refusal into an automatic WebSocket-to-SSE fallback', async () => {
  const f = await fixture(), handler = vi.fn(() => { throw new Error('original-private-token'); });
  f.api.before('before:provider:headers', handler);
  const provider = new OpenAiResponsesProvider({ type: 'openai', model: 'gpt-5', baseUrl: f.url, apiKey: 'original-private-token', transport: 'auto' });
  await expect(withExtensionProviderTransport(f.options, () => provider.chat([{ role: 'user', content: 'native request' }], { model: 'gpt-5', sessionId: 'wire-refusal', signal: f.owner.signal })))
    .rejects.toThrow('Extension provider transport failed.');
  expect(handler).toHaveBeenCalledTimes(1); expect(f.received).toEqual([]);
});

it('captures registration before authorization and withdraws an ignored callback before any physical send', async () => {
  const f = await fixture(); let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
  const handler = vi.fn(() => undefined), unsubscribe = f.api.before('before:provider:headers', handler);
  const options = { ...f.options, authorize: async () => { enter(); await held; return true; } };
  const pending = withExtensionProviderTransport(options, f.request);
  await entered; unsubscribe(); release(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(handler).not.toHaveBeenCalled(); expect(f.received).toEqual([]);
  let started!: () => void; const active = new Promise<void>(resolve => { started = resolve; });
  f.api.before('before:provider:headers', async () => { started(); await new Promise(() => {}); });
  const ignored = withExtensionProviderTransport(f.options, f.request); await active; f.owner.abort();
  await expect(ignored).rejects.toMatchObject({ name: 'AbortError' }); expect(f.received).toEqual([]);
});

it('rechecks fresh authorization and rejects private errors, getters, conflicting names and target patches without fallback', async () => {
  const f = await fixture(); let allowed = true;
  const remove = f.api.before('before:provider:headers', () => { allowed = false; });
  await expect(withExtensionProviderTransport({ ...f.options, authorize: () => allowed }, f.request)).rejects.toThrow('Extension provider transport failed.');
  expect(f.received).toEqual([]); remove();
  const bad: unknown[] = [
    { headers: { authorization: null, Authorization: 'new' } },
    { headers: { 'x-bad': 'line\r\ninjection' } },
    { headers: { 'x-bad': 'private-🚀' } },
    { cwd: '/foreign' },
    { get headers() { throw new Error('private-accessor'); } },
  ];
  for (const result of bad) {
    const dispose = f.api.before('before:provider:headers', () => result as never);
    await expect(withExtensionProviderTransport(f.options, f.request)).rejects.toThrow('Extension provider transport failed.');
    expect(f.received).toEqual([]); dispose();
  }
  f.api.before('before:provider:headers', event => { throw new Error(event.headers.authorization); });
  await expect(withExtensionProviderTransport(f.options, f.request)).rejects.toThrow('Extension provider transport failed.');
  expect(f.received).toEqual([]);
});

it('keeps the native request deadline while a header callback ignores cancellation, without retry or emission', async () => {
  const f = await fixture(), handler = vi.fn(async () => { await new Promise(() => {}); });
  f.api.before('before:provider:headers', handler);
  const policy = resolveAgentProviderNetworkSettings({ retry: { provider: { timeoutMs: 25, maxRetries: 2 } } });
  await expect(withExtensionProviderTransport(f.options, () => f.request(policy))).rejects.toThrow('Extension provider transport failed.');
  expect(handler).toHaveBeenCalledTimes(1); expect(f.received).toEqual([]);
});

it('does not execute hooks or authorization from construction or an unbound native request, and retires retained dispatch', async () => {
  const f = await fixture(), calls = vi.fn(); f.api.before('before:provider:headers', calls);
  expect(f.authorize).not.toHaveBeenCalled(); expect(calls).not.toHaveBeenCalled();
  await f.request(); expect(calls).not.toHaveBeenCalled(); expect(f.authorize).not.toHaveBeenCalled();
  let retained!: () => Promise<unknown>;
  await withExtensionProviderTransport(f.options, async () => {
    retained = AsyncResource.bind(() => interceptProviderHeaders({ authorization: 'Bearer late' }, 'http', f.owner.signal));
  });
  await expect(retained()).rejects.toMatchObject({ name: 'AbortError' });
  expect(f.received).toHaveLength(1); expect(calls).not.toHaveBeenCalled();
  expect(copyProviderHeaders({ Authorization: 'Bearer owned' })).toEqual({ authorization: 'Bearer owned' });
});
