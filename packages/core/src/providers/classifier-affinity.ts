import type { AiProvider } from './index.js';
import type { SpecializedModelOptions } from './specialized-models.js';

/** Only a decoded System One result or failure from this exact dispatch can project a guest ID. */
export const classifierGenerations = new WeakMap<object, { dispatch: SpecializedModelOptions; id: string }>();

/** Host-only binding, narrowed to the exact resolved recipient at dispatch. */
export const codemodeClassifierAffinity = new WeakMap<SpecializedModelOptions, { sessionId: string; provider?: AiProvider }>();

export function classifierSessionFor(options: SpecializedModelOptions, provider: AiProvider): string | undefined {
  const binding = codemodeClassifierAffinity.get(options);
  return binding?.provider === provider ? binding.sessionId : undefined;
}
