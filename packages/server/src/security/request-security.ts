import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { CredentialRedactor } from '@ai-harness/core';

export type ApiRole = 'anonymous' | 'user' | 'admin';
export type ApiCapability =
  | 'chat'
  | 'sessions'
  | 'workspace:read'
  | 'workspace:write'
  | 'files:read'
  | 'files:write'
  | 'terminal'
  | 'configuration'
  | 'credentials'
  | 'packages';

export interface AuthContext {
  role: ApiRole;
  capabilities: ReadonlySet<ApiCapability>;
}

const USER_CAPABILITIES = new Set<ApiCapability>([
  'chat', 'sessions', 'workspace:read', 'files:read',
]);
const ADMIN_CAPABILITIES = new Set<ApiCapability>([
  ...USER_CAPABILITIES,
  'workspace:write', 'files:write', 'terminal', 'configuration', 'credentials', 'packages',
]);
const contexts = new WeakMap<Request, AuthContext>();
const WEB_SESSION_COOKIE = 'aih_session';
const MAX_WEB_SESSIONS = 10_000;
const MAX_RATE_BUCKETS = 10_000;
const webSessions = new Map<string, { role: 'user' | 'admin'; expiresAt: number }>();

function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) {
      const encoded = value.join('=');
      if (!encoded || encoded.length > 4_096) return undefined;
      try { return decodeURIComponent(encoded); }
      catch { return undefined; }
    }
  }
  return undefined;
}

function webSession(header: string | undefined): { token: string; role: 'user' | 'admin'; expiresAt: number } | undefined {
  const token = cookieValue(header, WEB_SESSION_COOKIE);
  if (!token) return undefined;
  const session = webSessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    webSessions.delete(token);
    return undefined;
  }
  return { token, ...session };
}

export function webAuthenticationStatus(request: Request, requireBasicLogin = false): {
  required: boolean;
  authenticated: boolean;
  role?: ApiRole;
  expiresAt?: string;
} {
  const required = requireBasicLogin || Boolean(process.env.AI_HARNESS_AUTH_TOKEN || process.env.AI_HARNESS_ADMIN_TOKEN);
  if (!required) return { required: false, authenticated: true, role: 'admin' };
  const session = webSession(request.headers.cookie);
  return session
    ? { required: true, authenticated: true, role: session.role, expiresAt: new Date(session.expiresAt).toISOString() }
    : { required: true, authenticated: false };
}

export function createWebSession(providedToken: string): { token: string; role: 'user' | 'admin'; expiresAt: Date } | undefined {
  const userToken = process.env.AI_HARNESS_AUTH_TOKEN || undefined;
  const adminToken = process.env.AI_HARNESS_ADMIN_TOKEN || userToken;
  const role = equalsSecret(providedToken, adminToken) ? 'admin'
    : equalsSecret(providedToken, userToken) ? 'user' : undefined;
  return role ? issueWebSession(role) : undefined;
}

function issueWebSession(role: 'user' | 'admin') {
  const now = Date.now();
  if (webSessions.size >= MAX_WEB_SESSIONS) {
    for (const [existing, session] of webSessions) {
      if (session.expiresAt <= now) webSessions.delete(existing);
    }
    while (webSessions.size >= MAX_WEB_SESSIONS) {
      const oldest = webSessions.keys().next().value as string | undefined;
      if (!oldest) break;
      webSessions.delete(oldest);
    }
  }
  const token = randomBytes(32).toString('base64url');
  const ttlMs = Math.max(5 * 60_000, Math.min(7 * 24 * 60 * 60_000,
    Number(process.env.AI_HARNESS_WEB_SESSION_TTL_MS) || 8 * 60 * 60_000));
  const expiresAt = new Date(now + ttlMs);
  webSessions.set(token, { role, expiresAt: expiresAt.getTime() });
  return { token, role, expiresAt };
}

export function revokeWebSession(request: Request): void {
  const token = cookieValue(request.headers.cookie, WEB_SESSION_COOKIE);
  if (token) webSessions.delete(token);
}

/** Invalidate process-local browser sessions when a Server composition root is replaced. */
export function clearWebSessions(): void {
  webSessions.clear();
}

export { WEB_SESSION_COOKIE };

function equalsSecret(actual: string | undefined, expected: string | undefined): boolean {
  if (!actual || !expected) return false;
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

function bearer(value: string | undefined): string | undefined {
  const match = value?.match(/^Bearer\s+(.+)$/i);
  return match?.[1];
}

function requestOrigin(request: Request | IncomingMessage): string | undefined {
  const value = request.headers.origin;
  return Array.isArray(value) ? value[0] : value;
}

function canonicalHttpOrigin(value: string): string | undefined {
  try {
    const parsed = new URL(value);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      || parsed.username || parsed.password || parsed.search || parsed.hash
      || parsed.pathname !== '/') return undefined;
    return parsed.origin;
  } catch { return undefined; }
}

function loopbackHost(host: string | undefined): string | undefined {
  if (!host || host.length > 255 || /[\u0000-\u0020\u007f]/u.test(host)) return undefined;
  try {
    const parsed = new URL(`http://${host}`);
    const hostname = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase();
    if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) return undefined;
    return hostname === 'localhost' || hostname === '::1' || /^127(?:\.\d{1,3}){3}$/u.test(hostname)
      ? parsed.host
      : undefined;
  } catch { return undefined; }
}

function expectedOrigins(request: Request | IncomingMessage): Set<string> {
  const source = process.env.AI_HARNESS_ALLOWED_ORIGINS;
  const configured = source && source.length <= 64 * 1024
    ? source.split(',').slice(0, 128)
      .map(value => canonicalHttpOrigin(value.trim()))
      .filter((value): value is string => value !== undefined)
    : [];
  const host = loopbackHost(request.headers.host);
  if (host) configured.push(`http://${host}`, `https://${host}`);
  return new Set(configured);
}

/** Resolve an operator-configured public base URL or a direct loopback request origin. */
export function publicRequestOrigin(request: Request | IncomingMessage): string | undefined {
  const configured = process.env.AI_HARNESS_PUBLIC_URL?.trim();
  if (configured && configured.length <= 2_048) {
    try {
      const parsed = new URL(configured);
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:')
        && !parsed.username && !parsed.password && !parsed.search && !parsed.hash) {
        return configured.replace(/\/+$/u, '');
      }
    } catch { /* Invalid operator configuration is ignored rather than reflected. */ }
  }
  const host = loopbackHost(request.headers.host);
  if (!host) return undefined;
  const forwarded = process.env.AI_HARNESS_TRUST_PROXY === '1' ? request.headers['x-forwarded-proto'] : undefined;
  const forwardedProtocol = typeof forwarded === 'string' && /^(?:http|https)$/u.test(forwarded)
    ? forwarded : undefined;
  const encrypted = Boolean((request.socket as typeof request.socket & { encrypted?: boolean }).encrypted);
  return `${forwardedProtocol ?? (encrypted ? 'https' : 'http')}://${host}`;
}

export function isAllowedOrigin(request: Request | IncomingMessage): boolean {
  const origin = requestOrigin(request);
  if (!origin) {
    // Same-origin browser GETs omit Origin too. Without authentication, accepting
    // an arbitrary Host would expose loopback APIs through DNS rebinding.
    if (process.env.AI_HARNESS_AUTH_TOKEN || process.env.AI_HARNESS_ADMIN_TOKEN) return true;
    const host = request.headers.host;
    if (loopbackHost(host)) return true;
    return typeof host === 'string' && host.length <= 255 && !/[\u0000-\u0020\u007f/\\]/u.test(host)
      && [...expectedOrigins(request)].some(value => canonicalHttpOrigin(`${new URL(value).protocol}//${host}`) === value);
  }
  if (origin.length > 2_048 || canonicalHttpOrigin(origin) !== origin) return false;
  return expectedOrigins(request).has(origin);
}

type BasicWebAccess = (authorization: string | undefined) => boolean;

/** Startup-only admission. Incomplete settings must not expose an anonymous host. */
export function configureBasicWebAccess(env: NodeJS.ProcessEnv, enroll: (secret: string) => void): BasicWebAccess | undefined {
  const user = env.AI_HARNESS_WEB_BASIC_USER;
  const password = env.AI_HARNESS_WEB_BASIC_PASSWORD;
  if (user === undefined && password === undefined) return undefined;
  const controls = /[\u0000-\u001f\u007f-\u009f]/u;
  if (!user || !password || user.includes(':') || controls.test(user) || controls.test(password)
    || Buffer.byteLength(user) > 128 || Buffer.byteLength(password) < 16 || Buffer.byteLength(password) > 512) {
    throw new Error('Basic Web access requires a valid username and password of at least 16 bytes.');
  }
  const pair = Buffer.from(`${user}:${password}`, 'utf8');
  const expected = createHash('sha256').update(pair).digest();
  enroll(password); enroll(pair.toString('base64'));
  return authorization => {
    if (!authorization || authorization.length > 1_024) return false;
    const encoded = /^Basic ([a-z0-9+/]+={0,2})$/iu.exec(authorization)?.[1];
    if (!encoded) return false;
    const bytes = Buffer.from(encoded, 'base64');
    return bytes.toString('base64') === encoded && timingSafeEqual(createHash('sha256').update(bytes).digest(), expected);
  };
}

/** Do not accept forwarded HTTPS from a non-loopback or unconfigured peer. */
export function permitsBasicWebLogin(request: Request, trustLoopbackProxy: boolean): boolean {
  const encrypted = Boolean((request.socket as typeof request.socket & { encrypted?: boolean }).encrypted);
  const address = request.socket.remoteAddress?.replace(/^::ffff:/u, '');
  const proxied = trustLoopbackProxy && (address === '127.0.0.1' || address === '::1')
    && request.headers['x-forwarded-proto'] === 'https';
  if (!encrypted && !proxied) return false;
  const host = request.headers.host;
  const origin = typeof host === 'string' && host.length <= 255 && !/[\u0000-\u0020\u007f/\\]/u.test(host)
    ? canonicalHttpOrigin(`https://${host}`) : undefined;
  if (!origin || !expectedOrigins(request).has(origin) || (requestOrigin(request) ?? origin) !== origin) return false;
  const site = request.headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none';
}

/** The Basic entry grants only the native user cookie; API middleware never consumes Basic. */
export function loginWebWithBasic(request: Request, access: BasicWebAccess, trustLoopbackProxy: boolean) {
  if (!permitsBasicWebLogin(request, trustLoopbackProxy) || !access(request.headers.authorization)) return undefined;
  return issueWebSession('user');
}

export function authenticationMiddleware(requireBasicLogin = false): RequestHandler {
  return (request, response, next) => {
    const userToken = process.env.AI_HARNESS_AUTH_TOKEN || undefined;
    const adminToken = process.env.AI_HARNESS_ADMIN_TOKEN || userToken;
    const token = bearer(request.headers.authorization);
    const browserSession = webSession(request.headers.cookie);
    let context: AuthContext;
    if (!userToken && !adminToken && !requireBasicLogin) context = { role: 'admin', capabilities: ADMIN_CAPABILITIES };
    else if (browserSession?.role === 'admin' || equalsSecret(token, adminToken)) context = { role: 'admin', capabilities: ADMIN_CAPABILITIES };
    else if (browserSession?.role === 'user' || equalsSecret(token, userToken)) context = { role: 'user', capabilities: USER_CAPABILITIES };
    else {
      response.status(401).json({ error: 'Authentification requise' });
      return;
    }
    contexts.set(request, context);
    next();
  };
}

export function originMiddleware(): RequestHandler {
  return (request, response, next) => {
    if (isAllowedOrigin(request)) {
      next();
      return;
    }
    response.status(403).json({ error: 'Origin non autorisée' });
  };
}

export function requireCapability(capability: ApiCapability): RequestHandler {
  return (request, response, next) => {
    const context = contexts.get(request);
    if (!context?.capabilities.has(capability)) {
      response.status(403).json({ error: 'Permission insuffisante' });
      return;
    }
    next();
  };
}

/** Pin a multi-request credential operation to the admitted authentication, not just its role. */
export function captureCredentialCaller(request: Request) { return captureAdminCaller(request,'credentials'); }

export function capturePackageCaller(request:Request) { return captureAdminCaller(request,'packages'); }

export function captureConfigurationCaller(request: Request) { return captureAdminCaller(request, 'configuration'); }

export function captureFileWriter(request: Request) { return captureAdminCaller(request, 'files:write'); }

function captureAdminCaller(request: Request, capability:'credentials'|'packages'|'configuration'|'files:write'): {current():boolean;matches(other:Request):boolean}|undefined {
  if(!contexts.get(request)?.capabilities.has(capability))return;
  const identity=(candidate:Request):string|undefined=>{
    const userToken=process.env.AI_HARNESS_AUTH_TOKEN || undefined;
    const adminToken=process.env.AI_HARNESS_ADMIN_TOKEN || userToken;
    if(!userToken && !adminToken)return 'local';
    const session=webSession(candidate.headers.cookie);
    if(session?.role==='admin')return `cookie:${session.token}`;
    const token=bearer(candidate.headers.authorization);
    return equalsSecret(token,adminToken)?`bearer:${token}`:undefined;
  };
  const captured=identity(request);if(captured===undefined)return;
  return {
    current:()=>equalsSecret(identity(request),captured),
    matches:other=>contexts.get(other)?.capabilities.has(capability)===true && equalsSecret(identity(other),captured),
  };
}

interface RateBucket {
  resetAt: number;
  count: number;
}

/** Small in-process limiter; deployments with multiple replicas should also limit at the proxy. */
export function rateLimit(options: { windowMs?: number; max?: number } = {}): RequestHandler {
  const windowMs = Number.isFinite(options.windowMs)
    ? Math.max(1_000, Math.min(60 * 60_000, Math.floor(options.windowMs!))) : 60_000;
  const max = Number.isFinite(options.max)
    ? Math.max(1, Math.min(100_000, Math.floor(options.max!))) : 300;
  const buckets = new Map<string, RateBucket>();
  return (request, response, next) => {
    const now = Date.now();
    // Express derives `request.ip` according to its explicit `trust proxy` setting.
    // Never trust a caller-supplied X-Forwarded-For header directly here.
    const key = `${request.ip}:${request.method}`;
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (!bucket && buckets.size >= MAX_RATE_BUCKETS) {
        for (const [existing, candidate] of buckets) {
          if (candidate.resetAt <= now) buckets.delete(existing);
        }
        while (buckets.size >= MAX_RATE_BUCKETS) {
          const oldest = buckets.keys().next().value as string | undefined;
          if (!oldest) break;
          buckets.delete(oldest);
        }
      }
      buckets.set(key, { resetAt: now + windowMs, count: 1 });
      next();
      return;
    }
    bucket.count = Math.min(max + 1, bucket.count + 1);
    response.setHeader('RateLimit-Limit', max);
    response.setHeader('RateLimit-Remaining', Math.max(0, max - bucket.count));
    response.setHeader('RateLimit-Reset', Math.ceil(bucket.resetAt / 1_000));
    if (bucket.count > max) {
      response.setHeader('Retry-After', Math.max(1, Math.ceil((bucket.resetAt - now) / 1_000)));
      response.status(429).json({ error: 'Trop de requêtes' });
      return;
    }
    next();
  };
}

/** Redact every JSON response before Express serializes it for HTTP/browser consumers. */
export function credentialRedactionMiddleware(redactor: CredentialRedactor): RequestHandler {
  return (_request, response, next) => {
    const json = response.json.bind(response);
    response.json = ((body: unknown) => json(redactor.redactJson(body))) as Response['json'];
    next();
  };
}

export function safeErrorHandler(
  error: unknown,
  _request: Request,
  response: Response,
  _next: NextFunction,
  redactor?: CredentialRedactor,
): void {
  let candidateStatus: number | undefined;
  try {
    const candidate = typeof error === 'object' && error && 'status' in error
      ? (error as { status?: unknown }).status : undefined;
    if (typeof candidate === 'number') candidateStatus = candidate;
  } catch { /* Hostile error objects do not control the public response. */ }
  const explicitStatus = Number.isSafeInteger(candidateStatus)
    && candidateStatus! >= 400 && candidateStatus! <= 599 ? candidateStatus : undefined;
  let code = '';
  try {
    const candidate = typeof error === 'object' && error && 'code' in error ? (error as { code?: unknown }).code : undefined;
    if (typeof candidate === 'string' && /^[A-Z0-9_:-]{1,64}$/u.test(candidate)) code = candidate;
  } catch { /* Hostile error objects do not control the public response. */ }
  const status = explicitStatus ?? ({
    INVALID_PATH: 400,
    OUTSIDE_ALLOWED_ROOTS: 403,
    NOT_FOUND: 404,
    WRONG_KIND: 400,
    GIT_ERROR: 409,
  } as Record<string, number>)[code] ?? 500;
  let rawMessage = 'Request failed';
  try { rawMessage = error instanceof Error ? error.message : String(error ?? rawMessage); }
  catch { /* Keep the stable fallback. */ }
  const redactedMessage = redactor?.redact(rawMessage) ?? rawMessage;
  const message = redactedMessage
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/gu, ' ')
    .slice(0, 4_096);
  if (status >= 500) console.error('[Server] Request failed.');
  if (!response.headersSent) {
    response.status(status).json({
      error: status >= 500 ? 'Internal server error' : message,
      ...(status < 500 && code ? { code } : {}),
    });
  } else {
    response.destroy();
  }
}
