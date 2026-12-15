import { Router, type Request, type Response } from 'express';
import type { PluginEnableChange, PluginScope } from '@ai-harness/core';
import { requireCapability } from '../security/request-security.js';
import type { RuntimeServices } from '../runtime/services.js';

function optionalString(value: unknown, field: string, max = 4_096): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    throw Object.assign(new Error(`${field} invalide.`), { status: 400, code: 'INVALID_INPUT' });
  }
  return value;
}

function requiredString(value: unknown, field: string, max = 4_096): string {
  const result = optionalString(value, field, max)?.trim();
  if (!result) throw Object.assign(new Error(`${field} requis.`), { status: 400, code: 'INVALID_INPUT' });
  return result;
}

function optionalScope(value: unknown): PluginScope | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (value !== 'global' && value !== 'project') {
    throw Object.assign(new Error('Portée de plugin invalide.'), { status: 400, code: 'INVALID_PLUGIN_SCOPE' });
  }
  return value;
}

function requiredScope(value: unknown): PluginScope {
  const scope = optionalScope(value);
  if (!scope) throw Object.assign(new Error('Portée de plugin requise.'), { status: 400, code: 'INVALID_PLUGIN_SCOPE' });
  return scope;
}

function enabledChanges(value: unknown): PluginEnableChange[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    throw Object.assign(new Error('Lot d’activation de packages invalide.'), {
      status: 400,
      code: 'INVALID_PLUGIN_BATCH',
    });
  }
  const selectors = new Set<string>();
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw Object.assign(new Error('Lot d’activation de packages invalide.'), {
        status: 400,
        code: 'INVALID_PLUGIN_BATCH',
      });
    }
    const entry = item as Record<string, unknown>;
    const key = requiredString(entry.key, 'key', 300);
    const scope = requiredScope(entry.scope);
    if (typeof entry.enabled !== 'boolean' || selectors.has(`${scope}:${key}`)) {
      throw Object.assign(new Error('Lot d’activation de packages invalide.'), {
        status: 400,
        code: 'INVALID_PLUGIN_BATCH',
      });
    }
    selectors.add(`${scope}:${key}`);
    return { key, scope, enabled: entry.enabled };
  });
}

function webPluginSource(value: unknown): string {
  const source = requiredString(value, 'source', 1_000);
  // The browser API keeps local sources explicit and absolute; relative paths are only a CLI convenience.
  if (source === '.' || source === '..' || source.startsWith('./') || source.startsWith('../')) {
    throw Object.assign(new Error('La source locale du package doit être absolue.'), {
      status: 400,
      code: 'INVALID_PLUGIN_SOURCE',
    });
  }
  return source;
}

function operationSignal(request: Request, response: Response): { signal: AbortSignal; dispose(): void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const closed = () => { if (!response.writableEnded) abort(); };
  request.once('aborted', abort);
  response.once('close', closed); // A fully received body does not emit request.aborted on disconnect.
  return {
    signal: controller.signal,
    dispose: () => { request.off('aborted', abort); response.off('close', closed); },
  };
}

function context(body: Record<string, unknown> | undefined): { cwd?: string; projectId?: string } {
  return {
    ...(optionalString(body?.cwd, 'cwd') ? { cwd: optionalString(body?.cwd, 'cwd') } : {}),
    ...(optionalString(body?.projectId, 'projectId', 200)
      ? { projectId: optionalString(body?.projectId, 'projectId', 200) }
      : {}),
  };
}

async function refreshSkills(services: RuntimeServices, cwd?: string, projectId?: string): Promise<void> {
  // A global package can affect every workspace, so discard all derived skill catalogues.
  services.skillCatalog.invalidate();
  await services.skillCatalog.getCatalog({ cwd, projectId, refresh: true });
}

/** Explicit plugin administration. No install, update, or network check runs from a GET request. */
export function createPluginRouter(servicesPromise: Promise<RuntimeServices>): Router {
  const router = Router();

  router.get('/', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const cwd = optionalString(request.query.cwd, 'cwd');
      const projectId = optionalString(request.query.projectId, 'projectId', 200);
      const catalog = await services.pluginService.getCatalog({
        cwd,
        projectId,
        refresh: request.query.refresh === '1' || request.query.refresh === 'true',
      });
      response.setHeader('Cache-Control', 'no-store');
      response.json(catalog);
    } catch (error) {
      next(error);
    }
  });

  router.get('/release-notes', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      response.setHeader('Cache-Control', 'no-store');
      response.json(await services.pluginService.getReleaseNoteStatus({ cwd: optionalString(request.query.cwd, 'cwd'), projectId: optionalString(request.query.projectId, 'projectId', 200) }));
    } catch (error) { next(error); }
  });

  router.post('/release-notes/:action', requireCapability('packages'), async (request, response, next) => {
    try {
      const body = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['cwd','projectId','key','receipt'].includes(key))) throw Object.assign(new Error('Invalid release note request.'), { status: 400, code: 'INVALID_PLUGIN_INPUT' });
      const services = await servicesPromise, input = context(body);
      response.setHeader('Cache-Control', 'no-store');
      if (request.params.action === 'initialize' && body.key === undefined && body.receipt === undefined) response.json(await services.pluginService.initializeReleaseNotes(input));
      else if (request.params.action === 'acknowledge' && typeof body.key === 'string' && body.key.length <= 250 && typeof body.receipt === 'string' && /^[a-f0-9]{64}$/.test(body.receipt)) response.json(await services.pluginService.acknowledgeReleaseNotes({ ...input, key: body.key, receipt: body.receipt }));
      else throw Object.assign(new Error('Invalid release note request.'), { status: 400, code: 'INVALID_PLUGIN_INPUT' });
    } catch (error) { next(error); }
  });

  router.patch('/enabled', requireCapability('packages'), async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const result = await services.pluginService.setEnabledBatch({
        ...context(request.body),
        changes: enabledChanges(request.body?.changes),
      });
      if (result.outcomes.some(outcome => outcome.state === 'changed')) {
        await refreshSkills(services, result.catalog.cwd, result.catalog.projectId);
      }
      response.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post('/', requireCapability('packages'), async (request, response, next) => {
    const operation = operationSignal(request, response);
    try {
      const services = await servicesPromise;
      const input = context(request.body);
      const action = requiredString(request.body?.action, 'action', 30);
      let catalog;
      if (action === 'install') {
        const scope = requiredScope(request.body?.scope);
        const source = webPluginSource(request.body?.source);
        const configured = await services.resolvePluginOperation(input);
        catalog = await configured.service.install({
          ...configured.context, scope, source,
        }, operation.signal);
      } else if (action === 'enable' || action === 'disable') {
        catalog = await services.pluginService.setEnabled({
          ...input,
          scope: requiredScope(request.body?.scope),
          key: requiredString(request.body?.key, 'key', 300),
          enabled: action === 'enable',
        });
      } else if (action === 'remove') {
        catalog = await services.pluginService.remove({
          ...input,
          scope: requiredScope(request.body?.scope),
          key: requiredString(request.body?.key, 'key', 300),
        });
      } else if (action === 'update') {
        const key = optionalString(request.body?.key, 'key', 300);
        const scope = key ? requiredScope(request.body?.scope) : optionalScope(request.body?.scope);
        const configured = await services.resolvePluginOperation(input);
        catalog = key
          ? await configured.service.update({
            ...configured.context,
            scope: scope!,
            key,
          }, operation.signal)
          : await configured.service.updateAll({
            ...configured.context,
            scope,
          }, operation.signal);
      } else {
        throw Object.assign(new Error('Action de plugin invalide.'), { status: 400, code: 'INVALID_PLUGIN_ACTION' });
      }
      await refreshSkills(services, catalog.cwd, catalog.projectId);
      response.json(catalog);
    } catch (error) {
      next(error);
    } finally {
      operation.dispose();
    }
  });

  router.post('/check', requireCapability('packages'), async (request, response, next) => {
    const operation = operationSignal(request, response);
    try {
      const services = await servicesPromise;
      const key = optionalString(request.body?.key, 'key', 300);
      const scope = optionalScope(request.body?.scope);
      const configured = await services.resolvePluginOperation(context(request.body));
      const updates = await configured.service.checkUpdates({
        ...configured.context,
        ...(key ? { key } : {}),
        ...(scope ? { scope } : {}),
      }, operation.signal);
      response.json({ updates });
    } catch (error) {
      next(error);
    } finally {
      operation.dispose();
    }
  });

  router.post('/reload', requireCapability('packages'), async (request, response, next) => {
    try {
      const services = await servicesPromise;
      let input = context(request.body);
      const sessionId = optionalString(request.body?.sessionId, 'sessionId', 300);
      if (sessionId) {
        const session = services.sessionManager.get(sessionId) ?? await services.sessionManager.loadFromStore(sessionId);
        if (!session) throw Object.assign(new Error('Session introuvable.'), { status: 404, code: 'SESSION_NOT_FOUND' });
        if (input.projectId && session.workspaceId && input.projectId !== session.workspaceId) throw Object.assign(
          new Error('La session n’appartient pas au workspace demandé.'),
          { status: 409, code: 'SESSION_WORKSPACE_MISMATCH' },
        );
        if (input.cwd && session.cwd) {
          const [requestedCwd, sessionCwd] = await Promise.all([
            services.workspaceManager.resolve(input.cwd, { kind: 'directory' }),
            services.workspaceManager.resolve(session.cwd, { kind: 'directory' }),
          ]);
          if (requestedCwd !== sessionCwd) throw Object.assign(
            new Error('La session n’appartient pas au workspace demandé.'),
            { status: 409, code: 'SESSION_WORKSPACE_MISMATCH' },
          );
        }
        input = {
          ...(session.cwd ? { cwd: session.cwd } : input.cwd ? { cwd: input.cwd } : {}),
          ...(session.workspaceId ? { projectId: session.workspaceId } : input.projectId ? { projectId: input.projectId } : {}),
        };
      }
      const packageWarnings=await services.resolvePackages(input);
      const result = await services.pluginService.reload(input);
      const executable = await services.reloadResources({
        cwd: result.catalog.cwd,
        projectId: result.catalog.projectId,
        packagesPrepared: true,
      });
      await refreshSkills(services, result.catalog.cwd, result.catalog.projectId);
      response.json({
        ...result,
        reload: {
          ...result.reload,
          generation: Math.max(result.reload.generation, executable.generation),
          committed: executable.committed,
          restartRequired: !executable.committed,
          message: !executable.committed
            ? 'Executable reload was rejected; no candidate generation was admitted.'
            : executable.errors.length
              ? 'Resources were reloaded; package extension failures or collisions are reported below.'
              : 'Extensions, skills, tools and commands were reloaded.',
          loadedExtensions: executable.loadedExtensions.length,
          errors: executable.errors,
          packageWarnings,
          ...(sessionId ? { sessionId } : {}),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
