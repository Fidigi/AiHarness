// Offline only. Synthetic wl-copy; the pinned export reads its own synthetic header, never native sessions.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { JsonlSessionStore, SessionManager } from '/app/packages/core/dist/index.js';
import { copyToClipboard } from '/app/packages/cli/dist/utils/system-integration.js';
const { spawn } = createRequire('/app/package.json')('node-pty');
const release = './node_modules/@earendil-works/pi-coding-agent/dist';
const root = await mkdtemp('/tmp/terminal-literal-'), cwd = `${root}/work`, sessions = `${root}/sessions`;
const text = 'def a\n  amount = "$5.00 $$ $& $1"\nend';
const env = { PATH:root, HOME:root, WAYLAND_DISPLAY:'synthetic', TERM:'xterm-256color', NO_COLOR:'1', AI_HARNESS_AGENT_DIR:`${root}/agent` };
try {
  await mkdir(cwd);
  await writeFile(`${root}/wl-copy`, `#!${process.execPath}
    const fs = require('node:fs');
    fs.writeFileSync('${root}/copied',JSON.stringify([process.argv.slice(2),fs.readFileSync(0,'utf8')]));`, {mode:0o700});
  const copied = async () => {
    const data = JSON.parse(await readFile(`${root}/copied`,'utf8')); await rm(`${root}/copied`); return data;
  };
  Object.assign(process.env, env);
  for (const [prefix, ext] of [['./old/src','ts'],[release,'js']]) {
    const peer = await import(`${prefix}/utils/clipboard.${ext}`);
    await peer.copyToClipboard(text);
    assert.deepEqual(await copied(), [ext === 'ts' ? [] : ['-t','text/plain'],text]);
  }
  assert.equal(await copyToClipboard(text),'wl-copy'); assert.deepEqual(await copied(), [['-t','text/plain'],text]);
  const template = `${release}/core/export-html`;
  const { initTheme } = await import(`${release}/modes/interactive/theme/theme.js`); initTheme('dark');
  const { CURRENT_SESSION_VERSION } = await import(`${release}/core/session-manager.js`);
  const { exportFromFile } = await import(`${template}/index.js`);
  const file = `${root}/pi.jsonl`;
  await writeFile(file,JSON.stringify({type:'session',version:CURRENT_SESSION_VERSION,id:'fixture',timestamp:new Date(0).toISOString(),cwd})+'\n');
  const html = await readFile(await exportFromFile(file,`${root}/pi.html`),'utf8');
  assert(html.includes('$${totalCost.toFixed(3)}'));
  for (const script of ['template.js','vendor/marked.min.js','vendor/marked-cjk-friendly.min.js','vendor/highlight.min.js']) {
    assert(html.includes(await readFile(new URL(`${template}/${script}`,import.meta.url),'utf8')),script);
  }
  const store = new JsonlSessionStore(sessions), manager = new SessionManager({store});
  const session = await manager.create({cwd,title:'Literal $$ $&'});
  await manager.addMessage(session.id,{role:'assistant',content:text});
  const args=['/app/packages/cli/dist/index.js','--offline','--approve','--no-context-files','--no-tools','--no-extensions','--session-dir',sessions,
    '--session-id',session.id,'--model','mock/mock-model'];
  const verify = async name => {
    const doc = await readFile(`${cwd}/${name}.html`,'utf8');
    assert(doc.includes('Literal $$ $&amp;')); assert(doc.includes('$5.00 $$ $&amp; $1')); assert(!doc.includes('<script'));
  };
  for(const mode of ['regular','fullscreen']) {
    const tty=spawn(process.execPath,[...args,'--theme','dark','--tui-mode',mode],{cwd,env,cols:120,rows:30});
    let out='',exit; tty.onData(chunk=>{out+=chunk;assert(out.length<200000)});tty.onExit(row=>{exit=row});
    const wait=async ready=>{for(let i=0;i<500;i++){if(ready())return;await delay(10)}assert.fail(JSON.stringify({exit,out:out.slice(-500)}));};
    try {
      await wait(()=>out.includes('editor ready'));tty.write('/copy\r');
      await wait(()=>out.includes('wl-copy')&&out.lastIndexOf('editor ready')>out.lastIndexOf('wl-copy'));
      assert.deepEqual(await copied(),[['-t','text/plain'],text]);
      out='';tty.write(`\x1b[200~/export html ${mode}.html\x1b[201~\r`);
      await wait(()=>out.includes('Exported session')&&out.lastIndexOf('editor ready')>out.lastIndexOf('Exported session'));
      await verify(mode); tty.write('/quit\r');await wait(()=>exit); assert.equal(exit.exitCode,0);
    } finally { if (!exit) tty.kill('SIGKILL'); }
  }
  const rpc=spawnSync(process.execPath,[...args,'--mode','rpc'],{cwd,env,encoding:'utf8',timeout:12000,
    input:JSON.stringify({type:'export_html',outputPath:'rpc.html',id:'export'})+'\n'});
  assert.equal(rpc.status,0,rpc.stderr);assert(rpc.stdout.trim().split('\n').map(line=>JSON.parse(line)).some(row=>row.id==='export'&&row.success));
  await verify('rpc'); console.log('pinned clipboard pair, four embedded scripts, native copy x3, PTY HTML x2 and RPC HTML passed');
} finally { await rm(root,{force:true,recursive:true}); }
