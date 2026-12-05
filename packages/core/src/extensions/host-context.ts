import path from 'node:path';
import { types } from 'node:util';
import { ownExtensionCatalogue, type ExtensionHostCatalogueState } from './extension-catalogue.js';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import type { ExtensionHostScope, ExtensionHostActionOptions } from './host-control.js';

const hostSettingValues = {
  toolPreset: ['configured', 'chat-only', 'read-only', 'default', 'full'],
  steeringMode: ['all', 'one-at-a-time'],
  followUpMode: ['all', 'one-at-a-time'],
  cacheWarming: ['off', 'streaming', 'idle'],
  codemodeMode: ['on', 'only'],
  autoCompaction: [true, false],
  branchSummarySkipPrompt: [true, false],
  showCacheMissNotices: [true, false],
  blockImages: [true, false],
} as const;

export type ExtensionHostSettings = { readonly [K in keyof typeof hostSettingValues]?: (typeof hostSettingValues)[K][number] };

/** Project only known primitive settings. Never enumerate or copy the raw configuration. */
export function readExtensionHostSettings(source: unknown): ExtensionHostSettings {
  const result: Record<string, unknown> = {};
  if (source && typeof source === 'object' && !types.isProxy(source)) {
    for (const [key, allowed] of Object.entries(hostSettingValues)) {
      const value: unknown = Object.getOwnPropertyDescriptor(source, key)?.value;
      if ((allowed as readonly unknown[]).includes(value)) result[key] = value;
    }
  }
  return Object.freeze(result);
}

/** In-memory native context only; absent prompt/window means not resolved, never permission to prepare it. */
export interface ExtensionHostContextState {
  /** Configured/last resolved base prompt, not an execution of per-request transforms. */
  readonly systemPrompt?: string;
  readonly catalogue?: ExtensionHostCatalogueState;
  /** Optional non-secret policy projection from the host's already resolved settings. */
  readonly settings?: ExtensionHostSettings;
  /** Native active-history estimate, not billable usage; null remains unknown. */
  readonly tokens: number | null;
  /** Last admitted native context budget, not a fresh catalogue lookup or model grant. */
  readonly contextWindow: number | null;
}
export type ExtensionHostContextResult =
  | { readonly status: 'accepted'; readonly state: ExtensionHostContextState }
  | { readonly status: 'refused' | 'cancelled' | 'failed' };
export interface ExtensionHostContext {
  readonly scope: ExtensionHostScope;
  read(options?: ExtensionHostActionOptions): Promise<ExtensionHostContextResult>;
}
export interface ExtensionHostContextOptions {
  scope: ExtensionHostScope;
  signal: AbortSignal;
  authorize(scope: ExtensionHostScope, signal: AbortSignal): boolean | Promise<boolean>;
  /** Cached prompt and native active-context estimate; no discovery, factories or file preparation. */
  read(scope: ExtensionHostScope, signal: AbortSignal): ExtensionHostContextState | undefined | Promise<ExtensionHostContextState | undefined>;
}
function ownState(value: ExtensionHostContextState): ExtensionHostContextState {
  if (!value || typeof value !== 'object' || Array.isArray(value) || types.isProxy(value)) throw Error('Invalid host context.');
  const fields: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(value);
  const settingsField = fields.settings;
  if (settingsField && !('value' in settingsField)) throw Error('Invalid host settings.');
  delete fields.settings;
  const state = copySessionCustomValue(Object.defineProperties({}, fields), 4 * 1024 * 1024, true) as ExtensionHostContextState;
  const count = (value: unknown) => value === null || typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  if (!state || typeof state !== 'object' || Array.isArray(state)
    || Object.keys(state).some(key => !['systemPrompt','tokens','contextWindow','catalogue','settings'].includes(key))
    || state.systemPrompt !== undefined && typeof state.systemPrompt !== 'string'
    || !count(state.tokens) || !count(state.contextWindow) || state.contextWindow === 0) throw Error('Invalid host context.');
  const { catalogue, ...context } = state;
  const settings: unknown = settingsField?.value;
  if (settings !== undefined && (!settings || typeof settings !== 'object' || Array.isArray(settings) || types.isProxy(settings))) throw Error('Invalid host settings.');
  return Object.freeze({ ...context, ...(catalogue === undefined ? {} : {catalogue:ownExtensionCatalogue(catalogue)}),
    ...(settings === undefined ? {} : {settings:readExtensionHostSettings(settings)}) });
}
export function createExtensionHostContext(options: ExtensionHostContextOptions): ExtensionHostContext {
  const scope = Object.freeze({ sessionId: options.scope.sessionId, cwd: options.scope.cwd });
  if (typeof scope.sessionId !== 'string' || !scope.sessionId || scope.sessionId.length > 256 || /[\x00-\x1f\x7f]/.test(scope.sessionId)
    || typeof scope.cwd !== 'string' || !path.isAbsolute(scope.cwd) || scope.cwd.length > 4096 || scope.cwd.includes('\0')) throw Error('Invalid host scope.');
  const lifetime = options.signal, authorize = options.authorize, read = options.read;
  return Object.freeze({ scope, async read(options?: ExtensionHostActionOptions): Promise<ExtensionHostContextResult> {
    const signal = options?.signal ? AbortSignal.any([lifetime,options.signal]) : lifetime;
    if (signal.aborted) return { status: 'cancelled' };
    try {
      if (await awaitAgentAdmission(() => authorize(scope,signal),signal) !== true) return { status: 'refused' };
      const value = await awaitAgentAdmission(() => read(scope,signal),signal);
      const state = value === undefined ? undefined : ownState(value);
      if (!state || await awaitAgentAdmission(() => authorize(scope,signal),signal) !== true) return { status: 'refused' };
      return { status: 'accepted', state };
    } catch { return { status: signal.aborted ? 'cancelled' : 'failed' }; }
  } });
}
/** Registry binding preserves the exact child, parent, caller and invocation scope. */
export function bindExtensionHostContext(host: ExtensionHostContext, scope: ExtensionHostScope, lifetime: AbortSignal, parent: ExtensionHostScope): ExtensionHostContext {
  const captured = Object.freeze({ ...scope });
  const same = host.scope.sessionId === scope.sessionId && host.scope.cwd === scope.cwd && parent.sessionId === scope.sessionId && parent.cwd === scope.cwd;
  return Object.freeze({ scope: captured, read: (options?: ExtensionHostActionOptions) => lifetime.aborted
    ? Promise.resolve({ status: 'cancelled' as const }) : !same ? Promise.resolve({ status: 'refused' as const })
    : host.read({ signal: options?.signal ? AbortSignal.any([lifetime,options.signal]) : lifetime }) });
}
