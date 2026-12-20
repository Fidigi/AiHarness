import cloudflare from './data/cloudflare-ai-gateway.json' with { type: 'json' };
import vercel from './data/vercel-ai-gateway.json' with { type: 'json' };
import type { Message, ModelPricing, ProviderConfig } from '../types/index.js';
import type { ChatOptions, ChatResponse } from './index.js';
import { PUBLISHED_THINKING_LEVELS, clampPublishedThinkingLevel, type PublishedThinkingLevel } from './model-metadata.js';
import { CLOUDFLARE_PHONE } from './cloudflare-completions-metadata.js';
import { phoneOutput } from './cloudflare-completions.js';
import { numericContextTokens } from './anthropic-thinking.js';
import { copyThinkingBudgets } from './thinking-budgets.js';
import { ProviderOutputBudgetError, type PreparedNativeOutputBudget } from './provider-output-budget.js';

export type AiGatewayId = 'cloudflare-ai-gateway' | 'vercel-ai-gateway';
export type AiGatewayApi = 'anthropic-messages' | 'openai-completions' | 'openai-responses' | 'typesafe-system-one';
export interface AiGatewayConfig extends ProviderConfig { accountId?: string; gatewayId?: string }
export interface AiGatewayProfile {
  readonly id: string; readonly name: string; readonly api: AiGatewayApi; readonly type: 'chat' | 'classifier';
  readonly reasoning: boolean; readonly contextWindow: number; readonly maxOutputTokens?: number;
  readonly declaredInput: readonly ('text' | 'image')[];
  readonly chatOnly?: true;
  readonly thinkingLevelMap?: Readonly<Partial<Record<PublishedThinkingLevel, string | null>>>;
  readonly compat: Readonly<Record<string, unknown>>;
  readonly pricing?: Readonly<Required<ModelPricing>>;
  readonly pricingTiers: readonly Readonly<Required<ModelPricing> & { inputTokensAbove: number }>[];
  readonly declaredInputLimits?: Readonly<{ images: Readonly<{ resize: Readonly<{ maxWidth: number; maxHeight: number; maxBytes: number; jpegQuality: number }> }> }>;
}
type RawCost = { input: number; output: number; cacheRead: number; cacheWrite: number; tiers?: Array<RawCost & { inputTokensAbove: number }> };
type Raw = { id: string; name: string; api: AiGatewayApi; type: 'chat' | 'classifier'; reasoning?: boolean; input: ('text' | 'image')[];
  cost: RawCost; contextWindow: number; maxTokens?: number; compat?: Record<string, unknown>; thinkingLevelMap?: AiGatewayProfile['thinkingLevelMap']; inputLimits?: AiGatewayProfile['declaredInputLimits'] };
function freeze<T>(value: T): T { if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } return value; }
const price = (cost: RawCost): Required<ModelPricing> => ({ inputPerMillion: cost.input, outputPerMillion: cost.output, cacheReadPerMillion: cost.cacheRead, cacheWritePerMillion: cost.cacheWrite });
const mandatoryAdaptive = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'anthropic/claude-opus-5.5',
  'anthropic/claude-opus-5.5-fast', 'anthropic/claude-opus-5.5-batch', 'anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.5-batch']);

function profiles(data: unknown): readonly AiGatewayProfile[] {
  return freeze(Object.values(data as Record<string, Record<string, Raw>>).flatMap(rows => Object.values(rows)).map(row => ({ id: row.id, name: row.name, api: row.api, type: row.type,
    reasoning: row.reasoning === true, contextWindow: row.contextWindow, ...(row.maxTokens === undefined ? {} : { maxOutputTokens: row.maxTokens }),
    declaredInput: [...row.input], ...(row.thinkingLevelMap ? { thinkingLevelMap: { ...row.thinkingLevelMap,
      ...(mandatoryAdaptive.has(row.id) ? { off: null } : {}) } } : {}), compat: { ...row.compat },
    ...(newVercelChats.has(row.id) || row.id === phone.id ? { chatOnly: true as const } : {}),
    ...(Object.values(price(row.cost)).some(value => value > 0) ? { pricing: price(row.cost) } : {}),
    pricingTiers: (row.cost.tiers ?? []).map(tier => ({ inputTokensAbove: tier.inputTokensAbove, ...price(tier) })),
    ...(row.inputLimits ? { declaredInputLimits: structuredClone(row.inputLimits) } : {}) })));
}
// Append the five released text-only System One profiles without rewriting the pinned gateway snapshot.
function classifier(id: string, name: string, contextWindow: number, input: number): Raw {
  return { id, name, contextWindow, api: 'typesafe-system-one', type: 'classifier', input: ['text'],
    cost: { input, output: 0, cacheRead: 0, cacheWrite: 0 } };
}
const additions = [
  classifier('baseten/bison-1', 'Bison-1', 131072, 0.1),
  classifier('baseten/groundhog-1', 'Groundhog-1', 131072, 0.035),
  classifier('liquid/d1.3-ultra', 'Liquid d1.3 Ultra', 65536, 0.042),
  classifier('nace-ai/drex-max-v1.2', 'Drex Max v1.2', 262144, 0.04),
  classifier('subquadratic/subq-snap-1.2', 'SubQ Snap 1.2', 393216, 0.04),
];
export const vercelSplitUsageClassifiers = Object.freeze(additions.map(row => row.id));
// Overlay the released Messages delta without editing either archived JSON snapshot.
const archived = vercel['anthropic-messages'];
function message(id: string, name: string, contextWindow: number, maxTokens: number, vision: boolean,
  input: number, output: number, cacheRead: number, cacheWrite = 0): Raw {
  const adaptive = mandatoryAdaptive.has(id);
  return { id, name, api: 'anthropic-messages', type: 'chat', contextWindow, maxTokens, input: vision ? ['text', 'image'] : ['text'],
    reasoning: id !== 'scaledown/toolcall', cost: { input, output, cacheRead, cacheWrite },
    compat: { allowEmptySignature: true, ...(adaptive ? { forceAdaptiveThinking: true, supportsTemperature: false } : {}) },
    ...(adaptive ? { thinkingLevelMap: { xhigh: 'xhigh', max: 'max' } } : {}),
    ...(vision ? { inputLimits: { images: { resize: { maxWidth: 2000, maxHeight: 2000, maxBytes: 4718592, jpegQuality: 80 } } } } : {}) };
}
const updates = [
  message('alibaba/qwen3.8-27b', 'Qwen3.8 27B', 262144, 262144, true, 0.06, 1.96, 0.059),
  message('amazon/ergo-1.0', 'Ergo 1.0', 1048576, 131072, false, 1, 3, 0.03, 1.25),
  message('anthropic/claude-opus-5.5-batch', 'Claude Opus 5.5 (Batch)', 1000000, 128000, true, 2, 10, 0.1, 2.5),
  message('anthropic/claude-sonnet-5.5-batch', 'Claude Sonnet 5.5 (Batch)', 1000000, 128000, true, 1, 5, 0.05, 1.25),
  message('deepseek/deepseek-v4-pro-0813', 'DeepSeek V4 Pro 0813', 1048600, 1048600, false, 1.32, 3.96, 0.132),
  message('deepseek/deepseek-v4.1-flash-1017-ultrafast', 'DeepSeek V4.1 Flash 1017 Ultrafast', 1048576, 1048576, true, 1.2, 4.8, 0.024),
  message('google/gemini-4-argon', 'Gemini 4 Argon', 1000000, 1000000, true, 4, 20, 0.2),
  message('google/gemini-4-carbon', 'Gemini 4 Carbon', 1000000, 1000000, true, 4, 20, 0.2),
  message('google/gemini-4-neon-fast', 'Gemini 4 Neon (Fast)', 1000000, 1000000, true, 5.4, 27, 0.27),
  message('google/gemma-4-26b-a4b-it', 'Gemma 4 26B A4B IT', 262144, 131072, true, 0.15, 0.6, 0.015),
  message('humansand/ampersand-v0.1', 'Ampersand v0.1', 1000000, 32768, false, 1, 5.2, 0.2),
  message('minimax/minimax-m2.7', 'MiniMax M2.7', 204800, 131072, false, 0.3, 1.2, 0.06),
  message('particle/particle-1', 'Particle-1', 1048576, 1048576, true, 0.125, 0.5, 0.015),
  message('recursive/flint-v1.1', 'Flint v1.1', 262144, 262144, false, 0, 0, 0),
  message('reflection/beam', 'Beam 1.0', 1048576, 131072, false, 0.125, 0.4, 0.015),
  message('reflection/beam-contributor', 'Beam 1.0 Contributor', 1048576, 131072, false, 0, 0, 0),
  message('sakana/namazu', 'Sakana Namazu', 256000, 256000, true, 1.9, 6, 0.3),
  message('scaledown/toolcall', 'Toolcall', 1000000, 4096, false, 0, 0, 0),
  message('stepfun/step-5', 'Step 5', 1000000, 64000, true, 1, 2.7, 0.1),
  message('subquadratic/subq-savant-1.4', 'SubQ Savant 1.4', 4194304, 4194304, true, 0.1, 0.5, 0.01),
  message('tencent/hy4-flash', 'Hy4 Flash', 1024000, 64000, true, 0.07, 0.281, 0.003),
  message('thinkingmachines/inkling-2-mini', 'Inkling 2 Mini', 1048576, 1000000, true, 0.075, 0.3, 0.015),
  message('zai/glm-5.4', 'GLM 5.4', 1048576, 262144, true, 1.4, 4.4, 0.14),
];
const newVercelChats = new Set(updates.filter(row => !Object.hasOwn(archived, `chat:${row.id}`)).map(row => row.id));
const messages = { ...archived, ...Object.fromEntries(updates.map(row => [`chat:${row.id}`, row])) };
const sonnet = cloudflare['anthropic-messages']['chat:claude-sonnet-5-5'];
const phone: Raw = { id: `workers-ai/${CLOUDFLARE_PHONE}`, name: 'PhoneLLM Mini Alpha 2', type: 'chat', api: 'openai-completions',
  input: ['text'], contextWindow: 262140, maxTokens: 262140, cost: { input: 0.06, output: 0.24, cacheRead: 0, cacheWrite: 0 },
  compat: { supportsStore: false, supportsReasoningEffort: false, maxTokensField: 'max_tokens', supportsLongCacheRetention: false, sendSessionAffinityHeaders: true } };
const cf = profiles({ ...cloudflare, additions: [phone], 'anthropic-messages': { ...cloudflare['anthropic-messages'],
  'chat:claude-sonnet-5-5': { ...sonnet, cost: { ...sonnet.cost, cacheRead: 0.1 } } } });
const vc = profiles({ ...vercel, 'anthropic-messages': messages, additions });
export const CLOUDFLARE_AI_GATEWAY_MODELS = Object.freeze(cf.filter(model => model.type === 'chat'));
export const VERCEL_AI_GATEWAY_MODELS = Object.freeze(vc.filter(model => model.type === 'chat'));
export const VERCEL_AI_GATEWAY_CLASSIFIER_MODELS = Object.freeze(vc.filter(model => model.type === 'classifier').map(model => Object.freeze({ id: model.id, name: model.name,
  type: 'classifier' as const, api: 'typesafe-system-one' as const, contextWindow: model.contextWindow, ...(model.pricing ? { pricing: model.pricing } : {}), imageInput: model.declaredInput.includes('image') })));
export function gatewayModels(gateway: AiGatewayId): readonly AiGatewayProfile[] { return gateway === 'cloudflare-ai-gateway' ? cf : vc; }
export function gatewayProfile(gateway: AiGatewayId, model: string): AiGatewayProfile {
  const profile = gatewayModels(gateway).find(profile => profile.id === model);
  if (!profile) throw new Error('Gateway model is not supported.'); return profile;
}
export function gatewayBase(gateway: AiGatewayId, config: AiGatewayConfig): string {
  let value = config.baseUrl;
  if (!value && gateway === 'cloudflare-ai-gateway') {
    if (!config.accountId || !config.gatewayId || ![config.accountId, config.gatewayId].every(value => /^[a-zA-Z0-9_-]{1,128}$/u.test(value))) throw new Error('Cloudflare account and gateway IDs are required.');
    value = `https://gateway.ai.cloudflare.com/v1/${config.accountId}/${config.gatewayId}`;
  }
  value ??= 'https://ai-gateway.vercel.sh';
  try {
    const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
    return url.toString().replace(/\/+$/u, '');
  } catch { throw new Error('Invalid gateway base URL.'); }
}
export function gatewayEndpoint(gateway: AiGatewayId, base: string, api: AiGatewayApi): string {
  if (gateway === 'cloudflare-ai-gateway') {
    if (api === 'anthropic-messages') return `${base}/anthropic/v1/messages`;
    if (api === 'openai-completions') return `${base}/compat/chat/completions`;
    if (api === 'openai-responses') return `${base}/openai/responses`;
  } else {
    if (api === 'anthropic-messages') return `${base}/v1/messages`;
    if (api === 'typesafe-system-one') return `${base}/typesafe/v1/systemone`;
  }
  throw new Error('Gateway API is not supported.');
}
export function gatewayThinking(profile: AiGatewayProfile, options?: ChatOptions): PublishedThinkingLevel {
  const requested = options?.thinking ?? 'off'; if (!PUBLISHED_THINKING_LEVELS.includes(requested)) throw new Error('Invalid gateway thinking level.');
  if (!profile.reasoning || options?.thinking === undefined || (requested === 'off' && !mandatoryAdaptive.has(profile.id))) return 'off';
  return clampPublishedThinkingLevel(requested, PUBLISHED_THINKING_LEVELS.filter(level => profile.thinkingLevelMap?.[level] !== null
    && (!['xhigh', 'max'].includes(level) || profile.thinkingLevelMap?.[level] !== undefined)));
}
const defaults = { minimal: 1024, low: 2048, medium: 8192, high: 16384 } as const;
export function gatewayOutput(profile: AiGatewayProfile, options: ChatOptions = {}, messages: readonly Message[] = []): { maximum: number; budget?: number } {
  if (!profile.maxOutputTokens || profile.type !== 'chat') throw new Error('Gateway chat model is not supported.');
  if (options.maxTokens !== undefined && (!Number.isSafeInteger(options.maxTokens) || options.maxTokens < 1 || options.maxTokens > profile.maxOutputTokens)) throw new Error('Invalid gateway output limit.');
  if (profile.id === phone.id) return { maximum: phoneOutput(profile.contextWindow, messages, options) };
  const available = Math.max(1, profile.contextWindow - numericContextTokens(messages, options) - 4096);
  let maximum = Math.min(options.maxTokens ?? profile.maxOutputTokens, available), budget: number | undefined;
  const level = gatewayThinking(profile, options);
  if (profile.api === 'anthropic-messages' && level !== 'off' && !profile.compat.forceAdaptiveThinking) {
    const numeric = level === 'xhigh' || level === 'max' ? 'high' : level;
    budget = copyThinkingBudgets(options.thinkingBudgets)?.[numeric] ?? defaults[numeric];
    maximum = Math.min(maximum + budget, profile.maxOutputTokens, available); budget = Math.min(budget, Math.max(0, maximum - 1024));
  }
  if (profile.api === 'openai-responses') maximum = Math.max(16, maximum);
  return { maximum, ...(budget === undefined ? {} : { budget }) };
}
export function prepareGatewayOutputBudget(gateway: AiGatewayId, configured: string, owned: ChatOptions, messages?: readonly Message[]): Readonly<PreparedNativeOutputBudget> {
  const options = { ...owned, model: owned.model || configured };
  try {
    if (options.thinkingBudgets) options.thinkingBudgets = copyThinkingBudgets(options.thinkingBudgets);
    return Object.freeze({ options, maxTokens: gatewayOutput(gatewayProfile(gateway, options.model), options, messages).maximum });
  } catch (error) { if (error instanceof ProviderOutputBudgetError) throw error; throw new ProviderOutputBudgetError(); }
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export function prepareGatewayMessage(body: Record<string, unknown>, profile: AiGatewayProfile, options: ChatOptions | undefined, messages: readonly Message[]): Record<string, unknown> {
  const level = gatewayThinking(profile, options), output = gatewayOutput(profile, options, messages);
  body.max_tokens = output.maximum; delete body.thinking; delete body.output_config;
  if (profile.reasoning && level !== 'off') {
    body.thinking = profile.compat.forceAdaptiveThinking ? { type: 'adaptive', display: 'summarized' } : { type: 'enabled', budget_tokens: output.budget, display: 'summarized' };
    if (profile.compat.forceAdaptiveThinking) body.output_config = { effort: profile.thinkingLevelMap?.[level] ?? (level === 'minimal' ? 'low' : level) };
  } else if (profile.reasoning && profile.thinkingLevelMap?.off !== null) body.thinking = { type: 'disabled' };
  if (level !== 'off' || profile.compat.supportsTemperature === false) delete body.temperature;
  const system = [options?.systemPrompt, ...messages.filter(message => message.role === 'system').map(message => message.content)].filter(value => value?.trim()).join('\n\n');
  if (system) body.system = system; else delete body.system;
  const control = options?.cacheRetention === 'none' ? undefined : { type: 'ephemeral', ...(options?.cacheRetention === 'long' ? { ttl: '1h' } : {}) };
  if (typeof body.system === 'string') body.system = [{ type: 'text', text: body.system, ...(control ? { cache_control: control } : {}) }];
  if (Array.isArray(body.tools)) body.tools = body.tools.map((tool: Record<string, unknown>, index: number) => {
    const schema = record(tool.input_schema) ? tool.input_schema : {};
    const copy = { ...tool, input_schema: { type: 'object', properties: schema.properties ?? {}, required: schema.required ?? [] }, eager_input_streaming: true };
    delete (copy as Record<string, unknown>).strict;
    return { ...copy, ...(control && index === (body.tools as unknown[]).length - 1 ? { cache_control: control } : {}) };
  });
  if (control && Array.isArray(body.messages)) for (let index = body.messages.length - 1; index >= 0; index--) {
    const message = body.messages[index]; if (!record(message) || message.role !== 'user') continue;
    if (typeof message.content === 'string') message.content = [{ type: 'text', text: message.content, cache_control: control }];
    else if (Array.isArray(message.content) && message.content.length) message.content = message.content.map((block, position, blocks) => position === blocks.length - 1 ? { ...block, cache_control: control } : block);
    break;
  }
  return body;
}
export function prepareGatewayCompletion(body: Record<string, unknown>, profile: AiGatewayProfile, options: ChatOptions | undefined, messages: readonly Message[]): Record<string, unknown> {
  const level = gatewayThinking(profile, options); for (const key of ['store', 'max_completion_tokens', 'reasoning_effort', 'thinking', 'prompt_cache_key', 'prompt_cache_retention']) delete body[key];
  body.max_tokens = gatewayOutput(profile, options, messages).maximum;
  if (profile.compat.thinkingFormat === 'deepseek') body.thinking = { type: level === 'off' ? 'disabled' : 'enabled' };
  if (body.stream) body.stream_options = { include_usage: true };
  if (Array.isArray(body.tools)) for (const tool of body.tools) if (record(tool) && record(tool.function)) {
    if (profile.id === phone.id) delete tool.function.strict;
    else tool.function.strict = false;
  }
  if (Array.isArray(body.messages)) for (const message of body.messages) if (record(message) && message.role === 'developer') message.role = 'system';
  return body;
}
export function prepareGatewayResponse(body: Record<string, unknown>, profile: AiGatewayProfile, options: ChatOptions | undefined, messages: readonly Message[]): void {
  const level = gatewayThinking(profile, options); body.max_output_tokens = gatewayOutput(profile, options, messages).maximum; body.store = false;
  delete body.reasoning; delete body.include;
  if (profile.reasoning && level !== 'off') { body.reasoning = { effort: profile.thinkingLevelMap?.[level] ?? level, summary: 'auto' }; body.include = ['reasoning.encrypted_content']; }
  else if (profile.reasoning && profile.thinkingLevelMap?.off !== null) body.reasoning = { effort: profile.thinkingLevelMap?.off ?? 'none' };
  const role = profile.reasoning ? 'developer' : 'system';
  if (Array.isArray(body.input)) for (const item of body.input) if (record(item) && item.role === 'system') item.role = role;
  if (typeof body.instructions === 'string' && Array.isArray(body.input)) { body.input.unshift({ role, content: body.instructions }); delete body.instructions; }
  if (options?.cacheRetention !== 'none' && options?.sessionId) body.prompt_cache_key = Array.from(options.sessionId).slice(0, 64).join(''); else delete body.prompt_cache_key;
  if (options?.cacheRetention === 'long') body.prompt_cache_retention = '24h'; else delete body.prompt_cache_retention;
}
/** API counters and the gateway's own tiers/prices, never a guessed underlying vendor label. */
export function gatewayUsage(profile: AiGatewayProfile, value: unknown): ChatResponse['usage'] {
  if (!record(value)) return undefined;
  const token = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  const anthropic = profile.api === 'anthropic-messages', completions = profile.api === 'openai-completions';
  const input = token(anthropic ? value.input_tokens : completions ? value.prompt_tokens : value.input_tokens);
  const output = token(anthropic ? value.output_tokens : completions ? value.completion_tokens : value.output_tokens);
  const details = completions ? value.prompt_tokens_details : value.input_tokens_details;
  if (!anthropic && details !== undefined && !record(details)) return undefined;
  const read = token(anthropic ? value.cache_read_input_tokens ?? 0 : record(details) ? details.cached_tokens ?? 0 : 0);
  const write = token(anthropic ? value.cache_creation_input_tokens ?? 0 : record(details) ? details.cache_write_tokens ?? 0 : 0);
  const creation = value.cache_creation;
  const long = token(!anthropic || creation === undefined ? 0 : record(creation) ? creation.ephemeral_1h_input_tokens ?? 0 : undefined);
  if (input === undefined || output === undefined || read === undefined || write === undefined || long === undefined || long > write || !anthropic && read + write > input) return undefined;
  const fresh = anthropic ? input : input - read - write, total = fresh + read + write + output;
  if (!Number.isSafeInteger(total)) return undefined;
  let pricing = profile.pricing; for (const tier of profile.pricingTiers) if (fresh + read + write > tier.inputTokensAbove) pricing = tier;
  const observed = typeof value.cost === 'number' && Number.isFinite(value.cost) && value.cost >= 0 ? value.cost : undefined;
  const cost = observed ?? (pricing ? (fresh * pricing.inputPerMillion + output * pricing.outputPerMillion + read * pricing.cacheReadPerMillion + (write - long) * pricing.cacheWritePerMillion + long * pricing.inputPerMillion * 2) / 1_000_000 : undefined);
  return { promptTokens: fresh, completionTokens: output, cacheReadTokens: read, cacheWriteTokens: write, totalTokens: total, ...(cost === undefined ? {} : { costUsd: cost }) };
}
