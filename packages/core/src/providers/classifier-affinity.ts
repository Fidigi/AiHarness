import type { AiProvider } from './index.js';
import type { SpecializedModelOptions } from './specialized-models.js';

/** Host-only binding, narrowed to the exact resolved recipient at dispatch. */
export const codemodeClassifierAffinity = new WeakMap<SpecializedModelOptions, { sessionId: string; provider?: AiProvider }>();

export function classifierSessionFor(options: SpecializedModelOptions, provider: AiProvider): string | undefined {
  const binding = codemodeClassifierAffinity.get(options);
  return binding?.provider === provider ? binding.sessionId : undefined;
}
