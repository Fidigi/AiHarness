import assert from 'node:assert/strict';import{mkdtemp,readFile,rm}from'node:fs/promises';import os from'node:os';import path from'node:path';import{createHash}from'node:crypto';
import{AiProvider,createAgentSession,ExtensionRegistry,JsonlSessionStore,bindExtensionProviderHost}from'@ai-harness/core';
class Provider extends AiProvider{calls=0;constructor(){super({type:'mock',model:'virtual-chat'});}validateConfig(){return true;}async chat(){return{content:'unused'};}async streamChat(_messages,_chunk,complete){this.calls++;complete?.({content:'native SDK prestart reply'});}}
const observations=[];
for(const action of['stop','dispose']){
 const cwd=await mkdtemp(path.join(os.tmpdir(),'aih-native-sdk-prestart-')),registry=new ExtensionRegistry(),provider=new Provider(),entered=Promise.withResolvers(),release=Promise.withResolvers();let api;
 try{
  await registry.load('native-sdk-prestart-gate',extension=>{extension.before('before:agent',async()=>{entered.resolve();await release.promise;});});
  const disk=new JsonlSessionStore(path.join(cwd,'sessions'));
  api=await createAgentSession({cwd,allowedRoots:[cwd],store:disk,extensionRegistry:registry,provider:{kind:'instance',name:'mock',provider},isProjectTrusted:()=>true,runDefaults:{allowedTools:[],codemode:{enabled:false},maxRetries:0}});
  const id=api.id,file=disk.getSessionFilePath(id),before=await readFile(file),events=[];api.subscribe(event=>{events.push(event.type);});
  const prompt=api.prompt('must not persist after prestart cancellation').then(value=>({status:'fulfilled',value}),reason=>({status:'rejected',name:reason.name,message:reason.message}));
  await entered.promise;const cancellation=api[action]();release.resolve();
  const result=await prompt,cancelled=await cancellation;if(action==='stop')await api.wait();
  const saved=await disk.getSessionSnapshot(id),after=await readFile(file);
  const observation={action,prompt:result,cancellation:cancelled??null,providerCalls:provider.calls,persistedUsers:saved.session.messages.filter(message=>message.role==='user').map(message=>message.content),bytesUnchanged:before.equals(after),beforeSha:createHash('sha256').update(before).digest('hex'),afterSha:createHash('sha256').update(after).digest('hex'),events};
  observations.push(observation);console.log('NATIVE_SDK_PRESTART_OBSERVATION '+JSON.stringify(observation));
 }finally{release.resolve();await api?.dispose();await registry.unloadAll();await rm(cwd,{recursive:true,force:true});}
}
{
 const cwd=await mkdtemp(path.join(os.tmpdir(),'aih-sdk-input-')),registry=new ExtensionRegistry(),provider=new Provider();let api;
 try{
  await registry.load('sdk-user-input',extension=>{extension.before('before:input',event=>{assert.equal(event.source,'sdk');return event.input.content==='HANDLE_ONLY'?{handled:true}:{input:{content:'SDK_INPUT_REPLACED'}};});});
  const disk=new JsonlSessionStore(path.join(cwd,'sessions'));
  api=await createAgentSession({cwd,allowedRoots:[cwd],store:disk,extensionRegistry:registry,provider:{kind:'instance',name:'mock',provider},isProjectTrusted:()=>true,runDefaults:{allowedTools:[],maxRetries:0}});
  const file=disk.getSessionFilePath(api.id),before=await readFile(file),events=[];api.subscribe(event=>events.push(event.type));
  assert.deepEqual(await api.submit('HANDLE_ONLY'),{disposition:'handled'});assert.equal(await api.wait(),undefined);assert.equal(provider.calls,0);assert.deepEqual(api.messages(),[]);assert((await readFile(file)).equals(before));assert(!events.includes('run.started'));assert.equal(api.state().run,undefined);
  assert.equal((await api.submit('replace me')).disposition,'started');await api.wait();assert.equal(provider.calls,1);assert.equal(api.messages().find(message=>message.role==='user').content,'SDK_INPUT_REPLACED');
  const starts=events.filter(type=>type==='run.started').length;
  const [first,second]=await Promise.all([api.submit('first'),api.submit('second',{delivery:'followUp'})]);
  assert.deepEqual([first.disposition,second.disposition],['started','queued']);assert.equal(first.run.id,second.run.id);
  assert.equal((await api.wait()).phase,'completed');assert.equal(events.filter(type=>type==='run.started').length,starts+1);
  assert.equal(provider.calls,3);assert.deepEqual((await disk.getSessionSnapshot(api.id)).session.messages.slice(-4).map(row=>row.content),
    ['SDK_INPUT_REPLACED','native SDK prestart reply','SDK_INPUT_REPLACED','native SDK prestart reply']);
  console.log('NATIVE_SDK_INPUT_OBSERVATION '+JSON.stringify({handledWithoutRun:true,handledBytesUnchanged:true,actualReplacement:true}));
 }finally{await api?.dispose();await registry.unloadAll();await rm(cwd,{recursive:true,force:true});}
}
{
 const cwd=await mkdtemp(path.join(os.tmpdir(),'aih-sdk-provider-')),registry=new ExtensionRegistry(),original=new Provider(),providers=new Map([['mock',original]]);let api,owner;
 const host=bindExtensionProviderHost({registry,providers,configure:(type,definition)=>({...definition.defaultConfig,type})});
 try{
  await registry.load('sdk-provider',extension=>{owner=extension;});
  const disk=new JsonlSessionStore(path.join(cwd,'sessions'));
  api=await createAgentSession({cwd,allowedRoots:[cwd],store:disk,extensionRegistry:registry,provider:{kind:'host',name:'mock',providers},isProjectTrusted:()=>true,runDefaults:{allowedTools:[],maxRetries:0}});
  assert.equal(api.ownership.provider,'caller');assert.equal(original.calls,0);
  const remove=owner.registerProvider('mock',{overlay:true,create:(_config,base)=>{assert.equal(base,original);const provider=new Provider();provider.streamChat=async(_messages,chunk,complete)=>{await chunk('INSTALLED_SDK_OVERLAY');complete({content:'INSTALLED_SDK_OVERLAY'});};return provider;}});
  assert.equal((await api.promptAndWait('owned live provider')).phase,'completed');assert(api.messages().some(message=>message.content==='INSTALLED_SDK_OVERLAY'));assert.equal(original.calls,0);
  remove();assert.equal(providers.get('mock'),original);assert.equal((await api.promptAndWait('restored native provider')).phase,'completed');assert.equal(original.calls,1);assert.equal(api.messages().at(-1).content,'native SDK prestart reply');
  assert((await disk.getSessionSnapshot(api.id)).session.messages.some(message=>message.content==='INSTALLED_SDK_OVERLAY'));
  console.log('NATIVE_SDK_PROVIDER_OBSERVATION '+JSON.stringify({liveOwnedGraph:true,actualReplacement:true,exactNativeRestoration:true,durable:true}));
 }finally{await api?.dispose();host.dispose();await registry.unloadAll();await rm(cwd,{recursive:true,force:true});}
}
assert.deepEqual(observations.map(o=>({action:o.action,promptStatus:o.prompt.status,providerCalls:o.providerCalls,users:o.persistedUsers.length,bytesUnchanged:o.bytesUnchanged})),['stop','dispose'].map(action=>({action,promptStatus:'rejected',providerCalls:0,users:0,bytesUnchanged:true})));
console.log('native SDK prestart cancellation OK');
