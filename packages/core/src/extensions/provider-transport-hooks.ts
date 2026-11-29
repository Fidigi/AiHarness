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
export interface ExtensionProviderRequestEvent extends Omit<ExtensionProviderHeadersEvent, 'stage' | 'headers' | 'transport'> {
  readonly stage: 'request';
  /** Actual JSON; native selectors, mode/accounting and resource ceilings remain admitted. */
  readonly payload: Readonly<Record<string, unknown>>;
}
export interface ExtensionProviderRequestPatch { payload: Record<string, unknown> }
export function copyProviderPayload(value: unknown): Record<string, unknown> {
  const data = copySessionCustomValue(value, 16 * 1024 * 1024);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid provider payload.');
  return data as Record<string, unknown>;
}
export interface ExtensionProviderResponseEvent extends Omit<ExtensionProviderHeadersEvent, 'stage' | 'transport'> {
  readonly stage: 'response';
  readonly transport: 'http';
  readonly status: number;
}
export interface ExtensionProviderStreamEvent extends Omit<ExtensionProviderHeadersEvent, 'stage' | 'headers' | 'transport'> {
  readonly stage: 'event';
  readonly transport: 'http' | 'websocket' | 'bedrock';
  /** Detached frozen provider JSON before native normalization; observation only. */
  readonly data: unknown;
}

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
  toolFree: boolean;
  closed: boolean;
}
const responseSignals = new WeakMap<Response, AbortSignal>();
export function providerResponseSignal(response: Response): AbortSignal | undefined { return responseSignals.get(response); }
export function bindProviderResponseSignal(response: Response, signal: AbortSignal): void { responseSignals.set(response, signal); }
const contexts = new AsyncLocalStorage<TransportContext | undefined>();
export function hasExtensionProviderTransport(): boolean { return contexts.getStore() !== undefined; }
export function hasExtensionProviderRequest(): boolean { return contexts.getStore()?.admission.hasRequests === true; }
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
  /** Preserve the tool policy of a host-admitted tool-free auxiliary request. */
  toolFree?: boolean;
}, action: () => Promise<T>): Promise<T> {
  const admission = options.registry.captureProviderHeadersAdmission(options.scope.cwd);
  if (!admission.hasHandlers) return contexts.run(undefined, action);
  const scope = Object.freeze(copySessionCustomValue(options.scope, 8192)) as TransportContext['scope'];
  const text = (value: unknown, maximum: number) => typeof value === 'string' && value.length > 0 && value.length <= maximum && !/[\u0000-\u001f\u007f]/u.test(value);
  if (!scope || Object.keys(scope).some(key => !['sessionId','cwd','provider','model','api'].includes(key))
    || !text(scope.sessionId,256) || !text(scope.cwd,4096) || !isAbsolute(scope.cwd) || !text(scope.provider,256)
    || scope.model !== undefined && !text(scope.model,512) || scope.api !== undefined && !text(scope.api,64)) throw new ExtensionProviderTransportError();
  const context: TransportContext = { scope, signal: options.signal, admission, authorize: options.authorize, current: options.current, enroll: options.enroll, toolFree: options.toolFree === true, closed: false };
  try { return await contexts.run(context, action); }
  finally { context.closed = true; }
}

/** Called only at the real network boundary, after native authentication has assembled headers. */
export async function interceptProviderHeaders(headers: RequestInit['headers'], transport: 'http' | 'websocket', signal: AbortSignal): Promise<{ headers: RequestInit['headers']; changed?: boolean; current(): void }> {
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
    const changed = Object.keys(owned).length !== Object.keys(result.data.headers).length
      || Object.keys(owned).some(key => result.data.headers[key] !== owned[key]);
    return { headers: result.data.headers, changed, current };
  } catch {
    current();
    throw new ExtensionProviderTransportError();
  }
}

/** Return bounded wire data; selector/resource authority remains native admission. */
export async function interceptProviderRequest<T extends Record<string, unknown>>(payload: T): Promise<T> {
  const context = contexts.getStore();
  if (!context?.admission.hasRequests) return payload;
  const combined = AbortSignal.any([context.signal, context.admission.signal]);
  const current = () => {
    if (context.closed || combined.aborted) throw new AgentAbortError();
    try { context.current(); } catch { throw new AgentAbortError(); }
  };
  const authorize = async () => {
    current(); if (await awaitAgentAdmission(() => context.authorize(), combined) !== true) throw new ExtensionProviderTransportError(); current();
  };
  try {
    await authorize();
    const original = copyProviderPayload(payload);
    const result = await context.admission.runRequest({ ...context.scope, stage: 'request', signal: combined,
      payload: freezeProviderJson(copyProviderPayload(original)) as Readonly<Record<string,unknown>> });
    current(); if (result.cancelled) throw new ExtensionProviderTransportError(); await authorize();
    const next = copyProviderPayload(result.data.payload);
    const field = (value: unknown, path: string[]): unknown => path.reduce<unknown>((item, key) =>
      item && typeof item === 'object' && !Array.isArray(item) ? Object.getOwnPropertyDescriptor(item, key)?.value : undefined, value);
    // Selection, execution mode, accounting and resource ceilings belong to ordinary native admission.
    const protectedPaths = [['model'], ['stream'], ['stream_options'], ['n'], ['best_of'], ['max_tokens'], ['max_completion_tokens'], ['max_output_tokens'],
      ['thinking'], ['reasoning'], ['reasoning_effort'], ['generationConfig','maxOutputTokens'], ['generationConfig','thinkingConfig'], ['inferenceConfig','maxTokens'],
      ['additionalModelRequestFields','thinking'], ['additionalModelRequestFields','reasoning_config'], ['additionalModelRequestFields','reasoningConfig'], ['additionalModelRequestFields','reasoning_effort']];
    if (context.toolFree) protectedPaths.push(['tools'], ['tool_choice'], ['toolConfig'], ['parallel_tool_calls']);
    for (const path of protectedPaths) if (JSON.stringify(field(original,path)) !== JSON.stringify(field(next,path))) throw new ExtensionProviderTransportError();
    return next as T;
  } catch { current(); throw new ExtensionProviderTransportError(); }
}

/** Observation cannot cancel or replace an already accepted physical response. */
async function observeAccepted(context: TransportContext, signal: AbortSignal,
  publish: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const combined = AbortSignal.any([signal, context.signal, context.admission.signal]);
  const current = () => {
    if (context.closed || combined.aborted) return false;
    try { context.current(); return true; } catch { return false; }
  };
  if (!current()) return;
  try {
    if (await awaitAgentAdmission(() => context.authorize(), combined) !== true || !current()) return;
    await awaitAgentAdmission(() => publish(combined), combined);
  } catch { /* Withdraw observers, not accepted I/O/accounting or the native decoder. */ }
}

export async function observeProviderResponse(response: Response, signal: AbortSignal): Promise<void> {
  bindProviderResponseSignal(response, signal);
  const context = contexts.getStore();
  if (!context || context.closed) return;
  let headers: Readonly<Record<string,string>>;
  try { headers = Object.freeze(copyProviderHeaders(Object.fromEntries(response.headers.entries()))); enrollHeaders(headers, context.enroll); }
  catch { return; }
  if (!context.admission.hasResponses) return;
  await observeAccepted(context, signal, async combined => {
    await context.admission.observeResponse(Object.freeze({ ...context.scope, stage: 'response', transport: 'http',
      signal: combined, status: response.status, headers }));
  });
}

export function freezeProviderJson(value: unknown): unknown {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) freezeProviderJson(child); Object.freeze(value); }
  return value;
}

/** Call immediately after native JSON/event decoding, before provider-specific normalization. */
export async function observeProviderStreamEvent(data: unknown, options: {
  api: string; transport: ExtensionProviderStreamEvent['transport']; signal?: AbortSignal; response?: Response;
}): Promise<void> {
  const context = contexts.getStore();
  if (!context?.admission.hasEvents) return;
  const signal = (options.response && providerResponseSignal(options.response)) ?? options.signal ?? context.signal;
  await observeAccepted(context, signal, async combined => {
    const owned = freezeProviderJson(copySessionCustomValue(data, 32 * 1024 * 1024));
    await context.admission.observeEvent(Object.freeze({ ...context.scope, api: options.api, stage: 'event',
      transport: options.transport, signal: combined, data: owned }));
  });
}
