import { apiFetch, boundedSseRecords } from './api-transport';

const route='/api/provider-registry/extension-oauth';
const headers={'Content-Type':'application/json'};
export interface ExtensionOAuthChoice { id:string; name:string; extensionId:string; generation:string }

export async function getExtensionOAuthChoices(sessionId:string,signal:AbortSignal):Promise<ExtensionOAuthChoice[]> {
  const response=await apiFetch(`${route}?sessionId=${encodeURIComponent(sessionId)}`,{signal});
  if(!response.ok)throw Error('OAuth choices unavailable.');
  const rows=await response.json();
  if(!Array.isArray(rows)||rows.length>64||rows.some(row=>!row || typeof row.id!=='string'||typeof row.name!=='string'
    ||typeof row.generation!=='string'))throw Error('Invalid OAuth choices.');
  return rows;
}

export async function* enrollExtensionOAuth(choice:ExtensionOAuthChoice,sessionId:string,signal:AbortSignal){
  const response=await apiFetch(`${route}/${encodeURIComponent(choice.id)}`,{method:'POST',signal,headers,
    body:JSON.stringify({sessionId,generation:choice.generation,confirm:true,interactive:true})});
  if(!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream'))throw Error('OAuth enrollment unavailable.');
  let settled=false;
  for await(const record of boundedSseRecords(response)){
    if(settled)throw Error('Unexpected OAuth frame after settlement.');
    const row=JSON.parse(record.data);
    if(record.event==='result' && row?.id===choice.id && (row.state==='enrolled'||row.state==='failed')){
      settled=true;yield {kind:'result' as const, enrolled:row.state==='enrolled'};continue;
    }
    if(typeof row?.text!=='string' || row.text.length>16384)throw Error('Invalid OAuth frame.');
    if(record.event==='notice')yield {kind:'notice' as const,text:row.text};
    else if(record.event==='prompt' && typeof row.id==='string' && /^[0-9a-f-]{36}$/.test(row.id))yield {kind:'prompt' as const,id:row.id,text:row.text};
    else throw Error('Invalid OAuth frame.');
  }
}

export async function answerExtensionOAuth(id:string,value:string,signal:AbortSignal):Promise<boolean>{
  const reply=await apiFetch(`${route}/prompt/${encodeURIComponent(id)}`,{method:'POST',signal,headers,body:JSON.stringify({value})});
  return reply.status===204;
}
