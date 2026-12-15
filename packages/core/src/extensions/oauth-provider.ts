import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import { normalizePublishedModels } from '../providers/provider-model-metadata.js';
import type { PublishedModelMetadata } from '../providers/published-models.js';
import type { ProviderOAuthCredential } from '../providers/credentials.js';
import type { ExtensionHostScope } from './host-control.js';
export interface ExtensionOAuthLoginContext { readonly signal:AbortSignal; prompt(message:string):Promise<string|undefined>; notify(message:string):Promise<void> }
/** Node-only generic OAuth. Registration never logs in, reads accounts or persists credentials. */
export interface ExtensionOAuthProvider {name:string;login(context:ExtensionOAuthLoginContext):Promise<ProviderOAuthCredential>;refreshToken(credential:Readonly<ProviderOAuthCredential>,signal:AbortSignal):Promise<ProviderOAuthCredential>;getApiKey(credential:Readonly<ProviderOAuthCredential>):string|Promise<string>;
  modifyModels?(models:PublishedModelMetadata[],credential:Readonly<ProviderOAuthCredential>,signal:AbortSignal):readonly PublishedModelMetadata[]|Promise<readonly PublishedModelMetadata[]>;
}
/** Explicit native composition: capture caller/session/root before awaits, recheck trust, enroll secrets. */
export interface ExtensionOAuthHost {scope:ExtensionHostScope;signal:AbortSignal;authorize(scope:ExtensionHostScope,signal:AbortSignal):boolean|Promise<boolean>;enroll(secret:string):void;prompt?(message:string,signal:AbortSignal):Promise<string|undefined>;notify?(message:string,signal:AbortSignal):void|Promise<void>}
export interface ExtensionOAuthSession {readonly scope:ExtensionHostScope;readonly signal:AbortSignal;login():Promise<ProviderOAuthCredential>;refreshToken(credential:ProviderOAuthCredential):Promise<ProviderOAuthCredential>;getApiKey(credential:ProviderOAuthCredential):Promise<string>;
  projectModels?(models:readonly PublishedModelMetadata[],credential:ProviderOAuthCredential):Promise<PublishedModelMetadata[]>;
}
export interface ExtensionOAuthProviderHandle {dispose():void;createSession(host:ExtensionOAuthHost):ExtensionOAuthSession}
const uiText=(value:unknown):value is string=>typeof value==='string'&&!!value&&Buffer.byteLength(value)<=16384&&!/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(value);
const text=(value:unknown,max=65536):value is string=>typeof value==='string'&&!!value&&Buffer.byteLength(value)<=max&&!/[\x00-\x1f\x7f-\x9f]/.test(value);
function ownCredential(value:ProviderOAuthCredential):ProviderOAuthCredential{
 const data=copySessionCustomValue(value,256*1024) as ProviderOAuthCredential;
 if(!data||data.version!==1||data.type!=='oauth'||!text(data.accessToken)||data.refreshToken!==undefined&&!text(data.refreshToken)||data.tokenType!==undefined&&(typeof data.tokenType!=='string'||!/^[A-Za-z][A-Za-z0-9._-]{0,31}$/.test(data.tokenType))||data.expiresAt!==undefined&&(!Number.isSafeInteger(data.expiresAt)||data.expiresAt<0)||Object.keys(data).some(key=>!['version','type','accessToken','refreshToken','expiresAt','tokenType'].includes(key)))throw Error('Invalid OAuth credential.');
 return Object.freeze(data);
}
function ownModels(value:readonly PublishedModelMetadata[]):PublishedModelMetadata[]{
 const copy=copySessionCustomValue(value,4*1024*1024);
 if(!Array.isArray(copy)||copy.length>500)throw Error('Invalid OAuth models.');
 const normalized=normalizePublishedModels(copy);
 if(normalized.length!==copy.length)throw Error('Invalid OAuth models.');
 return normalized;
}
export class ExtensionOAuthProviders {
 private readonly entries=new Map<string,{name:string;owner:string;generation:string;createSession:ExtensionOAuthProviderHandle['createSession']}>();
 /** Serializable selection identity, not authorization or an account descriptor. */
 loginChoices(){return [...this.entries].map(([id,entry])=>({id,name:entry.name,extensionId:entry.owner,generation:entry.generation}));}
 captureLogin(id:string,generation:string,host:ExtensionOAuthHost){
  const entry=this.entries.get(id);if(!entry || entry.generation!==generation)return;
  const {login,signal}=entry.createSession(host);return Object.freeze({login,signal});
 }
 /** Explicit host composition before showing a chooser. Selection never resolves a name again. */
 captureLogins(host:ExtensionOAuthHost){
  return Object.freeze(Array.from([...this.entries],([id,entry])=>{
   const {login,signal}=entry.createSession(host);
   return Object.freeze({id,name:entry.name,extensionId:entry.owner,signal,login});
  }));
 }
 descriptors():Array<{id:string;name:string;extensionId:string}>{return [...this.entries].map(([id,entry])=>({id,name:entry.name,extensionId:entry.owner}));}
 register(id:string,definition:ExtensionOAuthProvider,owner:string,lifetime:AbortSignal):ExtensionOAuthProviderHandle{
  const available=()=>!this.entries.has(id)&&this.entries.size<64&&!lifetime.aborted;
  if(typeof id!=='string'||!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)||!available())throw Error('Invalid OAuth registration.');
  const {name,login,refreshToken,getApiKey,modifyModels}=definition;
  // Reading an active definition can run a getter that registers a peer or unloads this owner.
  if(!available()||!text(name,512)||modifyModels!==undefined&&typeof modifyModels!=='function'||![login,refreshToken,getApiKey].every(fn=>typeof fn==='function'))throw Error('Invalid OAuth registration.');
  const registration=new AbortController(),signal=AbortSignal.any([lifetime,registration.signal]);
  const createSession=(host:ExtensionOAuthHost):ExtensionOAuthSession=>{
   const scope=Object.freeze({sessionId:host.scope.sessionId,cwd:host.scope.cwd}),caller=AbortSignal.any([signal,host.signal]),authorize=host.authorize,enroll=host.enroll,prompt=host.prompt,notify=host.notify;
   if(!text(scope.sessionId,256)||['.','..'].includes(scope.sessionId)||scope.sessionId.includes('/')||scope.sessionId.includes('\\')||typeof scope.cwd!=='string'||scope.cwd.length>4096||!path.isAbsolute(scope.cwd)||scope.cwd.includes('\0')||path.resolve(scope.cwd)!==scope.cwd||typeof authorize!=='function'||typeof enroll!=='function')throw Error('Invalid OAuth host.');
   const live=()=>!caller.aborted&&this.entries.get(id)===entry;
   const authorized=async(operation:AbortSignal)=>{if(!live()||operation.aborted||await awaitAgentAdmission(()=>authorize(scope,operation),operation)!==true||!live()||operation.aborted)throw Error('OAuth unavailable.');};
   const invoke=async<T>(work:(operation:AbortSignal)=>Promise<T>,parent?:AbortSignal):Promise<T>=>{
    const operation=new AbortController(),current=AbortSignal.any([caller,operation.signal,...(parent?[parent]:[])]);
    try{await authorized(current);const result=await awaitAgentAdmission(()=>work(current),current);await authorized(current);return result;}catch{throw Error('Extension OAuth operation failed.');}finally{operation.abort();}
   };
   const credential=(value:ProviderOAuthCredential)=>{const owned=ownCredential(value);enroll(owned.accessToken);if(owned.refreshToken)enroll(owned.refreshToken);return owned;};
   return Object.freeze({scope,signal:caller,
    ...(modifyModels?{projectModels:async(models:readonly PublishedModelMetadata[],value:ProviderOAuthCredential)=>{
      let rows:PublishedModelMetadata[],account:ProviderOAuthCredential;
      try{rows=ownModels(models);account=ownCredential(value);}catch{throw Error('Extension OAuth operation failed.');}
      return invoke(async operation=>{credential(account);operation.throwIfAborted();return ownModels(await modifyModels(rows,account,operation));});
    }}:{}),
    login:()=>invoke(async operation=>credential(await login(Object.freeze({signal:operation,prompt:(message:string)=>invoke(async ui=>{if(!uiText(message)||!prompt)throw Error('OAuth prompt unavailable.');const result=await prompt(message,ui);if(result!==undefined&&result!==''&&!text(result,65536))throw Error('Invalid OAuth input.');if(result)enroll(result);return result;},operation),notify:(message:string)=>invoke(async ui=>{if(!uiText(message)||!notify)throw Error('OAuth notice unavailable.');await notify(message,ui);},operation)})))),
    refreshToken:(value:ProviderOAuthCredential)=>{let owned:ProviderOAuthCredential;try{owned=ownCredential(value);}catch{return Promise.reject(Error('Extension OAuth operation failed.'));}return invoke(async operation=>{credential(owned);operation.throwIfAborted();return credential(await refreshToken(owned,operation));});},
    getApiKey:(value:ProviderOAuthCredential)=>{let owned:ProviderOAuthCredential;try{owned=ownCredential(value);}catch{return Promise.reject(Error('Extension OAuth operation failed.'));}return invoke(async operation=>{credential(owned);operation.throwIfAborted();const key=await getApiKey(owned);if(!text(key))throw Error('Invalid OAuth key.');enroll(key);return key;});},
   });
  };
  const entry={name,owner,generation:randomUUID(),createSession};this.entries.set(id,entry);
  const dispose=()=>{registration.abort();lifetime.removeEventListener('abort',dispose);if(this.entries.get(id)===entry)this.entries.delete(id);};lifetime.addEventListener('abort',dispose,{once:true});if(lifetime.aborted)dispose();
  return Object.freeze({dispose,createSession});
 }
}
