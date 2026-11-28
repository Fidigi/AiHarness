import { expect, it, vi } from 'vitest';
import { SessionManager } from '@ai-harness/core';

it.each(['refused','stale','cancelled'] as const)('checks native host admission inside the final mutation (%s)',async mode=>{
  const manager=new SessionManager(),session=await manager.create({cwd:'/workspace',messages:[
    {id:'tree-root',role:'user',content:'Root',timestamp:new Date()},
    {id:'tree-later',role:'assistant',content:'Later',timestamp:new Date()},
  ]}),controller=new AbortController(),commit=vi.fn();
  const before=session.activeLeafId;let entered!:()=>void,release!:(value:boolean)=>void;
  const ready=new Promise<void>(resolve=>{entered=resolve;}),authorization=new Promise<boolean>(resolve=>{release=resolve;});
  const pending=manager.navigateTree(session.id,'tree-root',{summarize:false,signal:controller.signal},{authorize:()=>{entered();return authorization;},commit});
  await ready;if(mode==='stale')session.cwd='/foreign';if(mode==='cancelled')controller.abort();release(mode!=='refused');
  expect((await pending).status).toBe(mode==='stale'?'stale':'cancelled');expect(commit).not.toHaveBeenCalled();expect(session.activeLeafId).toBe(before);
});

for (const kind of ['custom_message', 'branch_summary'] as const) {
  it(`orders a ${kind} after its known root parent despite clock regression`, async () => {
    const manager = new SessionManager();
    const session = await manager.create({ messages: [{ id: 'future-root', role: 'user', content: 'Root',
      timestamp: new Date(Date.now() + 3_600_000) }] });
    if (kind === 'custom_message') {
      await manager.appendCustomEntry(session.id, 'state', { private: true });
      await manager.appendCustomMessage(session.id, 'notice', 'Useful context', { display: false });
    } else await manager.addBranchSummary(session.id, 'Useful context', 'Named');
    expect(manager.getEffectiveContext(session.id).map(entry => entry.type === 'message' ? entry.content : ''))
      .toEqual(['Root', kind === 'custom_message' ? '[Custom Message: notice]\nUseful context' : '[Branch Summary: Named]\nUseful context']);
  });
}
