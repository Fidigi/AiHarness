import { expect, it, vi } from 'vitest';
import { ExtensionRegistry, readExtensionCatalogue, createExtensionHostContext } from '../index.js';

it('reads cached contribution metadata without executing mutated package getters or publishing argv values',async()=>{
  const registry=new ExtensionRegistry();let descriptions=0,options=0;
  const command={get description(){descriptions++;return 'Captured description';},usage:'/owned value',handler:()=>''};
  await registry.load('owner',api=>{
    api.registerCommand('owned',command);
    api.registerOption('owned-value',{type:'string',get description(){options++;return 'Option description';},default:'public-default',completions:['one']});
  });
  registry.setOptionValues({'owned-value':'PRIVATE_ARGV_VALUE'});
  const before=[descriptions,options],getter=vi.fn(()=>{throw Error('Must not read package getter');});
  Object.defineProperty(command,'description',{get:getter});
  expect(Object.isFrozen(registry.getCommand('owned'))).toBe(true);
  const result=readExtensionCatalogue(registry);
  expect(result.commands).toEqual([{name:'owned',description:'Captured description',usage:'/owned value',extensionId:'owner',source:'extension'}]);
  expect(result.options[0]).toMatchObject({name:'owned-value',default:'public-default'});expect(result.models).toBeNull();expect(result.modelPatterns).toEqual([]);
  expect(JSON.stringify(result)).not.toContain('PRIVATE_ARGV_VALUE');expect(getter).not.toHaveBeenCalled();expect([descriptions,options]).toEqual(before);
  expect(Object.isFrozen(result.options[0].completions)).toBe(true);await registry.unload('owner');expect(readExtensionCatalogue(registry).commands).toEqual([]);expect(result.commands).toHaveLength(1);
});
it('follows actual disambiguated command names and first option ownership across unload',async()=>{
  const registry=new ExtensionRegistry();
  for(const owner of ['first','second'])await registry.load(owner,api=>{api.registerCommand('shared',{description:owner,handler:()=>owner});api.registerOption('shared-option',{type:'boolean',description:owner,default:false});},undefined,{packageContributions:true});
  const before=readExtensionCatalogue(registry);expect(before.commands.map(row=>row.name)).toEqual(['shared:1','shared:2']);expect(before.options[0].extensionId).toBe('first');
  await registry.unload('first');const after=readExtensionCatalogue(registry);expect(after.commands).toEqual([{name:'shared',description:'second',extensionId:'second',source:'extension'}]);expect(after.options[0].extensionId).toBe('second');expect(before.commands).toHaveLength(2);await registry.unloadAll();
});
it('owns nested catalogue data before waiting for final native authorization',async()=>{
  const signal=new AbortController().signal,commands=[{name:'initial',description:'Original',source:'extension' as const}],catalogue={commands,options:[],models:null,modelPatterns:[]};
  let calls=0,entered!:()=>void,release!:(value:boolean)=>void;
  const ready=new Promise<void>(resolve=>{entered=resolve;}),gate=new Promise<boolean>(resolve=>{release=resolve;});
  const context=createExtensionHostContext({scope:{sessionId:'owned',cwd:'/workspace'},signal,authorize:()=>++calls===1?true:(entered(),gate),read:()=>({tokens:0,contextWindow:null,catalogue})});
  const pending=context.read();await ready;commands[0].name='changed';release(true);const result=await pending;
  expect(result.status).toBe('accepted');if(result.status==='accepted')expect(result.state.catalogue!.commands[0].name).toBe('initial');
});
it('owns and freezes cached scoped models before final authorization and rejects executable catalogue data',async()=>{
  const registry=new ExtensionRegistry(),scope={sessionId:'owned',cwd:'/workspace'},signal=new AbortController().signal;
  const models=[{provider:'mock',id:'scoped',name:'Scoped model'}],catalogue=readExtensionCatalogue(registry,models,['mock/scoped']);models[0].name='changed';
  expect(catalogue.models![0].name).toBe('Scoped model');expect(Object.isFrozen(catalogue.models![0])).toBe(true);
  const context=createExtensionHostContext({scope,signal,authorize:()=>true,read:()=>({tokens:0,contextWindow:null,catalogue})});
  const result=await context.read();expect(result.status).toBe('accepted');if(result.status==='accepted')expect(Object.isFrozen(result.state.catalogue!.commands)).toBe(true);
  let accessed=false;const bad={commands:[],options:[],get models(){accessed=true;return[];},modelPatterns:[]};
  expect(()=>readExtensionCatalogue(registry,bad as never)).toThrow();expect(accessed).toBe(false);
});
