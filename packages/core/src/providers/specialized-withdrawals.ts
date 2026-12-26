// Raw adapter declarations still support direct SDK calls. The finite bridge
// lists and dispatches only current operations, regardless of provider alias.
export const specializedOwners = new WeakMap<object, 'openrouter' | 'vercel-ai-gateway'>();
const withdrawnImages = new Set([
  'microsoft/mai-image-2.5', 'microsoft/mai-image-2.5-pro', 'openai/gpt-5-image-mini',
  'openai/gpt-image-1', 'openai/gpt-image-1-mini',
]);

export function withdrawnOperation(provider: object, type: 'classifier' | 'image', model: string): boolean {
  const owner = specializedOwners.get(provider);
  return type === 'classifier' ? owner !== undefined && model === 'liquid/d1'
    : owner === 'openrouter' && withdrawnImages.has(model);
}
