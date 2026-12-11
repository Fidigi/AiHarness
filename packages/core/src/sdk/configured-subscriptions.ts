import { AnthropicOAuthProvider, GitHubCopilotProvider, KimiCodingOAuthProvider, MetaOAuthProvider, OpenAICodexProvider, XaiOAuthProvider } from '../providers/index.js';
import type { ProviderCredentialService, ProviderOAuthCredential } from '../providers/credentials.js';
import { GITHUB_COPILOT_MODELS } from '../providers/github-copilot.js';
import { getKimiCodingOAuthConfig } from '../providers/kimi-coding-oauth.js';
import { OPENAI_CODEX_MODELS } from '../providers/openai-codex.js';
import type { ProviderConfig } from '../types/index.js';

export const subscriptionProviders = ['anthropic', 'github-copilot', 'kimi-coding', 'meta', 'openai-codex', 'xai'] as const;

export function configuredSubscription(config: ProviderConfig, env: NodeJS.ProcessEnv, cwd: string,
  credentials: ProviderCredentialService, trusted: () => Promise<boolean>, lifetime: AbortSignal, offline: boolean) {
  const issuer = subscriptionProviders.find(name => name === config.type);
  if (!issuer) return undefined;
  const initial = credentials.readStoredCredential(issuer);
  const storedIssuer = initial?.type === 'oauth' ? initial.subscription : undefined;
  const kimiOAuthHost = issuer === 'kimi-coding' ? env.KIMI_CODE_OAUTH_HOST || env.KIMI_OAUTH_HOST
    || (storedIssuer?.provider === issuer ? storedIssuer.oauthHost : undefined) : undefined;
  const known = (): ProviderOAuthCredential | undefined => {
    const stored = credentials.readStoredCredential(issuer);
    if (stored?.type !== 'oauth' || stored.subscription?.provider !== issuer) return undefined;
    if (offline && (stored.expiresAt ?? 0) <= Date.now() + 60_000) return undefined;
    if (kimiOAuthHost && stored.subscription.provider === 'kimi-coding'
      && getKimiCodingOAuthConfig(stored.subscription.oauthHost).tokenUrl !== getKimiCodingOAuthConfig(kimiOAuthHost).tokenUrl) return undefined;
    return stored;
  };
  if (!known()) return undefined;
  const allowed = async (signal: AbortSignal) => !signal.aborted && await trusted() && !signal.aborted;
  const resolve = async (request?: AbortSignal, refresh = true): Promise<ProviderOAuthCredential | undefined> => {
    const signal = request ? AbortSignal.any([lifetime, request]) : lifetime;
    if (!await allowed(signal)) return undefined;
    const grant = await credentials.resolve(issuer, { env, cwd, signal, subscriptionProvider: issuer, kimiOAuthHost,
      allowCommands: false, allowRefresh: !offline && refresh, authorizeRefresh: () => allowed(signal) });
    return grant?.credential.type === 'oauth' && await allowed(signal) ? grant.credential : undefined;
  };
  const modelIds = () => {
    const current = known()?.subscription;
    if (issuer === 'github-copilot') return current?.provider === issuer ? current.availableModelIds : [];
    return undefined;
  };
  const adapter = (() => {
    switch (issuer) {
      case 'anthropic': return new AnthropicOAuthProvider(config, resolve);
      case 'github-copilot': {
        const model = GITHUB_COPILOT_MODELS.find(row => modelIds()?.includes(row.id));
        return model ? new GitHubCopilotProvider({ ...config, model: model.id }, resolve) : undefined;
      }
      case 'kimi-coding': return new KimiCodingOAuthProvider({ ...config,
        oauthHost: kimiOAuthHost }, resolve);
      case 'meta': return new MetaOAuthProvider(config, resolve);
      case 'openai-codex': return new OpenAICodexProvider({ ...config, model: OPENAI_CODEX_MODELS[0]!.id }, resolve);
      case 'xai': return new XaiOAuthProvider(config, resolve);
    }
  })();
  if (!adapter) return undefined;
  return { adapter, modelIds,
    async authorize(signal?: AbortSignal, refresh = false) {
      if (refresh) return Boolean(await resolve(signal));
      await credentials.load();
      return Boolean(known());
    },
  };
}
