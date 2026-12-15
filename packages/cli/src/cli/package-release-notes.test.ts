import { expect, it, vi } from 'vitest';
import type { PluginService } from '@ai-harness/core';
import { presentPackageReleaseNotes } from './package-release-notes.js';

function fixture() {
  const initializeReleaseNotes=vi.fn(async()=>({packages:[{key:'native-key',receipt:'receipt',packageName:'Publisher',unreadEntries:[{version:'2.0.0',markdown:'## 2.0.0\nBODY\x1b]52;c;unsafe\x07'}]}]}));
  const acknowledgeReleaseNotes=vi.fn(async()=>({}));
  return {initializeReleaseNotes,acknowledgeReleaseNotes,service:{initializeReleaseNotes,acknowledgeReleaseNotes} as unknown as PluginService};
}
it('acknowledges only after awaited, control-filtered presentation', async()=>{
  const f=fixture(),order:string[]=[];
  f.acknowledgeReleaseNotes.mockImplementation(async()=>{order.push('ack');return{};});
  const write=vi.fn(async(text:string)=>{expect(text).toContain('BODY');expect(text).not.toContain('\x1b');order.push('write');});
  await presentPackageReleaseNotes({service:f.service,cwd:'/synthetic',fresh:true,condensed:false,write});
  expect(order).toEqual(['write','ack']);expect(f.acknowledgeReleaseNotes).toHaveBeenCalledWith({cwd:'/synthetic',key:'native-key',receipt:'receipt'});
});
it('keeps resumed sessions silent and does not acknowledge failed output',async()=>{
  const f=fixture(),write=vi.fn(async()=>{throw new Error('Output failed');});
  await presentPackageReleaseNotes({service:f.service,cwd:'/synthetic',fresh:false,condensed:false,write});expect(f.initializeReleaseNotes).not.toHaveBeenCalled();
  await expect(presentPackageReleaseNotes({service:f.service,cwd:'/synthetic',fresh:true,condensed:false,write})).rejects.toThrow('Output failed');expect(f.acknowledgeReleaseNotes).not.toHaveBeenCalled();
});
it('condenses to package/version metadata without body text',async()=>{
  const f=fixture(),write=vi.fn(async(_text:string)=>{});
  await presentPackageReleaseNotes({service:f.service,cwd:'/synthetic',fresh:true,condensed:true,write});
  expect(write).toHaveBeenCalledWith('Package notes: Publisher (2.0.0)');
});
