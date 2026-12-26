import { Router } from 'express';
import type { ModelCatalog, ProviderModelCatalog, ResourceEnableOutcome, Session } from '@ai-harness/core';
import { resolveEffectiveConfiguration } from '../config/effective-configuration.js';
import type { RuntimeServices } from '../runtime/services.js';
import { requireCapability } from '../security/request-security.js';
import { providerOperation } from '../runtime/provider-administration.js';

import { mergeResourceChanges, resourceBatchBody } from '../runtime/resource-batches.js';

function optionalProjectId(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 2_000 || /[\u0000-\u001f\u007f]/.test(value)
    || ['__proto__', 'prototype', 'constructor'].includes(value)) {
    throw Object.assign(new Error('Identifiant de projet invalide.'), { status: 400, code: 'INVALID_PROJECT_ID' });
  }
  return value;
}

function enabledModelKeys(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 2_000
    || !value.every(item => typeof item === 'string' && item.length > 0 && item.length <= 500)) {
    throw Object.assign(new Error('Liste de modèles activés invalide.'), { status: 400, code: 'INVALID_ENABLED_MODELS' });
  }
  return [...new Set(value)];
}

export function withEnabledState(
  providers: ProviderModelCatalog[],
  services: RuntimeServices,
  projectId?: string,
  session?: Session,
): ModelCatalog {
  const effective = resolveEffectiveConfiguration(services, { projectId, sessionId:session?.id, session });
  const configured = effective.values.enabledModels;
  const enabled = configured ? new Set(configured) : undefined;
  const knownKeys = new Set(providers.flatMap(provider => provider.models.map(model => model.key)));
  const provenance = effective.provenance.enabledModels;
  return {
    updatedAt: services.modelCatalog.getUpdatedAt(),
    enabledScope: provenance?.scope ?? 'default',
    enabledSource: provenance?.source ?? 'built-in',
    providers: providers.map(provider => ({
      ...provider,
      models: provider.models.map(model => ({
        ...model,
        enabled: enabled === undefined || enabled.has(model.key)
          || (!knownKeys.has(model.id) && enabled.has(model.id)),
      })),
    })),
  };
}

export function createModelRouter(servicesPromise: Promise<RuntimeServices>): Router {
  const router = Router();
  const operation = (handler: Parameters<typeof providerOperation>[1]) => providerOperation(servicesPromise, handler);

  router.get('/', operation(async (request, response, next) => {
    try {
      const projectId = optionalProjectId(request.query.projectId);
      const services = await servicesPromise;
      const id=request.query.sessionId;
      if(id!==undefined){
        const source=typeof id==='string'?services.sessionManager.get(id):undefined;
        const cwd=source?.cwd, workspace=source?.workspaceId;
        response.setHeader('Cache-Control','no-store');
        const unavailable=()=>response.status(409).json({error:'Session model catalogue unavailable.',code:'SESSION_MODELS_UNAVAILABLE'});
        if(!source || !cwd || projectId!==undefined && projectId!==workspace){unavailable();return;}
        const registry=services.agentRuntime.getSessionExtensionRegistry(source.id);
        const isolated=registry!==services.extensionRegistry;
        const lease=isolated?services.agentRuntime.captureSessionExtensionLease(source,registry):undefined;
        if(isolated && !lease){unavailable();return;}
        const current=()=>!lease?.aborted && services.sessionManager.get(source.id)===source && source.cwd===cwd
          && source.workspaceId===workspace && services.agentRuntime.getSessionExtensionRegistry(source.id)===registry;
        if(isolated && (await services.workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined)!==cwd
          || !await services.trustManager.isTrusted(cwd)) || !current()){unavailable();return;}
        const providers=services.modelCatalog.readSessionCatalog(isolated?registry:undefined);
        response.json(services.redactJson(withEnabledState(providers,services,workspace,source)));
        return;
      }
      // A failed publication may have changed disk; refresh never blesses stale memory.
      await services.configurationStore.load();
      const providers = await services.modelCatalog.getCatalog(
        request.query.refresh === '1' || request.query.refresh === 'true',
      );
      response.setHeader('Cache-Control', 'no-store');
      response.json(services.redactJson(withEnabledState(providers, services, projectId)));
    } catch (error) {
      next(error);
    }
  }));

  router.patch('/enabled/batch', requireCapability('configuration'), operation(async (request, response, next) => {
    try {
      const projectId = optionalProjectId(request.body?.projectId);
      const changes = resourceBatchBody(request.body, ['projectId']);
      const services = await servicesPromise;
      const providers = await services.modelCatalog.getCatalog(false);
      const outcomes: ResourceEnableOutcome[] = [];
      try {
        await services.configurationStore.update(projectId ? 'project' : 'global', (target, inherited) =>
          mergeResourceChanges(target, inherited, 'enabledModels', providers.flatMap(provider => provider.models.map(model => ({
            key: model.key, alias: model.id, defaultEnabled: true,
          }))), changes, outcomes), projectId);
      } catch (error) {
        const descriptor = error !== null && typeof error === 'object'
          ? Object.getOwnPropertyDescriptor(error, 'code') : undefined;
        const code = descriptor && 'value' in descriptor && typeof descriptor.value === 'string'
          && /^[A-Z0-9_]{1,64}$/.test(descriptor.value) ? descriptor.value : 'CONFIGURATION_WRITE_FAILED';
        // Unknown selectors retain their own outcome; no uncommitted success is reported.
        for (const outcome of outcomes) if (outcome.status === 'changed') {
          outcome.status = 'failed'; outcome.code = code;
        }
        if (!outcomes.length) for (const change of changes) outcomes.push({ ...change, status: 'failed', code });
        try { await services.configurationStore.load(); }
        catch {
          response.status(409).json({ error: 'Model batch state cannot be reconciled. Refresh before retrying.',
            code: 'MODEL_BATCH_UNCERTAIN', outcomes });
          return;
        }
      }
      response.json({ outcomes, catalog: withEnabledState(providers, services, projectId) });
    } catch (error) { next(error); }
  }));

  router.patch('/enabled', requireCapability('configuration'), operation(async (request, response, next) => {
    try {
      const projectId = optionalProjectId(request.body?.projectId);
      const enabledModels = enabledModelKeys(request.body?.enabledModels);
      const services = await servicesPromise;
      const providers = await services.modelCatalog.getCatalog(false);
      const knownKeys = new Set(providers.flatMap(provider => provider.models.map(model => model.key)));
      const unknown = enabledModels.find(model => !knownKeys.has(model));
      if (unknown) {
        response.status(400).json({ error: `Modèle inconnu : ${unknown}`, code: 'UNKNOWN_MODEL' });
        return;
      }
      await services.configurationStore.patch(
        projectId ? 'project' : 'global',
        { enabledModels },
        projectId,
      );
      response.json(services.redactJson(withEnabledState(providers, services, projectId)));
    } catch (error) {
      next(error);
    }
  }));

  return router;
}
