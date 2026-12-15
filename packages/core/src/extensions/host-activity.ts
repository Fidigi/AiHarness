import path from 'node:path';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import type { ExtensionHostScope, ExtensionHostActionOptions } from './host-control.js';

export interface ExtensionHostActivityState {
  /** Agent work only, including pending prompt admission; not shell/UI/compaction activity. */
  readonly idle:boolean;
  readonly steering:number;
  readonly followUp:number;
  readonly nextTurn:number;
}
export type ExtensionHostActivityResult =
  | {readonly status:'accepted';readonly state:ExtensionHostActivityState}
  | {readonly status:'refused'|'cancelled'|'failed'};
export interface ExtensionHostActivity {
  readonly scope:ExtensionHostScope;
  read(options?:ExtensionHostActionOptions):Promise<ExtensionHostActivityResult>;
}
export interface ExtensionHostActivityOptions {
  scope:ExtensionHostScope;
  signal:AbortSignal;
  authorize(scope:ExtensionHostScope,signal:AbortSignal):boolean|Promise<boolean>;
  /** Cached current host state only: no discovery, preparation, package or model execution. */
  read(scope:ExtensionHostScope,signal:AbortSignal):ExtensionHostActivityState|undefined|Promise<ExtensionHostActivityState|undefined>;
}
function ownState(value:ExtensionHostActivityState):ExtensionHostActivityState {
  const state=copySessionCustomValue(value,1024) as ExtensionHostActivityState;
  if(!state||typeof state!=='object'||Array.isArray(state)||typeof state.idle!=='boolean'
    ||Object.keys(state).some(key=>!['idle','steering','followUp','nextTurn'].includes(key))
    ||![state.steering,state.followUp,state.nextTurn].every(count=>Number.isSafeInteger(count)&&count>=0&&count<=10000))throw Error('Invalid activity state.');
  return Object.freeze({...state});
}
export function createExtensionHostActivity(options:ExtensionHostActivityOptions):ExtensionHostActivity {
  const scope=Object.freeze({sessionId:options.scope.sessionId,cwd:options.scope.cwd});
  if(typeof scope.sessionId!=='string'||!scope.sessionId||scope.sessionId.length>256||/[\x00-\x1f\x7f]/.test(scope.sessionId)
    ||typeof scope.cwd!=='string'||!path.isAbsolute(scope.cwd)||scope.cwd.length>4096||scope.cwd.includes('\0'))throw Error('Invalid host scope.');
  const lifetime=options.signal,authorize=options.authorize,read=options.read;
  return Object.freeze({scope,async read(options?:ExtensionHostActionOptions):Promise<ExtensionHostActivityResult>{
    const signal=options?.signal?AbortSignal.any([lifetime,options.signal]):lifetime;if(signal.aborted)return{status:'cancelled'};
    try{
      if(await awaitAgentAdmission(()=>authorize(scope,signal),signal)!==true)return{status:'refused'};
      const state=await awaitAgentAdmission(()=>read(scope,signal),signal);
      return state?{status:'accepted',state:ownState(state)}:{status:'refused'};
    }catch{return{status:signal.aborted?'cancelled':'failed'};}
  }});
}
/** Registry-only binding; child/parent scope and invocation lifetime remain inseparable. */
export function bindExtensionHostActivity(host:ExtensionHostActivity,scope:ExtensionHostScope,lifetime:AbortSignal,parent:ExtensionHostScope):ExtensionHostActivity {
  const captured=Object.freeze({...scope}),same=host.scope.sessionId===scope.sessionId&&host.scope.cwd===scope.cwd&&parent.sessionId===scope.sessionId&&parent.cwd===scope.cwd;
  return Object.freeze({scope:captured,read:(options?:ExtensionHostActionOptions)=>lifetime.aborted?Promise.resolve({status:'cancelled' as const}):!same?Promise.resolve({status:'refused' as const}):host.read({signal:options?.signal?AbortSignal.any([lifetime,options.signal]):lifetime})});
}
