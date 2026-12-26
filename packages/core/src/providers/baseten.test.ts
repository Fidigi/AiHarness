import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { JsonlSessionStore, SessionManager } from '../sessions/session-manager.js';
import { serializeSessionForExport } from '../sessions/serialization.js';
import { getCompactionModelMessages } from '../sessions/compaction-model-messages.js';
import { getSummaryModelMessages } from '../sessions/summary-model-messages.js';
import { CredentialRedactor } from './credentials.js';
import { ExtensionRegistry } from '../extensions/extension-registry.js';
import { runToolLoop } from '../agent/tool-loop.js';
import { streamProviderTurn } from '../agent/provider-turn.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as providers from './index.js';
import { getProviderPublishedModel } from './provider-model-metadata.js';
import { getSupportedThinkingLevels } from './model-metadata.js';
import { collectProviderModelCatalog } from './model-catalog.js';
import { SpecializedModels } from './specialized-models.js';
import type { Message } from '../types/index.js';

const flash = 'deepseek-ai/DeepSeek-V4-Flash-0731', kimi = 'moonshotai/Kimi-K2.6', combined = 'zai-org/GLM-5.2';
const additions = ['deepseek-ai/DeepSeek-V4.1-Flash-1017', 'deepseek-ai/DeepSeek-V4.1-Flash-1017-Fast', 'meta-models/muse-spark-open',
  'moonshotai/Kimi-K3.1-Pro', 'nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B', 'reflection/Beam-1.0', 'zai-org/GLM-5.4'];
const ids = [flash, 'deepseek-ai/DeepSeek-V4-Pro', 'deepseek-ai/DeepSeek-V4-Pro-0813', 'deepseek-ai/DeepSeek-V4.1-Flash', 'deepseek-ai/DeepSeek-V4.1-Flash-Fast', 'moonshotai/Kimi-K2.5', kimi, 'moonshotai/Kimi-K2.7-Code', 'moonshotai/Kimi-K3', 'nvidia/Nemotron-120B-A12B', 'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B', 'openai/gpt-oss-120b', 'thinkingmachines/inkling', 'thinkingmachines/inkling-small', 'zai-org/GLM-4.7', 'zai-org/GLM-5', 'zai-org/GLM-5.1', combined, 'zai-org/GLM-5.2-Fast', 'zai-org/GLM-5.3', 'zai-org/GLM-5.3-Fast', 'zai-org/GLM-5.3-Flash', ...additions];
const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
import { indexedCapture } from '../../../../tests/fixtures/indexed-completion-capture.mjs';
const completions = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/baseten-continuation-reference-completions.json', import.meta.url), 'utf8'));
const completionModels: string[] = completions.rows.map((row: { model: string }) => row.model);
const message: Message = { id: 'input', role: 'user', content: 'Hello', timestamp: new Date(0) };
const servers: Server[] = [];
afterEach(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } });
async function fixture(events?: unknown[] | { C?: unknown[] }, reply?: Record<string, unknown>) {
  const calls: Array<{ url?: string; headers: import('node:http').IncomingHttpHeaders; body: Record<string, any> }> = [];
  const server = createServer(async (request, response) => {
    let text = ''; for await (const chunk of request) text += chunk;
    const body = JSON.parse(text); calls.push({ url: request.url, headers: request.headers, body });
    const usage = { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } };
    if (body.stream) { response.setHeader('content-type', 'text/event-stream'); response.end(((Array.isArray(events) ? events : events?.C) ?? [{ choices: [{ delta: { reasoning_content: 'Thought', content: 'Ready' }, finish_reason: 'stop' }] }, { choices: [], usage }]).map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n'); }
    else response.end(JSON.stringify(reply?.C ?? reply ?? { choices: [{ message: { content: 'Ready', reasoning_content: 'Thought' }, finish_reason: 'stop' }], usage }));
  });
  servers.push(server); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return { calls, baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/owned%2Fbaseten/v1` };
}

describe('explicit native Baseten C SDK', () => {
  it.each(completionModels)('compares independently bound whole private Baseten C bodies and typed carriers for %s', async model => {
    const reference = completions.rows.find((row: { model: string }) => row.model === model), events = { C: reference.seedResponseEvents }, replies = { C: reference.syntheticJsonResponse };
    const { calls, baseUrl } = await fixture(events, replies);
    for (const facade of ['chat', 'stream']) {
      const provider = new providers.BasetenProvider({ type: 'baseten', model, apiKey: 'disposable-baseten-c', baseUrl }), user: Message = { id: 'c-u', role: 'user', content: 'probe', timestamp: new Date(0) };
      const options: providers.ChatOptions = { ...reference.options, model, systemPrompt: 'owned Baseten C reference system', tools: completions.tools };
      const expected = (body: Record<string, unknown>) => { const value: Record<string, unknown> = { ...structuredClone(body), stream: facade === 'stream' }; if (facade === 'chat') delete value.stream_options; return value; };
      const invoke = async (messages: Message[], selected = options) => {
        if (facade === 'chat') return provider.chat(messages, selected); let complete: providers.ChatResponse | undefined;
        await provider.streamChat(messages, (text, event) => { expect(text + JSON.stringify(event ?? {})).not.toMatch(/opaque-baseten-c-|private summary|IGNORED_PRIVATE/); }, value => { complete = value; }, error => { throw error; }, selected); expect(complete).toBeDefined(); return complete!;
      };
      events.C = reference.seedResponseEvents; replies.C = reference.syntheticJsonResponse;
      const first = await invoke([user]); expect(first).toMatchObject({ provider: 'baseten', api: 'openai-completions', model, content: 'leftright!', reasoning: 'firstsecond' }); expect(first.blocks).toEqual(indexedCapture(reference, facade).expectedBlocks); expect(first.toolCalls).toEqual(reference.expectedToolCalls); expect(calls.at(-1)!.body).toEqual(expected(reference.expectedInitialBody));
      events.C = reference.rawSeed.responseEvents; replies.C = reference.rawSeed.syntheticJsonResponse;
      const raw = await invoke([user]); expect(raw.blocks).toEqual(reference.rawSeed.expectedBlocks); expect(raw.toolCalls).toEqual(reference.expectedToolCalls); expect(calls.at(-1)!.body).toEqual(expected(reference.expectedInitialBody));
      for (const projection of reference.cases) {
        const source: Message = { id: 'c-a', role: 'assistant', content: first.content, timestamp: new Date(0), ...projection.source, blocks: structuredClone(projection.blocks), toolCalls: structuredClone(projection.toolCalls), ...(projection.failed ? { metadata: { outputError: 'Failed Baseten C producer' } } : {}) };
        const result: Message[] = projection.toolResult ? [{ id: 'c-r', role: 'tool', name: 'echo', toolCallId: projection.toolResult.toolCallId, content: projection.toolResult.content.map((block: { text: string }) => block.text).join('\n'), isError: projection.toolResult.isError, timestamp: new Date(0) }] : [];
        const history = [user, source, ...result, { ...user, id: 'c-next', content: 'continue' }], before = structuredClone(history); events.C = projection.responseEvents; replies.C = projection.syntheticJsonResponse;
        expect((await invoke(history)).content).toBe('ok'); expect(calls.at(-1)!.body).toEqual(expected(projection.expectedBody)); expect(history).toEqual(before);
      }
      const withSystem: Message[] = [{ id: 'c-sys', role: 'system', content: 'Leading system', timestamp: new Date(0) }, user], systemBefore = structuredClone(withSystem);
      await invoke(withSystem, { ...options, systemPrompt: undefined }); expect(calls.at(-1)!.body).toEqual({ ...expected(reference.expectedInitialBody), messages: [{ role: 'system', content: 'Leading system' }, { role: 'user', content: 'probe' }] });
      await invoke(withSystem); expect(calls.at(-1)!.body).toEqual({ ...expected(reference.expectedInitialBody), messages: [{ role: 'system', content: 'owned Baseten C reference system\n\nLeading system' }, { role: 'user', content: 'probe' }] }); expect(withSystem).toEqual(systemBefore);
      const root = await mkdtemp(path.join(os.tmpdir(), 'aih-baseten-c-replay-')), credential = 'sensitive', redactor = new CredentialRedactor([credential, 'disposable-baseten-c']);
      const redactText = (value: string) => redactor.redact(value), redactJson = <T>(value: T): T => redactor.redactJson(value);
      const manager = new SessionManager({ store: new JsonlSessionStore(root), redactText, redactJson }), session = await manager.create({ title: 'Baseten C private replay' }), registry = new ExtensionRegistry(), same = indexedCapture(reference, facade).expectedBody.messages;
      const finalBlocks = [{ type: 'text', text: 'ok' }], finalItem = { role: 'assistant', content: 'ok' }, native = () => calls.at(-1)!.body.messages; let effects = 0;
      await registry.load('echo', api => api.registerTool({ name: 'echo', description: 'Echo', execute: () => { effects++; events.C = reference.cases[0].responseEvents; replies.C = reference.cases[0].syntheticJsonResponse; return { content: 'result' }; } })); events.C = reference.seedResponseEvents; replies.C = reference.syntheticJsonResponse;
      try {
        await manager.addMessage(session.id, { role: 'user', content: 'probe' });
        await runToolLoop({ sessionManager: manager, sessionId: session.id, extensionRegistry: registry, provider: 'baseten', tools: completions.tools, toolContext: { sessionManager: manager, notify: () => {} }, redactText,
          streamTurn: messages => facade === 'chat' ? provider.chat(messages, options) : streamProviderTurn({ provider, providerName: 'baseten', model, messages, tools: completions.tools, systemPrompt: options.systemPrompt, extensionRegistry: registry, maxRetries: 0, maxTokens: 64, thinking: options.thinking, cacheRetention: 'none', redactText, redactJson, createTextRedactor: () => redactor.createStream() }) });
        expect(effects).toBe(1); expect(native()).toEqual(redactJson(same.slice(0, -1)));
        const file = path.join(root, session.id + '.jsonl'), bytes = await readFile(file, 'utf8'), history = session.messages.filter(item => item.role === 'assistant'); expect(history.map(item => item.blocks)).toEqual([redactJson(indexedCapture(reference, facade).expectedBlocks), finalBlocks]); expect(bytes).not.toContain(credential); expect(bytes).not.toContain('disposable-baseten-c'); expect(bytes).toContain('[REDACTED]'); expect((await stat(file)).mode & 0o777).toBe(0o600);
        const restarted = new SessionManager({ store: new JsonlSessionStore(root), redactText, redactJson }), loaded = (await restarted.loadFromStore(session.id))!; expect(loaded.messages.filter(item => item.role === 'assistant').map(item => item.blocks)).toEqual(history.map(item => item.blocks));
        const ordinary = serializeSessionForExport(loaded), complete = serializeSessionForExport(loaded, { includeOpaqueContinuations: true }); expect(ordinary.warning).toContain('Native continuation'); expect(JSON.stringify(ordinary.session)).not.toContain('opaque-baseten-c-'); expect(JSON.stringify(complete.session)).toContain('[REDACTED]'); expect(JSON.stringify(complete.session)).not.toContain(credential);
        await invoke(loaded.messages); expect(native()).toEqual([...redactJson(same.slice(0, -1)), finalItem]); expect(await readFile(file, 'utf8')).toBe(bytes);
        await restarted.appendContextEdit(session.id, { targetEntryId: history[0].id, replacement: 'edited answer' }); const clone = (await restarted.cloneSession(session.id))!; expect(clone).toBeTruthy(); await invoke(getCompactionModelMessages(restarted, clone.id)); const edited = { ...same[2], content: 'edited answer' }; delete edited.reasoning_details;
        expect(native()).toEqual([...same.slice(0, 2), edited, same[3], finalItem]); const target = getCompactionModelMessages(restarted, clone.id).find(item => item.content === 'edited answer')!; expect(target).toMatchObject({ provider: 'baseten', api: 'openai-completions', model }); expect(target.metadata).toBeUndefined(); expect(target.blocks?.some(block => block.type === 'reasoning')).toBe(false);
        for (const id of [session.id, clone.id]) { const entries = (await restarted.getRawEntries(id)).filter(entry => entry.type === 'message').filter(entry => entry.role === 'assistant'); expect(entries).toHaveLength(2); expect(entries.map(entry => entry.blocks)).toEqual(expect.arrayContaining(history.map(item => item.blocks))); } expect(clone.messages.filter(item => item.role === 'assistant').map(item => item.blocks)).toEqual(history.map(item => item.blocks));
        const canonical = getCompactionModelMessages(restarted, clone.id), beforeSummary = structuredClone(canonical); expect(JSON.stringify(getSummaryModelMessages(canonical))).not.toMatch(/Signature|opaque-baseten-c-/); expect(canonical).toEqual(beforeSummary);
        const kept = clone.messages.filter(item => item.role === 'assistant').at(-1)!, sourceBytes = await readFile(file, 'utf8'); await restarted.applyCompaction(clone.id, 'PUBLIC_BASETEN_C_PREFIX', kept.id);
        const compactedManager = new SessionManager({ store: new JsonlSessionStore(root), redactText, redactJson }); expect(await compactedManager.loadFromStore(clone.id)).toBeTruthy(); const compacted = getCompactionModelMessages(compactedManager, clone.id);
        expect(compacted.map(item => ({ role: item.role, content: item.content }))).toEqual([{ role: 'system', content: '[Context Summary] PUBLIC_BASETEN_C_PREFIX' }, { role: 'assistant', content: 'ok' }]); expect(compacted.filter(item => item.role === 'assistant').map(item => item.blocks)).toEqual([finalBlocks]);
        const compactedFile = path.join(root, clone.id + '.jsonl'), compactedBytes = await readFile(compactedFile, 'utf8'); expect((await stat(compactedFile)).mode & 0o777).toBe(0o600); const entries = (await compactedManager.getRawEntries(clone.id)).filter(entry => entry.type === 'message').filter(entry => entry.role === 'assistant'); expect(entries).toHaveLength(2); expect(entries.map(entry => entry.blocks)).toEqual(expect.arrayContaining(history.map(item => item.blocks)));
        const ancestry = (await compactedManager.getActiveBranchEntries(clone.id)).filter(entry => entry.type === 'message').filter(entry => entry.role === 'assistant'); expect(ancestry.map(entry => entry.blocks)).toEqual(history.map(item => item.blocks));
        await invoke(compacted); expect(calls.at(-1)!.body).toEqual({ ...expected(reference.expectedInitialBody), messages: [{ role: 'system', content: 'owned Baseten C reference system\n\n[Context Summary] PUBLIC_BASETEN_C_PREFIX' }, finalItem] }); expect(await readFile(compactedFile, 'utf8')).toBe(compactedBytes); expect(await readFile(file, 'utf8')).toBe(sourceBytes); expect(effects).toBe(1);
      } finally { await registry.shutdown(); await rm(root, { recursive: true, force: true }); }
    }
    expect(calls).toHaveLength(54); for (const call of calls) { expect(call.url).toBe('/owned%2Fbaseten/v1/chat/completions'); expect(call.headers.authorization).toBe('Bearer disposable-baseten-c'); expect(call.headers['x-api-key']).toBeUndefined(); expect(call.headers['session_id']).toBeUndefined(); expect(call.headers['x-session-affinity']).toBeUndefined(); }
  });

  it('pins private C body identity/prices and marker policy, awaits publication and refuses forged grants', async () => {
    let reference = completions.rows.find((row: { model: string }) => row.model === flash); const events = { C: reference.seedResponseEvents }, replies = { C: reference.syntheticJsonResponse }, { calls, baseUrl } = await fixture(events, replies);
    const user: Message = { ...message, content: 'probe' }, expected = (body: Record<string, unknown>, stream: boolean) => { const value: Record<string, unknown> = { ...structuredClone(body), stream }; if (!stream) delete value.stream_options; return value; };
    for (const model of [flash, combined]) for (const facade of ['chat', 'stream']) {
      reference = completions.rows.find((row: { model: string }) => row.model === model); events.C = reference.seedResponseEvents; replies.C = reference.syntheticJsonResponse;
      const provider = new providers.BasetenProvider({ type: 'baseten', apiKey: 'disposable-baseten-c', model, baseUrl }); provider.getProviderType = () => 'forged-baseten-c-provider'; provider.getModelApi = () => 'forged-baseten-c-api'; let reads = 0, captured: providers.ChatResponse | undefined;
      const base: providers.ChatOptions = { ...reference.options, tools: completions.tools, systemPrompt: 'owned Baseten C reference system', sessionId: 'baseten-c-bound' }, options = { ...base, get model() { return ++reads === 1 && facade === 'chat' ? (model === flash ? combined : flash) : model; } };
      if (facade === 'chat') captured = await provider.chat([user], options); else await provider.streamChat([user], async text => { if (text) { await Promise.resolve(); provider.setConfiguredModel(model === flash ? combined : flash); } }, value => { captured = value; }, error => { throw error; }, options);
      expect(calls.at(-1)!.body).toEqual(expected(reference.expectedInitialBody, facade === 'stream')); expect(captured).toMatchObject({ provider: 'baseten', api: 'openai-completions', model, blocks: indexedCapture(reference, facade).expectedBlocks }); for (const field of ['normalizeReasoningMarker', 'invalidResponse']) expect(captured).not.toHaveProperty(field);
      const rates = providers.BASETEN_MODELS.find(profile => profile.id === model)!.pricing; expect(captured!.usage?.costUsd).toBeCloseTo((5 * rates.inputPerMillion + 2 * rates.outputPerMillion + 4 * rates.cacheReadPerMillion + rates.cacheWritePerMillion) / 1e6, 12);
      const history: Message[] = [user, { id: 'c-getter-a', role: 'assistant', content: captured!.content, timestamp: new Date(0), provider: captured!.provider, api: captured!.api, model: captured!.model, blocks: captured!.blocks, toolCalls: captured!.toolCalls }, { id: 'c-getter-r', role: 'tool', name: 'echo', toolCallId: captured!.toolCalls![0].id, content: 'result', timestamp: new Date(0) }, { ...user, id: 'c-next', content: 'continue' }], before = structuredClone(history);
      await provider.chat(history, { ...base, model }); expect(calls.at(-1)!.body).toEqual(expected(indexedCapture(reference, facade).expectedBody, false)); const other = completions.rows.find((row: { model: string }) => row.model === (model === flash ? combined : flash)); events.C = other.seedResponseEvents; replies.C = other.syntheticJsonResponse;
      await provider.chat(history, { ...base, model: other.model }); expect(calls.at(-1)!.body).toEqual(expected(other.cases.find((projection: { case: string }) => projection.case === 'model').expectedBody, false)); expect(history).toEqual(before);
    }
    expect(calls).toHaveLength(12); for (const call of calls) for (const field of ['session_id', 'x-client-request-id', 'x-session-affinity']) expect(call.headers[field]).toBeUndefined();
    reference = completions.rows.find((row: { model: string }) => row.model === flash); events.C = reference.rawSeed.responseEvents; replies.C = reference.rawSeed.syntheticJsonResponse;
    const alias = await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable-baseten-c', model: flash, baseUrl }).chat([user], { maxTokens: 64, thinking: 'high' }); expect(alias.blocks?.find(block => block.type === 'reasoning')).toMatchObject({ thinkingSignature: 'reasoning' }); for (const field of ['normalizeReasoningMarker', 'invalidResponse']) expect(alias).not.toHaveProperty(field);
    events.C = reference.seedResponseEvents; replies.C = reference.syntheticJsonResponse;
    for (const model of [flash, combined]) { const errors: Error[] = []; await new providers.BasetenProvider({ type: 'baseten', apiKey: 'disposable-baseten-c', model, baseUrl }).streamChat([user], () => {}, async () => { await Promise.resolve(); throw new Error('PRIVATE_BASETEN_C_COMPLETION'); }, error => { errors.push(error); }, { maxTokens: 64, thinking: 'high' }); expect(errors.map(error => error.message)).toEqual(['Baseten chat request failed.']); }
    const source: Message = { ...user, role: 'assistant', content: 'leftright!', provider: 'baseten', api: 'openai-completions', model: flash, blocks: reference.expectedBlocks, toolCalls: reference.expectedToolCalls }, config = { type: 'baseten', apiKey: 'disposable-baseten-c', model: flash, baseUrl };
    expect((await new providers.OpenAiProvider(config).chat([source, user])).blocks).toBeUndefined(); class DerivedBaseten extends providers.BasetenProvider {} const derived = new DerivedBaseten(config); (derived as unknown as { ownsReplay: boolean }).ownsReplay = true; derived.getProviderType = () => 'baseten'; await expect(derived.chat([source, user])).rejects.toThrow('Unsupported Baseten reasoning replay.');
    events.C = []; replies.C = { choices: [{ message: { content: 'Ready' }, finish_reason: 'stop' }] }; expect((await new providers.OpenCodeProvider({ type: 'opencode', apiKey: 'disposable-baseten-c', model: 'glm-5.3', baseUrl }).chat([source, user])).blocks).toEqual([{ type: 'text', text: 'Ready' }]); for (const call of calls.slice(-3)) expect(JSON.stringify(call.body)).not.toMatch(/opaque-baseten-c-|reasoning_details/);
    replies.C = { choices: [{ message: { content: 'Ready', reasoning_summary: 'LEGACY_SUMMARY' }, finish_reason: 'stop' }] }; const native = await new providers.BasetenProvider(config).chat([user]); expect(native.reasoning).toBeUndefined(); expect(native.blocks).toEqual([{ type: 'text', text: 'Ready' }]); expect((await new DerivedBaseten(config).chat([user])).reasoning).toBeUndefined(); expect(calls).toHaveLength(20);
  });

  it('keeps existing C tool-image attribution once and refuses undeclared images without decoding', async () => {
    const { calls, baseUrl } = await fixture(); let refusals = 0;
    for (const profile of providers.BASETEN_MODELS.filter(profile => profile.api === 'openai-completions')) for (const facade of ['chat', 'stream']) {
      const history: Message[] = [{ ...message, content: 'before' }, { id: 'c-image-a', role: 'assistant', content: 'called', timestamp: new Date(0), provider: 'baseten', api: 'openai-completions', model: profile.id, toolCalls: [{ id: 'image-call', name: 'read', input: {} }] }, { id: 'c-image-r', role: 'tool', name: 'read', toolCallId: 'image-call', content: 'result', timestamp: new Date(0), blocks: [{ type: 'image', mediaType: 'image/png', url: 'data:image/png;base64,aGVsbG8=' }] }, { ...message, id: 'c-after', content: 'after' }], before = structuredClone(history), provider = new providers.BasetenProvider({ type: 'baseten', apiKey: 'disposable-baseten-c', model: profile.id, baseUrl }), invoke = () => facade === 'chat' ? provider.chat(history) : provider.streamChat(history, () => {}, undefined, error => { throw error; });
      if (!profile.declaredInput.includes('image')) { await expect(invoke()).rejects.toThrow('Baseten chat model does not support images.'); refusals++; }
      else { await invoke(); expect(calls.at(-1)!.body.messages).toEqual([{ role: 'user', content: 'before' }, { role: 'assistant', content: 'called', tool_calls: [{ id: 'image-call', type: 'function', function: { name: 'read', arguments: '{}' } }] }, { role: 'tool', content: 'result', tool_call_id: 'image-call' }, { role: 'user', content: [{ type: 'text', text: 'Tool images for image-call' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,aGVsbG8=' } }] }, { role: 'user', content: 'after' }]); } expect(history).toEqual(before);
    }
    expect(calls).toHaveLength(34); expect(refusals).toBe(24);
  });

  it('withdraws private C pending tools on EOF, provider error and awaited abort without opaque callbacks', async () => {
    const reference = completions.rows.find((row: { model: string }) => row.model === flash), events = { C: reference.seedResponseEvents }, { calls, baseUrl } = await fixture(events);
    for (const mode of ['eof', 'error', 'abort']) { const frames = structuredClone(reference.seedResponseEvents); frames[0].choices[0].delta.reasoning_details = [frames[4].choices[0].delta.reasoning_details[0]]; events.C = mode === 'eof' ? frames.slice(0, -1) : mode === 'error' ? [...frames.slice(0, -1), { error: { message: 'PRIVATE_BASETEN_C_FAILURE' } }] : frames;
      const controller = new AbortController(), complete = vi.fn(), errors: Error[] = [], seen: string[] = []; await new providers.BasetenProvider({ type: 'baseten', apiKey: 'disposable-baseten-c', model: flash, baseUrl }).streamChat([message], async (text, event) => { seen.push(text + JSON.stringify(event ?? {})); if (mode === 'abort' && text) { await Promise.resolve(); controller.abort(); } }, complete, error => { errors.push(error); }, { signal: controller.signal, maxTokens: 64, thinking: 'high' });
      expect(errors).toHaveLength(1); expect(errors[0].message).not.toMatch(/PRIVATE_|opaque-baseten-c-/); expect(complete).not.toHaveBeenCalled(); expect(seen.join('')).not.toMatch(/opaque-baseten-c-|private summary|tool_call/); if (mode === 'abort') expect(seen).toHaveLength(1);
    }
    expect(calls).toHaveLength(3);
  });

  it('keeps generic compatible C distinct from native template args and effort mappings', async () => {
    const { calls, baseUrl } = await fixture();
    await new providers.OpenAiProvider({ type: 'baseten', apiKey: 'disposable', baseUrl, model: kimi }).chat([message], { thinking: 'high', maxTokens: 64 });
    expect(calls[0].body).toMatchObject({ max_tokens: 64, reasoning_effort: 'high' }); expect(calls[0].body).not.toHaveProperty('chat_template_args');
  });

  it.each(additions)('admits %s only as a chat with exact sparse effort and cap', async model => {
    const { calls, baseUrl } = await fixture(), provider = new providers.BasetenProvider({ type: 'baseten', apiKey: 'disposable', baseUrl, model });
    const profile = providers.BASETEN_MODELS.find(row => row.id === model)!;
    expect(provider.getSpecializedModels()).toHaveLength(5);
    expect(provider.getSpecializedModels().every(item => item.id.startsWith('decision-models/baseten-'))).toBe(true);
    await expect(new SpecializedModels(provider).classify({ model: `${model}:classifier`, input: 'probe', labels: ['a', 'b'] })).rejects.toThrow('Specialized model is not available.');
    await expect(provider.chat([message], { maxTokens: profile.maxOutputTokens + 1 })).rejects.toThrow('Invalid Baseten output limit.');
    expect(calls).toEqual([]);
    await provider.chat([message]);
    await provider.chat([message], { thinking: 'off', maxTokens: profile.maxOutputTokens });
    await provider.chat([message], { thinking: 'xhigh', maxTokens: 64 });
    expect(calls.map(call => call.body.max_tokens)).toEqual([undefined, profile.maxOutputTokens, 64]);
    const index = additions.indexOf(model);
    expect(calls.map(call => call.body.reasoning_effort)).toEqual([
      ['none', 'none', undefined, 'none', undefined, undefined, undefined][index],
      ['none', 'none', 'low', 'none', undefined, 'minimal', 'low'][index],
      ['xhigh', 'xhigh', 'xhigh', 'max', undefined, 'xhigh', 'max'][index],
    ]);
    expect(calls.map(call => call.body.chat_template_args?.enable_thinking)).toEqual(model.startsWith('nvidia/') ? [false, false, true] : [undefined, undefined, undefined]);
  });

  it('publishes 29 immutable priced profiles and defensive actual-adapter metadata without factory or discovery', async () => {
    const { calls, baseUrl } = await fixture(), provider = new providers.BasetenProvider({ type: 'anthropic', apiKey: 'disposable', baseUrl });
    expect(providers.BASETEN_MODELS.map(profile => profile.id)).toEqual(ids); expect(Object.isFrozen(providers.BASETEN_MODELS)).toBe(true);
    expect(providers.BASETEN_MODELS.every(profile => Object.isFrozen(profile) && Object.isFrozen(profile.pricing) && Object.isFrozen(profile.declaredInput) && Object.isFrozen(profile.thinkingLevelMap))).toBe(true);
    const available = ids.filter(id => ![flash, 'deepseek-ai/DeepSeek-V4.1-Flash', 'deepseek-ai/DeepSeek-V4.1-Flash-Fast',
      'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B', 'openai/gpt-oss-120b', 'zai-org/GLM-5.2-Fast'].includes(id));
    expect(await provider.getAvailableModels()).toEqual(available); expect(provider.canDiscoverModels()).toBe(false); expect(provider.getConfiguredModel()).toBe('zai-org/GLM-5.3'); expect(providers.ProviderFactory.has('baseten')).toBe(false);
    const row = getProviderPublishedModel('anthropic', kimi, provider)!;
    expect(row).toMatchObject({ name: 'Kimi K2.6', api: 'openai-completions', contextWindow: 262000, maxOutputTokens: 262000, capabilities: { reasoning: true, imageInput: true, toolCalls: true }, pricing: { inputPerMillion: 0.95, outputPerMillion: 4, cacheReadPerMillion: 0.16, cacheWritePerMillion: 0 } });
    row.contextWindow = 1; row.pricing!.inputPerMillion = 99; row.thinkingLevelMap!.high = 'foreign';
    expect(getProviderPublishedModel('anthropic', kimi, provider)).toMatchObject({ contextWindow: 262000, thinkingLevelMap: { off: 'off', high: 'high' } });
    expect(getProviderPublishedModel('anthropic', 'claude-sonnet-4-6', provider)).toBeUndefined(); expect(getSupportedThinkingLevels('anthropic', kimi, undefined, provider)).toEqual(['off', 'high']); expect(getSupportedThinkingLevels('anthropic', flash, undefined, provider)).toEqual(levels);
    expect((await collectProviderModelCatalog(new Map([['anthropic', provider]]), { discover: false }))[0].models.map(model => model.id)).toEqual(available); expect(calls).toEqual([]);
  });

  it('owns system roles, default non-strict tools, exact caps and template versus combined effort independently of aliases', async () => {
    const { calls, baseUrl } = await fixture();
    for (const type of ['openai', 'anthropic', 'azure', 'operator-baseten']) {
      const provider = new providers.BasetenProvider({ type, apiKey: 'disposable-baseten', baseUrl, model: combined });
      expect(await provider.chat([message], { thinking: 'off', maxTokens: 64, systemPrompt: 'System', tools: [{ name: 'read', description: 'Read', parameters: { type: 'object' } }] })).toMatchObject({ provider: type, model: combined, api: 'openai-completions', content: 'Ready', usage: { promptTokens: 5, completionTokens: 2, cacheReadTokens: 4, cacheWriteTokens: 1, totalTokens: 12, costUsd: (5 * 1.4 + 2 * 4.4 + 4 * 0.3) / 1e6 } });
    }
    for (const call of calls) { expect(call.url).toBe('/owned%2Fbaseten/v1/chat/completions'); expect(call.headers.authorization).toBe('Bearer disposable-baseten'); expect(call.headers['api-key']).toBeUndefined(); expect(call.body).toMatchObject({ max_tokens: 64, chat_template_args: { enable_thinking: false }, reasoning_effort: 'none', messages: [{ role: 'system' }, { role: 'user' }], tools: [{ function: { strict: false } }] }); for (const key of ['max_completion_tokens', 'store', 'prompt_cache_key', 'prompt_cache_retention', 'thinking', 'reasoning', 'tool_stream', 'chat_template_kwargs']) expect(call.body).not.toHaveProperty(key); }
    await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl, model: kimi }).chat([message], { thinking: 'high' }); expect(calls.at(-1)!.body).toMatchObject({ chat_template_args: { enable_thinking: true } }); expect(calls.at(-1)!.body).not.toHaveProperty('reasoning_effort'); expect(calls.at(-1)!.body).not.toHaveProperty('max_tokens');
    await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl, model: flash }).chat([message]); expect(calls.at(-1)!.body.reasoning_effort).toBe('none'); expect(calls.at(-1)!.body).not.toHaveProperty('chat_template_args');
  });

  it('clamps sparse maps and refuses unsupported models, text-only images and invalid caps before I/O', async () => {
    const { calls, baseUrl } = await fixture(), provider = new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl });
    provider.setConfiguredModel(flash);
    for (const model of ['future', 'dall-e-3', 'gpt-4o']) { expect(() => provider.setConfiguredModel(model)).toThrow('Baseten chat model is not supported.'); await expect(provider.chat([message], { model })).rejects.toThrow('Baseten chat model is not supported.'); }
    const image: Message = { ...message, blocks: [{ type: 'image', mediaType: 'image/png', url: 'data:image/png;base64,aGVsbG8=' }] };
    await expect(provider.chat([image])).rejects.toThrow('Baseten chat model does not support images.');
    for (const maxTokens of [0, -1, 384001, 1.5, Number.NaN]) await expect(provider.chat([message], { maxTokens })).rejects.toThrow('Invalid Baseten output limit.');
    await expect(provider.chat([message], { thinking: 'future' as 'high' })).rejects.toThrow('Invalid Baseten thinking level.'); expect(calls).toEqual([]);
    for (const model of [kimi, combined, 'zai-org/GLM-5.3']) for (const thinking of levels) await provider.chat([message], { model, thinking });
    expect(calls.slice(0,7).map(call => call.body.chat_template_args.enable_thinking)).toEqual([false,true,true,true,true,true,true]);
    expect(calls.slice(7,14).map(call => call.body.reasoning_effort)).toEqual(['none','high','high','high','high','max','max']);
    expect(calls.slice(14).map(call => call.body.reasoning_effort)).toEqual(['low','low','low','high','high','max','max']);
    await provider.chat([image], { model: kimi }); expect(calls.at(-1)!.body.messages[0].content).toMatchObject([{ type: 'text' }, { type: 'image_url' }]); expect(provider.getConfiguredModel()).toBe(flash);
  });

  it('owns three session affinity headers, suppresses none and never sends unsupported long-cache body fields', async () => {
    const { calls, baseUrl } = await fixture(), provider = new providers.BasetenProvider({ type: 'openai', apiKey: 'disposable', baseUrl });
    for (const cacheRetention of ['short','long','none'] as const) await provider.chat([message], { sessionId: 'baseten-session', cacheRetention });
    for (const [index, call] of calls.entries()) { for (const name of ['session_id','x-client-request-id','x-session-affinity']) expect(call.headers[name]).toBe(index < 2 ? 'baseten-session' : undefined); expect(call.headers['session-id']).toBeUndefined(); expect(call.headers['nvcf-poll-seconds']).toBeUndefined(); expect(call.body).not.toHaveProperty('prompt_cache_key'); expect(call.body).not.toHaveProperty('prompt_cache_retention'); }
    await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl, customHeaders: { 'x-session-affinity': 'operator-owned' } }).chat([message], { sessionId: 'automatic' }); expect(calls.at(-1)!.headers['x-session-affinity']).toBe('operator-owned');
    await expect(provider.chat([message], { sessionId: 'bad\nidentity' })).rejects.toThrow('Invalid Baseten session identity.');
  });

  it('requires supplied representable keys and safe endpoints without environment fallback', async () => {
    const { calls, baseUrl } = await fixture(); vi.stubEnv('BASETEN_API_KEY', 'ambient-private'); vi.stubEnv('OPENAI_API_KEY', 'ambient-openai');
    for (const apiKey of [undefined, '', 'bad\0key', 'bad\nkey', 'bad🔑key']) { const provider = new providers.BasetenProvider({ type: 'operator', apiKey, baseUrl }); expect(provider.validateConfig()).toBe(false); await expect(provider.chat([message])).rejects.toThrow('Baseten API key is required.'); }
    for (const endpoint of ['https://user:private@host/v1', 'https://host/v1?private=key', 'https://host/v1#private', 'ftp://host/v1']) expect(() => new providers.BasetenProvider({ type: 'operator', baseUrl: endpoint })).toThrow('Invalid Baseten endpoint.');
    await expect(new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl, customHeaders: { 'x-private': 'private\0header' } }).chat([message])).rejects.toThrow('Invalid Baseten request headers.'); expect(calls).toEqual([]);
    await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl: baseUrl + '/chat/completions/' }).chat([message]); expect(calls[0].url).toBe('/owned%2Fbaseten/v1/chat/completions');
    let url = ''; vi.stubGlobal('fetch', async (endpoint: string | URL | Request) => { url = String(endpoint); return new Response(JSON.stringify({ choices: [{ message: { content: 'Ready' }, finish_reason: 'stop' }] })); }); await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable' }).chat([message]); expect(url).toBe('https://inference.baseten.co/v1/chat/completions');
  });

  it.each(['chat', 'stream'] as const)('captures configured physical fallback for an empty per-turn model (%s)', async operation => {
    const { calls, baseUrl } = await fixture(), provider = new providers.BasetenProvider({ type: 'operator-baseten', apiKey: 'disposable', baseUrl, model: flash });
    let result: unknown;
    if (operation === 'chat') result = await provider.chat([message], { model: '' });
    else await provider.streamChat([message], async () => { await Promise.resolve(); provider.setConfiguredModel(kimi); }, value => { result = value; }, error => { throw error; }, { model: '' });
    expect(calls).toHaveLength(1); expect(calls[0].body.model).toBe(flash);
    expect(result).toMatchObject({ provider: 'operator-baseten', model: flash, api: 'openai-completions', usage: { promptTokens: 5, completionTokens: 2, cacheReadTokens: 4, cacheWriteTokens: 1, totalTokens: 12, costUsd: (5 * 0.13 + 2 * 0.26 + 4 * 0.028) / 1e6 } });
    expect(provider.getConfiguredModel()).toBe(operation === 'stream' ? kimi : flash);
  });

  it('captures physical prices and model before awaited callbacks and suppresses buffered delivery after withdrawal', async () => {
    const { baseUrl } = await fixture(), provider = new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl }); const seen: string[] = []; let completed: unknown;
    await provider.streamChat([message], async (_text, event) => { await Promise.resolve(); seen.push(event!.type); provider.setConfiguredModel(kimi); }, value => { completed = value; }); expect(seen).toEqual(['reasoning_delta', 'text_delta']); expect(completed).toMatchObject({ model: 'zai-org/GLM-5.3', api: 'openai-completions', usage: { costUsd: (5 * 1.4 + 2 * 4.4 + 4 * 0.14) / 1e6 } });
    const abort = new AbortController(), done = vi.fn(), failed = vi.fn(), withdrawn: string[] = []; await provider.streamChat([message], async (_text, event) => { withdrawn.push(event!.type); await Promise.resolve(); abort.abort(); }, done, failed, { signal: abort.signal }); expect(withdrawn).toEqual(['reasoning_delta']); expect(done).not.toHaveBeenCalled(); expect(failed).toHaveBeenCalledOnce(); expect(failed.mock.calls[0][0].message).toBe('Baseten request aborted.');
  });

  it('requires native terminal authority before deferred tools and keeps errors and invalid private details unpublished', async () => {
    for (const finish of [undefined, 'content_filter', 'network_error']) { const { baseUrl } = await fixture([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'read', function: { name: 'read', arguments: '{}' } }] }, ...(finish ? { finish_reason: finish } : {}) }] }]); const chunks = vi.fn(), complete = vi.fn(), failed = vi.fn(); await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl }).streamChat([message], chunks, complete, failed); expect(chunks).not.toHaveBeenCalled(); expect(complete).not.toHaveBeenCalled(); expect(failed).toHaveBeenCalledOnce(); expect(failed.mock.calls[0][0].message).toBe('Invalid Baseten chat response.'); }
    const good = await fixture([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'read', function: { name: 'read', arguments: '{"path":"file"}' } }] }, finish_reason: 'tool_calls' }] }]); let result: unknown; await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl: good.baseUrl }).streamChat([message], () => {}, value => { result = value; }); expect(result).toMatchObject({ toolCalls: [{ id: 'read', input: { path: 'file' } }] });
    const bad = await fixture([{ error: { message: 'private-remote' }, choices: [{ delta: { content: 'not-published' }, finish_reason: 'stop' }] }]); await expect(new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl: bad.baseUrl }).streamChat([message], () => { throw Error('Unexpected chunk'); })).rejects.toThrow('Baseten chat request failed.');
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Ready', reasoning_details: [{ type: 'encrypted', data: 'private' }] }, finish_reason: 'stop' }] }))); expect((await new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl: good.baseUrl }).chat([message])).blocks).toEqual([{ type: 'text', text: 'Ready' }]);
  });

  it('keeps only the configured512-token virtual classifier and genuine accounting without image generation', async () => {
    const { baseUrl } = await fixture(), provider = new providers.BasetenProvider({ type: 'operator', apiKey: 'disposable', baseUrl, model: flash }); expect(provider.getSpecializedModels().filter(profile => profile.virtual)).toMatchObject([{ id: `${flash}:classifier`, virtual: true, api: 'openai-completions', imageInput: false }]); expect(new SpecializedModels(provider).getModelsOfType('image')).toEqual([]); await expect(provider.generateImages({ model: 'dall-e-3', prompt: 'Draw' })).rejects.toThrow('Image model or options are not supported.');
    let body: Record<string, any> = {}; vi.stubGlobal('fetch', async (_url: string | URL | Request, init?: RequestInit) => { body = JSON.parse(String(init?.body)); return new Response(JSON.stringify({ choices: [{ message: { content: '{"label":"safe"}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, cached_tokens: 4 } })); }); expect(await new SpecializedModels(provider).classify({ model: `${flash}:classifier`, input: 'Approve', labels: ['safe', 'review'] })).toMatchObject({ label: 'safe', usage: { inputTokens: 6, outputTokens: 2, cacheReadTokens: 4, totalTokens: 12, costUsd: (6 * 0.13 + 2 * 0.26 + 4 * 0.028) / 1e6 } }); expect(body.max_tokens).toBe(512);
    provider.setConfiguredModel(kimi); expect(provider.getSpecializedModels()[0].imageInput).toBe(true);
    for (const usage of [{ prompt_tokens: 10 }, { prompt_tokens: -1, completion_tokens: 2 }, { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 9, cache_write_tokens: 2 } }]) { vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Ready' }, finish_reason: 'stop' }], usage }))); expect((await provider.chat([message])).usage).toBeUndefined(); }
  });
});
