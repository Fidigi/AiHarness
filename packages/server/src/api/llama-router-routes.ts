import { Router, type RequestHandler } from 'express';
import { configuredLlamaRouter, validLlamaModelId } from '../runtime/llama-router.js';
import { captureConfigurationCaller, requireCapability } from '../security/request-security.js';
import { sessionCopyRequest } from './session-copy-request.js';

export function createLlamaRouterRoutes(connection: ReturnType<typeof configuredLlamaRouter>, lifetime: AbortSignal,
  redact: (value: string) => string): Router {
  const router = Router();
  let active = 0, changing = false;
  router.use((_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); });
  router.use(requireCapability('configuration'));
  router.get('/connection', (_request, response) => { response.json({ configured: Boolean(connection) }); });
  const handle = (change: boolean): RequestHandler => async (request, response) => {
    const caller = captureConfigurationCaller(request);
    if (!caller?.current()) { response.sendStatus(403); return; }
    if (!connection || lifetime.aborted) { response.status(503).json({ code: 'LLAMA_ROUTER_UNAVAILABLE' }); return; }
    const { body } = request;
    if (change && (!request.is('application/json') || !body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).length !== 3 || !['load', 'unload'].includes(body.action) || !validLlamaModelId(body.model)
      || body.confirm !== true)) {
      response.status(400).json({ code: 'LLAMA_ROUTER_INVALID' }); return;
    }
    if (active >= 4 || change && changing) { response.status(409).json({ code: 'LLAMA_ROUTER_BUSY' }); return; }
    const owned = sessionCopyRequest(request, response);
    const signal = AbortSignal.any([lifetime, owned.signal]);
    const current = () => !signal.aborted && caller.current();
    active++;
    if (change) changing = true;
    try {
      const models = (await connection.list(signal)).filter(model => redact(model.id) === model.id);
      if (!current()) return;
      if (!change) { response.json({ models }); return; }
      const target = models.find(model => model.id === body.model);
      const allowed = body.action === 'load' ? target?.status === 'unloaded'
        : target?.status === 'loaded' || target?.status === 'sleeping';
      if (!allowed) { response.status(409).json({ code: 'LLAMA_ROUTER_MODEL_CHANGED' }); return; }
      await connection.change(body.action, target!.id, signal);
      if (current()) response.status(202).json({ accepted: true });
    } catch {
      if (current()) response.status(502).json({ code: 'LLAMA_ROUTER_UPSTREAM' });
    } finally {
      if (change) changing = false;
      active--;
      owned.dispose();
      if (!response.headersSent && !response.destroyed && !owned.signal.aborted) response.sendStatus(403);
    }
  };
  router.get('/models', handle(false));
  router.post('/models/action', handle(true));
  router.use((_request, response) => { response.sendStatus(404); });
  return router;
}
