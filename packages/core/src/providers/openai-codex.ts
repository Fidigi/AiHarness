import type { Message } from '../types/index.js';
import type { ChatOptions, ResponsesChatOptions } from './index.js';
import type { ProviderOAuthCredential } from './credentials.js';
import { openAICodexAccountId } from './openai-codex-oauth.js';
import { applyResponsesEffort, applyResponsesReplay } from './responses-replay.js';
import { projectResponsesToolHistory } from './responses-tool-history.js';
import { applyNativeResponsesToolPolicy, applyNativeResponsesToolHistory, isResponsesEffort, type ResponsesEffort } from './openai-responses.js';

export const OPENAI_CODEX_RESPONSES_URL = 'https://chatgpt.com/backend-api/codex/responses';

/** Incremental Codex SSE frames; never rescan an incomplete line across chunks. */
export function codexSseFrames(maxBytes: number, oversized: () => never) {
  let line = '', bytes = 0, pendingCR = false;
  let data: string[] = [];
  const charge = (count: number) => { bytes += count; if (bytes > maxBytes) oversized(); };
  const flush = () => { const payload = data.join('\n'); data = []; bytes = 0; return payload; };
  const endLine = (width: number) => {
    charge(width);
    if (!line) return flush();
    if (line === 'data') data.push('');
    else if (line.startsWith('data:')) data.push(line[5] === ' ' ? line.slice(6) : line.slice(5));
    line = '';
    return '';
  };
  const append = (text: string) => { charge(Buffer.byteLength(text)); line += text; };
  return function* (text: string, eof = false): Generator<string> {
    let start = 0;
    if (pendingCR && (text.length || eof)) {
      pendingCR = false;
      if (text.startsWith('\n')) start = 1;
      const payload = endLine(1 + start);
      if (payload) yield payload;
    }
    for (const match of text.matchAll(/\r\n|[\r\n]/g)) {
      const at = match.index, delimiter = match[0];
      if (at < start) continue;
      append(text.slice(start, at));
      start = at + delimiter.length;
      if (delimiter === '\r' && start === text.length && !eof) { pendingCR = true; break; }
      const payload = endLine(delimiter.length);
      if (payload) yield payload;
    }
    append(text.slice(start));
    if (eof) {
      if (line) endLine(0);
      const payload = flush();
      if (payload) yield payload;
    }
  };
}
// Models endpoint contract reviewed separately against official Codex rust-v0.167.2.
export const OPENAI_CODEX_MODELS_URL = 'https://chatgpt.com/backend-api/codex/models?client_version=0.167.2';
export interface OpenAICodexModel {
  readonly id: string; readonly name: string;
  readonly api: 'openai-codex-responses'; readonly provider: 'openai-codex';
  readonly contextWindow: number; readonly maxTokens: number;
  readonly input: readonly ('text' | 'image')[];
  readonly supportsMidConvoSystemMessages?: boolean;
  readonly supportsMidConvoEffort?: boolean;
  readonly thinkingLevelMap: Readonly<Partial<Record<'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max', string | null>>>;
}
export interface OpenAICodexChatOptions extends ChatOptions {
  tools?: ResponsesChatOptions['tools'];
  toolChoice?: 'auto' | 'none' | 'required';
  textVerbosity?: 'low' | 'medium' | 'high';
  reasoningSummary?: 'auto' | 'concise' | 'detailed';
}
// Released CX declarations plus two historical account-listable profiles. No entitlement or subscription prices.
const inlinePromptModels = [
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', contextWindow: 500000, off: 'none' },
  { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', contextWindow: 272000, off: null },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', contextWindow: 500000, off: null },
] as const;
const models: OpenAICodexModel[] = [
  { id: 'gpt-5.3-codex-spark', name: 'GPT-5.3 Codex Spark', api: 'openai-codex-responses', provider: 'openai-codex', contextWindow: 128000, maxTokens: 128000, input: ['text'], thinkingLevelMap: { xhigh: 'xhigh', minimal: 'low' } },
  { id: 'gpt-5.5', name: 'GPT-5.5', api: 'openai-codex-responses', provider: 'openai-codex', contextWindow: 272000, maxTokens: 128000, input: ['text', 'image'], supportsMidConvoSystemMessages: true, thinkingLevelMap: { xhigh: 'xhigh', minimal: 'low' } },
  ...(['luna', 'sol', 'terra'] as const).map(suffix => ({ id: `gpt-5.6-${suffix}`, name: `GPT-5.6 ${suffix.charAt(0).toUpperCase() + suffix.slice(1)}`, api: 'openai-codex-responses' as const, provider: 'openai-codex' as const, contextWindow: 272000, maxTokens: 128000, input: ['text', 'image'] as const, supportsMidConvoSystemMessages: true, thinkingLevelMap: { xhigh: 'xhigh', max: 'max', minimal: 'low' } })),
  ...(['astra', 'luna', 'sol'] as const).map(suffix => ({ id: `gpt-6-${suffix}`, name: `GPT-6 ${suffix.charAt(0).toUpperCase() + suffix.slice(1)}`, api: 'openai-codex-responses' as const, provider: 'openai-codex' as const, contextWindow: 272000, maxTokens: 128000, input: ['text', 'image'] as const, supportsMidConvoSystemMessages: true, supportsMidConvoEffort: true, thinkingLevelMap: { off: suffix === 'astra' ? null : 'none', minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } })),
  { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', api: 'openai-codex-responses', provider: 'openai-codex', contextWindow: 500000, maxTokens: 128000, input: ['text', 'image'], supportsMidConvoSystemMessages: true, supportsMidConvoEffort: true, thinkingLevelMap: { off: null, minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } },
  ...inlinePromptModels.map(({ id, name, contextWindow, off }): OpenAICodexModel => ({ id, name, contextWindow, api: 'openai-codex-responses', provider: 'openai-codex',
    maxTokens: 128000, input: ['text', 'image'], supportsMidConvoSystemMessages: true, supportsMidConvoEffort: true,
    thinkingLevelMap: { off, minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' } })),
];
for (const model of models) { Object.freeze(model.input); Object.freeze(model.thinkingLevelMap); Object.freeze(model); }
export const OPENAI_CODEX_MODELS: readonly OpenAICodexModel[] = Object.freeze(models);
export function openAICodexModel(id: string): OpenAICodexModel {
  const model = models.find(model => model.id === id);
  if (!model) throw new Error('OpenAI Codex model is not supported.');
  return model;
}
export function openAICodexCredential(credential: ProviderOAuthCredential | undefined): ProviderOAuthCredential & { subscription: { provider: 'openai-codex'; accountId: string } } {
  if (!credential || credential.version !== 1 || credential.type !== 'oauth' || credential.subscription?.provider !== 'openai-codex'
    || !Number.isSafeInteger(credential.expiresAt) || credential.expiresAt! <= Date.now()
    || openAICodexAccountId(credential.accessToken) !== credential.subscription.accountId) throw new Error('OpenAI Codex subscription is unavailable.');
  return { ...credential, subscription: { ...credential.subscription } };
}
export function openAICodexHeaders(credential: ProviderOAuthCredential): Record<string, string> {
  const current = openAICodexCredential(credential);
  return { Authorization: `Bearer ${current.accessToken}`, 'chatgpt-account-id': current.subscription.accountId,
    'OpenAI-Beta': 'responses=experimental', originator: 'ai-harness', 'User-Agent': 'AiHarness/0.1.0' };
}

function resolveCodexEffort(model: OpenAICodexModel, requested: ChatOptions['thinking']): string | null {
  return requested === undefined || requested === 'off' ? model.thinkingLevelMap.off ?? (model.thinkingLevelMap.off === null ? null : 'none')
    : model.thinkingLevelMap[requested] ?? requested;
}
export function openAICodexManagedEffort(id: string, requested: ChatOptions['thinking']): ResponsesEffort | undefined {
  const model = models.find(row => row.id === id);
  if (!model?.supportsMidConvoEffort || requested === undefined) return undefined;
  const effort = resolveCodexEffort(model, requested);
  return effort === 'none' || isResponsesEffort(effort) ? effort : undefined;
}

/** CX request policy. Native caller limits are explicit and bounded by the selected CX profile. */
export function openAICodexBody(model: OpenAICodexModel, messages: readonly Message[], options: OpenAICodexChatOptions = {},
  nativeReplay = false, toolHistoryOwner?: object) {
  const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  if (options.thinking !== undefined && (!levels.includes(options.thinking)
    || model.thinkingLevelMap[options.thinking] === null || ['xhigh', 'max'].includes(options.thinking) && model.thinkingLevelMap[options.thinking] === undefined)) {
    // Off/null means omit reasoning, not request an unsupported physical effort.
    if (options.thinking !== 'off') throw new Error('OpenAI Codex thinking level is unavailable.');
  }
  if (options.toolChoice !== undefined && !['auto', 'none', 'required'].includes(options.toolChoice)) throw new Error('Invalid OpenAI Codex tool choice.');
  if (options.textVerbosity !== undefined && !['low', 'medium', 'high'].includes(options.textVerbosity)) throw new Error('Invalid OpenAI Codex verbosity.');
  if (options.reasoningSummary !== undefined && !['auto', 'concise', 'detailed'].includes(options.reasoningSummary)) throw new Error('Invalid OpenAI Codex reasoning summary.');
  const initial = messages[0]?.role === 'system' ? messages[0] : undefined;
  const updates = messages.filter(message => message !== initial && message.role === 'system');
  const instructions = [options.systemPrompt || initial?.content || '',
    ...(!model.supportsMidConvoSystemMessages ? updates.map(message => message.content) : []),
  ].filter(text => text.length > 0).join('\n\n');
  const inlinePrompt = nativeReplay && inlinePromptModels.some(row => row.id === model.id);
  // Omitted/empty system slots must not advance the private replay converter's cursor.
  const history = messages.filter(message => message !== initial
    && (message.role !== 'system' || model.supportsMidConvoSystemMessages && message.content.length > 0));
  const input: Record<string, unknown>[] = [];
  for (const message of history) {
    if (message.role === 'system') { input.push({ role: 'developer', content: message.content }); continue; }
    if (message.role === 'tool') {
      input.push({ type: 'function_call_output', call_id: nativeReplay ? message.toolCallId ?? message.id : (message.toolCallId ?? message.id).split('|')[0], output: message.content || '(no tool output)' }); continue;
    }
    if (nativeReplay && message.role === 'assistant') {
      if (message.blocks?.some(block => block.type === 'image')) throw new Error('OpenAI Codex assistant image replay is not qualified.');
      // Rich assistant slots are replaced below; retain the shared converter's cursor shape.
      if (message.content || !message.toolCalls?.length) input.push({ role: 'assistant', content: message.content });
      for (const call of message.toolCalls ?? []) input.push({ type: 'function_call', call_id: call.id, name: call.name, arguments: JSON.stringify(call.input) });
      continue;
    }
    const images = message.blocks?.filter(block => block.type === 'image') ?? [];
    if (images.length && !model.input.includes('image')) throw new Error('OpenAI Codex model does not accept images.');
    const text = message.blocks?.flatMap(block => block.type === 'text' || block.type === 'reasoning' && !block.redacted ? [block.text] : []).join('') || message.content;
    if (text || images.length || nativeReplay && message.role === 'user') input.push({ role: message.role, content: [
      ...(text || nativeReplay && !images.length ? [{ type: message.role === 'assistant' ? 'output_text' : 'input_text', text }] : []),
      ...images.map(image => ({ type: 'input_image', image_url: image.url, detail: 'auto' })),
    ] });
    for (const call of message.toolCalls ?? []) input.push({ type: 'function_call', call_id: call.id.split('|')[0], name: call.name, arguments: JSON.stringify(call.input) });
  }
  const requested = options.thinking, effort = resolveCodexEffort(model, requested);
  const managed = nativeReplay && model.supportsMidConvoEffort && requested !== undefined && (effort === 'none' || isResponsesEffort(effort)) ? effort : undefined;
  let replayHistory = history;
  const wire = { input };
  if (nativeReplay) {
    replayHistory = history.map(message => message.role !== 'assistant' || message.blocks ? message : { ...message,
      blocks: [
        ...(message.content ? [{ type: 'text' as const, text: message.content }] : []),
        ...(message.toolCalls ?? []).map(call => ({ type: 'tool_call' as const, ...call })),
      ],
    });
    applyResponsesReplay(wire, replayHistory, { provider: 'openai-codex', api: 'openai-codex-responses', model: model.id }, managed !== undefined);
    if (inlinePrompt && instructions) wire.input.unshift({ role: 'developer', content: instructions });
  }
  if (!nativeReplay && options.tools?.some(tool => tool.constrainedSampling)) throw new Error('OpenAI Codex constrained tools require native construction.');
  const cap = nativeReplay ? options.maxTokens : undefined;
  if (cap !== undefined && (!Number.isSafeInteger(cap) || cap < 1 || cap > model.maxTokens)) throw new Error('Invalid OpenAI Codex output limit.');
  const body = Object.assign(wire, { model: model.id, store: false, stream: true as const,
    ...(inlinePrompt ? {} : { instructions: instructions || 'You are a helpful assistant.' }),
    text: { verbosity: options.textVerbosity ?? 'low' }, include: ['reasoning.encrypted_content'], tool_choice: options.toolChoice ?? 'auto', parallel_tool_calls: true,
    ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
    ...(cap === undefined ? {} : { max_output_tokens: Math.max(16, cap) }),
    ...(effort === null ? {} : { reasoning: { effort, ...(requested !== undefined ? { summary: options.reasoningSummary ?? 'auto' } : {}) } }),
    ...(options.tools?.length ? { tools: options.tools.map(tool => ({ type: 'function', name: tool.name, description: tool.description, parameters: structuredClone(tool.parameters), strict: null })) } : {}),
    ...(options.sessionId ? { prompt_cache_key: options.sessionId } : {}),
  });
  // All admitted CX profiles support strict schema and OpenAI grammar tools.
  applyNativeResponsesToolPolicy(body, { ...options, toolChoice: options.toolChoice ?? 'auto' }, true, null);
  if (nativeReplay) {
    if (toolHistoryOwner) projectResponsesToolHistory(toolHistoryOwner, body, options);
    if (managed) applyResponsesEffort(body, managed, 'initial', model.thinkingLevelMap.off === 'none');
    applyNativeResponsesToolHistory(body, replayHistory, 'openai-codex', model.id, 'openai-codex-responses');
    for (const item of body.input) if (item.type === 'function_call' || item.type === 'custom_tool_call') item.status = 'completed';
  }
  return body;
}

/** Read only account-listed pinned models; no instructions/policy from the remote catalogue become configuration. */
export async function openAICodexAccountModels(response: Response, signal?: AbortSignal): Promise<string[]> {
  if (!response.ok) { void response.body?.cancel().catch(() => undefined); throw new Error('OpenAI Codex catalogue is unavailable.'); }
  const limit = 4 * 1024 * 1024, length = response.headers.get('content-length');
  if (length !== null && (!/^(0|[1-9]\d*)$/u.test(length) || Number(length) > limit)) { void response.body?.cancel().catch(() => undefined); throw new Error('Invalid OpenAI Codex catalogue.'); }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Invalid OpenAI Codex catalogue.');
  const chunks: Uint8Array[] = []; let bytes = 0, complete = false, cancelled = false;
  const cancel = (): void => {
    if (cancelled) return;
    cancelled = true; void reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    while (true) {
      const item = await reader.read(); signal?.throwIfAborted();
      if (item.done) { complete = true; break; }
      bytes += item.value.byteLength; if (bytes > limit) throw new Error(); chunks.push(item.value);
    }
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) as { models?: unknown };
    if (!Array.isArray(body.models) || body.models.length > 2048) throw new Error();
    const ids = new Set(body.models.flatMap(row => row && typeof row === 'object' && row.visibility === 'list' && typeof row.slug === 'string' ? [row.slug] : []));
    return models.filter(model => ids.has(model.id)).map(model => model.id);
  } catch { throw new Error('Invalid OpenAI Codex catalogue.'); }
  finally {
    signal?.removeEventListener('abort', cancel);
    if (!complete) cancel();
    try { reader.releaseLock(); } catch { /* A hostile reader may retain its lock after cancellation. */ }
  }
}
