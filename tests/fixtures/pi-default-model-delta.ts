// Pi 1.8.0 default IDs versus earlier explicit IDs. These are native proxy paths,
// not a claim that the retired IDs are still served by the original vendors.
export const piDefaultModelDelta = [
  { dialect: 'mistral-conversations', adapter: 'MistralProvider', model: 'mistral-medium-latest', previous: 'devstral-medium-latest', path: '/v1/chat/completions', api: 'mistral-conversations', effort: 'high' },
  { dialect: 'opencode', adapter: 'OpenCodeProvider', model: 'kimi-k3.1-pro', previous: 'kimi-k2.7-code', path: '/v1/chat/completions', api: 'openai-completions', effort: 'high' },
  { dialect: 'ant-ling', adapter: 'AntLingProvider', model: 'Ling-3.1-flash', previous: 'Ring-2.6-1T', path: '/chat/completions', api: 'openai-completions' },
  { dialect: 'cloudflare-workers-ai', adapter: 'CloudflareWorkersAiMixedProvider', model: '@cf/zai-org/glm-5.3', previous: '@cf/moonshotai/kimi-k2.7-code', path: '/v1/chat/completions', api: 'openai-completions', effort: 'high' },
  { dialect: 'cloudflare-ai-gateway', adapter: 'CloudflareAiGatewayProvider', model: 'workers-ai/@cf/zai-org/glm-5.3', previous: 'workers-ai/@cf/moonshotai/kimi-k2.7-code', path: '/compat/chat/completions', api: 'openai-completions' },
  // These Pi defaults did not change; the native implicit models were withdrawn.
  { dialect: 'baseten', adapter: 'BasetenProvider', model: 'zai-org/GLM-5.3', previous: 'deepseek-ai/DeepSeek-V4-Flash-0731', path: '/chat/completions', api: 'openai-completions', effort: 'high' },
  { dialect: 'huggingface', adapter: 'HuggingFaceProvider', model: 'moonshotai/Kimi-K2.7-Code', previous: 'deepseek-ai/DeepSeek-R1', path: '/chat/completions', api: 'openai-completions', effort: 'high' },
  { dialect: 'zai-coding-cn', adapter: 'ZaiCodingCnProvider', model: 'glm-5.3', previous: 'glm-4.6v', path: '/chat/completions', api: 'openai-completions', effort: 'high' },
  { dialect: 'groq', adapter: 'GroqProvider', model: 'openai/gpt-oss-120b', previous: 'llama-3.1-8b-instant', path: '/chat/completions', api: 'openai-completions', effort: 'high' },
] as const;
