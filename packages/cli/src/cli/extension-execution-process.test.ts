import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const fixture = fileURLToPath(new URL('./fixtures/extension-execution-probe.mjs', import.meta.url));
const cases = [
  ...['print', 'json', 'rpc', 'regular', 'fullscreen'].map(mode => ({mode,host:false,wire:false,name:`native extension transformations and continuations in emitted ${mode}`})),
  ...['print', 'json', 'regular', 'fullscreen'].map(mode => ({mode,host:true,wire:false,name:`owned session host control in emitted ${mode}`})),
  ...['print', 'json', 'rpc', 'regular', 'fullscreen'].map(mode => ({mode,host:false,wire:true,name:`actual native provider headers in emitted ${mode}`})),
];
it.each(cases)('$name', async ({mode,host,wire}) => {
  const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
    const entry = wire ? fileURLToPath(new URL('./fixtures/extension-provider-headers.mjs', import.meta.url)) : host ? fileURLToPath(new URL('./fixtures/extension-host-control-main.mjs', import.meta.url)) : fixture;
    const child = spawn(process.execPath, [entry, mode], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
    child.stdout.on('data', chunk => { stdout += chunk; }); child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
  if (wire) expect(result, JSON.stringify(result)).toEqual({code:0,signal:null,stdout:`NATIVE_HEADERS_${mode.toUpperCase()}_OK\n`,stderr:''});
  else if (host) {
    expect(result, JSON.stringify(result)).toMatchObject({code:0,signal:null,stderr:''});
    expect(JSON.parse(result.stdout.trim().split('\n').at(-1)!)).toMatchObject({result:'EXTENSION_HOST_MAIN_OK',mode,queued:true,custom:true,stop:true,retirement:true});
  } else expect(result, JSON.stringify(result)).toEqual({ code: 0, signal: null, stdout: 'EXTENSION_EXECUTION_OK\n', stderr: '' });
}, 25_000);
