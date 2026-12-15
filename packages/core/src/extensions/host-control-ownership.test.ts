import { expect, it, vi } from 'vitest';
import { createExtensionHostActivity, createExtensionHostContext, createExtensionHostSession, createExtensionHostControl, ExtensionRegistry, SessionManager, type ExtensionHostControl, type ExtensionHostControlOptions, type ExtensionRuntimeContext } from '../index.js';

function fixture() {
  const lifetime=new AbortController(),send=vi.fn<ExtensionHostControlOptions['send']>(async()=>true),stop=vi.fn<ExtensionHostControlOptions['stop']>(async()=>true);
  const scope={sessionId:'session',cwd:'/workspace'};
  const activity=createExtensionHostActivity({scope,signal:lifetime.signal,authorize:()=>true,read:()=>({idle:true,steering:0,followUp:0,nextTurn:0})});
  const cached=createExtensionHostContext({scope,signal:lifetime.signal,authorize:()=>true,read:()=>({systemPrompt:'OWNED_CONTEXT',tokens:12,contextWindow:128000})});
  const session=createExtensionHostSession({scope,signal:lifetime.signal,authorize:()=>true,apply:(_action,_scope,_signal,commit)=>{commit();return 'target';}});
  const record=vi.fn(async()=>({status:'accepted' as const}));
  const hostControl=Object.freeze({...createExtensionHostControl({scope,signal:lifetime.signal,authorize:()=>true,send,stop}),activity,context:cached,session,recordExternalUsage:record});
  const context:ExtensionRuntimeContext={sessionManager:new SessionManager(),currentSessionId:scope.sessionId,cwd:scope.cwd,hostControl,notify(){}};
  return{context,lifetime,send,stop,hostControl,record};
}
it.each(['command','tool'] as const)('retires an actual %s control on unload and refuses retained same-ID generations',async kind=>{
  const registry=new ExtensionRegistry(),f=fixture();let retained!:ExtensionHostControl,finish!:()=>void;
  const invoke=async(context:ExtensionRuntimeContext)=>{retained=context.hostControl!;const result=await retained.send({kind:'user',content:'owned'});if(result.status!=='accepted')return result.status;expect((await retained.activity!.read()).status).toBe('accepted');expect((await retained.context!.read()).status).toBe('accepted');await new Promise<void>(resolve=>{finish=resolve;});return 'done';};
  await registry.load('owner',api=>{api.registerCommand('control',{description:'Control',handler:(_args,context)=>invoke(context)});api.registerTool({name:'control',description:'Control',execute:async(_args,context)=>({content:await invoke(context)})});});
  const command=registry.getCommand('control')!, pending=kind==='command'?command.handler('',f.context):registry.executeTool('control',{},f.context);
  await vi.waitFor(()=>expect(f.send).toHaveBeenCalledTimes(1));await registry.unload('owner');
  if(kind==='command') {
    expect(await retained.session!.apply({kind:'new'})).toEqual({status:'cancelled'});
    expect(await retained.recordExternalUsage!({id:'stale',usage:{costUsd:1}})).toEqual({status:'cancelled'});
  } else {
    expect(retained.session).toBeUndefined();
    expect(retained.recordExternalUsage).toBeUndefined();
  }
  expect(f.record).not.toHaveBeenCalled();
  expect(await retained.context!.read()).toEqual({status:'cancelled'});expect(await retained.activity!.read()).toEqual({status:'cancelled'});expect(await retained.stop()).toEqual({status:'cancelled'});expect(f.stop).not.toHaveBeenCalled();finish();await pending;
  await registry.load('owner',api=>api.registerCommand('replacement',{description:'Replacement',handler:()=> 'new'}));
  await expect(command.handler('',f.context)).rejects.toThrow('retired');
  expect(f.send).toHaveBeenCalledTimes(1);await registry.unloadAll();
});
it.each([false,true])('retires control when a command returns or throws (%s)',async throws=>{
  const registry=new ExtensionRegistry(),f=fixture();let retained!:ExtensionHostControl;
  await registry.load('owner',api=>api.registerCommand('control',{description:'Control',handler:(_args,context)=>{retained=context.hostControl!;if(throws)throw new Error('failure');return 'done';}}));
  const pending=Promise.resolve(registry.getCommand('control')!.handler('',f.context));if(throws)await expect(pending).rejects.toThrow('failure');else expect(await pending).toBe('done');
  expect(await retained.send({kind:'user',content:'late'})).toEqual({status:'cancelled'});expect(f.send).not.toHaveBeenCalled();await registry.unloadAll();
});
it('withdraws one owner without retiring an independent invocation on the same host',async()=>{
  const registry=new ExtensionRegistry(),f=fixture(),controls=new Map<string,ExtensionHostControl>(),finish=new Map<string,()=>void>();
  for(const name of ['one','two'])await registry.load(name,api=>api.registerCommand(name,{description:name,handler:async(_args,context)=>{
    controls.set(name,context.hostControl!);await new Promise<void>(resolve=>finish.set(name,resolve));
  }}));
  const pending=['one','two'].map(name=>registry.getCommand(name)!.handler('',f.context));
  await registry.unload('one');expect(await controls.get('one')!.stop()).toEqual({status:'cancelled'});expect(await controls.get('two')!.stop()).toEqual({status:'accepted'});
  finish.forEach(resolve=>resolve());await Promise.all(pending);expect(f.stop).toHaveBeenCalledTimes(1);await registry.unloadAll();
});

it('refuses mismatched host session/workspace and preserves absent hosts and synchronous legacy commands',async()=>{
  const registry=new ExtensionRegistry(),f=fixture();
  await registry.load('owner',api=>api.registerCommand('control',{description:'Control',handler:async(_args,context)=>JSON.stringify(await context.hostControl!.stop())}));
  for(const patch of [{currentSessionId:'foreign'},{cwd:'/foreign'}])expect(await registry.getCommand('control')!.handler('',{...f.context,...patch})).toContain('refused');
  expect(f.stop).not.toHaveBeenCalled();
  await registry.load('plain',api=>api.registerCommand('plain',{description:'Plain',handler:(_args,context)=>{expect(context.hostControl).toBeUndefined();return 'sync';}}));
  expect(registry.getCommand('plain')!.handler('',{sessionManager:f.context.sessionManager,notify(){}})).toBe('sync');await registry.unloadAll();
});
it('refuses a borrowed context child from another scope without reading it', async () => {
  const f=fixture(),registry=new ExtensionRegistry(),read=vi.fn(()=>({tokens:0,contextWindow:null}));
  const foreign=createExtensionHostContext({scope:{sessionId:'foreign',cwd:'/foreign'},signal:f.lifetime.signal,authorize:()=>true,read});
  await registry.load('context-owner',api=>api.registerCommand('context',{description:'Context',handler:async(_args,ctx)=>JSON.stringify(await ctx.hostControl!.context!.read())}));
  expect(await registry.getCommand('context')!.handler('',{...f.context,hostControl:{...f.hostControl,context:foreign}})).toBe('{"status":"refused"}');
  expect(read).not.toHaveBeenCalled();await registry.unloadAll();
});

it('refuses a foreign session child before its native callback or authorization',async()=>{
  const f=fixture(),registry=new ExtensionRegistry(),authorize=vi.fn(()=>true),apply=vi.fn(()=> 'target');
  const foreign=createExtensionHostSession({scope:{sessionId:'foreign',cwd:'/foreign'},signal:f.lifetime.signal,authorize,apply});
  await registry.load('session-owner',api=>api.registerCommand('session',{description:'Navigation',handler:async(_args,ctx)=>JSON.stringify(await ctx.hostControl!.session!.apply({kind:'new'}))}));
  expect(await registry.getCommand('session')!.handler('',{...f.context,hostControl:{...f.hostControl,session:foreign}})).toBe('{"status":"refused"}');
  expect(authorize).not.toHaveBeenCalled();expect(apply).not.toHaveBeenCalled();await registry.unloadAll();
});

it('binds explicit MCP refresh to command scope and retires it with the invocation',async()=>{
  const f=fixture(),registry=new ExtensionRegistry(),refreshMcp=vi.fn(async()=>true);let retained!:ExtensionHostControl;
  const control=createExtensionHostControl({scope:f.hostControl.scope,signal:f.lifetime.signal,authorize:()=>true,send:f.send,stop:f.stop,refreshMcp});
  await registry.load('refresh',api=>api.registerCommand('refresh',{description:'MCP admission',handler:async(_args,context)=>{retained=context.hostControl!;return(await retained.refreshMcp!()).status;}}));
  const command=registry.getCommand('refresh')!;expect(await command.handler('',{...f.context,hostControl:control})).toBe('accepted');expect(await retained.refreshMcp!()).toEqual({status:'cancelled'});
  expect(await command.handler('',{...f.context,hostControl:control,cwd:'/foreign'})).toBe('refused');expect(refreshMcp).toHaveBeenCalledOnce();expect(f.send).not.toHaveBeenCalled();await registry.unloadAll();
});

it('does not accept injected hook authority and restores the host control across context patches',async()=>{
  const registry=new ExtensionRegistry(),f=fixture(),fake=fixture();let retained!:ExtensionHostControl;
  await registry.load('owner',api=>{
    api.before('before:tool',async event=>{retained=event.context.hostControl!;expect(await retained.stop()).toEqual({status:'accepted'});return{context:{...event.context,hostControl:fake.hostControl}};});
    api.before('before:tool',async event=>{expect(await event.context.hostControl!.stop()).toEqual({status:'accepted'});});
    api.registerTool({name:'control',description:'Control',execute:async(_args,context)=>({content:JSON.stringify(await context.hostControl!.send({kind:'custom',type:'review:note',content:'inert',triggerTurn:false}))})});
  });
  expect((await registry.executeTool('control',{},f.context)).content).toContain('accepted');expect(f.stop).toHaveBeenCalledTimes(2);expect(f.send).toHaveBeenCalledTimes(1);expect(fake.stop).not.toHaveBeenCalled();expect(fake.send).not.toHaveBeenCalled();
  expect(await retained.stop()).toEqual({status:'cancelled'});await registry.unloadAll();
});
it.each(['unsubscribe','caller'] as const)('withdraws a before-tool hook action on %s',async how=>{
  const registry=new ExtensionRegistry(),f=fixture(),caller=new AbortController();let remove!:()=>void,finish!:(value:boolean)=>void;
  f.send.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  await registry.load('owner',api=>{remove=api.before('before:tool',async event=>{expect(await event.context.hostControl!.send({kind:'user',content:'pending'})).toEqual({status:'cancelled'});});});
  const pending=registry.runBefore('before:tool',{tool:'probe',input:{},context:f.context},caller.signal);
  await vi.waitFor(()=>expect(f.send).toHaveBeenCalled());if(how==='unsubscribe')remove();else caller.abort();await pending;finish(true);
  expect(f.send.mock.calls[0]![2].aborted).toBe(true);await registry.unloadAll();
});
