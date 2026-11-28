import path from 'node:path';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import type { ExtensionHostScope } from './host-control.js';
export interface ExtensionMarkdownEvent extends ExtensionHostScope { readonly text:string; readonly kind:'assistant'|'tool'; readonly name?:string; readonly signal:AbortSignal }
export type ExtensionMarkdownRenderer=(event:Readonly<ExtensionMarkdownEvent>)=>string|undefined|Promise<string|undefined>;
export interface ExtensionMarkdownHost {scope:ExtensionHostScope;signal:AbortSignal;kind?:'assistant'|'tool';name?:string;authorize():boolean|Promise<boolean>}
export interface ExtensionCustomMessageEvent extends ExtensionHostScope { readonly text:string; readonly type:string; readonly signal:AbortSignal }
export type ExtensionCustomMessageRenderer=(event:Readonly<ExtensionCustomMessageEvent>)=>ReturnType<ExtensionMarkdownRenderer>;
export type ExtensionToolDisplayStage='call'|'progress'|'result';
export interface ExtensionToolDisplayEvent extends ExtensionHostScope {readonly name:string;readonly stage:ExtensionToolDisplayStage;readonly callId:string;readonly text:string;readonly signal:AbortSignal}
export type ExtensionToolRenderer=(event:Readonly<ExtensionToolDisplayEvent>)=>ReturnType<ExtensionMarkdownRenderer>;
const validCallId=(id:unknown):id is string=>typeof id==='string'&&!!id&&id.length<=256&&!/[\x00-\x1f\x7f-\x9f]/.test(id);
const validStage=(stage:unknown)=>stage==='call'||stage==='progress'||stage==='result';
type DisplayHandler=(event:Readonly<ExtensionMarkdownEvent>,callId?:string)=>ReturnType<ExtensionMarkdownRenderer>;
const validType=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z][a-zA-Z0-9:_.-]{0,127}$/.test(value);
export interface ExtensionMarkdownDisplay {readonly text:string;readonly revision:number}
const validText=(value:unknown):value is string=>typeof value==='string'&&Buffer.byteLength(value)<=1024*1024&&!/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(value);
/** Active display admission only. Reads of revision never run package callbacks. */
export class ExtensionMarkdownRenderers {
 private revision=0;
 private epoch=new AbortController();
 private readonly listeners=new Set<()=>void>();
 onChange(listener:()=>void):()=>void{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
 private changed():void{this.revision++;this.epoch.abort();this.epoch=new AbortController();for(const listener of this.listeners){try{listener();}catch{/* Host display failure cannot retain an owner's revision. */}}}
 private readonly entries=new Map<symbol,{handler:DisplayHandler;signal:AbortSignal;type?:string}>();
 getRevision():number{return this.revision;}
 hasTool(name:string,stage:ExtensionToolDisplayStage):boolean{return validType(name)&&validStage(stage)&&[...this.entries.values()].some(entry=>entry.type===`tool/${stage}/${name}`);}
 registerTool(name:string,stage:ExtensionToolDisplayStage,renderer:ExtensionToolRenderer,owner:AbortSignal):()=>void{
  if(!validType(name)||!validStage(stage)||typeof renderer!=='function')throw Error('Invalid tool renderer registration.');
  return this.add(({sessionId,cwd,text,signal},callId)=>renderer(Object.freeze({sessionId,cwd,text,signal,name,stage,callId:callId!})),owner,`tool/${stage}/${name}`);
 }
 registerMessage(type:string,handler:ExtensionCustomMessageRenderer,owner:AbortSignal):()=>void{
  if(!validType(type)||typeof handler!=='function')throw Error('Invalid custom message renderer registration.');
  return this.add(({sessionId,cwd,text,signal})=>handler(Object.freeze({sessionId,cwd,text,signal,type})),owner,type);
 }
 register(handler:ExtensionMarkdownRenderer,owner:AbortSignal):()=>void{return this.add(handler,owner);}
 private add(handler:DisplayHandler,owner:AbortSignal,type?:string):()=>void{
  if(typeof handler!=='function'||owner.aborted||this.entries.size>=64)throw Error('Invalid Markdown renderer registration.');
  const id=Symbol(),registration=new AbortController(),signal=AbortSignal.any([owner,registration.signal]);
  const dispose=()=>{registration.abort();owner.removeEventListener('abort',dispose);if(this.entries.delete(id))this.changed();};
  this.entries.set(id,{handler,signal,type});this.changed();owner.addEventListener('abort',dispose,{once:true});if(owner.aborted)dispose();return dispose;
 }
 async renderTool(name:string,stage:ExtensionToolDisplayStage,callId:string,text:string,host:Omit<ExtensionMarkdownHost,'kind'|'name'>):Promise<ExtensionMarkdownDisplay|undefined>{
  if(!validType(name)||!validStage(stage)||!validCallId(callId))return undefined;
  return this.fold(text,host,`tool/${stage}/${name}`,callId);
 }
 renderResult(name:string,callId:string,text:string,host:Omit<ExtensionMarkdownHost,'kind'|'name'>,redact:(text:string)=>string):Promise<ExtensionMarkdownDisplay|undefined>{
  const exact=validType(name)&&validCallId(callId)?`tool/result/${name}`:undefined;
  return this.fold(text,{...host,kind:'tool',name},exact,callId,redact);
 }
 async renderMessage(type:string,text:string,host:Omit<ExtensionMarkdownHost,'kind'|'name'>):Promise<ExtensionMarkdownDisplay|undefined>{
  return validType(type)?this.fold(text,host,type):undefined;
 }
 render(text:string,host:ExtensionMarkdownHost):Promise<ExtensionMarkdownDisplay|undefined>{return this.fold(text,host);}
 private async fold(text:string,host:ExtensionMarkdownHost,type?:string,callId?:string,resultRedactor?:(text:string)=>string):Promise<ExtensionMarkdownDisplay|undefined>{
  const all=[...this.entries.values()],entries=all.filter(entry=>entry.type===type);
  // Capture both groups at once. An exact-stage failure withdraws the *whole* pending result.
  if(resultRedactor && type!==undefined)entries.unshift(...all.filter(entry=>entry.type===undefined));
  const revision=this.revision,scope=Object.freeze({sessionId:host.scope.sessionId,cwd:host.scope.cwd}),signal=AbortSignal.any([host.signal,this.epoch.signal]),authorize=host.authorize,kind=host.kind??'assistant',name=host.name;
  if(!entries.length)return undefined;
  if(!['assistant','tool'].includes(kind)||name!==undefined&&(kind!=='tool'||typeof name!=='string'||name.length>256||/[\x00-\x1f\x7f-\x9f]/.test(name)))return undefined;
  if(signal.aborted||!validText(text)||typeof scope.sessionId!=='string'||!scope.sessionId||scope.sessionId.length>256||/[\x00-\x1f\x7f-\x9f]/.test(scope.sessionId)||typeof scope.cwd!=='string'||!path.isAbsolute(scope.cwd)||scope.cwd.length>4096||scope.cwd.includes('\0'))return undefined;
  try{
   const live=()=>!signal.aborted&&revision===this.revision&&entries.every(entry=>!entry.signal.aborted);
   if(!live()||await awaitAgentAdmission(authorize,signal)!==true||!live())return undefined;
   for(const entry of entries){
    if(await awaitAgentAdmission(authorize,signal)!==true||!live())return undefined;
    const lifetime=AbortSignal.any([signal,entry.signal]),operation=new AbortController(),caller=AbortSignal.any([lifetime,operation.signal]);
    try{
     const handler=entry.handler;
     if(resultRedactor && entry.type!==undefined){text=resultRedactor(text);if(!validText(text))return undefined;}
     const replacement=await awaitAgentAdmission(()=>handler(Object.freeze({...scope,text,kind,...(name!==undefined?{name}:{}),signal:caller}),callId),caller);
     if(!live())return undefined;
     if(replacement!==undefined){if(!validText(replacement))return undefined;text=replacement;}
    }finally{operation.abort();}
   }
   if(await awaitAgentAdmission(authorize,signal)!==true||!live())return undefined;
   return Object.freeze({text,revision});
  }catch{return undefined;}
 }
}
