import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { EncryptedCredentialStore, ProviderCredentialService } from '/app/packages/core/dist/index.js';
import { applyAgentDirArg } from '/reference/node_modules/@earendil-works/pi-coding-agent/dist/cli/agent-dir-arg.js';

const pi = '/reference/node_modules/@earendil-works/pi-coding-agent/dist/cli.js', native = '/app/packages/cli/dist/index.js';
const root = await mkdtemp('/tmp/agent-dir-'), cwd=`${root}/workspace`, home=`${root}/home`, envProfile=`${root}/env`, selected=`${root}/selected`;
const master = 'disposable-offline-profile-master', secret='disposable-synthetic-key', label='synthetic-profile';
const command = ['auth','logout',label], flag = ['--agent-dir','../selected'];
const store = async dir => {
  const service = new ProviderCredentialService({store:new EncryptedCredentialStore(`${dir}/credentials.enc`,master)});
  await service.load(); return service;
};
const approved=process.argv.includes('--approved');
let launches = 0;
try {
  for(const path of [cwd,home,envProfile,selected]) await mkdir(path);
  const settings = {defaultProvider:'mock',defaultModel:'mock-model',defaultTools:[],cacheWarming:'off'};
  for(const dir of [envProfile,selected]) {
    await writeFile(`${dir}/settings.json`, JSON.stringify(settings));
    await (await store(dir)).setApiKey(label,secret,true);
  }
  const stillStored = async dir => (await store(dir)).list().some(row=>row.provider===label);
  const putPi = dir => writeFile(`${dir}/auth.json`,JSON.stringify({[label]:{type:'api_key',key:secret}}));
  const piStored = async dir => Boolean(JSON.parse(await readFile(`${dir}/auth.json`,'utf8'))[label]);
  await putPi(envProfile);
  const run = async (cli,args) => {
    const sessions=`${root}/journals-${++launches}`;
    const env = {PATH:process.env.PATH,HOME:home,NO_COLOR:'1',PI_OFFLINE:'1',PI_CODING_AGENT_DIR:envProfile,
      AI_HARNESS_AGENT_DIR:envProfile,AI_HARNESS_MASTER_KEY:master,AI_HARNESS_OFFLINE:'1',AI_HARNESS_SESSIONS_DIR:sessions};
    const {status,signal,stdout,stderr} = spawnSync(process.execPath,[cli,...args],{cwd,env,input:'',encoding:'utf8',timeout:12000});
    assert.equal(signal,null); assert(![secret,master].some(s=>(stdout+stderr).includes(s)));
    const files = (await readdir(sessions).catch(e=>{if(e.code==='ENOENT') return []; throw e;})).filter(s=>s.endsWith('.jsonl'));
    const messages=[];
    let replies=0;
    for (const file of files) for (const line of (await readFile(`${sessions}/${file}`,'utf8')).trim().split('\n')) {
      const row=JSON.parse(line);
      if (row.role==='user') messages.push(row.content);
      if (row.role==='assistant') {
        assert.equal(row.model,'mock-model'); assert.equal(row.content,'[Mock AI Response]'); replies++;
      }
    }
    assert.equal(replies,messages.length);
    console.log(JSON.stringify({cli:cli===native?'native':'Pi',args,status,replies,messages}));
    return {status,stdout,stderr,messages};
  };
  for(const args of [[...flag,...command],[...command,...flag]]) {
    assert.deepEqual(applyAgentDirArg(args),{kind:'ok',args:command,agentDir:'../selected'});
    await putPi(selected);
    const result=await run(pi,args);
    assert.equal(result.status,0); assert.equal(await piStored(selected),false); assert(await piStored(envProfile));
  }
  assert.deepEqual(applyAgentDirArg(['--agent-dir','one',...flag,'--',...flag]),{kind:'ok',args:['--',...flag],agentDir:'../selected'});
  assert.equal(applyAgentDirArg(['--agent-dir']).kind,'error');
  const ambiguous = [[...flag,...command],[...command,...flag],[...flag,'mcp','list','--json'],
    [...flag,'package','list','--json'],[...flag,'export','--help'],['--agent-dir=../selected','list','--json']];
  if(approved) {
    await writeFile(`${selected}/mcp.json`,JSON.stringify({mcpServers:{selected:{command:'never-start'}}}));
    const local=`${cwd}/fixture`;
    await mkdir(local); await writeFile(`${local}/package.json`,JSON.stringify({name:'@demo/profile-probe',version:'1.0.0'}));
    const standalone = async args => {
      const result=await run(native,args);
      assert.equal(result.status,0,result.stderr); assert.deepEqual(result.messages,[]); assert(await stillStored(envProfile));
      return result.stdout;
    };
    const installed=await standalone([...flag,'install',local,'--approve','--json']);
    assert.equal(JSON.parse(installed).packages[0].packageName,'@demo/profile-probe');
    for (const [index,args] of ambiguous.entries()) {
      const output=await standalone(args);
      if(index<2) {
        assert.match(output,/Stored provider credentials removed/); assert(!await stillStored(selected));
        await (await store(selected)).setApiKey(label,secret,true);
      } else if(index===2) assert.deepEqual(JSON.parse(output).servers.map(s=>s.name),['selected']);
      else if(index===4) assert.match(output,/^Usage: ai-harness export/);
      else assert.deepEqual(JSON.parse(output).packages.map(p=>p.packageName),['@demo/profile-probe']);
    }
    assert.deepEqual(JSON.parse(await standalone(['packages','list','--json'])).packages,[]);
    await standalone(['package','remove',local,...flag,'--json']);
    assert.deepEqual(JSON.parse(await standalone([...flag,'list','--json'])).packages,[]);
  } else {
    for(const [index,args] of ambiguous.entries()) {
      const result=await run(native,args), expected=index===1?null:args.slice(index===5?1:2);
      assert.equal(result.status,expected?0:2); assert.deepEqual(result.messages,expected??[]);
      assert.equal(result.stdout,expected?'[Mock AI Response]\n':'');
      assert(await stillStored(envProfile)); assert(await stillStored(selected));
    }
  }
  for(const [args,expected] of [
    [[...flag,'--',...command],command],
    [['--agent-dir','../env',...flag,'--print','probe','--agent-dir','../env'],['probe','--agent-dir','../env']],
    [['--agent-dir'],null],
  ]) {
    const result=await run(native,args);
    assert.equal(result.status,expected?0:2); assert.deepEqual(result.messages,expected??[]);
    assert.equal(result.stdout,expected?'[Mock AI Response]\n':'');
    assert(await stillStored(envProfile)); assert(await stillStored(selected));
  }
  const control=await run(native,command);
  assert.equal(control.status,0); assert(!await stillStored(envProfile));assert(await stillStored(selected));
  assert.equal(launches,approved?16:12); console.log({launches});
} finally { await rm(root,{recursive:true,force:true}); }
