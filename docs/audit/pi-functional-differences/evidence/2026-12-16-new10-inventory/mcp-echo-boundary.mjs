import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { McpSessionHost } from '/app/packages/core/dist/mcp/session-host.js';
import { ProjectTrustManager } from '/app/packages/core/dist/index.js';
import { McpClient } from '/reference/node_modules/@earendil-works/pi-mcp/dist/client.js';
import { StreamableHttpTransport } from '/reference/node_modules/@earendil-works/pi-mcp/dist/transports/streamable-http.js';
import { McpProtocolClient } from '/app/packages/core/dist/mcp/protocol-client.js';
import { StreamableHTTPClientTransport } from '/app/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js';

const url = new URL('http://127.0.0.1:49121/mcp'), identity = { name: 'synthetic', version: '1' };
const version = '2026-07-28', key = 'io.modelcontextprotocol/subscriptionId';
const description = 'a'.repeat(2 * 1024 * 1024) + '✔';
const sse = data => new Response(new ReadableStream({ start(controller) {
  const bytes = Buffer.from(`data: ${JSON.stringify(data)}\r\n\r\n`);
  for (let i=0; i<bytes.length; i+=1024) controller.enqueue(bytes.subarray(i,i+1024));
  controller.close();
} }), { headers: { 'content-type': 'text/event-stream' } });
let calls = 0;
for (const scenario of ['normal', 'decimal', 'padded', 'string-400', 'string-ack', 'string-change', 'string-cancel', 'number-change', 'number-cancel']) {
  for (const pi of [true,false]) {
    const client = pi ? new McpClient({ ...identity, requestTimeoutMs: 1000 }) : new McpProtocolClient(identity);
    const wire = [];
    let changed = 0, ended = false, channel, subscription;
    const abort = new AbortController();
    const notify = (method,params) => channel.enqueue(Buffer.from(`data: ${JSON.stringify({jsonrpc:'2.0',method,params})}\n\n`));
    const fetch = async (target,init) => {
      assert.equal(String(target), url.href);
      if(init.method !== 'POST') return new Response(null, {status:405});
      const {id,method} = JSON.parse(init.body);
      if (id === undefined) return new Response(null,{status:202});
      assert(Number.isSafeInteger(id)); wire.push(method);calls++;
      const result = value => ({jsonrpc:'2.0', id:String(id), result:value});
      if (method === 'initialize') return Response.json({jsonrpc:'2.0',id:scenario==='string-400'?String(id):id,error:{code:-32601,message:'fixture'}},{status:400});
      if (method === 'server/discover') return Response.json(result({supportedVersions:[version],capabilities:{tools:{listChanged:true}}}));
      if (method === 'tools/list') return sse({...result({tools:[{name:'read_only',description,inputSchema:{type:'object'}}]}),id:scenario==='padded'?`0${id}`:scenario==='normal'?id:String(id)});
      assert.equal(method,'subscriptions/listen');
      subscription = id;
      return new Response(new ReadableStream({start(controller){
        channel=controller;
        notify('notifications/subscriptions/acknowledged',{notifications:{toolsListChanged:true},_meta:{[key]:scenario==='string-ack'?String(id):id}});
      }}),{headers:{'content-type':'text/event-stream'}});
    };
    let stage='connect', outcome, observed;
    if (pi) client.onNotification('notifications/tools/list_changed', params => {
      assert.equal(String(params._meta[key]), String(subscription)); changed++;
    });
    try {
      if (pi) await client.connect(new StreamableHttpTransport({url, fetch, openGetStream:false}));
      else await client.connect(new StreamableHTTPClientTransport(url,{fetch:client.fetcher(url,fetch)}), {timeout:1000});
      if (/-(ack|change|cancel)$/.test(scenario)) {
        stage='listen';
        if (pi) {
          const sub = await client.listen({toolsListChanged:true},{signal:abort.signal});
          sub.closed.then(()=>{ended=true;},()=>{});
        } else {
          client.onclose=()=>{ended=true;};
          await client.listenForToolChanges(()=>changed++,500,abort.signal);
        }
        const echo = scenario.startsWith('string-') ? String(subscription) : subscription;
        if (scenario.endsWith('-change')) notify('notifications/tools/list_changed',{_meta:{[key]:echo}});
        if (scenario.endsWith('-cancel')) notify('notifications/cancelled',{requestId:echo});
        await delay(50);
      } else {
        stage='list';
        const tools = pi ? await client.listTools() : (await client.listTools({}, {timeout:1000})).tools;
        assert.equal(tools.length,1); assert.equal(tools[0].description,description);
      }
      outcome='ok';
    } catch (error) {
      if (error.code==='ERR_ASSERTION') throw error;
      outcome=`failed-${stage}`;
      assert.match(error.message, /stream ended without a response|Streamable HTTP error|mcp-subscription-ended/);
    } finally {
      observed = {scenario,owner:pi?'Pi':'native',outcome,changed,ended,wire:[...wire]};
      abort.abort(); channel?.close(); await client.close();
    }
    console.log(JSON.stringify(observed));
    const failure = pi ? {padded:'failed-list'} : {'string-400':'failed-connect','string-ack':'failed-listen'};
    assert.equal(outcome, failure[scenario] ?? 'ok');
    assert.deepEqual(observed.wire, outcome==='failed-connect' ? ['initialize'] : ['initialize','server/discover', stage==='listen'?'subscriptions/listen':'tools/list']);
    assert.equal(observed.changed, Number(scenario==='number-change'||(pi&&scenario==='string-change')));
    if (outcome==='ok') assert.equal(observed.ended, scenario==='number-cancel'||(pi&&scenario==='string-cancel'));
  }
}
assert.equal(calls,52);
console.log({calls});

// A numeric notification following a decimal echo is the same-stream control.
const root = await mkdtemp('/tmp/echo-'), agentDir = `${root}/agent`, cwd = `${root}/workspace`;
await mkdir(agentDir); await mkdir(cwd);
const trustManager = new ProjectTrustManager(`${agentDir}/trust.json`);
await trustManager.load();
const host = new McpSessionHost({agentDir, trustManager, startupWaitMs:2000, requestTimeoutMs:2000, closeWaitMs:500});
const sessionId = 'probe', wire = [];
let updates, revision = 1;
const server = createServer(async (req,res) => {
  assert.equal(req.headers.authorization,'Bearer synthetic-only');
  if (req.method!=='POST') return res.writeHead(405).end();
  let body=''; for await (const chunk of req) body+=chunk;
  const {id,method} = JSON.parse(body);
  if(id===undefined) return res.writeHead(202).end();
  wire.push(method);
  if(method==='subscriptions/listen') {
    res.writeHead(200,{'content-type':'text/event-stream'});
    const send=(notice,echo)=>res.write(`data: ${JSON.stringify({jsonrpc:'2.0',method:`notifications/${notice}`,params:{notifications:{toolsListChanged:true},_meta:{[key]:echo}}})}\n\n`);
    send('subscriptions/acknowledged',id);
    updates = string => send('tools/list_changed',string ? String(id) : id);
    return;
  }
  assert(['server/discover','tools/list'].includes(method));
  const result = method==='server/discover' ? {supportedVersions:[version],capabilities:{tools:{listChanged:true}}}
    : {tools:[{name:`catalogue_${revision}`,inputSchema:{type:'object'}}]};
  res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:String(id),result}));
});
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const peer = {url:`http://127.0.0.1:${server.address().port}/mcp`,headers:{Authorization:'Bearer synthetic-only'},protocolVersion:version};
  await writeFile(`${agentDir}/mcp.json`,JSON.stringify({version:1,mcpServers:{peer}}));
  const names = () => host.getPreparedTools(sessionId).tools.map(t=>t.name);
  await host.prepareForPrompt({sessionId,cwd});
  assert.deepEqual(names(),['mcp__peer__catalogue_1']);
  revision=2; updates(true); await delay(200);
  const afterString=names(); assert.deepEqual(afterString,['mcp__peer__catalogue_1']);
  revision=3; updates(false);
  for(let i=0;i<100&&!names().includes('mcp__peer__catalogue_3');i++) await delay(20);
  assert.deepEqual(names(),['mcp__peer__catalogue_3']);
  assert.deepEqual(wire,['server/discover','subscriptions/listen','tools/list','tools/list']);
  console.log({afterString,afterNumber:names(),wire});
} finally {
  await host.shutdown(); server.closeAllConnections(); server.close(); await rm(root,{recursive:true,force:true});
}
