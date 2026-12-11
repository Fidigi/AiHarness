import { expect, it, vi } from 'vitest';
import { createExtensionHostActivity, type ExtensionHostActivityOptions } from '../index.js';

function fixture(){
  const lifetime=new AbortController(),scope={sessionId:'session',cwd:'/workspace'},state={idle:true,steering:0,followUp:0,nextTurn:1};
  const authorize=vi.fn<ExtensionHostActivityOptions['authorize']>(()=>true),read=vi.fn<ExtensionHostActivityOptions['read']>(()=>state);
  const options:ExtensionHostActivityOptions={scope,signal:lifetime.signal,authorize,read};return{lifetime,scope,state,authorize,read,options,activity:createExtensionHostActivity(options)};
}
it('captures immutable scope/callbacks and returns detached frozen cached activity only',async()=>{
  const f=fixture();f.scope.sessionId='foreign';f.options.read=()=>undefined;
  const result=await f.activity.read();expect(result).toEqual({status:'accepted',state:{idle:true,steering:0,followUp:0,nextTurn:1}});
  f.state.nextTurn=0;if(result.status!=='accepted')throw Error('Missing activity');expect(result.state.nextTurn).toBe(1);expect(Object.isFrozen(result.state)).toBe(true);expect(Object.isFrozen(f.activity.scope)).toBe(true);
  expect(f.read).toHaveBeenCalledWith({sessionId:'session',cwd:'/workspace'},expect.any(AbortSignal));
});
it('reauthorizes reads and keeps absent/refused/private-error state fixed',async()=>{
  const f=fixture();f.authorize.mockReturnValueOnce(false);expect(await f.activity.read()).toEqual({status:'refused'});expect(f.read).not.toHaveBeenCalled();
  f.read.mockReturnValueOnce(undefined);expect(await f.activity.read()).toEqual({status:'refused'});f.read.mockImplementationOnce(()=>{throw Error('PRIVATE_ACTIVITY');});expect(await f.activity.read()).toEqual({status:'failed'});
  expect((await f.activity.read()).status).toBe('accepted');expect(f.authorize).toHaveBeenCalledTimes(4);
});
it('rejects accessors, unknown authority and invalid counts before publishing metadata',async()=>{
  const f=fixture();let accessed=false;
  for(const state of [{...f.state,provider:'foreign'},{...f.state,steering:-1},{...f.state,followUp:10001},{...f.state,nextTurn:NaN},{...f.state,get idle(){accessed=true;return true;}}]){
    f.read.mockReturnValueOnce(state);expect(await f.activity.read()).toEqual({status:'failed'});
  }
  expect(accessed).toBe(false);
});
it.each(['owner','caller'] as const)('withdraws pending activity reads and drains late failures (%s)',async kind=>{
  const f=fixture(),caller=new AbortController();let reject!:(error:Error)=>void;
  f.authorize.mockImplementation(()=>new Promise((_resolve,no)=>{reject=no;}));const pending=f.activity.read({signal:caller.signal});(kind==='owner'?f.lifetime:caller).abort();expect(await pending).toEqual({status:'cancelled'});reject(Error('late'));await new Promise(resolve=>setTimeout(resolve,0));expect(f.read).not.toHaveBeenCalled();
});
it('refuses relative host scope without acquiring a runtime',()=>{
  const f=fixture();expect(()=>createExtensionHostActivity({...f.options,scope:{sessionId:'session',cwd:'relative'}})).toThrow('Invalid host scope');
});
