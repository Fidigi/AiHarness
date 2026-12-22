// Offline only. Independent home, config and working directory; no real user state or service.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { collectProviderModelCatalog, discoverProviderModelIds, loadAgentSettings, MockProvider, resolveModelScope } from '/app/packages/core/dist/index.js';
const { spawn } = createRequire('/app/package.json')('node-pty');
const root = await mkdtemp('/tmp/diagnostics-'), cwd=`${root}/work`,agentDir=`${root}/agent`,piDir=`${root}/pi`;
const pi='./node_modules/@earendil-works/pi-coding-agent/dist';
const cli='/app/packages/cli/dist/index.js', probe=`${root}/instrument.mjs`;
const env={HOME:root,PATH:process.env.PATH,TERM:'xterm-256color',AI_HARNESS_AGENT_DIR:agentDir,PI_TELEMETRY:'1',NODE_OPTIONS:`--import=${probe}`};
const args=[cli,'--no-approve','--no-context-files','--no-tools','--no-extensions','--no-session','--model','mock/mock-model'];
const models=JSON.stringify({providers:{local:{baseUrl:'http://127.0.0.1:9/v1',api:'openai-completions',apiKey:'synthetic-foreign',models:[{id:'local-model',contextWindow:'32000'}]}}});
const settings=JSON.stringify({defaultProvider:'mock',defaultModel:123,enableInstallTelemetry:true,enableAnalytics:true});
async function discovery() {
  const provider=new MockProvider({type:'mock',model:'id-0'});
  let calls=0,reads=0;
  provider.canDiscoverModels=()=>true;
  provider.getAvailableModels=async()=>{calls++;return Array.from({length:10000},(_,i)=>'id-'+i);};
  provider.getModelApi=()=>{reads++;return 'openai-completions';};
  assert.equal((await discoverProviderModelIds(provider)).length,500);
  const catalogue=await collectProviderModelCatalog(new Map([['large',provider]]),{maxModels:10000});
  const entries=catalogue[0].models;
  assert.equal(entries.filter(row=>row.id.startsWith('id-')).length,10000);
  assert.equal(calls,2);assert(reads<=entries.length);
  const prior=reads;const selected=resolveModelScope(['large/id-9999','large/id-?[0-2]'],entries);
  assert.equal(selected.models[0].model.id,'id-9999'); assert.equal(selected.models.length,28);
  assert.equal(reads,prior); assert.equal(calls,2);
  assert.equal(resolveModelScope(['*'.repeat(501)],entries).models.length,0);
  assert.equal(resolveModelScope(['large/id-{1..100001}*'],entries).models.length,0);
  console.log({entries:entries.length,reads,calls});
}
async function interactive(mode) {
  const tty=spawn(process.execPath,[...args,'--tui-mode',mode],{cwd,env:{...env,TMPDIR:`${root}/notdir`,VISUAL:'/bin/false'},cols:150,rows:30});
  let out='',exit; tty.onData(chunk=>{out+=chunk;assert(out.length<240000)});tty.onExit(row=>{exit=row});
  const wait=async ready=>{for(let i=0;i<500;i++){if(ready(stripVTControlCharacters(out)))return;await delay(10)}assert.fail(JSON.stringify({exit,out:stripVTControlCharacters(out).slice(-600)}));};
  try {
    await wait(s=>s.includes('editor ready'));const clean=stripVTControlCharacters(out);
    assert(clean.includes('[defaultModel]')); assert(clean.includes('enableInstallTelemetry is unsupported by CLI (stored only)'));
    assert(!clean.includes('synthetic-foreign'));
    tty.write('keep-draft'); await wait(s=>s.includes('keep-draft'));out='';tty.write('\x07');
    await wait(s=>s.includes('ENOTDIR')); assert(!out.includes('[Mock AI Response]'));
    tty.write('-more');await wait(s=>s.includes('keep-draft-more'));tty.write('\x15/quit\r');await wait(()=>exit); assert.equal(exit.exitCode,0);
    console.log(mode,'settings warning and retained draft');
  } finally { if (!exit) tty.kill('SIGKILL'); }
}
try {
  await discovery();
  for(const directory of [cwd,agentDir,piDir])await mkdir(directory);
  for(const directory of [agentDir,piDir])await writeFile(`${directory}/models.json`,models);
  await writeFile(`${agentDir}/settings.json`,settings);await writeFile(`${root}/notdir`,'file');
  const {createAgentSessionServices}=await import(`${pi}/core/agent-session-services.js`);
  const services=await createAgentSessionServices({cwd,agentDir:piDir,resourceLoaderOptions:{noExtensions:true,noSkills:true,noPromptTemplates:true,noThemes:true}});
  const warnings=services.diagnostics.filter(d=>d.message.startsWith('models.json error:'));
  assert.equal(warnings.length,1);assert.equal(warnings[0].type,'warning');assert(warnings[0].message.includes('providers.local.models.0.contextWindow'));
  const loaded=await loadAgentSettings({cwd,agentDir,homeDir:root,projectTrusted:false});
  assert.equal(loaded.settings.defaultModel,undefined);assert.deepEqual(loaded.diagnostics.map(d=>d.setting),['defaultModel']);
  await writeFile(probe,`import {appendFileSync} from 'node:fs';
    globalThis.fetch=async()=>{appendFileSync('${root}/requests','fetch\\n');throw Error('disabled')};`);
  for(const mode of ['print','json','rpc']) {
    const child=spawnSync(process.execPath,[...args,...(mode==='print'?['--print']:['--mode',mode]),...(mode==='rpc'?[]:['hello'])],
      {cwd,env,encoding:'utf8',timeout:15000,input:mode==='rpc'?'{"type":"get_state","id":"probe"}\n':''});
    assert.equal(child.status,0,JSON.stringify([child.signal,child.stderr.slice(-500)]));
    assert.equal(child.stderr.split('Warning: Settings ignored').length,2); assert(child.stderr.includes('[defaultModel]'));
    assert(!child.stdout.includes('Warning: Settings ignored'));assert(!`${child.stdout}${child.stderr}`.includes('synthetic-foreign'));
    if(mode!=='print')for(const line of child.stdout.trim().split('\n'))JSON.parse(line);
    assert(child.stdout.includes(mode==='rpc'?'"success":true':'[Mock AI Response]'));
    console.log(mode,'one stderr warning');
  }
  for(const mode of ['regular','fullscreen'])await interactive(mode);
  await assert.rejects(readFile(`${root}/requests`),{code:'ENOENT'});
  assert.equal(await readFile(`${agentDir}/settings.json`,'utf8'),settings);
  assert.equal(await readFile(`${agentDir}/models.json`,'utf8'),models);
  console.log('unchanged inputs and no fetch');
} finally { await rm(root,{force:true,recursive:true}); }
