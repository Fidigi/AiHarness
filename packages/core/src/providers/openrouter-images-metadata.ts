import type { ModelPricing } from '../types/index.js';

// Keep the existing native chat-image API identifier; never reinterpret it as the new wire protocol.
export const OPENROUTER_CHAT_IMAGE_API = 'openrouter-images';
export const OPENROUTER_DEDICATED_IMAGE_API = 'openrouter-image-endpoint';
export type OpenRouterImageApi = typeof OPENROUTER_CHAT_IMAGE_API | typeof OPENROUTER_DEDICATED_IMAGE_API;

const imageLimits = Object.freeze({ images: Object.freeze({ resize: Object.freeze({
  maxWidth: 2000, maxHeight: 2000, maxBytes: 4718592, jpegQuality: 80,
}) }) });
export interface OpenRouterImageProfile {
  readonly id: string; readonly name: string; readonly type: 'image'; readonly api: OpenRouterImageApi;
  readonly input: readonly ('text' | 'image')[]; readonly output: readonly ('text' | 'image')[];
  readonly pricing: Readonly<Required<ModelPricing>>; readonly imageOutputPerMillion?: number; readonly inputLimits?: typeof imageLimits;
}
type ImageRow = readonly [id: string, name: string, input: string, output: string, rates?: readonly [number, number, number, number, number?]];
// Reviewed projection of @earendil-works/pi-ai 1.8.0 dist/providers/data/openrouter.json.
// This is an offline routing declaration, not a live availability, resizing or invoice guarantee.
const dedicated: readonly ImageRow[] = [
  ["black-forest-labs/flux-3-image","Black Forest Labs: FLUX 3 Image","ti","i",[0,0,0,0,9.820359]],
  ["black-forest-labs/flux-3-image-klein","Black Forest Labs: FLUX 3 Image Klein","ti","i",[0,0,0,0,1.916168]],
  ["black-forest-labs/flux.2-flex","Black Forest Labs: FLUX.2 Flex","ti","i",[0,0,0,0,14.648438]],
  ["black-forest-labs/flux.2-klein-4b","Black Forest Labs: FLUX.2 Klein 4B","ti","i",[0,0,0,0,3.417969]],
  ["black-forest-labs/flux.2-max","Black Forest Labs: FLUX.2 Max","ti","i",[0,0,0,0,17.089844]],
  ["black-forest-labs/flux.2-pro","Black Forest Labs: FLUX.2 Pro","ti","i",[0,0,0,0,7.324219]],
  ["bytedance-seed/seedream-4.5","ByteDance Seed: Seedream 4.5","it","i",[0,0,0,0,9.580838]],
  ["bytedance-seed/seedream-5-0-flash","ByteDance Seed: Seedream 5.0 Flash","ti","i",[0,0,0,0,4.311377]],
  ["bytedance-seed/seedream-5-0-lite","ByteDance Seed: Seedream 5.0 Lite","ti","i",[0,0,0,0,8.383234]],
  ["bytedance-seed/seedream-5-0-pro","ByteDance Seed: Seedream 5.0 Pro","ti","i",[0,0,0,0,10.778443]],
  ["bytedance-seed/seedream-5-5","ByteDance Seed: Seedream 5.5","ti","i",[0,0,0,0,4.790419]],
  ["krea/k3-edit","Krea: K3 Edit","ti","i",[0,0,0,0,14.371257]],
  ["krea/krea-2-large","Krea: Krea 2 Large","ti","i",[0,0,0,0,14.371257]],
  ["krea/krea-2-medium","Krea: Krea 2 Medium","ti","i",[0,0,0,0,7.185629]],
  ["krea/krea-2-medium-turbo","Krea: Krea 2 Medium Turbo","ti","i",[0,0,0,0,3.592814]],
  ["meta/muse-image","Meta: Muse Image","ti","i",[0,0,0,0,2.39521]],
  ["microsoft/mai-image-2.6","Microsoft AI: MAI-Image-2.6","ti","i",[5,0,0,0,38]],
  ["microsoft/mai-image-2.6-flash","Microsoft AI: MAI-Image-2.6 Flash","ti","i",[1.75,0,0,0,19]],
  ["microsoft/mai-image-2.7","Microsoft AI: MAI-Image-2.7","ti","i",[5,0,0,0,34]],
  ["microsoft/mai-image-2.7-flash","Microsoft AI: MAI-Image-2.7 Flash","ti","i",[1.75,0,0,0,10]],
  ["minimax/minimax-h3-image","MiniMax: MiniMax H3 Image","ti","i",[2.3,0,0,0,3.8]],
  ["minimax/minimax-h3-image-highspeed","MiniMax: MiniMax H3 Image Highspeed","ti","i",[2.3,0,0,0,7.6]],
  ["openai/gpt-image-2","OpenAI: GPT Image 2","ti","i",[8,8,2,0,30]],
  ["openai/gpt-image-2.5-flare","OpenAI: GPT Image 2.5 Flare","ti","i",[8,8,2,0,30]],
  ["openai/gpt-image-2.5-sunburst","OpenAI: GPT Image 2.5 Sunburst","ti","i",[8,8,2,0,30]],
  ["openai/gpt-image-2.6-flare","OpenAI: GPT Image 2.6 Flare","ti","i",[8,8,2,10,30]],
  ["openai/gpt-image-2.6-sunburst","OpenAI: GPT Image 2.6 Sunburst","ti","i",[8,8,2,10,30]],
  ["qwen/qwen-image-2.1-pro","Qwen: Qwen Image 2.1 Pro","ti","i",[0,0,0,0,11.017964]],
  ["qwen/qwen-image-2.1-turbo","Qwen: Qwen Image 2.1 Turbo","ti","i",[0,0,0,0,4.407186]],
  ["qwen/qwen-image-3","Qwen: Qwen Image 3","ti","i",[0,0,0,0,7.185629]],
  ["qwen/qwen-image-3-pro","Qwen: Qwen Image 3 Pro","ti","i",[0,0,0,0,9.580838]],
  ["recraft/recraft-v3","Recraft: Recraft V3","ti","i",[0,0,0,0,9.580838]],
  ["recraft/recraft-v4","Recraft: Recraft V4","ti","i",[0,0,0,0,9.580838]],
  ["recraft/recraft-v4-pro","Recraft: Recraft V4 Pro","ti","i",[0,0,0,0,59.88024]],
  ["recraft/recraft-v4-pro-vector","Recraft: Recraft V4 Pro Vector","ti","i",[0,0,0,0,71.856287]],
  ["recraft/recraft-v4-styles","Recraft: Recraft V4 Styles","ti","i",[0,0,0,0,8.383234]],
  ["recraft/recraft-v4-styles-pro","Recraft: Recraft V4 Styles Pro","ti","i",[0,0,0,0,23.952096]],
  ["recraft/recraft-v4-styles-pro-vector","Recraft: Recraft V4 Styles Pro Vector","ti","i",[0,0,0,0,28.742515]],
  ["recraft/recraft-v4-styles-vector","Recraft: Recraft V4 Styles Vector","ti","i",[0,0,0,0,11.976048]],
  ["recraft/recraft-v4-vector","Recraft: Recraft V4 Vector","ti","i",[0,0,0,0,19.161677]],
  ["recraft/recraft-v4.1","Recraft: Recraft V4.1","ti","i",[0,0,0,0,8.383234]],
  ["recraft/recraft-v4.1-flash","Recraft: Recraft V4.1 Flash","t","i",[0,0,0,0,1.676647]],
  ["recraft/recraft-v4.1-flash-v2","Recraft: Recraft V4.1 Flash V2","t","i",[0,0,0,0,1.676647]],
  ["recraft/recraft-v4.1-pro","Recraft: Recraft V4.1 Pro","ti","i",[0,0,0,0,50.299401]],
  ["recraft/recraft-v4.1-pro-vector","Recraft: Recraft V4.1 Pro Vector","ti","i",[0,0,0,0,71.856287]],
  ["recraft/recraft-v4.1-utility","Recraft: Recraft V4.1 Utility","ti","i",[0,0,0,0,8.383234]],
  ["recraft/recraft-v4.1-utility-pro","Recraft: Recraft V4.1 Utility Pro","ti","i",[0,0,0,0,50.299401]],
  ["recraft/recraft-v4.1-vector","Recraft: Recraft V4.1 Vector","ti","i",[0,0,0,0,19.161677]],
  ["sourceful/riverflow-v2-fast","Sourceful: Riverflow V2 Fast","ti","i",[0,0,0,0,4.790419]],
  ["sourceful/riverflow-v2-pro","Sourceful: Riverflow V2 Pro","ti","i",[0,0,0,0,35.928144]],
  ["sourceful/riverflow-v2.5-fast","Sourceful: Riverflow V2.5 Fast","ti","i",[0,0,0,0,4.550898]],
  ["sourceful/riverflow-v2.5-pro","Sourceful: Riverflow V2.5 Pro","ti","i",[0,0,0,0,31.137725]],
  ["sourceful/riverflow-v2.6-pro","Sourceful: Riverflow V2.6 Pro","ti","i",[0,0,0,0,31.137725]],
  ["tencent/hy-image-v3.5-preview","Tencent: Hy Image 3.5 Preview","ti","i",[0,0,0,0,1.6]],
  ["tencent/hy-world-2.1-panorama","Tencent: HY-World 2.1 Panorama","t","i",[0,0,0,0,1.6]],
  ["x-ai/grok-imagine-image-2.0","xAI: Grok Imagine Image 2.0","ti","i",[0,0,0,0,9.580838]],
];
const chat: readonly ImageRow[] = [
  ["google/gemini-2.5-flash-image","Google: Nano Banana (Gemini 2.5 Flash Image)","it","it",[0.3,2.5,0.03,0.083333,30]],
  ["google/gemini-3-pro-image","Google: Nano Banana Pro (Gemini 3 Pro Image)","it","it",[2,12,0.2,0.375,120]],
  ["google/gemini-3-pro-image-preview","Google: Nano Banana Pro (Gemini 3 Pro Image Preview)","it","it",[2,12,0.2,0.375,120]],
  ["google/gemini-3.1-flash-image","Google: Nano Banana 2 (Gemini 3.1 Flash Image)","it","it",[0.5,3,0,0,60]],
  ["google/gemini-3.1-flash-image-preview","Google: Nano Banana 2 (Gemini 3.1 Flash Image Preview)","it","it",[0.5,3,0,0,60]],
  ["google/gemini-3.1-flash-lite-image","Google: Nano Banana 2 Lite (Gemini 3.1 Flash Image)","it","it",[0.25,1.5,0,0,30]],
  ["google/gemini-nano-banana-2.1","Google: Nano Banana 2.1","it","it",[1.5,7.5,0,0,30]],
  ["openai/gpt-5-image","OpenAI: GPT-5 Image","it","it",[10,10,1.25,0,40]],
  ["openai/gpt-5.4-image-2","OpenAI: GPT-5.4 Image 2","it","it",[8,15,2,0,30]],
  ["openrouter/auto","Auto Router","ti","ti",[0,0,0,0,0]],
  ["openrouter/auto-beta","Auto Router (Beta)","ti","ti",[0,0,0,0,0]],
  ["openrouter/auto-code","Auto Code","ti","ti",[0,0,0,0,0]],
  // Previously declared IDs without a newer route retain their native chat-image mapping.
  ["inclusionai/ming-image-0.1-design","inclusionAI: Ming Image 0.1 Design","t","i"],
  ["inclusionai/ming-image-0.1-design-layer","inclusionAI: Ming Image 0.1 Design Layer","ti","i"],
  ["microsoft/mai-image-2.5","Microsoft AI: MAI-Image-2.5","ti","i",[5,0,0,0]],
  ["microsoft/mai-image-2.5-pro","Microsoft AI: MAI-Image-2.5 Pro","ti","i",[5,0,0,0]],
  ["openai/gpt-5-image-mini","OpenAI: GPT-5 Image Mini","it","it",[2.5,2,0.25,0]],
  ["openai/gpt-image-1","OpenAI: GPT Image 1","ti","i",[10,10,1.25,0]],
  ["openai/gpt-image-1-mini","OpenAI: GPT Image 1 Mini","ti","i",[2.5,2.5,0.25,0]],
  ["x-ai/grok-imagine-image-quality","SpaceXAI: Grok Imagine Image Quality","ti","i"],
];
const media = (flags: string): readonly ('text' | 'image')[] => Object.freeze(Array.from(flags, flag => flag === 't' ? 'text' : 'image'));
const profiles = (rows: readonly ImageRow[], api: OpenRouterImageApi): OpenRouterImageProfile[] => rows.map(([id, name, input, output, rates]) => {
  const [inputPerMillion, outputPerMillion, cacheReadPerMillion, cacheWritePerMillion, imageOutputPerMillion] = rates ?? [0, 0, 0, 0];
  return Object.freeze({ id, name, type: 'image' as const, api, input: media(input), output: media(output),
    pricing: Object.freeze({ inputPerMillion, outputPerMillion, cacheReadPerMillion, cacheWritePerMillion }),
    ...(imageOutputPerMillion ? { imageOutputPerMillion } : {}), ...(input.includes('i') ? { inputLimits: imageLimits } : {}),
  });
});
export const OPENROUTER_IMAGE_MODELS: readonly OpenRouterImageProfile[] = Object.freeze([
  ...profiles(dedicated, OPENROUTER_DEDICATED_IMAGE_API), ...profiles(chat, OPENROUTER_CHAT_IMAGE_API),
]);
const byId = new Map(OPENROUTER_IMAGE_MODELS.map(profile => [profile.id, profile]));
export function openRouterImageProfile(model: string | undefined): OpenRouterImageProfile | undefined {
  return model === undefined ? undefined : byId.get(model);
}
export function openRouterImagePricing(model: string): OpenRouterImageProfile['pricing'] | undefined {
  const pricing = openRouterImageProfile(model)?.pricing;
  return pricing && Object.values(pricing).some(price => price > 0) ? pricing : undefined;
}
