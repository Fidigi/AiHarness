import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const pty = await import(process.env.AIH_TEST_MODULES_ROOT ? pathToFileURL(path.join(process.env.AIH_TEST_MODULES_ROOT, 'node-pty/lib/index.js')).href : 'node-pty');
const mode = process.argv[2];
assert.ok(['regular', 'fullscreen'].includes(mode));
const root = await mkdtemp(path.join(os.tmpdir(), 'aih-terminal-dialog-'));
const agent = path.join(root, 'agent'), entry = path.join(root, 'dialog.mjs'), trace = path.join(root, 'trace'), componentCleanup = path.join(root, 'component-cleanup');
await mkdir(agent);
await writeFile(entry, `import {appendFile} from 'node:fs/promises';
import {MockProvider} from '@ai-harness/core';
class Provider extends MockProvider {
  async streamChat(messages,chunk,complete){
    complete?.(messages.at(-1)?.role==='tool'?{content:'TOOL_FINISHED'}:{content:'',toolCalls:[{id:'ask-tool',name:JSON.stringify(messages.at(-1)).includes('start component tool')?'component_tool':'dialog_tool',input:{kind:JSON.stringify(messages.at(-1)).includes('start component tool')?'model':'editor'}}]});
  }
}
async function component(ctx,kind){
  if(!ctx.requestTerminalComponent)throw new Error('MISSING_TERMINAL_COMPONENT');
  let count=0,paste='';
  if(kind==='model'){ctx.notify('COMPONENT_PREPARING');await new Promise(resolve=>setTimeout(resolve,200));}
  const answer=await ctx.requestTerminalComponent(control=>({
    render:size=>['NATIVE_COMPONENT '+kind+' '+count+' WIDTH '+size.columns],
    handleInput:data=>{if(data==='j')count++;else if(data==='\\r')control.complete({count,paste});else if(data.startsWith('\\x1b[200~'))paste=data.slice(6,-6);control.requestRender();},
    dispose:()=>{void appendFile(${JSON.stringify(componentCleanup)},kind+'\\n');}
  }),{title:'Component '+kind});
  await appendFile(${JSON.stringify(trace)},JSON.stringify({kind:'component-'+kind,answer})+'\\n');
  return 'COMPONENT_ANSWER '+kind+' '+JSON.stringify(answer);
}
export default api => {
  api.registerCommand('component',{description:'Native component',handler:(kind,ctx)=>component(ctx,kind)});
  api.registerTool({name:'component_tool',description:'Native component tool',execute:async(_input,ctx)=>({content:await component(ctx,_input.kind??'tool')})});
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
const command = process.env.AIH_DIALOG_COMMAND;
if (process.argv[3] === 'release-notes') {
  const publisher=path.join(root,'publisher'), work=root, sessions=path.join(root,'notes-sessions');
  await mkdir(publisher);await mkdir(sessions);
  const setVersion=async version=>writeFile(path.join(publisher,'package.json'),JSON.stringify({name:'synthetic-publisher',version,aiHarness:{prompts:['prompt.md']}}));
  await writeFile(path.join(publisher,'prompt.md'),'# Synthetic prompt');
  await writeFile(path.join(publisher,'CHANGELOG.md'),'## 3.0.0\nCONDENSED_BODY\n## 2.0.0\nPUBLISHER_TTY_NOTE <script>inert</script>\n## 1.0.0\nINITIAL_BODY');
  const start=async(extra,seen)=>{
    let text='',exit;
    const child=pty.spawn(command??process.execPath,[...(command?[]:['/app/packages/cli/dist/index.js']),'--offline','--approve','--no-context-files','--no-extensions','-e',entry,'-e',publisher,'--session-dir',sessions,'--no-builtin-tools','--model','dialogfixture/fixture','--tui-mode',mode,'--verbose',...extra],
      {cwd:work,cols:160,rows:35,env:{PATH:process.env.PATH,HOME:root,AI_HARNESS_AGENT_DIR:agent,TERM:'xterm-256color',NO_COLOR:'1'}});
    child.onData(value=>{text+=value;});child.onExit(value=>{exit=value;});
    const wait=async(predicate)=>{
      const end=Date.now()+6000;
      while(!await predicate()) {
        if(exit||Date.now()>end)throw new Error('Notes PTY: '+(exit?JSON.stringify(exit):'timeout')+'\n'+text);
        await new Promise(resolve=>setTimeout(resolve,10));
      }
    };
    try {
      await wait(async()=>text.includes('editor ready · Enter send')&&Object.values(JSON.parse(await readFile(path.join(agent,'plugins.json'),'utf8').catch(()=> '{}')).releaseNoteVersions??{}).includes(seen));
      child.write('/exit\r');await wait(()=>exit);
      assert.equal(exit.exitCode,0,JSON.stringify(exit));assert(!exit.signal,JSON.stringify(exit));return text;
    } finally {if(!exit)child.kill();}
  };
  try {
    await setVersion('1.0.0');assert.ok(!(await start(['--session-id','notes-baseline'],'1.0.0')).includes('Package notes:'));
    await setVersion('2.0.0');assert.ok(!(await start(['--session','notes-baseline'],'1.0.0')).includes('PUBLISHER_TTY_NOTE'));
    for(const headless of ['print','json','rpc']) {
      const result=await new Promise((resolve,reject)=>{
        const child=spawn(command??process.execPath,[...(command?[]:['/app/packages/cli/dist/index.js']),'--offline','--approve','--no-context-files','--no-extensions','-e',entry,'-e',publisher,'--no-session','--no-builtin-tools','--model','dialogfixture/fixture',...(headless==='print'?['--print']:['--mode',headless]),...(headless==='rpc'?[]:['headless guard'])],
          {cwd:work,env:{PATH:process.env.PATH,HOME:root,AI_HARNESS_AGENT_DIR:agent,NO_COLOR:'1'},stdio:['pipe','pipe','pipe']});
        let stdout='',stderr='';const timer=setTimeout(()=>child.kill('SIGKILL'),6000);
        child.stdout.on('data',data=>{stdout+=data;});child.stderr.on('data',data=>{stderr+=data;});child.once('error',reject);
        child.once('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal,stdout,stderr});});child.stdin.end(headless==='rpc'?JSON.stringify({type:'get_state',id:'notes-guard'})+'\n':'');
      });
      assert.equal(result.code,0,JSON.stringify(result));assert.equal(result.signal,null);
      assert.ok(!result.stdout.includes('Package notes:'));assert.ok(!result.stdout.includes('PUBLISHER_TTY_NOTE'));
      if(headless!=='print')for(const line of result.stdout.trim().split('\n').filter(Boolean))JSON.parse(line);
      assert.ok(Object.values(JSON.parse(await readFile(path.join(agent,'plugins.json'),'utf8')).releaseNoteVersions).every(version=>version==='1.0.0'));
    }
    assert.ok((await start([],'2.0.0')).includes('PUBLISHER_TTY_NOTE'));
    await writeFile(path.join(agent,'settings.json'),JSON.stringify({collapseChangelog:true}));await setVersion('3.0.0');
    const condensed=await start([],'3.0.0');assert.ok(condensed.includes('Package notes: synthetic-publisher (3.0.0)'));assert.ok(!condensed.includes('CONDENSED_BODY'));
    console.log('TERMINAL_NOTES_OK '+mode);
  } finally {await rm(root,{recursive:true,force:true});}
  process.exit(0);
}
let output = '', exited;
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
    ['input-shift-xterm','\x1b[27;2;65~\x1b[27;2;34~\x1b[27;2;58~xy\x1b[27;2;127~\x1b[D\x1b[3;2~\r',{cancelled:false,value:'A":'}],
    ['input-shift-kitty','\x1b[97:65;2u\x1b[39:34;2u\x1b[59:58;2uxy\x1b[127;2u\x1b[D\x1b[57349;2u\r',{cancelled:false,value:'A":'}],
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
  for(const [kind,keys,answer] of [
    ['command','j\r',{status:'completed',value:{count:1,paste:''}}],
    ['escape','\x1b',{status:'cancelled'}],['stop','\x03',{status:'cancelled'}],
    ['paste','\x1b[200~first\n/quit\x1b[201~',{status:'completed',value:{count:0,paste:'first\n/quit'}}],
    ['tool','j\r',{status:'completed',value:{count:1,paste:''}}],['model','j\r',{status:'completed',value:{count:1,paste:''}}],
  ]){
    const before=(await records()).length;output='';
    terminal.write(kind==='tool'?'/tool component_tool {}\r':kind==='model'?'start component tool\r':'/component '+kind+'\r');
    if(kind==='model'){await wait(()=>output.includes('COMPONENT_PREPARING'),'component tool preparing');terminal.write('component draft');}
    await wait(()=>output.includes('NATIVE_COMPONENT '+kind),'component frame '+kind);
    if(kind==='command'){
      terminal.resize(100,30);await wait(()=>output.includes('WIDTH 100'),'component resize');
    }
    terminal.write(keys);
    if(kind==='paste'){
      await new Promise(resolve=>setTimeout(resolve,50));assert.equal((await records()).length,before,'Component paste must remain data');terminal.write('\r');
    }
    await wait(async()=> (await records()).length===before+1,'component result '+kind);
    assert.deepEqual((await records()).at(-1),{kind:'component-'+kind,answer});
    await wait(()=>output.includes('COMPONENT_ANSWER '+kind),'component result displayed '+kind);
    await wait(()=>output.lastIndexOf('editor ready · Enter send')>output.lastIndexOf('COMPONENT_ANSWER '+kind),'component editor restored '+kind);
    if(kind==='model'){await wait(()=>output.includes('TOOL_FINISHED'),'component tool final');await wait(()=>output.lastIndexOf('component draft')>output.lastIndexOf('TOOL_FINISHED'),'component draft restored');terminal.write('\x15');}
  }
  await wait(async()=> (await readFile(componentCleanup,'utf8').catch(()=> '')).trim().split('\n').length===6,'component cleanup');
  terminal.resize(160,35);
  output='';terminal.write('/ask input-shutdown\r');
  await wait(()=>output.includes('Extension: Dialog input-shutdown'),'shutdown dialog');
  terminal.write('\x04');await wait(()=>exited,'exit');assert.equal(exited.exitCode,0);
  assert.deepEqual((await records()).at(-1),{kind:'input-shutdown',answer:{cancelled:true}});
  console.log('TERMINAL_DIALOG_OK '+mode);
}finally{if(!exited)terminal.kill();await rm(root,{recursive:true,force:true});}
