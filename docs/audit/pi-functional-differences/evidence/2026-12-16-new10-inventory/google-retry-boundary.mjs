import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readFileSync } from 'node:fs';
import { ExtensionRegistry, GeminiProvider, VertexGeminiProvider, OpenCodeProvider, OpenCodeGoProvider, streamProviderTurn } from '/app/packages/core/dist/index.js';
const user={role:'user',content:'probe',timestamp:0}, model='gemini-4-argon';
const events = { blocked:{ promptFeedback:{blockReason:'SAFETY', blockReasonMessage:'sensitive-prose',safetyRatings:[{category:'HARM_CATEGORY_HARASSMENT', probability:'HIGH'}]} },
  incomplete:{candidates:[{index:0,content:{role:'model',parts:[]}}]} };
for(const finishReason of ['MISSING_THOUGHT_SIGNATURE','MALFORMED_RESPONSE','ESCALATION','PUP_LIMITED_DISABLED','MODEL_ARMOR','STOP']) {
  events[finishReason]={candidates:[{index:0,finishReason,content:{role:'model',parts:finishReason==='STOP'?[{text:'success'}]:[]}}]};
}
const approved=process.argv.includes('--approved');
const flows=[];
for (const [scope,Adapter] of [['google',GeminiProvider],['google-vertex',VertexGeminiProvider],['opencode',OpenCodeProvider],['opencode-go',OpenCodeGoProvider]]) {
  const name=scope==='google-vertex'?'vertex':scope, apiKey=`synthetic-${name}-only`;
  const provider=new Adapter({type:name,apiKey,...(name==='google'?{}:{vertexAuthMode:'api-key'})});
  const registry=new ExtensionRegistry();
  const outcomes = {};
  for(const [kind,event] of Object.entries(events)) {
    const test=outcomes[kind]=[];
    for (const dir of ['/old','/reference','native']) {
      let calls=0,error;
      globalThis.fetch=async (target,init)=>{
        const headers=new Headers(init?.headers??target.headers);
        assert.equal(headers.get('x-goog-api-key'),apiKey); assert(!headers.has('authorization'));
        assert(String(target.url??target).includes(model));
        calls++;
        return new Response(`data: ${JSON.stringify(calls===1?event:events.STOP)}\n\n`,{headers:{'content-type':'text/event-stream'}});
      };
      const controller=new AbortController(), signal=controller.signal;
      if(dir==='native') {
        try {
          const result=await streamProviderTurn({provider,providerName:name,model,messages:[{...user,id:'u',timestamp:new Date(0)}],
            tools:[],extensionRegistry:registry,maxTokens:64,maxRetries:1,retryDelayMs:1,retrySignal:signal,onRetryStart:info=>{error=info.error.message;}});
          assert.equal(result.content,'success');
        } catch(e) { if(e.code==='ERR_ASSERTION') throw e; error=e.message; }
      } else {
        const profile=Object.values(JSON.parse(readFileSync(`/catalogues/${dir==='/old'?'old':'new'}/${scope}.json`))).flatMap(Object.values).find(r=>r.id===model);
        const base=`${dir}/node_modules/@earendil-works/pi-ai/dist`;
        const {streamSimple}=await import(`${base}/api/${profile.api}.js`);
        const {retryAssistantCall}=await import(`${base}/utils/retry.js`);
        await retryAssistantCall(async()=>{
          const answer=await streamSimple(profile,{messages:[user]},{apiKey,maxTokens:64,maxRetries:0,fetch:globalThis.fetch}).result();
          if(calls===1) error=answer.errorMessage;
          return answer;
        },{enabled:true,maxRetries:1,baseDelayMs:1},signal);
      }
      test.push([calls,error,getEventListeners(signal,'abort').length]);
    }
    const direct = !scope.startsWith('opencode');
    const prefix = scope==='google-vertex'?'Google Vertex':'Google';
    const invalid = direct ? 'Invalid Google response.' : `OpenCode${scope==='opencode-go'?' Go':''} chat request failed.`;
    const stopped = `Provider stopped with: ${kind}`;
    const oldIncomplete = `${prefix} stream ended without a finish reason`;
    const expected = kind==='STOP' ? Array(3).fill([1,undefined,0])
      : kind==='blocked' ? [[2,oldIncomplete,1],
        [1,`${prefix} prompt blocked: SAFETY. sensitive-prose. Safety rating: HARM_CATEGORY_HARASSMENT (HIGH)`,0],
        [1,approved?'Google prompt blocked: SAFETY. Safety rating: HARM_CATEGORY_HARASSMENT (HIGH)':'Google prompt blocked: SAFETY.',0]]
      : kind==='incomplete' ? [[2,oldIncomplete,1],[2,`${oldIncomplete} after receiving 1 chunk`,0],[2,invalid,0]]
      : [[1,`Unhandled stop reason: ${kind}`,0],[kind==='MALFORMED_RESPONSE'?2:1,stopped,0],
        kind==='MODEL_ARMOR' ? [1,'Google response blocked: MODEL_ARMOR.',0]
          : approved&&kind!=='MALFORMED_RESPONSE' ? [1,stopped,0] : [2,kind==='MALFORMED_RESPONSE'&&direct?stopped:invalid,0]];
    console.log(scope,kind,JSON.stringify(test));
    assert.deepEqual(test,expected,`${scope}/${kind}`);
  }
  await registry.shutdown(); flows.push(outcomes);
}
const triples=flows.flatMap(Object.values), requests=triples.flat().reduce((n,[count])=>n+count,0);
assert.equal(triples.length,32);assert.equal(requests,approved?120:132);
console.log({triples:triples.length,requests});
