import type { ProviderConfig } from '../types/index.js';
import type { ChatOptions } from './index.js';

// A virtual classification uses chat transport, but is not a CLI conversation turn.
export const virtualClassification = Symbol('virtualClassification');

export function applyCliAttribution(headers: Headers, config: ProviderConfig, options?: ChatOptions & { [virtualClassification]?: true }): void {
  if (config.cliAttribution !== true || options?.[virtualClassification]) return;
  const setDefault = (name: string, value: string) => { if (!headers.has(name)) headers.set(name, value); };
  switch (config.type) {
    case 'openrouter':
      setDefault('http-referer', 'https://github.com/Fidigi/AiHarness');
      setDefault('x-openrouter-title', 'AiHarness');
      setDefault('x-openrouter-categories', 'cli-agent');
      break;
    case 'nvidia':
      setDefault('x-billing-invoke-origin', 'AiHarness');
      break;
    case 'opencode':
    case 'opencode-go':
      setDefault('x-opencode-client', 'AiHarness');
  }
}
