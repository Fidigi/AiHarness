import type { AiProvider } from './index.js';
import type { ModelPricing, TokenUsage } from '../types/index.js';
import { copyQuestionClassificationRequest, copyQuestionAnswers, type QuestionClassificationRequest, type QuestionClassificationResult } from './classification-questions.js';
import { calculatePublishedModelCost } from './model-metadata.js';
import { classifierGenerations, codemodeClassifierAffinity } from './classifier-affinity.js';
import { specializedOwners, withdrawnOperation } from './specialized-withdrawals.js';
import { openRouterImageDispatch } from './openrouter-finish.js';
import { specializedObserver, specializedObservers } from './specialized-response.js';

/** AiHarness-owned SDK contract. Descriptors never contain endpoints or credentials. */
export type SpecializedModelType = 'classifier' | 'image';
export interface SpecializedModel { id: string; type: SpecializedModelType; provider: string; model: string; virtual?: boolean; imageInput?: boolean;
  name?: string; api?: string; contextWindow?: number; pricing?: ModelPricing }
export interface ClassificationRequest { model: string; input: string; labels: string[]; images?: GeneratedImage[] }
export interface ClassificationResult { label: string; usage?: TokenUsage; responseId?: string }
export interface ImageGenerationRequest {
  model: string; prompt: string; count?: number; size?: '256x256' | '512x512' | '1024x1024';
  aspectRatio?: string; resolution?: '1K' | '2K' | '4K'; images?: GeneratedImage[];
}
export interface GeneratedImage { mediaType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string }
export interface ImageGenerationResult { images: GeneratedImage[]; usage?: TokenUsage }
/** The host SDK may bind an operation's physical API independently of its model ID. */
export interface SpecializedModelOptions {
  signal?: AbortSignal;
  api?: string;
  /** Per physical HTTP response, before retry or decoding. No raw headers; listener failures are isolated. */
  onResponse?: (event: Readonly<{ status: number; retryAfterSeconds?: number }>) => void;
}
function classifierDispatch(options: SpecializedModelOptions, dispatch: SpecializedModelOptions, { provider, model }: ResolvedSpecializedModel): SpecializedModelOptions {
  if (model.api) dispatch.api = model.api;
  const binding = codemodeClassifierAffinity.get(options);
  if (binding && !binding.provider) codemodeClassifierAffinity.set(dispatch, { sessionId: binding.sessionId, provider });
  return dispatch;
}
export const SPECIALIZED_FAILURE = 'Specialized model operation failed or was cancelled.';
/** Observed provider accounting may survive an invalid answer; no response body or cause is retained. */
export class SpecializedModelError extends Error {
  declare readonly responseId?: string;
  readonly usage?: Readonly<TokenUsage>;
  constructor(message: string, usage?: TokenUsage) {
    super(message);
    this.name = 'SpecializedModelError';
    const copied = safeUsage(usage);
    this.usage = copied ? Object.freeze(copied) : undefined;
  }
}
export type SpecializedModelRequest = ClassificationRequest | QuestionClassificationRequest | ImageGenerationRequest;
export type BeforeSpecializedModel = (type: SpecializedModelType, request: SpecializedModelRequest, signal: AbortSignal) => Promise<SpecializedModelRequest>;
/** Explicit live host authority; metadata never constructs providers or resolves credentials. */
export type SpecializedProviderSource = () => ReadonlyMap<string, AiProvider>;
interface ResolvedSpecializedModel { model: SpecializedModel; provider: AiProvider; pricingProvider: string }
export const SPECIALIZED_MODEL_LIMITS = Object.freeze({ models: 100, inputBytes: 32_768, labels: 100,
  images: 4, imageBytes: 8 * 1024 * 1024, responseBytes: 12 * 1024 * 1024, timeoutMs: 10_000 });

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function text(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= maximum;
}
export function validateClassificationRequest(value: unknown): asserts value is ClassificationRequest {
  if (!object(value) || Object.keys(value).some(key => !['model', 'input', 'labels', 'images'].includes(key))
    || !text(value.model, 500) || !text(value.input, SPECIALIZED_MODEL_LIMITS.inputBytes)
    || !Array.isArray(value.labels) || !value.labels.length || value.labels.length > SPECIALIZED_MODEL_LIMITS.labels
    || !value.labels.every(label => text(label, 500)) || new Set(value.labels).size !== value.labels.length) {
    throw new Error('Invalid classification request.');
  }
  if (value.images !== undefined) validateGeneratedImages(value.images, SPECIALIZED_MODEL_LIMITS.images);
}
function copyClassificationRequest(request: ClassificationRequest): ClassificationRequest {
  validateClassificationRequest(request);
  return { model: request.model, input: request.input, labels: [...request.labels],
    ...(request.images === undefined ? {} : { images: validateGeneratedImages(request.images, SPECIALIZED_MODEL_LIMITS.images) }) };
}
export function validImageGeometry(value: Record<string, unknown>): value is Record<string, unknown> & Pick<ImageGenerationRequest, 'aspectRatio' | 'resolution'> {
  return (value.aspectRatio === undefined || (typeof value.aspectRatio === 'string'
    && /^[1-9]\d?:[1-9]\d?(?![\s\S])/u.test(value.aspectRatio)))
    && (value.resolution === undefined || value.resolution === '1K' || value.resolution === '2K' || value.resolution === '4K');
}
export function validateImageGenerationRequest(value: unknown): asserts value is ImageGenerationRequest {
  if (!object(value) || Object.keys(value).some(key => !['model', 'prompt', 'count', 'size', 'aspectRatio', 'resolution', 'images'].includes(key))
    || !text(value.model, 500) || !text(value.prompt, SPECIALIZED_MODEL_LIMITS.inputBytes) || !validImageGeometry(value)
    || (value.count !== undefined && (!Number.isSafeInteger(value.count) || Number(value.count) < 1 || Number(value.count) > SPECIALIZED_MODEL_LIMITS.images))
    || (value.size !== undefined && !['256x256', '512x512', '1024x1024'].includes(String(value.size)))) {
    throw new Error('Invalid image generation request.');
  }
  if (value.images !== undefined) validateGeneratedImages(value.images, SPECIALIZED_MODEL_LIMITS.images);
}
function safeUsage(value: unknown): TokenUsage | undefined {
  if (!object(value)) return undefined;
  const usage: TokenUsage = {};
  for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'totalTokens', 'costUsd'] as const) {
    const item = value[key];
    if (typeof item === 'number' && Number.isFinite(item) && item >= 0 && item <= Number.MAX_SAFE_INTEGER) usage[key] = item;
  }
  for (const key of ['reasoningTokens', 'imageOutputTokens'] as const) {
    const item = value[key];
    if (typeof item === 'number' && Number.isSafeInteger(item) && item >= 0 && usage.outputTokens !== undefined && item <= usage.outputTokens) usage[key] = item;
  }
  return Object.keys(usage).length ? usage : undefined;
}
export function validateGeneratedImages(value: unknown, count = 4): GeneratedImage[] {
  if (!Array.isArray(value) || !value.length || value.length > count) throw new Error('Invalid image result.');
  let bytes = 0;
  return value.map(image => {
    if (!object(image) || !['image/png', 'image/jpeg', 'image/webp'].includes(String(image.mediaType))
      || !text(image.data, SPECIALIZED_MODEL_LIMITS.responseBytes) || image.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(image.data)) {
      throw new Error('Invalid image result.');
    }
    const binary = Buffer.from(image.data, 'base64');
    bytes += binary.length;
    const valid = image.mediaType === 'image/png' ? binary.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : image.mediaType === 'image/jpeg' ? binary[0] === 255 && binary[1] === 216 && binary[2] === 255
      : binary.subarray(0, 4).toString() === 'RIFF' && binary.subarray(8, 12).toString() === 'WEBP';
    if (!valid || bytes > SPECIALIZED_MODEL_LIMITS.imageBytes) throw new Error('Invalid or oversized image result.');
    return { mediaType: image.mediaType as GeneratedImage['mediaType'], data: image.data };
  });
}

/** A live, credential-private provider bridge shared by SDK and every code-mode host. */
export class SpecializedModels {
  constructor(private readonly provider: AiProvider, private readonly redact: (value: string) => string = value => value,
    private readonly before?: BeforeSpecializedModel, private readonly additional?: SpecializedProviderSource) {}
  private ownModelsOfType(type: SpecializedModelType, scoped: boolean): SpecializedModel[] {
    if (!['classifier', 'image'].includes(type)) throw new Error('Invalid specialized model type.');
    try {
      const candidates = scoped ? this.provider.getSpecializedModels(type) : this.provider.getSpecializedModels();
      const provider = this.redact(this.provider.getProviderType());
      if (!Array.isArray(candidates) || candidates.length > SPECIALIZED_MODEL_LIMITS.models || !text(provider, 500)) {
        throw new Error('Invalid model metadata.');
      }
      const seen = new Set<string>();
      return candidates.flatMap(candidate => {
        if (!object(candidate) || candidate.type !== type || !text(candidate.id, 500) || !text(candidate.model, 500)) return [];
        if (withdrawnOperation(this.provider, type, candidate.model)) return [];
        const id = this.redact(candidate.id); const model = this.redact(candidate.model);
        if (!text(id, 500) || !text(model, 500) || seen.has(id)) return [];
        seen.add(id);
        const name = typeof candidate.name === 'string' ? this.redact(candidate.name) : undefined;
        const api = typeof candidate.api === 'string' ? this.redact(candidate.api) : undefined;
        const priceKeys = ['inputPerMillion', 'outputPerMillion', 'cacheReadPerMillion', 'cacheWritePerMillion'] as const;
        const prices = candidate.pricing;
        const pricing = object(prices) && ['inputPerMillion', 'outputPerMillion'].every(key => typeof prices[key] === 'number')
          && priceKeys.every(key => prices[key] === undefined || (typeof prices[key] === 'number' && Number.isFinite(prices[key]) && prices[key] >= 0 && prices[key] <= Number.MAX_SAFE_INTEGER))
          ? Object.fromEntries(priceKeys.filter(key => prices[key] !== undefined).map(key => [key, prices[key]])) as unknown as ModelPricing : undefined;
        return [{ id, type, provider, model, ...(text(name, 500) ? { name } : {}),
          ...(api && /^[a-z][a-z0-9-]{0,63}$/u.test(api) ? { api } : {}),
          ...(typeof candidate.contextWindow === 'number' && Number.isSafeInteger(candidate.contextWindow) && candidate.contextWindow > 0 ? { contextWindow: candidate.contextWindow } : {}),
          ...(pricing ? { pricing } : {}), ...(candidate.virtual === true ? { virtual: true } : {}),
          ...(candidate.imageInput === true ? { imageInput: true } : {}) }];
      });
    } catch { throw new Error('Specialized model metadata is unavailable.'); }
  }
  private collect(type: SpecializedModelType, available: boolean): ResolvedSpecializedModel[] {
    if (!['classifier', 'image'].includes(type)) throw new Error('Invalid specialized model type.');
    const sources: Array<[string | undefined, AiProvider]> = [[undefined, this.provider]];
    const additional = this.additional?.();
    if (additional) {
      if (additional.size > SPECIALIZED_MODEL_LIMITS.models) throw new Error('Invalid model metadata.');
      for (const [name, provider] of additional) {
        if (!/^[a-z0-9][a-z0-9._-]{0,127}$/u.test(name)) throw new Error('Invalid model metadata.');
        if (provider !== this.provider) sources.push([name, provider]);
      }
    }
    const result: ResolvedSpecializedModel[] = [], seen = new Set<string>();
    for (const [name, provider] of sources) {
      if (available && !provider.validateConfig()) continue;
      // Auxiliary sources keep their existing bounded view; only the selected adapter may expand by operation.
      for (const candidate of new SpecializedModels(provider, this.redact).ownModelsOfType(type, name === undefined)) {
        const model = name ? { ...candidate, id: this.redact(`${name}::${candidate.id}`), provider: this.redact(name) } : candidate;
        if (!text(model.id, 500) || seen.has(model.id)) throw new Error('Invalid model metadata.');
        seen.add(model.id); result.push({ model, provider, pricingProvider: candidate.provider });
        if (result.length > SPECIALIZED_MODEL_LIMITS.models) throw new Error('Invalid model metadata.');
      }
    }
    return result;
  }
  getModelsOfType(type: SpecializedModelType): SpecializedModel[] {
    try { return this.collect(type, false).map(item => item.model); }
    catch { throw new Error('Specialized model metadata is unavailable.'); }
  }
  getAvailableOfType(type: SpecializedModelType): SpecializedModel[] {
    try { return this.collect(type, true).map(item => item.model); }
    catch { throw new Error('Specialized model availability is unavailable.'); }
  }
  private assertCurrent(type: SpecializedModelType, id: string, captured: ResolvedSpecializedModel, usage?: TokenUsage): void {
    if (captured.provider === this.provider) return;
    try {
      const current = this.resolve(type, id);
      if (current.provider === captured.provider && current.model.model === captured.model.model && current.model.api === captured.model.api) return;
    } catch { /* Withdrawn or malformed live authority cannot publish a result. */ }
    throw new SpecializedModelError('Specialized model changed during execution.', usage);
  }
  private bindObserver(options: SpecializedModelOptions, dispatch: SpecializedModelOptions, selected: ResolvedSpecializedModel): void {
    const observe = specializedObserver(options);
    if (!observe || selected.model.virtual) return;
    specializedObservers.set(dispatch, event => {
      this.assertCurrent(selected.model.type, selected.model.id, selected);
      if (dispatch.signal?.aborted) return;
      const delay = event.retryAfterSeconds;
      return observe(delay !== undefined && this.redact(String(delay)) !== String(delay)
        ? Object.freeze({ status: event.status }) : event);
    });
  }
  private generation(result: object, dispatch: SpecializedModelOptions): { responseId?: string } {
    const source = classifierGenerations.get(result);
    return source?.dispatch === dispatch && !dispatch.signal?.aborted && this.redact(source.id) === source.id
      ? { responseId: source.id } : {};
  }
  private async currentOperation<T extends { usage?: TokenUsage }>(id: string, selected: ResolvedSpecializedModel, pending: Promise<T>): Promise<T> {
    const result = await pending.catch(error => {
      if (error instanceof SpecializedModelError) this.assertCurrent(selected.model.type, id, selected, error.usage);
      throw error;
    });
    this.assertCurrent(selected.model.type, id, selected, result.usage);
    return result;
  }
  getModelOfType(type: SpecializedModelType): SpecializedModel | undefined { return this.getAvailableOfType(type)[0]; }
  async classify(request: ClassificationRequest, options: SpecializedModelOptions = {}): Promise<ClassificationResult> {
    request = copyClassificationRequest(request);
    const initialModel = this.resolve('classifier', request.model);
    if (request.images && initialModel.model.imageInput !== true) throw new Error('Classification model does not support image input.');
    return this.bounded(options.signal, async (signal, dispatch) => {
      const transformed = this.before ? await this.before('classifier', request, signal) : request;
      validateClassificationRequest(transformed);
      if (signal.aborted) throw new Error('Cancelled.');
      request = copyClassificationRequest(transformed);
      const selected = this.resolve('classifier', request.model), model = selected.model;
      if (request.images && model.imageInput !== true) throw new Error('Classification model does not support image input.');
      this.bindObserver(options, dispatch, selected);
      const result = await this.currentOperation(request.model, selected,
        selected.provider.classify({ ...request, model: model.model }, classifierDispatch(options, dispatch, selected)));
      if (!object(result) || !request.labels.includes(result.label)) throw new Error('Invalid classification result.');
      const usage = safeUsage(result.usage);
      if (usage && usage.costUsd === undefined && usage.inputTokens !== undefined && usage.outputTokens !== undefined) {
        const costUsd = calculatePublishedModelCost(selected.pricingProvider, model.model, usage);
        if (costUsd !== undefined) usage.costUsd = costUsd;
      }
      return { label: this.redact(result.label), usage, ...this.generation(result, dispatch) };
    });
  }
  async classifyQuestions(request: QuestionClassificationRequest, options: SpecializedModelOptions = {}): Promise<QuestionClassificationResult> {
    request = copyQuestionClassificationRequest(request);
    const initial = this.resolve('classifier', request.model);
    if (request.images && initial.model.imageInput !== true) throw new Error('Classification model does not support image input.');
    return this.bounded(options.signal, async (signal, dispatch) => {
      const transformed = this.before ? await this.before('classifier', request, signal) : request;
      if (signal.aborted) throw new Error('Cancelled.');
      request = copyQuestionClassificationRequest(transformed);
      const selected = this.resolve('classifier', request.model), model = selected.model;
      if (request.images && model.imageInput !== true) throw new Error('Classification model does not support image input.');
      this.bindObserver(options, dispatch, selected);
      const result = await this.currentOperation(request.model, selected,
        selected.provider.classifyQuestions({ ...request, model: model.model }, classifierDispatch(options, dispatch, selected)));
      const answers = copyQuestionAnswers(result.answers, request.questions);
      const usage = safeUsage(result.usage);
      if (usage && usage.costUsd === undefined && usage.inputTokens !== undefined && usage.outputTokens !== undefined) {
        const costUsd = calculatePublishedModelCost(selected.pricingProvider, model.model, usage);
        if (costUsd !== undefined) usage.costUsd = costUsd;
      }
      const scrub = (value: string | number | boolean) => typeof value === 'string' ? this.redact(value) : value;
      return { answers: Object.fromEntries(Object.entries(answers).map(([id, answer]) => [this.redact(id), {
        value: scrub(answer.value), probabilities: answer.probabilities.map(item => ({ value: scrub(item.value), probability: item.probability })),
      }])), usage, ...this.generation(result, dispatch) };
    });
  }
  async generateImages(request: ImageGenerationRequest, options: SpecializedModelOptions = {}): Promise<ImageGenerationResult> {
    validateImageGenerationRequest(request);
    const initial = this.resolve('image', request.model);
    if (request.images && !initial.model.imageInput) throw new Error('Image model does not support reference images.');
    request = { ...request, ...(request.images ? { images: validateGeneratedImages(request.images) } : {}) };
    return this.bounded(options.signal, async (signal, dispatch) => {
      const transformed = this.before ? await this.before('image', request, signal) : request;
      validateImageGenerationRequest(transformed);
      if (signal.aborted) throw new Error('Cancelled.');
      request = transformed;
      const selected = this.resolve('image', request.model), model = selected.model;
      if (request.images && !model.imageInput) throw new Error('Image model does not support reference images.');
      if (specializedOwners.get(selected.provider) === 'openrouter') {
        openRouterImageDispatch.set(dispatch, { provider: selected.provider, model: model.model });
      }
      this.bindObserver(options, dispatch, selected);
      const result = await this.currentOperation(request.model, selected,
        selected.provider.generateImages({ ...request, model: model.model }, dispatch));
      return { images: validateGeneratedImages(result.images, request.count ?? 1), usage: safeUsage(result.usage) };
    });
  }
  private resolve(type: SpecializedModelType, id: string): ResolvedSpecializedModel {
    let candidates: ResolvedSpecializedModel[];
    try { candidates = this.collect(type, true); }
    catch { throw new Error('Specialized model availability is unavailable.'); }
    const model = candidates.find(item => item.model.id === id);
    if (!model) throw new Error('Specialized model is not available.');
    return model;
  }
  private async bounded<T>(external: AbortSignal | undefined, operation: (signal: AbortSignal, dispatch: SpecializedModelOptions) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const signal = external ? AbortSignal.any([controller.signal, external]) : controller.signal;
    const timer = setTimeout(() => controller.abort(), SPECIALIZED_MODEL_LIMITS.timeoutMs);
    let abort!: () => void;
    const cancelled = new Promise<never>((_resolve, reject) => {
      abort = () => reject(new Error('Specialized model operation cancelled or timed out.'));
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
    const dispatch = { signal };
    try { return await Promise.race([Promise.resolve().then(() => { if (signal.aborted) throw new Error('Cancelled.'); return operation(signal, dispatch); }), cancelled]); }
    catch (error) {
      if (!(error instanceof SpecializedModelError)) throw new Error(SPECIALIZED_FAILURE);
      const image = openRouterImageDispatch.get(dispatch);
      const message = image?.refusal === error && image.message && !signal.aborted && this.redact(image.message) === image.message
        ? image.message : SPECIALIZED_FAILURE;
      throw Object.assign(new SpecializedModelError(message, error.usage), this.generation(error, dispatch));
    }
    finally { clearTimeout(timer); signal.removeEventListener('abort', abort); controller.abort(); }
  }
}
