import path from 'node:path';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import type { ExtensionHostScope, ExtensionHostActionOptions, ExtensionHostActionResult } from './host-control.js';
export interface ExtensionEditorState { readonly text:string; readonly cursor:number; readonly revision:number }
export type ExtensionEditorAction = {kind:'replace'|'insert';text:string;revision:number};
export type ExtensionEditorRead = {readonly status:'accepted';readonly state:ExtensionEditorState}|{readonly status:'refused'|'cancelled'|'failed'};
export interface ExtensionHostEditor {
  readonly scope:ExtensionHostScope;
  read(options?:ExtensionHostActionOptions):Promise<ExtensionEditorRead>;
  apply(action:ExtensionEditorAction,options?:ExtensionHostActionOptions):Promise<ExtensionHostActionResult>;
}
export interface ExtensionHostEditorOptions {
  scope:ExtensionHostScope;signal:AbortSignal;
  authorize(scope:ExtensionHostScope,signal:AbortSignal):boolean|Promise<boolean>;
  read():ExtensionEditorState|undefined;
  /** Synchronous compare-and-edit; never submits text or simulates keys. */
  apply(action:Readonly<ExtensionEditorAction>,signal:AbortSignal):boolean;
}
const integer=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const text=(value:unknown):value is string=>typeof value==='string'&&Buffer.byteLength(value)<=65536&&!/[\x00-\x08\x0b-\x1f\x7f-\x9f]/u.test(value);
export function createExtensionHostEditor(options:ExtensionHostEditorOptions):ExtensionHostEditor {
  const scope=Object.freeze({sessionId:options.scope.sessionId,cwd:options.scope.cwd}),lifetime=options.signal,authorize=options.authorize,read=options.read,apply=options.apply;
  if(typeof scope.sessionId!=='string'||!scope.sessionId||scope.sessionId.length>256||/[\x00-\x1f\x7f]/.test(scope.sessionId)||typeof scope.cwd!=='string'||scope.cwd.length>4096||!path.isAbsolute(scope.cwd)||scope.cwd.includes('\0'))throw Error('Invalid editor scope.');
  const signal=(options?:ExtensionHostActionOptions)=>options?.signal?AbortSignal.any([lifetime,options.signal]):lifetime;
  return Object.freeze({scope,async read(options?:ExtensionHostActionOptions):Promise<ExtensionEditorRead>{
    const caller=signal(options);if(caller.aborted)return{status:'cancelled'};
    try{
      if(await awaitAgentAdmission(()=>authorize(scope,caller),caller)!==true)return{status:'refused'};
      const value=read();if(!value)return{status:'refused'};
      const state=copySessionCustomValue(value,128*1024) as ExtensionEditorState;
      if(!state||Object.keys(state).some(key=>!['text','cursor','revision'].includes(key))||!text(state.text)||!integer(state.cursor)||state.cursor>state.text.length||!integer(state.revision))return{status:'failed'};
      if(await awaitAgentAdmission(()=>authorize(scope,caller),caller)!==true)return{status:'refused'};
      return{status:'accepted',state:Object.freeze({...state})};
    }catch{return{status:caller.aborted?'cancelled':'failed'};}
  },async apply(value:ExtensionEditorAction,options?:ExtensionHostActionOptions):Promise<ExtensionHostActionResult>{
    const caller=signal(options);if(caller.aborted)return{status:'cancelled'};
    let action:ExtensionEditorAction;
    try{action=copySessionCustomValue(value,128*1024) as ExtensionEditorAction;if(!action||Object.keys(action).some(key=>!['kind','text','revision'].includes(key))||!['replace','insert'].includes(action.kind)||!text(action.text)||!integer(action.revision))return{status:'refused'};Object.freeze(action);}catch{return{status:'refused'};}
    try{if(await awaitAgentAdmission(()=>authorize(scope,caller),caller)!==true)return{status:'refused'};
      return{status:!caller.aborted&&apply(action,caller)===true?'accepted':caller.aborted?'cancelled':'refused'};
    }catch{return{status:caller.aborted?'cancelled':'failed'};}
  }});
}
export function bindExtensionHostEditor(host:ExtensionHostEditor,scope:ExtensionHostScope,lifetime:AbortSignal,parent:ExtensionHostScope):ExtensionHostEditor {
  const captured=Object.freeze({...scope}),same=host.scope.sessionId===scope.sessionId&&host.scope.cwd===scope.cwd&&parent.sessionId===scope.sessionId&&parent.cwd===scope.cwd;
  const options=(value?:ExtensionHostActionOptions)=>({signal:value?.signal?AbortSignal.any([lifetime,value.signal]):lifetime});
  return Object.freeze({scope:captured,read:(value?:ExtensionHostActionOptions)=>lifetime.aborted?Promise.resolve({status:'cancelled' as const}):same?host.read(options(value)):Promise.resolve({status:'refused' as const}),apply:(action:ExtensionEditorAction,value?:ExtensionHostActionOptions)=>lifetime.aborted?Promise.resolve({status:'cancelled' as const}):same?host.apply(action,options(value)):Promise.resolve({status:'refused' as const})});
}
