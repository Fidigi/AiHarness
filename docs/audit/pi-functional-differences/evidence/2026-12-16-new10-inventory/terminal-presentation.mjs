// Released Pi 1.8 TUI and native built CLI, isolated synthetic terminal profiles only.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { Input } from './node_modules/@earendil-works/pi-tui/dist/components/input.js';
import { detectCapabilities } from './node_modules/@earendil-works/pi-tui/dist/terminal-image.js';
import { createMermaidMarkdownTransformer } from './node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/mermaid.js';
import { TerminalUI } from '/app/packages/cli/dist/tui/terminal-ui.js';
import { TerminalMermaid } from '/app/packages/cli/dist/tui/terminal-mermaid.js';
const require = createRequire('/app/packages/cli/package.json');
const { spawn } = require('node-pty');
const { default: chalk } = await import(require.resolve('chalk'));
const root = await mkdtemp('/tmp/terminal-presentation-');
const fixed = process.argv.includes('--screen');
try {
  for(const keys of [['27;2;65~','27;2;34~','27;2;58~','27;2;127~'],['97:65;2u','39:34;2u','59:58;2u','127;2u']]) {
    const input = new Input(); input.setValue('son');
    for (const k of keys) input.handleInput(`\x1b[${k}`);
    assert.equal(input.getValue(),'sonA"');
    input.setValue(''); input.handleInput('X'); input.handleInput('\x1b[45;5u'); assert.equal(input.getValue(),'');
  }
  console.log('released prefill, shifted text, deletion and undo');
  const source='```mermaid\nflowchart LR\n  A[AlphaMarker] --> B[BetaMarker]\n```\n';
  const transform=createMermaidMarkdownTransformer({getMode:()=> 'streaming'});
  for(const isStreaming of [true,false]) {
    const text=transform(source,{messageType:'assistant',availableWidth:12,isStreaming});
    assert(text.includes(source)); assert.equal(text.includes('needs '),!isStreaming); console.log('released',isStreaming,text.slice(source.length));
  }
  const renderer = new TerminalMermaid();
  assert.equal(await renderer.project(source,12),source);
  const narrow=await renderer.project(source,12,undefined,true); assert(narrow.includes(source));
  assert.equal(narrow.includes('Mermaid diagram not rendered: needs 33 columns, 12 available'),fixed);
  console.log('native narrow suffix',JSON.stringify(narrow.slice(source.length)));
  chalk.level=3;
  const ui=new TerminalUI({theme:'dark',terminalLinks:()=>true});
  for(const row of ['- ITEM','1. ITEM','<p>ITEM</p>','$$ITEM$$']) {
    const text=ui.renderMarkdown(`> ${row}`);
    assert(text.includes(chalk.hex(ui.theme.colors.mdQuote)(row)),text);
  }
  assert(ui.renderMarkdown('+$50 **still bold**').includes(chalk.bold('still bold')));
  const url='https://example.test/'+ 'x'.repeat(2**21);
  assert.equal(ui.renderMarkdown(url),'[REDACTED: terminal output exceeded safe limit]');
  assert.equal(ui.renderMarkdown(url.slice(0,16000)),url.slice(0,16000));
  assert(!ui.renderMarkdown(`[label](${url.slice(0,16000)})`).includes('\x1b]8;'));
  console.log('quoted bullets, HTML, math, dollar and long URL');
  for(const [term,extra,expected] of [['screen-256color',{},false],['screen-direct',{},true],['screen-256color',{TMUX:'fixture'},true],['xterm-256color',{},true]]) {
    delete process.env.TMUX;
    const env={PATH:process.env.PATH,HOME:root,TERM:term,COLORTERM:'truecolor',AI_HARNESS_AGENT_DIR:`${root}/agent`,...extra};
    Object.assign(process.env,env);assert.equal(detectCapabilities(()=>false).trueColor,expected);
    for(const mode of ['regular','fullscreen']) {
      const tty=spawn(process.execPath,['/app/packages/cli/dist/index.js','--offline','--no-approve','--no-context-files','--no-tools','--no-extensions','--no-session',
        '--model','mock/mock-model','--verbose','--theme','dark','--tui-mode',mode],{cwd:root,env,cols:130,rows:30});
      let out='',exit; tty.onData(chunk=>{out+=chunk;assert(out.length<150000)});tty.onExit(row=>{exit=row});
      const wait=async ready=>{for(let i=0;i<500;i++){if(ready())return;await delay(10)}assert.fail(JSON.stringify({exit,out:out.slice(-500)}));};
      try {
        await wait(()=>out.includes('editor ready'));tty.write('/quit\r');await wait(()=>exit);assert.equal(exit.exitCode,0);
        const rgb=out.includes('\x1b[38;2;'),indexed=out.includes('\x1b[38;5;');
        console.log({term,extra,mode,rgb,indexed,expected});
        assert.equal(rgb,fixed?expected:true);if(!rgb)assert(indexed);
      } finally { if (!exit) tty.kill('SIGKILL'); }
    }
  }
} finally { await rm(root,{force:true,recursive:true}); }
