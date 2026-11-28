import { expect, it } from 'vitest';
import { ExtensionRegistry, SessionManager, normalizeExtensionShortcut, type ExtensionRuntimeContext } from '../index.js';
const context:ExtensionRuntimeContext={sessionManager:new SessionManager(),currentSessionId:'owned',cwd:'/workspace',notify(){}};
it('normalizes native chords and refuses bare typing, submit/exit and ambiguous chords',()=>{
  expect(normalizeExtensionShortcut('CTRL+ALT+K')).toBe('alt+ctrl+k');expect(normalizeExtensionShortcut('F6')).toBe('f6');
  for(const key of ['k','shift+a','shift+1','enter','ctrl+c','alt+ctrl+d','escape','ctrl+ctrl+k','meta+k','f25'])expect(()=>normalizeExtensionShortcut(key)).toThrow();
});
it('withdraws an ignored shortcut on disposal and same-owner unload without invoking stale registrations',async()=>{
  const registry=new ExtensionRegistry();let dispose!:()=>void,entered!:()=>void,calls=0;
  const ready=new Promise<void>(resolve=>{entered=resolve;});
  await registry.load('keys',api=>{dispose=api.registerShortcut('f6',{description:'Owned shortcut',handler:async()=>{calls++;entered();await new Promise<void>(()=>{});}});});
  expect(registry.getShortcuts()).toEqual([{chord:'f6',description:'Owned shortcut',extensionId:'keys'}]);
  const stale=registry.getShortcut('f6')!;expect(Object.isFrozen(stale)).toBe(true);const pending=stale.handler(context);const rejected=expect(pending).rejects.toBeDefined();await ready;dispose();await rejected;expect(registry.getShortcut('f6')).toBeUndefined();expect(registry.getShortcuts()).toEqual([]);
  await registry.unload('keys');await registry.load('keys',api=>{api.registerShortcut('f6',{description:'Replacement',handler:()=>{calls++;}});});
  await expect(stale.handler(context)).rejects.toBeDefined();expect(calls).toBe(1);await registry.getShortcut('f6')!.handler(context);expect(calls).toBe(2);await registry.unloadAll();
});
it('combines shortcut caller cancellation without retiring another invocation',async()=>{
  const registry=new ExtensionRegistry(),caller=new AbortController();let entered!:()=>void;
  const ready=new Promise<void>(resolve=>{entered=resolve;});
  await registry.load('keys',api=>{api.registerShortcut('f7',{description:'Caller lifetime',handler:async()=>{entered();await new Promise<void>(()=>{});}});});
  const pending=registry.getShortcut('f7')!.handler(context,caller.signal),rejected=expect(pending).rejects.toBeDefined();await ready;caller.abort();await rejected;expect(registry.getShortcut('f7')).toBeDefined();await registry.unloadAll();
});
