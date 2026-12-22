// Intercept physical requests in disposable print hosts. Never reuse a real account or send a request.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';

const approved=process.argv.includes('--approved');
const root=await mkdtemp('/tmp/identity-');
const preload=`${root}/wire.mjs`;
const cases=[['opencode','deepseek-v4-pro'],['opencode-go','deepseek-v4-pro'],['nvidia','nvidia/nemotron-3.5-lightning-30b-a3b'],['openrouter','deepseek/deepseek-v4-flash']];
const mark='synthetic-inference-only';
const headers=['http-referer','x-openrouter-title','x-openrouter-categories','x-billing-invoke-origin','x-opencode-client'];
try {
  await writeFile(preload, `import {appendFileSync} from 'node:fs';
    if (process.env.PI_DIST) await import(process.env.PI_DIST+'/core/http-dispatcher.js');
    globalThis.fetch=async (target,init)=>{
      const request=target instanceof Request?target:new Request(target,init);
      const url=new URL(request.url), h=request.headers;
      if(url.pathname.endsWith('/models/user'))return Response.json({data:[{id:process.env.EXACT_MODEL}]});
      const body=await request.json();
      appendFileSync(process.env.WIRE_LOG,JSON.stringify({host:url.hostname,path:url.pathname,model:body.model,auth:h.get('authorization')==='Bearer ${mark}',headers:Object.fromEntries(${JSON.stringify(headers)}.filter(k=>h.has(k)).map(k=>[k,h.get(k)]))})+'\\n');
      return new Response('data: '+JSON.stringify({id:'s',object:'chat.completion.chunk',created:1,model:body.model,choices:[{index:0,delta:{role:'assistant',content:'ACKNOWLEDGED'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3}})+'\\n\\ndata: [DONE]\\n\\n',{headers:{'content-type':'text/event-stream'}});
    };`);
  let count=0;
  for(const proxy of [true,false])for(const [provider,model] of cases)for(const host of ['old','reference','native']) {
    const dir=`${root}/${++count}`,profile=`${dir}/profile`,cwd=`${dir}/workspace`,log=`${dir}/wire`;
    await mkdir(profile,{recursive:true});await mkdir(cwd);
    await writeFile(`${profile}/settings.json`,JSON.stringify({cacheWarming:'off'}));
    const native=host==='native';
    const baseUrl='https://configured-proxy.invalid/v1';
    if(proxy&&!native)await writeFile(`${profile}/models.json`,JSON.stringify({providers:{[provider]:{baseUrl}}}));
    const cli=native?'/app/packages/cli/dist/index.js':`/${host}/node_modules/@earendil-works/pi-coding-agent/dist/cli.js`;
    const selection=native?['--no-approve','--model',`${provider}/${model}`]:['--provider',provider,'--model',model];
    const args=['--print','--no-session','--no-tools','--no-extensions','--no-context-files','--api-key',mark,...selection,'probe'];
    const env={PATH:process.env.PATH,HOME:dir,NO_COLOR:'1',PI_DIST:native?'':cli.slice(0,-7),PI_OFFLINE:'1',PI_TELEMETRY:'0',PI_CODING_AGENT_DIR:profile,AI_HARNESS_AGENT_DIR:profile,WIRE_LOG:log,EXACT_MODEL:model};
    if(proxy&&native)env[provider.toUpperCase().replaceAll('-','_')+'_BASE_URL']=baseUrl;
    const r=spawnSync(process.execPath,['--import',preload,cli,...args],{env,cwd,input:'',encoding:'utf8',timeout:15000});
    const rows=(await readFile(log,'utf8').catch(()=>'' )).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
    console.log(JSON.stringify({provider,host,status:r.status,signal:r.signal,rows}));
    assert.equal(r.status,0,r.stderr.slice(-340));assert.match(r.stdout,/ACKNOWLEDGED/);assert.equal(rows.length,1);
    assert.equal(rows[0].host,proxy?'configured-proxy.invalid':provider==='openrouter'?'openrouter.ai':provider==='nvidia'?'integrate.api.nvidia.com':'opencode.ai');
    assert.equal(rows[0].model,model);assert.equal(rows[0].auth,true);assert.match(rows[0].path,/\/chat\/completions$/);
    const attribution=provider==='openrouter'?{'http-referer':'https://pi.dev','x-openrouter-title':'pi','x-openrouter-categories':'cli-agent'}:
      provider==='nvidia'?{'x-billing-invoke-origin':'Pi'}:{'x-opencode-client':'pi'};
    const expected=provider==='openrouter'?{'http-referer':'https://github.com/Fidigi/AiHarness','x-openrouter-title':'AiHarness','x-openrouter-categories':'cli-agent'}:
      provider==='nvidia'?{'x-billing-invoke-origin':'AiHarness'}:{'x-opencode-client':'AiHarness'};
    assert.deepEqual(rows[0].headers,host==='reference'?attribution:native&&approved?expected:{});
  }
  assert.equal(count,24);
}finally{await rm(root,{recursive:true,force:true});}
