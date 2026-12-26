// Offline retry decisions on the released AI packages and physical attempts through native OpenRouter chat.
import assert from 'node:assert/strict';
import { ExtensionRegistry, OpenRouterCompletionsProvider, streamProviderTurn } from '/app/packages/core/dist/index.js';
const messages = ['The provider is temporarily unavailable. Retry shortly.',
  'The provider ended the response before it was complete.', 'The connection to the provider was reset. Retry shortly.',
  'The provider reported a failure while generating the response.', 'Provider returned an empty response',
  'Upstream error from Relace: The model stopped before completing the response.',
  'upstream_error: upstream SSE stream failed', 'Your request rate increased too quickly',
  'Waited in queue, reaching this model’s admission ceiling.', 'Repeat the request later.'];
for (const dir of ['/old','/reference']) {
  const { retryAssistantCall } = await import(`${dir}/node_modules/@earendil-works/pi-ai/dist/utils/retry.js`);
  const counts = [];
  for(const errorMessage of [...messages,'provider unavailable']) {
    let attempts=0;
    await retryAssistantCall(async()=>++attempts===1?{stopReason:'error',errorMessage}:{stopReason:'stop'},
      {enabled:true,maxRetries:1,baseDelayMs:0});
    counts.push(attempts);
  }
  console.log(dir,counts);
  assert.deepEqual(counts,[...messages.map(()=>dir==='/old'?1:2),1]);
}
const model='~z-ai/glm-latest', apiKey='synthetic-retry-key';
const provider = new OpenRouterCompletionsProvider({type:'openrouter',model,apiKey});
const frame = data=>`data: ${JSON.stringify(data)}\n\n`;
const text = (content,finish_reason=null)=>frame({id:'answer',model,choices:[{index:0,delta:{content},finish_reason}]});
let total=0;
for(const message of messages) for(const visible of [false,true]) {
  const attempts = [], retries = [], chunks = [];
  globalThis.fetch=async (target,init)=>{
    attempts.push({url:String(target),model:JSON.parse(init.body).model,key:new Headers(init.headers).get('authorization')});
    const body = attempts.length===1 ? (visible?text('visible!'):'')+frame({error:{message}}) : text('success','stop');
    return new Response(body+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
  };
  const pending = streamProviderTurn({provider,providerName:'openrouter',model,messages:[{role:'user',id:'u',timestamp:new Date(0),content:'probe'}],
    tools:[],extensionRegistry:new ExtensionRegistry(),maxTokens:64,maxRetries:1,retryDelayMs:0,
    onRetryStart:async info=>{retries.push(info);},onTextDelta:async chunk=>{chunks.push(chunk);}});
  if (visible) await assert.rejects(pending,{message:'OpenRouter chat request failed.'});
  else assert.equal((await pending).content,'success');
  assert.equal(attempts.length,visible?1:2); assert.equal(retries.length,visible?0:1);
  assert.equal(chunks.join(''),visible?'visible!':'success'); assert(!JSON.stringify(retries).includes(message));
  for(const attempt of attempts) assert.deepEqual(attempt,{url:'https://openrouter.ai/api/v1/chat/completions',model,key:`Bearer ${apiKey}`});
  total+=attempts.length;
}
assert.equal(total,30); console.log('native intercepted attempts',total);
