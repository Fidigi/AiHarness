import { Router } from 'express';
import { PROVIDER_USAGE_IDS, type ProviderUsageId, type ProviderUsageResult } from '@ai-harness/core';
import { captureCredentialCaller, requireCapability } from '../security/request-security.js';
import { providerOperation } from '../runtime/provider-administration.js';
import { queryProviderUsage } from '../runtime/provider-usage.js';
import type { RuntimeServices } from '../runtime/services.js';
import { sessionCopyRequest } from './session-copy-request.js';

export function createProviderUsageRouter(services: Promise<RuntimeServices>, lifetime: AbortSignal,
  captureCodex: () => Promise<{ token: string; accountId: string; current(): boolean; authorize(): Promise<boolean> } | undefined>): Router {
  const router = Router();
  let inFlight = 0;
  router.use((_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); });
  router.use(requireCapability('credentials'));
  router.get('/connections', providerOperation(services, async (request, response) => {
    const caller = captureCredentialCaller(request), runtime = await services;
    if (!caller?.current() || lifetime.aborted) { response.status(403).json({ error: 'Account usage is unavailable.' }); return; }
    response.json(runtime.redactJson([
      { provider: 'openai-codex', connection: 'openai-codex', label: 'OpenAI Codex' },
      ...runtime.providerRegistry.listUsageConnections(),
    ]));
  }));
  router.post('/query', providerOperation(services, async (request, response) => {
    if (!request.is('application/json')) { response.status(415).json({ error: 'Use application/json.' }); return; }
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['provider', 'connection', 'confirm'].includes(key))
      || body.confirm !== true || !PROVIDER_USAGE_IDS.some(provider => provider === body.provider)
      || typeof body.connection !== 'string' || !/^[a-z][a-z0-9_-]{1,63}$/u.test(body.connection)) {
      response.status(400).json({ error: 'Invalid account usage request.' }); return;
    }
    const provider = body.provider as ProviderUsageId, connection: string = body.connection;
    const caller = captureCredentialCaller(request);
    if (!caller?.current() || lifetime.aborted) { response.status(403).json({ error: 'Account usage is unavailable.' }); return; }
    if (inFlight >= 8) { response.status(429).json({ error: 'Too many account usage requests.' }); return; }
    const requestOwner = sessionCopyRequest(request, response);
    const signal = AbortSignal.any([requestOwner.signal, lifetime]);
    const current = () => !signal.aborted && caller.current();
    const refuse = (): ProviderUsageResult => ({ provider, status: 'unavailable' });
    inFlight++;
    try {
      const runtime = await services;
      if (!current()) return;
      const grant = provider === 'openai-codex' ? connection === provider ? await captureCodex() : undefined
        : await runtime.providerRegistry.captureUsageGrant(provider, connection);
      const authorized = async () => current() && grant && await grant.authorize() && grant.current() && current();
      if (!grant || !await authorized()) { if (current()) response.json(refuse()); return; }
      const result = await queryProviderUsage(provider, { ...grant, current: () => current() && grant.current() }, signal);
      if (!current()) return;
      const owned = await authorized();
      if (!current()) return;
      // A provider can reflect a credential even into a nominally numeric field.
      const encoded = JSON.stringify(result);
      if (!owned || !grant.current()) response.json(refuse());
      else if (runtime.redactText(encoded) !== encoded || reflectsGrant(result, grant.token)
        || 'accountId' in grant && typeof grant.accountId === 'string' && reflectsGrant(result, grant.accountId)) response.json({ provider, status: 'error' });
      else response.json(result);
    } catch { if (current()) response.json(refuse()); }
    finally {
      inFlight--; requestOwner.dispose();
      if (!signal.aborted && !caller.current() && !response.headersSent && !response.destroyed) {
        response.status(403).json({ error: 'Account usage is unavailable.' });
      }
    }
  }));
  router.use((_request, response) => { response.status(404).json({ error: 'Account usage route not found.' }); });
  return router;
}

function reflectsGrant(value: ProviderUsageResult, token: string): boolean {
  // The redactor enrolls persisted credentials, but very short synthetic or
  // uncommon numeric credentials must not escape as an equal metric value.
  if (value.status !== 'ready') return false;
  return value.report.metrics.some(row => String(row.value) === token)
    || value.report.windows.some(row => [row.limit, row.remaining, row.used, row.resetsAt, row.minutes, row.group]
      .some(number => number !== undefined && String(number) === token));
}
