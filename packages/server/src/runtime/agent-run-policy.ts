import { loadAgentSettings, resolveInstructionPrompt, type StartAgentRunRequest, type Session, type ExtensionRegistry } from '@ai-harness/core';
import { resolveEffectiveConfiguration } from '../config/effective-configuration.js';
import type { RuntimeServices } from './services.js';

/** Shared by authenticated user runs and explicitly admitted extension-originated idle turns. */
export async function resolveAgentRunPolicy(
  services: Pick<RuntimeServices, 'configurationStore' | 'modelCatalog' | 'agentSettings' | 'codemodeSelfTest'>,
  session: Session,
  input: { cwd: string; workspaceId?: string; projectTrusted: boolean; provider?: string; model?: string; registry?:ExtensionRegistry; systemPrompt?: string; maxRetries?: number; maxToolRounds?: number },
): Promise<Omit<StartAgentRunRequest, 'sessionId' | 'cwd' | 'input' | 'trigger' | 'signal' | 'admissionOnly'>> {
  const effective = resolveEffectiveConfiguration(services, { projectId: input.workspaceId, sessionId: session.id, session });
  const provider = (effective.provenance.provider?.scope === 'environment' ? effective.values.provider : input.provider)
    ?? effective.values.provider ?? session.providerConfig?.type ?? 'mock';
  const model = effective.values.model ?? input.model;
  const instructions = await resolveInstructionPrompt({ cwd: input.cwd, agentDir: services.agentSettings.agentDir,
    agentDirTrusted: true, projectTrusted: input.projectTrusted, systemPromptText: input.systemPrompt ?? effective.values.systemPrompt });
  const supportsTools = services.modelCatalog.getCapabilities(provider, model,input.registry)?.toolCalls !== false;
  const scope = { cwd: input.cwd, projectTrusted: input.projectTrusted };
  const { settings, projectSettings, agentDir, agentDirTrusted } = await loadAgentSettings(scope);
  const resolveQueueMode: NonNullable<StartAgentRunRequest['resolveQueueMode']> = kind => {
    const key = kind === 'steer' ? 'steeringMode' : 'followUpMode';
    return projectSettings[key] ?? services.configurationStore.get('global')[key] ?? settings[key] ?? 'one-at-a-time';
  };
  const owner = services.agentSettings;
  // Retry uses the Server-owned settings file; unrelated run settings keep their existing source.
  const retry = agentDir === owner.agentDir && agentDirTrusted === owner.agentDirTrusted ? settings.retry
    : (await loadAgentSettings({ ...scope, agentDir: owner.agentDir, agentDirTrusted: owner.agentDirTrusted })).settings.retry;
  return { workspaceId: input.workspaceId, provider, model, thinking: effective.values.thinking,
    thinkingBudgets: effective.values.thinkingBudgets ?? settings.thinkingBudgets, cacheWarming: settings.cacheWarming,
    toolPreset: effective.values.toolPreset, persistSettings: false, systemPrompt: instructions.systemPrompt,
    maxRetries: retry?.enabled === false ? 0 : input.maxRetries ?? retry?.maxRetries ?? 3,
    maxToolRounds: input.maxToolRounds ?? 8,
    allowedTools: supportsTools ? effective.values.enabledTools : [],
    codemode: { enabled: services.codemodeSelfTest?.state === 'passed' ? undefined : false,
      activation: effective.values.codemodeEnabled ? 'on' : 'automatic', mode: effective.values.codemodeMode ?? settings.codemode?.mode,
      inlineBudget: effective.values.codemodeInlineBudget ?? settings.codemode?.inlineBudget, limits: effective.values.codemodeLimits ?? settings.codemode?.limits },
    excludedTools: supportsTools && effective.values.powershellEnabled !== true ? ['powershell'] : undefined,
    steeringMode: resolveQueueMode('steer'), followUpMode: resolveQueueMode('follow-up'), resolveQueueMode };
}
