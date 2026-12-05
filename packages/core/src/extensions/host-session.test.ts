import { expect, it, vi } from 'vitest';
import { createExtensionHostSession, type ExtensionHostSessionOptions } from '../index.js';
function fixture() {
  const lifetime=new AbortController(),epoch=new AbortController(),scope={sessionId:'source',cwd:'/workspace'};
  const authorize=vi.fn<ExtensionHostSessionOptions['authorize']>(()=>true);
  const apply=vi.fn<ExtensionHostSessionOptions['apply']>((_action,_scope,_signal,commit)=>{commit();return 'target';});
  const options:ExtensionHostSessionOptions={scope,signal:lifetime.signal,scopeSignal:epoch.signal,authorize,apply};
  return{lifetime,epoch,scope,authorize,apply,options,session:createExtensionHostSession(options)};
}
it.each(['settled','replacement','withdrawn','denied'] as const)('observes only captured agent settlement: %s',async outcome=>{
 const f=fixture();expect(f.session.waitForIdle).toBeUndefined();let finish!:()=>void;const work=new Promise<void>(r=>finish=r);let current:Promise<void>|undefined=work;
 const host=createExtensionHostSession({...f.options,capturePending:()=>current});const waiting=host.waitForIdle!();
 if(outcome==='withdrawn'){f.epoch.abort();expect(await waiting).toEqual({status:'cancelled'});finish();return;}
 if(outcome==='denied')f.authorize.mockReturnValue(false);
 current=outcome==='replacement'?new Promise(()=>{}):undefined;finish();
 expect(await waiting).toEqual(outcome==='settled'?{status:'accepted',sessionId:'source'}:{status:'refused'});expect(f.apply).not.toHaveBeenCalled();
});
it('captures scope and owns a command action before awaiting authorization',async()=>{
  const f=fixture();f.scope.cwd='/foreign';let release!:(value:boolean)=>void;
  f.authorize.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));const action={kind:'switch' as const,sessionId:'original'};
  const pending=f.session.apply(action);action.sessionId='changed';release(true);
  expect(await pending).toEqual({status:'accepted',sessionId:'target'});
  expect(f.apply).toHaveBeenCalledWith({kind:'switch',sessionId:'original'},{sessionId:'source',cwd:'/workspace'},expect.any(AbortSignal),expect.any(Function));
  expect(Object.isFrozen(f.apply.mock.calls[0][0])).toBe(true);
});
it('rejects executable/path/foreign actions before native work and fixes private errors',async()=>{
  const f=fixture();let accessed=false;
  for(const action of [{kind:'reload',cwd:'/other'},{kind:'clone',sessionId:'foreign'},{kind:'clone',title:'foreign'},{kind:'compact',model:'foreign'},{kind:'navigate',entryId:'native',summarize:'true'},{kind:'navigate',entryId:'../foreign'},{kind:'navigate',entryId:'native',instructions:'not authorized'},{kind:'new',cwd:'/other'},{kind:'switch',sessionId:'../foreign'},{kind:'switch',sessionId:'..'},{kind:'switch',get sessionId(){accessed=true;return 'target';}}]){
    expect(await f.session.apply(action as never)).toEqual({status:'refused'});
  }
  expect(f.apply).not.toHaveBeenCalled();expect(accessed).toBe(false);
  f.apply.mockImplementationOnce(()=>{throw Error('PRIVATE_SESSION');});expect(await f.session.apply({kind:'new'})).toEqual({status:'failed'});
});
it('withdraws an ignored authorization with the old scope but permits its own admitted navigation result',async()=>{
  const f=fixture();let reject!:(error:Error)=>void;
  f.authorize.mockImplementationOnce(()=>new Promise((_resolve,no)=>{reject=no;}));const pending=f.session.apply({kind:'new'});f.epoch.abort();
  expect(await pending).toEqual({status:'cancelled'});reject(Error('late'));expect(f.apply).not.toHaveBeenCalled();
  const fresh=fixture();fresh.apply.mockImplementationOnce((_action,_scope,_signal,commit)=>{commit();fresh.epoch.abort();return 'new-session';});
  expect(await fresh.session.apply({kind:'new'})).toEqual({status:'accepted',sessionId:'new-session'});
  expect(await fresh.session.apply({kind:'new'})).toEqual({status:'cancelled'});
});
it('owns an exact entry target without admitting summary or session retargeting fields',async()=>{
  const f=fixture();expect(await f.session.apply({kind:'navigate',entryId:'entry-id'})).toEqual({status:'accepted',sessionId:'target'});
  expect(f.apply.mock.calls[0][0]).toEqual({kind:'navigate',entryId:'entry-id'});
  expect(await f.session.apply({kind:'clone'})).toEqual({status:'accepted',sessionId:'target'});expect(f.apply.mock.calls[1][0]).toEqual({kind:'clone'});
  expect((await f.session.apply({kind:'compact',instructions:'Keep decisions'})).status).toBe('accepted');
  expect((await f.session.apply({kind:'navigate',entryId:'entry-id',summarize:true,instructions:'Keep decisions'})).status).toBe('accepted');
});
it('owns fork-before targets and detached selected text without granting paths or submission',async()=>{
 const f=fixture();f.apply.mockImplementationOnce(()=>({sessionId:'source',text:'!inert\\n/selected'}));
 expect(await f.session.apply({kind:'forkBefore',entryId:'user-entry'})).toEqual({status:'accepted',sessionId:'source',text:'!inert\\n/selected'});
 f.apply.mockImplementationOnce(()=>({sessionId:'copy',text:'Selected'}));expect(await f.session.apply({kind:'fork',entryId:'user-entry'})).toEqual({status:'accepted',sessionId:'copy',text:'Selected'});
 for(const value of [{kind:'fork',entryId:'user',cwd:'/foreign'},{kind:'fork',entryId:'user',before:false},{kind:'forkBefore',entryId:'../foreign'},{kind:'forkBefore',entryId:'user',submit:true},{kind:'forkBefore',entryId:'user',summarize:true}])expect(await f.session.apply(value as never)).toEqual({status:'refused'});
});
it('does not renew a reloaded owner even when native reload was already admitted',async()=>{
 const f=fixture();let finish!:(value:string)=>void,committed=false;
 f.apply.mockImplementation((_action,_scope,_signal,commit)=>{commit();committed=true;return new Promise(resolve=>{finish=resolve;});});
 const pending=f.session.apply({kind:'reload'});await vi.waitFor(()=>expect(committed).toBe(true));f.lifetime.abort();expect(await pending).toEqual({status:'cancelled'});finish('source');expect(await f.session.apply({kind:'reload'})).toEqual({status:'cancelled'});
});
it('retains owner cancellation after native commit without claiming rollback',async()=>{
  const f=fixture();let accepted=false,finish!:(value:string)=>void;
  f.apply.mockImplementation((_action,_scope,_signal,commit)=>{commit();accepted=true;return new Promise(resolve=>{finish=resolve;});});
  const pending=f.session.apply({kind:'new'});await vi.waitFor(()=>expect(accepted).toBe(true));f.lifetime.abort();
  expect(await pending).toEqual({status:'cancelled'});finish('accepted-storage');
});
