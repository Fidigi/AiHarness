import { expect,it,vi } from 'vitest';
import { ExtensionRegistry,type ExtensionAPI,type ExtensionMarkdownHost } from '../index.js';
async function fixture(){const registry=new ExtensionRegistry();let api!:ExtensionAPI;await registry.load('display',value=>{api=value;});const controller=new AbortController(),authorize=vi.fn(()=>true),host:ExtensionMarkdownHost={scope:{sessionId:'owned',cwd:'/workspace'},signal:controller.signal,authorize};return{registry,api,controller,host,authorize};}
it('renders only on explicit active admission, with immutable scoped events and inert bounded output',async()=>{
 const f=await fixture(),seen:string[]=[];f.api.registerMarkdownRenderer(event=>{expect(Object.isFrozen(event)).toBe(true);expect(event.cwd).toBe('/workspace');seen.push(event.text);return event.text+' display';});f.api.registerMarkdownRenderer(event=>event.text+' second');
 const revision=f.registry.getMarkdownRevision();expect(seen).toEqual([]);expect(f.registry.getMarkdownRevision()).toBe(revision);
 expect(await f.registry.renderMarkdown('Original',f.host)).toEqual({text:'Original display second',revision});expect(seen).toEqual(['Original']);await f.registry.unloadAll();
});
it('retires a registration when native invalidation synchronously unloads its owner',async()=>{
 const f=await fixture();let closing=false,retiring:Promise<boolean>|undefined;const detach=f.registry.onMarkdownChange(()=>{if(!closing){closing=true;retiring=f.registry.unload('display');}});f.api.registerMarkdownRenderer(()=> 'Old');await retiring;detach();await f.registry.load('replacement',api=>{api.registerMarkdownRenderer(()=> 'Fresh');});expect((await f.registry.renderMarkdown('Original',f.host))?.text).toBe('Fresh');await f.registry.unloadAll();
});
it('owns tool display identity and isolates private callback failures',async()=>{
 const f=await fixture();const dispose=f.api.registerMarkdownRenderer(event=>{expect(event.kind).toBe('tool');expect(event.name).toBe('native_tool');return 'Tool display';});expect((await f.registry.renderMarkdown('Tool raw',{...f.host,kind:'tool',name:'native_tool'}))?.text).toBe('Tool display');dispose();f.api.registerMarkdownRenderer(()=>{throw Error('PRIVATE_TOKEN');});expect(await f.registry.renderMarkdown('Original',f.host)).toBeUndefined();await f.registry.unloadAll();
});
it('withdraws ignored callbacks, observes late failure and never regrants a same-ID owner',async()=>{
 const f=await fixture();let entered!:()=>void,reject!:(error:Error)=>void;const ready=new Promise<void>(resolve=>{entered=resolve;});let retainedSignal!:AbortSignal;
 f.api.registerMarkdownRenderer(event=>{retainedSignal=event.signal;entered();return new Promise((_resolve,no)=>{reject=no;});});const pending=f.registry.renderMarkdown('Original',f.host);await ready;await f.registry.unload('display');expect(await pending).toBeUndefined();expect(retainedSignal.aborted).toBe(true);reject(Error('PRIVATE_RENDERER_ERROR'));
 await f.registry.load('display',api=>{api.registerMarkdownRenderer(()=> 'New');});expect(()=>f.api.registerMarkdownRenderer(()=> 'Stale')).toThrow();expect((await f.registry.renderMarkdown('Original',f.host))?.text).toBe('New');await f.registry.unloadAll();
});
it('withdraws an ignored authorization on registration removal and keeps revision reads passive',async()=>{
 const f=await fixture(),handler=vi.fn(()=> 'Display');const dispose=f.api.registerMarkdownRenderer(handler);let entered!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;});f.host.authorize=()=>{entered();return new Promise(()=>{});};const pending=f.registry.renderMarkdown('Original',f.host);await ready;dispose();expect(await pending).toBeUndefined();expect(handler).not.toHaveBeenCalled();const revision=f.registry.getMarkdownRevision();dispose();expect(f.registry.getMarkdownRevision()).toBe(revision);await f.registry.unloadAll();
});
it.each([{name:'escape',output:'\x1b[31m'},{name:'control',output:'\x00'},{name:'oversize',output:'x'.repeat(1024*1024+1)},{name:'controller',output:{controller:{}}}])('refuses $name output without failing model data',async({output})=>{
 const f=await fixture();f.api.registerMarkdownRenderer(()=>output as never);expect(await f.registry.renderMarkdown('Original',f.host)).toBeUndefined();await f.registry.unloadAll();
});
it('reauthorizes before the next callback and returns no transformed text on trust withdrawal',async()=>{
 const f=await fixture(),second=vi.fn(()=> 'Late');f.api.registerMarkdownRenderer(()=>{f.authorize.mockReturnValue(false);return 'First';});f.api.registerMarkdownRenderer(second);expect(await f.registry.renderMarkdown('Original',f.host)).toBeUndefined();expect(second).not.toHaveBeenCalled();await f.registry.unloadAll();
});
