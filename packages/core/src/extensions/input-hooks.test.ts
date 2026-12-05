import {expect,it,vi} from 'vitest';
import {ExtensionRegistry} from './extension-registry.js';
import {SessionManager} from '../sessions/session-manager.js';
import {processExtensionInput,type ExtensionInputEvent} from './input-hooks.js';

async function setup(){
  const registry=new ExtensionRegistry(),manager=new SessionManager(),session=await manager.create({cwd:'/workspace'}),owner=new AbortController();
  const event:ExtensionInputEvent={sessionId:session.id,cwd:'/workspace',source:'rpc',signal:owner.signal,
    input:{content:'original'},context:{sessionManager:manager,currentSessionId:session.id,cwd:'/workspace',notify:()=>{}}};
  return{registry,manager,session,owner,event};
}
it('orders detached input transforms and handled before any journal or model work',async()=>{
  const f=await setup(),last=vi.fn();
  await f.registry.load('input',api=>{
    api.before('before:input',event=>{expect(Object.isFrozen(event)).toBe(true);expect(Object.isFrozen(event.input)).toBe(true);return{input:{content:'replacement',blocks:[{type:'image',url:'data:image/png;base64,AA==',mediaType:'image/png'}]}};});
    api.before('before:input',event=>{expect(event.input.content).toBe('replacement');expect(Object.isFrozen(event.input.blocks?.[0])).toBe(true);return{handled:true};});
    api.before('before:input',last);
  });
  expect(await processExtensionInput(f.registry,f.event,()=>true)).toEqual({status:'handled'});expect(last).not.toHaveBeenCalled();expect(f.session.messages).toEqual([]);
  await f.registry.unloadAll();
});
it.each(['accessor','target','role'])('rejects %s authority without evaluating getters',async kind=>{
  const f=await setup();let accessed=false;
  await f.registry.load('invalid',api=>{api.before('before:input',()=>{
    if(kind==='accessor')return Object.defineProperty({},'input',{get(){accessed=true;return{content:'bad'};}}) as never;
    return kind==='target'?{input:{content:'bad'},cwd:'/foreign'} as never:{input:{content:'bad',blocks:[{type:'reasoning',text:'hidden'}]}} as never;
  });});
  await expect(processExtensionInput(f.registry,f.event,()=>true)).rejects.toThrow('Extension input hook failed.');expect(accessed).toBe(false);await f.registry.unloadAll();
});
it('retires pending authorization on unsubscribe and never inherits the new generation',async()=>{
  const f=await setup();let entered!:()=>void,release!:(value:boolean)=>void,unsubscribe!:()=>void;
  const ready=new Promise<void>(resolve=>{entered=resolve;}),handler=vi.fn(()=>({handled:true as const}));
  await f.registry.load('owner',api=>{unsubscribe=api.before('before:input',handler);});
  const pending=processExtensionInput(f.registry,f.event,()=>{entered();return new Promise<boolean>(resolve=>{release=resolve;});});
  const observed=expect(pending).rejects.toThrow();await ready;unsubscribe();await observed;release(true);expect(handler).not.toHaveBeenCalled();await f.registry.unloadAll();
});
it('withdraws caller authority while a privileged handler ignores cancellation',async()=>{
  const f=await setup();let entered!:()=>void,reject!:(error:Error)=>void;const ready=new Promise<void>(resolve=>{entered=resolve;});
  await f.registry.load('held',api=>{api.before('before:input',()=>{entered();return new Promise((_resolve,fail)=>{reject=fail;});});});
  const pending=processExtensionInput(f.registry,f.event,()=>true),observed=expect(pending).rejects.toThrow();await ready;f.owner.abort();await observed;reject(new Error('private late failure'));await f.registry.unloadAll();
});
it('does not acquire new prompt limits or execute callbacks when no handler applies to the workspace',async()=>{
  const f=await setup(),authorize=vi.fn(()=>true),input={content:'x'.repeat(4*1024*1024+1)};
  expect(await processExtensionInput(f.registry,{...f.event,input},authorize)).toEqual({status:'accepted',input});
  const foreign=vi.fn(()=>({handled:true as const}));
  await f.registry.load('other-project',api=>{api.before('before:input',foreign);},{cwd:'/other',project:true,isTrusted:()=>true});
  expect(await processExtensionInput(f.registry,{...f.event,input},authorize)).toEqual({status:'accepted',input});
  expect(foreign).not.toHaveBeenCalled();expect(authorize).not.toHaveBeenCalled();
  await f.registry.unloadAll();
});
