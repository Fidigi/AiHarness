import base from './session-title-production.config';

// Select existing Settings owners against the emitted Server/Web host.
export default { ...base, testIgnore: [], testMatch: [
  'resource-batches.spec.ts', 'mcp-selection.spec.ts', 'visual.spec.ts',
  'accessibility.spec.ts', 'settings-navigation.spec.ts', 'settings-drafts.spec.ts',
  'settings-validation-locales.spec.ts', 'codemode.spec.ts', 'provider-settings.spec.ts',
  'settings-locale-asset-load.spec.ts', 'provider-usage-live.spec.ts',
  'llama-router-live.spec.ts', 'anthropic-oauth-live.spec.ts', 'extension-execution-live.spec.ts',
] };
