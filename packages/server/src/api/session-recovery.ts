import path from 'node:path';
import { lstatSync, realpathSync, statSync } from 'node:fs';
import { lstat, stat } from 'node:fs/promises';
import type { Request, Response } from 'express';
import { getSupportedThinkingLevels, WorkspacePathError, SessionBranchCancelledError, type Session } from '@ai-harness/core';
import { resolveEffectiveConfiguration } from '../config/effective-configuration.js';
import type { RuntimeServices } from '../runtime/services.js';
import { withEnabledState } from './model-routes.js';
import { sessionCopyRequest } from './session-copy-request.js';

// Read destination policy and passive catalogue only. Never copy a provider endpoint or authenticate/discover models here.
function preferences(services: RuntimeServices, projectId: string, source: Session, extensionScope?: AbortSignal) {
  const config = resolveEffectiveConfiguration(services, { projectId });
  const providers = withEnabledState(services.modelCatalog.readLocalCatalog(), services, projectId).providers;
  const model = source.model ?? source.providerConfig?.model;
  const reply = [...source.messages].reverse().find(m => m.role === 'assistant' && !m.metadata?.outputError);
  const selection = reply?.metadata?.selection as { provider?: unknown; id?: unknown } | undefined;
  const provider = selection?.id === model && typeof selection?.provider === 'string' ? selection.provider
    : source.providerConfig?.type ?? (reply?.model === model ? reply?.provider : undefined) ?? config.values.provider;
  const extensions = new Set(services.extensionRegistry.getProviderDefinitions().map(row => row.type));
  const available = (p?: string, m?: string) => providers.find(group => group.provider === p && group.configured)?.models.find(row => row.id === m && row.available && row.enabled
    && (extensionScope && !extensionScope.aborted || row.source !== 'virtual' && !extensions.has(row.provider)));
  const keep = available(provider, model) && (config.provenance.provider?.scope !== 'environment' || config.values.provider === provider)
    && (config.provenance.model?.scope !== 'environment' || config.values.model === model);
  const effective = keep ? available(provider, model) : available(config.values.provider, config.values.model);
  const thinking = source.thinking && effective && (config.provenance.thinking?.scope !== 'environment' || config.values.thinking === source.thinking)
    && getSupportedThinkingLevels(effective.provider, effective.id, services.extensionRegistry.virtualModels, services.resolveProvider(effective.provider)).includes(source.thinking)
    ? source.thinking : undefined;
  return { provider: keep ? provider : undefined, model: keep ? model : undefined, thinking };
}

export async function recoverCheckout(services: RuntimeServices, req: Request, res: Response): Promise<void> {
  const { expectedCwd, destinationCwd, confirm } = req.body ?? {};
  const valid = (value: unknown) => typeof value === 'string' && path.isAbsolute(value) && Buffer.byteLength(value) <= 4096 && !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
  if (!valid(expectedCwd) || !valid(destinationCwd) || confirm !== true || Object.keys(req.body).some(k => !['expectedCwd', 'destinationCwd', 'confirm'].includes(k))) {
    res.status(400).json({ error: 'Select an existing absolute destination and confirm the copy.' }); return;
  }
  const { workspaceManager: manager, sessionManager } = services, id = req.params.id;
  const lifetime = sessionCopyRequest(req, res);
  const refused = () => { if (!res.destroyed) res.status(409).json({ error: 'The source or destination is not available for recovery.', code: 'RECOVERY_UNAVAILABLE' }); };
  let release: (() => void) | undefined;
  try {
    const missing = async () => await manager.resolve(expectedCwd, { mustExist: false }) === expectedCwd
      && await lstat(expectedCwd).then(() => false, (err: NodeJS.ErrnoException) => err.code === 'ENOENT');
    if (expectedCwd === destinationCwd || !await missing()) { refused(); return; }
    const dest = await manager.describe(destinationCwd, false);
    if (dest.cwd !== destinationCwd) { refused(); return; }
    const identity = await stat(dest.cwd);
    release = manager.retainCheckoutUse(dest.cwd);
    const current = () => {
      if (lifetime.signal.aborted || services.commandRuntime.hasPendingSessionCommand(id) || services.agentRuntime.capturePendingAgentWork(id)) return false;
      try {
        const info = statSync(dest.cwd); return info.dev === identity.dev && info.ino === identity.ino && realpathSync(dest.cwd) === dest.cwd
          && lstatSync(expectedCwd, { throwIfNoEntry: false }) === undefined;
      } catch { return false; }
    };
    await services.configurationStore.load();
    const extensionScope = await services.trustManager.isTrusted(dest.cwd) ? services.captureExtensionWorkspace(dest.cwd, dest.id) : undefined;
    const copy = await sessionManager.recoverCheckoutSession(id, expectedCwd, { cwd: dest.cwd, workspaceId: dest.id },
      source => preferences(services, dest.id, source, extensionScope), { signal: lifetime.signal, current, authorize: async () => await missing() && current() });
    if (!copy) { refused(); return; }
    if (!res.destroyed) res.status(201).json({ id: copy.id, cwd: copy.cwd, model: copy.model, thinking: copy.thinking });
  } catch (error) {
    if (error instanceof WorkspacePathError && error.code === 'OUTSIDE_ALLOWED_ROOTS') { res.status(403).json({ error: 'Checkout outside allowed roots.' }); return; }
    if (error instanceof WorkspacePathError || error instanceof SessionBranchCancelledError || (error as Error).name === 'AbortError') { refused(); return; }
    throw error;
  } finally { release?.(); lifetime.dispose(); }
}
