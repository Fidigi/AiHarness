import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { estimateCanonicalProviderRequest } from '../../dist/agent/provider-request-estimate.js';
import { FireworksProvider, OpenCodeProvider, OpenAiMixedProvider, OpenAiResponsesProvider, AzureProvider, SessionManager, JsonlSessionStore, ExtensionRegistry, streamProviderTurn, type AiProvider, type ChatResponse, type ChatToolDefinition, type ResponsesChatOptions, type Message } from '../../dist/index.js';
const model = 'gpt-5.4', owner = 'native-response-history', roots: string[] = [];
const echo: ChatToolDefinition = { name: 'echo', description: 'Echo', parameters: { type: 'object', properties: { x: { type: 'number' } }, required: ['x'] } };
const added: NonNullable<ResponsesChatOptions['tools']>[number] = { name: 'added', description: 'Grammar addition', parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] }, constrainedSampling: { type: 'grammar', variants: { openai_regex: '[a-z]+' } } };
const functionDeclaration = { type: 'function', name: 'echo', description: 'Echo', parameters: echo.parameters, strict: false }, grammarDeclaration = { type: 'custom', name: 'added', description: 'Grammar addition', format: { type: 'grammar', syntax: 'regex', definition: '[a-z]+' } };
const config = (selected = model) => ({ type: owner, model: selected, apiKey: 'synthetic-response-history-key', baseUrl: 'https://responses.synthetic/v1', transport: 'sse' as const });
const messages = (manager: SessionManager, id: string): Message[] => manager.getEffectiveContext(id).flatMap(entry => entry.type === 'message' ? [{ ...entry, timestamp: new Date(entry.timestamp) } as Message] : []);
function reply(index: number, grammar = false) { const output = grammar ? [{ type: 'custom_tool_call', id: 'ctc_added', call_id: 'call_added', name: 'added', input: 'xyz', status: 'completed' }] : [{ type: 'reasoning', id: 'rs_' + index, summary: [], encrypted_content: 'private-history-opaque-' + index }, { type: 'message', id: 'msg_' + index, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'turn-' + index, annotations: [] }] }]; return new Response('data: ' + JSON.stringify({ type: 'response.completed', response: { id: 'resp_' + index, status: 'completed', output, usage: { input_tokens: 8, output_tokens: 2, total_tokens: 10 } } }) + '\n\n', { headers: { 'content-type': 'text/event-stream' } }); }
async function turn(manager: SessionManager, id: string, provider: AiProvider, tools: ChatToolDefinition[], registry = new ExtensionRegistry(), extra: Partial<Parameters<typeof streamProviderTurn>[0]> = {}) { return streamProviderTurn({ provider, providerName: owner, model, tools, messages: messages(manager, id), sessionManager: manager, sessionId: id, extensionRegistry: registry, systemPrompt: 'guard', maxTokens: 64, cacheWarming: 'off', ...extra }); }
async function append(manager: SessionManager, id: string, result: ChatResponse) { await manager.addMessage(id, { role: 'assistant', content: result.content, blocks: result.blocks, toolCalls: result.toolCalls, provider: result.provider, api: result.api, model: result.model, usage: { inputTokens: 8, outputTokens: 2, totalTokens: 10 } }); }
afterEach(async () => { vi.restoreAllMocks(); vi.unstubAllGlobals(); await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });
it.each([[OpenCodeProvider, 'kimi-k3.1-pro'], [FireworksProvider, 'accounts/fireworks/routers/kimi-k3-us'],
  [FireworksProvider, 'accounts/fireworks/routers/kimi-k3p1-pro-ultrafast'], [FireworksProvider, 'accounts/fireworks/routers/kimi-k3p1-pro-us']] as const)(
  'folds through the last non-additive boundary and anchors only current Kimi tools (%s, %s)', async (Adapter, model) => {
    const manager = new SessionManager(), { id } = await manager.create(), provider = new Adapter(config(model));
    const bodies: Array<Record<string, any>> = [];
    vi.stubGlobal('fetch', async (_target: unknown, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      const delta = bodies.length === 2 ? { tool_calls: [{ index: 0, id: 'tool', type: 'function', function: { name: 'added', arguments: '{}' } }] } : { content: 'ok' };
      const frame = { choices: [{ index: 0, delta, finish_reason: 'tool_calls' in delta ? 'tool_calls' : 'stop' }] };
      return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    });
    const next = async (tools: ChatToolDefinition[]) => {
      await manager.addMessage(id, { role: 'user', content: 'next' });
      await append(manager, id, await turn(manager, id, provider, tools, undefined, { model }));
      return bodies.at(-1)!;
    };
    const late = { ...echo, name: 'added' }, final = { ...echo, name: 'final' }, changed = { ...echo, description: 'Replacement' };
    const declaration = (tool: ChatToolDefinition) => ({ type: 'function', function: { ...tool, strict: false } });
    const update = (tool: ChatToolDefinition) => ({ role: 'system', tools: [declaration(tool)] });
    await next([]);
    const second = await next([late]); expect(second.tools).toBeUndefined(); expect(second.messages.at(-1)).toEqual(update(late));
    await manager.addMessage(id, { role: 'tool', name: 'added', toolCallId: 'tool', content: 'done' });
    const third = await next([late, echo]);
    expect(third.messages.slice(-5)).toMatchObject([update(late), { role: 'assistant', tool_calls: [{ id: 'tool' }] },
      { role: 'tool', tool_call_id: 'tool' }, { role: 'user' }, update(echo)]);
    for (const tools of [[echo], [echo, late], [changed, late]]) {
      const folded = await next(tools); expect(folded.tools).toEqual(tools.map(declaration));
      expect(folded.messages.some((item: any) => item.tools)).toBe(false);
    }
    const current = [changed, late, final], body = await next(current);
    expect(body.tools).toEqual([declaration(changed), declaration(late)]);
    expect(body.messages.filter((item: any) => item.tools)).toEqual([update(final)]);
    expect(JSON.stringify(body)).not.toContain('"name":"echo","description":"Echo"');
    await manager.addMessage(id, { role: 'user', content: 'budget' });
    const bare = estimateCanonicalProviderRequest(messages(manager, id), { systemPrompt: 'guard', tools: current }).estimatedTokens;
    await expect(turn(manager, id, provider, current, undefined, { model, contextBudget: { contextWindow: bare + 64, reserveTokens: 10 } })).rejects.toThrow('owned context budget');
    expect(bodies).toHaveLength(7);
    class DerivedZen extends OpenCodeProvider {}
    class DerivedFireworks extends FireworksProvider {}
    const Derived = Adapter === OpenCodeProvider ? DerivedZen : DerivedFireworks;
    for (const source of [new Derived(config(model)), new OpenCodeProvider(config('kimi-k3')), new FireworksProvider(config('accounts/fireworks/models/kimi-k3'))]) {
      await turn(manager, id, source, current, undefined, { model: source.getConfiguredModel() });
      expect(bodies.at(-1)!.tools).toEqual(current.map(declaration));
    }
  });

it.each([[false, model], [true, model], [true, 'gpt-6.2-sol']] as const)(
  'anchors post-hook additions, opaque/grammar replay and actual cold continuation (durable=%s, model=%s)', async (durable, selected) => {
  const inline = selected !== model, scoped = { model: selected };
  const root = durable ? await mkdtemp(path.join(os.tmpdir(), 'aih-r-tools-')) : undefined; if (root) roots.push(root); const store = root ? new JsonlSessionStore(root) : undefined;
  let manager = new SessionManager({ store }), provider = new OpenAiMixedProvider(config(selected)); const session = await manager.create(), initial = durable ? [echo] : [], current = [...initial, added], before = structuredClone(current), bodies: Array<Record<string, any>> = [];
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply(bodies.length, bodies.length === 2); }); await manager.addMessage(session.id, { role: 'user', content: 'first' }); await append(manager, session.id, await turn(manager, session.id, provider, initial, undefined, scoped));
  if (store) { manager = new SessionManager({ store }); await manager.loadFromStore(session.id); provider = new OpenAiMixedProvider(config(selected)); }
  await manager.addMessage(session.id, { role: 'user', content: 'next' }); const registry = new ExtensionRegistry(); await registry.load('added-tools', api => api.before('before:provider', data => ({ ...data, options: { ...data.options, tools: current } })));
  let result: ChatResponse; try { result = await turn(manager, session.id, provider, initial, registry, scoped); } finally { await registry.unloadAll(); }
  expect(bodies[1].tools).toEqual(initial.length && !inline ? [functionDeclaration] : undefined); expect(bodies[1].input.at(-1)).toEqual({ type: 'additional_tools', role: 'developer', tools: [grammarDeclaration] }); expect(JSON.stringify(bodies[1].input)).toContain('private-history-opaque-1');
  if (inline) expect(bodies[1].input.at(-2)).toEqual({ role: 'developer', content: incremental });
  expect(result.toolCalls).toEqual([{ id: 'call_added|ctc_added', name: 'added', input: { value: 'xyz' } }]); await append(manager, session.id, result); await manager.addMessage(session.id, { role: 'tool', content: 'grammar-result', toolCallId: 'call_added|ctc_added', name: 'added' }); await manager.addMessage(session.id, { role: 'user', content: 'third' }); await turn(manager, session.id, provider, current, undefined, scoped);
  if (inline) for (const body of bodies) { expect(body.tools).toBeUndefined(); expect(body.input[0]).toEqual({ type: 'additional_tools', role: 'developer', tools: [functionDeclaration] }); }
  const items = bodies[2].input, index = items.findIndex((item: Record<string, unknown>, index: number) => (!inline || index > 0) && item.type === 'additional_tools'); expect(items[index]).toEqual(bodies[1].input.at(-1)); expect(items[index + 1]).toMatchObject({ type: 'custom_tool_call', name: 'added', input: 'xyz', call_id: 'call_added', id: 'ctc_added' }); expect(items[index + 2]).toMatchObject({ type: 'custom_tool_call_output', call_id: 'call_added', output: 'grammar-result' });
  expect(items.filter((item: Record<string, unknown>) => item.type === 'additional_tools')).toHaveLength(inline ? 2 : 1); expect(manager.getSessionLoadout(session.id)?.tools).toEqual(current); expect(current).toEqual(before); expect(JSON.stringify(items)).not.toContain('tool_search_');
});
const incremental = 'This is an incremental tools update. Previously declared tools remain available unless explicitly marked unavailable. A tool declared again here is available again, and its latest definition replaces the earlier one.';
it.each([['remove', model], ['redefine', model]] as const)(
  'uses current flat declarations for any non-additive history (%s, %s)', async (mode, selected) => {
  const manager = new SessionManager(), session = await manager.create(), scoped = { model: selected }, provider = new OpenAiMixedProvider(config(selected)), bodies: Array<Record<string, any>> = []; vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply(bodies.length); });
  await manager.addMessage(session.id, { role: 'user', content: 'first' }); await append(manager, session.id, await turn(manager, session.id, provider, [echo], undefined, scoped)); await manager.addMessage(session.id, { role: 'user', content: 'next' }); const current = mode === 'remove' ? [] : [{ ...echo, description: 'Changed definition' }, added]; await append(manager, session.id, await turn(manager, session.id, provider, current, undefined, scoped));
  expect(bodies[1].tools).toEqual(mode === 'remove' ? undefined : [{ ...functionDeclaration, description: 'Changed definition' }, grammarDeclaration]); expect(bodies[1].input.some((item: Record<string, unknown>) => item.type === 'additional_tools')).toBe(false);
  await manager.addMessage(session.id, { role: 'user', content: 'later' }); await turn(manager, session.id, provider, [...current, { name: 'later', description: 'Later', parameters: { type: 'object' } }], undefined, scoped); expect(bodies[2].input.some((item: Record<string, unknown>) => item.type === 'additional_tools')).toBe(false);
});
it.each(['gpt-5.6-luna', 'gpt-6.2-sol'])('replays owned removals, additions, and inline same-name replacements on %s', async selected => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-r-transition-')); roots.push(root);
  const store = new JsonlSessionStore(root), scoped = { model: selected }, provider = new OpenAiMixedProvider(config(selected));
  const bodies: Record<string, any>[] = [], restored = { ...echo, description: 'Restored tool' };
  const changed: typeof added = { ...added, description: 'Replacement grammar', constrainedSampling: { type: 'grammar', variants: { openai_regex: '[0-9]+' } } };
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply(bodies.length); });
  let manager = new SessionManager({ store }); const { id } = await manager.create();
  for (const [index, tools] of [[echo], [], [added], [restored, changed]].entries()) {
    if (index === 2) { manager = new SessionManager({ store }); await manager.loadFromStore(id); }
    await manager.addMessage(id, { role: 'user', content: `user-${index}` });
    await append(manager, id, await turn(manager, id, provider, tools, undefined, scoped));
  }
  const decl = (...tools: unknown[]) => ({ type: 'additional_tools', role: 'developer', tools });
  const notice = (content: string) => ({ role: 'developer', content });
  const removed = notice('The following tools are no longer available. Do not call them:\n- echo');
  const first = decl(functionDeclaration), replacement = decl({ ...functionDeclaration, description: restored.description },
    { ...grammarDeclaration, description: changed.description, format: { ...grammarDeclaration.format, definition: '[0-9]+' } });
  for (const body of bodies) { expect(body.tools).toBeUndefined(); expect(body.input[0]).toEqual(first); }
  const input = bodies[3].input;
  expect(input.filter((item: any) => item.type === 'additional_tools' || item.role === 'developer')).toEqual([
    first, notice('guard'), removed, notice(`${incremental}\nStill unavailable: echo.`), decl(grammarDeclaration), notice(incremental), replacement,
  ]);
  for (const [update, id] of [[removed, 'rs_2'], [decl(grammarDeclaration), 'rs_3']] as const) {
    expect(input[input.findIndex((item: unknown) => JSON.stringify(item) === JSON.stringify(update)) + 1]).toMatchObject({ id });
  }
  expect(input.at(-1)).toEqual(replacement);
  expect(manager.getSessionLoadout(id)?.tools).toEqual([restored, changed]);
});

it.each(['foreign-api', 'foreign-owner', 'foreign-model', 'failed'])('does not disclose an old declaration witnessed only by a %s assistant', async mode => {
  const selected = 'gpt-6.2-sol', manager = new SessionManager(), session = await manager.create();
  const provider = new OpenAiMixedProvider(config(selected)), bodies: Record<string, any>[] = [];
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply(bodies.length); });
  await manager.addMessage(session.id, { role: 'user', content: 'first' });
  await turn(manager, session.id, provider, [echo], undefined, { model: selected });
  await manager.addMessage(session.id, { role: 'assistant', content: 'Witness', provider: mode === 'foreign-owner' ? 'foreign' : owner,
    api: mode === 'foreign-api' ? 'openai-completions' : 'openai-responses', model: mode === 'foreign-model' ? model : selected,
    ...(mode === 'failed' ? { metadata: { outputError: true } } : {}) });
  await manager.addMessage(session.id, { role: 'user', content: 'next' });
  await turn(manager, session.id, provider, [], undefined, { model: selected });
  expect(bodies[1].input.some((item: any) => item.type === 'additional_tools' || item.content?.startsWith?.('The following tools'))).toBe(false);
});

it('charges a removed schema before dispatch under the existing context allowance', async () => {
  const selected = 'gpt-6.2-sol', manager = new SessionManager(), session = await manager.create();
  const provider = new OpenAiMixedProvider(config(selected)), fetch = vi.fn(async () => reply(1)); vi.stubGlobal('fetch', fetch);
  await manager.addMessage(session.id, { role: 'user', content: 'first' });
  await append(manager, session.id, await turn(manager, session.id, provider, [{ ...echo, description: 'x'.repeat(8000) }], undefined, { model: selected }));
  await manager.addMessage(session.id, { role: 'user', content: 'next' });
  const run = (contextWindow: number) => turn(manager, session.id, provider, [], undefined, { model: selected, contextBudget: { contextWindow, reserveTokens: 10 } });
  await expect(run(1024)).rejects.toThrow('owned context budget'); expect(fetch).toHaveBeenCalledOnce();
  await expect(run(4096)).resolves.toMatchObject({ usage: { totalTokens: 10 } }); expect(fetch).toHaveBeenCalledTimes(2);
});

it('refuses a replay that exceeds the existing aggregate declaration limit before dispatch', async () => {
  const selected = 'gpt-6.2-sol', manager = new SessionManager(), session = await manager.create();
  const provider = new OpenAiMixedProvider(config(selected)), fetch = vi.fn(async () => reply(1)); vi.stubGlobal('fetch', fetch);
  const tools = (start: number, count: number) => Array.from({ length: count }, (_, index) => ({ ...echo, name: `echo_${start + index}` }));
  await manager.addMessage(session.id, { role: 'user', content: 'first' });
  await append(manager, session.id, await turn(manager, session.id, provider, tools(0, 512), undefined, { model: selected }));
  await manager.addMessage(session.id, { role: 'user', content: 'next' });
  await expect(turn(manager, session.id, provider, tools(512, 513), undefined, { model: selected })).rejects.toThrow('tool-call limit');
  expect(fetch).toHaveBeenCalledOnce();
  await expect(turn(manager, session.id, provider, tools(512, 512), undefined, { model: selected })).resolves.toMatchObject({ usage: { totalTokens: 10 } });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('places only converted current SDK declarations inline on admitted exact native profiles', async () => {
  class Derived extends OpenAiMixedProvider {}
  const selected = ['gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol'];
  const bodies: Array<Record<string, any>> = [];
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply(bodies.length); });
  const message: Message = { id: 'u', role: 'user', content: 'probe', timestamp: new Date(0) };
  for (const id of selected) {
    const result = await new OpenAiMixedProvider(config(id)).chat([message], { tools: [echo, added], toolChoice: { type: 'function', name: 'echo' }, systemPrompt: 'guard' });
    expect(result.model).toBe(id);
    expect(bodies.at(-1)).toMatchObject({ tool_choice: { type: 'function', name: 'echo' }, input: [
      { type: 'additional_tools', role: 'developer', tools: [functionDeclaration, grammarDeclaration] },
      { role: 'developer', content: 'guard' }, { role: 'user', content: 'probe' },
    ] });
    expect(bodies.at(-1)).not.toHaveProperty('tools');
  }
  for (const provider of [new OpenAiResponsesProvider(config(selected[0])), new AzureProvider(config(selected[0])), new Derived(config(selected[0])), new OpenAiMixedProvider(config('gpt-6.2-sol-healthcare'))]) {
    await provider.chat([message], { tools: [echo] });
    expect(bodies.at(-1)?.tools).toHaveLength(1);
    expect(bodies.at(-1)?.input.some((item: Record<string, unknown>) => item.type === 'additional_tools')).toBe(false);
  }
});

it('anchors managed effort only to matching, surviving assistant items and to the current reply', async () => {
  const selected = 'gpt-6.2-sol', api = 'openai-responses', provider = new OpenAiMixedProvider(config(selected));
  const assistant = (id: string, extra?: Partial<Message>): Message => ({ id, role: 'assistant', content: id, timestamp: new Date(0),
    provider: owner, api, model: selected, metadata: { providerThinkingLevel: 'low' }, ...extra });
  const input: Message[] = [
    { id: 'initial', role: 'user', content: 'initial', timestamp: new Date(0) },
    assistant('owned', { blocks: [{ type: 'text', text: 'owned' }], toolCalls: [{ id: 'call|fc_echo', name: 'echo', input: { x: 1 } }] }),
    { id: 'result', role: 'tool', content: 'shown', toolCallId: 'call|fc_echo', timestamp: new Date(0) },
    assistant('foreign-provider', { provider: 'unrelated' }), assistant('foreign-api', { api: 'azure-openai-responses' }),
    assistant('foreign-model', { model: 'gpt-6.2-astra' }), assistant('invalid-metadata', { metadata: { providerThinkingLevel: 'bogus' } }),
    assistant('failed', { metadata: { providerThinkingLevel: 'max', outputError: true } }), assistant('empty', { content: '', blocks: [] }),
    { id: 'next', role: 'user', content: 'next', timestamp: new Date(0) },
  ];
  const before = structuredClone(input), bodies: Array<Record<string, any>> = [];
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply(bodies.length); });
  const control = (effort: string) => ({ type: 'configuration_update', reasoning: { effort } });
  const response = await provider.chat(input, { thinking: 'xhigh', tools: [echo] });
  expect(response).toMatchObject({ provider: owner, model: selected, api, providerThinkingLevel: 'xhigh', usage: { totalTokens: 10 } });
  const body = bodies[0];
  expect(body.reasoning).toEqual({ effort: 'medium', summary: 'auto' });
  expect(body.input[0].type).toBe('additional_tools');
  const marker = body.input.findIndex((item: Record<string, unknown>) => item.type === 'configuration_update');
  expect(body.input.slice(marker, marker + 4)).toMatchObject([control('low'), { type: 'message', role: 'assistant' },
    { type: 'function_call', call_id: 'call' }, { type: 'function_call_output', call_id: 'call' }]);
  expect(body.input.filter((item: Record<string, unknown>) => item.type === 'configuration_update')).toEqual([control('low'), control('xhigh')]);
  expect(body.input.at(-1)).toEqual(control('xhigh'));
  expect(input).toEqual(before);
  class Derived extends OpenAiMixedProvider {}
  for (const [source, options] of [[provider, {}], [new Derived(config(selected)), { thinking: 'high' }],
    [new AzureProvider(config(selected)), { thinking: 'high' }], [new OpenAiResponsesProvider(config(selected)), { thinking: 'high' }],
    [new OpenAiMixedProvider(config('gpt-6.2-sol-healthcare')), { thinking: 'high' }],
  ] as const) {
    expect((await source.chat(input, options)).providerThinkingLevel).toBeUndefined();
    expect(bodies.at(-1)?.input.some((item: Record<string, unknown>) => item.type === 'configuration_update')).toBe(false);
  }
});

it('counts additive framing without double-counting schemas already present in current tools', async () => {
  const manager = new SessionManager(), session = await manager.create(), provider = new OpenAiMixedProvider(config()), large = { ...echo, description: 'x'.repeat(8000) }, fetch = vi.fn(async () => reply(1)); vi.stubGlobal('fetch', fetch);
  await manager.addMessage(session.id, { role: 'user', content: 'first' }); await append(manager, session.id, await turn(manager, session.id, provider, [large])); await manager.addMessage(session.id, { role: 'user', content: 'next' }); const current = [large, added], bare = estimateCanonicalProviderRequest(messages(manager, session.id), { systemPrompt: 'guard', tools: current }).estimatedTokens;
  await expect(turn(manager, session.id, provider, current, undefined, { contextBudget: { contextWindow: bare + 164, reserveTokens: 10 } })).resolves.toMatchObject({ usage: { totalTokens: 10 } });
  await expect(turn(manager, session.id, provider, current, undefined, { contextBudget: { contextWindow: bare + 64, reserveTokens: 10 } })).rejects.toThrow('owned context budget'); expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([undefined, 'direct'] as const)('counts the initial inline frame exactly once in the owned estimate (%s)', async routeReason => {
  const selected = 'gpt-6.2-sol', manager = new SessionManager(), session = await manager.create();
  const provider = new OpenAiMixedProvider(config(selected)), fetch = vi.fn(async () => reply(1)); vi.stubGlobal('fetch', fetch);
  await manager.addMessage(session.id, { role: 'user', content: 'probe' });
  const bare = estimateCanonicalProviderRequest(messages(manager, session.id), { systemPrompt: 'guard', tools: [echo] }).estimatedTokens;
  const needsFraming = (contextWindow: number) => turn(manager, session.id, provider, [echo], undefined,
    { model: selected, routeReason, contextBudget: { contextWindow, reserveTokens: 10 } });
  await expect(needsFraming(bare + 64)).rejects.toThrow('owned context budget');
  await expect(needsFraming(bare + 164)).resolves.toMatchObject({ usage: { totalTokens: 10 } });
  expect(fetch).toHaveBeenCalledOnce();
});

it('accounts for effort and tools together at the canonical boundary', async () => {
  const selected = 'gpt-6.1-terra', manager = new SessionManager(), session = await manager.create();
  const provider = new OpenAiMixedProvider(config(selected)), fetch = vi.fn(async () => reply(1)); vi.stubGlobal('fetch', fetch);
  await manager.addMessage(session.id, { role: 'user', content: 'probe' });
  const toolsOnly = estimateCanonicalProviderRequest([...messages(manager, session.id), { id: 'tool-frame', role: 'system', timestamp: new Date(0),
    content: JSON.stringify([{ type: 'additional_tools', role: 'developer', tools: [] }]),
  }], { systemPrompt: 'guard', tools: [echo] }).estimatedTokens;
  const run = (thinking: 'off' | 'high') => turn(manager, session.id, provider, [echo], undefined,
    { model: selected, thinking, contextBudget: { contextWindow: toolsOnly + 64, reserveTokens: 10 } });
  await expect(run('off')).resolves.toMatchObject({ usage: { totalTokens: 10 } });
  await expect(run('high')).rejects.toThrow('owned context budget');
  expect(fetch).toHaveBeenCalledOnce();
});

it('does not read native tool ancestry for generic, Azure, derived or unsupported-model consumers despite public fields', async () => {
  class Derived extends OpenAiMixedProvider {}
  for (const provider of [new OpenAiResponsesProvider(config()), new AzureProvider(config()), new Derived(config()), new OpenAiMixedProvider(config('gpt-5.4-nano'))]) {
    const manager = new SessionManager(), session = await manager.create(), read = vi.spyOn(manager, 'getActiveBranchEntries'); Reflect.set(provider, 'supportsAdditionalTools', true); await manager.addMessage(session.id, { role: 'user', content: 'first' }); vi.stubGlobal('fetch', async () => reply(1));
    await turn(manager, session.id, provider, [echo], undefined, { model: provider.getConfiguredModel() }); expect(read).not.toHaveBeenCalled();
  }
});
it('uses the same held-read abort/stale-branch fences for the Responses owner without late publication', async () => {
  for (const mode of ['abort', 'branch']) {
    const manager = new SessionManager(), session = await manager.create(), provider = new OpenAiMixedProvider(config()), controller = new AbortController(), fetch = vi.fn(async () => reply(1)); vi.stubGlobal('fetch', fetch); await manager.addMessage(session.id, { role: 'user', content: 'pending' }); const user = session.messages.at(-1)!.id;
    let enter!: () => void, release!: () => void; const entered = new Promise<void>(resolve => { enter = resolve; }), gate = new Promise<void>(resolve => { release = resolve; }), original = manager.getActiveBranchEntries.bind(manager); vi.spyOn(manager, 'getActiveBranchEntries').mockImplementation(async id => { enter(); await gate; return original(id); });
    const operation = turn(manager, session.id, provider, [echo], undefined, { signal: controller.signal }).catch(error => error); await entered;
    try { if (mode === 'abort') { controller.abort(); expect(await Promise.race([operation.then(() => 'settled'), new Promise(resolve => setImmediate(() => resolve('pending')))])).toBe('settled'); } else { expect(await manager.navigateTree(session.id, user)).toMatchObject({ status: 'navigated' }); release(); } expect(await operation).toBeInstanceOf(Error); expect(fetch).not.toHaveBeenCalled(); } finally { release(); await operation; }
  }
});
