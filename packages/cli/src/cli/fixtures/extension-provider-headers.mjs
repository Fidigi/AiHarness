import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { JsonlSessionStore, SessionManager } from '@ai-harness/core';

const scenario=process.argv[2], alias=scenario.startsWith('alias-warm-'), warming=alias||scenario.startsWith('warm-'), mode=scenario.replace(/^(?:alias-)?warm-/,'');
const binding=warming && mode!=='rpc' && !alias?'openai':'mock'; assert.ok(['print', 'json', 'rpc', 'regular', 'fullscreen'].includes(mode));
const terminalMode = ['regular', 'fullscreen'].includes(mode);
const root = await mkdtemp(path.join(os.tmpdir(), 'aih-wire-headers-'));
const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
await mkdir(cwd); await mkdir(agent);
await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ quietStartup: true, compaction: { enabled: false } }));
const extension = path.join(agent, 'wire.mjs'), trace = path.join(root, 'native-scope.json');
await writeFile(extension, `import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {writeFileSync} from 'node:fs';
import {OpenAiProvider} from '@ai-harness/core';
export default async api => {
  let read=false,received=false,calls=0,expectedProvider,requestSeen=false,responseSeen=false,eventSeen=false,turns=0,headers=0,requests=0,responses=0;
  let releaseForeground;const gate=new Promise(done=>releaseForeground=done);let warmCalls=0,warmEvents=0,warmDecisions=0;
  const server=createServer(async(request,response)=>{
    let body='';for await(const chunk of request)body+=chunk;
    assert.equal(request.headers.authorization,'Bearer WIRE_NEW_PRIVATE');
    assert.equal(request.headers['x-remove'],undefined);
    assert.equal(JSON.parse(body).model,'gpt-4o');assert.equal(JSON.parse(body).metadata.nativeWire,'WIRE_NATIVE_PAYLOAD');received=true;const warm=JSON.parse(body).max_tokens===1;if(warm)warmCalls++;else if(++calls===1&&${warming})await gate;
    response.setHeader('x-native-response','OBSERVABLE');
    if(JSON.parse(body).stream!==true){response.setHeader('Content-Type','application/json');response.end(JSON.stringify({choices:[{message:{content:'AUXILIARY_SUMMARY WIRE_NEW_PRIVATE'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3}}));return;}
    response.setHeader('Content-Type','text/event-stream');
    response.end('data: '+JSON.stringify({vendorField:'WIRE_RAW_EVENT',warm,choices:[{delta:{content:warm?'WARM_ONLY_NOT_IN_HISTORY':'NATIVE_HEADER_RESULT WIRE_NEW_PRIVATE'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3}})+'\\n\\ndata: [DONE]\\n\\n');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));server.unref();
  api.registerProvider(${JSON.stringify(binding)},{overlay:true,defaultConfig:{model:'gpt-4o',apiKey:'WIRE_ORIGINAL_PRIVATE'},create:config=>{const provider=new OpenAiProvider({...config,type:'openai',transport:'sse',baseUrl:'http://127.0.0.1:'+server.address().port,headers:{'x-remove':'remove'}});if(${warming})provider.getPublishedModels=()=>[{id:'gpt-4o',name:'Synthetic CLI cache profile',api:'openai-completions',capabilities:{reasoning:false,imageInput:false,toolCalls:true},pricing:{inputPerMillion:1,outputPerMillion:1,cacheReadPerMillion:0.1,cacheWritePerMillion:1},promptCache:{short:11}}];return provider;}});
  if(${warming})api.before('before:cache:warm',decision=>({action:decision.phase==='streaming'&&++warmDecisions===1?'warm':'stop'}));
  api.before('before:provider',event=>{expectedProvider=event.provider;if(${alias})assert.equal(expectedProvider,'mock');});
  api.before('before:provider:request',event=>{requestSeen=true;requests++;return{payload:{...event.payload,metadata:{nativeWire:'WIRE_NATIVE_PAYLOAD'}}};});
  api.on('provider:transport:response',event=>{assert.equal(event.status,200);assert.equal(event.headers['x-native-response'],'OBSERVABLE');responseSeen=true;responses++;});
  api.on('provider:transport:event',event=>{assert.equal(event.api,'openai-completions');assert.equal(event.data.vendorField,'WIRE_RAW_EVENT');assert.ok(Object.isFrozen(event.data.choices[0].delta));eventSeen=true;if(event.data.warm){warmEvents++;releaseForeground();}});
  api.before('before:provider:headers',event=>{
    writeFileSync(${JSON.stringify(trace)},JSON.stringify({provider:event.provider,model:event.model,transport:event.transport}));
    assert.equal(event.headers.authorization,'Bearer WIRE_ORIGINAL_PRIVATE');assert.equal(event.model,'gpt-4o');assert.equal(event.provider,expectedProvider);
    read=true;headers++;return{headers:{...event.headers,authorization:'Bearer WIRE_NEW_PRIVATE','x-remove':null}};
  });
  api.before('before:turn:end',async event=>{
    assert.ok(read&&received&&requestSeen&&responseSeen&&eventSeen);assert.equal(calls,++turns);assert.equal(warmCalls,${Number(warming)});assert.equal(warmEvents,${Number(warming)});
    await event.context.sessionManager.appendCustomEntry(event.sessionId,'wire:receipt',{read,received,calls,requestSeen,responseSeen,eventSeen});
  });
  api.registerCommand('wire-aux',{description:'Owned physical auxiliary calls',handler:async(operation,ctx)=>{
    expectedProvider=ctx.provider.getProviderType();const session=ctx.sessionManager.get(ctx.currentSessionId);
    const action=operation==='compact'?{kind:'compact',instructions:'Keep concrete facts'}:{kind:'navigate',entryId:(await ctx.sessionManager.getRawEntries(session.id)).find(entry=>entry.type==='message'&&entry.role==='user').id,summarize:true,instructions:'Keep concrete facts'};
    assert.equal((await ctx.hostControl.session.apply(action)).status,'accepted');assert.equal(calls,operation==='compact'?3:4);assert.equal(headers,calls+warmCalls);assert.equal(requests,calls+warmCalls);assert.equal(responses,calls+warmCalls);
    await ctx.sessionManager.appendCustomEntry(session.id,'wire:aux',{operation,calls,headers,requests,responses});return 'AUX_DONE '+operation;
  }});
  return ()=>new Promise(resolve=>{releaseForeground();server.close(resolve);server.closeAllConnections();});
};`);
const command = process.env.AIH_EXT_COMMAND;
const args = [...(command ? [] : [fileURLToPath(new URL('../../../dist/index.js', import.meta.url))]),
  '--offline', '--approve', '--no-context-files', '--no-extensions', '-e', extension, '--no-builtin-tools',
  '--model', binding+'/gpt-4o', '--session-dir', sessions, '--session-id', 'wire-headers',
  ...(mode === 'print' ? ['--print'] : terminalMode ? ['--tui-mode', mode, '--verbose', '--theme', 'dark'] : ['--mode', mode]), ...(!terminalMode && mode !== 'rpc' ? ['native input'] : [])];
const env = { PATH: process.env.PATH, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent, NO_COLOR: '1', TERM: 'xterm-256color' };
let child, terminal, exit, output = '', stderr = '';
const waitFor = async predicate => {
  const until = Date.now() + 8000;
  while (!await predicate()) { assert.ok(Date.now() < until && !exit, JSON.stringify({ mode, exit, output })); await new Promise(resolve => setTimeout(resolve, 10)); }
};
try {
  if (terminalMode) {
    const pty = await import(process.env.AIH_TEST_MODULES_ROOT ? pathToFileURL(path.join(process.env.AIH_TEST_MODULES_ROOT, 'node-pty/lib/index.js')).href : 'node-pty');
    terminal = pty.spawn(command ?? process.execPath, args, { cwd, env, cols: 160, rows: 40 });
    terminal.onData(text => { output += text; }); terminal.onExit(result => { exit = result; });
    await waitFor(() => stripVTControlCharacters(output).includes('editor ready')); terminal.write('native input\r');
    await waitFor(async () => {
      const text = stripVTControlCharacters(output), final = text.lastIndexOf('NATIVE_HEADER_RESULT');
      return final >= 0 && text.indexOf('editor ready', final) >= 0 && (await readFile(path.join(sessions, 'wire-headers.jsonl'), 'utf8')).includes('wire:receipt');
    });
    terminal.write('second native input\r');await waitFor(async()=>{const text=stripVTControlCharacters(output),final=text.lastIndexOf('NATIVE_HEADER_RESULT');return text.indexOf('editor ready',final)>=0&&(await readFile(path.join(sessions,'wire-headers.jsonl'),'utf8')).includes('"calls":2');});
    for(const operation of ['compact','tree']){const at=output.length;terminal.write('/wire-aux '+operation+'\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(at)),marker=text.lastIndexOf('AUX_DONE '+operation);return marker>=0&&text.indexOf('editor ready',marker)>=0;});}
    terminal.write('\u0004');
    const until = Date.now() + 5000;
    while (!exit) { assert.ok(Date.now() < until, output); await new Promise(resolve => setTimeout(resolve, 10)); }
    assert.equal(exit.exitCode, 0, output);
  } else {
    child = spawn(command ?? process.execPath, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let phase=0;
    child.stdout.on('data', chunk => {
      output += chunk;
      if(mode!=='rpc')return;
      const records=output.split('\n').flatMap(line=>{try{return[JSON.parse(line)];}catch{return[];}}),settled=records.filter(row=>row.type==='agent_settled').length;
      if(phase===0&&settled===1){phase=1;child.stdin.write(JSON.stringify({id:'second',type:'prompt',message:'second native input'})+'\n');}
      if(phase===1&&settled===2){phase=2;child.stdin.write(JSON.stringify({id:'aux-compact',type:'prompt',message:'/wire-aux compact'})+'\n');}
      if(phase===2&&records.some(row=>row.type==='response'&&row.id==='aux-compact')){phase=3;child.stdin.write(JSON.stringify({id:'aux-tree',type:'prompt',message:'/wire-aux tree'})+'\n');}
      if(phase===3&&records.some(row=>row.type==='response'&&row.id==='aux-tree')){phase=4;child.stdin.end();}
    });
    child.stderr.on('data', chunk => { stderr += chunk; });
    if (mode === 'rpc') child.stdin.write(JSON.stringify({ id: 'wire', type: 'prompt', message: 'native input' }) + '\n'); else child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
    const result = await new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
    clearTimeout(timer); assert.deepEqual(result, { code: 0, signal: null }, output + stderr + await readFile(trace, 'utf8').catch(() => 'no header callback'));
  }
  assert.equal(stderr, ''); assert.ok(output.includes('NATIVE_HEADER_RESULT')); assert.ok(output.includes('[REDACTED]'));
  assert.ok(!/WIRE_ORIGINAL_PRIVATE|WIRE_NEW_PRIVATE/.test(output));
  const disk = await readFile(path.join(sessions, 'wire-headers.jsonl'), 'utf8');
  assert.ok(!/WIRE_ORIGINAL_PRIVATE|WIRE_NEW_PRIVATE/.test(disk));
  const manager = new SessionManager({ store: new JsonlSessionStore(sessions) }); await manager.loadAllSessions();
  const entries = await manager.getRawEntries('wire-headers');
  const warms=entries.filter(entry=>entry.type==='custom'&&entry.customType==='provider.cache_warm');assert.equal(warms.length,Number(warming));if(warming){assert.equal(warms[0].data.provider,binding);assert.equal(warms[0].data.usage.outputTokens,1);assert.equal(warms[0].data.extensionOverride,true);}assert.ok(!disk.includes('WARM_ONLY_NOT_IN_HISTORY'));assert.ok(!output.includes('WARM_ONLY_NOT_IN_HISTORY'));
  assert.ok(entries.some(entry => entry.type === 'custom' && entry.customType === 'wire:receipt' && entry.data.read && entry.data.received && entry.data.requestSeen && entry.data.responseSeen && entry.data.eventSeen && entry.data.calls === 1));
  if(terminalMode||mode==='rpc'){const auxiliary=entries.filter(entry=>entry.type==='custom'&&entry.customType==='wire:aux');assert.equal(auxiliary.length,2);assert.deepEqual(auxiliary.map(entry=>entry.data.calls),[3,4]);assert.ok(entries.some(entry=>entry.type==='compaction'&&entry.summary.includes('AUXILIARY_SUMMARY [REDACTED]')));assert.ok(entries.some(entry=>entry.type==='branch_summary'&&entry.summary.includes('AUXILIARY_SUMMARY [REDACTED]')));}
  process.stdout.write('NATIVE_HEADERS_' + scenario.toUpperCase() + '_OK\n');
} finally { child?.kill('SIGKILL'); terminal?.kill(); await rm(root, { recursive: true, force: true }); }
