import { afterEach, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { AsyncResource } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { ExtensionRegistry, type ExtensionAPI } from './extension-registry.js';
import { withExtensionProviderTransport, copyProviderHeaders, interceptProviderHeaders, type ExtensionProviderHeadersEvent } from './provider-transport-hooks.js';
import { fetchProviderResponse, acquireProviderWebSocket, createProviderNetworkScope, closeProviderNetworkDispatchers } from '../providers/provider-network.js';
import { resolveAgentProviderNetworkSettings } from '../config/agent-settings.js';
import { CredentialRedactor } from '../providers/credentials.js';
import { OpenAiProvider, OpenAiResponsesProvider, AnthropicProvider, GeminiProvider } from '../providers/index.js';
import { createAgentSession } from '../sdk/agent-session.js';
import { SessionManager } from '../sessions/session-manager.js';

const registries: ExtensionRegistry[] = [], servers: Server[] = [], sockets = new Set<import('node:stream').Duplex>();
afterEach(async () => {
  await Promise.all(registries.splice(0).map(registry => registry.unloadAll()));
  for (const socket of sockets) socket.destroy(); sockets.clear();
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); })));
});
async function fixture(responseBody = 'rotated-private-token', statuses?: number[]) {
  const received: Array<{ headers: import('node:http').IncomingHttpHeaders; body: string }> = [];
  const server = createServer(async (request, response) => {
    let body = ''; for await (const chunk of request) body += chunk;
    received.push({ headers: request.headers, body }); response.setHeader('x-auth-token', 'response-private-token');
    if (statuses) {
      response.statusCode = statuses[received.length - 1] ?? 500;
      if (response.statusCode >= 400) response.setHeader('retry-after', '0');
    }
    response.end(responseBody);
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
  f.api.before('before:provider:request', event => {
    expect(event.stage).toBe('request'); expect(Object.isFrozen(event.payload.messages)).toBe(true);
    return { payload: { ...event.payload, temperature: 0.25, metadata: { native: 'PAYLOAD_SENT' } } };
  });
  f.api.before('before:provider:request', event => { expect(event.payload.temperature).toBe(0.25); });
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
    expect(JSON.parse(f.received[0].body)).toMatchObject({ model: 'gpt-4o', stream: true, temperature: 0.25, metadata: { native: 'PAYLOAD_SENT' } });
    expect(config.apiKey).toBe('original-private-token'); expect(sdk.messages().at(-1)?.content).toBe('[REDACTED]');
    expect(JSON.stringify([sdk.messages(), sdk.exportSession(), events])).not.toMatch(/original-private-token|rotated-private-token/);
  } finally { await sdk.dispose(); }
});

it('binds explicit direct native JSON chat to real payload/header/response effects without granting unbound calls',async()=>{
  const f=await fixture(JSON.stringify({choices:[{message:{content:'DIRECT_SUMMARY'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3}}));
  const manager=new SessionManager(),session=await manager.create({cwd:process.cwd()}),responses:number[]=[];
  const provider=new OpenAiProvider({type:'openai',model:'gpt-4o',apiKey:'original-private-token',baseUrl:f.url});
  f.api.before('before:provider:request',event=>({payload:{...event.payload,temperature:0.25}}));
  f.api.before('before:provider:headers',event=>{expect(event.sessionId).toBe(session.id);return{headers:{...event.headers,authorization:'Bearer rotated-private-token'}};});
  f.api.on('provider:transport:response',event=>{responses.push(event.status);});
  const options={sessionId:session.id,signal:f.owner.signal,tools:[],maxTokens:128};
  expect((await f.registry.chat(provider,[{id:'summary',role:'user',content:'Summarize',timestamp:new Date()}],options,undefined,{sessionManager:manager,authorize:f.authorize,enroll:value=>f.redactor.add(value)})).content).toBe('DIRECT_SUMMARY');
  expect(f.received[0].headers.authorization).toBe('Bearer rotated-private-token');expect(JSON.parse(f.received[0].body)).toMatchObject({temperature:0.25,max_tokens:128,stream:false});expect(responses).toEqual([200]);expect(f.redactor.redact('rotated-private-token')).toBe('[REDACTED]');
  await f.registry.chat(provider,[],options);expect(f.received[1].headers.authorization).toBe('Bearer original-private-token');expect(responses).toEqual([200]);
  await expect(f.registry.chat(provider,[],{...options,sessionId:'missing'},undefined,{sessionManager:manager,authorize:f.authorize})).rejects.toBeDefined();expect(f.received).toHaveLength(2);
});

it('keeps explicit direct virtual routing bound to the actual physical model and transport scope',async()=>{
  const f=await fixture('data: '+JSON.stringify({choices:[{delta:{content:'ROUTED_SUMMARY'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
  const manager=new SessionManager(),session=await manager.create({cwd:process.cwd()}),physical=new OpenAiProvider({type:'openai',model:'gpt-4o',apiKey:'original-private-token',baseUrl:f.url,transport:'sse'});
  await f.registry.load('router',api=>{api.registerVirtualModel({provider:'router',id:'auto',route:()=>({provider:'openai',id:'gpt-4o'})});});
  f.api.before('before:provider:headers',event=>{expect(event).toMatchObject({sessionId:session.id,provider:'openai',model:'gpt-4o'});return{headers:{...event.headers,authorization:'Bearer rotated-private-token'}};});
  const response=await f.registry.chat(f.registry.getVirtualProvider('router')!,[],{model:'auto',sessionId:session.id,signal:f.owner.signal},name=>name==='openai'?physical:undefined,{sessionManager:manager,authorize:()=>true});
  expect(response.content).toBe('ROUTED_SUMMARY');expect(f.received).toHaveLength(1);expect(f.received[0].headers.authorization).toBe('Bearer rotated-private-token');expect(JSON.parse(f.received[0].body).model).toBe('gpt-4o');
});

it('refuses request target/resource changes and executable patches before native physical emission', async () => {
  const f = await fixture(), provider = new OpenAiProvider({ type: 'openai', model: 'gpt-4o', apiKey: 'original-private-token', baseUrl: f.url });
  const changes = [{ model: 'foreign' }, { stream: true }, { max_tokens: 999999 }, { n: 2 }];
  for (const change of changes) {
    const dispose = f.api.before('before:provider:request', event => ({ payload: { ...event.payload, ...change } }));
    await expect(withExtensionProviderTransport(f.options, () => provider.chat([{ role: 'user', content: 'ordinary' }], { model: 'gpt-4o', signal: f.owner.signal })))
      .rejects.toThrow('Extension provider transport failed.');
    expect(f.received).toEqual([]); dispose();
  }
  const dispose = f.api.before('before:provider:request', () => ({ get payload() { throw new Error('private-error'); } }));
  await expect(withExtensionProviderTransport(f.options, () => provider.chat([{ role: 'user', content: 'ordinary' }], { model: 'gpt-4o' }))).rejects.toThrow('Extension provider transport failed.');
  expect(f.received).toEqual([]); dispose();
});

it('withdraws an ignored request transformer before authentication/network dispatch', async () => {
  const f = await fixture(), provider = new OpenAiProvider({ type: 'openai', model: 'gpt-4o', apiKey: 'original-private-token', baseUrl: f.url });
  let enter!: () => void; const entered = new Promise<void>(resolve => { enter = resolve; });
  const dispose = f.api.before('before:provider:request', async () => { enter(); await new Promise(() => {}); });
  const pending = withExtensionProviderTransport(f.options, () => provider.chat([{ role: 'user', content: 'ordinary' }], { model: 'gpt-4o' }));
  await entered; dispose(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' }); expect(f.received).toEqual([]);
});

it('observes every accepted HTTP status and retry-after before retry or final refusal', async () => {
  const f = await fixture('never published by the observer', [525, 429, 400]);
  const seen: unknown[] = [];
  f.api.on('provider:transport:response', event => {
    seen.push([event.status, event.headers['retry-after'], Object.isFrozen(event.headers), f.received.length]);
  });
  const response = await withExtensionProviderTransport(f.options, f.request);
  expect(response.status).toBe(400); await response.body?.cancel();
  expect(seen).toEqual([[525, '0', true, 1], [429, '0', true, 2], [400, '0', true, 3]]);
  expect(f.redactor.redact('response-private-token')).toBe('[REDACTED]');
});

it('observes actual response headers and vendor JSON before normalization without any header-transform registration', async () => {
  const raw = { choices: [{ delta: { content: 'response-private-token' }, finish_reason: 'stop' }], vendor: { opaque: 'RAW_VENDOR_FIELD' }, usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 } };
  const f = await fixture('data: ' + JSON.stringify(raw) + '\n\ndata: [DONE]\n\n'), seen: string[] = [];
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {});
  f.api.on('provider:transport:response', event => {
    expect(event.status).toBe(200); expect(event.headers['x-auth-token']).toBe('response-private-token'); expect(Object.isFrozen(event.headers)).toBe(true); seen.push('response');
  });
  f.api.on('provider:transport:event', event => {
    expect(event.api).toBe('openai-completions'); expect(event.transport).toBe('http');
    const value = event.data as typeof raw; expect(value.vendor.opaque).toBe('RAW_VENDOR_FIELD'); expect(Object.isFrozen(value.vendor)).toBe(true);
    expect(Reflect.set(value.choices[0].delta, 'content', 'FOREIGN_NORMALIZATION')).toBe(false); seen.push('event');
    throw new Error('response-private-token');
  });
  const sdk = await createAgentSession({ cwd: process.cwd(), provider: { kind: 'instance', name: 'openai', provider: new OpenAiProvider({ type: 'openai', model: 'gpt-4o', apiKey: 'original-private-token', baseUrl: f.url, transport: 'sse' }) },
    extensionRegistry: f.registry, auth: { redactor: f.redactor }, isProjectTrusted: () => true, runDefaults: { allowedTools: [], maxRetries: 0 } });
  try {
    expect((await sdk.promptAndWait('observe native provider')).phase).toBe('completed'); expect(seen).toEqual(['response', 'event']);
    expect(sdk.messages().at(-1)?.content).toBe('[REDACTED]'); expect(f.received[0].headers.authorization).toBe('Bearer original-private-token');
    expect(diagnostic.mock.calls).toEqual([['[EventEmitter] listener failed.']]);
  } finally { diagnostic.mockRestore(); await sdk.dispose(); }
});

it.each([
  { api: 'anthropic-messages', type: 'anthropic', model: 'claude-test', create: (config: import('../types/index.js').ProviderConfig) => new AnthropicProvider(config), events: [
    { type: 'message_start', message: { id: 'message', role: 'assistant', model: 'claude-test', content: [], usage: { input_tokens: 1, output_tokens: 0 } }, vendorField: 'RAW_NATIVE' },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'WIRE_VENDOR' } },
    { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' },
  ] },
  { api: 'google-generative-ai', type: 'gemini', model: 'gemini-test', create: (config: import('../types/index.js').ProviderConfig) => new GeminiProvider(config), events: [
    { candidates: [{ content: { role: 'model', parts: [{ text: 'WIRE_VENDOR' }] }, finishReason: 'STOP' }], vendorField: 'RAW_NATIVE' },
  ] },
  { api: 'openai-responses', type: 'openai', model: 'gpt-test', create: (config: import('../types/index.js').ProviderConfig) => new OpenAiResponsesProvider(config), events: [
    { type: 'response.created', response: { id: 'response' }, vendorField: 'RAW_NATIVE' },
    { type: 'response.output_text.delta', delta: 'WIRE_VENDOR' }, { type: 'response.completed', response: { id: 'response', model: 'gpt-test', usage: { input_tokens: 1, output_tokens: 1 } } },
  ] },
])('observes decoded native $api data before normalization through actual loopback SSE', async row => {
  const f = await fixture(row.events.map(value => 'data: ' + JSON.stringify(value) + '\n\n').join('')), seen: unknown[] = [];
  f.api.before('before:provider:request', event => ({ payload: row.api === 'google-generative-ai'
    ? { ...event.payload, generationConfig: { ...event.payload.generationConfig as Record<string,unknown>, temperature: 0.25 } }
    : { ...event.payload, metadata: row.api === 'anthropic-messages' ? { user_id: 'native-wire' } : { nativeWire: 'SSE_BODY' } } }));
  f.api.on('provider:transport:event', event => { expect(event.api).toBe(row.api); seen.push(event.data); });
  const provider = row.create({ type: row.type, model: row.model, baseUrl: f.url, apiKey: 'original-private-token', transport: 'sse' });
  let response: import('../providers/index.js').ChatResponse | undefined;
  await withExtensionProviderTransport({ ...f.options, scope: { ...f.options.scope, provider: row.type, model: row.model } }, () => provider.streamChat([{ role: 'user', content: 'native input' }], () => {}, value => { response = value; }, error => { throw error; }, { model: row.model, signal: f.owner.signal }));
  expect(response?.content).toBe('WIRE_VENDOR'); expect(seen).toHaveLength(row.events.length); expect(seen[0]).toMatchObject({ vendorField: 'RAW_NATIVE' });
  expect(f.received).toHaveLength(1); expect(JSON.parse(f.received[0].body)).toMatchObject(row.api === 'google-generative-ai' ? { generationConfig: { temperature: 0.25 } }
    : { metadata: row.api === 'anthropic-messages' ? { user_id: 'native-wire' } : { nativeWire: 'SSE_BODY' } });
});

it('withdraws an ignored response observer without cancelling accepted physical bytes', async () => {
  const f = await fixture(); let entered!: () => void;
  const active = new Promise<void>(resolve => { entered = resolve; });
  const dispose = f.api.on('provider:transport:response', async () => { entered(); await new Promise(() => {}); });
  const pending = withExtensionProviderTransport(f.options, f.request); await active; dispose();
  const response = await pending; expect(await response.text()).toBe('rotated-private-token'); expect(f.received).toHaveLength(1);
  const next = f.registry.captureProviderHeadersAdmission(); dispose(); expect(next.signal.aborted).toBe(false);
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

it('retires local transport admission without withdrawing a pending peer request', async () => {
  const f = await fixture();
  const local = f.options.scope.cwd;
  const projectHeaders = vi.fn((event: ExtensionProviderHeadersEvent) => ({ headers: { ...event.headers, 'x-project': 'local' } }));
  const projectResponse = vi.fn();
  await f.registry.load('local-wire', api => {
    api.before('before:provider:headers', projectHeaders);
    api.on('provider:transport:response', projectResponse);
  },
    { cwd: local, project: true, isTrusted: () => true });
  f.api.before('before:provider:headers', event => ({ headers: { ...event.headers, 'x-global': 'both' } }));
  let entered!: () => void, release!: () => void, calls = 0;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  const authorize = async () => { if (++calls === 2) entered(); await gate; return true; };
  const start = (cwd: string) => withExtensionProviderTransport({ ...f.options, scope: { ...f.options.scope, cwd }, authorize }, f.request);
  const pending = start(local).catch(error => error);
  const peer = start('/peer-workspace').catch(error => error);
  try {
    await ready;
    await f.registry.unload('local-wire');
    release();
    expect(await pending).toMatchObject({name:'AbortError'});
    expect(await peer).toBeInstanceOf(Response);
    expect(projectHeaders).not.toHaveBeenCalled();
    expect(projectResponse).not.toHaveBeenCalled();
    expect(f.received.map(({headers}) => [headers['x-global'],headers['x-project']])).toEqual([['both',undefined]]);
  } finally { release(); }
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
