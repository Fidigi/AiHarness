import path from 'node:path';
import type { ExtensionRegistry, ExtensionRuntimeContext } from './extension-registry.js';
import type { InputMessageBlock } from '../sessions/message-blocks.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { AgentAbortError } from '../agent/agent-errors.js';

export type ExtensionInputSource = 'terminal' | 'print' | 'json' | 'rpc' | 'server' | 'sdk' | 'extension';
export interface ExtensionInputValue {
  readonly content: string;
  readonly blocks?: readonly InputMessageBlock[];
}
export interface ExtensionInputEvent {
  readonly sessionId: string;
  readonly cwd: string;
  readonly source: ExtensionInputSource;
  readonly delivery?: 'steer' | 'followUp';
  readonly input: ExtensionInputValue;
  readonly signal: AbortSignal;
  readonly context: ExtensionRuntimeContext;
}
export type ExtensionInputPatch = {handled:true} | {input:ExtensionInputValue};
export type ExtensionInputResult = {status:'handled'} | {status:'accepted';input:ExtensionInputValue};

/** DTO bound only: adapters must retain ordinary prompt/frame/media admission limits. */
export function copyExtensionInput(value: unknown): ExtensionInputValue {
  const fail = (): never => {throw new Error('Extension input is invalid.');};
  const input = copySessionCustomValue(value,32*1024*1024) as ExtensionInputValue;
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key=>!['content','blocks'].includes(key))
    || typeof input.content !== 'string' || input.content.includes('\0')
    || Buffer.byteLength(input.content)>4*1024*1024) return fail();
  if (input.blocks === undefined) {
    if (!input.content.trim()) return fail();
    return Object.freeze({content:input.content});
  }
  const blocks=input.blocks;
  if (!Array.isArray(blocks) || blocks.length>64) return fail();
  for (const block of blocks) {
    if (!block || typeof block!=='object') return fail();
    if (block.type==='text') {
      if (typeof block.text!=='string' || Object.keys(block).some(key=>!['type','text'].includes(key))) return fail();
    } else if (block.type==='image') {
      if (Object.keys(block).some(key=>!['type','url','mediaType','name','size','width','height'].includes(key))
        || typeof block.mediaType!=='string' || !/^image\/[A-Za-z0-9.+-]{1,100}$/u.test(block.mediaType)
        || typeof block.url!=='string' || !block.url.startsWith('data:'+block.mediaType+';base64,')
        || !/^[A-Za-z0-9+/]*={0,2}$/u.test(block.url.slice(block.url.indexOf(',')+1))) return fail();
      for(const key of ['size','width','height'] as const) if(block[key]!==undefined&&(!Number.isSafeInteger(block[key])||block[key]!<0))return fail();
      if(block.name!==undefined&&(typeof block.name!=='string'||block.name.length>1000))return fail();
    } else return fail();
    Object.freeze(block);
  }
  if (!input.content.trim()&&!blocks.some(block=>block.type==='image'))return fail();
  return Object.freeze({content:input.content,blocks:Object.freeze(blocks)});
}

/** Explicit user-input boundary, never a model run or a passive inventory operation. */
export async function processExtensionInput(registry: ExtensionRegistry, event: ExtensionInputEvent,
  authorize:()=>boolean|Promise<boolean>): Promise<ExtensionInputResult> {
  const admission=registry.captureInputAdmission(event.cwd),signal=AbortSignal.any([event.signal,admission.signal]);
  if (event.context.currentSessionId!==event.sessionId || event.context.cwd!==event.cwd || signal.aborted) throw new AgentAbortError();
  if (!admission.hasHandlers) return {status:'accepted',input:event.input};
  if (!event.sessionId || event.sessionId.length>256 || !path.isAbsolute(event.cwd) || event.cwd.length>4096
    || /[\u0000-\u001f\u007f]/u.test(event.sessionId+event.cwd)
    || !['terminal','print','json','rpc','server','sdk','extension'].includes(event.source)) throw new Error('Extension input scope is invalid.');
  const captured={...event,input:copyExtensionInput(event.input),signal,context:{...event.context}};
  try {
    if (await awaitAgentAdmission(authorize,signal)!==true) throw new AgentAbortError();
    const result=await admission.run(captured);
    if (result.cancelled || await awaitAgentAdmission(authorize,signal)!==true) throw new AgentAbortError();
    return result.inputHandled ? {status:'handled'} : {status:'accepted',input:result.data.input};
  } catch(error) {
    if(signal.aborted||error instanceof AgentAbortError)throw new AgentAbortError();
    throw new Error('Extension input hook failed.');
  }
}
