import path from 'node:path';
import { types } from 'node:util';
import type { AgentToolExposure, RegisteredAgentTool } from '../tools/tool-selection.js';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import type { ThinkingLevel } from '../providers/index.js';
import type { ExtensionHostScope, ExtensionHostActionOptions, ExtensionHostActionResult } from './host-control.js';

export type ExtensionHostSelectionChange =
  | {kind:'model'; provider:string; model:string}
  | {kind:'thinking'; level:ThinkingLevel}
  | {kind:'tools'; names:readonly string[]};
export interface ExtensionHostToolMetadata {
  readonly name: string;
  readonly description: string;
  readonly exposure: Exclude<AgentToolExposure, 'hidden'>;
  readonly extensionId: string;
  readonly parameters?: Readonly<Record<string, unknown>>;
}
export interface ExtensionHostSelectionState {
  readonly provider:string;
  readonly model?:string;
  readonly thinking:ThinkingLevel;
  readonly activeTools:readonly string[];
  readonly availableTools:readonly string[];
  /** Passive metadata for already-admitted declarations; bounded independently of the name list. */
  readonly toolMetadata?: readonly ExtensionHostToolMetadata[];
}
export type ExtensionHostSelectionReadResult =
  | {readonly status:'accepted'; readonly state:ExtensionHostSelectionState}
  | {readonly status:'refused'|'cancelled'|'failed'};
export interface ExtensionHostSelection {
  readonly scope:ExtensionHostScope;
  read(options?:ExtensionHostActionOptions):Promise<ExtensionHostSelectionReadResult>;
  apply(change:ExtensionHostSelectionChange,options?:ExtensionHostActionOptions):Promise<ExtensionHostActionResult>;
}
export interface ExtensionHostSelectionOptions {
  scope:ExtensionHostScope;
  signal:AbortSignal;
  authorize(scope:ExtensionHostScope,signal:AbortSignal):boolean|Promise<boolean>;
  /** Passive current-host state only: no discovery, authentication or package execution. */
  read(scope:ExtensionHostScope,signal:AbortSignal):ExtensionHostSelectionState|undefined|Promise<ExtensionHostSelectionState|undefined>;
  /** Host rechecks current scope/state at publication; no credential/default writes. */
  apply(change:ExtensionHostSelectionChange,scope:ExtensionHostScope,signal:AbortSignal):boolean|Promise<boolean>;
}
const levels=['off','minimal','low','medium','high','xhigh','max'];
const text=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&!/[\x00-\x1f\x7f-\x9f]/.test(value);
function names(value:unknown):value is string[]{return Array.isArray(value)&&value.length<=1000&&value.every(text);}
function changeCopy(value:ExtensionHostSelectionChange):ExtensionHostSelectionChange {
  const data=copySessionCustomValue(value,64*1024) as ExtensionHostSelectionChange;
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid selection');
  const keys=data.kind==='model'?['kind','provider','model']:data.kind==='thinking'?['kind','level']:['kind','names'];
  if(Object.keys(data).some(key=>!keys.includes(key))||!(data.kind==='model'&&text(data.provider)&&text(data.model)
    ||data.kind==='thinking'&&levels.includes(data.level)||data.kind==='tools'&&names(data.names)))throw Error('Invalid selection');
  return Object.freeze(data.kind==='tools'?{...data,names:Object.freeze([...data.names])}:{...data});
}
const metadataLimit = 256 * 1024;
const exposures = ['direct','model-only','codemode','deferred'];
/** Project only inert metadata. A malformed, oversized or unavailable declaration does not widen admission. */
export function readExtensionToolMetadata(tools: readonly RegisteredAgentTool[], available: readonly string[],
  redact?: (value: ExtensionHostToolMetadata) => ExtensionHostToolMetadata): ExtensionHostToolMetadata[] {
  const remaining = new Set(available), rows: ExtensionHostToolMetadata[] = [];
  let bytes = 0;
  for (const tool of tools) {
    if (!tool || types.isProxy(tool)) continue;
    const own = (key: keyof RegisteredAgentTool): unknown => Object.getOwnPropertyDescriptor(tool,key)?.value;
    const exposureProperty = Object.getOwnPropertyDescriptor(tool,'exposure');
    if (exposureProperty && !('value' in exposureProperty)) continue;
    const name = own('name'), description = own('description'), extensionId = own('extensionId'), exposure = exposureProperty?.value ?? 'direct';
    if (!text(name) || !remaining.has(name) || typeof description !== 'string' || !text(extensionId)
      || typeof exposure !== 'string' || !exposures.includes(exposure)
      || Buffer.byteLength(description) > 16_384) continue;
    const schema = Object.getOwnPropertyDescriptor(tool, 'parameters');
    if (schema && !('value' in schema)) continue;
    try {
      const parameters = copySessionCustomValue(schema?.value, 32_768, true);
      if (parameters !== undefined && (!parameters || typeof parameters !== 'object' || Array.isArray(parameters))) continue;
      const item: ExtensionHostToolMetadata = { name, description, extensionId, exposure: exposure as ExtensionHostToolMetadata['exposure'],
        ...(parameters === undefined ? {} : {parameters:parameters as Record<string,unknown>}) };
      const row = redact?.(item) ?? item;
      if (row.name !== name) continue;
      const size = Buffer.byteLength(JSON.stringify(row)) + 16;
      if (bytes + size > metadataLimit) continue;
      bytes += size;
      remaining.delete(name);
      rows.push(row);
    } catch { /* Do not run schema accessors or expose an invalid declaration. */ }
  }
  return rows;
}
function freezeData<T>(value:T):T {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) freezeData(child); Object.freeze(value); }
  return value;
}
function stateCopy(value:ExtensionHostSelectionState):ExtensionHostSelectionState {
  if (types.isProxy(value)) throw Error('Invalid selection state');
  const metadata = Object.getOwnPropertyDescriptor(value,'toolMetadata');
  if (metadata && !('value' in metadata)) throw Error('Invalid selection state');
  const data=copySessionCustomValue(value,metadata ? 384 * 1024 : 64 * 1024,true) as ExtensionHostSelectionState;
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(key=>!['provider','model','thinking','activeTools','availableTools','toolMetadata'].includes(key))
    ||!text(data.provider)||data.model!==undefined&&!text(data.model)||!levels.includes(data.thinking)||!names(data.activeTools)||!names(data.availableTools))throw Error('Invalid selection state');
  if (data.toolMetadata !== undefined) {
    const available = new Set(data.availableTools);
    if (!Array.isArray(data.toolMetadata) || data.toolMetadata.some(row => !row || typeof row !== 'object'
      || Object.keys(row).some(key => !['name','description','exposure','extensionId','parameters'].includes(key))
      || !available.delete(row.name) || typeof row.description !== 'string' || !text(row.extensionId) || !exposures.includes(row.exposure)
      || row.parameters !== undefined && (!row.parameters || typeof row.parameters !== 'object' || Array.isArray(row.parameters)))) throw Error('Invalid tool metadata');
  }
  return freezeData(data);
}
export function createExtensionHostSelection(options:ExtensionHostSelectionOptions):ExtensionHostSelection {
  const scope=Object.freeze({sessionId:options.scope.sessionId,cwd:options.scope.cwd});
  if(!text(scope.sessionId)||typeof scope.cwd!=='string'||!path.isAbsolute(scope.cwd)||scope.cwd.length>4096||scope.cwd.includes('\0'))throw Error('Invalid host scope.');
  const lifetime=options.signal,authorize=options.authorize,read=options.read,apply=options.apply;
  const signal=(options?:ExtensionHostActionOptions)=>options?.signal?AbortSignal.any([lifetime,options.signal]):lifetime;
  return Object.freeze({scope,
    async read(options?:ExtensionHostActionOptions):Promise<ExtensionHostSelectionReadResult>{
      const active=signal(options);if(active.aborted)return{status:'cancelled'};
      try{
        if(await awaitAgentAdmission(()=>authorize(scope,active),active)!==true)return{status:'refused'};
        const state=await awaitAgentAdmission(()=>read(scope,active),active);
        return state?{status:'accepted',state:stateCopy(state)}:{status:'refused'};
      }catch{return{status:active.aborted?'cancelled':'failed'};}
    },
    async apply(value:ExtensionHostSelectionChange,options?:ExtensionHostActionOptions):Promise<ExtensionHostActionResult>{
      const active=signal(options);if(active.aborted)return{status:'cancelled'};
      let copied:ExtensionHostSelectionChange;try{copied=changeCopy(value);}catch{return{status:'refused'};}
      try{
        if(await awaitAgentAdmission(()=>authorize(scope,active),active)!==true)return{status:'refused'};
        const accepted=await awaitAgentAdmission(()=>apply(copied,scope,active),active);
        return{status:accepted===true?'accepted':'refused'};
      }catch{return{status:active.aborted?'cancelled':'failed'};}
    },
  });
}
/** Registry-only binding; a borrowed selection cannot acquire another scope or outlive its caller. */
export function bindExtensionHostSelection(host:ExtensionHostSelection,scope:ExtensionHostScope,lifetime:AbortSignal,parent:ExtensionHostScope):ExtensionHostSelection {
  const captured=Object.freeze({...scope}),same=host.scope.sessionId===scope.sessionId&&host.scope.cwd===scope.cwd
    &&parent.sessionId===scope.sessionId&&parent.cwd===scope.cwd;
  const signal=(options?:ExtensionHostActionOptions)=>options?.signal?AbortSignal.any([lifetime,options.signal]):lifetime;
  return Object.freeze({scope:captured,
    read:(options?:ExtensionHostActionOptions)=>lifetime.aborted?Promise.resolve({status:'cancelled' as const}):!same?Promise.resolve({status:'refused' as const}):host.read({signal:signal(options)}),
    apply:(change:ExtensionHostSelectionChange,options?:ExtensionHostActionOptions)=>lifetime.aborted?Promise.resolve({status:'cancelled' as const}):!same?Promise.resolve({status:'refused' as const}):host.apply(change,{signal:signal(options)}),
  });
}
