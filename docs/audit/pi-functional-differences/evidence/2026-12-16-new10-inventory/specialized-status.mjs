// Local status/metadata boundary only. No account or real transport.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TypesafeProvider, OpenRouterImagesProvider, SpecializedModels, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';
import { createConfiguredProviders, getConfiguredSpecializedProviders } from '/app/packages/cli/dist/providers/configured-providers.js';
const approved=process.argv.includes('--approved');
const key='synthetic-key-for-transport-only';
const root='/node_modules/@earendil-works/pi-ai/dist/api/';
const configured=createConfiguredProviders({OPENROUTER_API_KEY:key,DEEPSEEK_API_KEY:'synthetic-deepseek'});
const auxiliary=new SpecializedModels(configured.get('deepseek'),undefined,undefined,()=>getConfiguredSpecializedProviders(configured));
const input=[{type:'text',text:'pixel'}],questions={ approved:{type:'bool',instructions:'Approved?',criteria:{true:'Yes',false:'No'}} };
let active,status,calls=0;
const wire=async(target,init)=>{
  const url=target instanceof Request?target.url:String(target);
  assert(url.endsWith(active.suffix),url);
  assert.equal(new Headers(init?.headers??target.headers).get('authorization'),`Bearer ${key}`);
  assert.equal(JSON.parse(init?.body??await target.text()).model,active.id);
  calls++;
  return Response.json({error:{message:'fixture error'}},{status,headers:{'retry-after':'7','x-fixture-account':'private-account','set-cookie':'sid=private-cookie','x-fixture-echo':key}});
};
globalThis.fetch=wire;
try {
  for(const [provider,id,api,suffix] of [
    ['typesafe','jev-latest','typesafe-system-one','/systemone'],
    ['openrouter','google/gemini-2.5-flash-image','openrouter-chat-images','/chat/completions'],
    ['openrouter','black-forest-labs/flux-3-image','openrouter-images','/images'],
  ]) {
    active={id,suffix};const classifier=provider==='typesafe';
    const adapter=classifier?new TypesafeProvider({type:provider,apiKey:key}):new OpenRouterImagesProvider({type:provider,apiKey:key});
    for(status of [400,429]) {
      for(const pin of ['old','new']) {
        if(pin==='old'&&api==='openrouter-images') continue;
        const name=pin==='old'&&!classifier?'openrouter-images':api;
        const model=Object.values(JSON.parse(await readFile(`/catalogues/${pin}/${provider}.json`,'utf8'))[name]).find(row=>row.id===id);
        const module=await import((pin==='old'?'/old':'/reference')+root+name+'.js');
        const seen=[],before=calls;
        const options={apiKey:key,fetch:wire,maxRetries:0,onResponse:({status,headers})=>seen.push({status,headers})};
        const result=classifier?await module.classify(model,{state:{sample:true},questions},options):await module.generateImages(model,{input},options);
        assert.equal(result.stopReason,'error');assert.equal(calls,before+1,result.errorMessage);
        assert.equal(seen.length,pin==='new'?1:0);
        if(seen.length){const [event]=seen;assert.equal(event.status,status);assert.equal(event.headers['retry-after'],'7');
          assert.equal(event.headers['x-fixture-account'],'private-account');assert.equal(event.headers['set-cookie'],'sid=private-cookie');assert.equal(event.headers['x-fixture-echo'],key);}
        console.log({pin,api,status,observations:seen.length});
      }
      for(const host of ['direct','selected',...(classifier?[]:['auxiliary'])]) {
        const seen=[],before=calls,options={onResponse:event=>seen.push(event)};
        if(host==='direct') {
          const result=classifier?await adapter.classifyNativeQuestions({model:id,state:{sample:true},questions},options):await adapter.generateNativeImages({model:id,input},options);
          assert.equal(result.stopReason,'error');
        }else{
          const models=host==='selected'?new SpecializedModels(adapter):auxiliary;
          await assert.rejects(classifier?models.classify({model:id,input:'sample',labels:['yes','no']},options):models.generateImages({model:host==='selected'?id:`openrouter::${id}`,prompt:'pixel'},options));
        }
        assert.equal(calls,before+1,host);
        assert.deepEqual(seen,approved?[{status,retryAfterSeconds:7}]:[]);
        if(approved)assert(Object.isFrozen(seen[0]));
        console.log({host,api,status,observations:seen.length});
      }
    }
  }
  assert.equal(calls,26);console.log({calls});
} finally {await closeProviderNetworkDispatchers();}
