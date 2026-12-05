import {expect,it,vi} from 'vitest';
import {createExtensionHostSelection,createExtensionHostControl,readExtensionToolMetadata,ExtensionRegistry,SessionManager,type ExtensionHostSelection,type ExtensionHostSelectionChange} from '../index.js';
function fixture(){
 const owner=new AbortController(),scope={sessionId:'s',cwd:'/workspace'},state={provider:'mock',model:'mock-model',thinking:'off' as const,activeTools:['read'],availableTools:['read','write']};
 const authorize=vi.fn(async()=>true),read=vi.fn(async()=>state),apply=vi.fn(async()=>true);
 return{owner,scope,state,authorize,read,apply,selection:createExtensionHostSelection({scope,signal:owner.signal,authorize,read,apply})};
}
it('copies bounded actions before awaits and returns frozen passive state without raw host fields',async()=>{
 const f=fixture();let finish!:(value:boolean)=>void;f.authorize.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const change:ExtensionHostSelectionChange={kind:'tools',names:['read']},pending=f.selection.apply(change);(change.names as string[]).push('write');f.scope.sessionId='foreign';finish(true);
 expect(await pending).toEqual({status:'accepted'});expect(f.apply.mock.calls[0]?.[0]).toEqual({kind:'tools',names:['read']});expect(Object.isFrozen(f.apply.mock.calls[0]?.[0])).toBe(true);
 const result=await f.selection.read();expect(result.status).toBe('accepted');if(result.status==='accepted'){expect(result.state.availableTools).toEqual(['read','write']);expect(Object.isFrozen(result.state.availableTools)).toBe(true);f.state.availableTools.push('later');expect(result.state.availableTools).not.toContain('later');}
 expect(f.selection.scope.sessionId).toBe('s');
});
it('publishes only admitted immutable metadata without reading schema accessors or proxies',async()=>{
 const f=fixture(), get=vi.fn(()=>({type:'string'})), trap=vi.fn(()=>['type']);
 const schema={type:'object',properties:{path:{type:'string'}}};
 const declarations=[
   {name:'read',description:'Read data',extensionId:'owner',parameters:schema},
   {name:'write',description:'Write data',extensionId:'owner',parameters:Object.defineProperty({},'type',{enumerable:true,get})},
   {name:'write',description:'Write data',extensionId:'owner',parameters:new Proxy({},{ownKeys:trap})},
   {name:'write',description:'Hidden',extensionId:'owner',exposure:'hidden' as const},
   {name:'outside',description:'Outside admission',extensionId:'owner'},
 ];
 const toolMetadata=readExtensionToolMetadata(declarations,f.state.availableTools);
 const state={...f.state,toolMetadata};f.read.mockResolvedValueOnce(state);
 schema.properties.path.type='changed';
 const result=await f.selection.read();expect(result.status).toBe('accepted');
 if(result.status==='accepted'){
   expect(result.state.toolMetadata).toEqual([{name:'read',description:'Read data',extensionId:'owner',exposure:'direct',parameters:{type:'object',properties:{path:{type:'string'}}}}]);
   const properties=result.state.toolMetadata?.[0].parameters?.properties as typeof schema.properties;
   expect(Object.isFrozen(properties.path)).toBe(true);
 }
 expect(get).not.toHaveBeenCalled();expect(trap).not.toHaveBeenCalled();expect(f.apply).not.toHaveBeenCalled();
});
it('refuses unknown authorities/accessors/invalid bounds before authorization',async()=>{
 const f=fixture();let accessed=false;
 for(const value of [undefined,null,{}, {kind:'model',provider:'mock',model:'x',persist:true},{kind:'model',provider:'mock',model:'x',credentials:'synthetic'},{kind:'thinking',level:'invalid'},{kind:'tools',names:Array(1001).fill('read')},{kind:'tools',names:['a\0b']},{kind:'thinking',get level(){accessed=true;return'off';}}])expect(await f.selection.apply(value as ExtensionHostSelectionChange)).toEqual({status:'refused'});
 expect(accessed).toBe(false);expect(f.authorize).not.toHaveBeenCalled();expect(f.apply).not.toHaveBeenCalled();
});
it.each(['owner','caller'] as const)('reauthorizes reads/writes, cancels pending authority and drains late failures (%s)',async kind=>{
 const f=fixture();f.authorize.mockResolvedValueOnce(false);expect(await f.selection.read()).toEqual({status:'refused'});expect(f.read).not.toHaveBeenCalled();
 let reject!:(reason:Error)=>void;f.authorize.mockImplementationOnce(()=>new Promise((_yes,no)=>{reject=no;}));const caller=new AbortController(),pending=f.selection.apply({kind:'thinking',level:'high'},{signal:caller.signal});(kind==='owner'?f.owner:caller).abort();expect(await pending).toEqual({status:'cancelled'});reject(Error('PRIVATE_LATE_ERROR'));await new Promise(resolve=>setTimeout(resolve,0));expect(f.apply).not.toHaveBeenCalled();
});
it('never returns extra host fields and cancels pending passive reads',async()=>{
 const f=fixture();f.read.mockResolvedValueOnce({...f.state,credential:'SYNTHETIC_PRIVATE_FIELD'} as typeof f.state);expect(await f.selection.read()).toEqual({status:'failed'});
 let finish!:(state:typeof f.state)=>void;f.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));const caller=new AbortController(),pending=f.selection.read({signal:caller.signal});await vi.waitFor(()=>expect(f.read).toHaveBeenCalledTimes(2));caller.abort();expect(await pending).toEqual({status:'cancelled'});finish(f.state);
});
it('binds the optional selection to real registry invocation ownership and scope',async()=>{
 const f=fixture(),registry=new ExtensionRegistry();let retained!:ExtensionHostSelection;
 await registry.load('selection',api=>api.registerCommand('select',{description:'Selection',handler:async(_args,ctx)=>{retained=ctx.hostControl!.selection!;return(await retained.apply({kind:'thinking',level:'low'})).status;}}));
 const control={...createExtensionHostControl({scope:f.scope,signal:f.owner.signal,authorize:f.authorize,send:async()=>true,stop:async()=>true}),selection:f.selection};
 const context={sessionManager:new SessionManager(),currentSessionId:'s',cwd:'/workspace',notify:()=>{},hostControl:control};
 expect(await registry.getCommand('select')!.handler('',context)).toBe('accepted');expect(await retained.read()).toEqual({status:'cancelled'});expect(await retained.apply({kind:'tools',names:[]})).toEqual({status:'cancelled'});
 expect(await registry.getCommand('select')!.handler('',{...context,currentSessionId:'foreign'})).toBe('refused');expect(await registry.getCommand('select')!.handler('',{...context,hostControl:{...control,scope:{sessionId:'foreign',cwd:'/workspace'}}})).toBe('refused');expect(f.apply).toHaveBeenCalledTimes(1);await registry.unloadAll();
});
