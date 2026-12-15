import { expect, it, vi } from 'vitest';
import { createExtensionHostEditor, ExtensionRegistry, SessionManager, type ExtensionRuntimeContext, type ExtensionHostEditorOptions } from '../index.js';
function fixture(){
  const scope={sessionId:'owned',cwd:'/workspace'},owner=new AbortController();let state={text:'draft',cursor:5,revision:0};
  const authorize=vi.fn<ExtensionHostEditorOptions['authorize']>(()=>true),apply=vi.fn((action:{kind:string;text:string;revision:number})=>{if(action.revision!==state.revision)return false;state={text:action.text,cursor:action.text.length,revision:state.revision+1};return true;});
  const editor=createExtensionHostEditor({scope,signal:owner.signal,authorize,read:()=>state,apply});
  return{scope,owner,authorize,apply,editor};
}
it('owns bounded draft/revision snapshots and admits only inert compare-and-edit actions',async()=>{
  const f=fixture(),snapshot=await f.editor.read();expect(snapshot).toEqual({status:'accepted',state:{text:'draft',cursor:5,revision:0}});
  expect(await f.editor.apply({kind:'replace',text:'!literal\n/never-submit',revision:0})).toEqual({status:'accepted'});
  expect(await f.editor.apply({kind:'replace',text:'stale',revision:0})).toEqual({status:'refused'});
  for(const value of [{kind:'replace',text:'\x1b[31m',revision:1},{kind:'replace',text:'x'.repeat(65537),revision:1},{kind:'replace',text:'ok',revision:1,submit:true}])expect(await f.editor.apply(value as never)).toEqual({status:'refused'});
  expect(f.apply).toHaveBeenCalledTimes(2);if(snapshot.status==='accepted')expect(Object.isFrozen(snapshot.state)).toBe(true);
});
it('owns the edit before an asynchronous authorization can observe caller mutation',async()=>{
  const f=fixture();let release!:(value:boolean)=>void;f.authorize.mockImplementationOnce(()=>new Promise<boolean>(resolve=>{release=resolve;}));
  const action={kind:'replace' as const,text:'original edit',revision:0},pending=f.editor.apply(action);action.text='mutated edit';release(true);
  expect(await pending).toEqual({status:'accepted'});expect(f.apply.mock.calls[0][0].text).toBe('original edit');expect(Object.isFrozen(f.apply.mock.calls[0][0])).toBe(true);
});
it('withdraws an ignored authorization and fixes private errors',async()=>{
  const f=fixture();f.authorize.mockImplementationOnce(()=>new Promise<boolean>(()=>{}));
  const pending=f.editor.apply({kind:'replace',text:'late',revision:0});f.owner.abort();expect(await pending).toEqual({status:'cancelled'});expect(f.apply).not.toHaveBeenCalled();
  const other=fixture();other.apply.mockImplementation(()=>{throw Error('PRIVATE_EDITOR');});expect(await other.editor.apply({kind:'replace',text:'x',revision:0})).toEqual({status:'failed'});
});
it('binds actual command/tool editor capabilities to invocation and refuses foreign children',async()=>{
  const f=fixture(),registry=new ExtensionRegistry();let retained=f.editor;
  const context:ExtensionRuntimeContext={sessionManager:new SessionManager(),currentSessionId:f.scope.sessionId,cwd:f.scope.cwd,notify(){},hostControl:{scope:f.scope,editor:f.editor,send:async()=>({status:'refused'}),stop:async()=>({status:'refused'})}};
  await registry.load('editor',api=>{api.registerCommand('editor',{description:'Editor',handler:async(_args,ctx)=>{retained=ctx.hostControl!.editor!;expect((await retained.read()).status).toBe('accepted');}});api.registerTool({name:'editor',description:'Editor',execute:async(_args,ctx)=>{retained=ctx.hostControl!.editor!;return{content:(await retained.read()).status};}});});
  await registry.getCommand('editor')!.handler('',context);expect(await retained.read()).toEqual({status:'cancelled'});
  expect((await registry.executeTool('editor',{},context)).content).toBe('accepted');expect(await retained.read()).toEqual({status:'cancelled'});
  const foreign=createExtensionHostEditor({scope:{sessionId:'foreign',cwd:'/foreign'},signal:f.owner.signal,authorize:f.authorize,read:()=>({text:'',cursor:0,revision:0}),apply:f.apply});
  await registry.load('foreign',api=>{api.registerCommand('foreign',{description:'Foreign',handler:async(_args,ctx)=>{expect(await ctx.hostControl!.editor!.read()).toEqual({status:'refused'});}});});
  const before=f.authorize.mock.calls.length;await registry.getCommand('foreign')!.handler('',{...context,hostControl:{...context.hostControl!,editor:foreign}});expect(f.authorize.mock.calls.length).toBe(before);await registry.unloadAll();
});
