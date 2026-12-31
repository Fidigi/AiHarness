import type { ModelPricing } from '../types/index.js';

export interface BoundClassifierProfile<Api extends string = string> {
  readonly id: string;
  readonly name: string;
  readonly type: 'classifier';
  readonly api: Api;
  readonly contextWindow: number;
  readonly imageInput: boolean;
  readonly pricing?: Readonly<Required<ModelPricing>>;
  readonly pricingTiers?: readonly Readonly<Required<ModelPricing> & { inputTokensAbove: number }>[];
}

// Released Pi 1.8.0 declarations; only the zero-only Zen row keeps native unknown pricing.
type SystemOneProfile = BoundClassifierProfile<'typesafe-system-one'>;
function profile(id: string, name: string, contextWindow: number, inputPerMillion?: number): SystemOneProfile {
  return Object.freeze({ id, name, contextWindow, type: 'classifier', api: 'typesafe-system-one', imageInput: true,
    ...(inputPerMillion === undefined ? {} : { pricing: Object.freeze({ inputPerMillion, outputPerMillion: 0, cacheReadPerMillion: 0, cacheWritePerMillion: 0 }) }) });
}
const luna: SystemOneProfile = Object.freeze({ ...profile('gpt-6-luna-decision', 'GPT-6 Luna Decision', 922_000),
  pricing: Object.freeze({ inputPerMillion: 0.1, outputPerMillion: 0, cacheReadPerMillion: 0.01, cacheWritePerMillion: 0.125 }),
  pricingTiers: Object.freeze([Object.freeze({ inputTokensAbove: 272_000, inputPerMillion: 0.2, outputPerMillion: 0, cacheReadPerMillion: 0.02, cacheWritePerMillion: 0.25 })]),
});
const gemini = profile('gemini-decision-1', 'Gemini Decision 1', 262_144, 0.1);
const jev = profile('jev-1.14', 'Jev 1.14', 64_000, 0.042);
export const OPENCODE_CLASSIFIER_MODELS = Object.freeze([
  gemini, luna, profile('jev-1.13', 'Jev 1.13', 64_000, 0.042), profile('jev-1.13-free', 'Jev 1.13 Free', 64_000), jev,
]);
export const OPENCODE_GO_CLASSIFIER_MODELS = Object.freeze([gemini, luna, jev]);
export const BASETEN_CLASSIFIER_MODELS = Object.freeze([
  profile('decision-models/baseten-bison-latest', 'bison-1', 135_168, 0.1),
  profile('decision-models/baseten-elephant-9b-latest', 'elephant-1', 16_384, 0.035),
  profile('decision-models/baseten-groundhog-latest', 'groundhog-1', 16_384, 0.035),
  profile('decision-models/baseten-joey-2b-latest', 'joey-1', 16_384, 0.01),
  profile('decision-models/baseten-mammoth-27b-latest', 'mammoth-1', 16_384, 0.1),
]);
