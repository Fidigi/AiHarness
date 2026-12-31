import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { persistConfiguredModel } from './configured-models.js';
import { composeConfiguredSession } from './configured-session.js';
import { ProviderCredentialService } from '../providers/credentials.js';
import { EncryptedCredentialStore } from '../security/credential-store.js';

const roots: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});
async function isolatedRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'aih-sdk-defaults-'));
  roots.push(root);
  return root;
}

it('previews scoped models and persists only the chosen global default after admission', async () => {
  const root = await isolatedRoot();
  vi.stubEnv('HOME', root);
  const cwd = path.join(root, 'workspace'), agent = path.join(root, 'agent');
  const settings = { defaultProvider: 'mock', defaultModel: 'initial', defaultThinkingLevel: 'medium',
    enabledModels: ['mock/initial'], defaultTools: [], retry: { enabled: false } };
  await Promise.all([mkdir(cwd), mkdir(agent)]);
  const file = path.join(agent, 'settings.json');
  await writeFile(file, JSON.stringify(settings));
  const sdk = await composeConfiguredSession(cwd, { HOME: root, AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_OFFLINE: '1' });
  try {
    const [selected] = sdk.models();
    expect(selected).toMatchObject({ provider: 'mock', id: 'initial' });
    expect(sdk.thinking(selected)).toBe('medium');
    expect(sdk.options.runDefaults).toMatchObject({ model: 'initial', thinking: 'medium', allowedTools: [], maxRetries: 0 });
    expect(await sdk.authorizeProvider('mock', AbortSignal.abort())).toBeUndefined();
    expect(await sdk.authorizeProvider('mock')).toBeDefined();
    expect(await sdk.authorizeProvider('unconfigured')).toBeUndefined();
    const admit = vi.fn(async () => { expect(await sdk.options.isProjectTrusted?.(cwd)).toBe(true); });
    const updated = { provider: 'mock', id: 'next', name: 'Next' };
    await sdk.persistDefault(updated, admit);
    expect(admit).toHaveBeenCalled();
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ ...settings, defaultModel: 'next' });
    expect(sdk.models()).toEqual([selected]); // Durable default is not an implicit runtime model change.
  } finally { await sdk.close(); }
});

it('keeps exact withdrawn IDs outside wildcard expansion and never falls back to another provider on an empty scope', async () => {
  const root = await isolatedRoot(), file = path.join(root, 'settings.json');
  const env = { HOME: root, AI_HARNESS_AGENT_DIR: root, AI_HARNESS_OFFLINE: '1', ZAI_CODING_CN_API_KEY: 'synthetic-plan' };
  const glob = 'zai-coding-cn/glm-4.*';
  await writeFile(file, JSON.stringify({ enabledModels: [glob] }));
  await expect(composeConfiguredSession(root, env)).rejects.toThrow('No models match');
  await writeFile(file, JSON.stringify({ enabledModels: [`${glob}:low`, 'zai-coding-cn/glm-4.6v:high'] }));
  const sdk = await composeConfiguredSession(root, env);
  try { expect(sdk.models()).toEqual([{ provider: 'zai-coding-cn', id: 'glm-4.6v', name: 'GLM-4.6V', thinkingLevel: 'high' }]); }
  finally { await sdk.close(); }
});

it('requires an exact choice for an account limited to retired Copilot profiles', async () => {
  const root = await isolatedRoot(), file = path.join(root, 'settings.json');
  const env = { HOME: root, AI_HARNESS_AGENT_DIR: root, AI_HARNESS_OFFLINE: '1', AI_HARNESS_MASTER_KEY: 'synthetic-only-master' };
  const provider = 'github-copilot', prior = 'gpt-5.6-terra', next = 'gpt-6.1-terra';
  const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(root, 'credentials.enc'), env.AI_HARNESS_MASTER_KEY) });
  const publish = (availableModelIds: string[]) => credentials.setOAuth(provider, { accessToken: 'synthetic-only', refreshToken: 'synthetic-grant',
    expiresAt: Date.now() + 600_000, subscription: { provider, availableModelIds } });
  await publish([prior]);
  const open = async (defaultModel?: string, enabledModels?: string[]) => {
    await writeFile(file, JSON.stringify({ defaultProvider: provider, defaultModel, enabledModels }));
    return composeConfiguredSession(root, env);
  };
  await expect(open()).rejects.toThrow('requires an explicit model');
  await expect(open(undefined, [`${provider}/**`])).rejects.toThrow('No models match');
  const pinned = await open(prior);
  try { expect(pinned.options.runDefaults?.model).toBe(prior); expect(pinned.models()).toEqual([]); }
  finally { await pinned.close(); }
  await publish([prior, next]);
  const mixed = await open(undefined, [`${provider}/**`, `${provider}/${prior}`]);
  try { expect(mixed.options.runDefaults?.model).toBe(next); expect(mixed.models().map(row => row.id)).toEqual([next, prior]); }
  finally { await mixed.close(); }
  await publish([next]);
  await expect(open(prior)).rejects.toThrow('unavailable');
});

it('does not replace settings changed during the explicit default publication', async () => {
  const root = await isolatedRoot(), file = path.join(root, 'settings.json');
  const previous = '{"defaultProvider":"mock","defaultModel":"initial"}\n';
  const otherWriter = '{"defaultProvider":"mock","defaultModel":"concurrent","httpMaxRetries":2}\n';
  await writeFile(file, previous);
  const admit = vi.fn(async () => {});
  admit.mockImplementationOnce(async () => {}).mockImplementationOnce(async () => { await writeFile(file, otherWriter); });
  await expect(persistConfiguredModel(file, { provider: 'mock', id: 'requested', name: 'Requested' }, admit))
    .rejects.toThrow('Configured SDK settings changed before saving the default model.');
  expect(admit).toHaveBeenCalledTimes(2);
  expect(await readFile(file, 'utf8')).toBe(otherWriter);
});
