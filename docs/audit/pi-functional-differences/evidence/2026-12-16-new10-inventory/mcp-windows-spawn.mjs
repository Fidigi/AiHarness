import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';

// Only the cross-spawn platform branch is simulated. Never run cmd, a batch file or a real command.
const roots=['/old/node_modules/@earendil-works/pi-mcp','/reference/node_modules/@earendil-works/pi-mcp'];
const sdk=createRequire('/app/packages/core/dist/index.js').resolve('@modelcontextprotocol/sdk/client/stdio.js');
const platform=Object.getOwnPropertyDescriptor(process,'platform');
const current=process.argv.includes('--current');
const versions=[];
try {
  Object.defineProperty(process,'platform',{value:'win32'});
  for(const entry of [...roots.map(root=>root+'/dist/transports/stdio.js'),sdk]) {
    const require=createRequire(entry);
    versions.push(require('cross-spawn/package.json').version);
    require('cross-spawn');
  }
} finally {Object.defineProperty(process,'platform',platform);}
assert.deepEqual(versions,['7.0.6','7.1.2',current?'7.1.2':'7.0.6']);
const pi=await Promise.all(roots.map(root=>import(root+'/dist/transports/stdio.js')));
const {McpSessionHost,McpServerTester,readMcpServerTestTarget}=await import('/app/packages/core/dist/index.js');
const root=await mkdtemp('/tmp/aih-mcp-argv-'),agentDir=root+'/agent',cwd=root+'/work';
const spawn=cp.spawn;
const seen=[];
cp.spawn=(command,args,options)=>{
  seen.push({command,args,verbatim:options.windowsVerbatimArguments});
  throw new Error('synthetic spawn refusal');
};
try {
  await mkdir(agentDir); await mkdir(cwd);
  for(const config of [{command:'npx -y foo'},{command:'npx',args:['-y','foo']},
    {command:'C:\\Program Files\\Demo\\peer.cmd',args:['two words','help']},
    {command:'peer.cmd',args:['first\nsecond']}]) {
    seen.length=0;
    await writeFile(agentDir+'/mcp.json',JSON.stringify({mcpServers:{docs:config}}));
    const target=await readMcpServerTestTarget({agentDir,scope:'global',name:'docs',defaultCwd:cwd});
    assert.deepEqual(target.config,config);assert.equal(seen.length,0);
    const rows=[];
    for(const {StdioTransport} of pi) {
      await assert.rejects(new StdioTransport({...config,cwd,inheritEnv:false}).start());
      rows.push(seen.splice(0));
    }
    const tester=new McpServerTester();
    assert.equal((await tester.test(target)).state,'failed');
    rows.push(seen.splice(0));
    const host=new McpSessionHost({agentDir});
    try {assert.deepEqual((await host.prepareForPrompt({sessionId:'fixture',cwd})).tools,[]);}
    finally {await host.shutdown();}
    rows.push(seen.splice(0));
    console.log(JSON.stringify({config,versions,rows}));
    assert.equal(rows[0].length,1);
    assert.equal(rows[1].length,config.args?.[0].includes('\n')?0:1);
    assert.notDeepEqual(rows[0],rows[1]);
    for(const row of rows.slice(2)) assert.deepEqual(row,rows[current?1:0]);
  }
} finally {cp.spawn=spawn;await rm(root,{recursive:true,force:true});}
