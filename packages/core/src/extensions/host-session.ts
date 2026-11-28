import path from 'node:path';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import type { ExtensionHostScope, ExtensionHostActionOptions } from './host-control.js';

export type ExtensionHostSessionAction = { kind: 'new' } | { kind: 'reload' } | { kind: 'clone' } | { kind: 'forkBefore'; entryId: string } | { kind: 'fork'; entryId: string } | { kind: 'compact'; instructions?: string } | { kind: 'switch'; sessionId: string } | { kind: 'navigate'; entryId: string; summarize?: boolean; instructions?: string };
export type ExtensionHostSessionResult =
  | { readonly status: 'accepted'; readonly sessionId: string; readonly text?: string }
  | { readonly status: 'refused' | 'cancelled' | 'failed' };
/** Command-only capability. Successful navigation does not regrant the old scope. */
export interface ExtensionHostSession {
  readonly scope: ExtensionHostScope;
  waitForIdle?(options?:ExtensionHostActionOptions):Promise<ExtensionHostSessionResult>;
  apply(action: ExtensionHostSessionAction, options?: ExtensionHostActionOptions): Promise<ExtensionHostSessionResult>;
}
export interface ExtensionHostSessionOptions {
  scope: ExtensionHostScope;
  signal: AbortSignal;
  /** Passive settlement notification (not a run result); undefined if physically idle. */
  capturePending?():Promise<void>|undefined;
  /** Retires pending admission; the native commit callback detaches it before changing session. */
  scopeSignal?: AbortSignal;
  authorize(scope: ExtensionHostScope, signal: AbortSignal): boolean | Promise<boolean>;
  /** Recheck captured scope/state before commit. Accepted storage is not rolled back on withdrawal. */
  apply(action: ExtensionHostSessionAction, scope: ExtensionHostScope, signal: AbortSignal, commit: () => void): string | { sessionId: string; text: string } | undefined | Promise<string | { sessionId: string; text: string } | undefined>;
}
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256 && value !== '.' && value !== '..' && !/[\\/\x00-\x1f\x7f]/.test(value);
function ownAction(value: ExtensionHostSessionAction): ExtensionHostSessionAction {
  const action = copySessionCustomValue(value, 64 * 1024) as ExtensionHostSessionAction;
  if (!action || typeof action !== 'object' || Array.isArray(action)
    || !((action.kind === 'new' || action.kind === 'clone' || action.kind === 'reload') && Object.keys(action).length === 1
      || action.kind === 'compact' && (action.instructions === undefined || typeof action.instructions === 'string' && !action.instructions.includes('\0') && Buffer.byteLength(action.instructions) <= 32 * 1024)
        && Object.keys(action).every(key=>['kind','instructions'].includes(key))
      || (action.kind === 'forkBefore'||action.kind==='fork') && id(action.entryId) && Object.keys(action).every(key=>['kind','entryId'].includes(key))
      || action.kind === 'switch' && id(action.sessionId) && Object.keys(action).every(key => ['kind','sessionId'].includes(key))
      || action.kind === 'navigate' && id(action.entryId) && (action.summarize === undefined || typeof action.summarize === 'boolean')
        && (action.instructions === undefined || action.summarize === true && typeof action.instructions === 'string' && !action.instructions.includes('\0') && Buffer.byteLength(action.instructions) <= 32 * 1024)
        && Object.keys(action).every(key => ['kind','entryId','summarize','instructions'].includes(key)))) throw Error('Invalid session action.');
  return Object.freeze({ ...action });
}
export function createExtensionHostSession(options: ExtensionHostSessionOptions): ExtensionHostSession {
  const scope = Object.freeze({ sessionId: options.scope.sessionId, cwd: options.scope.cwd });
  if (!id(scope.sessionId) || typeof scope.cwd !== 'string' || !path.isAbsolute(scope.cwd) || scope.cwd.length > 4096 || scope.cwd.includes('\0')) throw Error('Invalid host scope.');
  const lifetime = options.signal, scopeSignal = options.scopeSignal, authorize = options.authorize, apply = options.apply;
  const capture = options.capturePending;
  return Object.freeze({ scope, ...(capture ? {waitForIdle:async(actionOptions?:ExtensionHostActionOptions):Promise<ExtensionHostSessionResult>=>{
    const signal=AbortSignal.any([lifetime,...(scopeSignal?[scopeSignal]:[]),...(actionOptions?.signal?[actionOptions.signal]:[])]);
    try {
      signal.throwIfAborted();
      const pending=capture()?.then(()=>true,()=>false); // Never adopt a later run while checking trust.
      if(await awaitAgentAdmission(()=>authorize(scope,signal),signal)!==true)return {status:'refused'};
      if(pending){
        if(!await awaitAgentAdmission(()=>pending,signal))return {status:'failed'};
        if(await awaitAgentAdmission(()=>authorize(scope,signal),signal)!==true)return {status:'refused'};
      }
      signal.throwIfAborted();
      const next=capture();
      if(next){void next.catch(()=>{});return {status:'refused'};}
      return {status:'accepted',sessionId:scope.sessionId};
    }catch{return {status:signal.aborted?'cancelled':'failed'};}
  }}:{}), async apply(value: ExtensionHostSessionAction, options?: ExtensionHostActionOptions): Promise<ExtensionHostSessionResult> {
    const owner = options?.signal ? AbortSignal.any([lifetime,options.signal]) : lifetime;
    if (owner.aborted || scopeSignal?.aborted) return { status: 'cancelled' };
    let action: ExtensionHostSessionAction;
    try { action = ownAction(value); } catch { return { status: 'refused' }; }
    const admission = new AbortController(), withdraw = () => admission.abort();
    scopeSignal?.addEventListener('abort',withdraw,{once:true});
    if (scopeSignal?.aborted) withdraw();
    const signal = AbortSignal.any([owner,admission.signal]);
    const commit = () => { if (signal.aborted) throw Error('Session admission withdrawn.'); scopeSignal?.removeEventListener('abort',withdraw); };
    try {
      if (await awaitAgentAdmission(() => authorize(scope,signal),signal) !== true) return { status: 'refused' };
      const target = await awaitAgentAdmission(() => apply(action,scope,signal,commit),signal);
      if(target===undefined)return {status:'refused'};
      if(typeof target==='string')return id(target)?{status:'accepted',sessionId:target}:{status:'failed'};
      const owned=copySessionCustomValue(target,8*1024*1024) as {sessionId:string;text:string};
      return (action.kind==='forkBefore'||action.kind==='fork')&&id(owned.sessionId)&&typeof owned.text==='string'&&Buffer.byteLength(owned.text)<=4*1024*1024&&Object.keys(owned).every(key=>['sessionId','text'].includes(key))
        ? Object.freeze({status:'accepted',sessionId:owned.sessionId,text:owned.text}):{status:'failed'};
    } catch { return { status: signal.aborted ? 'cancelled' : 'failed' }; }
    finally { scopeSignal?.removeEventListener('abort',withdraw); }
  } });
}
export function bindExtensionHostSession(host: ExtensionHostSession, scope: ExtensionHostScope, lifetime: AbortSignal, parent: ExtensionHostScope): ExtensionHostSession {
  const captured = Object.freeze({ ...scope });
  const same = host.scope.sessionId === scope.sessionId && host.scope.cwd === scope.cwd && parent.sessionId === scope.sessionId && parent.cwd === scope.cwd;
  const wait=host.waitForIdle;
  return Object.freeze({ scope: captured, ...(wait?{waitForIdle:(options?:ExtensionHostActionOptions):Promise<ExtensionHostSessionResult>=>lifetime.aborted
    ? Promise.resolve({status:'cancelled'}) : !same ? Promise.resolve({status:'refused'})
    : wait({signal:options?.signal?AbortSignal.any([lifetime,options.signal]):lifetime})}:{}), apply: (action: ExtensionHostSessionAction, options?: ExtensionHostActionOptions) => lifetime.aborted
    ? Promise.resolve({ status: 'cancelled' as const }) : !same ? Promise.resolve({ status: 'refused' as const })
    : host.apply(action,{ signal: options?.signal ? AbortSignal.any([lifetime,options.signal]) : lifetime }) });
}
