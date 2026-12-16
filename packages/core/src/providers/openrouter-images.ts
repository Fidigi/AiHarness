import type { TokenUsage } from '../types/index.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import { SPECIALIZED_MODEL_LIMITS, validImageGeometry, validateGeneratedImages, type GeneratedImage, type ImageGenerationRequest } from './specialized-models.js';
import { OPENROUTER_DEDICATED_IMAGE_API, openRouterImageProfile, type OpenRouterImageApi } from './openrouter-images-metadata.js';
import { openRouterUsage } from './openrouter-usage.js';

export type NativeImageContent = { type: 'text'; text: string } | ({ type: 'image' } & GeneratedImage);
export interface NativeImageRequest extends Pick<ImageGenerationRequest, 'aspectRatio' | 'resolution'> { model: string; input: NativeImageContent[] }
export interface NativeImageResult {
  api: string; provider: string; model: string; output: NativeImageContent[];
  timestamp: number; responseId?: string; usage?: TokenUsage; stopReason: 'stop' | 'error' | 'aborted'; errorMessage?: string;
}
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
function invalid(): never { throw new Error('Invalid OpenRouter image response.'); }
export function copyNativeImageRequest(value: NativeImageRequest): NativeImageRequest {
  const request = copySessionCustomValue(value, SPECIALIZED_MODEL_LIMITS.responseBytes);
  if (!record(request) || Object.keys(request).some(key => !['model', 'input', 'aspectRatio', 'resolution'].includes(key))
    || !validImageGeometry(request) || typeof request.model !== 'string' || !request.model.trim() || Buffer.byteLength(request.model) > 500
    || !Array.isArray(request.input) || !request.input.length || request.input.length > 16) throw new Error('Invalid native image request.');
  let textBytes = 0;
  const images: GeneratedImage[] = [];
  const input = request.input.map((part): NativeImageContent => {
    if (!record(part)) throw new Error('Invalid native image request.');
    if (part.type === 'text' && typeof part.text === 'string' && part.text.length && Object.keys(part).every(key => ['type', 'text'].includes(key))) {
      textBytes += Buffer.byteLength(part.text);
      // Native wire sanitation: remove unpaired surrogates, retain valid pairs.
      return { type: 'text', text: part.text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '') };
    }
    if (part.type !== 'image' || Object.keys(part).some(key => !['type', 'mediaType', 'data'].includes(key))) throw new Error('Invalid native image request.');
    const image = validateGeneratedImages([{ mediaType: part.mediaType, data: part.data }])[0];
    images.push(image); return { type: 'image', ...image };
  });
  if (textBytes > SPECIALIZED_MODEL_LIMITS.inputBytes) throw new Error('Invalid native image request.');
  if (images.length) validateGeneratedImages(images);
  return { model: request.model, input, aspectRatio: request.aspectRatio, resolution: request.resolution };
}
const imageUrl = (part: GeneratedImage) => ({ type: 'image_url', image_url: { url: `data:${part.mediaType};base64,${part.data}` } });
export function openRouterImagesBody(request: NativeImageRequest, textOutput: boolean, api: OpenRouterImageApi): unknown {
  const aspect = request.aspectRatio === undefined ? {} : { aspect_ratio: request.aspectRatio };
  if (api === OPENROUTER_DEDICATED_IMAGE_API) {
    const prompt = request.input.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n\n').trim();
    if (!prompt) throw new Error('Image generation requires a text prompt.');
    const references = request.input.flatMap(part => part.type === 'image' ? [imageUrl(part)] : []);
    return { model: request.model, prompt, response_format: 'b64_json', ...aspect,
      ...(request.resolution === undefined ? {} : { resolution: request.resolution }),
      ...(references.length ? { input_references: references } : {}) };
  }
  return { model: request.model, messages: [{ role: 'user', content: request.input.map(part => part.type === 'text'
    ? { type: 'text', text: part.text } : imageUrl(part)) }],
    stream: false, modalities: textOutput ? ['image', 'text'] : ['image'],
    ...(request.aspectRatio !== undefined || request.resolution !== undefined ? { image_config: { ...aspect,
      ...(request.resolution === undefined ? {} : { image_size: request.resolution }) } } : {}) };
}
function inlineImage(url: string): { mediaType: string; data: string } {
  if (!url.startsWith('data:')) invalid();
  const separator = url.indexOf(';base64,');
  if (separator < 0) invalid();
  return { mediaType: url.slice(5, separator), data: url.slice(separator + 8) };
}
export function openRouterImagesOutput(body: unknown, api: OpenRouterImageApi): { output: NativeImageContent[]; responseId?: string } {
  if (api === OPENROUTER_DEDICATED_IMAGE_API) {
    if (!record(body) || body.error || !Array.isArray(body.data) || !body.data.length || body.data.length > SPECIALIZED_MODEL_LIMITS.images) invalid();
    const images = body.data.map(item => {
      if (!record(item) || typeof item.b64_json !== 'string' || !item.b64_json) invalid();
      if (item.b64_json.startsWith('data:')) return inlineImage(item.b64_json);
      if (typeof item.media_type !== 'string' || !item.media_type.trim()) invalid();
      return { mediaType: item.media_type.trim(), data: item.b64_json };
    });
    return { output: validateGeneratedImages(images).map(image => ({ type: 'image', ...image })) };
  }
  if (!record(body) || !Array.isArray(body.choices) || !record(body.choices[0])) invalid();
  const choice = body.choices[0], message = choice.message;
  if (!record(message) || body.error || choice.error
    || (choice.finish_reason != null && choice.finish_reason !== 'stop' && choice.finish_reason !== 'end')
    || message.refusal || (Array.isArray(message.tool_calls) && message.tool_calls.length)) invalid();
  const output: NativeImageContent[] = [];
  if (message.content !== undefined && message.content !== null) {
    if (typeof message.content !== 'string' || Buffer.byteLength(message.content) > SPECIALIZED_MODEL_LIMITS.inputBytes) invalid();
    if (message.content) output.push({ type: 'text', text: message.content });
  }
  if (message.images !== undefined) {
    if (!Array.isArray(message.images) || message.images.length > SPECIALIZED_MODEL_LIMITS.images) invalid();
    const images = message.images.map((item: unknown) => {
      if (!record(item)) invalid();
      const url = typeof item.image_url === 'string' ? item.image_url : record(item.image_url) ? item.image_url.url : undefined;
      if (typeof url !== 'string') invalid();
      return inlineImage(url);
    });
    if (images.length) output.push(...validateGeneratedImages(images).map(image => ({ type: 'image' as const, ...image })));
  }
  if (!output.length) invalid();
  if (body.id !== undefined && (typeof body.id !== 'string' || !body.id.length || Buffer.byteLength(body.id) > 500)) invalid();
  return { output, ...(typeof body.id === 'string' ? { responseId: body.id } : {}) };
}
function validCost(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}
export function openRouterImagesUsage(value: unknown, model: string, api: OpenRouterImageApi): TokenUsage | undefined {
  if (!record(value)) return undefined;
  const profile = openRouterImageProfile(model), rates = profile?.pricing, imageRate = profile?.imageOutputPerMillion;
  const usage = openRouterUsage(value, rates && Object.values(rates).some(rate => rate > 0) ? rates : undefined, 'openrouter-images') ?? {};
  if (typeof value.total_tokens === 'number' && Number.isSafeInteger(value.total_tokens) && value.total_tokens >= 0) {
    usage.totalTokens = Math.max(usage.totalTokens ?? 0, value.total_tokens);
  }
  const details = record(value.completion_tokens_details) ? value.completion_tokens_details : undefined;
  const isOutputSubset = (tokens: unknown): tokens is number => typeof tokens === 'number' && Number.isSafeInteger(tokens)
    && tokens >= 0 && usage.outputTokens !== undefined && tokens <= usage.outputTokens;
  if (isOutputSubset(details?.reasoning_tokens)) usage.reasoningTokens = details.reasoning_tokens;
  if (isOutputSubset(details?.image_tokens)) usage.imageOutputTokens = details.image_tokens;
  if (imageRate !== undefined && rates && usage.inputTokens !== undefined && usage.outputTokens !== undefined) {
    const imageTokens = usage.imageOutputTokens ?? (details?.image_tokens === undefined ? usage.outputTokens : undefined);
    if (imageTokens === undefined) delete usage.costUsd; // Do not guess the split of a malformed reported count.
    else usage.costUsd = (usage.inputTokens * rates.inputPerMillion + (usage.outputTokens - imageTokens) * rates.outputPerMillion
      + imageTokens * imageRate + (usage.cacheReadTokens ?? 0) * rates.cacheReadPerMillion
      + (usage.cacheWriteTokens ?? 0) * rates.cacheWritePerMillion) / 1_000_000;
  }
  if (validCost(value.cost)) {
    if (value.is_byok === false || (value.is_byok === undefined && api === OPENROUTER_DEDICATED_IMAGE_API)) usage.costUsd = value.cost;
    else if (value.is_byok === true && record(value.cost_details)) {
      const { upstream_inference_cost: total, upstream_inference_prompt_cost: prompt, upstream_inference_completions_cost: completion } = value.cost_details;
      const upstream = total === null && validCost(prompt) && validCost(completion) ? prompt + completion : total;
      if (validCost(upstream) && validCost(value.cost + upstream)) usage.costUsd = value.cost + upstream;
    }
  }
  return Object.keys(usage).length ? usage : undefined;
}
