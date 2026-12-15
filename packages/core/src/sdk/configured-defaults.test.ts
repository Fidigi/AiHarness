import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { persistConfiguredModel } from './configured-models.js';
import { composeConfiguredSession } from './configured-session.js';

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
