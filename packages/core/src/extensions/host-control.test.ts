import { expect, it, vi } from 'vitest';
import { createExtensionHostControl, type ExtensionHostMessage, type ExtensionHostControlOptions } from '../index.js';

function fixture() {
  const owner=new AbortController(), authorize=vi.fn<ExtensionHostControlOptions['authorize']>(async()=>true), send=vi.fn<ExtensionHostControlOptions['send']>(async()=>true), stop=vi.fn<ExtensionHostControlOptions['stop']>(async()=>true);
  const scope={sessionId:'session',cwd:'/workspace'};
  return {owner,authorize,send,stop,scope,control:createExtensionHostControl({scope,signal:owner.signal,authorize,send,stop})};
}
it('captures a frozen scope and callbacks, copies messages before authorization and returns admission rather than model results',async()=>{
  const f=fixture();let release!:(value:boolean)=>void;
  f.authorize.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));
  const message:ExtensionHostMessage={kind:'user',content:'original',delivery:'steer'},pending=f.control.send(message);
  message.content='changed';f.scope.sessionId='foreign';expect(Object.isFrozen(f.control.scope)).toBe(true);
  release(true);expect(await pending).toEqual({status:'accepted'});
  expect(f.send).toHaveBeenCalledWith({kind:'user',content:'original',delivery:'steer'},{sessionId:'session',cwd:'/workspace'},expect.any(AbortSignal));
  expect(Object.isFrozen(f.send.mock.calls[0]![0])).toBe(true);
});
it.each([
  {kind:'custom',type:'review:note',content:'quiet',triggerTurn:false},
  {kind:'custom',type:'review:turn',content:'billable',triggerTurn:true},
  {kind:'custom',type:'review:next',content:'later',delivery:'nextTurn'},
  {kind:'user',content:'later',delivery:'followUp'},
])('preserves native message provenance/delivery without starting a model itself: %j',async message=>{
  const f=fixture();expect(await f.control.send(message as ExtensionHostMessage)).toEqual({status:'accepted'});expect(f.send.mock.calls[0]![0]).toEqual(message);
});
it('detaches custom journal details before waiting for authorization', async () => {
  const f = fixture(), details = { note: { text: 'original' } };
  let release!: (allowed: boolean) => void;
  f.authorize.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const pending = f.control.send({ kind:'custom', type:'review:note', content:'model text', display:false, details });
  details.note.text = 'changed';
  release(true);
  expect(await pending).toEqual({status:'accepted'});
  expect(f.send.mock.calls[0]?.[0]).toMatchObject({display:false,details:{note:{text:'original'}}});
});
it('refuses invalid/accessor/oversized messages without invoking authorization, send or stop',async()=>{
  const f=fixture();let accessed=false;
  const invalid=[undefined,null,{}, {kind:'user',content:'x',delivery:'nextTurn'}, {kind:'user',content:'x',sessionId:'foreign'},
    {kind:'custom',type:'bad type',content:'x'}, {kind:'custom',type:'ok',content:'x',triggerTurn:'yes'},
    {kind:'user',content:'x',display:false}, {kind:'custom',type:'ok',content:'x',display:'false'},
    {kind:'custom',type:'ok',content:'x',details:'x'.repeat(65536)},
    {kind:'custom',type:'ok',content:'x',details:{get note(){accessed=true;return 'no';}}},
    {kind:'user',content:' '},{kind:'user',content:'x\0y'},{kind:'user',content:'x'.repeat(65536)},
    {kind:'user',get content(){accessed=true;return 'no';}}];
  for(const message of invalid)expect(await f.control.send(message as ExtensionHostMessage)).toEqual({status:'refused'});
  expect(accessed).toBe(false);expect(f.authorize).not.toHaveBeenCalled();expect(f.send).not.toHaveBeenCalled();expect(f.stop).not.toHaveBeenCalled();
});
it('reauthorizes each operation and exposes fixed refusal/failure states',async()=>{
  const f=fixture();f.authorize.mockResolvedValueOnce(false);expect(await f.control.stop()).toEqual({status:'refused'});expect(f.stop).not.toHaveBeenCalled();
  f.stop.mockResolvedValueOnce(false);expect(await f.control.stop()).toEqual({status:'refused'});
  f.stop.mockRejectedValueOnce(new Error('PRIVATE_HOST_FAILURE'));expect(await f.control.stop()).toEqual({status:'failed'});
  expect(await f.control.stop()).toEqual({status:'accepted'});expect(f.authorize).toHaveBeenCalledTimes(4);
});
it.each(['owner','caller'] as const)('cancels pending authorization and drains late rejections (%s)',async kind=>{
  const f=fixture(),caller=new AbortController();let reject!:(error:Error)=>void;
  f.authorize.mockImplementation(()=>new Promise((_resolve,no)=>{reject=no;}));
  const pending=f.control.send({kind:'user',content:'not admitted'},{signal:caller.signal});
  (kind==='owner'?f.owner:caller).abort();expect(await pending).toEqual({status:'cancelled'});reject(new Error('late'));
  await new Promise(resolve=>setTimeout(resolve,0));expect(f.send).not.toHaveBeenCalled();
});
it('passes cancellation through dispatch without claiming rollback of admitted effects',async()=>{
  const f=fixture();let finish!:(value:boolean)=>void;
  f.send.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=f.control.send({kind:'user',content:'pending'});await vi.waitFor(()=>expect(f.send).toHaveBeenCalled());
  f.owner.abort();expect(await pending).toEqual({status:'cancelled'});expect(f.send.mock.calls[0]![2].aborted).toBe(true);finish(true);
  expect(await f.control.stop()).toEqual({status:'cancelled'});expect(f.stop).not.toHaveBeenCalled();
});
it('copies and freezes native rich input before awaits and uses block text as canonical input',async()=>{
  const f=fixture();let release!:(accepted:boolean)=>void;f.authorize.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const image={type:'image' as const,mediaType:'image/png',url:'data:image/png;base64,AA=='};
  const pending=f.control.send({kind:'user',content:'compat',blocks:[{type:'text',text:'RICH_INPUT'},image]});image.url='mutated';release(true);expect(await pending).toEqual({status:'accepted'});
  const sent=f.send.mock.calls[0]![0];expect(sent.content).toBe('RICH_INPUT');expect(sent.blocks).toContainEqual(expect.objectContaining({url:'data:image/png;base64,AA=='}));expect(Object.isFrozen(sent.blocks)).toBe(true);expect(Object.isFrozen(sent.blocks![0])).toBe(true);
  expect(await f.control.send({kind:'custom',type:'media:only',content:'',blocks:[{type:'image',mediaType:'image/png',url:'data:image/png;base64,AA=='}]})).toEqual({status:'accepted'});expect(f.send.mock.calls[1]![0]).toMatchObject({kind:'custom',type:'media:only',content:'[Image]'});
});
it('rejects unsupported rich authority, accessors and aggregate input overflow before authorization',async()=>{
  const f=fixture();let accessed=false;for(const blocks of [[{type:'reasoning',text:'private'}],[{type:'text',text:'x',provider:'foreign'}],[{type:'image',mediaType:'image/png',url:'https://example.invalid/x'}],[{type:'text',get text(){accessed=true;return 'no';}}],[{type:'text',text:'x'.repeat(65536)}],[{type:'image',mediaType:'image/png',url:'data:image/png;base64,'+'A'.repeat(4*1024*1024)}],Array.from({length:65},()=>({type:'text',text:'x'}))])expect(await f.control.send({kind:'user',content:'x',blocks:blocks as never})).toEqual({status:'refused'});
  expect(accessed).toBe(false);expect(f.authorize).not.toHaveBeenCalled();expect(f.send).not.toHaveBeenCalled();
});

it('supplies MCP refresh only when composed, snapshots the callback and uses fresh owned authorization',async()=>{
  const f=fixture();expect(f.control.refreshMcp).toBeUndefined();
  const refreshMcp=vi.fn(async()=>true),options={scope:f.scope,signal:f.owner.signal,authorize:f.authorize,send:f.send,stop:f.stop,refreshMcp};const control=createExtensionHostControl(options);options.refreshMcp=vi.fn(async()=>false);
  expect(await control.refreshMcp!()).toEqual({status:'accepted'});expect(refreshMcp).toHaveBeenCalledWith(f.scope,expect.any(AbortSignal));expect(f.send).not.toHaveBeenCalled();expect(f.stop).not.toHaveBeenCalled();
  f.authorize.mockResolvedValueOnce(false);expect(await control.refreshMcp!()).toEqual({status:'refused'});expect(refreshMcp).toHaveBeenCalledTimes(1);
  f.owner.abort();expect(await control.refreshMcp!()).toEqual({status:'cancelled'});
});
it('withdraws a pending MCP refresh on caller cancellation without claiming transport rollback',async()=>{
  const f=fixture(),caller=new AbortController();let finish!:(value:boolean)=>void;
  const refreshMcp=vi.fn<NonNullable<ExtensionHostControlOptions['refreshMcp']>>(()=>new Promise(resolve=>{finish=resolve;}));const control=createExtensionHostControl({scope:f.scope,signal:f.owner.signal,authorize:f.authorize,send:f.send,stop:f.stop,refreshMcp});
  const pending=control.refreshMcp!({signal:caller.signal});await vi.waitFor(()=>expect(refreshMcp).toHaveBeenCalledOnce());caller.abort();expect(await pending).toEqual({status:'cancelled'});expect(refreshMcp.mock.calls[0]![1].aborted).toBe(true);finish(true);
});

it('requires an explicit absolute host scope',()=>{
  const f=fixture();expect(()=>createExtensionHostControl({scope:{sessionId:'s',cwd:'relative'},signal:f.owner.signal,authorize:f.authorize,send:f.send,stop:f.stop})).toThrow('Invalid host scope');
});
