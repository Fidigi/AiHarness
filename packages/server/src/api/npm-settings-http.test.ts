import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectTrustManager } from '@ai-harness/core';
import { createApp, start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

const roots: string[] = [];
afterEach(async () => {
  await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs();
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});
interface Execution { executable: string; args: string[]; cwd: string; env: Record<string, string>; }
async function fixture(restricted = false, extensionSource?: string, configured = false, offline = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-server-npm-')); roots.push(root);
  const dataDir = path.join(root, 'data'); const defaultCwd = path.join(root, 'default');
  const cwd = path.join(root, 'source'); const local = path.join(cwd, '.ai-harness'); const bin = path.join(root, 'path');
  const log = path.join(root, 'executions.jsonl'); const version = path.join(root, 'version');
  const globalSettings = path.join(dataDir, 'settings.json'); const projectSettings = path.join(local, 'settings.json');
  const literal = `$(touch ${path.join(root, 'shell-marker')}); --private-literal`;
  for (const dir of [dataDir, defaultCwd, local, bin]) await mkdir(dir, { recursive: true });
  await writeFile(log, ''); await writeFile(version, '1.0.0');
  const extensionFile = path.join(root, 'extension-source');
  if (extensionSource !== undefined) await writeFile(extensionFile, extensionSource);
  const script = `#!/usr/bin/env node
const fs = require('node:fs'); const path = require('node:path');
const raw = process.argv.slice(2); const action = raw.findIndex(arg => arg === 'install' || arg === 'view');
const args = raw.slice(action);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ executable: process.argv[1], args: raw, cwd: process.cwd(), env: process.env }) + '\\n');
const version = fs.readFileSync(${JSON.stringify(version)}, 'utf8');
if (args[0] === 'view') console.log(JSON.stringify(version));
else {
  const spec = args.at(-1), at = spec.lastIndexOf('@'); const name = at > 0 ? spec.slice(0,at) : spec, pin = at > 0 ? spec.slice(at+1) : undefined;
  const dest = path.join(args[args.indexOf('--prefix') + 1], 'node_modules', ...name.split('/'));
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify({ name, version: pin || version${extensionSource === undefined ? '' : ", aiHarness: { extensions: ['entry.mjs'], skills: [], prompts: [], themes: [] }"} }));
  ${extensionSource === undefined ? '' : `fs.writeFileSync(path.join(dest, 'entry.mjs'), fs.readFileSync(${JSON.stringify(extensionFile)},'utf8').replaceAll('BATCH_NAME',name).replaceAll('BATCH_VERSION',pin || version));`}
  if(fs.existsSync(${JSON.stringify(path.join(root,'failure'))}) && fs.readFileSync(${JSON.stringify(path.join(root,'failure'))},'utf8')===name)process.exit(7);
  if(fs.existsSync(${JSON.stringify(path.join(root,'wait'))}) && fs.readFileSync(${JSON.stringify(path.join(root,'wait'))},'utf8')===name){fs.writeFileSync(${JSON.stringify(path.join(root,'started'))},'started');setInterval(()=>{if(!fs.existsSync(${JSON.stringify(path.join(root,'wait'))}))process.exit(7);},25);}
}
`;
  // All executable locations are disposable. No fallback can ever reach system npm.
  for (const executable of [path.join(dataDir, 'bin', 'npm fake'), path.join(local, 'bin', 'npm fake'), path.join(bin, 'npm')]) {
    await mkdir(path.dirname(executable), { recursive: true }); await writeFile(executable, script); await chmod(executable, 0o700);
  }
  const command = ['./bin/npm fake', '--literal', literal];
  await writeFile(globalSettings, JSON.stringify({ npmCommand: command, ...(configured?{packages:['npm:configured-runtime']}:{}) }));
  // A startup-cwd command must never be selected for the requested source workspace.
  await mkdir(path.join(defaultCwd, '.ai-harness'));
  await writeFile(path.join(defaultCwd, '.ai-harness', 'settings.json'), JSON.stringify({ npmCommand: ['/missing-default-command'] }));
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'npm-admin'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'npm-admin');
  vi.stubEnv('AI_HARNESS_PROVIDER_RENAME_EXCLUSIVE_HOST', '');
  vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH}`);
  vi.stubEnv('NPM_CONFIG_USERCONFIG', '/private-must-not-inherit');
  let servicesPromise!: Promise<RuntimeServices>;
  createApp({ dataDir, defaultCwd, allowedRoots: [cwd, defaultCwd], port: 0, host: '127.0.0.1', providerRenameExclusiveHost: restricted, offline,
    runtimeServicesFactory: (proxy, options) => (servicesPromise = createRuntimeServices(proxy, options)),
  });
  const { port } = await start(); const services = await servicesPromise;
  const base = `http://127.0.0.1:${port}/api/plugins`;
  const request = async (route: string, body?: Record<string, unknown>) => {
    const response = await fetch(`${base}${route}`, { method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer npm-admin', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify({ cwd: path.join(cwd, '..', 'source'), ...body }) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };
  const executions = async (): Promise<Execution[]> => (await readFile(log, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const trust = async (decision: boolean) => {
    // Independent persisted writer: admission must refresh, not use startup trust.
    const writer = new ProjectTrustManager(path.join(dataDir, 'trust.json')); await writer.load();
    await writer.setDecision(cwd, decision);
  };
  const install = (source: string, scope = 'global') => request('', { action: 'install', source, scope });
  return { root, cwd, defaultCwd, local, dataDir, bin, log, version, literal, command, globalSettings, projectSettings, services, request, executions, trust, install, base, extensionFile };
}

async function noResidue(dataDir: string): Promise<void> {
  expect((await readdir(path.join(dataDir, 'plugins'))).filter(name => /staging|backup|lock/.test(name))).toEqual([]);
  expect((await readdir(dataDir)).filter(name => /plugins.*(?:lock|tmp)/.test(name))).toEqual([]);
}

describe('real HTTP npm settings admission (disposable executables, no network)', () => {
  it('uses source-relative literal global/project argv, fresh trust/settings, filtered env and scoped check/update-all', async () => {
    const f = await fixture();
    await f.trust(true);
    const first = await f.install('npm:server-global'); expect(first.status).toBe(200);
    const globalKey = first.body.packages[0].key;
    expect((await f.executions())[0]).toMatchObject({ executable: path.join(f.dataDir, 'bin', 'npm fake') });
    await writeFile(f.projectSettings, JSON.stringify({ npmCommand: f.command }));
    const second = await f.install('npm:server-project', 'project'); expect(second.status).toBe(200);
    const projectKey = second.body.packages.find((pkg: { scope: string }) => pkg.scope === 'project').key;
    await writeFile(f.version, '2.0.0');
    for (const scope of ['global', 'project']) {
      const check = await f.request('/check', { scope }); expect(check.status).toBe(200);
      expect(check.body.updates).toHaveLength(1); expect(check.body.updates[0]).toMatchObject({ scope, state: 'update-available' });
    }
    expect((await f.request('/check', { scope: 'project', key: globalKey })).status).toBe(404);
    const scoped = await f.request('', { action: 'update', scope: 'project' }); expect(scoped.status).toBe(200);
    expect(scoped.body.packages.find((pkg: { scope: string }) => pkg.scope === 'global').version).toBe('1.0.0');
    expect(scoped.body.packages.find((pkg: { key: string }) => pkg.key === projectKey).version).toBe('2.0.0');
    expect((await f.request('', { action: 'update', key: globalKey, scope: 'global' })).status).toBe(200);
    await writeFile(f.version, '3.0.0');
    const all = await f.request('', { action: 'update' }); expect(all.status).toBe(200);
    expect(all.body.packages.map((pkg: { version: string }) => pkg.version)).toEqual(['3.0.0', '3.0.0']);
    const entries = await f.executions();
    for (const [index, entry] of entries.entries()) {
      expect(entry.executable).toBe(path.join(index === 0 ? f.dataDir : f.local, 'bin', 'npm fake'));
      expect(entry.args.slice(0, 2)).toEqual(['--literal', f.literal]);
      const args = entry.args.slice(2);
      if (args[0] === 'install') {
        expect(args).toEqual(['install', '--prefix', entry.cwd, '--legacy-peer-deps', '--no-audit', '--no-fund', '--package-lock=false', args.at(-1)]);
        expect(entry.cwd).toMatch(/\/plugins\/\.staging-/);
      } else {
        expect(args).toEqual(['view', args[1], 'version', '--json']); expect(entry.cwd).toBe(f.dataDir);
      }
      expect(entry.env.NPM_CONFIG_USERCONFIG).toBeUndefined(); expect(entry.env.AI_HARNESS_AUTH_TOKEN).toBeUndefined();
      expect(entry.env.npm_config_ignore_scripts).toBeUndefined();
    }
    expect(await readdir(f.root)).not.toContain('shell-marker');
    // Revocation selects global even though the project has a command; subsequent
    // persisted allow plus a changed command takes effect without runtime restart.
    await f.trust(false);
    expect((await f.install('npm:server-revoked')).status).toBe(200);
    expect((await f.executions()).at(-1)?.executable).toBe(path.join(f.dataDir, 'bin', 'npm fake'));
    await f.trust(true);
    await writeFile(f.projectSettings, JSON.stringify({ npmCommand: [path.join(f.bin, 'npm')] }));
    expect((await f.request('/check', { scope: 'global' })).status).toBe(200);
    expect((await f.executions()).at(-1)?.executable).toBe(path.join(f.bin, 'npm'));
    await noResidue(f.dataDir);
  });

  it('reports partial update-all effects without changing admitted commands until explicit reload', async () => {
    const f=await fixture(false,`export default api=>api.registerCommand('BATCH_NAME',{description:'Batch proof',handler:()=> 'BATCH_VERSION'});`);await f.trust(true);
    for(const name of ['batch-a','batch-b','batch-c','batch-pin@1.2.3']) expect((await f.install('npm:'+name)).status).toBe(200);
    const created=await fetch(`${f.base.slice(0,-7)}sessions`,{method:'POST',headers:{Authorization:'Bearer npm-admin','Content-Type':'application/json'},body:JSON.stringify({cwd:f.cwd})});
    expect(created.status).toBe(201);const sessionId=(await created.json()).id;
    const reload=()=>f.request('/reload',{cwd:f.cwd,sessionId});
    const command=async(name:string)=>{const reply=await fetch(`${f.base.slice(0,-7)}agent/sessions/${sessionId}/commands/${name}`,{method:'POST',headers:{Authorization:'Bearer npm-admin','Content-Type':'application/json'},body:'{}'});expect(reply.status).toBe(200);return(await reply.json()).output;};
    await reload();expect(await command('batch-a')).toBe('1.0.0');
    await writeFile(f.version,'2.0.0');await writeFile(path.join(f.root,'failure'),'batch-b');
    const partial=await f.request('',{action:'update'});expect(partial.status).toBe(200);
    expect(partial.body.updateBatch.outcomes.map((item:{state:string})=>item.state)).toEqual(['updated','failed','updated','skipped']);
    expect(partial.body.packages.map((pkg:{version:string})=>pkg.version)).toEqual(['2.0.0','1.0.0','2.0.0','1.2.3']);
    expect(await command('batch-a')).toBe('1.0.0');expect(await command('batch-c')).toBe('1.0.0');
    expect((await reload()).body.reload.committed).toBe(true);
    expect(await command('batch-a')).toBe('2.0.0');expect(await command('batch-b')).toBe('1.0.0');expect(await command('batch-c')).toBe('2.0.0');
    await writeFile(path.join(f.root,'failure'),'');await writeFile(path.join(f.root,'wait'),'batch-b');await writeFile(f.version,'3.0.0');
    const controller=new AbortController();
    const pending=fetch(f.base,{method:'POST',headers:{Authorization:'Bearer npm-admin','Content-Type':'application/json'},body:JSON.stringify({cwd:f.cwd,action:'update'}),signal:controller.signal});
    const interrupted=pending.catch(error=>error);
    try {await vi.waitFor(async()=>expect(await readFile(path.join(f.root,'started'),'utf8')).toBe('started'),{timeout:5000});}
    finally {controller.abort();await interrupted;}
    try {await vi.waitFor(()=>noResidue(f.dataDir),{timeout:5000});}
    finally {await rm(path.join(f.root,'wait'),{force:true});}
    const catalog=await f.request(`?cwd=${encodeURIComponent(f.cwd)}`);expect(catalog.body.packages.map((pkg:{version:string})=>pkg.version)).toEqual(['3.0.0','1.0.0','2.0.0','1.2.3']);
    expect(await command('batch-a')).toBe('2.0.0');await reload();expect(await command('batch-a')).toBe('3.0.0');
  },20000);

  it('selects project package effects and commits healthy extensions when a selected package factory or import fails', async () => {
    const source=(version:number)=>`export default api=>{
      api.registerCommand('scope-version',{description:'Selected scope',handler:()=> 'SCOPE_${version}'});
      api.registerTool({name:'scope_probe',description:'Scope ${version}',execute:async(input,ctx)=>({content:'SCOPE_${version}'+(input.wait?JSON.stringify(await ctx.requestInteraction({kind:'confirm',title:'Scope ${version}'})):'')})});
    };`;
    const f=await fixture(false,source(1));await f.trust(true);
    const post=async(route:string,body:unknown,method='POST')=>{
      const response=await fetch(`${f.base.slice(0,-7)}${route}`,{method,headers:{Authorization:'Bearer npm-admin','Content-Type':'application/json'},body:JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    };
    const created=await post('sessions',{cwd:f.cwd});expect(created.status).toBe(201);const sessionId=created.body.id as string;
    expect((await post('configuration/scope',{scope:'session',scopeId:sessionId,values:{enabledTools:['scope_probe']}},'PUT')).status).toBe(200);
    const globalInstalled=await f.install('npm:scope-runtime');expect(globalInstalled.status).toBe(200);
    const global=globalInstalled.body.packages.find((pkg:{scope:string})=>pkg.scope==='global');
    const reload=()=>f.request('/reload',{cwd:f.cwd,sessionId});
    const command=(name='scope-version')=>post(`agent/sessions/${sessionId}/commands/${name}`,{});
    expect((await reload()).body.reload).toMatchObject({committed:true,errors:[]});
    expect((await command()).body.output).toBe('SCOPE_1');
    await writeFile(f.version,'2.0.0');await writeFile(f.extensionFile,source(2));
    const installed=await f.install('npm:scope-runtime','project');expect(installed.status).toBe(200);
    const project=installed.body.packages.find((pkg:{scope:string})=>pkg.scope==='project');
    expect((await command()).body.output).toBe('SCOPE_1'); // Catalogue mutation alone does not reload.
    expect((await reload()).body.reload).toMatchObject({committed:true,errors:[]});expect((await command()).body.output).toBe('SCOPE_2');
    await f.request('',{action:'disable',scope:'project',key:project.key});await reload();expect((await command()).body.output).toBe('SCOPE_1');
    await f.request('',{action:'enable',scope:'project',key:project.key});await reload();expect((await command()).body.output).toBe('SCOPE_2');
    const filters={extensions:['*.mjs'],skills:[],prompts:[],themes:[]};
    for(const pkg of [global,project]) await f.services.pluginService.configure({cwd:f.cwd,key:pkg.key,scope:pkg.scope,resourceFilters:filters});
    const batch=(changes:unknown[])=>post('plugins/enabled',{cwd:f.cwd,changes},'PATCH');
    const assertFilters=(catalog:{packages:Array<{key:string;resourceFilters:unknown}>})=>{
      for(const pkg of [global,project]) expect(catalog.packages.find(item=>item.key===pkg.key)?.resourceFilters).toEqual(filters);
    };
    const disabled=await batch([global,project].map(pkg=>({key:pkg.key,scope:pkg.scope,enabled:false})));
    expect(disabled.status).toBe(200);expect(disabled.body.reloadRequired).toBe(true);assertFilters(disabled.body.catalog);
    expect(disabled.body.outcomes.map((item:{state:string})=>item.state)).toEqual(['changed','changed']);
    expect((await command()).body.output).toBe('SCOPE_2');await reload();expect((await command()).status).toBe(404);
    const enabled=await batch([global,project].map(pkg=>({key:pkg.key,scope:pkg.scope,enabled:true})));
    expect(enabled.status).toBe(200);assertFilters(enabled.body.catalog);await reload();expect((await command()).body.output).toBe('SCOPE_2');
    const entry=(await f.services.pluginService.getEnabledExtensionFiles({cwd:f.cwd}))[0]!;
    const projectRoot=path.dirname(entry), hidden=projectRoot+'.hidden';
    const executions=await f.executions();await f.trust(false);await rename(projectRoot,hidden);
    try {
      const cleanup=await batch([{key:project.key,scope:'project',enabled:false}]);
      expect(cleanup.status).toBe(200);expect(cleanup.body).toMatchObject({reloadRequired:true,outcomes:[{state:'changed'}]});assertFilters(cleanup.body.catalog);
      const partial=await batch([{key:global.key,scope:'global',enabled:false},{key:project.key,scope:'project',enabled:true},{key:`global:global:${'f'.repeat(20)}`,scope:'global',enabled:true}]);
      expect(partial.status).toBe(200);expect(partial.body.reloadRequired).toBe(true);assertFilters(partial.body.catalog);
      expect(partial.body.outcomes).toEqual([expect.objectContaining({state:'changed'}),expect.objectContaining({state:'failed',code:'PROJECT_TRUST_REQUIRED'}),expect.objectContaining({state:'failed',code:'PLUGIN_NOT_FOUND'})]);
      expect(await f.executions()).toEqual(executions);
    } finally {await rename(hidden,projectRoot);await f.trust(true);}
    await reload();expect((await command()).status).toBe(404);
    const recovered=await batch([global,project].map(pkg=>({key:pkg.key,scope:pkg.scope,enabled:true})));
    assertFilters(recovered.body.catalog);await reload();expect((await command()).body.output).toBe('SCOPE_2');
    await writeFile(path.join(path.dirname(entry),'healthy.mjs'),`export default api=>api.registerCommand('healthy-scope',{description:'Healthy',handler:()=> 'HEALTHY'});`);
    const manifest=path.join(path.dirname(entry),'package.json');const metadata=JSON.parse(await readFile(manifest,'utf8'));
    metadata.aiHarness.extensions.push('healthy.mjs');await writeFile(manifest,JSON.stringify(metadata));await reload();
    let round=0, wait=true, available=true;
    vi.spyOn(f.services.resolveProvider('mock')!,'streamChat').mockImplementation(async(_messages,_chunk,complete,_error,options)=>{
      if(round++===0) {
        expect(options?.tools?.some(tool=>tool.name==='scope_probe')).toBe(available);
        complete?.(available?{content:'',toolCalls:[{id:'scope-call',name:'scope_probe',input:{wait}}]}:{content:'NO_SCOPE'});
      } else complete?.({content:'SCOPE_DONE'});
    });
    let callback!:ReturnType<typeof f.services.agentRuntime.createExtensionInteractionRequester>;
    await f.services.extensionRegistry.load('scope-observer',api=>api.before('before:tool',event=>{if(event.tool==='scope_probe') callback=event.context.requestInteraction!;}));
    try {
      const start=await post('agent/runs',{cwd:f.cwd,sessionId,provider:'mock',input:'Use selected scope',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(start.status).toBe(202);
      await vi.waitFor(()=>expect(f.services.agentRuntime.getRun(start.body.run.id)?.extensionRequests).toHaveLength(1));
      const pending=f.services.agentRuntime.getRun(start.body.run.id)!.extensionRequests[0]!;
      await writeFile(entry,`export default api=>{api.registerCommand('partial-scope',{description:'Partial',handler:()=>''});throw new Error('Selected package rejected');};`);
      const partial=await reload();expect(partial.body.reload).toMatchObject({committed:true,restartRequired:false});
      expect(partial.body.reload.errors).toHaveLength(1);expect(partial.body.reload.message).not.toContain('previous');
      expect((await command()).status).toBe(404);expect((await command('partial-scope')).status).toBe(404);
      expect((await command('healthy-scope')).body.output).toBe('HEALTHY');
      expect((await f.services.agentRuntime.wait(start.body.run.id))?.phase).toBe('completed');
      expect(f.services.sessionManager.get(sessionId)!.messages.findLast(message=>message.role==='tool')?.content).toContain('SCOPE_2');
      expect(await callback({kind:'confirm',title:'Stale scope'})).toEqual({cancelled:true});
      expect((await post(`agent/sessions/${sessionId}/interactions/${pending.id}`,{cancelled:false,value:true})).status).toBe(404);
      const resolved=f.services.agentRuntime.journal.replay(sessionId).events.filter(event=>event.type==='extension.ui'&&(event.data as {action:string;requestId:string}).action==='resolved'&&(event.data as {requestId:string}).requestId===pending.id);
      expect(resolved).toHaveLength(1);expect(resolved[0].data).toMatchObject({cancelled:true});
      available=false;wait=false;round=0;
      const absent=await post('agent/runs',{cwd:f.cwd,sessionId,provider:'mock',input:'Scope unavailable',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(absent.status).toBe(202);
      expect((await f.services.agentRuntime.wait(absent.body.run.id))?.phase).toBe('completed');
      await writeFile(entry,'export default syntax error');const syntax=await reload();expect(syntax.body.reload.committed).toBe(true);expect(syntax.body.reload.errors).toHaveLength(1);
      expect((await command('healthy-scope')).body.output).toBe('HEALTHY');expect((await command()).status).toBe(404);
      expect((await f.request('',{action:'remove',scope:'project',key:project.key})).status).toBe(200);
      expect((await reload()).body.reload).toMatchObject({committed:true,errors:[]});expect((await command()).body.output).toBe('SCOPE_1');
      expect((await command('healthy-scope')).status).toBe(404);
    } finally {
      for(const run of f.services.agentRuntime.listRunning()){f.services.agentRuntime.stop(run.id);await f.services.agentRuntime.wait(run.id);}
      await f.services.extensionRegistry.unload('scope-observer');
    }
  });

  it('managed package update/remove preserve live commands and in-flight tools until successful executable reload, including rejected candidates', async () => {
    const source = (version: number) => `export default api => {
      api.registerCommand('package-version', {description:'Package version',handler:()=> 'PACKAGE_VERSION_${version}'});
      api.registerTool({name:'managed_package_ask',description:'Package version ${version}',execute:async(_,ctx)=>({content:JSON.stringify({version:${version},answer:await ctx.requestInteraction({kind:'confirm',title:'Package ${version}'})})})});
    };`;
    const f = await fixture(false, source(1)); await f.trust(true);
    const post = async (route: string, body: unknown, method = 'POST') => {
      const reply = await fetch(`${f.base.slice(0,-7)}${route}`, {method,headers:{Authorization:'Bearer npm-admin','Content-Type':'application/json'},body:JSON.stringify(body)});
      return {status:reply.status,body:await reply.json()};
    };
    const created = await post('sessions',{cwd:f.cwd}); expect(created.status).toBe(201);
    const sessionId = created.body.id as string;
    expect((await post('configuration/scope',{scope:'session',scopeId:sessionId,values:{enabledTools:['managed_package_ask']}},'PUT')).status).toBe(200);
    const installed = await f.install('npm:managed-runtime'); expect(installed.status).toBe(200);
    const key = installed.body.packages[0].key as string;
    const managedPath = path.join(f.dataDir,installed.body.packages[0].installedPath);
    const reload = () => f.request('/reload',{sessionId});
    const command = () => post(`agent/sessions/${sessionId}/commands/package-version`,{});
    expect((await command()).status).toBe(404); // Saved package and old session precede executable admission.
    expect((await reload()).body.reload).toMatchObject({errors:[],restartRequired:false,loadedExtensions:1});
    const clear = vi.spyOn(f.services.agentRuntime,'clearExtensionInteractions');
    let callback!: ReturnType<typeof f.services.agentRuntime.createExtensionInteractionRequester>;
    await f.services.extensionRegistry.load('package-observer',api=>api.before('before:tool',event=>{
      if(event.tool==='managed_package_ask') callback=event.context.requestInteraction!;
    }));
    let round = 0, available = true, providerWaiting = false, release = () => {}, gate = Promise.resolve();
    vi.spyOn(f.services.resolveProvider('mock')!,'streamChat').mockImplementation(async (_messages,_chunk,complete,_error,options)=>{
      expect(options?.tools?.some(tool=>tool.name==='managed_package_ask')).toBe(available);
      if(available && round++===0) complete?.({content:'',toolCalls:[{id:'managed-package-call',name:'managed_package_ask',input:{}}]});
      else {providerWaiting=true;await gate;complete?.({content:'PACKAGE_DONE'});}
    });
    const begin = async () => {
      round=0;providerWaiting=false;gate=new Promise<void>(resolve=>{release=resolve;});
      const reply=await post('agent/runs',{cwd:f.cwd,sessionId,provider:'mock',input:'Invoke managed package',toolPreset:'full',autoCompaction:false,maxRetries:0});
      expect(reply.status).toBe(202); const run=reply.body.run as {id:string};
      if(available) await vi.waitFor(()=>expect(f.services.agentRuntime.getRun(run.id)?.extensionRequests).toHaveLength(1));
      return run;
    };
    const revoked = async (run:{id:string}, old:typeof callback, requestId:string, version:number) => {
      await vi.waitFor(()=>expect(providerWaiting).toBe(true));
      expect(f.services.agentRuntime.listRunning().map(item=>item.id)).toContain(run.id);
      const sequence=f.services.agentRuntime.journal.lastSequence(sessionId);
      expect(await old({kind:'confirm',title:'Stale package tool'})).toEqual({cancelled:true});
      expect(f.services.agentRuntime.journal.lastSequence(sessionId)).toBe(sequence);
      expect((await post(`agent/sessions/${sessionId}/interactions/${requestId}`,{cancelled:false,value:true})).status).toBe(404);
      const resolved=f.services.agentRuntime.journal.replay(sessionId).events.filter(event=>event.type==='extension.ui' && (event.data as {action:string;requestId:string}).action==='resolved' && (event.data as {requestId:string}).requestId===requestId);
      expect(resolved).toHaveLength(1);expect(resolved[0].data).toMatchObject({cancelled:true});
      release();expect((await f.services.agentRuntime.wait(run.id))?.phase).toBe('completed');
      const results=f.services.sessionManager.get(sessionId)!.messages.filter(message=>message.role==='tool');
      expect(JSON.parse(results.at(-1)!.content)).toEqual({version,answer:{cancelled:true}});
      expect(await readFile(path.join(f.dataDir,'sessions',`${sessionId}.jsonl`),'utf8')).toContain('managed-package-call');
    };
    try {
      const first=await begin(),old=callback!;
      const pending=f.services.agentRuntime.getRun(first.id)!.extensionRequests;
      const entry=(await f.services.pluginService.getEnabledExtensionFiles({cwd:f.cwd}))[0]!;
      const manifest=path.join(path.dirname(entry),'package.json'),savedManifest=await readFile(manifest);
      // Invalid JSON now falls back to conventional discovery; exceeding the
      // manifest byte bound must still reject and retain the live generation.
      await writeFile(manifest,'PRIVATE_BAD_PACKAGE_MANIFEST'.padEnd(256*1024+1,'x'));
      const guarded=await reload();expect(guarded.status).toBe(409);expect(guarded.body.code).toBe('PLUGIN_RELOAD_FAILED');
      const rejected=await post('agent/reload',{cwd:f.cwd});expect(rejected.status).toBe(200);
      expect(rejected.body.errors).not.toEqual([]);
      expect(JSON.stringify(rejected.body)).not.toContain('PRIVATE_BAD_PACKAGE_MANIFEST');
      expect(f.services.agentRuntime.getRun(first.id)!.extensionRequests).toEqual(pending);
      expect(await command()).toMatchObject({status:200,body:{output:'PACKAGE_VERSION_1'}});expect(clear).not.toHaveBeenCalled();
      await writeFile(manifest,savedManifest);
      await writeFile(f.version,'4.0.0');await writeFile(f.extensionFile,source(4));
      expect((await f.request('',{action:'update',scope:'global',key})).status).toBe(200);
      expect(await command()).toMatchObject({status:200,body:{output:'PACKAGE_VERSION_1'}});
      expect((await reload()).body.reload.errors).toEqual([]);expect(clear).toHaveBeenCalledOnce();
      expect(await command()).toMatchObject({status:200,body:{output:'PACKAGE_VERSION_4'}});
      await revoked(first,old,pending[0]!.id,1);
      const second=await begin(),replacement=callback!;
      const requestId=f.services.agentRuntime.getRun(second.id)!.extensionRequests[0]!.id;
      const removed=await f.request('',{action:'remove',scope:'global',key});expect(removed.status).toBe(200);expect(removed.body.packages).toEqual([]);
      await expect(stat(managedPath)).rejects.toMatchObject({code:'ENOENT'}); // Owned tree, not shared parent directories.
      expect(await readFile(f.extensionFile,'utf8')).toBe(source(4));
      expect(await command()).toMatchObject({status:200,body:{output:'PACKAGE_VERSION_4'}});
      expect(f.services.agentRuntime.getRun(second.id)!.extensionRequests).toHaveLength(1);expect(clear).toHaveBeenCalledOnce();
      expect((await reload()).body.reload).toMatchObject({errors:[],loadedExtensions:0});expect(clear).toHaveBeenCalledTimes(2);
      expect((await command()).status).toBe(404);
      await revoked(second,replacement,requestId,4);
      available=false;const retired=await begin();release();expect((await f.services.agentRuntime.wait(retired.id))?.phase).toBe('completed');
      expect(f.services.sessionManager.get(sessionId)!.messages.filter(message=>message.role==='tool')).toHaveLength(2);
      expect(f.services.extensionRegistry.getTools().some(tool=>tool.name==='managed_package_ask')).toBe(false);
      await noResidue(f.dataDir);
    } finally {
      release();for(const run of f.services.agentRuntime.listRunning()){f.services.agentRuntime.stop(run.id);await f.services.agentRuntime.wait(run.id);}
      await f.services.extensionRegistry.unload('package-observer');
    }
  });

  it('offline Server startup/reload reports missing declarations without automatic package-manager execution',async()=>{
    const f=await fixture(false,'export default()=>{};',true,true);
    expect(await f.executions()).toEqual([]);
    const catalog=await f.services.pluginService.getCatalog({cwd:f.defaultCwd});
    expect(catalog.packages).toEqual([]);expect(catalog.diagnostics).toContainEqual(expect.objectContaining({code:'PLUGIN_RESOLUTION_OFFLINE_MISSING'}));
    const response=await f.request('/reload',{cwd:f.defaultCwd});expect(response.status).toBe(200);
    expect(response.body.reload.packageWarnings).toMatchObject([{source:'npm:configured-runtime',reason:'offline-missing'}]);
    expect(await f.executions()).toEqual([]);
    // Explicit administration uses the synthetic installer; later automatic
    // offline resolution must skip its missing tree, not reject the whole reload.
    expect((await f.install('npm:offline-saved')).status).toBe(200);
    const saved=JSON.parse(await readFile(path.join(f.dataDir,'plugins.json'),'utf8')).packages[0];
    await rm(path.join(f.dataDir,'plugins',saved.managedRelativePath),{recursive:true});
    const skipped=await f.request('/reload',{cwd:f.defaultCwd});expect(skipped.status,JSON.stringify(skipped.body)).toBe(200);
    expect(skipped.body.reload.packageWarnings).toContainEqual({source:'npm:offline-saved',reason:'offline'});
    expect(await f.executions()).toHaveLength(1);
  });

  it('startup consumes configured packages before HTTP tool execution and GETs stay passive until explicit withdrawal reload',async()=>{
    const f=await fixture(false,`export default api=>api.registerTool({name:'configured_package_probe',description:'Configured package tool',execute:()=>({content:'CONFIGURED_TOOL_RESULT'})});`,true);
    expect(await f.executions()).toHaveLength(1);
    const catalog=await f.services.pluginService.getCatalog({cwd:f.defaultCwd});
    expect(catalog.packages[0]).toMatchObject({configurationSource:f.globalSettings,counts:{extensions:1,skills:0,prompts:0,themes:0}});
    const cached=(await f.services.pluginService.getEnabledExtensionFiles({cwd:f.defaultCwd}))[0]!;
    await f.services.trustManager.trust(f.defaultCwd);
    await expect(readFile(path.join(f.dataDir,'plugins.json'))).rejects.toMatchObject({code:'ENOENT'});
    const post=async(route:string,body:unknown,method='POST')=>{
      const response=await fetch(`${f.base.slice(0,-7)}${route}`,{method,headers:{Authorization:'Bearer npm-admin','Content-Type':'application/json'},body:JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    };
    const created=await post('sessions',{cwd:f.defaultCwd});expect(created.status).toBe(201);const sessionId=created.body.id as string;
    expect((await post('configuration/scope',{scope:'session',scopeId:sessionId,values:{enabledTools:['configured_package_probe']}},'PUT')).status).toBe(200);
    let available=true,round=0;
    vi.spyOn(f.services.resolveProvider('mock')!,'streamChat').mockImplementation(async(messages,_chunk,complete,_error,options)=>{
      expect(options?.tools?.some(tool=>tool.name==='configured_package_probe')).toBe(available);
      if(available&&round++===0) complete?.({content:'',toolCalls:[{id:'configured-call',name:'configured_package_probe',input:{}}]});
      else {if(available) expect(messages.at(-1)?.content).toBe('CONFIGURED_TOOL_RESULT');complete?.({content:'CONFIGURED_DONE'});}
    });
    const ask=async()=>{round=0;const started=await post('agent/runs',{cwd:f.defaultCwd,sessionId,provider:'mock',input:'Use configured tool',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(started.status,JSON.stringify(started.body)).toBe(202);expect((await f.services.agentRuntime.wait(started.body.run.id))?.phase).toBe('completed');};
    await ask();
    const neighbour=path.join(f.defaultCwd,'catalog-neighbour');await mkdir(neighbour);
    await writeFile(path.join(neighbour,'package.json'),JSON.stringify({name:'catalog-neighbour','ai-harness':{extensions:[],skills:[],prompts:[],themes:[]}}));
    const installed=await f.request('',{action:'install',cwd:f.defaultCwd,scope:'global',source:neighbour});expect(installed.status).toBe(200);
    expect(installed.body.packages).toContainEqual(expect.objectContaining({configurationSource:f.globalSettings}));
    const manual=installed.body.packages.find((pkg:{configurationSource?:string})=>!pkg.configurationSource);
    const removed=await f.request('',{action:'remove',cwd:f.defaultCwd,scope:'global',key:manual.key});expect(removed.status).toBe(200);
    expect(removed.body.packages).toMatchObject([{configurationSource:f.globalSettings}]);
    await writeFile(f.globalSettings,JSON.stringify({npmCommand:f.command,packages:[]}));
    expect((await f.request(`?cwd=${encodeURIComponent(f.defaultCwd)}&refresh=1`)).status).toBe(200);
    expect(await f.executions()).toHaveLength(1);await ask(); // Editing configuration/GET cannot unload live code.
    expect((await f.request('/reload',{cwd:f.defaultCwd,sessionId})).status).toBe(200);
    available=false;await ask();expect(await readFile(cached,'utf8')).toContain('configured_package_probe');
    expect((await f.services.pluginService.getCatalog({cwd:f.defaultCwd,refresh:true})).packages).toEqual([]);expect(await f.executions()).toHaveLength(1);
  });

  it('clean project replacement supersedes rejected global; absence selects PATH; untrusted body is never opened', async () => {
    const f = await fixture();
    await writeFile(f.globalSettings, '{malformed global');
    await writeFile(f.projectSettings, JSON.stringify({ npmCommand: f.command })); await f.trust(true);
    expect((await f.install('npm:server-project-replacement')).status).toBe(200);
    expect((await f.executions()).at(-1)?.executable).toBe(path.join(f.local, 'bin', 'npm fake'));
    await f.trust(false); await rm(f.globalSettings);
    // On this Linux Docker filesystem, force atime older than mtime/ctime so
    // even relatime records a body read. The later trusted read is the positive
    // control; no filesystem/loader/process mock can hide an actual read.
    await writeFile(f.projectSettings, '{private invalid untrusted body');
    const old = new Date('2000-01-01T00:00:00Z'); await utimes(f.projectSettings, old, old);
    const atime = (await stat(f.projectSettings)).atimeMs;
    expect((await f.request(`?cwd=${encodeURIComponent(f.cwd)}&refresh=1`)).status).toBe(200);
    expect((await f.request('/reload', {})).status).toBe(200);
    expect((await f.request('', { action: 'install', source: 'npm:server-default', scope: 'global', projectTrusted: true })).status).toBe(200);
    expect((await f.executions()).at(-1)?.executable).toBe(path.join(f.bin, 'npm'));
    expect((await stat(f.projectSettings)).atimeMs).toBe(atime);
    await f.trust(true);
    const before = await readFile(f.log, 'utf8');
    expect((await f.install('npm:server-newly-trusted-invalid')).body).toMatchObject({ code: 'INVALID_PLUGIN_NPM_COMMAND' });
    expect((await stat(f.projectSettings)).atimeMs).toBeGreaterThan(atime);
    expect(await readFile(f.log, 'utf8')).toBe(before);
    await rm(f.projectSettings);
    expect((await f.install('npm:server-absent')).status).toBe(200);
  });

  it.each([
    { name: 'global string', global: JSON.stringify({ npmCommand: 'private string' }) },
    { name: 'global null', global: JSON.stringify({ npmCommand: null }) },
    { name: 'global empty', global: JSON.stringify({ npmCommand: [] }) },
    { name: 'global invalid JSON', global: '{private invalid' },
    { name: 'project string', project: JSON.stringify({ npmCommand: 'private override' }) },
    { name: 'project null', project: JSON.stringify({ npmCommand: null }) },
    { name: 'project empty', project: JSON.stringify({ npmCommand: [] }) },
    { name: 'project invalid item', project: JSON.stringify({ npmCommand: ['npm', false] }) },
    { name: 'project invalid JSON', project: '{private invalid' },
    { name: 'project root', project: '[]' },
    { name: 'project unknown diagnostic', project: JSON.stringify({ futurePrivatePolicy: true }) },
    { name: 'project unrelated diagnostic', project: JSON.stringify({ defaultThinkingLevel: 42 }) },
    { name: 'project nonregular', kind: 'directory' },
    { name: 'project linked', kind: 'linked' },
    { name: 'project invalid UTF8', kind: 'utf8' },
    { name: 'project oversized', kind: 'oversized' },
    { name: 'project process-invalid executable', project: JSON.stringify({ npmCommand: ['-private-executable'] }) },
    { name: 'project process-invalid argv', project: JSON.stringify({ npmCommand: ['npm', 'private\u001bvalue'] }) },
    { name: 'invalid project over default', global: 'absent', project: JSON.stringify({ npmCommand: null }) },
    { name: 'saturation over clean replacement', global: JSON.stringify({ modelThinkingLevels: Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`model${index}`, false])) }), project: 'valid' },
  ])('refuses $name without fallback, staging, state publication or eager passive npm validation', async testCase => {
    const f = await fixture(); await f.trust(true);
    const seed = await f.install('npm:server-seed'); expect(seed.status).toBe(200);
    const key = seed.body.packages[0].key;
    if (testCase.global === 'absent') await rm(f.globalSettings);
    else if (testCase.global !== undefined) await writeFile(f.globalSettings, testCase.global);
    if (testCase.project !== undefined) await writeFile(f.projectSettings, testCase.project === 'valid' ? JSON.stringify({ npmCommand: f.command }) : testCase.project);
    if (testCase.kind === 'directory') await mkdir(f.projectSettings);
    if (testCase.kind === 'linked') await symlink(f.globalSettings, f.projectSettings);
    if (testCase.kind === 'utf8') await writeFile(f.projectSettings, Buffer.from([0xff, 0xfe]));
    if (testCase.kind === 'oversized') await writeFile(f.projectSettings, ' '.repeat(300 * 1024));
    const beforeLog = await readFile(f.log, 'utf8');
    expect((await f.request(`?cwd=${encodeURIComponent(f.cwd)}&refresh=1`)).status).toBe(200);
    expect((await f.services.pluginService.getEnabledResourceLocations('extension', { cwd: f.cwd })).length).toBe(0);
    expect((await f.request('/reload', {})).status).toBe(200);
    const state = await readFile(path.join(f.dataDir, 'plugins.json'), 'utf8');
    for (const body of [
      { action: 'install', source: 'npm:server-refused', scope: 'global' },
      { action: 'install', source: 'git:https://github.com/demo/private-repository', scope: 'global' },
      { action: 'update', scope: 'global', key },
      { action: 'update', scope: 'global' },
      { action: 'update' },
    ]) {
      const refused = await f.request('', body); expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ code: 'INVALID_PLUGIN_NPM_COMMAND' });
      expect(JSON.stringify(refused.body)).not.toMatch(/private|future|settings\.json/);
    }
    const check = await f.request('/check', { scope: 'global', key }); expect(check.status).toBe(200);
    expect(check.body.updates).toHaveLength(1);
    expect(check.body.updates[0]).toMatchObject({ state: 'error', message: 'Configuration npmCommand invalide.' });
    expect(await readFile(f.log, 'utf8')).toBe(beforeLog);
    expect(await readFile(path.join(f.dataDir, 'plugins.json'), 'utf8')).toBe(state);
    expect((await f.request(`?cwd=${encodeURIComponent(f.cwd)}&refresh=1`)).body.packages).toHaveLength(1);
    await noResidue(f.dataDir);
  });

  it('concurrent source workspaces retain operation-local commands and share the existing Core state lock', async () => {
    const f = await fixture(); await f.trust(true);
    const other = path.join(f.defaultCwd, '.ai-harness');
    await mkdir(path.join(other, 'bin'));
    const otherExecutable = path.join(other, 'bin', 'npm fake');
    await writeFile(otherExecutable, await readFile(path.join(f.local, 'bin', 'npm fake'))); await chmod(otherExecutable, 0o700);
    await writeFile(path.join(other, 'settings.json'), JSON.stringify({ npmCommand: f.command }));
    const writer = new ProjectTrustManager(path.join(f.dataDir, 'trust.json')); await writer.load(); await writer.trust(f.defaultCwd);
    await writeFile(f.projectSettings, JSON.stringify({ npmCommand: f.command }));
    const results = await Promise.all([
      f.install('npm:server-source-one'),
      f.request('', { action: 'install', scope: 'global', source: 'npm:server-source-two', cwd: f.defaultCwd }),
    ]);
    expect(results.map(result => result.status)).toEqual([200, 200]);
    const entries = await f.executions(); expect(entries).toHaveLength(2);
    expect(entries.find(entry => entry.args.at(-1) === 'server-source-one')?.executable).toBe(path.join(f.local, 'bin', 'npm fake'));
    expect(entries.find(entry => entry.args.at(-1) === 'server-source-two')?.executable).toBe(otherExecutable);
    const catalog = await f.request(`?cwd=${encodeURIComponent(f.cwd)}&refresh=1`);
    expect(catalog.body.packages.map((pkg: { packageName: string }) => pkg.packageName).sort()).toEqual(['server-source-one', 'server-source-two']);
    await noResidue(f.dataDir);
  });

  it('captures immutable options at admission without mutating the passive singleton', async () => {
    const f = await fixture(); await f.trust(true);
    const admitted = await f.services.resolvePluginOperation({ cwd: f.cwd });
    await writeFile(f.globalSettings, JSON.stringify({ npmCommand: ['-private-invalid-after-admission'] }));
    expect((await admitted.service.install({ ...admitted.context, scope: 'global', source: 'npm:server-admitted' })).packages).toHaveLength(1);
    const entries = await f.executions(); expect(entries).toHaveLength(1);
    expect(entries[0].executable).toBe(path.join(f.dataDir, 'bin', 'npm fake'));
    expect((await f.install('npm:server-new-admission')).status).toBe(400);
    expect((await f.services.pluginService.getCatalog({ cwd: f.cwd, refresh: true })).packages).toHaveLength(1);
    expect(await f.executions()).toEqual(entries);
  });

  it('admitted project policy refuses global install/check/update after independent persisted revocation', async () => {
    const f = await fixture(); await f.trust(true);
    await writeFile(f.projectSettings, JSON.stringify({ npmCommand: f.command }));
    const seed = await f.install('npm:server-seed'); expect(seed.status).toBe(200);
    const key = seed.body.packages[0].key;
    const statePath = path.join(f.dataDir, 'plugins.json');
    const files = [statePath, f.globalSettings, f.projectSettings, path.join(f.local, 'bin', 'npm fake')];
    const bytes = await Promise.all(files.map(file => readFile(file)));
    const entries = await f.executions();
    const admission = f.services.resolvePluginOperation.bind(f.services);
    // Real admission and Core service; only timing is controlled here. The independent
    // writer revokes AFTER settings capture, not before the request's eligibility read.
    vi.spyOn(f.services, 'resolvePluginOperation').mockImplementation(async input => {
      const operation = await admission(input);
      await f.trust(false);
      return operation;
    });
    for (const body of [
      { action: 'install', source: 'npm:server-refused', scope: 'global', projectTrusted: true },
      { action: 'update', key, scope: 'global' },
      { action: 'update', scope: 'global' },
    ]) {
      await f.trust(true);
      const result = await f.request('', body);
      expect(result.status).toBe(409);
      expect(result.body).toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    }
    await f.trust(true);
    const check = await f.request('/check', { key, scope: 'global', projectTrusted: true });
    expect(check.status).toBe(200);
    expect(check.body.updates[0]).toMatchObject({ state: 'error', message: 'Vérification impossible.' });
    expect(await f.executions()).toEqual(entries);
    expect(await Promise.all(files.map(file => readFile(file)))).toEqual(bytes);
    await noResidue(f.dataDir);
  });

  it('missing selected executable never falls back and leaves existing package/state intact', async () => {
    const f = await fixture(); await f.trust(true);
    const seed = await f.install('npm:server-seed'); const key = seed.body.packages[0].key;
    const state = await readFile(path.join(f.dataDir, 'plugins.json'), 'utf8'); const log = await readFile(f.log, 'utf8');
    await writeFile(f.projectSettings, JSON.stringify({ npmCommand: ['./private-missing', 'private-prefix'] }));
    for (const body of [{ action: 'install', scope: 'global', source: 'npm:server-failed' }, { action: 'update', key, scope: 'global' }]) {
      const failure = await f.request('', body); expect(failure.status).toBe(502);
      expect(failure.body).toEqual({ error: 'Internal server error' }); expect(JSON.stringify(failure.body)).not.toContain('private');
    }
    expect((await f.request('/check', { key })).body.updates[0]).toMatchObject({ state: 'error', message: 'Vérification impossible.' });
    expect(await readFile(f.log, 'utf8')).toBe(log); expect(await readFile(path.join(f.dataDir, 'plugins.json'), 'utf8')).toBe(state);
    await noResidue(f.dataDir);
  });

  it('restricted provider administration still refuses every package/executable operation and import', async () => {
    const f = await fixture(true);
    for (const [route, body] of [
      ['', { action: 'install', scope: 'global', source: 'npm:server-forbidden' }],
      ['', { action: 'update' }], ['/check', {}], ['/reload', {}],
    ] as const) {
      const result = await f.request(route, body); expect(result.status).toBe(409);
      expect(result.body).toMatchObject({ code: 'PROVIDER_REFERENCE_OWNER_UNAVAILABLE' });
    }
    await expect(f.services.resolvePluginOperation({ cwd: f.cwd })).rejects.toMatchObject({ code: 'PROVIDER_REFERENCE_OWNER_UNAVAILABLE' });
    expect(await readFile(f.log, 'utf8')).toBe('');
    // A real arbitrary extension must not be imported on restricted reload.
    const extensions = path.join(f.dataDir, 'extensions'); await mkdir(extensions);
    const marker = path.join(f.root, 'import-marker');
    await writeFile(path.join(extensions, 'forbidden.mjs'), `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'executed'); export default () => {};`);
    expect((await f.services.reloadResources({ cwd: f.cwd })).loadedExtensions).toEqual([]);
    expect(await readdir(f.root)).not.toContain('import-marker');
  });
});
