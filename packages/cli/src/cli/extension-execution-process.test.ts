import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const fixture = fileURLToPath(new URL('./fixtures/extension-execution-probe.mjs', import.meta.url));
const cases:Array<{mode:string;host:boolean;wire:boolean;fork?:boolean;reload?:boolean;markdown?:boolean;oauth?:boolean;completion?:boolean;name:string}> = [
  ...['regular','fullscreen'].map(mode=>({mode,host:true,wire:false,completion:true,name:`owned draft completion in emitted Main (${mode})`})),
  ...['regular','fullscreen'].map(mode=>({mode,host:false,wire:false,oauth:true,name:`selects and confirms extension OAuth in emitted Main (${mode})`})),
  {mode:'print',host:false,wire:false,oauth:true,name:'owned OAuth login refresh and key through emitted Main native loopback transport'},
  ...['regular','fullscreen'].map(mode=>({mode,host:true,wire:false,markdown:true,name:`persistent display-only Markdown in emitted ${mode}`})),
  ...['regular','fullscreen'].map(mode=>({mode,host:true,wire:false,fork:false,reload:true,name:`owned executable reload in emitted ${mode}`})),
  ...['regular','fullscreen'].map(mode=>({mode,host:true,wire:false,fork:true,reload:false,name:`owned native session forks in emitted ${mode}`})),
  ...['print', 'json', 'rpc', 'regular', 'fullscreen'].map(mode => ({mode,host:false,wire:false,fork:false,reload:false,name:`native extension transformations and continuations in emitted ${mode}`})),
  ...['print', 'json', 'regular', 'fullscreen'].map(mode => ({mode,host:true,wire:false,fork:false,reload:false,name:`owned session host control in emitted ${mode}`})),
  ...['print', 'json', 'rpc', 'regular', 'fullscreen','warm-print','warm-json','warm-rpc','warm-regular','warm-fullscreen','alias-warm-print','alias-warm-json','alias-warm-regular','alias-warm-fullscreen'].map(mode => ({mode,host:false,wire:true,fork:false,reload:false,name:`actual native provider headers in emitted ${mode}`})),
];
it.each(cases)('$name', async ({mode,host,wire,fork,reload,markdown,oauth,completion}) => {
  const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
    const entry = oauth ? fileURLToPath(new URL('./fixtures/extension-oauth-native.mjs',import.meta.url)) : wire ? fileURLToPath(new URL('./fixtures/extension-provider-headers.mjs', import.meta.url)) : host ? fileURLToPath(new URL('./fixtures/extension-host-control-main.mjs', import.meta.url)) : fixture;
    const child = spawn(process.execPath, [entry, mode,...(completion?['completion']:markdown?['markdown']:reload?['reload']:fork?['fork']:[])], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
    child.stdout.on('data', chunk => { stdout += chunk; }); child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
  if(oauth)expect(result,JSON.stringify(result)).toEqual({code:0,signal:null,stdout:'EXTENSION_OAUTH_NATIVE_MAIN_OK\n',stderr:''});
  else if (wire) expect(result, JSON.stringify(result)).toEqual({code:0,signal:null,stdout:`NATIVE_HEADERS_${mode.toUpperCase()}_OK\n`,stderr:''});
  else if(completion){expect(result,JSON.stringify(result)).toMatchObject({code:0,signal:null,stderr:''});expect(JSON.parse(result.stdout.trim().split('\n').at(-1)!)).toMatchObject({result:'EXTENSION_HOST_COMPLETION_MAIN_OK'});}
  else if(markdown){expect(result,JSON.stringify(result)).toMatchObject({code:0,signal:null,stderr:''});expect(JSON.parse(result.stdout.trim().split('\n').at(-1)!)).toMatchObject({result:'EXTENSION_HOST_MARKDOWN_MAIN_OK'});}
  else if(reload){expect(result,JSON.stringify(result)).toMatchObject({code:0,signal:null,stderr:''});expect(JSON.parse(result.stdout.trim().split('\n').at(-1)!)).toMatchObject({result:'EXTENSION_HOST_RELOAD_MAIN_OK'});}
  else if(fork){expect(result,JSON.stringify(result)).toMatchObject({code:0,signal:null,stderr:''});expect(JSON.parse(result.stdout.trim().split('\n').at(-1)!)).toMatchObject({result:'EXTENSION_HOST_FORK_MAIN_OK',fork:true});}
  else if (host) {
    expect(result, JSON.stringify(result)).toMatchObject({code:0,signal:null,stderr:''});
    expect(JSON.parse(result.stdout.trim().split('\n').at(-1)!)).toMatchObject({result:'EXTENSION_HOST_MAIN_OK',mode,queued:true,custom:true,stop:true,retirement:true});
  } else expect(result, JSON.stringify(result)).toEqual({ code: 0, signal: null, stdout: 'EXTENSION_EXECUTION_OK\n', stderr: '' });
}, 25_000);
