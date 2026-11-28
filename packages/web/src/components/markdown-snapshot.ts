import type { AgentStateSnapshot } from '@ai-harness/core';
/** Only inert canonical state is admitted. Events merely trigger a new scoped read. */
export function readMarkdownSnapshot(value:AgentStateSnapshot['markdown'],cwd:string|undefined):{revision:string;items:ReadonlyMap<string,string>;calls:ReadonlyMap<string,{text:string;sequence?:number}>}|undefined{
 if(!value||typeof cwd!=='string'||!cwd||value.cwd!==cwd||typeof value.revision!=='string'||value.revision.length>128||!value.revision||!Array.isArray(value.items)||value.items.length>256)return undefined;
 const items=new Map<string,string>(),calls=new Map<string,{text:string;sequence?:number}>();let bytes=0;
 for(const item of value.items){
  if(!item||typeof item.messageId!=='string'||!item.messageId||item.messageId.length>256||/[\x00-\x1f\x7f]/.test(item.messageId)||typeof item.text!=='string'||item.text.length>512*1024||/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(item.text)||items.has(item.messageId))return undefined;
  bytes+=new TextEncoder().encode(JSON.stringify({messageId:item.messageId,text:item.text})).byteLength;if(bytes>512*1024)return undefined;items.set(item.messageId,item.text);
 }
 if(value.calls!==undefined){
  if(!Array.isArray(value.calls)||value.calls.length>4||value.calls.length+items.size>256)return undefined;
  for(const row of value.calls){
   if(!row||typeof row.presentationId!=='string'||!/^[a-f0-9-]{36}$/.test(row.presentationId)||calls.has(row.presentationId)||typeof row.text!=='string'||row.text.length>512*1024||/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(row.text))return undefined;
   if(row.sequence!==undefined&&(!Number.isSafeInteger(row.sequence)||row.sequence<1))return undefined;
   const display={text:row.text,...(row.sequence!==undefined?{sequence:row.sequence}:{})};
   bytes+=new TextEncoder().encode(JSON.stringify({presentationId:row.presentationId,...display})).byteLength;if(bytes>512*1024)return undefined;calls.set(row.presentationId,display);
  }
 }
 return {revision:value.revision,items,calls};
}
