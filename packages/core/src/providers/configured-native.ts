import {
  AnthropicProvider, DeepSeekProvider, GroqProvider, ZaiProvider, NvidiaProvider,
  MiniMaxProvider, MiniMaxCnProvider, KimiCodingProvider, MoonshotProvider, MoonshotCnProvider,
  AntLingProvider, BasetenProvider, TogetherProvider, HuggingFaceProvider, XiaomiProvider, MetaProvider,
  XaiProvider, FireworksProvider, OpenCodeProvider, OpenCodeGoProvider, OpenRouterProvider,
  CloudflareWorkersAiMixedProvider, QwenTokenPlanProvider, QwenTokenPlanCnProvider, QwenTokenPlanIndividualProvider,
  XiaomiTokenPlanAmsProvider, XiaomiTokenPlanCnProvider, XiaomiTokenPlanSgpProvider, ZaiCodingCnProvider,
  TypesafeProvider, OpenAiMixedProvider, CloudflareAiGatewayProvider, VercelAiGatewayProvider,
} from './index.js';

/** Adapters for configured Node hosts. This table does not reserve extension names. */
export const configuredNativeAdapters = Object.freeze({
  anthropic: AnthropicProvider,
  deepseek: DeepSeekProvider, groq: GroqProvider, zai: ZaiProvider, nvidia: NvidiaProvider,
  minimax: MiniMaxProvider, 'minimax-cn': MiniMaxCnProvider, 'kimi-coding': KimiCodingProvider,
  moonshotai: MoonshotProvider, 'moonshotai-cn': MoonshotCnProvider, 'ant-ling': AntLingProvider,
  baseten: BasetenProvider, together: TogetherProvider, huggingface: HuggingFaceProvider,
  xiaomi: XiaomiProvider, meta: MetaProvider, xai: XaiProvider,
  fireworks: FireworksProvider, opencode: OpenCodeProvider, 'opencode-go': OpenCodeGoProvider,
  openrouter: OpenRouterProvider, 'cloudflare-workers-ai': CloudflareWorkersAiMixedProvider,
  'qwen-token-plan': QwenTokenPlanProvider, 'qwen-token-plan-cn': QwenTokenPlanCnProvider,
  'qwen-token-plan-individual': QwenTokenPlanIndividualProvider,
  'xiaomi-token-plan-ams': XiaomiTokenPlanAmsProvider, 'xiaomi-token-plan-cn': XiaomiTokenPlanCnProvider,
  'xiaomi-token-plan-sgp': XiaomiTokenPlanSgpProvider, 'zai-coding-cn': ZaiCodingCnProvider,
  typesafe: TypesafeProvider, 'openai-native': OpenAiMixedProvider,
  'cloudflare-ai-gateway': CloudflareAiGatewayProvider, 'vercel-ai-gateway': VercelAiGatewayProvider,
});
