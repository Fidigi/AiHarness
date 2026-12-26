import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from './packages/cli/src/cli/fixtures/terminal-output.mjs';
import { spawn } from 'node-pty';
import { JsonlSessionStore } from '@ai-harness/core';

const current=process.argv.includes('--current');
const entries=['first','second','third','second'];
for(const version of ['old','reference']) {
  const base=`/${version}/node_modules/@earendil-works/pi-tui/dist`;
  const { Editor }=await import(base+'/components/editor.js');
  const { allocateImageId }=await import(base+'/terminal-image.js');
  const editor=new Editor({requestRender(){}},{});
  for(const entry of entries)editor.addToHistory(entry);
  const history=[];
  for(let i=0;i<3;i++){editor.navigateHistory(-1);history.push(editor.getText());}
  assert.deepEqual(history,['second','third',version==='old'?'second':'first']);
  const random=Math.random;
  let id;
  try {Math.random=()=>1-Number.EPSILON; id=allocateImageId();} finally {Math.random=random;}
  console.log(version,{history,id});
  assert.equal(id,version==='old'?0xfffffffe:0x7fffffff);
}
const {TerminalUI}=await import('./packages/cli/dist/tui/terminal-ui.js');
const random=crypto.randomInt;
try {
  crypto.randomInt=(min,max)=>{assert.equal(min,1);return max-1;};syncBuiltinESMExports();
  const id=new TerminalUI().nextImageId();
  console.log('native',{id});assert.equal(id,current?0x7fffffff:0xffffffff);
}finally{crypto.randomInt=random;syncBuiltinESMExports();}
for(const mode of ['regular','fullscreen']) {
  const root=await mkdtemp('/tmp/aih-editor-delta-'),cwd=root+'/work',sessions=root+'/sessions';await mkdir(cwd);
  const tty=spawn(process.execPath,['/app/packages/cli/dist/index.js','--no-approve','--offline','--no-extensions','--no-tools','--model','mock/mock-model',
    '--session-dir',sessions,'--session-id','history','--theme','dark','--tui-mode',mode],{cwd,cols:130,rows:30,
    env:{HOME:root,TERM:'xterm-256color',TERM_PROGRAM:'Tabby',AI_HARNESS_AGENT_DIR:root+'/agent',PATH:process.env.PATH,NO_COLOR:'1'}});
  let output='',exit;
  tty.onData(chunk=>{output+=chunk;});tty.onExit(row=>{exit=row.exitCode;});
  const wait=async check=>{for(let i=0;i<200;i++){if(await check(stripVTControlCharacters(output)))return;await sleep(25);}console.log('saved',await users());throw new Error(`Timed out in ${mode}: ${stripVTControlCharacters(output).slice(-960)}`);};
  const users=async()=> (await new JsonlSessionStore(sessions).loadSession('history'))?.messages.filter(m=>m.role==='user').map(m=>m.content);
  try{
    await wait(text=>text.includes('editor ready · Enter send'));
    const click=mode==='fullscreen'?'\x1b[<2;4;5M\x1b[<2;4;5m':'';
    for(const [index,line] of [...entries,'\x1b[A\x1b[A\x1b[A-recalled',click+'\x1b[200~PASTE_ONCE\x1b[201~'].entries()){
      console.log(mode,index);output='';tty.write(line+'\r');
      await wait(async text=>text.includes('[Mock AI Response]') && text.lastIndexOf('editor ready · Enter send')>text.lastIndexOf('[Mock AI Response]') && (await users())?.length===index+1);
    }
    tty.write('/quit\r');await wait(()=>exit!==undefined);assert.equal(exit,0);
    const prompts=await users();console.log(mode,prompts);
    assert.deepEqual(prompts,[...entries,(current?'first':'second')+'-recalled','PASTE_ONCE']);
  }finally{if(exit===undefined)tty.kill('SIGKILL');await rm(root,{recursive:true,force:true});}
}
