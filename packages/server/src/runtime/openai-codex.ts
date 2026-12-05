import { EncryptedCredentialStore, OPENAI_CODEX_MODELS, ProviderCredentialService, type CredentialRedactor } from '@ai-harness/core';

/** Account credentials borrow host/caller lifetimes; never resolve ordinary keys. */
export function openAICodexCredentialSource(credentials: ProviderCredentialService, lifetime: AbortSignal) {
  return async (signal?: AbortSignal) => {
    const requestSignal = signal ? AbortSignal.any([signal, lifetime]) : lifetime;
    requestSignal.throwIfAborted();
    const resolved = await credentials.resolve('openai-codex', {
      env: {}, subscriptionProvider: 'openai-codex', allowCommands: false, signal: requestSignal,
    });
    requestSignal.throwIfAborted();
    return resolved?.credential.type === 'oauth' ? resolved.credential : undefined;
  };
}

/** Usage borrows the exact stored grant without initializing inference, executing a key command or refreshing it. */
export async function captureOpenAICodexUsageGrant(credentials: () => ProviderCredentialService | undefined,
  file: string, redactor: CredentialRedactor, lifetime: AbortSignal) {
  const owner = credentials(), key = process.env.AI_HARNESS_MASTER_KEY;
  const reader = owner ?? (key ? new ProviderCredentialService({ store: new EncryptedCredentialStore(file, key), redactor }) : undefined);
  const bound = () => !lifetime.aborted && credentials() === owner && (owner !== undefined || process.env.AI_HARNESS_MASTER_KEY === key);
  if (!reader || !bound()) return undefined;
  await reader.load();
  const captured = reader.captureStoredCredential('openai-codex'), credential = captured?.credential;
  if (!captured || credential?.type !== 'oauth' || credential.subscription?.provider !== 'openai-codex' || credential.expiresAt! <= Date.now()) return undefined;
  const { accountId } = credential.subscription;
  const current = () => bound() && captured.current() && credential.expiresAt! > Date.now();
  if (!current()) return undefined;
  return { token: credential.accessToken, accountId, current, authorize: async () => {
    if (!current()) return false;
    try { await reader.load(); return current(); } catch { return false; }
  } };
}

export async function resolveOpenAICodexSubscription(credentials: ProviderCredentialService, lifetime: AbortSignal) {
  const credentialSource = openAICodexCredentialSource(credentials, lifetime);
  const credential = await credentialSource();
  // Construction seed only; availability still requires authenticated discovery.
  return credential ? { model: OPENAI_CODEX_MODELS[0]!.id, credentialSource } : undefined;
}
