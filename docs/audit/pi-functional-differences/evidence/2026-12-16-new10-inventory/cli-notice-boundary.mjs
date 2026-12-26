// Run from /app in the offline test image, with both released coding-agent installations.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { spawn } from 'node-pty';
import { getTranscriptNotices, JsonlSessionStore, SessionManager } from '/app/packages/core/dist/index.js';
import * as terminal from '/app/packages/cli/dist/tui/cache-notices.js';
const approved = process.argv.includes('--approved');

const keys = ['cacheMisses','cacheWarming','compactionCosts','reasoningDrops'];
const cases = [
  ['unset', {}, {}, false, '0000', '11'],
  ['legacy', {showCacheMissNotices:true}, {}, true, '1111', '11'],
  ['hidden', {showCacheMissNotices:false}, {}, false, '0000', '00'],
  ['override', {showCacheMissNotices:true,notices:{cacheMisses:false}}, {notices:{cacheWarming:false}}, true, '0011', '11'],
  ['single', {notices:{cacheWarming:true}}, {}, false, '0100', '11'],
];
const root = await mkdtemp('/tmp/notice-boundary-');
try {
  const cwd = `${root}/project`, agent = `${root}/agent`, sessions = `${root}/sessions`;
  for(const path of [agent,`${cwd}/.ai-harness`,`${cwd}/.pi`]) await mkdir(path,{recursive:true});
  const manager = new SessionManager({store:new JsonlSessionStore(sessions)});
  const session = await manager.create({cwd,title:'notice-history'});
  const model = {provider:'anthropic',model:'claude-sonnet-4-6'};
  await manager.addMessage(session.id,{...model,role:'assistant',content:'cached reply',usage:{cacheReadTokens:100000,outputTokens:1}});
  await manager.recordProviderUsage(session.id,{...model,usage:{cacheReadTokens:100000,outputTokens:1,costUsd:0.03}},session.activeLeafId);
  await manager.addMessage(session.id,{...model,role:'assistant',content:'uncached reply',api:'anthropic-messages',
    metadata:{reasoningDrops:2},usage:{inputTokens:100000,outputTokens:1}});
  await manager.applyCompaction(session.id,'Synthetic summary',session.messages[0].id,{usage:{totalTokens:31,costUsd:0.041}});
  const entries = await manager.getActiveBranchEntries(session.id);
  const kinds = getTranscriptNotices(entries,Object.fromEntries(keys.map(key=>[key,true]))).map(row=>row.kind).sort();
  assert.deepEqual(kinds,['cache_miss','cache_warm','reasoning_dropped','summary_cost']);
  if (approved) assert.deepEqual(terminal.formatCliTranscriptNotices(entries,Object.fromEntries(keys.map(key=>[key,true]))).map(row=>row.kind).sort(),kinds);
  else assert.deepEqual(terminal.formatCliCacheNotices(entries).map(row=>row.kind).sort(),['cache_miss','cache_warm']);
  console.log('native Core',kinds,'approved',approved);
  await writeFile(`${agent}/keybindings.json`,JSON.stringify([{id:'history',keys:['f4'],action:'transcript.up'}]));
  for(const [name,global,project,old,reference,native] of cases) {
    for(const dir of ['old','reference']) {
      const {SettingsManager} = await import(`/${dir}/node_modules/@earendil-works/pi-coding-agent/dist/core/settings-manager.js`);
      const profile = `${root}/${dir}`;
      await mkdir(profile,{recursive:true});
      await writeFile(`${profile}/settings.json`,JSON.stringify(global));
      await writeFile(`${cwd}/.pi/settings.json`,JSON.stringify(project));
      const loaded = SettingsManager.create(cwd,profile,{projectTrusted:true});
      const result = dir==='old'?loaded.getShowCacheMissNotices():keys.map(key=>Number(loaded.getNotices()[key])).join('');
      console.log(name,dir,result);assert.equal(result,dir==='old'?old:reference);
    }
    const settings = JSON.stringify({...global,quietStartup:true,cacheWarming:'off'});
    await writeFile(`${agent}/settings.json`,settings);
    await writeFile(`${cwd}/.ai-harness/settings.json`,JSON.stringify(project));
    for(const mode of ['regular','fullscreen']) {
      const child = spawn(process.execPath,['/app/packages/cli/dist/index.js','--approve','--offline','--no-extensions','--no-context-files',
        '--model','mock/mock-model','--session-dir',sessions,'--session',session.id,'--tui-mode',mode],{cwd,cols:150,rows:42,
        env:{PATH:process.env.PATH,HOME:root,AI_HARNESS_AGENT_DIR:agent,TERM:'xterm-256color',NO_COLOR:'1'}});
      let text='',exit;
      child.onData(chunk=>{text+=chunk;});child.onExit(value=>{exit=value;});
      const wait=async ready=>{for(let i=0;i<500;i++){if(ready())return;await delay(20);}throw Error(`${name}/${mode}: ${JSON.stringify(exit)} ${stripVTControlCharacters(text).slice(-600)}`);};
      try {
        await wait(()=>text.includes('notice-history'));
        if(mode==='regular') child.write('\x1bOS');
        await wait(()=>text.includes('uncached reply'));
        child.write('/quit\r');await wait(()=>exit);assert.equal(exit.exitCode,0);
        const visible=stripVTControlCharacters(text);
        const flags=['Cache miss','Cache warmed','Compaction · 31 tokens · $0.04100','Reasoning items dropped: 2']
          .map(label=>Number(visible.includes(label))).join('');
        console.log(name,mode,flags);assert.equal(flags,approved?reference:`${native}00`);
        assert.equal(await readFile(`${agent}/settings.json`,'utf8'),settings);
      } finally {if(!exit) child.kill('SIGKILL');}
    }
  }
} finally {await rm(root,{recursive:true,force:true});}
