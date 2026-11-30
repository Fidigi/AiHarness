import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { configuredLlamaRouter, validLlamaModelId, type LlamaModel } from '../runtime/llama-router.js';
import { createLlamaHub, validLlamaQuantization, validLlamaRepository } from '../runtime/llama-hub.js';
import { captureConfigurationCaller, requireCapability } from '../security/request-security.js';
import { sessionCopyRequest } from './session-copy-request.js';

type Caller = NonNullable<ReturnType<typeof captureConfigurationCaller>>;
type DownloadState = 'accepted' | 'downloading' | 'complete' | 'failed' | 'cancel-requested' | 'cancelled' | 'expired';
interface Download {
  id: string;
  model: string;
  state: DownloadState;
  owner: Caller;
  deadline: number;
  observed: number;
}

function validBody(request: Request, required: string[], optional: string[] = []): boolean {
  const { body } = request;
  return Boolean(request.is('application/json') && body && typeof body === 'object' && !Array.isArray(body)
    && required.every(key => Object.hasOwn(body, key)) && Object.keys(body).every(key => required.includes(key) || optional.includes(key)));
}

export function createLlamaRouterRoutes(connection: ReturnType<typeof configuredLlamaRouter>, lifetime: AbortSignal,
  redact: (value: string) => string, hub?: ReturnType<typeof createLlamaHub>): Router {
  const router = Router();
  let active = 0, changing = false, epoch = 0;
  let download: Download | undefined;
  const pending = (job: Download) => ['accepted', 'downloading', 'cancel-requested'].includes(job.state);
  const visible = (job: Download) => ({ id: job.id, model: job.model, state: job.state });
  const safeModels = (rows: LlamaModel[]) => rows.filter(model => redact(model.id) === model.id);
  const error = (response: Response, status: number, code: string) => { response.status(status).json({ code: `LLAMA_ROUTER_${code}` }); };
  const reconcile = (models: LlamaModel[]) => {
    if (!download || !pending(download)) return;
    const row = models.find(model => model.id === download!.model);
    if (download.deadline <= Date.now()) { download.state = 'expired'; return; }
    if (download.state === 'cancel-requested') {
      if (!row || row.status === 'unloaded') download.state = 'cancelled';
      else if (row.status !== 'downloading') download.state = 'complete';
      return;
    }
    if (row?.failed) download.state = 'failed';
    else if (row?.status === 'downloading') download.state = 'downloading';
    else if (row && row.status !== 'loading' && (download.state === 'downloading' || ++download.observed >= 2)) download.state = 'complete';
  };
  router.use((_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); });
  router.use(requireCapability('configuration'));
  router.get('/connection', (_request, response) => { response.json({ configured: Boolean(connection), ...(hub && connection ? { hub: true } : {}) }); });

  function handle(change: boolean, work: (request: Request, response: Response, caller: Caller, signal: AbortSignal,
    current: () => boolean, grant: NonNullable<typeof connection>) => Promise<void>) {
    return async (request: Request, response: Response) => {
      const caller = captureConfigurationCaller(request);
      if (!caller?.current()) { response.sendStatus(403); return; }
      if (!connection || lifetime.aborted) { error(response, 503, 'UNAVAILABLE'); return; }
      if (active >= 4 || change && changing) { error(response, 409, 'BUSY'); return; }
      const owned = sessionCopyRequest(request, response);
      const signal = AbortSignal.any([lifetime, owned.signal]);
      const current = () => !signal.aborted && caller.current();
      active++;
      if (change) { changing = true; epoch++; }
      try { await work(request, response, caller, signal, current, connection); }
      catch { if (current()) error(response, 502, 'UPSTREAM'); }
      finally {
        if (change) changing = false;
        active--;
        owned.dispose();
        if (!response.headersSent && !response.destroyed && !owned.signal.aborted) response.sendStatus(403);
      }
    };
  }

  router.get('/models', handle(false, async (request, response, _caller, signal, current, grant) => {
    const ownedEpoch = epoch;
    const models = safeModels(await grant.list(signal));
    if (!current()) return;
    if (!changing && ownedEpoch === epoch) reconcile(models);
    response.json({ models, ...(download?.owner.matches(request) ? { download: visible(download) } : {}) });
  }));
  router.post('/models/action', handle(true, async (request, response, _caller, signal, current, grant) => {
    const { body } = request;
    if (!validBody(request, ['action', 'model', 'confirm']) || !['load', 'unload'].includes(body.action)
      || !validLlamaModelId(body.model) || body.confirm !== true) { error(response, 400, 'INVALID'); return; }
    const models = safeModels(await grant.list(signal));
    if (!current()) return;
    const target = models.find(model => model.id === body.model);
    const allowed = body.action === 'load' ? target?.status === 'unloaded'
      : target?.status === 'loaded' || target?.status === 'sleeping';
    if (!allowed || download?.model === target!.id && pending(download)) { error(response, 409, 'MODEL_CHANGED'); return; }
    await grant.change(body.action, target!.id, signal);
    if (current()) response.status(202).json({ accepted: true });
  }));

  if (hub) {
    router.post('/hub/search', handle(false, async (request, response, _caller, signal, current, grant) => {
      const query = request.body?.query;
      if (!validBody(request, ['query']) || !validLlamaModelId(query) || Buffer.byteLength(query) > 128 || redact(query) !== query || !grant.safeText(query)) {
        error(response, 400, 'INVALID'); return;
      }
      const repositories = (await hub.search(query, signal)).filter(id => redact(id) === id);
      if (current()) response.json({ repositories });
    }));
    router.post('/hub/details', handle(false, async (request, response, _caller, signal, current, grant) => {
      const repository = request.body?.repository;
      if (!validBody(request, ['repository']) || !validLlamaRepository(repository) || redact(repository) !== repository || !grant.safeText(repository)) {
        error(response, 400, 'INVALID'); return;
      }
      const details = await hub.details(repository, signal);
      if (current()) response.json(details);
    }));
    router.post('/downloads', handle(true, async (request, response, caller, signal, current, grant) => {
      const { body } = request;
      if (!validBody(request, ['repository', 'quantization', 'confirm'], ['confirmGated']) || !validLlamaRepository(body.repository)
        || !validLlamaQuantization(body.quantization) || body.confirm !== true
        || Object.hasOwn(body, 'confirmGated') && body.confirmGated !== true || redact(body.repository) !== body.repository) {
        error(response, 400, 'INVALID'); return;
      }
      const model = `${body.repository}:${body.quantization}`;
      if (!grant.safeText(model) || redact(model) !== model) { error(response, 400, 'INVALID'); return; }
      const models = await grant.list(signal);
      if (!current()) return;
      reconcile(models);
      if (download && pending(download)) { error(response, 409, 'BUSY'); return; }
      if (models.some(row => row.id === model)) { error(response, 409, 'MODEL_CHANGED'); return; }
      const details = await hub.details(body.repository, signal);
      if (!current()) return;
      if (!details.quantizations.some(row => row.name === body.quantization)
        || details.gated && body.confirmGated !== true) { error(response, 409, 'MODEL_CHANGED'); return; }
      // Re-read after the external metadata request. Never cancel a model already present at admission.
      const fresh = await grant.list(signal);
      if (!current()) return;
      if (fresh.some(row => row.id === model)) { error(response, 409, 'MODEL_CHANGED'); return; }
      await grant.change('download', model, signal);
      download = { id: randomUUID(), model, owner: caller, state: 'accepted', deadline: Date.now() + 2 * 60 * 60_000, observed: 0 };
      if (current()) response.status(202).json({ download: visible(download) });
    }));
    router.post('/downloads/:id/cancel', handle(true, async (request, response, _caller, signal, current, grant) => {
      if (!validBody(request, ['confirm']) || request.body.confirm !== true) { error(response, 400, 'INVALID'); return; }
      const job = download;
      if (!job || job.id !== request.params.id || !job.owner.matches(request)) { error(response, 404, 'UNAVAILABLE'); return; }
      const models = await grant.list(signal);
      if (!current()) return;
      reconcile(models);
      if (job.state !== 'downloading' || !models.some(row => row.id === job.model && row.status === 'downloading')) {
        error(response, 409, 'MODEL_CHANGED'); return;
      }
      await grant.change('unload', job.model, signal);
      job.state = 'cancel-requested';
      if (current()) response.status(202).json({ download: visible(job) });
    }));
  }
  router.use((_request, response) => { response.sendStatus(404); });
  return router;
}
