import { AsyncLocalStorage } from 'node:async_hooks';
import { isAbsolute } from 'node:path';
import { AgentAbortError } from '../agent/agent-errors.js';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import type { ExtensionRegistry } from './extension-registry.js';

export interface ExtensionProviderHeadersEvent {
  readonly stage: 'headers';
  readonly sessionId: string;
  readonly cwd: string;
  readonly provider: string;
  readonly model?: string;
  readonly api?: string;
  readonly transport: 'http' | 'websocket';
  readonly signal: AbortSignal;
  /** Privileged Node only: actual assembled authentication is deliberately not masked here. */
  readonly headers: Readonly<Record<string, string>>;
}
export interface ExtensionProviderHeadersPatch { headers: Record<string, string | null> }

/** Internal fixed failure: normal transport retries/fallback must not bypass a refused extension fold. */
export class ExtensionProviderTransportError extends Error {
  constructor() { super('Extension provider transport failed.'); this.name = 'ExtensionProviderTransportError'; }
}

/** Own bounded header data. Null deletes a header in a replacement; no executable values survive. */
export function copyProviderHeaders(value: unknown, nullable = false): Record<string, string> {
  const data = copySessionCustomValue(value, 128 * 1024);
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length > 128) throw new Error('Invalid provider headers.');
  const headers: Record<string, string> = Object.create(null), seen = new Set<string>();
  for (const [name, value] of Object.entries(data)) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]{1,256}$/i.test(name)) throw new Error('Invalid provider headers.');
    const key = name.toLowerCase();
    if (seen.has(key)) throw new Error('Invalid provider headers.');
    seen.add(key);
    if (nullable && value === null) continue;
    if (typeof value !== 'string' || /[^\u0009\u0020-\u007e\u0080-\u00ff]/u.test(value)) throw new Error('Invalid provider headers.');
    headers[key] = value;
  }
  return headers;
}

interface TransportContext {
  scope: Omit<ExtensionProviderHeadersEvent, 'stage' | 'headers' | 'transport' | 'signal'>;
  signal: AbortSignal;
  admission: ReturnType<ExtensionRegistry['captureProviderHeadersAdmission']>;
  authorize(): boolean | Promise<boolean>;
  current(): void;
  enroll?(value: string): void;
  closed: boolean;
}
const contexts = new AsyncLocalStorage<TransportContext | undefined>();
export function hasExtensionProviderTransport(): boolean { return contexts.getStore() !== undefined; }
function enrollHeaders(headers: Readonly<Record<string,string>>, enroll?: (value: string) => void): void {
  if (!enroll) return;
  for (const [name,value] of Object.entries(headers)) {
    if (!/(?:authorization|authentication|cookie|api.?key|token|secret|credential|password|signature)/i.test(name)) continue;
    enroll(value);
    const bearer = /^Bearer\s+(.+)$/i.exec(value);
    if (bearer) enroll(bearer[1]);
    const basic = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(value);
    if (basic) {
      enroll(basic[1]); const decoded = Buffer.from(basic[1],'base64').toString('utf8'); enroll(decoded);
      const colon = decoded.indexOf(':'); if (colon >= 0) enroll(decoded.slice(colon+1));
    }
    if (/cookie/i.test(name)) for (const pair of value.split(';')) { const equal = pair.indexOf('='); if (equal >= 0) enroll(pair.slice(equal+1).trim()); }
  }
}

/** Explicit native model-operation composition. Construction/reads acquire no transport authority. */
export async function withExtensionProviderTransport<T>(options: {
  registry: ExtensionRegistry;
  scope: TransportContext['scope'];
  signal: AbortSignal;
  authorize(): boolean | Promise<boolean>;
  current(): void;
  enroll?(value: string): void;
}, action: () => Promise<T>): Promise<T> {
  const admission = options.registry.captureProviderHeadersAdmission();
  if (!admission.hasHandlers) return contexts.run(undefined, action);
  const scope = Object.freeze(copySessionCustomValue(options.scope, 8192)) as TransportContext['scope'];
  const text = (value: unknown, maximum: number) => typeof value === 'string' && value.length > 0 && value.length <= maximum && !/[\u0000-\u001f\u007f]/u.test(value);
  if (!scope || Object.keys(scope).some(key => !['sessionId','cwd','provider','model','api'].includes(key))
    || !text(scope.sessionId,256) || !text(scope.cwd,4096) || !isAbsolute(scope.cwd) || !text(scope.provider,256)
    || scope.model !== undefined && !text(scope.model,512) || scope.api !== undefined && !text(scope.api,64)) throw new ExtensionProviderTransportError();
  const context: TransportContext = { scope, signal: options.signal, admission, authorize: options.authorize, current: options.current, enroll: options.enroll, closed: false };
  try { return await contexts.run(context, action); }
  finally { context.closed = true; }
}

/** Called only at the real network boundary, after native authentication has assembled headers. */
export async function interceptProviderHeaders(headers: RequestInit['headers'], transport: 'http' | 'websocket', signal: AbortSignal): Promise<{ headers: RequestInit['headers']; current(): void }> {
  const context = contexts.getStore();
  if (!context) return { headers, current() {} };
  const combined = AbortSignal.any([signal, context.signal, context.admission.signal]);
  const current = () => {
    if (context.closed || context.signal.aborted || context.admission.signal.aborted) throw new AgentAbortError();
    if (signal.aborted) throw new ExtensionProviderTransportError();
    try { context.current(); } catch { throw new AgentAbortError(); }
  };
  const authorize = async () => {
    current();
    if (await awaitAgentAdmission(() => context.authorize(), combined) !== true) throw new Error('Provider transport authorization refused.');
    current();
  };
  try {
    await authorize();
    const owned = copyProviderHeaders(Object.fromEntries(new Headers(headers).entries()));
    enrollHeaders(owned, context.enroll);
    const result = await context.admission.run({ ...context.scope, stage: 'headers', transport, signal: combined, headers: owned }, headers => enrollHeaders(headers, context.enroll));
    current();
    if (result.cancelled) throw new Error('Provider headers cancelled.');
    await authorize();
    enrollHeaders(result.data.headers, context.enroll);
    return { headers: result.data.headers, current };
  } catch {
    current();
    throw new ExtensionProviderTransportError();
  }
}
