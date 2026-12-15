import { Router, text } from 'express';
import { rateLimit, requireCapability } from '../security/request-security.js';
import { MAX_PLANTUML_SOURCE_BYTES, plantUmlSource, renderPlantUml } from '../runtime/plantuml.js';
import { sessionCopyRequest } from './session-copy-request.js';

export function createPlantUmlRouter(redact: (value: string) => string, lifetime: AbortSignal): Router {
  const router = Router();
  const body = text({ type: 'text/plain', limit: MAX_PLANTUML_SOURCE_BYTES, inflate: false, defaultCharset: 'utf-8' });
  let inFlight = 0;
  router.use((_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); });
  router.use(requireCapability('chat'), rateLimit({ max: 24 }));
  router.post('/', (request, response, next) => {
    if (!request.is('text/plain')) { response.status(415).json({ code: 'PLANTUML_INVALID' }); return; }
    body(request, response, (error?: { status?: number }) => {
      if (error) { response.status(error.status === 413 ? 413 : 400).json({ code: 'PLANTUML_INVALID' }); return; }
      next();
    });
  }, async (request, response) => {
    const raw: unknown = request.body;
    const source = typeof raw === 'string' && redact(raw) === raw ? plantUmlSource(raw) : undefined;
    if (!source) { response.status(422).json({ code: 'PLANTUML_INVALID' }); return; }
    if (lifetime.aborted) { response.status(503).json({ code: 'PLANTUML_UNAVAILABLE' }); return; }
    if (inFlight >= 2) { response.status(429).json({ code: 'PLANTUML_BUSY' }); return; }
    const owner = sessionCopyRequest(request, response), signal = AbortSignal.any([owner.signal, lifetime]);
    inFlight++;
    try {
      const preview = await renderPlantUml(source, signal);
      if (signal.aborted || preview.status === 'aborted') return;
      if (preview.status === 'ready') {
        response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.type('image/png').send(preview.png);
        return;
      }
      if (preview.status === 'unavailable') response.status(503).json({ code: 'PLANTUML_UNAVAILABLE' });
      else if (preview.status === 'timeout') response.status(504).json({ code: 'PLANTUML_TIMEOUT' });
      else response.status(422).json({ code: 'PLANTUML_INVALID' });
    } finally { inFlight--; owner.dispose(); }
  });
  router.use((_request, response) => { response.status(404).json({ code: 'PLANTUML_UNAVAILABLE' }); });
  return router;
}
