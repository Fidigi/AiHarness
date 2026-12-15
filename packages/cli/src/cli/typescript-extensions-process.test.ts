import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { spawn as spawnPty } from 'node-pty';
import { PluginService, ProjectTrustManager, WorkspaceManager } from '@ai-harness/core';
import { describe, expect, it, vi } from 'vitest';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const core = fileURLToPath(new URL('../../../core/dist/index.js', import.meta.url));
type Source = 'global' | 'project' | 'settings' | 'environment' | 'package' | 'explicit';
type Record = { kind: string; value?: string; flag?: boolean; tools?: string[]; core?: boolean };
async function fixture(source: Source) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-typed-process-'));
  const cwd = path.join(root, 'project'); const agent = path.join(root, 'agent'); const trace = path.join(root, 'trace');
  const directory = source === 'global' ? path.join(agent, 'extensions') : source === 'project' ? path.join(cwd, '.ai-harness/extensions')
    : source === 'settings' ? path.join(agent, 'configured') : source === 'package' ? path.join(cwd, 'package/src') : path.join(root, 'explicit');
  const entry = path.join(directory, 'entry.ts'); const helper = path.join(directory, 'support/value.ts');
  const file = async (name: string, body: string) => { await mkdir(path.dirname(name), { recursive: true }); await writeFile(name, body); };
  await mkdir(cwd, { recursive: true }); await mkdir(agent, { recursive: true });
  const body = `import type { ExtensionAPI } from '@ai-harness/core';
    import { BUILTIN_EXTENSION_NAMES, MockProvider } from '@ai-harness/core'; import { value } from './support/value';
    import { appendFileSync } from 'node:fs';
    const record = (value: unknown) => appendFileSync(${JSON.stringify(trace)}, JSON.stringify(value)+'\\n');
    ${source === 'package' ? `class PackageProvider extends MockProvider {
      calls = 0;
      async streamChat(messages: any[], _chunk: any, complete: any, _error: any, options: any) {
        if (!options.tools.some((tool: any) => tool.name === 'typed_docs')) throw new Error('Package tool not dispatched');
        record({kind:'physical',value:String(this.calls)});
        if (this.calls++ === 0) complete({content:'',toolCalls:[{id:'package-call',name:'typed_docs',input:{}}]});
        else {
          if (!messages.some(message => message.role === 'tool' && message.toolCallId === 'package-call' && message.content === '7')) throw new Error('Package result not delivered');
          complete({content:'PACKAGE_FINISH'});
        }
      }
    }` : ''}
    enum Phase { Ready = 7 } class Box { constructor(public text: string) {} }
    record({kind:'import'});
    export default (api: ExtensionAPI) => {
      record({kind:'factory'}); api.registerOption('typed-probe', {type:'boolean',description:'Typed probe',default:false});
      ${source === 'package' ? `api.registerProvider('package-probe', {defaultConfig:{model:'mock-model'},create:config=>new PackageProvider(config)});` : ''}
      api.registerTool({name:'typed_docs',description:'Typed documentation',parameters:{type:'object'},execute:()=>{record({kind:'tool'});return {content:String(Phase.Ready)};}});
      api.before('before:provider', data => {record({kind:'turn',value:new Box(value).text,flag:api.getOption('typed-probe'),core:Object.isFrozen(BUILTIN_EXTENSION_NAMES),tools:(data.options.tools??[]).map(tool=>tool.name)});});
    };`;
  await file(entry, body); await file(helper, 'export const value: string = "first";');
  await file(path.join(directory, 'entry.d.ts'), 'declare const api: unknown;');
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_EXTENSIONS: source === 'environment' ? entry : '', NO_COLOR: '1' };
  if (source === 'settings') await file(path.join(agent, 'settings.json'), JSON.stringify({ extensions: ['configured/**/entry.ts'] }));
  if (source === 'package') {
    const pkg = path.join(cwd, 'package');
    await file(path.join(pkg, 'package.json'), JSON.stringify({name:'@fixture/typed-extension',version:'1.0.0',type:'module',aiHarness:{extensions:['src/*','!src/ignored.ts'],skills:[],prompts:[],themes:[]}}));
    await file(path.join(directory, 'ignored.ts'), 'throw new Error("Excluded package module executed");');
    await file(path.join(pkg, 'extensions/index.mjs'), 'throw new Error("Undeclared conventional module executed");');
    await file(path.join(pkg, 'skills/ignored/SKILL.md'), '---\nname: ignored\ndescription: Not selected\n---\nUNSELECTED_SKILL_BODY');
    await file(path.join(pkg, 'prompts/ignored.md'), 'UNSELECTED_PROMPT_BODY');
    await file(path.join(pkg, 'themes/ignored.json'), '{}');
    const workspaces = new WorkspaceManager({allowedRoots:[cwd],defaultCwd:cwd}); await workspaces.initialize();
    const trust = new ProjectTrustManager(path.join(agent, 'trust.json')); await trust.load(); await trust.trust(cwd);
    const plugins = new PluginService(workspaces, trust, path.join(agent, 'plugins.json'), agent); await plugins.load();
    const installed = await run([cli,'package','install',pkg,'--global','--approve','--json'],cwd,env);
    expect(installed,installed.stderr).toMatchObject({code:0,signal:null,stderr:''});
    expect(JSON.parse(installed.stdout).packages[0]?.counts).toEqual({extensions:1,skills:0,prompts:0,themes:0});
    await plugins.load(); expect(await plugins.getEnabledExtensionFiles({cwd})).toEqual([entry]);
    expect(await readFile(trace,'utf8').catch(()=> '')).toBe(''); // Administration never imports factories.
  }
  const records = async (): Promise<Record[]> => (await readFile(trace,'utf8').catch(()=> '')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line) as Record);
  return { root,cwd,agent,entry,helper,env,records,file,body,source,trace };
}
function run(args: string[], cwd: string, env: NodeJS.ProcessEnv, input = '') {
  return new Promise<{code:number|null;signal:NodeJS.Signals|null;stdout:string;stderr:string}>((resolve,reject)=>{
    const child=spawn(process.execPath,args,{cwd,env,stdio:['pipe','pipe','pipe']});let stdout='';let stderr='';
    const timer=setTimeout(()=>child.kill('SIGKILL'),20_000);
    child.stdout.on('data',chunk=>{stdout+=chunk;});child.stderr.on('data',chunk=>{stderr+=chunk;});
    child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal,stdout,stderr});});child.stdin.end(input);
  });
}
async function invoke(test: Awaited<ReturnType<typeof fixture>>, mode: 'print'|'json'|'rpc', flags: string[], trusted=true) {
  const result=await run([cli,trusted?'--approve':'--no-approve','--no-session','--model',test.source==='package'?'package-probe/mock-model':'mock/mock-model',...flags,
    ...(mode==='print'?['--print']:['--mode',mode]),...(mode==='rpc'?[]:['Hello.'])],test.cwd,test.env,
  mode==='rpc'?JSON.stringify({type:'prompt',id:'typed',message:'Hello.'})+'\n':'');
  expect(result,result.stderr).toMatchObject({code:0,signal:null});expect(result.stdout.trim()).not.toBe('');
  if(mode!=='print') for(const line of result.stdout.trim().split('\n')) expect(JSON.parse(line)).toHaveProperty('type');
  return test.records();
}

describe('emitted TypeScript extension startup and ownership',()=>{
  for(const mode of ['print','json','rpc'] as const) for(const source of ['global','project','settings','environment','package','explicit'] as const) for(const contributed of [false,true]) {
    it(`${mode}: ${source} TypeScript with ${contributed?'contributed':'ordinary'} startup`,async()=>{
      const test=await fixture(source);
      try {
        const before = source==='package' ? await readFile(path.join(test.agent,'plugins.json')) : undefined;
        const records=await invoke(test,mode,[...(source==='explicit'?['-e',test.entry]:[]),...(contributed?['--typed-probe']:[])]);
        expect(records.filter(record=>record.kind==='import')).toHaveLength(1);expect(records.filter(record=>record.kind==='factory')).toHaveLength(1);
        const turns=records.filter(record=>record.kind==='turn');expect(turns).toHaveLength(source==='package'?2:1);
        expect(turns[0]).toMatchObject({value:'first',flag:contributed,core:true});expect(turns[0]?.tools).toContain('typed_docs');expect(turns[0]?.tools).toContain('read');
        if(source==='package') {
          expect(records.filter(record=>record.kind==='tool')).toHaveLength(1);
          expect(records.filter(record=>record.kind==='physical').map(record=>record.value)).toEqual(['0','1']);
          expect(await readFile(path.join(test.agent,'plugins.json'))).toEqual(before);
          const configured=await run([cli,'package','configure','@fixture/typed-extension','--global','--approve','--extensions=','--json'],test.cwd,test.env);
          expect(configured,configured.stderr).toMatchObject({code:0,signal:null,stderr:''});
          expect(JSON.parse(configured.stdout).packages[0]?.counts.extensions).toBe(0);
          expect(await test.records()).toEqual(records);
          const suppressed=await run([cli,'--approve','--offline','--no-session','--model','mock/mock-model','--print','Hello.'],test.cwd,test.env);
          expect(suppressed,suppressed.stderr).toMatchObject({code:0,signal:null,stdout:'[Mock AI Response]\n',stderr:''});
          expect(await test.records()).toEqual(records);
        }
      } finally {await rm(test.root,{recursive:true,force:true});}
    },30_000);
  }
  for(const mode of ['print','json','rpc'] as const) {
    it(`${mode}: refuses project TypeScript before any import`,async()=>{
      const test=await fixture('project');try {expect(await invoke(test,mode,[],false)).toEqual([]);}finally{await rm(test.root,{recursive:true,force:true});}
    },30_000);
    it(`${mode}: no-extensions suppresses typed discovery but preserves explicit deduplicated code`,async()=>{
      const test=await fixture('global');try {
        expect(await invoke(test,mode,['--no-extensions'])).toEqual([]);
        const records=await invoke(test,mode,['--no-extensions','-e',test.entry,'-e',test.entry,'--typed-probe']);
        expect(records.filter(record=>record.kind==='import')).toHaveLength(1);expect(records.find(record=>record.kind==='turn')).toMatchObject({value:'first',flag:true,core:true});
      }finally{await rm(test.root,{recursive:true,force:true});}
    },30_000);
  }
  it('real PTY reload refreshes TypeScript dependencies and retains the preceding factory after syntax failure',async()=>{
    const test=await fixture('explicit');let terminal:ReturnType<typeof spawnPty>|undefined;let exited:{exitCode:number;signal?:number}|undefined;
    try {
      terminal=spawnPty(process.execPath,[cli,'--approve','--no-session','--model','mock/mock-model','-e',test.entry,'--typed-probe','--tui-mode','regular','--theme','dark','--name','typed-probe'],{cwd:test.cwd,env:test.env,cols:100,rows:30});
      let output='';terminal.onData(text=>{output+=text;});terminal.onExit(value=>{exited=value;});
      await vi.waitFor(()=>expect(output).toContain('typed-probe: '),{timeout:10_000});
      // PTY delivery may lag input admission: correlate ready with this response/reload, not an older status.
      const prompt=async(count:number)=>{output='';terminal!.write('Hello.\r');await vi.waitFor(async()=>expect((await test.records()).filter(record=>record.kind==='turn')).toHaveLength(count),{timeout:10_000});await vi.waitFor(()=>expect(output).toMatch(/└──────────────[\s\S]*editor ready · Enter send/),{timeout:10_000});await vi.waitFor(()=>expect(output).toContain('typed-probe: '),{timeout:10_000});};
      const reload=async(failed=false)=>{output='';terminal!.write('/reload\r');await vi.waitFor(()=>expect(output).toContain(failed?'TypeScript extension evaluation failed.':'Reloaded '),{timeout:10_000});await vi.waitFor(()=>expect(output).toMatch(failed?/TypeScript extension evaluation failed\.[\s\S]*editor ready · Enter send/:/Reloaded [\s\S]*editor ready · Enter send/),{timeout:10_000});await vi.waitFor(()=>expect(output).toContain('typed-probe: '),{timeout:10_000});};
      await prompt(1);await test.file(test.helper,'export const value: string = "second";');await prompt(2);await reload();await prompt(3);
      await test.file(test.entry,'const source_secret: = "private-source-body"');await reload(true);expect(output).not.toContain('source_secret');expect(output).not.toContain('private-source-body');await prompt(4);
      await test.file(test.entry,test.body);await test.file(test.helper,'export const value: string = "third";');await reload();await prompt(5);
      const turns=(await test.records()).filter(record=>record.kind==='turn');expect(turns.map(record=>record.value)).toEqual(['first','first','second','second','third']);expect(turns.map(record=>record.flag)).toEqual([true,true,true,true,true]);
      terminal.write('/quit\r');await vi.waitFor(()=>expect(exited).toMatchObject({exitCode:0}),{timeout:10_000});
    }finally{if(terminal&&!exited)terminal.kill();await rm(test.root,{recursive:true,force:true});}
  },45_000);
  it.each(['regular','fullscreen','rpc'] as const)('%s package lifecycle keeps admitted bytes until reload/restart and withdraws after real CLI removal',async mode=>{
    const test=await fixture('package'),driver=path.join(test.root,'lifecycle.mjs'),sessions=path.join(test.root,'sessions');
    await test.file(driver,`import assert from 'node:assert/strict';import {appendFileSync} from 'node:fs';import {MockProvider} from '@ai-harness/core';
      class Provider extends MockProvider {async streamChat(messages,_chunk,complete,_error,options){
        const user=messages.filter(message=>message.role==='user').at(-1).content;
        if(user!=='Hello. 1') assert.ok(messages.some(message=>message.role==='assistant'&&message.content==='PROBE_DONE:Hello. 1:7'),'Original session history was not resumed');
        const available=options.tools.some(tool=>tool.name==='typed_docs'),last=messages.at(-1);
        assert.ok(options.tools.some(tool=>tool.name==='read'),'Builtin tools were lost');
        if(available&&last.role!=='tool') complete({content:'',toolCalls:[{id:'lifecycle-'+user,name:'typed_docs',input:{}}]});
        else {const value=available?last.content:'absent';appendFileSync(${JSON.stringify(test.trace)},JSON.stringify({kind:'physical',value,tools:options.tools.map(tool=>tool.name)})+'\\n');complete({content:'PROBE_DONE:'+user+':'+value});}
      }}
      export default api=>api.registerProvider('lifecycle-probe',{defaultConfig:{model:'mock-model'},create:config=>new Provider(config)});`);
    let terminal:ReturnType<typeof spawnPty>|undefined,child:ReturnType<typeof spawn>|undefined;
    let output='',stderr='',exited:{exitCode:number|null}|undefined,count=0;
    const visible=()=>stripVTControlCharacters(output);
    const open=async()=>{
      output='';stderr='';exited=undefined;
      const args=[cli,'--approve','--offline','--no-context-files','--model','lifecycle-probe/mock-model','-e',driver,'--session-dir',sessions,'--session-id','package-lifecycle','--name','package-lifecycle',...(mode==='rpc'?['--mode','rpc']:['--tui-mode',mode,'--theme','dark'])];
      if(mode==='rpc') {
        child=spawn(process.execPath,args,{cwd:test.cwd,env:test.env,stdio:['pipe','pipe','pipe']});
        child.stdout!.on('data',chunk=>{output+=chunk;});child.stderr!.on('data',chunk=>{stderr+=chunk;});child.once('close',code=>{exited={exitCode:code};});
      } else {
        terminal=spawnPty(process.execPath,args,{cwd:test.cwd,env:test.env,cols:180,rows:35});
        terminal.onData(text=>{output+=text;});terminal.onExit(value=>{exited=value;});
        await vi.waitFor(()=>expect(visible()).toContain('editor ready · Enter send'),{timeout:10_000});
      }
    };
    const prompt=async(value:string)=>{
      const message=`Hello. ${++count}`,marker=`PROBE_DONE:${message}:${value}`;output='';
      if(mode==='rpc') child!.stdin!.write(JSON.stringify({type:'prompt',id:String(count),message})+'\n');else terminal!.write(message+'\r');
      await vi.waitFor(async()=>{
        expect(exited,stderr+visible()).toBeUndefined();
        const physical=(await test.records()).filter(record=>record.kind==='physical');expect(physical).toHaveLength(count);expect(physical.at(-1)?.value).toBe(value);
        const text=visible(),start=text.lastIndexOf(marker);expect(start,text).toBeGreaterThanOrEqual(0);
        if(mode==='rpc') expect(output.trim().split('\n').map(line=>JSON.parse(line)).filter(row=>row.type==='agent_settled')).toHaveLength(1);
        else expect(text.indexOf('editor ready · Enter send',start),text).toBeGreaterThan(start);
      },{timeout:10_000});
    };
    const close=async()=>{
      if(mode==='rpc') child!.stdin!.end();else terminal!.write('\u0004');
      await vi.waitFor(()=>expect(exited,stderr+visible()).toMatchObject({exitCode:0}),{timeout:10_000});child=undefined;terminal=undefined;
    };
    const reload=async(expected:number,error?:string)=>{
      output='';terminal!.write('/reload\r');const marker=error??`Reloaded ${expected} extension(s).`;
      await vi.waitFor(()=>{const text=visible(),start=text.lastIndexOf(marker);expect(start,text).toBeGreaterThanOrEqual(0);expect(text.indexOf('editor ready · Enter send',start),text).toBeGreaterThan(start);},{timeout:10_000});
    };
    const updated=test.body.replace('Ready = 7','Ready = 8'),noop1=path.join(test.agent,'extensions/one.mjs'),noop2=path.join(test.agent,'extensions/two.mjs');
    try {
      await open();await prompt('7');await test.file(test.entry,updated);await test.file(test.helper,'export const value: string = "second";');await prompt('7');
      if(mode==='rpc') {await close();await open();await prompt('8');}
      else {
        // /reload reports the whole registry, including the builtin owner. Counts are unique acknowledgements in fullscreen redraws.
        await test.file(noop1,'export default()=>{};');await reload(4);await prompt('8');
        await test.file(test.entry,'const invalid: = 1');await reload(3,'TypeScript extension evaluation failed.');await prompt('absent');
        await test.file(test.entry,updated);
        const manifest=path.join(test.cwd,'package/package.json'),savedManifest=await readFile(manifest);
        await test.file(manifest,'PRIVATE_INVALID_PACKAGE_MANIFEST'.padEnd(256*1024+1,'x'));
        await reload(3,'Enabled plugin package could not be inventoried.');expect(output).not.toContain('PRIVATE_INVALID_PACKAGE_MANIFEST');await prompt('absent');
        await writeFile(manifest,savedManifest);
        await test.file(test.helper,'export const value: string = "third";');await test.file(noop2,'export default()=>{};');await reload(5);await prompt('8');
      }
      const bytes=await readFile(test.entry);
      const removed=await run([cli,'package','remove','@fixture/typed-extension','--global','--approve','--json'],test.cwd,test.env);
      expect(removed,removed.stderr).toMatchObject({code:0,signal:null,stderr:''});expect(JSON.parse(removed.stdout).packages).toEqual([]);expect(await readFile(test.entry)).toEqual(bytes);
      await prompt('8'); // Catalogue removal alone is not executable withdrawal.
      if(mode==='rpc') {await close();await open();}
      else {await rm(noop1);await rm(noop2);await reload(2);}
      await prompt('absent');await close();
      const physical=(await test.records()).filter(record=>record.kind==='physical');
      expect(physical.map(record=>record.value)).toEqual(mode==='rpc'?['7','7','8','8','absent']:['7','7','8','absent','absent','8','8','absent']);
      expect(physical.at(-1)?.tools).not.toContain('typed_docs');expect(physical.at(-1)?.tools).toContain('read');
      expect((await test.records()).filter(record=>record.kind==='tool')).toHaveLength(count-(mode==='rpc'?1:3));
      const turns=(await test.records()).filter(record=>record.kind==='turn');
      expect(turns.map(record=>record.value)).toEqual(mode==='rpc'?['first','first','first','first','second','second','second','second']:['first','first','first','first','second','second','third','third','third','third']);
      expect(await readFile(path.join(sessions,'package-lifecycle.jsonl'),'utf8')).toContain(`PROBE_DONE:Hello. ${count}:absent`);
    } finally {if(!exited){terminal?.kill();child?.kill('SIGKILL');}await rm(test.root,{recursive:true,force:true});}
  },45_000);
  it('actual CLI resolves declarations and temporary packages with retained offline/failure caches and contributed argv',async()=>{
    const test=await fixture('explicit'),bin=path.join(test.root,'bin'),version=path.join(test.root,'version'),log=path.join(test.root,'npm-log'),fail=path.join(test.root,'fail');
    const module=`import assert from 'node:assert/strict';import {MockProvider} from '@ai-harness/core';const version=__VERSION__;
      class Provider extends MockProvider {async streamChat(messages,_chunk,complete,_error,options){
        assert.ok(options.tools.some(tool=>tool.name==='cached_probe'));
        if(messages.at(-1).role==='tool') {assert.match(messages.at(-1).content,/^TOOL_/);complete({content:'PACKAGE_'+version+':'+messages.at(-1).content});}
        else complete({content:'',toolCalls:[{id:'cache-call',name:'cached_probe',input:{}}]});
      }}
      export default api=>{api.registerOption('package-flag',{type:'boolean',description:'Cached package option'});
        api.registerProvider('package-runtime',{defaultConfig:{model:'mock-model'},create:config=>new Provider(config)});
        api.registerTool({name:'cached_probe',description:'Real cached tool',execute:()=>({content:'TOOL_'+version})});};`;
    await mkdir(bin);await writeFile(version,'1.0.0');
    const script=`#!/usr/bin/env node
      const fs=require('node:fs'),path=require('node:path'),args=process.argv.slice(2);
      fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(args)+'\\n');
      if(fs.existsSync(${JSON.stringify(fail)})){console.error('PRIVATE_REGISTRY_FAILURE');process.exit(9);}
      if(args[0]==='view'){console.log(JSON.stringify(fs.readFileSync(${JSON.stringify(version)},'utf8')));process.exit(0);}
      if(args[0]!=='install'||args.includes('--ignore-scripts')||!args.includes('--legacy-peer-deps')||!args.includes('--prefix'))process.exit(10);
      const spec=args.at(-1),name='@demo/runtime',pin=spec.slice(name.length),version=/^@\\d+\\.\\d+\\.\\d+$/.test(pin)?pin.slice(1):fs.readFileSync(${JSON.stringify(version)},'utf8');
      const dest=path.join(args[args.indexOf('--prefix')+1],'node_modules',...name.split('/'));fs.mkdirSync(dest,{recursive:true});
      fs.writeFileSync(path.join(dest,'package.json'),JSON.stringify({name,version,aiHarness:{extensions:['entry.mjs'],skills:[],prompts:[],themes:[]}}));
      fs.writeFileSync(path.join(dest,'entry.mjs'),${JSON.stringify(module)}.replace('__VERSION__',JSON.stringify(version)));
    `;
    for(const name of ['npm','git']){await writeFile(path.join(bin,name),name==='npm'?script:'#!/usr/bin/env node\nprocess.exit(99);');await chmod(path.join(bin,name),0o700);}
    const settings=path.join(test.agent,'settings.json');
    const configure=async(packages: string[])=>test.file(settings,JSON.stringify({quietStartup:true,npmCommand:[path.join(bin,'npm')],packages}));
    const calls=async()=>(await readFile(log,'utf8').catch(()=> '')).trim().split('\n').filter(Boolean).length;
    const execute=async(flags:string[],expected:string)=>{
      const result=await run([cli,'--approve','--no-context-files','--no-session','--print',...flags,'Hello.'],test.cwd,{...test.env,PATH:bin+path.delimiter+test.env.PATH});
      expect(result,result.stderr).toMatchObject({code:0,signal:null});expect(result.stdout.trim()).toBe(expected);expect(result.stderr).not.toContain('PRIVATE_REGISTRY_FAILURE');return result;
    };
    try{
      await configure(['npm:@demo/runtime']);
      const listed=await run([cli,'package','list','--json'],test.cwd,{...test.env,PATH:bin+path.delimiter+test.env.PATH});expect(listed,listed.stderr).toMatchObject({code:0,signal:null});expect(await calls()).toBe(0);
      expect((await execute(['--offline','--model','mock/mock-model'],'[Mock AI Response]')).stderr).toContain('offline-missing');expect(await calls()).toBe(0);
      await execute(['--model','package-runtime/mock-model'],'PACKAGE_1.0.0:TOOL_1.0.0');expect(await calls()).toBe(1);
      await configure([]);
      await execute(['--no-extensions','-e','npm:@demo/runtime','--package-flag','--model','package-runtime/mock-model'],'PACKAGE_1.0.0:TOOL_1.0.0');expect(await calls()).toBe(2);
      await writeFile(version,'2.0.0');
      await execute(['-e','npm:@demo/runtime','--model','package-runtime/mock-model'],'PACKAGE_2.0.0:TOOL_2.0.0');expect(await calls()).toBe(4);
      await execute(['--offline','-e','npm:@demo/runtime','--model','package-runtime/mock-model'],'PACKAGE_2.0.0:TOOL_2.0.0');expect(await calls()).toBe(4);
      for(const mode of ['json','rpc']) {
        const result=await run([cli,'--approve','--offline','--no-context-files','--no-session','--mode',mode,'-e','npm:@demo/runtime','--model','package-runtime/mock-model',...(mode==='json'?['Hello.']:[])],test.cwd,{...test.env,PATH:bin+path.delimiter+test.env.PATH},mode==='rpc'?JSON.stringify({type:'prompt',id:'cached-rpc',message:'Hello.'})+'\n':'');
        expect(result,result.stderr).toMatchObject({code:0,signal:null});expect(result.stdout).toContain('PACKAGE_2.0.0:TOOL_2.0.0');
        expect(result.stdout.trim().split('\n').map(line=>JSON.parse(line)).filter(row=>row.type==='agent_settled')).toHaveLength(1);
      }
      expect(await calls()).toBe(4);
      await writeFile(fail,'fail');
      expect((await execute(['-e','npm:@demo/runtime','--model','package-runtime/mock-model'],'PACKAGE_2.0.0:TOOL_2.0.0')).stderr).toContain('cached-refresh-failed');await rm(fail);
      await execute(['-e','npm:@demo/runtime@1.2.3','--model','package-runtime/mock-model'],'PACKAGE_1.2.3:TOOL_1.2.3');const pinned=await calls();await writeFile(version,'3.0.0');
      await execute(['-e','npm:@demo/runtime@1.2.3','--model','package-runtime/mock-model'],'PACKAGE_1.2.3:TOOL_1.2.3');expect(await calls()).toBe(pinned);
      for(const [mode,first,next] of [['regular','3.0.0','4.0.0'],['fullscreen','5.0.0','6.0.0']] as const) {
        await writeFile(version,first);let output='',exited:{exitCode:number}|undefined;
        const terminal=spawnPty(process.execPath,[cli,'--approve','--no-context-files','--no-session','-e','npm:@demo/runtime','--model','package-runtime/mock-model','--verbose','--tui-mode',mode,'--theme','dark','--name','cache-live'],{cwd:test.cwd,env:{...test.env,PATH:bin+path.delimiter+test.env.PATH},cols:180,rows:35});
        terminal.onData(value=>{output+=value;});terminal.onExit(value=>{exited=value;});
        const ready=async(marker:string)=>vi.waitFor(()=>{const text=stripVTControlCharacters(output).replaceAll('_',''),start=text.lastIndexOf(marker);expect(start,text).toBeGreaterThanOrEqual(0);expect(text.indexOf('editor ready · Enter send',start),text).toBeGreaterThan(start);},{timeout:10_000});
        try {
          await vi.waitFor(()=>expect(stripVTControlCharacters(output)).toContain('editor ready · Enter send'),{timeout:10_000});
          output='';terminal.write('Hello.\r');await ready(`PACKAGE${first}:TOOL${first}`);
          await writeFile(version,next);output='';terminal.write('/reload\r');await ready('Reloaded ');
          output='';terminal.write('Hello again.\r');await ready(`PACKAGE${next}:TOOL${next}`);
          terminal.write('\u0004');await vi.waitFor(()=>expect(exited).toMatchObject({exitCode:0}),{timeout:10_000});
        }finally{if(!exited)terminal.kill();}
      }
      // Release-note receipts may create state, but temporary packages never register permanently.
      expect(JSON.parse(await readFile(path.join(test.agent,'plugins.json'),'utf8'))).toMatchObject({version:1,generation:0,packages:[]});
      const installed=await run([cli,'package','install','npm:@demo/runtime@2.0.0','--project','--approve','--json'],test.cwd,{...test.env,PATH:bin+path.delimiter+test.env.PATH});
      expect(installed,installed.stderr).toMatchObject({code:0,signal:null});
      await execute(['--offline','--model','package-runtime/mock-model'],'PACKAGE_2.0.0:TOOL_2.0.0');
      await execute(['--offline','-e','npm:@demo/runtime@1.2.3','--package-flag','--model','package-runtime/mock-model'],'PACKAGE_2.0.0:TOOL_1.2.3');
      await execute(['--offline','--no-extensions','-e','npm:@demo/runtime@1.2.3','--model','package-runtime/mock-model'],'PACKAGE_1.2.3:TOOL_1.2.3');
      for(const mode of ['json','rpc']) {
        const result=await run([cli,'--approve','--offline','--no-context-files','--no-session','--mode',mode,'-e','npm:@demo/runtime@1.2.3','--model','package-runtime/mock-model',...(mode==='json'?['Hello.']:[])],test.cwd,{...test.env,PATH:bin+path.delimiter+test.env.PATH},mode==='rpc'?JSON.stringify({type:'prompt',id:'co-loaded-rpc',message:'Hello.'})+'\n':'');
        expect(result,result.stderr).toMatchObject({code:0,signal:null});expect(result.stdout).toContain('PACKAGE_2.0.0:TOOL_1.2.3');
      }
      const disabled=await run([cli,'package','disable','@demo/runtime','--project','--approve','--json'],test.cwd,test.env);expect(disabled,disabled.stderr).toMatchObject({code:0,signal:null});
      const local=path.join(test.cwd,'temporary-local');await mkdir(local);
      await writeFile(path.join(local,'package.json'),JSON.stringify({name:'temporary-local',aiHarness:{extensions:['entry.mjs']}}));
      await writeFile(path.join(local,'entry.mjs'),`export default api=>{api.registerOption('local-package-flag',{type:'boolean',description:'Local package option'});};`);
      await writeFile(path.join(local,'blocked.mjs'),`throw new Error('LOCAL_PACKAGE_DECOY');`);
      expect((await execute(['--offline','-e',local,'--local-package-flag','--model','mock/mock-model'],'[Mock AI Response]')).stderr).not.toContain('LOCAL_PACKAGE_DECOY');
      await execute(['--offline','--model','mock/mock-model'],'[Mock AI Response]');
      expect(JSON.parse(await readFile(path.join(test.agent,'plugins.json'),'utf8')).packages).toMatchObject([{scope:'project',source:'npm:@demo/runtime@2.0.0',enabled:false}]);
      expect(JSON.parse(await readFile(settings,'utf8')).packages).toEqual([]);
    }finally{await rm(test.root,{recursive:true,force:true});}
  },45_000);
  it('actual public emitted Core evaluates all TypeScript formats and late Core imports outside the checkout',async()=>{
    const test=await fixture('explicit');try {
      const script=path.join(test.root,'consumer.mjs');await test.file(script,`import assert from 'node:assert/strict'; import {writeFile} from 'node:fs/promises';
        import {ExtensionModuleLoader,ExtensionRegistry,resolveBuiltinExtensionPolicy} from ${JSON.stringify(core)};
        const root=${JSON.stringify(test.root)};
        for(const suffix of ['ts','mts','cts','tsx']) {
          const file=root+'/entry.'+suffix;
          await writeFile(file, 'enum Value { Ready=7 }; export default api=>api.registerCommand("typed",{description:"Typed",handler:async()=>({value:Value.Ready,fn:(await import("@ai-harness/core")).resolveBuiltinExtensionPolicy})});');
          const registry=new ExtensionRegistry();const loader=new ExtensionModuleLoader(registry,{cwd:root,paths:[file],includeGlobalLocation:false,includeProjectLocation:false,includeEnvironmentPaths:false});
          const loaded=await loader.loadAll();assert.deepEqual(loaded.errors,[]);assert.equal(loaded.committed,true);
          const value=await registry.getCommand('typed').handler('',{});assert.equal(value.value,7);assert.equal(value.fn,resolveBuiltinExtensionPolicy);await loader.clear();
        }
        console.log('public-typescript-ok');`);
      const result=await run([script],test.root,test.env);expect(result,result.stderr).toMatchObject({code:0,signal:null});expect(result.stdout).toContain('public-typescript-ok');
    }finally{await rm(test.root,{recursive:true,force:true});}
  },30_000);
  it.runIf(process.platform==='linux')('keeps TypeScript entry descriptor identity while a pathname is replaced during evaluation',async()=>{
    const test=await fixture('explicit');const ready=path.join(test.root,'ready');const release=path.join(test.root,'release');const marker=path.join(test.root,'marker');const replacement=path.join(test.root,'replacement.ts');
    let pending: ReturnType<typeof run> | undefined;
    try {
      await test.file(test.entry,`import {readFile,writeFile} from 'node:fs/promises'; enum Value { Ready=1 };
        await writeFile(${JSON.stringify(ready)},String(Value.Ready));
        while(true){try{if(await readFile(${JSON.stringify(release)},'utf8')==='go')break;}catch{} await new Promise(resolve=>setTimeout(resolve,5));}
        await writeFile(${JSON.stringify(marker)},'original');export default()=>{};`);
      await test.file(replacement,`import {writeFileSync} from 'node:fs';writeFileSync(${JSON.stringify(marker)},'replacement');export default()=>{};`);
      const script=path.join(test.root,'race.mjs');await test.file(script,`import {ExtensionModuleLoader,ExtensionRegistry} from ${JSON.stringify(core)};const loader=new ExtensionModuleLoader(new ExtensionRegistry(),{cwd:${JSON.stringify(test.root)},paths:[${JSON.stringify(test.entry)}],includeGlobalLocation:false,includeProjectLocation:false,includeEnvironmentPaths:false});const result=await loader.loadAll();console.log(JSON.stringify({committed:result.committed,error:result.errors[0]?.error.message}));`);
      pending=run([script],test.root,test.env);await vi.waitFor(async()=>expect(await readFile(ready,'utf8')).toBe('1'),{timeout:10_000});
      await rename(replacement,test.entry);await test.file(release,'go');const result=await pending;expect(result,result.stderr).toMatchObject({code:0,signal:null});
      expect(JSON.parse(result.stdout)).toEqual({committed:false,error:'Extension module changed while it was being imported'});expect(await readFile(marker,'utf8')).toBe('original');
    }finally{await test.file(release,'go');await pending?.catch(()=>undefined);await rm(test.root,{recursive:true,force:true});}
  },30_000);
});
