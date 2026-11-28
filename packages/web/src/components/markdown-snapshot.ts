import type { AgentStateSnapshot } from '@ai-harness/core';
/** Only inert canonical state is admitted. Events merely trigger a new scoped read. */
export function readMarkdownSnapshot(value:AgentStateSnapshot['markdown'],cwd:string|undefined):{revision:string;items:ReadonlyMap<string,string>}|undefined{
 if(!value||typeof cwd!=='string'||!cwd||value.cwd!==cwd||typeof value.revision!=='string'||value.revision.length>128||!value.revision||!Array.isArray(value.items)||value.items.length>256)return undefined;
 const items=new Map<string,string>();let bytes=0;
 for(const item of value.items){
  if(!item||typeof item.messageId!=='string'||!item.messageId||item.messageId.length>256||/[\x00-\x1f\x7f]/.test(item.messageId)||typeof item.text!=='string'||item.text.length>512*1024||/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(item.text)||items.has(item.messageId))return undefined;
  bytes+=new TextEncoder().encode(JSON.stringify({messageId:item.messageId,text:item.text})).byteLength;if(bytes>512*1024)return undefined;items.set(item.messageId,item.text);
 }
 return {revision:value.revision,items};
}
