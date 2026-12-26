import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { inspectMcpConfig, ProjectTrustManager, readMcpServerTestTarget } from '/app/packages/core/dist/index.js';
import { McpSessionHost } from '/app/packages/core/dist/mcp/session-host.js';
import { loadMcpConfig, updateMcpServerConfig } from './node_modules/@earendil-works/pi-coding-agent/dist/extensions/mcp/config.js';
import { McpConfigSchema } from './node_modules/@earendil-works/pi-coding-agent/dist/core/mcp-config-schema.js';
import { Compile } from 'typebox/compile';

const approved=process.argv.includes('--approved');
const schema='https://pi.dev/schemas/mcp.schema.json';
const root=await mkdtemp('/tmp/aih-schema-'), cwd=`${root}/workspace`, agentDir=`${root}/profile`;
const cli='/app/packages/cli/dist/index.js', fixture='/app/packages/core/src/mcp/fixtures/test-server.mjs';
try {
  await mkdir(cwd); await mkdir(agentDir);
  const piDir=`${root}/pi`; await mkdir(piDir);
  const piFile=`${piDir}/mcp.json`, piDocument={$schema:schema,mcpServers:{docs:{command:'server'}}};
  const validator=Compile(McpConfigSchema);
  assert(validator.Check(piDocument)); assert(!validator.Check({mcpServers:{docs:{command:42}}}));
  await writeFile(piFile,JSON.stringify(piDocument));
  const loaded=loadMcpConfig({agentDir:piDir,cwd,projectTrusted:false});
  assert.deepEqual(loaded.errors,[]); assert.deepEqual(loaded.servers.map(row=>row.name),['docs']);
  updateMcpServerConfig(piFile,'docs',{enabled:false});
  assert.deepEqual(JSON.parse(await readFile(piFile,'utf8')),{$schema:schema,mcpServers:{docs:{command:'server',enabled:false}}});
  console.log('Pi schema, passive load and edit passed');
  const documents=await readdir('/app/packages/cli/dist/schemas');
  assert.equal(documents.length,approved?7:5);
  for(const name of ['mcp.schema.json','project-mcp.schema.json']) assert.equal(documents.includes(name),approved);
  const trustManager=new ProjectTrustManager(`${agentDir}/trust.json`);await trustManager.load();
  const exec=args=>{
    const result=spawnSync(process.execPath,[cli,'mcp',...args],{env:{PATH:process.env.PATH,HOME:root,AI_HARNESS_AGENT_DIR:agentDir,AI_HARNESS_OFFLINE:'1'},cwd,encoding:'utf8',timeout:10000});
    assert.equal(result.signal,null);return result;
  };
  for(const scope of ['global','project']) {
    const directory=scope==='global'?agentDir:`${cwd}/.ai-harness`;
    await mkdir(directory,{recursive:true}); const file=`${directory}/mcp.json`;
    for (const kind of ['schema','plain',...(approved?['invalid','extra']:[])]) {
      const log=`${root}/${scope}-${kind}.jsonl`;
      const methods=async()=> (await readFile(log,'utf8').catch(error=>{if(error.code==='ENOENT') return ''; throw error;})).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line).method);
      const config={command:process.execPath,args:[fixture,'--stateless'],protocolVersion:'2026-07-28',env:{MCP_TEST_WIRE_LOG:log}};
      const doc={...(kind==='plain'?{}:{$schema:kind==='invalid'?42:schema}),...(kind==='extra'?{extra:true}:{}),mcpServers:{docs:config}};
      await writeFile(file,JSON.stringify(doc));
      if(scope==='project') {
        await trustManager.setDecision(cwd,false);
        const locked=await inspectMcpConfig({agentDir,cwd,trustManager});
        assert.equal(locked.files.find(f=>f.scope==='project').contentRead,false);
        assert.equal(locked.servers.length,0);
        await trustManager.setDecision(cwd,true);
      }
      const inventory=await inspectMcpConfig({agentDir,cwd,trustManager});
      const problems=inventory.files.find(f=>f.scope===scope).problems.map(p=>p.reason);
      const target=await readMcpServerTestTarget({agentDir,...(scope==='project'?{cwd}:{}),defaultCwd:cwd,scope,trustManager,name:'docs'}).then(()=> 'ready',error=>error.code);
      assert.deepEqual(await methods(),[]);
      const host=new McpSessionHost({agentDir,trustManager,startupWaitMs:2000,requestTimeoutMs:2000,closeWaitMs:500});
      let tools;
      try { tools=(await host.prepareForPrompt({sessionId:'fixture',cwd})).tools.map(t=>t.name); }
      finally {await host.shutdown();}
      const automatic=await methods();
      const tested=exec(['test','docs','--scope',scope,'--json']);
      const explicit=(await methods()).slice(automatic.length);
      const edit=exec(['disable','docs','--scope',scope,'--json']);
      const saved=JSON.parse(await readFile(file,'utf8'));
      console.log(JSON.stringify({scope,kind,problems,target,tools,automatic,explicit,test:tested.status,edit:edit.status,enabled:saved.mcpServers.docs.enabled}));
      assert.equal(saved.$schema,doc.$schema);
      assert.equal(edit.status,0); assert.equal(saved.mcpServers.docs.enabled,false);
      const admitted=kind==='plain'||(approved&&kind==='schema');
      assert.deepEqual(problems,admitted?[]:['invalid-shape']);
      assert.equal(target,admitted?'ready':'config-unavailable');
      assert.equal(tested.status,admitted?0:1);
      assert.deepEqual(automatic.filter(method=>method!=='notifications/cancelled'),admitted?['server/discover','tools/list']:[]);
      assert.deepEqual(explicit,admitted?['server/discover','tools/list','resources/list','resources/templates/list','prompts/list']:[]);
      assert.deepEqual(tools,admitted?['list_mcp_resources','list_mcp_resource_templates','read_mcp_resource','lookup','mutate'].map(name=>`mcp__docs__${name}`):[]);
      assert(!(await methods()).includes('tools/call'));
    }
    await rm(file);
  }
} finally { await rm(root,{recursive:true,force:true}); }
