import type { ModelPricing } from '../types/index.js';

export interface OpenRouterClassifierProfile {
  readonly id: string; readonly name: string; readonly type: 'classifier'; readonly api: 'typesafe-system-one';
  readonly contextWindow: number;
  readonly declaredInput: readonly ('text' | 'image')[];
  readonly imageInput: boolean;
  readonly declaredPricing: Readonly<Required<ModelPricing>>;
  /** Zero-only fallback tables do not establish free calls. */
  readonly pricing?: Readonly<Required<ModelPricing>>;
}
type Row = readonly [string, string, number, boolean, number, number?];
// Reviewed Pi 1.8.0 OpenRouter classifier declarations, not live availability.
const released: readonly Row[] = [
  ['~liquid/d1-latest', 'LiquidAI: d1 Latest', 65536, true, 0.02],
  ['~liquid/d1-ultra-latest', 'LiquidAI: d1-ultra Latest', 65536, true, 0.042],
  ['~perplexity/pplx-decider-flash-latest', 'Perplexity: Decider Flash Latest', 262144, true, 0.01],
  ['~perplexity/pplx-decider-flash-latest:free', 'Perplexity: Decider Flash Latest (free)', 262144, true, 0],
  ['~perplexity/pplx-decider-latest', 'Perplexity: Decider Latest', 262144, true, 0.02],
  ['~perplexity/pplx-decider-latest:free', 'Perplexity: Decider Latest (free)', 262144, true, 0],
  ['~typesafe/jev-latest', 'TypeSafe: Jev Latest', 262144, true, 0.042],
  ['antdigital/lingdt-decision-fast-1.0:free', 'Ant Digital: LingDT Decision Fast 1.0 (free)', 32768, false, 0],
  ['baseten/bison-1', 'Baseten: Bison 1', 135168, true, 0.1],
  ['baseten/elephant-1', 'Baseten: Elephant 1', 16384, true, 0.035],
  ['baseten/groundhog-1', 'Baseten: Groundhog 1', 16384, true, 0.035],
  ['baseten/joey-1', 'Baseten: Joey 1', 16384, true, 0.01],
  ['baseten/mammoth-1', 'Baseten: Mammoth 1', 16384, true, 0.1],
  ['cloudflare/clairic', 'Cloudflare: Clairic', 65536, true, 0.1],
  ['cloudflare/clef', 'Cloudflare: Clef', 65537, true, 0.192],
  ['cloudflare/clef-flash', 'Cloudflare: Clef Flash', 24576, true, 0.038],
  ['cloudflare/clef-omni', 'Cloudflare: Clef Omni', 65536, true, 0.15],
  ['google/gemini-decision-1', 'Google: Gemini Decision 1', 262144, true, 0.1],
  ['heygen/heygen-decision-1', 'HeyGen: HeyGen Decision 1', 262144, true, 0.14],
  ['heygen/heygen-decision-1-turbo', 'HeyGen: HeyGen Decision 1 Turbo', 262144, true, 0.09],
  ['jaredpalmer/kev-4b', 'Jared Palmer: Kev 4B', 8192, false, 0.042],
  ['liquid/d1-ultra', 'LiquidAI: d1-ultra', 32768, true, 0.042, 0.042],
  ['liquid/d1.2', 'LiquidAI: d1.2', 65536, true, 0.02],
  ['liquid/d1.2-ultra', 'LiquidAI: d1.2-ultra', 65536, true, 0.042],
  ['liquid/d1.3-ultra', 'LiquidAI: d1.3-ultra', 65536, true, 0.042],
  ['microsoft/microsoft-decision-1', 'Microsoft: Microsoft-Decision-1', 32768, false, 0.042],
  ['microsoft/microsoft-decision-1.1', 'Microsoft: Microsoft-Decision-1.1', 32768, true, 0.042],
  ['morph/reflex', 'Morph: Reflex', 65536, true, 0.042, 0.002],
  ['nace-ai/drex-max', 'Nace.AI: Drex Max', 262144, true, 0.06, 0.06],
  ['nace-ai/drex-max-finance', 'Nace.AI: Drex Max Finance', 262144, true, 0.06, 0.06],
  ['nace-ai/drex-v1.5', 'Nace.AI: Drex v1.5', 131072, false, 0.04],
  ['nace-ai/drex-v2.0', 'Nace.AI: Drex v2.0', 131072, false, 0.06],
  ['openai/gpt-6-luna-decisions', 'OpenAI: GPT-6 Luna Decisions', 1050000, true, 0.1],
  ['parallel/decisions-fast', 'Parallel: Decisions Fast', 32000, false, 0],
  ['perplexity/pplx-decider-flash-v1.2', 'Perplexity: Decider Flash V1.2', 262144, true, 0.01],
  ['perplexity/pplx-decider-flash-v1.3:free', 'Perplexity: Decider Flash V1.3 (free)', 262144, true, 0],
  ['perplexity/pplx-decider-v1.2', 'Perplexity: Decider V1.2', 262144, true, 0.02],
  ['perplexity/pplx-decider-v1.3:free', 'Perplexity: Decider V1.3 (free)', 262144, true, 0],
  ['respan/span-01', 'Respan: Span-01', 4096, false, 0.02],
  ['respan/span-01-lite', 'Respan: Span-01 Lite', 4096, false, 0],
  ['respan/span-01-lite:free', 'Respan: Span-01 Lite (free)', 4096, false, 0],
  ['respan/span-02', 'Respan: Span-02', 131072, true, 0.01],
  ['scaledown/classify-1', 'ScaleDown: Classify-1', 1000000, true, 0.04],
  ['togethercomputer/tev1-4b-experimental', 'Together: Tev1 4B Experimental', 32768, false, 0.042],
  ['typesafe/jev-1.13', 'TypeSafe: Jev 1.13', 262144, true, 0.042],
  ['typesafe/jev-1.14', 'TypeSafe: Jev 1.14', 262144, true, 0.042],
  ['upstage/solar-decide', 'Upstage: Solar Decide', 524288, false, 0.05, 0.05],
  ['upstage/solar-decide-flash', 'Upstage: Solar Decide Flash', 524288, false, 0.05, 0.05],
];
// Keep existing proxy selections without inferring any new capabilities from the archived rows.
const archived: readonly Row[] = [
  ['~perplexity/pplx-decider-27b-latest', 'Perplexity: Decider 27B Latest', 262144, true, 0.02],
  ['inception/mercury-decide', 'Inception: Mercury Decide', 65536, false, 0.02],
  ['inception/mercury-decide:free', 'Inception: Mercury Decide (free)', 65536, false, 0],
  ['liquid/d1', 'LiquidAI: d1', 65536, false, 0.04, 0.04],
  ['perplexity/pplx-decider-v1.1-27b', 'Perplexity: Decider V1.1 27B', 262144, true, 0.02],
];
export const OPENROUTER_CLASSIFIER_MODELS: readonly OpenRouterClassifierProfile[] = Object.freeze([...released, ...archived].map(
  ([id, name, contextWindow, image, inputPerMillion, cacheReadPerMillion = 0], index) => {
    const declaredPricing = Object.freeze({ inputPerMillion, outputPerMillion: 0, cacheReadPerMillion, cacheWritePerMillion: 0 });
    return Object.freeze({ id, name, contextWindow, type: 'classifier' as const, api: 'typesafe-system-one' as const,
      declaredInput: Object.freeze(image ? ['text', 'image'] as const : ['text'] as const), imageInput: image && index < released.length,
      declaredPricing, ...(inputPerMillion > 0 ? { pricing: declaredPricing } : {}) });
  }));

// Stable order and membership of the pre-existing unscoped mixed SDK view.
export const OPENROUTER_COMPAT_CLASSIFIER_IDS: readonly string[] = Object.freeze([
  '~perplexity/pplx-decider-27b-latest', '~typesafe/jev-latest', 'cloudflare/clef', 'cloudflare/clef-flash',
  'cloudflare/clef-omni', 'inception/mercury-decide', 'inception/mercury-decide:free', 'jaredpalmer/kev-4b', 'liquid/d1',
  'microsoft/microsoft-decision-1', 'nace-ai/drex-v1.5', 'nace-ai/drex-v2.0', 'openai/gpt-6-luna-decisions',
  'perplexity/pplx-decider-v1.1-27b', 'respan/span-01', 'respan/span-01-lite', 'respan/span-01-lite:free',
  'togethercomputer/tev1-4b-experimental', 'typesafe/jev-1.13', 'upstage/solar-decide', 'upstage/solar-decide-flash',
]);
