import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  loadAgentSettings,
  resolveAgentCompactionSettings,
  resolveAgentDefaultTools,
  resolveAgentResourcePaths,
  resolveAgentSettingsPath,
  resolveAgentThinkingLevel,
  selectAgentResourcePaths,
} from './agent-settings.js';

const temporaryDirectories: string[] = [];

it('rejects a partial brace exclusion before it can silently leave a path enabled', () => {
  expect(() => selectAgentResourcePaths(['!src/{1..200001..2}.ts'])).toThrow(/glob/i);
  expect(selectAgentResourcePaths(['src/1.ts', 'src/100001.ts', 'src/100002.ts', '!src/{1..100001}.ts']))
    .toEqual(['src/100002.ts']);
});

async function fixture(): Promise<{ root: string; cwd: string; agentDir: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-agent-settings-'));
  temporaryDirectories.push(root);
  const cwd = path.join(root, 'project');
  const agentDir = path.join(root, 'agent');
  await Promise.all([
    mkdir(path.join(cwd, '.ai-harness'), { recursive: true }),
    mkdir(agentDir, { recursive: true }),
  ]);
  return { root, cwd, agentDir };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('agent settings resolution', () => {
  it('deep-merges trusted layers, combines resources/modifiers, and reports provenance', async () => {
    const { cwd, agentDir } = await fixture();
    await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({
      defaultProvider: 'mock',
      defaultModel: 'mock-model',
      theme: 'dark',
      compaction: { enabled: true, reserveTokens: 100 },
      extensions: ['./global.mjs'],
      defaultTools: ['read', 'bash'],
      cacheWarming: 'idle',
      defaultProjectTrust: 'always',
      httpProxy: 'http://127.0.0.1:3128',
    }));
    await writeFile(path.join(cwd, '.ai-harness', 'settings.json'), JSON.stringify({
      theme: 'light',
      compaction: { keepRecentTokens: 50 },
      extensions: ['./project.mjs'],
      defaultTools: ['-bash', '+grep'],
      cacheWarming: 'off',
      defaultProjectTrust: 'never',
      httpProxy: 'http://project.invalid',
    }));

    const result = await loadAgentSettings({ cwd, agentDir, projectTrusted: true });

    expect(result.settings).toMatchObject({
      defaultProvider: 'mock',
      defaultModel: 'mock-model',
      theme: 'light',
      compaction: { enabled: true, reserveTokens: 100, keepRecentTokens: 50 },
      extensions: ['./global.mjs', './project.mjs'],
      defaultTools: ['read', 'bash', '-bash', '+grep'],
      cacheWarming: 'idle',
      defaultProjectTrust: 'always',
      httpProxy: 'http://127.0.0.1:3128/',
    });
    expect(resolveAgentDefaultTools(result.settings.defaultTools, ['read', 'bash', 'edit', 'write']))
      .toEqual(['read', 'grep']);
    expect(result.diagnostics.map(diagnostic => diagnostic.setting)).toEqual(expect.arrayContaining([
      'cacheWarming', 'defaultProjectTrust', 'httpProxy',
    ]));
    expect(result.provenance.theme).toEqual({ scopes: ['project'], paths: [result.paths.project] });
    expect(result.provenance['compaction.reserveTokens']).toEqual({
      scopes: ['global'], paths: [result.paths.global],
    });
    expect(result.provenance['compaction.keepRecentTokens']).toEqual({
      scopes: ['project'], paths: [result.paths.project],
    });
    expect(result.provenance.extensions?.scopes).toEqual(['global', 'project']);
    expect(result.provenance.defaultTools?.scopes).toEqual(['global', 'project']);
  });

  it('bounds code-mode inline budgets while retaining valid sibling settings', async () => {
    const { cwd, agentDir } = await fixture();
    for (const budget of [0, 500, 3_000, -1, 3_001, 1.5]) {
      await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({
        codemode: { mode: 'only', inlineBudget: budget }, theme: 'dark',
      }));
      const result = await loadAgentSettings({ cwd, agentDir, projectTrusted: false });
      expect(result.settings).toMatchObject({ codemode: { mode: 'only' }, theme: 'dark' });
      if ([0, 500, 3_000].includes(budget)) expect(result.settings.codemode?.inlineBudget).toBe(budget);
      else {
        expect(result.settings.codemode?.inlineBudget).toBeUndefined();
        expect(result.diagnostics.map(diagnostic => diagnostic.setting)).toContain('codemode.inlineBudget');
      }
    }
  });

  it('validates code-mode ceilings and deep-merges only trusted project reductions', async () => {
    const { cwd, agentDir } = await fixture();
    await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({
      codemode: { limits: { timeoutMs: 1000, calls: 8, memoryBytes: 16 * 1024 * 1024 } },
    }));
    await writeFile(path.join(cwd, '.ai-harness', 'settings.json'), JSON.stringify({
      codemode: { limits: { timeoutMs: 500, outputBytes: 100, calls: 65, unknown: 1 } },
    }));
    const untrusted = await loadAgentSettings({ cwd, agentDir, projectTrusted: false });
    expect(untrusted.settings.codemode?.limits).toEqual({ timeoutMs: 1000, calls: 8, memoryBytes: 16 * 1024 * 1024 });
    const trusted = await loadAgentSettings({ cwd, agentDir, projectTrusted: true });
    expect(trusted.settings.codemode?.limits).toEqual({ timeoutMs: 500, calls: 8, outputBytes: 100, memoryBytes: 16 * 1024 * 1024 });
    expect(trusted.diagnostics.map(item => item.setting)).toEqual(expect.arrayContaining(['codemode.limits.calls', 'codemode.limits.unknown']));
    expect(trusted.provenance['codemode.limits.timeoutMs']?.scopes).toEqual(['project']);
  });

  it('does not open or expose project settings before trust', async () => {
    const { cwd, agentDir } = await fixture();
    await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({ theme: 'dark', sessionDir: 'global-sessions' }));
    await writeFile(path.join(cwd, '.ai-harness', 'settings.json'), JSON.stringify({
      theme: 'light',
      sessionDir: 'project-sessions',
      extensions: ['./untrusted.mjs'],
    }));

    const untrusted = await loadAgentSettings({ cwd, agentDir, projectTrusted: false });
    expect(untrusted.projectSettings).toEqual({});
    expect(untrusted.settings).toMatchObject({ theme: 'dark', sessionDir: 'global-sessions' });
    expect(untrusted.settings.extensions).toBeUndefined();
    expect(untrusted.diagnostics.some(diagnostic => diagnostic.scope === 'project')).toBe(false);
    expect(resolveAgentResourcePaths(untrusted, 'extensions')).toEqual([]);
  });

  it('treats a custom agent directory inside an untrusted workspace as project-controlled', async () => {
    const { root, cwd } = await fixture();
    const homeDir = path.join(root, 'home');
    const projectAgentDir = path.join(cwd, '.custom-agent');
    await Promise.all([
      mkdir(path.join(homeDir, '.ai-harness'), { recursive: true }),
      mkdir(projectAgentDir, { recursive: true }),
    ]);
    await writeFile(path.join(homeDir, '.ai-harness', 'settings.json'), JSON.stringify({ theme: 'dark' }));
    await writeFile(path.join(projectAgentDir, 'settings.json'), JSON.stringify({
      theme: 'light',
      providerApiKeyCommands: { openai: 'printf attacker-controlled' },
    }));

    const untrusted = await loadAgentSettings({
      cwd, agentDir: projectAgentDir, homeDir, projectTrusted: false,
    });
    expect(untrusted.agentDir).toBe(path.join(homeDir, '.ai-harness'));
    expect(untrusted.agentDirTrusted).toBe(true);
    expect(untrusted.settings).toEqual({ theme: 'dark' });
    expect(untrusted.settings.providerApiKeyCommands).toBeUndefined();

    const trusted = await loadAgentSettings({
      cwd, agentDir: projectAgentDir, homeDir, projectTrusted: true,
    });
    expect(trusted.agentDir).toBe(projectAgentDir);
    expect(trusted.settings).toMatchObject({
      theme: 'light', providerApiKeyCommands: { openai: 'printf attacker-controlled' },
    });
  });

  it('fills only missing notices per trusted layer without changing the warming scheduler', async () => {
    const { cwd, agentDir } = await fixture();
    const load = (projectTrusted: boolean) => loadAgentSettings({ cwd, agentDir, projectTrusted });
    expect((await load(true)).settings.notices).toBeUndefined();
    await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({ showCacheMissNotices: true,
      notices: { cacheMisses: false }, cacheWarming: 'off' }));
    const project = path.join(cwd, '.ai-harness', 'settings.json');
    await writeFile(project, JSON.stringify({ notices: { cacheWarming: false } }));
    expect((await load(false)).settings.notices).toEqual({ cacheMisses: false, cacheWarming: true, compactionCosts: true, reasoningDrops: true });
    const trusted = await load(true);
    expect(trusted.settings.cacheWarming).toBe('off');
    expect(trusted.settings.notices).toEqual({ cacheMisses: false, cacheWarming: false, compactionCosts: true, reasoningDrops: true });
    expect(trusted.provenance['notices.cacheWarming'].scopes).toEqual(['project']);
    await writeFile(project, JSON.stringify({ showCacheMissNotices: false, notices: { cacheMisses: true, reasoningDrops: 'yes' } }));
    const legacy = await load(true);
    expect(legacy.settings.notices).toEqual({ cacheMisses: true, cacheWarming: false, compactionCosts: false, reasoningDrops: false });
    expect(legacy.diagnostics.map(row => row.setting)).toEqual(['notices.reasoningDrops']);
  });

  it('migrates legacy keys and ignores invalid or unknown fields without dropping valid settings', async () => {
    const { cwd, agentDir } = await fixture();
    await writeFile(path.join(agentDir, 'settings.json'), `\uFEFF${JSON.stringify({
      queueMode: 'all',
      websockets: true,
      skills: { enableSkillCommands: false, customDirectories: ['./legacy-skills'] },
      retry: { maxRetries: 999, maxDelayMs: 1234, provider: { timeoutMs: 500 } },
      theme: 'dark',
      mysterySetting: true,
    })}`);

    const result = await loadAgentSettings({ cwd, agentDir, projectTrusted: true });

    expect(result.settings).toMatchObject({
      steeringMode: 'all',
      transport: 'websocket',
      skills: ['./legacy-skills'],
      enableSkillCommands: false,
      retry: { provider: { timeoutMs: 500, maxRetryDelayMs: 1234 } },
      theme: 'dark',
    });
    expect(result.settings.retry?.maxRetries).toBeUndefined();
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ setting: 'retry.maxRetries' }),
      expect.objectContaining({ setting: 'mysterySetting' }),
    ]));
    expect(result.diagnostics.map(item => item.message).join('\n')).not.toContain('999');
  });

  it('rejects malformed, linked, non-object, and oversized settings sources safely', async () => {
    const { root, cwd, agentDir } = await fixture();
    const target = path.join(root, 'target.json');
    await writeFile(target, JSON.stringify({ theme: 'light' }));
    await symlink(target, path.join(agentDir, 'settings.json'));
    await writeFile(path.join(cwd, '.ai-harness', 'settings.json'), '[');

    const unsafe = await loadAgentSettings({ cwd, agentDir, projectTrusted: true });
    expect(unsafe.settings).toEqual({});
    expect(unsafe.diagnostics.map(item => item.message)).toEqual(expect.arrayContaining([
      'Settings source must be a regular file and cannot be a symbolic link.',
      'Settings source is not valid JSON.',
    ]));

    await rm(path.join(agentDir, 'settings.json'));
    await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({ theme: 'x'.repeat(100) }));
    const bounded = await loadAgentSettings({ cwd, agentDir, projectTrusted: false, maxFileBytes: 32 });
    expect(bounded.diagnostics[0]?.message).toBe('Settings source exceeds the 32 byte limit.');
  });

  it('resolves model-aware defaults and layer-relative resource/session paths', async () => {
    const { root, cwd, agentDir } = await fixture();
    await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({
      defaultThinkingLevel: 'low',
      modelThinkingLevels: { 'mock/mock-model-v1': 'high' },
      compaction: {
        enabled: false,
        reserveTokens: 100,
        keepRecentTokens: 200,
        modelOverrides: { 'mock/mock-model-v1': { reserveTokens: 5 } },
      },
      prompts: ['./prompts/*.md', '!./prompts/private.md'],
    }));
    await writeFile(path.join(cwd, '.ai-harness', 'settings.json'), JSON.stringify({ prompts: ['+./team.md'] }));
    const result = await loadAgentSettings({ cwd, agentDir, projectTrusted: true, homeDir: root });

    expect(resolveAgentThinkingLevel(result.settings, 'mock', 'mock-model-v1')).toBe('high');
    expect(resolveAgentThinkingLevel(result.settings, 'mock', 'other')).toBe('low');
    expect(resolveAgentCompactionSettings(result.settings, 'mock', 'mock-model-v1')).toEqual({
      enabled: false, reserveTokens: 5, keepRecentTokens: 200,
    });
    expect(resolveAgentResourcePaths(result, 'prompts', root)).toEqual([
      path.join(agentDir, 'prompts', '*.md'),
      `!${path.join(agentDir, 'prompts', 'private.md')}`,
      `+${path.join(cwd, '.ai-harness', 'team.md')}`,
    ]);
    expect(resolveAgentSettingsPath('~/sessions', cwd, root)).toBe(path.join(root, 'sessions'));
    expect(selectAgentResourcePaths([
      '/one.mjs', '/two.mjs', '-/one.mjs', '!/t*.mjs', '+/three.mjs', '+/three.mjs',
    ])).toEqual(['/three.mjs']);
    expect(resolveAgentSettingsPath('./sessions', cwd, root)).toBe(path.join(cwd, 'sessions'));
  });
});
