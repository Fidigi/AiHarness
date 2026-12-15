// Audit-only real PTY exercise, independent from Web evidence. Reuses the repository's node-pty driver API.
import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const {spawn}=await import('/app/node_modules/node-pty/lib/index.js');
const f=JSON.parse(await fs.readFile('/audit/evidence/fixture.json','utf8')),native=f.platform==='native';
const batch=process.env.AUDIT_BATCH??'initial';
const row={platform:f.platform,batch,passed:false,transport:'real PTY, 100 columns x 32 rows',steps:[]};let terminal,output='',exited;
const normalized=()=>output.replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g,'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'');
const provider=()=>fetch(f.providerBase+'/audit/state').then(r=>r.json());const before=(await provider()).records.length;
async function waitFor(text,label){const end=Date.now()+25000;while(!normalized().includes(text)){if(exited)throw Error('PTY exited: '+JSON.stringify(exited));if(Date.now()>end)throw Error('PTY observation timeout: '+label);await new Promise(r=>setTimeout(r,100));}row.steps.push({label,observed:true});}
try{
 const args=native?['/app/packages/cli/dist/index.js','--approve','--no-context-files','--no-session','--no-extensions','--no-mcp','--no-skills','--no-prompt-templates','--provider','mock','--model','mock-model','--thinking','off','--tui-mode','fullscreen','-e','/audit-fixture/data/extensions/audit.mjs']:['/audit/pi-web/node_modules/@earendil-works/pi-coding-agent/dist/cli.js','--no-session','--no-extensions','--no-mcp','--no-skills','--no-prompt-templates','--provider','audit-loopback','--model','audit-model','--thinking','off','-e','/audit-fixture/agent/extensions/audit.js'];
 row.argv=args;terminal=spawn(process.execPath,args,{cwd:f.cwd,cols:100,rows:32,name:'xterm-256color',env:{...process.env,HOME:f.root+'/home',TERM:'xterm-256color',AI_HARNESS_AGENT_DIR:f.root+'/data',PI_CODING_AGENT_DIR:f.agent,PI_SKIP_VERSION_CHECK:'1',PI_OFFLINE:'1',AI_HARNESS_MASTER_KEY:'a2'.repeat(32)}});
 terminal.onData(data=>{output+=data;if(data.includes('\x1b[6n'))terminal.write('\x1b[1;1R');});terminal.onExit(event=>{exited=event;});
 await waitFor(native?'mock-model':'audit-model','interactive startup');
 if(!native){await waitFor('Audit extension session ready','extension startup completed');await new Promise(r=>setTimeout(r,300));terminal.write('/audit-note\r');await waitFor('Audit plugin widget ready','widget');await waitFor('Audit custom renderer: Audit native custom message','custom TUI message renderer');}
 terminal.write('/audit-panel\r');await waitFor(native?'Counter: 0':'Audit counter 0','custom component');terminal.write('j');await waitFor(native?'Counter: 1':'Audit counter 1','custom input and redraw');terminal.write('\r');
 if(!native)await waitFor('Audit panel closed','custom completion');else await waitFor('Audit panel result:','custom completion');
 row.providerCalls=(await provider()).records.length-before;assert.equal(row.providerCalls,0);row.passed=true;
}catch(e){row.error=String(e.stack??e);}finally{terminal?.kill();await fs.writeFile('/audit/evidence/tui-'+batch+'.typescript',output);await fs.writeFile('/audit/evidence/tui-'+batch+'.txt',normalized());row.exitAtCollection=exited;await fs.writeFile('/audit/evidence/tui-'+batch+'-result.json',JSON.stringify(row,null,2));}
console.log(JSON.stringify(row,null,2));if(!row.passed)process.exitCode=1;
