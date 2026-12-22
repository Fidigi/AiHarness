// Chat rows present in the 1.6 catalogue and withdrawn by 1.8. These are not
// deny lists: explicit deployments and authoritative discovery remain valid.
const workers = [
  '@cf/deepseek-ai/deepseek-v4-flash-0731', '@cf/deepseek-ai/deepseek-v4-pro-0813',
  '@cf/moonshotai/kimi-k2.6', '@cf/moonshotai/kimi-k2.7-code', '@cf/nvidia/nemotron-3-120b-a12b',
  '@cf/qwen/qwen3-30b-a3b-fp8', '@cf/zai-org/glm-5.2', '@cf/zai-org/glm-5.3-flash',
];
const withdrawn = {
  bedrock: new Set([
    'apac.anthropic.claude-sonnet-4-20250514-v1:0', 'eu.anthropic.claude-fable-5', 'eu.anthropic.claude-sonnet-4-20250514-v1:0',
    'global.anthropic.claude-sonnet-4-20250514-v1:0', 'jp.anthropic.claude-opus-5', 'jp.anthropic.claude-sonnet-5',
    'us.amazon.nova-premier-v1:0', 'us.anthropic.claude-sonnet-4-20250514-v1:0',
  ]),
  anthropic: new Set(['claude-sonnet-4-5', 'claude-sonnet-4-5-20250929']),
  'ant-ling': new Set(['Ling-2.6-1T', 'Ling-2.6-flash', 'Ring-2.6-1T']),
  baseten: new Set([
    'deepseek-ai/DeepSeek-V4-Flash-0731', 'deepseek-ai/DeepSeek-V4.1-Flash', 'deepseek-ai/DeepSeek-V4.1-Flash-Fast',
    'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B', 'openai/gpt-oss-120b', 'zai-org/GLM-5.2-Fast',
  ]),
  'cloudflare-workers-ai': new Set(workers),
  'cloudflare-ai-gateway': new Set(workers.map(id => `workers-ai/${id}`)),
  google: new Set(['gemini-2.5-computer-use-preview-10-2025', 'gemini-3.1-flash-lite-preview']),
  groq: new Set(['llama-3.1-8b-instant', 'llama-3.3-70b-versatile', 'qwen/qwen3.6-27b']),
  'github-copilot': new Set(['claude-opus-5', 'gpt-5.6-terra']),
  huggingface: new Set([
    'deepseek-ai/DeepSeek-R1', 'deepseek-ai/DeepSeek-V3-0324', 'MiniMaxAI/MiniMax-M1-80k', 'MiniMaxAI/MiniMax-M2',
    'MiniMaxAI/MiniMax-M2.1', 'moonshotai/Kimi-K2-Instruct', 'moonshotai/Kimi-K2-Instruct-0905', 'moonshotai/Kimi-K2-Thinking',
    'Qwen/Qwen3-235B-A22B', 'Qwen/Qwen3-235B-A22B-Thinking-2507', 'Qwen/Qwen3-VL-235B-A22B-Thinking', 'Qwen/Qwen3.5-122B-A10B',
    'stepfun-ai/Step-3.5-Flash', 'stepfun-ai/Step-3.7-Flash', 'tencent/Hy3', 'tencent/Hy4-preview',
    'XiaomiMiMo/MiMo-V2.5', 'XiaomiMiMo/MiMo-V2.5-Pro', 'zai-org/GLM-4.5', 'zai-org/GLM-4.5-Air',
    'zai-org/GLM-4.5V', 'zai-org/GLM-4.6V-Flash', 'zai-org/GLM-5.1',
  ]),
  mistral: new Set([
    'devstral-2512', 'devstral-latest', 'devstral-medium-latest', 'glm-5-2', 'labs-devstral-small-2512', 'labs-leanstral-1-5-1',
    'mistral-medium-2505', 'mistral-medium-2508', 'mistral-medium-3.5', 'mistral-small-2506', 'open-mistral-nemo', 'pixtral-12b', 'zai-glm-5-2',
  ]),
  nvidia: new Set(['google/gemma-3-12b-it', 'google/gemma-3-4b-it', 'meta/muse-glimmer-30b', 'nvidia/cosmos-reason2-8b']),
  opencode: new Set(['kimi-k2.5', 'kimi-k2.6', 'kimi-k2.7-code']),
  'opencode-go': new Set(['kimi-k2.7-code', 'longcat-2.0', 'mimo-v2.5', 'mimo-v2.5-pro']),
  openrouter: new Set([
    'anthropic/claude-sonnet-4.5:batch', 'dots-studio/dots-3-note-preview:free', 'google/gemini-2.5-flash', 'google/gemini-2.5-pro',
    'meituan/longcat-2.0', 'mistralai/mistral-medium-3', 'mistralai/mistral-medium-3.1', 'moonshotai/kimi-k2',
    'moonshotai/kimi-k2-0905', 'moonshotai/kimi-k2-thinking', 'nex-agi/nex-n2.5-pro', 'openai/gpt-4-turbo:batch',
    'openai/gpt-4.1-nano:batch', 'openai/o3-mini:batch', 'openai/o4-mini:batch', 'qwen/qwen3-235b-a22b-thinking-2507',
    'stepfun/step-5-preview', 'tencent/hy3-preview', 'unbiased/pareto-26.10-preview', 'upstage/solar-mini4',
    'xiaomi/mimo-v2.5', 'xiaomi/mimo-v2.5-pro',
  ]),
  together: new Set(['deepseek-ai/DeepSeek-V4-Pro-0813', 'MiniMaxAI/MiniMax-M3', 'openai/gpt-oss-120b', 'thinkingmachines/Inkling']),
  'vercel-ai-gateway': new Set(['alibaba/qwen3-max-thinking']),
  vertex: new Set(['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro']),
  'zai-coding-cn': new Set(['glm-4.6v', 'glm-5.3-highspeed']),
};

type Owner = keyof typeof withdrawn;

export function currentChatProfiles<T extends { id: string }>(owner: Owner, profiles: readonly T[], selected?: string): T[] {
  return profiles.filter(row => !withdrawn[owner].has(row.id) || (owner !== 'github-copilot' && row.id === selected));
}

// Bind to the actual adapter, never to its configurable provider label. The raw
// declarations remain available for exact lookups, pricing and private replay.
const owners = new WeakMap<object, Owner>();
export function bindChatCatalogue(source: object, owner: Owner): void { owners.set(source, owner); }
export function chatCatalogueOwner(source: object): Owner | undefined { return owners.get(source); }

export function withdrawnChatId(source: object, reference: string): string | undefined {
  const owner = owners.get(source);
  if (!owner) return undefined;
  const lower = reference.toLowerCase();
  return [...withdrawn[owner]].find(id => id.toLowerCase() === lower);
}
