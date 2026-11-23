import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const pty = await import(process.env.AIH_TEST_MODULES_ROOT ? pathToFileURL(path.join(process.env.AIH_TEST_MODULES_ROOT, 'node-pty/lib/index.js')).href : 'node-pty');
const mode = process.argv[2];
assert.ok(['regular', 'fullscreen'].includes(mode));
const root = await mkdtemp(path.join(os.tmpdir(), 'aih-terminal-dialog-'));
const agent = path.join(root, 'agent'), entry = path.join(root, 'dialog.mjs'), trace = path.join(root, 'trace');
await mkdir(agent);
await writeFile(entry, `import {appendFile} from 'node:fs/promises';
import {MockProvider} from '@ai-harness/core';
class Provider extends MockProvider {
  async streamChat(messages,chunk,complete){
    complete?.(messages.some(message=>message.role==='tool')?{content:'TOOL_FINISHED'}:{content:'',toolCalls:[{id:'ask-tool',name:'dialog_tool',input:{kind:'editor'}}]});
  }
}
export default api => {
  api.registerProvider('dialogfixture',{defaultConfig:{model:'fixture'},create:config=>new Provider(config)});
  api.registerTool({name:'dialog_tool',description:'Ask from tool',execute:async(_input,ctx)=>{
    ctx.notify('TOOL_PREPARING');
    await new Promise(resolve=>setTimeout(resolve,200));
    const kind=_input.kind??'confirm';
    const answer=await ctx.requestInteraction({kind,title:'Tool '+kind});
    await appendFile(${JSON.stringify(trace)},JSON.stringify({kind:'tool',answer})+'\\n');
    return {content:'TOOL_ANSWER '+JSON.stringify(answer)};
  }});
  api.registerCommand('ask', {description:'Ask', handler:async (kind,ctx)=>{
    if (!ctx.requestInteraction) throw new Error('MISSING_TERMINAL_INTERACTION');
    const type=kind.startsWith('input')?'input':kind.startsWith('editor')?'editor':kind==='select'||kind==='update'?'select':'confirm';
    const handle=ctx.requestInteraction({kind:type,title:'Dialog '+kind,placeholder:'Text hint',
      ...(kind==='editor-prefill'?{output:'Initial 👩‍💻'}:{}),
      options:[{label:'Same',value:'first'},{label:'Same',value:'second'}],...(kind.endsWith('timeout')?{timeoutMs:300}:{})});
    if(kind==='update')setTimeout(()=>handle.update({kind:'select',title:'Updated dialog',options:[{label:'New',value:'new'}]}),50);
    if(kind==='close')setTimeout(()=>handle.close(),50);
    const answer=await handle;
    await appendFile(${JSON.stringify(trace)},JSON.stringify({kind,answer})+'\\n');
    return 'ANSWER '+kind+' '+JSON.stringify(answer);
  }});
};`);
let output = '', exited;
const command = process.env.AIH_DIALOG_COMMAND;
const terminal = pty.spawn(command ?? process.execPath, [...(command ? [] : ['/app/packages/cli/dist/index.js']),
  '--offline','--approve','--no-context-files','--no-extensions','-e',entry,'--no-session','--no-builtin-tools','--model','dialogfixture/fixture','--tui-mode',mode,'--verbose'],
  {cwd:root,cols:160,rows:35,env:{PATH:process.env.PATH,HOME:root,AI_HARNESS_AGENT_DIR:agent,TERM:'xterm-256color',NO_COLOR:'1'}});
terminal.onData(value=>{output+=value;}); terminal.onExit(value=>{exited=value;});
const records=async()=> (await readFile(trace,'utf8').catch(()=> '')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
const wait=async(predicate,label)=>{
  const end=Date.now()+6000;
  while(!await predicate()) {if(exited||Date.now()>end)throw new Error(label+': '+output);await new Promise(resolve=>setTimeout(resolve,10));}
};
try {
  await wait(()=>output.includes('editor ready · Enter send'),'ready');
  const cases=[['select','\x1b[B\r',{cancelled:false,value:'second'}],['confirm','y',{cancelled:false,value:true}],
    ['escape','\x1b',{cancelled:true}],['stop','\x03',{cancelled:true}],['timeout','',{cancelled:true}],['close','',{cancelled:true}],['update','\r',{cancelled:false,value:'new'}],
    ['input','界👩‍💻\x7ftext\r',{cancelled:false,value:'界text'}],
    ['editor-prefill','\x7f!\rline2\x13',{cancelled:false,value:'Initial !\nline2'}],
    ['confirm-paste','\x1b[200~y\n/quit\x1b[201~',{cancelled:false,value:false}],
    ['input-paste','\x1b[200~first\n/quit\x1b[201~',{cancelled:false,value:'first /quit'}],
    ['editor-paste','\x1b[200~first\n/quit\x1b[201~',{cancelled:false,value:'first\n/quit'}],
    ['input-escape','unsent\x1b',{cancelled:true}],['editor-stop','unsent\x03',{cancelled:true}],['input-timeout','',{cancelled:true}]];
  for(const [kind,keys,answer] of cases){
    output='';const count=(await records()).length;
    terminal.write('/ask '+kind+'\r');
    await wait(()=>output.includes('Extension: Dialog '+kind),'open '+kind);
    if(kind==='update')await wait(()=>output.includes('Extension: Updated dialog'),'updated');
    if(keys)terminal.write(keys);
    if(kind.endsWith('-paste')) {
      await new Promise(resolve=>setTimeout(resolve,50));
      assert.equal((await records()).length,count,'Paste is data, not submission');
      terminal.write(kind.startsWith('editor')?'\x13':'\r');
    }
    await wait(async()=> (await records()).length===count+1,'answer '+kind);
    assert.deepEqual((await records()).at(-1),{kind,answer});
    await wait(()=>output.includes('ANSWER '+kind),'result '+kind);
    await wait(()=>output.lastIndexOf('editor ready · Enter send')>output.lastIndexOf('ANSWER '+kind),'returned editor');
  }
  output='';terminal.write('/tool dialog_tool {}\r');
  await wait(()=>output.includes('Extension: Tool confirm'),'direct tool dialog');
  terminal.write('y');
  await wait(async()=> (await records()).length===cases.length+1,'direct tool answer');
  assert.deepEqual((await records()).at(-1),{kind:'tool',answer:{cancelled:false,value:true}});
  await wait(()=>output.includes('TOOL_ANSWER'),'direct tool result');
  await wait(()=>output.lastIndexOf('editor ready · Enter send')>output.lastIndexOf('TOOL_ANSWER'),'direct tool editor');
  output='';terminal.write('start tool\r');
  await wait(()=>output.includes('TOOL_PREPARING'),'tool preparing');
  terminal.write('preserved draft');
  await wait(()=>output.includes('Extension: Tool editor'),'tool dialog');
  terminal.write('\x1b[200~tool text\r/quit\x1b[201~');
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal((await records()).length,cases.length+1,'Paste must not answer or dispatch');
  terminal.write('\x13');
  await wait(async()=> (await records()).length===cases.length+2,'tool answer');
  assert.deepEqual((await records()).at(-1),{kind:'tool',answer:{cancelled:false,value:'tool text\n/quit'}});
  await wait(()=>output.includes('TOOL_FINISHED'),'tool finished');
  await wait(()=>output.lastIndexOf('preserved draft')>output.lastIndexOf('TOOL_FINISHED'),'draft restored');
  terminal.write('\x15');
  output='';terminal.write('/ask input-shutdown\r');
  await wait(()=>output.includes('Extension: Dialog input-shutdown'),'shutdown dialog');
  terminal.write('\x04');await wait(()=>exited,'exit');assert.equal(exited.exitCode,0);
  assert.deepEqual((await records()).at(-1),{kind:'input-shutdown',answer:{cancelled:true}});
  console.log('TERMINAL_DIALOG_OK '+mode);
}finally{if(!exited)terminal.kill();await rm(root,{recursive:true,force:true});}
