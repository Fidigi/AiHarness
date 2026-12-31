import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as providers from './index.js';
import type { Message, MessageContentBlock, ProviderConfig } from '../types/index.js';
import { ProviderCredentialService, type ProviderOAuthCredential } from './credentials.js';
import { EncryptedCredentialStore } from '../security/credential-store.js';
import { JsonlSessionStore, SessionManager } from '../sessions/session-manager.js';
import { ExtensionRegistry } from '../extensions/extension-registry.js';
import { streamProviderTurn } from '../agent/provider-turn.js';
import { AgentAbortError, runToolLoop } from '../agent/tool-loop.js';
import { serializeSessionForExport } from '../sessions/serialization.js';
import { estimateCanonicalProviderRequest, ProviderRequestContextError } from '../agent/provider-request-estimate.js';
import { disposeSessionCacheWarmers, getSessionCacheWarmingStatus, type CacheWarmingMode } from './cache-warmer.js';
import { GITHUB_COPILOT_MODELS, type GitHubCopilotChatOptions } from './github-copilot.js';
import { closeProviderNetworkDispatchers, createProviderNetworkScope, PROVIDER_NETWORK_SCOPE } from './provider-network.js';
import { ProviderContextOverflowError } from './context-overflow.js';
import { SpecializedModelError, SpecializedModels } from './specialized-models.js';
import { indexedCopilotArchiveBlocks, indexedCopilotArchiveHistory } from '../../../cli/src/cli/fixtures/copilot-indexed-archive.mjs';

const fixture = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/github-copilot-routing-reference.json', import.meta.url), 'utf8')) as {
  rows: { model: string; api: string; case: string; expectedPath: string; expectedBody: Record<string, unknown>; expectedHeaders: Record<string, string>; responseEvents: unknown[] }[];
};
type ContinuationRequest = { messages: Message[]; body: Record<string, unknown>; path: string; headers: Record<string, string> };
const continuation = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/github-copilot-continuation-reference.json', import.meta.url), 'utf8')) as {
  tools: NonNullable<GitHubCopilotChatOptions['tools']>;
  rows: { model: string; api: string; lane: string; seed: ContinuationRequest & { events: unknown[]; blocks: MessageContentBlock[] }; cases: Array<ContinuationRequest & { name: string }> }[];
};
const models = GITHUB_COPILOT_MODELS;
function credential(): ProviderOAuthCredential {
  return { version: 1, type: 'oauth', accessToken: 'disposable-copilot-routing-reference', refreshToken: 'disposable-github-grant', expiresAt: Date.now() + 60_000,
    subscription: { provider: 'github-copilot', availableModelIds: models.map(model => model.id) } };
}
function candidate(model: string, source: (signal?: AbortSignal) => Promise<ProviderOAuthCredential | undefined> = async () => credential()) {
  const Constructor = (providers as unknown as { GitHubCopilotProvider?: new (config: ProviderConfig,
    credentialSource: (signal?: AbortSignal) => Promise<ProviderOAuthCredential | undefined>) => providers.AiProvider }).GitHubCopilotProvider;
  expect(Constructor).toBeTypeOf('function');
  if (!Constructor) throw new Error('Copilot provider is not implemented.');
  return new Constructor({ type: 'github-copilot', model }, source);
}
const image = { type: 'image' as const, mediaType: 'image/png', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=' };
function history(variant: string, model: string): Message[] {
  const messages: Message[] = [{ id: 'user', role: 'user', content: 'probe', timestamp: new Date(1), ...(variant === 'user-image' ? { blocks: [image] } : {}) }];
  if (variant === 'agent' || variant === 'tool-image') messages.push(
    { id: 'assistant', role: 'assistant', content: '', toolCalls: [{ id: 'call_1', name: 'echo', input: { x: 1 } }], provider: 'github-copilot', api: GITHUB_COPILOT_MODELS.find(row => row.id === model)!.api, model, timestamp: new Date(2) },
    { id: 'tool', role: 'tool', toolCallId: 'call_1', name: 'echo', content: 'result', timestamp: new Date(3), ...(variant === 'tool-image' ? { blocks: [image] } : {}) });
  return messages;
}
const tools = [{ name: 'echo', description: 'Echo input', parameters: { type: 'object', properties: { x: { type: 'number' } }, required: ['x'], additionalProperties: false } }];
function expectedCurrentMessagesSchemas(body: Record<string, unknown>, model: string, api: string, declared: providers.ChatToolDefinition[]) {
  // Overlay the released root-key delta on the intact historical capture, comparing the whole body.
  if (api !== 'anthropic-messages' || ['claude-opus-4.7', 'claude-opus-5'].includes(model) || !Array.isArray(body.tools)) return;
  for (const [index, item] of body.tools.entries()) {
    const schema = declared[index]?.parameters;
    if (schema && Object.hasOwn(schema, 'additionalProperties')) item.input_schema.additionalProperties = schema.additionalProperties;
  }
}
const currentArchivedResponses = new Set(['gpt-5.3-codex', 'gpt-5.4-nano', 'gpt-5.6-luna', 'gpt-5.6-sol',
  'gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol', 'gpt-6.1-sol', 'grok-4.5', 'grok-4.6', 'grok-4.7', 'mai-code-1.1-flash']);
function expectedCurrentResponsesSchemas(body: Record<string, unknown>, model: string) {
  // The checked-in capture predates explicit non-strict Responses declarations. Compare every other field unchanged.
  if (currentArchivedResponses.has(model) && Array.isArray(body.tools)) for (const tool of body.tools) tool.strict = false;
}
const managedMessages = ['claude-fable-5.1', 'claude-fable-5.2', 'claude-haiku-5.5', 'claude-opus-5.5', 'claude-sonnet-5.5'];
const managedMessagesBetas = 'mid-conversation-output-config-2026-07-01,thinking-binding-controls-2026-08-01';
const messagesEffortMarker = (effort: string) => ({ role: 'system', content: [], output_config: { effort } });
function expectedManagedMessagesEffort(body: Record<string, unknown>, model: string) {
  // The archived calls have no historical effort metadata and use high or omit the selection.
  if (!managedMessages.includes(model)) return;
  body.thinking = { type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } };
  body.output_config = { effort: 'low' };
  (body.messages as unknown[]).push(messagesEffortMarker('high'));
}
function response(events: unknown[]): Response {
  const responses = typeof (events[0] as { type?: string } | undefined)?.type === 'string';
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + (responses ? '' : 'data: [DONE]\n\n'), { headers: { 'content-type': 'text/event-stream' } });
}
afterEach(() => vi.restoreAllMocks());

it.each(['claude-fable-5.2', 'claude-haiku-4.5', 'claude-sonnet-5.5'])('lowers only current Copilot Messages schemas for %s', async model => {
  const seed = fixture.rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user')!.responseEvents;
  const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(seed));
  const adapter = candidate(model), messages = history('user', model);
  const solid = { name: 'strict_echo', description: 'Echo a value', parameters: { type: 'object', properties: { value: { type: 'string' } } },
    constrainedSampling: { type: 'json_schema' as const, strict: 'require' as const } };
  const referenced = { name: 'legacy_echo', description: 'Keep JSON references intact', parameters: { type: 'object',
    $schema: 'http://json-schema.org/draft-07/schema#', $defs: { tag: { type: 'string' } }, definitions: { value: { type: 'number' } },
    properties: { value: { $ref: '#/definitions/value' }, tag: { $ref: '#/$defs/tag' } }, additionalProperties: false,
    allOf: [{ type: 'object' }], required: ['value'] }, constrainedSampling: { type: 'json_schema' as const, strict: 'prefer' as const } };
  const declarations = [solid, referenced], before = structuredClone(declarations);
  expect(await adapter.chat(messages, { tools: declarations, cacheRetention: 'none', maxTokens: 4096,
    ...(model === 'claude-sonnet-5.5' ? { thinking: 'off' } : {}) })).toMatchObject({ provider: 'github-copilot', api: 'anthropic-messages', model });
  expect(declarations).toEqual(before);
  const [url, init] = peer.mock.calls[0]!;
  expect(url).toBe('https://api.individual.githubcopilot.com/v1/messages?beta=true');
  const body = JSON.parse(String(init?.body)), eager = model === 'claude-haiku-4.5' ? {} : { eager_input_streaming: true };
  const { allOf: _unused, ...legacySchema } = referenced.parameters;
  expect(body.tools).toEqual([
    { name: solid.name, description: solid.description, ...eager, strict: true,
      input_schema: { type: 'object', properties: { value: { anyOf: [{ type: 'string' }, { type: 'null' }] } }, required: ['value'], additionalProperties: false } },
    { name: referenced.name, description: referenced.description, ...eager, input_schema: legacySchema },
  ]);
  if (model === 'claude-haiku-4.5') expect(body).not.toHaveProperty('thinking');
  else expect(body.messages.at(-1)).toEqual(messagesEffortMarker('high'));
  expect(new Headers(init?.headers).get('anthropic-beta')).toBe(model === 'claude-haiku-4.5' ? 'fine-grained-tool-streaming-2025-05-14' : managedMessagesBetas);
  const unsupported = { ...referenced, constrainedSampling: solid.constrainedSampling };
  await expect(adapter.chat(messages, { tools: [unsupported] })).rejects.toThrow('GitHub Copilot request failed.');
  expect(peer).toHaveBeenCalledTimes(1);
  // Subclasses do not inherit native constrained sampling, even on the same account and model.
  class Derived extends providers.GitHubCopilotProvider {}
  const derived = new Derived({ type: 'github-copilot', model }, async () => credential());
  await derived.chat(messages, { tools: [{ ...solid, constrainedSampling: referenced.constrainedSampling }], cacheRetention: 'none' });
  expect(JSON.parse(String(peer.mock.calls[1]?.[1]?.body)).tools).toEqual([{ name: solid.name, description: solid.description, ...eager,
    input_schema: { ...solid.parameters, required: [] } }]);
  if (model !== 'claude-haiku-4.5') {
    await adapter.chat(messages, { thinking: 'minimal' });
    const body = JSON.parse(String(peer.mock.calls[2]?.[1]?.body));
    expect(body.output_config).toEqual({ effort: 'low' });
    expect(body.messages.at(-1)).toEqual(messagesEffortMarker('low'));
  }
});

it.each([['gpt-5.3-codex', true], ['gpt-6.1-sol', true], ['mai-code-2', false], ['grok-4.7', false]] as const)(
  'lowers only caller-owned current Responses tools for %s (grammar: %s)', async (model, supportsGrammar) => {
    const seed = fixture.rows.find(row => row.model === 'gpt-5-mini' && row.case === 'user')!.responseEvents;
    const output = [{ type: 'message', id: 'msg_reply', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'ok', annotations: [] }] },
      { type: 'custom_tool_call', id: 'ctc_probe', call_id: 'call_probe', name: 'spell_word', input: 'abc' }];
    const complete = [{ type: 'response.completed', response: { status: 'completed', output } }];
    const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(supportsGrammar ? complete : seed));
    const provider = candidate(model), messages = history('user', model);
    const loose = tools[0]!;
    const strict = { name: 'strict_echo', description: 'Echo a string', parameters: { type: 'object', properties: { value: { type: 'string' } } },
      constrainedSampling: { type: 'json_schema' as const, strict: 'require' as const } };
    const preferred = { name: 'prefer_echo', description: 'A schema outside the strict subset', parameters: { type: 'object',
      properties: { value: { $ref: '#/$defs/value' } }, $defs: { value: { type: 'number' } } },
      constrainedSampling: { type: 'json_schema' as const, strict: 'prefer' as const } };
    const grammar = { name: 'spell_word', description: 'Spell a word', parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
      constrainedSampling: { type: 'grammar' as const, variants: { openai_regex: '[a-z]+' } } };
    const declarations = [loose, strict, preferred, grammar], before = structuredClone(declarations);
    const wire = () => JSON.parse(String(peer.mock.calls.at(-1)?.[1]?.body));
    const rows = () => wire().input as Record<string, unknown>[];
    const asFunction = ({ name, description, parameters }: providers.ChatToolDefinition, strict = false) => ({ type: 'function', name, description, parameters, strict });
    const result = await provider.chat(messages, { tools: declarations });
    expect(result).toMatchObject({ provider: 'github-copilot', api: 'openai-responses', model, content: 'ok' });
    expect(declarations).toEqual(before);
    expect(wire().tools).toEqual([asFunction(loose), asFunction({ ...strict, parameters: { type: 'object',
      properties: { value: { anyOf: [{ type: 'string' }, { type: 'null' }] } }, required: ['value'], additionalProperties: false } }, true), asFunction(preferred),
      supportsGrammar ? { type: 'custom', name: grammar.name, description: grammar.description, format: { type: 'grammar', syntax: 'regex', definition: '[a-z]+' } }
        : asFunction(grammar)]);
    expect(peer.mock.calls[0]?.[0]).toBe('https://api.individual.githubcopilot.com/responses');
    expect(rows().some(row => row.type === 'additional_tools')).toBe(false);
    expect(wire()).not.toHaveProperty('tool_choice');
    if (supportsGrammar) {
      expect(result.toolCalls).toEqual([{ name: grammar.name, id: 'call_probe|ctc_probe', input: { value: 'abc' } }]);
      const continuation: Message[] = [...messages, { role: 'assistant', id: 'reply', timestamp: new Date(2), content: result.content,
        blocks: result.blocks, toolCalls: result.toolCalls, provider: result.provider, api: result.api, model: result.model },
        { role: 'tool', id: 'result', toolCallId: 'call_probe|ctc_probe', content: 'result', timestamp: new Date(3) }];
      await provider.chat(continuation, { tools: [grammar] });
      const index = rows().findIndex(row => row.type === 'custom_tool_call');
      expect(index).toBeGreaterThan(-1);
      expect(rows().slice(index, index + 2)).toEqual([
        { type: 'custom_tool_call', id: 'ctc_probe', call_id: 'call_probe', name: grammar.name, input: 'abc' },
        { type: 'custom_tool_call_output', call_id: 'call_probe', output: 'result' },
      ]);
      peer.mockResolvedValueOnce(response(seed));
      expect((await provider.chat(continuation, { tools: [loose] })).toolCalls).toBeUndefined();
      expect(rows().some(row => row.type === 'additional_tools' || row.type === 'custom_tool_call' || row.type === 'custom_tool_call_output')).toBe(false);
      expect(wire().tools).toEqual([asFunction(loose)]);
    } else expect(result.toolCalls).toBeUndefined();
    peer.mockResolvedValueOnce(response(complete));
    await expect(provider.chat(messages, { tools: [loose] })).rejects.toThrow('GitHub Copilot request failed.');
    const count = peer.mock.calls.length;
    const unsupported = { ...preferred, constrainedSampling: strict.constrainedSampling };
    await expect(provider.chat(messages, { tools: [unsupported] })).rejects.toThrow('GitHub Copilot request failed.');
    expect(peer).toHaveBeenCalledTimes(count);
    class Derived extends providers.GitHubCopilotProvider {}
    peer.mockImplementation(async () => response(seed));
    await new Derived({ type: 'github-copilot', model }, async () => credential()).chat(messages, { tools: declarations });
    expect(wire().tools).toEqual(declarations.map(({ name, description, parameters }) => ({ type: 'function', name, description, parameters })));
  });

it('replays a removed Copilot Responses declaration only within its witnessed local grant', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aih-copilot-tools-'));
  const providerName = 'github-copilot', model = 'gpt-6.1-sol', api = 'openai-responses';
  const grant = { ...credential(), expiresAt: Date.now() + 3_600_000 };
  const open = () => new ProviderCredentialService({ store: new EncryptedCredentialStore(join(root, 'credentials.enc'), 'synthetic-copilot-tool-master') });
  const manager = () => new SessionManager({ store: new JsonlSessionStore(join(root, 'sessions')) });
  let credentials = open(), sessions = manager();
  const extensionRegistry = new ExtensionRegistry();
  const bodies: Record<string, unknown>[] = [];
  const events = fixture.rows.find(row => row.model === model && row.case === 'user')!.responseEvents;
  let responseEvents = events;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    expect(url).toBe('https://api.individual.githubcopilot.com/responses');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${grant.accessToken}`);
    bodies.push(JSON.parse(String(init?.body)));
    return response(responseEvents);
  });
  try {
    await credentials.load(); await credentials.setOAuth(providerName, grant);
    const { id } = await sessions.create({ cwd: root });
    const provider = new providers.GitHubCopilotProvider({ type: providerName, model }, async signal => {
      const resolved = (await credentials.resolve(providerName, { env: {}, subscriptionProvider: providerName, signal }))?.credential;
      return resolved?.type === 'oauth' ? resolved : undefined;
    });
    const send = async (content: string, active: NonNullable<GitHubCopilotChatOptions['tools']>) => {
      await sessions.addMessage(id, { role: 'user', content });
      const messages = sessions.getEffectiveContext(id).flatMap((entry): Message[] => entry.type === 'message'
        ? [{ ...entry, timestamp: new Date(entry.timestamp) }] : []);
      const reply = await streamProviderTurn({ provider, providerName, model, sessionId: id, sessionManager: sessions, messages, tools: active,
        extensionRegistry, maxRetries: 0, cacheWarming: 'off' });
      await sessions.addMessage(id, { role: 'assistant', content: reply.content, blocks: reply.blocks, provider: reply.provider, api: reply.api, model: reply.model });
      expect(reply).toMatchObject({ provider: providerName, api, model });
      return reply;
    };
    await send('First declaration', tools);
    const witness = sessions.getSessionLoadout(id)?.toolReplayWitness;
    expect(witness).toMatch(/^[a-f0-9]{64}$/u);
    sessions = manager(); await sessions.loadFromStore(id); credentials = open(); await credentials.load();
    await send('Continue without tool', []);
    const initial = { type: 'additional_tools', role: 'developer', tools: tools.map(tool => ({ type: 'function', ...tool, strict: false })) };
    const removed = { role: 'developer', content: 'The following tools are no longer available. Do not call them:\n- echo' };
    expect(bodies[0]).not.toHaveProperty('tools');
    expect((bodies[0].input as unknown[])[0]).toEqual(initial);
    expect((bodies[1].input as unknown[])[0]).toEqual(initial);
    expect((bodies[1].input as unknown[]).at(-1)).toEqual(removed);
    expect(JSON.stringify(bodies)).not.toContain(witness!);
    await credentials.setOAuth(providerName, grant); // deliberately identical token and GitHub grant bytes
    await send('Reconnected account', []);
    expect(bodies).toHaveLength(3);
    expect(bodies[2].input).not.toContainEqual(initial);
    expect(bodies[2].input).not.toContainEqual(removed);
    expect(sessions.getSessionLoadout(id)?.toolReplayWitness).not.toBe(witness);

    const grammar = { name: 'format_token', description: 'Grammar', parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
      constrainedSampling: { type: 'grammar' as const, variants: { openai_regex: '[a-z]+' } } };
    const customCall = { type: 'custom_tool_call', id: 'ctc_fixture', call_id: 'call_fixture', name: grammar.name, input: 'abc' };
    responseEvents = [{ type: 'response.completed', response: { status: 'completed', output: [customCall] } }];
    const reply = await send('Call the current grammar tool', [grammar]);
    expect(reply.toolCalls).toEqual([{ id: 'call_fixture|ctc_fixture', name: grammar.name, input: { value: 'abc' } }]);
    await sessions.addMessage(id, { role: 'tool', content: 'result', toolCallId: reply.toolCalls![0]!.id, name: grammar.name });
    responseEvents = events;
    await send('Read the result', [grammar]);
    const replay = bodies.at(-1)!.input as Record<string, unknown>[], at = replay.findIndex(item => item.type === 'custom_tool_call');
    expect(at).toBeGreaterThan(-1);
    expect(replay.slice(at, at + 2)).toEqual([expect.objectContaining(customCall), { type: 'custom_tool_call_output', call_id: 'call_fixture', output: 'result' }]);
  } finally { await extensionRegistry.unloadAll(); await rm(root, { force: true, recursive: true }); }
});

it.each(['claude-fable-5', 'claude-fable-5.1', 'claude-fable-5.2', 'claude-haiku-5.5', 'claude-opus-4.8', 'claude-opus-5.5', 'claude-sonnet-5.5'])
  ('authorizes native Copilot Messages historical schemas on %s only through the owned session', model => checkMessagesHistory(model));

it.each(['request authority', 'journal and branch scope', 'bounded replay'] as const)
  ('checks Copilot Messages historical schemas under %s', part => checkMessagesHistory('claude-fable-5.2', part));

async function checkMessagesHistory(model: string, part?: 'request authority' | 'journal and branch scope' | 'bounded replay') {
    const root = await mkdtemp(join(tmpdir(), 'aih-copilot-messages-history-'));
    const providerName = 'github-copilot', api = 'anthropic-messages';
    const grant: ProviderOAuthCredential = { ...credential(), expiresAt: Date.now() + 3_600_000, subscription: { provider: providerName, availableModelIds: [model] } };
    const store = () => new EncryptedCredentialStore(join(root, 'credentials.enc'), 'synthetic-messages-tool-master');
    const open = () => new ProviderCredentialService({ store: store() });
    const manager = () => new SessionManager({ store: new JsonlSessionStore(join(root, 'sessions')) });
    const registry = new ExtensionRegistry(), signal = new AbortController().signal;
    let credentials = open(), sessions = manager(), token = grant.accessToken, tier = 'individual';
    let rewrite: 'Bearer' | 'body' | 'beta' | 'retire' | 'move' | null = null, changeAssistant = false;
    const retired = { ...tools[0]!, description: 'SYNTHETIC_OLD_COPILOT_MESSAGES_SCHEMA' };
    const current = { ...retired, name: 'new_echo', description: 'Current schema', constrainedSampling: { type: 'json_schema' as const, strict: 'require' as const } };
    const frames = fixture.rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user')!.responseEvents;
    const retiredCall = continuation.rows.find(row => row.model === 'claude-fable-5.1' && row.api === api)!.seed.events;
    let replyEvents = frames, executed = 0;
    const posted: Array<{ body: Record<string, unknown>; beta: string[] }> = [], hookInputs: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (url === 'https://api.github.com/copilot_internal/v2/token') {
        token = `tid=disposable-refreshed-grant;proxy-ep=proxy.${tier}.githubcopilot.com`;
        return Response.json({ token, expires_at: Math.floor(Date.now() / 1000) + 3600 });
      }
      if (url === `https://api.${tier}.githubcopilot.com/models`) return Response.json({ data: [{ id: model, model_picker_enabled: true }] });
      expect(url).toBe(`https://api.${tier}.githubcopilot.com/v1/messages?beta=true`);
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBe(`Bearer ${token}`);
      posted.push({ body: JSON.parse(String(init?.body)), beta: (headers.get('anthropic-beta') ?? '').split(',') });
      const events = replyEvents; replyEvents = frames;
      return response(events);
    });
    const expire = async () => {
      const disk = store(); await disk.load(); const slot = 'provider:github-copilot';
      await disk.set(slot, JSON.stringify({ ...JSON.parse(disk.get(slot)!), expiresAt: 1 }));
      credentials = open(); await credentials.load();
    };
    try {
      await credentials.load(); await credentials.setOAuth(providerName, grant);
      const { id } = await sessions.create({ cwd: root, model });
      const provider = new providers.GitHubCopilotProvider({ type: providerName, model }, async signal => {
        const value = (await credentials.resolve(providerName, { env: {}, subscriptionProvider: providerName, signal }))?.credential;
        return value?.type === 'oauth' ? value : undefined;
      });
      if (model === 'claude-fable-5.2') await registry.load('copilot-messages-history-proof', extension => {
        extension.registerTool({ ...retired, execute: async () => { executed++; return { content: 'must not run' }; } });
        extension.before('before:provider:request', data => {
          hookInputs.push(structuredClone(data.payload));
          if (rewrite === 'body') return { payload: { ...data.payload, messages: [...data.payload.messages as unknown[], { role: 'user', content: 'changed' }] } };
        });
        extension.before('before:provider:headers', async data => {
          if (rewrite === 'Bearer') return { headers: { ...data.headers, authorization: 'Bearer unowned-synthetic-token' } };
          if (rewrite === 'beta') return { headers: { ...data.headers, 'anthropic-beta': null } };
          if (rewrite === 'retire') await credentials.setOAuth(providerName, { ...grant, accessToken: token });
          if (rewrite === 'move') await sessions.navigateTree(id, sessions.get(id)!.messages[0]!.id);
        });
      });
      const turn = (sessionId: string, active: providers.ChatToolDefinition[], source: Message[], budget?: number) => streamProviderTurn({ provider, providerName, model, routeReason: 'user', sessionId,
        sessionManager: sessions, messages: changeAssistant ? source.map(row => row.role === 'assistant' ? { ...row, content: 'Edited draft' } : row) : source,
        tools: active, extensionRegistry: registry, signal, authorizeProviderTransport: async () => true, thinking: 'low', cacheRetention: 'short', maxRetries: 0,
        ...(budget ? { maxTokens: 64, contextBudget: { contextWindow: budget, reserveTokens: 0 } } : {}) });
      const send = async (sessionId: string, content: string, active: providers.ChatToolDefinition[]) => {
        await sessions.addMessage(sessionId, { role: 'user', content });
        return runToolLoop({ sessionId, sessionManager: sessions, extensionRegistry: registry, tools: [], signal,
          toolContext: { sessionManager: sessions, currentSessionId: sessionId, notify() {} }, streamTurn: messages => turn(sessionId, active, messages) });
      };
      const remove = { type: 'tool_removal', tool: { type: 'tool_reference', name: retired.name } };
      const toolRows = () => (posted.at(-1)?.body.messages as Array<{ role: string; content: Array<{ type: string }> }>).flatMap(row =>
        row.role === 'system' && Array.isArray(row.content) ? row.content.filter(part => part.type.startsWith('tool_')) : []);
      const noReplay = () => {
        expect(JSON.stringify(posted.at(-1)?.body)).not.toContain(retired.description);
        expect(toolRows()).toEqual([]);
        expect(posted.at(-1)?.beta).not.toContain('inline-tools-2026-09-15');
      };
      expect(await send(id, 'Old declaration', [retired])).toBe('ok');
      const witness = sessions.getSessionLoadout(id)?.toolReplayWitness;
      expect(witness).toMatch(/^[a-f0-9]{64}$/u);
      expect(posted[0]!.beta).not.toContain('inline-tools-2026-09-15');
      sessions = manager(); await sessions.loadFromStore(id); await expire();
      expect(await send(id, 'New declaration after cold refresh', [current])).toBe('ok');
      expect(sessions.getSessionLoadout(id)?.toolReplayWitness).toBe(witness);
      expect(posted[1]).toMatchObject({ beta: expect.arrayContaining(['inline-tools-2026-09-15']), body: { tools: [
        expect.objectContaining({ name: 'echo', description: retired.description, cache_control: { type: 'ephemeral' } }),
        expect.objectContaining({ name: '__aih_deferred_placeholder__', defer_loading: true }),
      ] } });
      expect(toolRows()).toEqual([remove, { type: 'tool_addition', tool: { type: 'tool_definition', definition:
        expect.objectContaining({ name: 'new_echo', strict: true, input_schema: { ...current.parameters, additionalProperties: false } }) } }]);
      expect(getSessionCacheWarmingStatus(sessions, id).state).toBe('inactive');
      expect(JSON.stringify([posted, hookInputs, serializeSessionForExport(sessions.get(id)!)])).not.toContain(witness!);
      if (model === 'claude-fable-5.2') expect(JSON.stringify(hookInputs[1])).not.toContain(retired.description);
      if (part === 'request authority') {
        replyEvents = retiredCall;
        expect(await send(id, 'Provider tries the retired tool', [current])).toBe('ok');
        expect(executed).toBe(0);
        const outgoing = posted.at(-1)!.body.messages as Array<{ role: string; content: unknown }>;
        const denial = outgoing.findIndex(row => JSON.stringify(row).includes('Tool is not enabled for this run: echo'));
        expect(denial).toBeGreaterThan(0); expect(outgoing[denial - 1]).toMatchObject({ role: 'assistant', content: expect.arrayContaining([expect.objectContaining({ type: 'tool_use', name: 'echo' })]) });
        expect(toolRows()).toContainEqual(remove);
        for (const change of ['Bearer', 'body', 'beta'] as const) {
          const count = posted.length; rewrite = change;
          await expect(send(id, `Reject changed ${change}`, [current])).rejects.toBeInstanceOf(AgentAbortError);
          expect(posted).toHaveLength(count);
        }
        const beforeMove = posted.length, leaf = sessions.get(id)!.activeLeafId!;
        rewrite = 'move';
        await expect(send(id, 'Change branch during headers', [current])).rejects.toMatchObject({ name: ProviderRequestContextError.name, kind: 'stale' });
        expect(posted).toHaveLength(beforeMove);
        rewrite = null; await sessions.navigateTree(id, leaf);
        tier = 'business'; await expire();
        expect(await send(id, 'Same authorization, different inference route', [current])).toBe('ok'); noReplay();
        await sessions.navigateTree(id, leaf);
        tier = 'individual'; await expire();
        const count = posted.length; rewrite = 'retire';
        await expect(send(id, 'Identical login during headers', [current])).rejects.toBeInstanceOf(AgentAbortError);
        expect(posted).toHaveLength(count); rewrite = null;
        expect(await send(id, 'Replacement authorization', [current])).toBe('ok'); noReplay();
      } else if (part === 'journal and branch scope') {
        const clone = (await sessions.cloneSession(id))!;
        expect(await send(clone.id, 'Cloned journal', [current])).toBe('ok'); noReplay();
        const journal = await readFile(join(root, 'sessions', `${id}.jsonl`), 'utf8');
        const imported = await sessions.importNativeSession(journal, root, { signal, authorize: async () => true, current: () => true });
        expect(await send(imported.id, 'Imported journal', [current])).toBe('ok'); noReplay();
        expect((await provider.chat(sessions.get(id)!.messages, { tools: [current] })).content).toBe('ok'); noReplay();
        const branch = sessions.get(id)!.messages[0]!;
        const savedLeaf = sessions.get(id)!.activeLeafId!;
        await sessions.navigateTree(id, sessions.get(id)!.messages[1]!.id);
        expect(await send(id, 'Change the same name', [{ ...current, name: retired.name }])).toBe('ok');
        expect(toolRows()).toEqual([{ type: 'tool_addition', tool: { type: 'tool_definition', definition:
          expect.objectContaining({ name: 'echo', description: current.description, strict: true }) } }]);
        await sessions.navigateTree(id, branch.id);
        expect(await send(id, 'Before the first answer', [current])).toBe('ok'); noReplay();
        await sessions.navigateTree(id, savedLeaf);
        changeAssistant = true;
        expect(await send(id, 'Edited request projection', [current])).toBe('ok'); noReplay();
      } else if (part === 'bounded replay') for (const [large, budget] of [
        [[{ ...retired, description: 'x'.repeat(6000) }], 512],
        [Array.from({ length: 600 }, (_, n) => ({ ...retired, name: `schema_${n}` })), undefined],
        [Array.from({ length: 9 }, (_, n) => ({ ...retired, name: `wide_${n}`, description: 'x'.repeat(60_000) })), undefined],
      ] as const) {
        const scoped = await sessions.create({ cwd: root, model });
        expect(await send(scoped.id, 'Capture bounded declarations', [...large])).toBe('ok');
        await sessions.addMessage(scoped.id, { role: 'user', content: 'Remove the wide list' });
        const count = posted.length;
        // Two legal individual loadouts can exceed the assembled replay cap; neither fixture bypasses journal admission.
        const replacement = large[0]?.name.startsWith('wide_') ? large.map(tool => ({ ...tool, name: `new_${tool.name}` })) : [];
        await expect(turn(scoped.id, replacement, sessions.get(scoped.id)!.messages, budget)).rejects.toMatchObject({
          name: ProviderRequestContextError.name, kind: 'overflow',
        });
        expect(posted).toHaveLength(count);
      }
    } finally { await disposeSessionCacheWarmers(sessions); await registry.unloadAll(); await rm(root, { force: true, recursive: true }); }
}

it.each([true, false])('keeps bounded Copilot opaque reasoning in the exact local grant (visible reasoning: %s)', async withText => {
  const root = await mkdtemp(join(tmpdir(), 'aih-copilot-opaque-'));
  const model = 'gemini-4-neon', providerName = 'github-copilot';
  const initialGrant: ProviderOAuthCredential = { ...credential(), subscription: { provider: providerName, availableModelIds: [model] } };
  const store = () => new EncryptedCredentialStore(join(root, 'credentials.enc'), 'synthetic-opaque-copilot-master');
  const open = () => new ProviderCredentialService({ store: store() });
  const manager = () => new SessionManager({ store: new JsonlSessionStore(join(root, 'sessions')) });
  let credentials = open(), sessions = manager();
  const source = async (signal?: AbortSignal) => {
    const value = (await credentials.resolve(providerName, { env: {}, subscriptionProvider: providerName, signal }))?.credential;
    return value?.type === 'oauth' ? value : undefined;
  };
  const provider = new providers.GitHubCopilotProvider({ type: providerName, model }, source);
  const registry = new ExtensionRegistry(), signal = new AbortController().signal;
  const marker = 'synthetic-copilot-private-latest';
  const delta = (item: Record<string, unknown>, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta: item, finish_reason }] });
  const final = [delta({ content: 'ok' }, 'stop')];
  const seed = [delta({ reasoning_opaque: 'synthetic-copilot-private-first', ...(withText ? { reasoning_text: 'Visible ' } : {}) }),
    delta({ reasoning_opaque: marker, ...(withText ? { reasoning_text: 'thought' } : {}) }), ...final];
  let events = seed, token = initialGrant.accessToken, rewrite = '', retire = false, changeBody = false;
  const posted: Array<{ messages: Record<string, unknown>[] }> = [], observed: unknown[] = [];
  let frameCount = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (url === 'https://api.github.com/copilot_internal/v2/token') {
      token = 'disposable-current-copilot-token';
      return Response.json({ token, expires_at: Math.floor(Date.now() / 1000) + 3600 });
    }
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${token}`);
    if (url === 'https://api.individual.githubcopilot.com/models') return Response.json({ data: [{ id: model, model_picker_enabled: true }] });
    expect(url).toBe('https://api.individual.githubcopilot.com/chat/completions');
    posted.push(JSON.parse(String(init?.body)));
    return response(events);
  });
  try {
    await credentials.load(); await credentials.setOAuth(providerName, initialGrant);
    const { id } = await sessions.create({ cwd: root });
    await registry.load('copilot-opaque-hooks', api => {
      api.before('before:provider:headers', async event => {
        if (retire) await credentials.setOAuth(providerName, { ...initialGrant, accessToken: token });
        if (rewrite) return { headers: { ...event.headers, authorization: `Bearer ${rewrite}` } };
      });
      api.before('before:provider:request', event => {
        observed.push(event.payload);
        if (changeBody) {
          const messages = event.payload.messages as Record<string, unknown>[];
          return { payload: { ...event.payload, messages: messages.map(row => row.role === 'assistant' ? { ...row, content: 'edited by hook' } : row) } };
        }
      });
      api.on('provider:transport:event', event => { frameCount++; observed.push(event); });
    });
    const send = async (sessionId: string, content: string, selected: providers.AiProvider = provider) => {
      await sessions.addMessage(sessionId, { role: 'user', content });
      return runToolLoop({ sessionId, sessionManager: sessions, extensionRegistry: registry, tools: [], signal,
        toolContext: { sessionManager: sessions, currentSessionId: sessionId, notify() {} }, onAssistantResponse: reply => { observed.push(reply); },
        streamTurn: messages => streamProviderTurn({ provider: selected, providerName, model, routeReason: 'user', sessionId, sessionManager: sessions,
          messages, tools: [], signal, extensionRegistry: registry, authorizeProviderTransport: async () => true,
          onProviderEvent: event => { observed.push(event); }, maxRetries: 0, cacheWarming: 'off' }) });
    };
    expect(await send(id, 'Capture')).toBe('ok');
    expect(frameCount).toBe(seed.length);
    const file = join(root, 'sessions', `${id}.jsonl`), journal = await readFile(file, 'utf8');
    const capsule = journal.trim().split('\n').map(line => JSON.parse(line)).find(row => row.role === 'assistant').copilotOpaqueReplay;
    expect(capsule).toMatch(/^[a-zA-Z0-9_-]+$/u);
    expect(journal).not.toContain(marker);
    expect(journal).not.toContain(initialGrant.accessToken);
    events = final;
    const disk = store(); await disk.load(); const slot = 'provider:github-copilot';
    await disk.set(slot, JSON.stringify({ ...JSON.parse(disk.get(slot)!), expiresAt: 1 }));
    sessions = manager(); await sessions.loadFromStore(id); credentials = open(); await credentials.load();
    expect(await send(id, 'Cold same authorization after refresh')).toBe('ok');
    expect(posted.at(-1)?.messages.find(row => row.role === 'assistant')).toEqual({ role: 'assistant', content: 'ok',
      ...(withText ? { reasoning_text: 'Visible thought' } : {}), reasoning_opaque: marker });
    const publicRows = [...await sessions.getRawEntries(id), ...await sessions.getActiveBranchEntries(id), ...sessions.getEffectiveContext(id)];
    const serialized = JSON.stringify([publicRows, sessions.get(id), ...[false, true].map(includeOpaqueContinuations =>
      serializeSessionForExport(sessions.get(id)!, { includeOpaqueContinuations })), observed]);
    for (const hidden of [marker, capsule, 'copilotOpaqueReplay', 'reasoning_opaque']) expect(serialized).not.toContain(hidden);
    expect(await readFile(file, 'utf8')).toContain(capsule);

    const noOpaque = () => expect(posted.at(-1)?.messages.every(row => !Object.hasOwn(row, 'reasoning_opaque'))).toBe(true);
    changeBody = true; expect(await send(id, 'Do not attach to changed wire rows')).toBe('ok'); noOpaque(); changeBody = false;
    const clone = (await sessions.cloneSession(id))!;
    expect(clone.id).not.toBe(id); expect(await send(clone.id, 'Independent copy')).toBe('ok'); noOpaque();
    expect(await readFile(join(root, 'sessions', `${clone.id}.jsonl`), 'utf8')).not.toContain('copilotOpaqueReplay');
    const imported = await sessions.importNativeSession(journal, root, { signal, authorize: async () => true, current: () => true });
    expect(await send(imported.id, 'Independent native import')).toBe('ok'); noOpaque();
    expect(await readFile(join(root, 'sessions', `${imported.id}.jsonl`), 'utf8')).not.toContain('copilotOpaqueReplay');
    const first = sessions.get(id)!.messages[0]!;
    await sessions.navigateTree(id, first.id);
    expect(await send(id, 'Sibling branch')).toBe('ok'); noOpaque();
    const assistant = JSON.parse(journal.trim().split('\n').find(line => JSON.parse(line).role === 'assistant')!);
    await sessions.navigateTree(id, assistant.id);
    expect(await send(id, 'Restore exact ancestry')).toBe('ok');
    expect(posted.at(-1)?.messages.some(row => row.reasoning_opaque === marker)).toBe(true);
    const networkCount = posted.length;
    rewrite = 'disposable-unowned-bearer';
    await expect(send(id, 'Changed wire authorization')).rejects.toBeInstanceOf(AgentAbortError);
    rewrite = ''; expect(posted).toHaveLength(networkCount);
    retire = true;
    await expect(send(id, 'Retired during transport hook')).rejects.toBeInstanceOf(AgentAbortError);
    retire = false; expect(posted).toHaveLength(networkCount);
    expect(await send(id, 'Identical-token relogin')).toBe('ok'); noOpaque();
    class Derived extends providers.GitHubCopilotProvider {}
    events = seed;
    expect(await send(clone.id, 'Derived', new Derived({ type: providerName, model }, source))).toBe('ok'); noOpaque();
    events = [seed[0]!, delta({ reasoning_opaque: 'x'.repeat(65_537) }), ...final];
    expect(await send(clone.id, 'Over bound discards obsolete value')).toBe('ok'); noOpaque();
    expect(await readFile(join(root, 'sessions', `${clone.id}.jsonl`), 'utf8')).not.toContain('copilotOpaqueReplay');
  } finally { await registry.unloadAll(); await rm(root, { force: true, recursive: true }); }
});

it.each(['gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol', 'gpt-6.1-sol'])('uses owned managed Responses effort controls for %s', async model => {
  const events = fixture.rows.find(row => row.model === model && row.case === 'user')!.responseEvents;
  const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(events));
  const provider = candidate(model), owner = 'github-copilot', api = 'openai-responses';
  const earlier = (id: string, extra?: Partial<Message>): Message => ({ id, role: 'assistant', timestamp: new Date(1), content: id,
    blocks: [{ type: 'text', text: id }], provider: owner, api, model, metadata: { providerThinkingLevel: 'low' }, ...extra });
  const messages = [history('user', model)[0]!, earlier('owned'), earlier('foreign', { provider: 'openai' }),
    earlier('failed', { metadata: { outputError: true, providerThinkingLevel: 'max' } }),
    earlier('invalid', { metadata: { providerThinkingLevel: 'none' } })];
  const control = (effort: string) => ({ type: 'configuration_update', reasoning: { effort } });
  const body = () => JSON.parse(String(peer.mock.calls.at(-1)![1]?.body));
  expect(await provider.chat(messages, { thinking: 'xhigh' })).toMatchObject({ providerThinkingLevel: 'xhigh' });
  expect(body()).toMatchObject({ reasoning: { effort: 'medium', summary: 'auto' }, include: ['reasoning.encrypted_content'], input: [
    expect.objectContaining({ role: 'user' }), control('low'), expect.objectContaining({ role: 'assistant' }),
    expect.objectContaining({ role: 'assistant' }), expect.objectContaining({ role: 'assistant' }), control('xhigh'),
  ] });
  for (const thinking of ['off', undefined] as const) {
    expect((await provider.chat(messages, { thinking })).providerThinkingLevel).toBeUndefined();
    expect(body().reasoning).toBeUndefined();
    expect(body().input.filter((item: { type?: string }) => item.type === 'configuration_update')).toEqual([]);
  }
  class Derived extends providers.GitHubCopilotProvider {}
  const derived = new Derived({ type: owner, model }, async () => credential());
  expect((await derived.chat(messages, { thinking: 'high' })).providerThinkingLevel).toBeUndefined();
  expect(body().reasoning).toEqual({ effort: 'high', summary: 'auto' });
});

it.each(managedMessages)(
  'uses managed Copilot Messages effort on %s without splitting a tool pair', async model => {
    const seed = fixture.rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user')!.responseEvents;
    const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(seed));
    const provider = candidate(model), messages = history('agent', model), [user, call, result] = messages;
    call.metadata = { providerThinkingLevel: 'low' };
    const answer = (id: string, extra?: Partial<Message>): Message => ({ id, role: 'assistant', timestamp: new Date(4), content: id,
      provider: 'github-copilot', api: 'anthropic-messages', model, metadata: { providerThinkingLevel: 'max' }, ...extra });
    messages.push(answer('foreign-model', { model: 'claude-fable-5' }), answer('foreign-provider', { provider: 'anthropic' }),
      answer('foreign-api', { api: 'openai-responses' }), answer('failed', { metadata: { outputError: true, providerThinkingLevel: 'max' } }),
      answer('invalid', { metadata: { providerThinkingLevel: 'none' } }));
    const marker = messagesEffortMarker;
    const wire = () => JSON.parse(String(peer.mock.calls.at(-1)?.[1]?.body));
    const betas = () => new Headers(peer.mock.calls.at(-1)?.[1]?.headers).get('anthropic-beta');
    expect(await provider.chat(messages, { thinking: 'xhigh', cacheRetention: 'none' })).toMatchObject({ providerThinkingLevel: 'xhigh', model });
    expect(betas()).toBe(managedMessagesBetas);
    expect(wire()).toMatchObject({ output_config: { effort: 'low' }, thinking: { type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } } });
    expect(wire().messages).toEqual([{ role: 'user', content: user.content }, marker('low'),
      { role: 'assistant', content: [expect.objectContaining({ type: 'tool_use', id: call.toolCalls![0]!.id })] },
      { role: 'user', content: [expect.objectContaining({ type: 'tool_result', tool_use_id: result.toolCallId })] },
      ...['foreign-model', 'foreign-provider', 'foreign-api', 'invalid'].map(content => ({ role: 'assistant', content })), marker('xhigh')]);
    expect(JSON.stringify(wire().messages)).not.toContain('failed');
    expect((await provider.chat([user])).providerThinkingLevel).toBe('high');
    expect(wire().messages.at(-1)).toEqual(marker('high'));
    const off = await provider.chat(messages, { thinking: 'off' });
    if (model === 'claude-haiku-5.5') {
      expect(off.providerThinkingLevel).toBeUndefined();
      expect(wire().thinking).toEqual({ type: 'disabled' });
      expect(wire()).not.toHaveProperty('output_config');
      expect(wire().messages.every((row: { role: string }) => row.role !== 'system')).toBe(true);
    } else {
      expect(off.providerThinkingLevel).toBe('high');
      expect(wire().messages.at(-1)).toEqual(marker('high'));
    }
    class Derived extends providers.GitHubCopilotProvider {}
    expect((await new Derived({ type: 'github-copilot', model }, async () => credential()).chat([user], { thinking: 'xhigh' })).providerThinkingLevel).toBeUndefined();
    expect(wire().output_config).toEqual({ effort: 'xhigh' });
    expect(betas()).toBeNull();
  });

it('attributes Copilot Messages effort to the admitted wire marker after a request hook', async () => {
  const model = 'claude-fable-5.2', registry = new ExtensionRegistry(), manager = new SessionManager();
  const { id } = await manager.create({ cwd: process.cwd() });
  const seed = fixture.rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user')!.responseEvents;
  const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(seed));
  const signal = new AbortController().signal;
  let removeMarker = false;
  try {
    await registry.load('copilot-wire-effort-test', api => { api.before('before:provider:request', event => {
      const messages = event.payload.messages as Record<string, unknown>[];
      expect(messages.at(-1)).toEqual(messagesEffortMarker('low'));
      return { payload: { ...event.payload, messages: [...messages.slice(0, -1), ...(removeMarker ? [] : [messagesEffortMarker('medium')])] } };
    }); });
    const send = () => streamProviderTurn({ provider: candidate(model), providerName: 'github-copilot', model, messages: history('user', model),
      sessionId: id, sessionManager: manager, tools: [], thinking: 'low', extensionRegistry: registry, maxRetries: 0, signal,
      authorizeProviderTransport: async () => true, cacheWarming: 'off' });
    expect((await send()).providerThinkingLevel).toBe('medium');
    expect(JSON.parse(String(peer.mock.calls[0]?.[1]?.body)).messages.at(-1)).toEqual(messagesEffortMarker('medium'));
    removeMarker = true;
    expect((await send()).providerThinkingLevel).toBeUndefined();
    expect(JSON.parse(String(peer.mock.calls[1]?.[1]?.body)).messages.some((row: { role: string }) => row.role === 'system')).toBe(false);
  } finally { await registry.unloadAll(); }
});

it.each(['claude-fable-5', 'claude-fable-5.1', 'claude-fable-5.2', 'claude-haiku-5.5', 'claude-opus-4.8', 'claude-opus-5.5', 'claude-sonnet-5.5'])
  ('queues late native Copilot Messages instructions at assistant boundaries on %s', async model => {
    const seed = fixture.rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user')!.responseEvents;
    const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(seed));
    const [user, call, result] = history('agent', model);
    const system = (id: string, content: string): Message => ({ id, role: 'system', content, timestamp: new Date(4) });
    const assistant: Message = { ...call, id: 'completed', content: 'Assistant after result', toolCalls: [], metadata: { providerThinkingLevel: 'low' } };
    const messages = [system('head', 'Leading instruction'), user, call, system('between', 'Update after tool'), result, system('empty', ''),
      { ...assistant, id: 'discarded', content: '', metadata: { outputError: 'discarded' } }, { ...user, id: 'next', content: 'next user' },
      assistant, system('end', 'Final instruction')];
    const before = structuredClone(messages);
    const opts = { systemPrompt: 'Initial instruction', cacheRetention: 'long', thinking: 'high', tools } as const;
    expect(await candidate(model).chat(messages, opts)).toMatchObject({ model, api: 'anthropic-messages', content: 'ok' });
    const body = JSON.parse(String(peer.mock.calls.at(-1)?.[1]?.body));
    const text = (value: string) => ({ type: 'text', text: value });
    const managed = managedMessages.includes(model);
    expect(body.system).toEqual([text('Initial instruction'), { ...text('Leading instruction'), cache_control: { type: 'ephemeral', ttl: '1h' } }]);
    expect(body.messages).toEqual([
      { role: 'user', content: 'probe' }, { role: 'assistant', content: [{ type: 'tool_use', id: 'call_1', name: 'echo', input: { x: 1 } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', is_error: false, content: 'result' }] },
      { role: 'user', content: 'next user' }, { role: 'system', content: [text('Update after tool')] },
      ...(managed ? [messagesEffortMarker('low')] : []), { role: 'assistant', content: [text('Assistant after result')] },
      { role: 'system', content: [{ ...text('Final instruction'), cache_control: { type: 'ephemeral', ttl: '1h' } }] },
      ...(managed ? [messagesEffortMarker('high')] : []),
    ]);
    expect(body.tools).toHaveLength(1);
    expect(messages).toEqual(before);
  });

it.each(['claude-haiku-4.5', 'claude-opus-5', 'derived'])('keeps the existing folded Copilot Messages instructions on %s', async id => {
  const model = id === 'derived' ? 'claude-fable-5.2' : id;
  class Derived extends providers.GitHubCopilotProvider {}
  const provider = id === 'derived' ? new Derived({ type: 'github-copilot', model }, async () => credential()) : candidate(model);
  const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(fixture.rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user')!.responseEvents));
  await provider.chat([...history('user', model), { id: 'late', role: 'system', content: 'Late text', timestamp: new Date(2) }],
    { systemPrompt: 'Base text', cacheRetention: 'none' });
  const body = JSON.parse(String(peer.mock.calls.at(-1)?.[1]?.body));
  expect(body.system).toEqual([{ type: 'text', text: 'Base text' }, { type: 'text', text: 'Late text' }]);
  expect(body.messages).toEqual([{ role: 'user', content: 'probe' }]);
});

it('keeps foreground Copilot cache annotations without scheduling unpriced warming', async () => {
  const model = 'claude-haiku-5.5', providerName = 'github-copilot', provider = candidate(model);
  const manager = new SessionManager(), extensionRegistry = new ExtensionRegistry(), { id } = await manager.create();
  const seed = fixture.rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user')!.responseEvents;
  const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(seed));
  try {
    for (const retention of ['short', 'long'] as const) {
      await manager.addMessage(id, { role: 'user', content: `Ordinary ${retention} turn` });
      const answer = await streamProviderTurn({ provider, providerName, model, sessionId: id, sessionManager: manager, routeReason: 'user',
        messages: manager.get(id)!.messages, tools: [], extensionRegistry, cacheRetention: retention, cacheWarming: 'idle', thinking: 'off', maxRetries: 0 });
      expect(answer.content).toBe('ok');
      const body = JSON.parse(String(peer.mock.calls.at(-1)?.[1]?.body));
      expect(body.messages.findLast((row: { role: string }) => row.role === 'user').content.at(-1).cache_control)
        .toEqual({ type: 'ephemeral', ...(retention === 'long' ? { ttl: '1h' } : {}) });
      expect(body.thinking).toEqual({ type: 'disabled' });
      expect(getSessionCacheWarmingStatus(manager, id)).toEqual({ state: 'inactive', reason: 'cache lifetime unavailable or unsafe replay' });
    }
    expect(peer).toHaveBeenCalledTimes(2);
  } finally { await extensionRegistry.unloadAll(); }
});

it.each(['idle', 'refresh grant', 'changed tier', 'streaming long', 'unprofitable', 'explicit off', 'numeric thinking', 'idle long',
  'identical re-login', 'branch moved', 'changed Bearer', 'changed wire body', 'changed wire cap', 'failed warm'] as const)
  ('uses bounded Copilot cache replay for %s', async mode => {
    const root = await mkdtemp(join(tmpdir(), 'aih-copilot-cache-'));
    const providerName = 'github-copilot', model = mode === 'numeric thinking' ? 'claude-haiku-4.5' : 'claude-fable-5.2';
    const refresh = mode === 'refresh grant' || mode === 'changed tier';
    const grant: ProviderOAuthCredential = { ...credential(), expiresAt: Date.now() + (refresh ? 120_000 : 3_900_000),
      subscription: { provider: providerName, availableModelIds: [model] } };
    const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(join(root, 'credentials.enc'), 'synthetic-cache-warm-master') });
    const sessions = new SessionManager({ store: new JsonlSessionStore(join(root, 'sessions')) }), registry = new ExtensionRegistry();
    const { id } = await sessions.create({ cwd: root, model });
    const provider = candidate(model, async signal => {
      const value = (await credentials.resolve(providerName, { env: {}, subscriptionProvider: providerName, signal }))?.credential;
      return value?.type === 'oauth' ? value : undefined;
    });
    const events = fixture.rows.find(row => row.model === 'claude-fable-5.1' && row.case === 'user')!.responseEvents as Array<Record<string, unknown>>;
    const posted: Array<{ body: Record<string, unknown>; bearer: string | null }> = [];
    let token = grant.accessToken, exchanges = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (url === 'https://api.github.com/copilot_internal/v2/token') {
        exchanges++; token = mode === 'changed tier' ? 'tid=synthetic-cache;proxy-ep=proxy.business.githubcopilot.com' : 'disposable-cache-refreshed';
        return Response.json({ token, expires_at: Math.floor(Date.now() / 1000) + 3600 });
      }
      if (url === `https://api.${mode === 'changed tier' ? 'business' : 'individual'}.githubcopilot.com/models`) return Response.json({ data: [{ id: model, model_picker_enabled: true }] });
      expect(url).toBe('https://api.individual.githubcopilot.com/v1/messages?beta=true');
      const body = JSON.parse(String(init?.body)), bearer = new Headers(init?.headers).get('authorization');
      expect(bearer).toBe(`Bearer ${token}`); posted.push({ body, bearer });
      const warm = body.max_tokens === 1;
      if (warm && mode === 'failed warm') return new Response('synthetic unavailable', { status: 503 });
      const usage = warm ? { input_tokens: 0, cache_read_input_tokens: 300_000, output_tokens: 1 }
        : { input_tokens: mode === 'unprofitable' ? 8 : 300_000, output_tokens: 3 };
      return response(events.flatMap(event => {
        if (event.type === 'message_start') return [{ ...event, message: { ...event.message as object, usage } }];
        if (event.type === 'message_delta') return [{ ...event, usage, ...(warm ? { delta: { stop_reason: 'max_tokens' } } : {}) }];
        return warm && event.type === 'content_block_delta' ? [] : [event];
      }));
    });
    let mutate = false;
    await registry.load('copilot-cache-hooks', api => {
      api.before('before:provider:headers', event => { if (mutate && mode === 'changed Bearer') return { headers: { ...event.headers, authorization: 'Bearer another-synthetic-slot' } }; });
      api.before('before:provider:request', event => {
        if (mutate && mode === 'changed wire body') return { payload: { ...event.payload, system: [{ type: 'text', text: 'different prefix' }] } };
        if (mutate && mode === 'changed wire cap') return { payload: { ...event.payload, max_tokens: 4096 } };
      });
    });
    await credentials.load(); await credentials.setOAuth(providerName, grant);
    const user = (await sessions.addMessageWithId(id, { role: 'user', content: mode === 'unprofitable' ? 'small' : 'a synthetic prefix. '.repeat(60_000) }))!;
    const signal = new AbortController().signal;
    const retention = mode.endsWith('long') ? 'long' : 'short';
    const cacheWarming: CacheWarmingMode | undefined = mode === 'explicit off' ? 'off' : mode === 'streaming long' ? 'streaming' : undefined;
    const send = (messages: Message[]) => streamProviderTurn({ provider, providerName, model, routeReason: 'user', sessionId: id, sessionManager: sessions,
      messages, tools: [], signal, extensionRegistry: registry, authorizeProviderTransport: async () => true,
      maxTokens: 4096, thinking: 'low', cacheRetention: retention, cacheWarming, maxRetries: 0 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(Date, 'now').mockImplementation(() => vi.getMockedSystemTime()!.getTime());
    try {
      if (mode === 'streaming long') {
        const reply = await send(sessions.get(id)!.messages);
        await sessions.addMessage(id, { role: 'assistant', content: reply.content, provider: providerName, api: 'anthropic-messages', model,
          usage: { inputTokens: 300_000, outputTokens: 3 } });
      } else {
        await runToolLoop({ sessionId: id, sessionManager: sessions, extensionRegistry: registry, tools: [], signal,
          toolContext: { sessionManager: sessions, currentSessionId: id, notify() {} }, streamTurn: send });
      }
      expect(posted).toHaveLength(1);
      if (mode === 'identical re-login') await credentials.setOAuth(providerName, grant);
      if (mode === 'branch moved') await sessions.navigateTree(id, user);
      const context = sessions.getEffectiveContext(id);
      mutate = true;
      const warms = ['idle', 'refresh grant', 'streaming long'].includes(mode), schedules = !['explicit off', 'numeric thinking', 'idle long'].includes(mode);
      expect(getSessionCacheWarmingStatus(sessions, id).state).toBe(schedules ? 'scheduled' : 'inactive');
      const delay = retention === 'long' ? 3_240_000 : 270_000;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(posted).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      const receipts = async () => (await sessions.getRawEntries(id)).filter(entry => entry.type === 'custom' && entry.customType === 'provider.cache_warm');
      if (warms) {
        await vi.waitFor(async () => expect(await receipts()).toHaveLength(1));
        expect(posted[1]).toEqual({ body: { ...posted[0]!.body, max_tokens: 1 }, bearer: `Bearer ${token}` });
        expect((await receipts())[0]).toMatchObject({ data: { provider: providerName, model, usage: { cacheReadTokens: 300_000, outputTokens: 1 } } });
        expect(JSON.stringify(await receipts())).not.toContain('costUsd');
      } else {
        if (schedules) await vi.waitFor(() => expect(getSessionCacheWarmingStatus(sessions, id).state).toBe('inactive'));
        expect(await receipts()).toHaveLength(0);
      }
      expect(posted).toHaveLength(warms || mode === 'failed warm' ? 2 : 1);
      expect(exchanges).toBe(refresh ? 1 : 0);
      expect(sessions.getEffectiveContext(id)).toEqual(context);
    } finally { await disposeSessionCacheWarmers(sessions); vi.useRealTimers(); await registry.unloadAll(); await rm(root, { force: true, recursive: true }); }
  });

it('charges managed Copilot Messages effort before dispatch', async () => {
  const model = 'claude-fable-5.2', messages = history('user', model), peer = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
  await expect(streamProviderTurn({ provider: candidate(model), providerName: 'github-copilot', model, messages, tools: [],
    thinking: 'low', extensionRegistry: new ExtensionRegistry(), maxRetries: 0,
    contextBudget: { contextWindow: estimateCanonicalProviderRequest(messages).estimatedTokens + 1, reserveTokens: 0 },
  })).rejects.toMatchObject({ name: 'ProviderRequestContextError', kind: 'overflow' });
  expect(peer).not.toHaveBeenCalled();
});

it('charges the fixed-baseline Copilot control before transport admission', async () => {
  const model = 'gpt-6.1-sol', messages = history('user', model), peer = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
  await expect(streamProviderTurn({ provider: candidate(model), providerName: 'github-copilot', model, messages, tools: [],
    thinking: 'high', extensionRegistry: new ExtensionRegistry(), maxRetries: 0,
    contextBudget: { contextWindow: estimateCanonicalProviderRequest(messages).estimatedTokens + 1, reserveTokens: 0 },
  })).rejects.toMatchObject({ name: 'ProviderRequestContextError', kind: 'overflow' });
  expect(peer).not.toHaveBeenCalled();
});

it.each(['gpt-5.3-codex', 'mai-code-1.1-flash', 'mai-code-2', 'mai-code-2-flash', 'gpt-5-mini'])(
  'keeps native %s late developer text in place and preserves the tool pair', async model => {
    const provider = candidate(model), messages = history('agent', model);
    messages.push({ id: 'empty', role: 'system', content: '', timestamp: new Date(4) },
      { id: 'late', role: 'system', content: 'Late instruction', timestamp: new Date(5) });
    const before = structuredClone(messages);
    const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(fixture.rows.find(row => row.model === 'gpt-5-mini' && row.case === 'user')!.responseEvents));
    expect(await provider.chat(messages, { systemPrompt: 'Initial instruction', tools })).toMatchObject({ model, api: 'openai-responses' });
    const input = JSON.parse(String(peer.mock.calls[0]?.[1]?.body)).input;
    expect(input).toEqual([
      { role: 'developer', content: 'Initial instruction' }, { role: 'user', content: [{ type: 'input_text', text: 'probe' }] },
      { type: 'function_call', name: 'echo', call_id: 'call_1', arguments: '{"x":1}' },
      { type: 'function_call_output', call_id: 'call_1', output: 'result' },
      ...(model === 'gpt-5-mini' ? [{ role: 'developer', content: '' }] : []), { role: 'developer', content: 'Late instruction' },
    ]);
    expect(messages).toEqual(before);
  });

it.each([
  ['gemini-3.8-flash', 'max', 'high'], ['kimi-k3', 'xhigh', 'max'],
  ['gemini-4-argon', 'xhigh', 'high'], ['gemini-4-carbon', 'max', 'high'],
  ['gemini-4-hydrogen', 'xhigh', 'xhigh'], ['gemini-4-neon', 'xhigh', 'xhigh'], ['gemini-3.7-flash', 'high', undefined],
] as const)('maps Copilot Completions %s effort %s without sending an off value or granting derived policy', async (model, thinking, effort) => {
  const provider = candidate(model), messages = history('user-image', model);
  const events = fixture.rows.find(row => row.model === 'gemini-3.8-flash' && row.case === 'user')!.responseEvents;
  const peer = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(events));
  class Derived extends providers.GitHubCopilotProvider {}
  const derived = new Derived({ type: 'github-copilot', model }, async () => credential());
  await provider.streamChat(messages, () => {}, undefined, undefined, { thinking, maxTokens: 4096 });
  await provider.chat(messages, { thinking: 'off' });
  await provider.chat(messages);
  await derived.chat(messages, { thinking });
  expect(peer).toHaveBeenCalledTimes(4);
  const bodies = peer.mock.calls.map(([url, init]) => {
    expect(url).toBe('https://api.individual.githubcopilot.com/chat/completions');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model, messages: [{ role: 'user', content: [{ type: 'text', text: 'probe' }, { type: 'image_url', image_url: { url: image.url } }] }] });
    expect(body).not.toHaveProperty('store');
    return body;
  });
  expect(bodies[0].max_completion_tokens).toBe(4096);
  expect(bodies.map(body => body.reasoning_effort)).toEqual([effort, undefined, undefined, undefined]);
});

it.each([
  ['nested before flat', { completion_tokens_details: { reasoning_tokens: 3 }, reasoning_tokens: 2 }, 3],
  ['zero nested falls back', { completion_tokens_details: { reasoning_tokens: 0 }, reasoning_tokens: 2 }, 2],
  ['valid flat survives invalid nested', { completion_tokens_details: { reasoning_tokens: 30 }, reasoning_tokens: 2 }, 2],
  ['measured zero', { reasoning_tokens: 0 }, 0],
  ['invalid bounds ignored', { completion_tokens_details: { reasoning_tokens: -1 }, reasoning_tokens: 5.5 }, undefined],
  ['unreported stays absent', {}, undefined],
] as const)('reports a bounded Copilot Completions reasoning subset: %s', async (_label, fields, reasoningTokens) => {
  const model = 'gemini-4-neon', messages = history('user', model);
  const events = [{ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] },
    { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, prompt_tokens_details: { cached_tokens: 4 }, ...fields } }];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(events));
  const provider = candidate(model);
  const expected = { promptTokens: 6, completionTokens: 5, cacheReadTokens: 4, cacheWriteTokens: 0, totalTokens: 15 };
  const actual = await provider.chat(messages);
  expect(actual).toMatchObject({ model, api: 'openai-completions', content: 'ok' });
  expect(actual.usage).toEqual({ ...expected, ...(reasoningTokens === undefined ? {} : { reasoningTokens }) });
  class Derived extends providers.GitHubCopilotProvider {}
  const derived = new Derived({ type: 'github-copilot', model }, async () => credential());
  expect((await derived.chat(messages)).usage).toEqual(expected);
});

describe('Copilot Decisions', () => {
  const system = 'microsoft-decision-1', luna = 'gpt-6-luna-decisions';
  const subscription = (ids?: string[]): ProviderOAuthCredential => ({ ...credential(),
    accessToken: 'tid=disposable;proxy-ep=proxy.business.githubcopilot.com',
    subscription: { provider: 'github-copilot', availableModelIds: ['gpt-5-mini', luna, system], availableClassifierModelIds: ids } });
  const question = { approved: { type: 'boolean' as const, prompt: 'Approved?' } };
  it('uses the pinned routes and typed answers, including observed cache accounting and failed responses', async () => {
    const provider = new providers.GitHubCopilotProvider({ type: 'github-copilot', model: 'gpt-5-mini',
      baseUrl: 'https://unrelated.invalid', apiKey: 'not-the-account-token', customHeaders: { 'X-Api-Key': 'not-the-account-token' } }, async () => subscription([system, luna, 'unknown']));
    const peer = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected fixture request'));
    const sdk = new SpecializedModels(provider);
    expect(sdk.getAvailableOfType('classifier')).toEqual([]);
    expect(await provider.getAvailableModels()).toEqual(['gpt-5-mini']);
    expect(peer).not.toHaveBeenCalled();
    expect(sdk.getAvailableOfType('classifier')).toMatchObject([
      { id: luna, api: 'openai-decisions', imageInput: true, contextWindow: 872000 }, { id: system, api: 'typesafe-system-one', contextWindow: 32768 },
    ]);
    const usage = { input_tokens: 272001, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } };
    const answer = { approved: { value: true, probabilities: [{ value: true, probability: 0.75 }, { value: false, probability: 0.25 }] } };
    const images = [{ mediaType: 'image/png' as const, data: image.url.split(',')[1] }];
    await expect(sdk.classifyQuestions({ model: system, state: {}, questions: question, images })).rejects.toThrow('image');
    for (const model of [system, luna]) {
      const decisions = model === luna;
      peer.mockImplementationOnce(async (url, init) => {
        expect(String(url)).toBe(`https://api.business.githubcopilot.com/v1/${decisions ? 'decisions' : 'systemone'}`);
        expect(init).toMatchObject({ method: 'POST', redirect: 'manual' });
        const headers = new Headers(init?.headers);
        expect(headers.get('authorization')).toBe(`Bearer ${subscription().accessToken}`);
        expect(headers.get('editor-plugin-version')).toBe('copilot-chat/0.35.0');
        expect(headers.get('x-api-key')).toBeNull();
        expect(headers.get('x-initiator')).toBeNull();
        const body = JSON.parse(String(init?.body));
        if (decisions) {
          expect(body).toMatchObject({ model, input: [{ role: 'user', content: [{ type: 'input_text', text: '{"probe":true}' },
            { type: 'input_image', image_url: image.url }] }], questions: [{ name: 'approved', type: 'predicate' }] });
        } else expect(body).toEqual({ model, state: { probe: true }, questions: { approved: { type: 'noul', instructions: 'Approved?', criteria: { true: 'true', false: 'false' } } } });
        return Response.json({ id: 'gen-not-authorized', answers: decisions ? [{ name: 'approved', type: 'predicate', probability: 0.75 }]
          : { approved: { type: 'noul', noul: 0.75 } }, usage });
      });
      const onResponse = vi.fn();
      const result = await sdk.classifyQuestions({ model, state: { probe: true }, questions: question, ...(decisions ? { images } : {}) }, { onResponse });
      expect(onResponse).toHaveBeenCalledExactlyOnceWith({ status: 200 });
      expect(result).not.toHaveProperty('responseId');
      expect(result.answers).toEqual(answer);
      expect(result.usage).toMatchObject({ inputTokens: 271996, outputTokens: 2, cacheReadTokens: 4, cacheWriteTokens: 1, totalTokens: 272003 });
      expect(result.usage?.costUsd).toBeCloseTo(decisions ? 0.0544002 : 0.011423832, 12);
    }
    peer.mockResolvedValueOnce(Response.json({ answers: [], usage }));
    const error = await sdk.classifyQuestions({ model: luna, state: {}, questions: question }).catch(error => error);
    expect(error).toBeInstanceOf(SpecializedModelError);
    expect(error.usage.totalTokens).toBe(272003);
    peer.mockResolvedValueOnce(new Response('disposable private failure', { status: 503 }));
    await expect(sdk.classifyQuestions({ model: luna, state: {}, questions: question })).rejects.toThrow('Specialized model operation failed or was cancelled.');
    expect(peer).toHaveBeenCalledTimes(4);
  });

  it('retires a held classifier body with the subscription network lifetime', async () => {
    const scope = createProviderNetworkScope();
    const provider = new providers.GitHubCopilotProvider({ type: 'github-copilot', model: 'gpt-5-mini',
      [PROVIDER_NETWORK_SCOPE]: scope } as ProviderConfig, async () => subscription([system]));
    const cancel = vi.fn();
    let reading!: () => void;
    const started = new Promise<void>(resolve => { reading = resolve; });
    const peer = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new ReadableStream({
      pull() { reading(); return new Promise<void>(() => {}); }, cancel,
    }, { highWaterMark: 0 })));
    await provider.getAvailableModels();
    const pending = new SpecializedModels(provider).classifyQuestions({ model: system, state: {}, questions: question });
    const refused = expect(pending).rejects.toThrow();
    await started;
    await closeProviderNetworkDispatchers(scope, { permanent: true });
    await refused;
    expect(provider.getSpecializedModels()).toEqual([]);
    expect(cancel).toHaveBeenCalledOnce(); expect(peer).toHaveBeenCalledOnce();
  });

  it('fails closed without a current grant and never dispatches a selection across an account change', async () => {
    let current: ProviderOAuthCredential | undefined = subscription();
    const provider = candidate('gpt-5-mini', async () => current), sdk = new SpecializedModels(provider);
    const peer = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected fixture request'));
    const request = { model: system, state: {}, questions: question };
    await provider.getAvailableModels(); expect(sdk.getAvailableOfType('classifier')).toEqual([]);
    await expect(provider.classifyQuestions(request)).rejects.toThrow('not available');
    current = subscription([system]); await provider.getAvailableModels();
    current = { ...subscription([system]), refreshToken: 'disposable-different-account' };
    await expect(sdk.classifyQuestions(request)).rejects.toThrow('Specialized model operation failed or was cancelled.');
    current = subscription([]);
    await expect(sdk.classifyQuestions(request)).rejects.toThrow('Specialized model operation failed or was cancelled.');
    expect(sdk.getAvailableOfType('classifier')).toEqual([]);
    expect(peer).not.toHaveBeenCalled();
  });
});

describe('Copilot A/C/R transport', () => {
  it.each(continuation.rows.filter((row, index, rows) => rows.findIndex(other => other.api === row.api) === index))(
    'retains the typed HTTP 413 size refusal through $api without replay or public output', async row => {
      const provider = candidate(row.model), messages = history('user', row.model);
      const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        expect(String(url)).toBe(`https://api.individual.githubcopilot.com${row.seed.path}`);
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer disposable-copilot-routing-reference');
        return Response.json({ message: 'failed to parse request', code: '' }, { status: 413 });
      });
      await expect(provider.chat(messages)).rejects.toBeInstanceOf(ProviderContextOverflowError);
      const chunk = vi.fn(), complete = vi.fn();
      await expect(provider.streamChat(messages, chunk, complete)).rejects.toEqual(new ProviderContextOverflowError());
      expect(chunk).not.toHaveBeenCalled(); expect(complete).not.toHaveBeenCalled();
      expect(transport).toHaveBeenCalledTimes(2);
    });

  it('keeps signature-only indexed details on exact Copilot C history after credential replacement', async () => {
    const model = 'gemini-4-neon';
    let current = credential();
    const provider = candidate(model, async () => current);
    const first = { type: 'reasoning.text', text: 'synthetic reasoning', index: 0, signature: 'synthetic-index-zero' };
    const second = { type: 'reasoning.text', index: 1, signature: 'synthetic-index-one' };
    const detail = (reasoning_details: unknown[]) => ({ choices: [{ index: 0, delta: { reasoning_details }, finish_reason: null }] });
    const final = { choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] };
    const transport = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response([detail([first]), detail([second]), final]));
    const messages = history('user', model), chunks: unknown[] = [];
    let answer: providers.ChatResponse | undefined;
    await provider.streamChat(messages, (_text, event) => { chunks.push(event); }, value => { answer = value; });
    expect(JSON.stringify(chunks)).not.toContain('synthetic-index');
    const normalized = [first, { ...second, text: '' }];
    expect(JSON.parse(answer?.blocks?.find(block => block.type === 'reasoning')?.thinkingSignature ?? 'null')).toEqual(normalized);
    messages.push({ ...messages[0], id: 'assistant', role: 'assistant', content: answer!.content, blocks: answer!.blocks, model,
      provider: answer!.provider, api: answer!.api }, { ...messages[0], id: 'next', content: 'next' });
    current = { ...credential(), accessToken: 'disposable-replacement-bearer', refreshToken: 'disposable-replacement-grant' };
    transport.mockResolvedValueOnce(response([final]));
    await provider.chat(messages);
    const [url, init] = transport.mock.calls[1]!;
    expect(url).toBe('https://api.individual.githubcopilot.com/chat/completions');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${current.accessToken}`);
    expect(JSON.parse(String(init?.body)).messages.find((row: Message) => row.role === 'assistant')).toEqual({
      role: 'assistant', content: 'ok', reasoning_details: normalized,
    });
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it.each(continuation.rows)('captures and replays owned $api/$model/$lane without leaking foreign private content', async row => {
    const provider = candidate(row.model), transport = vi.spyOn(globalThis, 'fetch');
    const indexed = row.api === 'openai-completions' && row.lane === 'details';
    const blocks = indexed ? indexedCopilotArchiveBlocks(row.seed.blocks) : row.seed.blocks;
    const options: GitHubCopilotChatOptions = { systemPrompt: 'Copilot continuation system', tools: continuation.tools, maxTokens: 4096, cacheRetention: 'none' };
    let calls = 0;
    for (const streaming of [false, true]) {
      let produced: providers.ChatResponse | undefined;
      for (const request of [row.seed, ...row.cases]) {
        const messages = structuredClone(request.messages).map(message => ({ ...message, timestamp: new Date(message.timestamp) }));
        if ('name' in request && request.name === 'same') {
          expect(produced).toBeDefined();
          messages[1] = { ...messages[1], content: produced!.content, blocks: produced!.blocks, toolCalls: produced!.toolCalls,
            provider: produced!.provider, api: produced!.api, model: produced!.model };
        }
        const before = structuredClone({ messages, options });
        let posted: { url: string; body: unknown; headers: Headers } | undefined;
        transport.mockImplementationOnce(async (url, init) => {
          calls++;
          posted = { url: String(url), body: JSON.parse(String(init?.body)), headers: new Headers(init?.headers) };
          return response(row.seed.events);
        });
        let result: providers.ChatResponse | undefined;
        if (streaming) await provider.streamChat(messages, () => {}, async value => { await Promise.resolve(); result = value; }, undefined, options);
        else result = await provider.chat(messages, options);
        expect(result).toMatchObject({ provider: 'github-copilot', api: row.api, model: row.model, blocks });
        expect(result!.blocks).toEqual(blocks);
        expect(posted?.url).toBe('https://api.individual.githubcopilot.com' + request.path);
        const expected = structuredClone(request.body);
        expectedCurrentMessagesSchemas(expected, row.model, row.api, continuation.tools);
        expectedCurrentResponsesSchemas(expected, row.model);
        expectedManagedMessagesEffort(expected, row.model);
        // Only this case replaces the stored assistant with a fresh stream result.
        if (indexed && 'name' in request && request.name === 'same') expected.messages = indexedCopilotArchiveHistory(expected.messages as Record<string, unknown>[]);
        if (row.api === 'anthropic-messages' && 'name' in request && request.name === 'expurgated') {
          // Deliberate privacy divergence: the SDK emits a redacted block with no data after expurgation.
          // Never repair/replay that missing opaque payload. Preserve the unmodified capture in the fixture.
          const assistant = (expected.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>).find(message => message.role === 'assistant')!;
          expect(assistant.content.filter(block => block.type === 'redacted_thinking')).toEqual([{ type: 'redacted_thinking' }]);
          assistant.content = assistant.content.filter(block => block.type !== 'redacted_thinking');
        }
        expect(posted?.body, 'name' in request ? request.name : 'seed').toEqual(expected);
        for (const [key, value] of Object.entries(request.headers)) expect(posted?.headers.get(key)).toBe(value);
        if (managedMessages.includes(row.model)) expect(posted?.headers.get('anthropic-beta')).toBe(managedMessagesBetas);
        expect(posted?.headers.get('x-api-key')).toBeNull();
        expect({ messages, options }).toEqual(before);
        produced ??= result;
      }
    }
    expect(calls).toBe(18);
  });
  it.each(continuation.rows.filter((row, index, rows) => rows.findIndex(other => other.api === row.api && other.lane === row.lane) === index))(
    'does not grant $api/$lane replay to subclasses or writable ownership fields', async row => {
      class Derived extends providers.GitHubCopilotProvider {}
      const forged = new Derived({ type: 'github-copilot', model: row.model }, async () => credential());
      Object.assign(forged, { constructor: providers.GitHubCopilotProvider, ownsReplay: true, ownsNativeProfiles: true, ownsGitHubCopilotReplay: true });
      const request = row.cases.find(item => item.name === 'same')!;
      const messages = request.messages.map(message => ({ ...structuredClone(message), timestamp: new Date(message.timestamp) }));
      const transport = vi.spyOn(globalThis, 'fetch');
      for (const streaming of [false, true]) {
        let posted = '', result: providers.ChatResponse | undefined;
        transport.mockImplementationOnce(async (_url, init) => { posted = String(init?.body); return response(row.seed.events); });
        const run = streaming ? forged.streamChat(messages, () => {}, value => { result = value; }) : forged.chat(messages).then(value => { result = value; });
        if (row.lane === 'details') await expect(run).rejects.toThrow(); else await run;
        expect(posted).not.toMatch(/opaque-copilot|encrypted_content|redacted_thinking|reasoning_details/u);
        expect(JSON.stringify(result) ?? '').not.toMatch(/opaque-copilot|thinkingSignature|textSignature/u);
      }
      expect(transport).toHaveBeenCalledTimes(2);
    });

  it.each(continuation.rows.filter((row, index, rows) => rows.findIndex(other => other.api === row.api) === index))(
    'keeps private $api streams incomplete until terminal success and awaits the final consumer', async row => {
      const provider = candidate(row.model), completed = vi.fn(), chunks: unknown[] = [];
      const transport = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(row.seed.events.slice(0, -1)));
      await expect(provider.streamChat([], (_text, event) => { chunks.push(event); }, completed)).rejects.toThrow();
      expect(completed).not.toHaveBeenCalled();
      expect(JSON.stringify(chunks)).not.toContain('opaque-copilot');
      transport.mockResolvedValueOnce(response(row.seed.events));
      let settled = false;
      await expect(provider.streamChat([], () => {}, async () => { await Promise.resolve(); settled = true; throw new Error('consumer rejection'); })).rejects.toThrow();
      expect(settled).toBe(true);
      expect(transport).toHaveBeenCalledTimes(2);
    });

  it.each([
    { api: 'anthropic-messages', kind: 'redacted' }, { api: 'anthropic-messages', kind: 'signature' },
    { api: 'openai-completions', kind: 'details' }, { api: 'openai-responses', kind: 'encrypted' },
  ])('does not publish private-only $api/$kind producers', async ({ api, kind }) => {
    const row = continuation.rows.find(row => row.api === api)!, provider = candidate(row.model);
    let frames: unknown[];
    if (api === 'anthropic-messages') frames = [row.seed.events[0],
      { type: 'content_block_start', index: 0, content_block: kind === 'signature'
        ? { type: 'thinking', thinking: '', signature: 'opaque-copilot-only' } : { type: 'redacted_thinking', data: 'opaque-copilot-only' } },
      { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' }];
    else if (api === 'openai-completions') frames = [
      { choices: [{ index: 0, delta: { reasoning_details: [{ type: 'reasoning.encrypted', data: 'opaque-copilot-only' }] }, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }];
    else {
      const item = { type: 'reasoning', id: 'rs_private', summary: [], encrypted_content: 'opaque-copilot-only' };
      frames = [{ type: 'response.created', response: { id: 'resp_private', status: 'in_progress', output: [] } },
        { type: 'response.output_item.added', output_index: 0, item }, { type: 'response.output_item.done', output_index: 0, item },
        { type: 'response.completed', response: { id: 'resp_private', status: 'completed', output: [item] } }];
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(frames));
    const completed = vi.fn();
    await expect(provider.streamChat([], () => {}, completed)).rejects.toThrow();
    expect(completed).not.toHaveBeenCalled();
    await expect(provider.chat([])).rejects.toThrow();
  });

  it.each(models.filter(model => fixture.rows.some(row => row.model === model.id)))('posts whole archived bodies and awaits both facades for $id', async model => {
    const provider = candidate(model.id);
    const transport = vi.spyOn(globalThis, 'fetch');
    let calls = 0;
    for (const row of fixture.rows.filter(row => row.model === model.id)) for (const stream of [false, true]) {
      const messages = history(row.case, model.id), options: GitHubCopilotChatOptions = { systemPrompt: 'Follow instructions', tools,
        ...(row.case === 'default' ? {} : { maxTokens: row.case === 'thinking' ? 4096 : 64, cacheRetention: 'none', toolChoice: 'auto' }),
        ...(row.case === 'thinking' ? { thinking: 'high', ...(model.api === 'anthropic-messages' ? { thinkingBudgets: { high: 1024 } } : {}) } : {}) };
      const before = structuredClone({ messages, options });
      transport.mockImplementationOnce(async (url, init) => {
        calls++;
        expect(String(url)).toBe('https://api.individual.githubcopilot.com' + row.expectedPath);
        expect(init?.method).toBe('POST');
        const expected = structuredClone(row.expectedBody);
        expectedCurrentMessagesSchemas(expected, model.id, model.api, tools);
        expectedCurrentResponsesSchemas(expected, model.id);
        expectedManagedMessagesEffort(expected, model.id);
        if (row.case === 'thinking' && ['gemini-3.8-flash', 'kimi-k3'].includes(model.id)) expected.reasoning_effort = 'high';
        if (row.case === 'thinking' && ['gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol', 'gpt-6.1-sol'].includes(model.id)) {
          expected.reasoning = { effort: 'medium', summary: 'auto' };
          (expected.input as unknown[]).push({ type: 'configuration_update', reasoning: { effort: 'high' } });
        }
        expect(JSON.parse(String(init?.body))).toEqual(expected);
        const headers = new Headers(init?.headers);
        for (const [key, value] of Object.entries(row.expectedHeaders)) expect(headers.get(key)).toBe(value);
        if (managedMessages.includes(model.id)) expect(headers.get('anthropic-beta')).toBe(managedMessagesBetas);
        expect(headers.get('x-api-key')).toBeNull();
        return response(row.responseEvents);
      });
      let result: providers.ChatResponse | undefined;
      if (!stream) result = await provider.chat(messages, options);
      else await provider.streamChat(messages, () => {}, async value => { await Promise.resolve(); result = value; }, undefined, options);
      expect(result).toMatchObject({ content: 'ok', provider: 'github-copilot', api: model.api, model: model.id,
        usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 } });
      expect({ messages, options }).toEqual(before);
    }
    expect(calls).toBe(12);
  });

  it.each(['anthropic-messages', 'openai-completions', 'openai-responses'])(
    'refuses invalid explicit %s output caps before inference', async api => {
      const model = models.find(model => model.api === api)!, provider = candidate(model.id);
      const row = fixture.rows.find(row => row.model === model.id)!;
      const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(row.responseEvents));
      for (const maxTokens of [0, -1, 1.5, NaN, Infinity, model.maxTokens + 1]) for (const streaming of [false, true]) {
        const options = { maxTokens, thinking: 'off' as const };
        const completed = vi.fn();
        await expect(streaming ? provider.streamChat([], () => {}, completed, undefined, options) : provider.chat([], options)).rejects.toThrow('GitHub Copilot request failed.');
        expect(completed).not.toHaveBeenCalled();
      }
      expect(transport).not.toHaveBeenCalled();
    });

  it('bounds the Copilot numeric budget by the exact output cap and final answer reserve', async () => {
    const model = models.find(model => model.api === 'anthropic-messages' && !model.compat?.forceAdaptiveThinking)!;
    const provider = candidate(model.id), row = fixture.rows.find(row => row.model === model.id)!;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(row.responseEvents));
    for (const maxTokens of [1024, 1025, 2047]) for (const streaming of [false, true]) {
      const options: GitHubCopilotChatOptions = { maxTokens, thinking: 'high', thinkingBudgets: { high: 0 } };
      await expect(streaming ? provider.streamChat([], () => {}, undefined, undefined, options) : provider.chat([], options)).rejects.toThrow('GitHub Copilot request failed.');
    }
    expect(transport).not.toHaveBeenCalled();
    for (const [maxTokens, high, budget] of [[2048, 0, 1024], [2048, Number.MAX_SAFE_INTEGER, 1024], [4096, 100000, 3072]] as const) {
      const options: GitHubCopilotChatOptions = { maxTokens, thinking: 'high', thinkingBudgets: { high } }, before = structuredClone(options);
      for (const streaming of [false, true]) {
        if (streaming) await provider.streamChat([], () => {}, undefined, undefined, options); else await provider.chat([], options);
        const body = JSON.parse(String(transport.mock.calls.at(-1)?.[1]?.body));
        expect(body.max_tokens).toBe(maxTokens);
        expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: budget, display: 'summarized' });
      }
      expect(options).toEqual(before);
    }
  });

  it('maps explicit Copilot A/R logical efforts without changing omitted or off requests', async () => {
    const transport = vi.spyOn(globalThis, 'fetch');
    for (const [id, thinking, effort] of [
      ['claude-sonnet-4.6', 'minimal', 'low'], ['claude-opus-4.7', 'xhigh', 'xhigh'],
      ['gpt-5-mini', 'minimal', 'low'], ['gpt-5-mini', 'max', 'high'], ['gpt-6-astra', 'minimal', 'low'],
    ] as const) {
      const model = models.find(model => model.id === id)!, provider = candidate(id), row = fixture.rows.find(row => row.model === id)!;
      transport.mockImplementation(async () => response(row.responseEvents));
      for (const streaming of [false, true]) {
        const options: GitHubCopilotChatOptions = { thinking, maxTokens: 4096 };
        if (streaming) await provider.streamChat([], () => {}, undefined, undefined, options); else await provider.chat([], options);
        const body = JSON.parse(String(transport.mock.calls.at(-1)?.[1]?.body));
        expect(model.api === 'anthropic-messages' ? body.output_config.effort : body.reasoning.effort).toBe(id === 'gpt-6-astra' ? 'medium' : effort);
        if (id === 'gpt-6-astra') expect(body.input).toEqual([{ type: 'configuration_update', reasoning: { effort } }]);
        expect(options.thinking).toBe(thinking);
      }
      for (const thinking of [undefined, 'off'] as const) {
        await provider.chat([], { thinking });
        const body = JSON.parse(String(transport.mock.calls.at(-1)?.[1]?.body));
        expect(body.reasoning).toBeUndefined(); expect(body.output_config).toBeUndefined();
      }
      const count = transport.mock.calls.length;
      await expect(provider.chat([], { thinking: 'invalid' as GitHubCopilotChatOptions['thinking'] })).rejects.toThrow('GitHub Copilot request failed.');
      expect(transport).toHaveBeenCalledTimes(count);
    }
  });

  it('resolves the current credential for each turn and refuses withdrawn model access before transport', async () => {
    const access = credential(); let current: ProviderOAuthCredential | undefined = access;
    const source = vi.fn(async () => current), provider = candidate(models[0].id, source);
    const transport = vi.spyOn(globalThis, 'fetch');
    const row = fixture.rows.find(row => row.model === models[0].id && row.case === 'user')!;
    transport.mockResolvedValueOnce(response(row.responseEvents));
    await provider.chat(history('user', models[0].id));
    current = { ...access, subscription: { provider: 'github-copilot', availableModelIds: [] } };
    await expect(provider.chat(history('user', models[0].id))).rejects.toThrow('GitHub Copilot');
    current = undefined;
    await expect(provider.chat(history('user', models[0].id))).rejects.toThrow('GitHub Copilot');
    expect(source).toHaveBeenCalledTimes(3); expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each(['anthropic-messages', 'openai-completions', 'openai-responses'])('does not expose arbitrary response-frame fields as %s diagnostics', async api => {
    const model = models.find(model => model.api === api)!;
    const provider = candidate(model.id), row = fixture.rows.find(row => row.model === model.id)!;
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(row.responseEvents.map(event => ({ ...(event as object), private_carrier: 'opaque-private-value' }))));
    const events: unknown[] = [];
    await provider.streamChat(history('user', model.id), (text, event) => { events.push({ text, event }); });
    const expected: Array<{ text: string; event: { type: string; data?: string } }> = [{ text: 'ok', event: { type: 'text_delta', data: 'ok' } }];
    if (api === 'anthropic-messages') expected.unshift({ text: '', event: { type: 'message_start' } });
    expect(events).toEqual(expected);
  });

  it('refuses pre-aborted calls and stops publication when a chunk consumer cancels', async () => {
    const source = vi.fn(async () => credential()), provider = candidate(models[0].id, source);
    const transport = vi.spyOn(globalThis, 'fetch');
    await expect(provider.chat([], { signal: AbortSignal.abort() })).rejects.toThrow('cancelled');
    expect(source).not.toHaveBeenCalled(); expect(transport).not.toHaveBeenCalled();
    const row = fixture.rows.find(row => row.model === models[0].id)!;
    transport.mockResolvedValueOnce(response(row.responseEvents));
    const controller = new AbortController(), complete = vi.fn();
    await expect(provider.streamChat(history('user', models[0].id), () => { controller.abort(); }, complete, undefined, { signal: controller.signal })).rejects.toThrow('cancelled');
    expect(complete).not.toHaveBeenCalled();
  });

  it('retires discovery held in credential resolution across a scope reset', async () => {
    const scope = createProviderNetworkScope();
    let release!: (value: ProviderOAuthCredential) => void, signal: AbortSignal | undefined;
    const held = new Promise<ProviderOAuthCredential>(resolve => { release = resolve; });
    let reads = 0;
    const source = vi.fn(async (value?: AbortSignal) => { signal = value; return ++reads === 1 ? held : credential(); });
    const provider = new providers.GitHubCopilotProvider(Object.assign({ type: 'github-copilot', model: models[0].id }, { [PROVIDER_NETWORK_SCOPE]: scope }), source);
    const transport = vi.spyOn(globalThis, 'fetch');
    const pending = provider.getAvailableModels().catch((error: unknown) => error);
    try {
      await vi.waitFor(() => expect(source).toHaveBeenCalledTimes(1));
      await closeProviderNetworkDispatchers(scope); release(credential());
      expect(await pending).toBeInstanceOf(Error); expect(signal?.aborted).toBe(true);
      expect(await provider.getAvailableModels()).toEqual(models.map(model => model.id).filter(id => !['claude-opus-5', 'gpt-5.6-terra'].includes(id)));
      expect(transport).not.toHaveBeenCalled(); expect(source).toHaveBeenCalledTimes(2);
    } finally { release(credential()); await pending; await closeProviderNetworkDispatchers(scope, { permanent: true }); }
  });

  it('retires publication held in a chunk consumer across a scope reset', async () => {
    const scope = createProviderNetworkScope(), model = models[0].id;
    const provider = new providers.GitHubCopilotProvider(Object.assign({ type: 'github-copilot', model }, { [PROVIDER_NETWORK_SCOPE]: scope }), async () => credential());
    const row = fixture.rows.find(row => row.model === model)!;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response(row.responseEvents));
    let reached!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => { reached = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
    const completed = vi.fn(), failed = vi.fn(), chunks: string[] = [];
    const pending = provider.streamChat(history('user', model), async text => { chunks.push(text); reached(); await held; }, completed, failed);
    try {
      await started; await closeProviderNetworkDispatchers(scope); release(); await pending;
      expect(completed).not.toHaveBeenCalled(); expect(failed).toHaveBeenCalledTimes(1);
      expect(failed.mock.calls[0]![0]).toMatchObject({ message: 'GitHub Copilot request cancelled.' });
      expect(chunks).toHaveLength(1);
      expect((await provider.chat(history('user', model))).content).toBe('ok'); expect(transport).toHaveBeenCalledTimes(2);
    } finally { release(); await pending; await closeProviderNetworkDispatchers(scope, { permanent: true }); }
  });

  it.each([
    ...models.filter((row, index, rows) => rows.findIndex(other => other.api === row.api) === index).map(model => ({ ...model, retirement: 'scope' })),
    { ...models.find(model => model.api === 'openai-responses')!, retirement: 'caller' },
  ])('cancels the owned $api inference body on $retirement retirement without awaiting hostile cancellation', async model => {
      const scope = createProviderNetworkScope(), caller = new AbortController(), cancelled = vi.fn(() => new Promise<void>(() => undefined));
      const source = vi.fn(async (_signal?: AbortSignal) => credential());
      const provider = new providers.GitHubCopilotProvider(Object.assign({ type: 'github-copilot', model: model.id }, { [PROVIDER_NETWORK_SCOPE]: scope }), source);
      let reached!: () => void, finish!: () => void, upstream: AbortSignal | null | undefined;
      const reading = new Promise<void>(resolve => { reached = resolve; });
      const transport = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
        upstream = init?.signal;
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new TextEncoder().encode('data: ')); finish = () => controller.close(); },
          pull() { reached(); return new Promise<void>(() => undefined); }, cancel: cancelled,
        }), { headers: { 'content-type': 'text/event-stream' } });
      });
      const chunk = vi.fn(), completed = vi.fn(), failed = vi.fn();
      const pending = provider.streamChat(history('user', model.id), chunk, completed, failed, { signal: caller.signal });
      try {
        await reading;
        if (model.retirement === 'caller') caller.abort(); else await closeProviderNetworkDispatchers(scope);
        expect(upstream?.aborted).toBe(true); expect(caller.signal.aborted).toBe(model.retirement === 'caller');
        await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce()); await pending;
        expect(chunk).not.toHaveBeenCalled(); expect(completed).not.toHaveBeenCalled(); expect(failed).toHaveBeenCalledOnce();
        expect(failed.mock.calls[0]![0]).toMatchObject({ message: 'GitHub Copilot request cancelled.' });
        expect(source.mock.calls[0]![0]).toBe(caller.signal);
        const row = fixture.rows.find(row => row.model === model.id && row.case === 'user')!;
        transport.mockResolvedValueOnce(response(row.responseEvents));
        const next = caller.signal.aborted ? new AbortController() : caller;
        expect((await provider.chat(history('user', model.id), { signal: next.signal })).content).toBe('ok');
        expect(transport).toHaveBeenCalledTimes(2); expect(cancelled).toHaveBeenCalledOnce();
      } finally {
        try { finish(); } catch { /* Already cancelled streams are closed. */ }
        await pending; await closeProviderNetworkDispatchers(scope, { permanent: true });
      }
    });

  it('does not claim an ordinary response body from its consumer based on a subscription label', async () => {
    const scope = createProviderNetworkScope(), cancelled = vi.fn();
    class OrdinaryConsumer extends providers.OpenAiProvider { ownedResponse(): Promise<Response> { return this.request('https://ordinary.test'); } }
    const provider = new OrdinaryConsumer(Object.assign({ type: 'github-copilot', model: models[0].id, httpIdleTimeoutMs: 0, requestTimeoutMs: 0 }, { [PROVIDER_NETWORK_SCOPE]: scope }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('{"ok":true}')); controller.close(); }, cancel: cancelled,
    })));
    try {
      const owned = await provider.ownedResponse(); await closeProviderNetworkDispatchers(scope);
      expect(cancelled).not.toHaveBeenCalled(); expect(await owned.json()).toEqual({ ok: true });
    } finally { await closeProviderNetworkDispatchers(scope, { permanent: true }); }
  });

  it('awaits completion rejection and refuses incomplete streams without success', async () => {
    const provider = candidate(models[0].id), row = fixture.rows.find(row => row.model === models[0].id)!;
    const transport = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(row.responseEvents));
    await expect(provider.streamChat(history('user', models[0].id), () => {}, async () => { await Promise.resolve(); throw new Error('consumer failure'); }))
      .rejects.toThrow();
    transport.mockResolvedValueOnce(response(row.responseEvents.slice(0, 1)));
    const completed = vi.fn();
    await expect(provider.streamChat(history('user', models[0].id), () => {}, completed)).rejects.toThrow();
    expect(completed).not.toHaveBeenCalled();
  });
});
