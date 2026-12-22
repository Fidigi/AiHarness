// Pi 1.8 TUI, synthetic fd, native emitted Main PTYs and loopback HTTP. No real files or provider.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { CombinedAutocompleteProvider } from './node_modules/@earendil-works/pi-tui/dist/autocomplete.js';
import { JsonlSessionStore, ProjectTrustManager } from '/app/packages/core/dist/index.js';
const { spawn } = createRequire('/app/package.json')('node-pty');
const root = await mkdtemp('/tmp/dash-complete-'), cwd = `${root}/work`, sessions = `${root}/sessions`;
const env = { PATH:`${root}:/usr/bin:/bin`, HOME:root, TERM:'xterm-256color', NO_COLOR:'1', AI_HARNESS_AGENT_DIR:`${root}/agent` };
const approved = process.argv.includes('--approved');
const queries = ['-test','-u'];
const calls = async () => (await readFile(`${root}/args`,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
async function physical(mode) {
  const tty = spawn(process.execPath,['/app/packages/cli/dist/index.js','--offline','--approve','--no-context-files','--no-tools','--no-extensions',
    '--session-dir',sessions,'--session-id',mode,'--model','mock/mock-model','--theme','dark','--tui-mode',mode],{cwd,env,cols:130,rows:30});
  let out='',exit; tty.onData(chunk=>{out+=chunk;assert(out.length<200000)});tty.onExit(row=>{exit=row});
  const wait=async ready=>{for(let i=0;i<500;i++){if(ready(stripVTControlCharacters(out)))return;await delay(10)}assert.fail(JSON.stringify({exit,out:out.slice(-500)}));};
  try {
    await wait(s=>s.includes('editor ready · Enter send'));
    if (approved) {
      out=''; tty.write('@'); await wait(s=>s.includes('-test.txt') && s.includes('-u.txt'));
      assert(!out.includes('ignored.txt'));
      tty.write('\x15'); await delay(100);
    }
    for (const q of queries) {
      out=''; tty.write(`@${q}`); await wait(s=>s.includes(`@${q}`));
      if (approved) {
        await wait(s=>s.includes(`> ${q}.txt`));
        assert(!out.includes('ignored.txt') && !out.includes('NOT_PROMPT_CONTENT'));
        tty.write(q==='-test'?'\t':'\r'); await wait(s=>s.includes(`@${q}.txt `));
        assert.equal((await new JsonlSessionStore(sessions).loadSession(mode))?.messages.length ?? 0,queries.indexOf(q)*2);
      } else {
        tty.write('\t'); await delay(350);
        assert(!out.includes(`${q}.txt`) && !out.includes('ignored.txt'));
      }
      out=''; tty.write('\r');
      const store = new JsonlSessionStore(sessions);
      const count = queries.indexOf(q)+1;
      for(let i=0;i<500;i++) {
        if ((await store.loadSession(mode))?.messages.filter(m=>m.role==='assistant').length===count) break;
        await delay(10);
      }
      assert.equal((await store.loadSession(mode)).messages.filter(m=>m.role==='assistant').length,count);
      await wait(s=>s.includes('[Mock AI Response]') && s.lastIndexOf('editor ready · Enter send')>s.lastIndexOf('[Mock AI Response]'));
    }
    tty.write('/quit\r');await wait(()=>exit); assert.equal(exit.exitCode,0);
  } finally { if (!exit) tty.kill('SIGKILL'); }
  const session = await new JsonlSessionStore(sessions).loadSession(mode);
  assert.deepEqual(session.messages.filter(m=>m.role==='user').map(m=>m.content),approved?['@-test.txt','@-u.txt']:['@-test','@-u']);
  console.log(mode,approved?'two completed prompts after separate submits':'two unchanged literal prompts');
}
try {
  await mkdir(cwd); await mkdir(env.AI_HARNESS_AGENT_DIR); await mkdir(`${root}/data`);
  assert.equal(spawnSync('git',['init','-q'],{cwd,env}).status,0);
  await writeFile(`${cwd}/.gitignore`,'-u-ignored.txt\n');
  for(const name of ['-test.txt','-u.txt','-u-ignored.txt']) await writeFile(`${cwd}/${name}`,'NOT_PROMPT_CONTENT');
  await writeFile(`${root}/fd`, `#!${process.execPath}
    const args=process.argv.slice(2);
    require('node:fs').appendFileSync('${root}/args',JSON.stringify(args)+'\\n');
    if(args.at(-2)==='--') console.log('./'+args.at(-1)+'.txt');
    else if(args.includes('-u')) console.log('./-u-ignored.txt');`, {mode:0o700});
  const provider = new CombinedAutocompleteProvider([],cwd,`${root}/fd`);
  for(const q of queries) {
    const token = '@'+q;
    const result = await provider.getSuggestions([token],0,token.length,{signal:new AbortController().signal});
    assert.deepEqual(result.items.map(item=>item.value),[token+'.txt']);
    assert.deepEqual(provider.applyCompletion([token],0,token.length,result.items[0],result.prefix).lines,[token+'.txt ']);
  }
  const args = await calls(); assert.equal(args.length,4);
  for(const [i,argv] of args.entries()) {
    assert.deepEqual(argv.slice(-2),['--',queries[Math.floor(i/2)]]);
    assert(argv.includes('--hidden') && argv.includes('--follow') && !argv.includes('--no-ignore'));
    assert.equal(argv.includes('--max-depth'),i%2===0);
  }
  console.log('four released fd argument lists, two completed drafts');
  for (const mode of ['regular','fullscreen']) await physical(mode);
  assert.deepEqual(await calls(),args);
  const trust = new ProjectTrustManager(`${root}/data/trust.json`); await trust.load(); await trust.trust(cwd);
  process.env.AI_HARNESS_ADMIN_TOKEN='synthetic-dash-index'; process.env.AI_HARNESS_AUTH_TOKEN='synthetic-ordinary';
  const {start,stop}=await import('/app/packages/server/dist/index.js');
  const server=await start({port:0,host:'127.0.0.1',dataDir:`${root}/data`,allowedRoots:[cwd],defaultCwd:cwd,enableMockProvider:true});
  try {
    for(const q of queries) {
      const url=`http://127.0.0.1:${server.port}/api/files/index?cwd=${encodeURIComponent(cwd)}&q=${q}`;
      assert.equal((await fetch(url)).status,401);
      const reply=await fetch(url,{headers:{Authorization:'Bearer synthetic-dash-index'}});
      assert.equal(reply.status,200);assert.deepEqual((await reply.json()).files,[q+'.txt']);
    }
    console.log('two authenticated index queries, two denials');
  } finally { await stop(); }
} finally { await rm(root,{force:true,recursive:true}); }
