import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { spawn } from 'node-pty';
import { EncryptedCredentialStore, JsonlSessionStore, ProviderCredentialService, SessionManager } from '@ai-harness/core';
import { expect, it, vi } from 'vitest';

const model = 'anthropic/claude-sonnet-4-6', marker = 'Anthropic subscription usage through AiHarness';
const accessToken = 'synthetic-warning-access', refreshToken = 'synthetic-warning-refresh';

it.each([
  ['regular', 'startup'], ['fullscreen', 'startup'], ['regular', 'switch'], ['regular', 'disabled'], ['regular', 'api-key'],
] as const)('%s: preventive Anthropic subscription warning (%s)', async (mode, scenario) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-anthropic-warning-'));
  const cwd = path.join(root, 'work'), agent = path.join(root, 'agent');
  const master = '6d'.repeat(32), sessions = path.join(root, 'sessions');
  await Promise.all([mkdir(cwd), mkdir(agent)]);
  const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(agent, 'credentials.enc'), master) });
  await credentials.setOAuth('anthropic', { accessToken, refreshToken, expiresAt: Date.now() + 3_600_000,
    subscription: { provider: 'anthropic', grantId: 'c0f99f88-02e4-4aa4-a700-f8b96d48f799' } });
  const store = new JsonlSessionStore(sessions);
  const session = await new SessionManager({ store }).create({ cwd, title: 'subscription-check' });
  await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ quietStartup: true,
    ...(scenario === 'disabled' ? { warnings: { anthropicExtraUsage: false } } : {}) }));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../dist/index.js', import.meta.url)), '--approve', '--offline',
    '--no-extensions', '--tui-mode', mode, '--model', scenario === 'switch' ? 'mock/mock-model' : model,
    '--session-dir', sessions, '--session', session.id], {
    cwd, cols: 160, rows: 34, env: { PATH: process.env.PATH ?? '', HOME: root, AI_HARNESS_AGENT_DIR: agent,
      AI_HARNESS_MASTER_KEY: master, TERM: 'xterm-256color', NO_COLOR: '1',
      ...(scenario === 'api-key' ? { ANTHROPIC_API_KEY: 'sk-ant-oat-synthetic-not-a-proven-subscription' } : {}) },
  });
  let output = '', exit: { exitCode: number; signal?: number } | undefined;
  child.onData(data => { output += data; });
  child.onExit(result => { exit = result; });
  const text = () => stripVTControlCharacters(output);
  const wait = (value: string) => vi.waitFor(() => expect(text()).toContain(value), { timeout: 9_000 });
  try {
    await wait('subscription-check');
    if (scenario === 'switch') {
      expect(text()).not.toContain(marker);
      child.write(`/model ${model}\r`);
      await wait(marker);
      child.write('/model mock/mock-model\r');
      await wait('Set model to mock/mock-model');
      child.write(`/model ${model}\r`);
      await vi.waitFor(() => expect(text().split('Set model to ' + model)).toHaveLength(3), { timeout: 9_000 });
    } else if (scenario === 'startup') await wait(marker);
    child.write('/quit\r');
    await vi.waitFor(() => expect(exit).toMatchObject({ exitCode: 0 }), { timeout: 9_000 });
    const expected = scenario === 'startup' || scenario === 'switch';
    expect(text().includes(marker)).toBe(expected);
    if (expected && mode === 'regular') expect(text().split(marker)).toHaveLength(2);
    if (expected) expect(text()).toContain('https://claude.ai/settings/usage');
    expect(text()).not.toContain('stored-only: warnings');
    const journal = await readFile(store.getSessionFilePath(session.id)!, 'utf8');
    expect(journal).not.toContain(marker);
    for (const secret of [accessToken, refreshToken, 'sk-ant-oat-synthetic-not-a-proven-subscription']) {
      expect(text() + journal).not.toContain(secret);
    }
  } finally {
    if (!exit) child.kill();
    await rm(root, { recursive: true, force: true });
  }
}, 25_000);
