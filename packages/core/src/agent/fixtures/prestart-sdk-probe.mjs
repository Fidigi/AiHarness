import assert from 'node:assert/strict';import{mkdtemp,readFile,rm}from'node:fs/promises';import os from'node:os';import path from'node:path';import{createHash}from'node:crypto';
import{AiProvider,createAgentSession,ExtensionRegistry,JsonlSessionStore}from'@ai-harness/core';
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
  console.log('NATIVE_SDK_INPUT_OBSERVATION '+JSON.stringify({handledWithoutRun:true,handledBytesUnchanged:true,actualReplacement:true}));
 }finally{await api?.dispose();await registry.unloadAll();await rm(cwd,{recursive:true,force:true});}
}
assert.deepEqual(observations.map(o=>({action:o.action,promptStatus:o.prompt.status,providerCalls:o.providerCalls,users:o.persistedUsers.length,bytesUnchanged:o.bytesUnchanged})),['stop','dispose'].map(action=>({action,promptStatus:'rejected',providerCalls:0,users:0,bytesUnchanged:true})));
console.log('native SDK prestart cancellation OK');
