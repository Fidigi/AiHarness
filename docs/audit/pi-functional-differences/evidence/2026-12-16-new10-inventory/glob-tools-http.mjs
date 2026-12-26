// Loopback only. A synthetic model requests the actual read-only workspace tools.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { start, stop } from '/app/packages/server/dist/index.js';
import { createRuntimeServices } from '/app/packages/server/dist/runtime/services.js';
const root = await mkdtemp('/tmp/glob-http-'), cwd = `${root}/work`;
process.env.AI_HARNESS_AUTH_TOKEN='glob-user';process.env.AI_HARNESS_ADMIN_TOKEN='glob-admin';
try {
  await mkdir(cwd);
  for(const n of [1,100001,100002]) await writeFile(`${cwd}/item${n}.txt`,'needle');
  let services;
  const server=await start({port:0,host:'127.0.0.1',allowedRoots:[cwd],defaultCwd:cwd,dataDir:`${root}/data`,enableMockProvider:true,
    runtimeServicesFactory:async (proxy,options)=>services=await createRuntimeServices(proxy,options)});
  const post=(route,body,token='glob-admin')=>fetch(`http://127.0.0.1:${server.port}/api/${route}`,{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(body)});
  assert.equal((await post('agent/runs',{cwd,provider:'mock',input:'no access'},'wrong')).status,401);
  assert.equal((await post('workspaces/trust',{cwd,confirm:true})).status,200);
  for(const [name,input] of [['find',{pattern:'item{1..100001}.txt'}],['grep',{pattern:'needle',glob:'item{1..100001}.txt'}],
    ['find',{pattern:'item{1..200001..2}.txt'}]]) {
    let calls=0;
    services.resolveProvider('mock').streamChat=async (_messages,_chunk,complete)=>{
      complete(++calls===1?{content:'',toolCalls:[{id:'glob-test',name,input}]}:{content:'settled'});
    };
    const response=await post('agent/runs',{cwd,provider:'mock',input:'glob',toolPreset:'read-only',autoCompaction:false,maxRetries:0});
    assert.equal(response.status,202);
    const {run}=await response.json();assert.equal((await services.agentRuntime.wait(run.id)).phase,'completed');
    const rows=services.sessionManager.get(run.sessionId).messages.filter(m=>m.role==='tool');
    assert.equal(rows.length,1);assert.equal(calls,2);assert.equal(rows[0].name,name);
    const result=rows[0].content;
    if(input.pattern.includes('..2}')) {
      assert(rows[0].isError); assert.match(result,/expansion limit exceeded/); assert(!result.includes('item1'));
    } else {
      assert(!rows[0].isError);assert(result.includes('item1.txt') && result.includes('item100001.txt') && !result.includes('item100002.txt'));
      if(name==='grep') assert(result.includes('needle'));
    }
    console.log(name,result);
  }
} finally { await stop();await rm(root,{force:true,recursive:true}); }
