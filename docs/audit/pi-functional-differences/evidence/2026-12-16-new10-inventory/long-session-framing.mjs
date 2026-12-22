// Offline Pi 1.8 package in /reference/node_modules; synthetic, independent local journals.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { JsonlSessionStore, SessionManager } from '/app/packages/core/dist/index.js';
import { readRpcFrames } from '/app/packages/cli/dist/rpc/rpc-input.js';
const pi = './node_modules/@earendil-works/pi-coding-agent/dist';
const root = await mkdtemp('/tmp/long-session-');
const line = 'a'.repeat(2 ** 21 - 1) + '😀é\u2028\u2029';
const requests = [JSON.stringify({ type:'get_session_stats', id:'stats', includeAccounting:true, padding:line }),
  JSON.stringify({ type:'get_state', id:'state' })];
const input = requests.join('\r\n');
function* chunks() {
  const bytes = Buffer.from(input), split = bytes.indexOf('😀') + 1;
  for (let i=0;i<split;i+=1021) yield bytes.subarray(i,Math.min(split,i+1021));
  yield bytes.subarray(split,bytes.indexOf(10)); yield bytes.subarray(bytes.indexOf(10));
}
async function framing() {
  const { attachJsonlLineReader } = await import(`${pi}/modes/rpc/jsonl.js`);
  const rows = [], source = Readable.from(chunks());
  await new Promise((resolve,reject) => {
    attachJsonlLineReader(source,row => rows.push(row)); source.once('end',resolve).once('error',reject);
  });
  assert.deepEqual(rows,requests);
  const native = [];
  for await (const frame of readRpcFrames(Readable.from(chunks()),()=>false)) { native.push(frame.line); frame.release(); }
  assert.deepEqual(native,requests);
  const { LlamaClient } = await import(`${pi}/extensions/llama/client.js`);
  const previous = globalThis.fetch, events = [];
  try {
    globalThis.fetch = async url => {
      assert.equal(String(url),'http://127.0.0.1:8080/models/sse');
      return new Response(Readable.toWeb(Readable.from(['data: {"model":"a","event":"loading"}\r\r',
        'data: {"model":"a",\r','\ndata: "event":"loaded"}\r','\n\r','\n'].map(s=>Buffer.from(s)))));
    };
    await new LlamaClient('http://127.0.0.1:8080').watch(event=>events.push(event.event));
    assert.deepEqual(events,['loading','loaded']);
  } finally { globalThis.fetch = previous; }
  console.log('two fragmented frames per reader and two released llama events');
}
async function reference() {
  const { buildSessionContext,buildContextEntries,loadEntriesFromFile,CURRENT_SESSION_VERSION } = await import(`${pi}/core/session-manager.js`);
  const timestamp = new Date(0).toISOString();
  const message = (id,parentId,content) => ({type:'message',id,parentId,timestamp,message:{role:'user',content,timestamp:1}});
  const entries = [message('first',null,'first'),{type:'compaction',id:'summary',parentId:'first',timestamp,summary:'Summary',firstKeptEntryId:'first',tokensBefore:1}];
  for (let i=0;i<200000;i++) entries.push({type:'custom',id:`c${i}`,parentId:entries.at(-1).id,timestamp,customType:'bulk'});
  entries.push(message('last',entries.at(-1).id,'last'));
  assert.equal(buildContextEntries(entries).length,200003);
  assert.deepEqual(buildSessionContext(entries).messages.map(m=>m.role),['compactionSummary','user','user']);
  const file = `${root}/pi.jsonl`;
  const rows = [{type:'session',version:CURRENT_SESSION_VERSION,id:'fixture',timestamp,cwd:root},message('first',null,line),message('last','first','last')];
  await writeFile(file,rows.map(row=>JSON.stringify(row)).join('\r\n'));
  assert.deepEqual(loadEntriesFromFile(file),rows);
  console.log('released 200003 rows and long record');
}
async function seed(store) {
  const session = await new SessionManager({store}).create({cwd:root,title:'Long active path'});
  const file = store.getSessionFilePath(session.id), header = JSON.parse(await readFile(file,'utf8'));
  const rows = [JSON.stringify({...header,activeLeafId:'last',metadata:{hasBranchedHistory:true}})];
  const row = value => rows.push(JSON.stringify({version:2,timestamp:rows.length,...value}));
  row({type:'message',id:'first',role:'user',content:'first'});
  row({type:'compaction',id:'summary',parentEntryId:'first',summary:'Summary',firstKeptEntryId:'first'});
  let parentEntryId = 'summary';
  for (let i=0;i<100000;i++) {
    row({type:'custom',id:`c${i}`,parentEntryId,customType:'bulk'});
    row({type:'loadout',id:`l${i}`,parentEntryId:`c${i}`,changes:{thinking:i%2?'high':'low'}});
    parentEntryId = `l${i}`;
  }
  row({type:'command',id:'excluded',parentEntryId,command:'private',output:line,cwd:root,status:'completed',excludedFromContext:true});
  row({type:'message',id:'last',parentMessageId:'excluded',role:'user',content:'last'});
  const data = rows.join('\r\n'); assert(Buffer.byteLength(data)<64*1024*1024);
  await writeFile(file,data);
  console.log('native journal bytes',Buffer.byteLength(data));
  return session.id;
}
async function native() {
  const sessions = `${root}/data/sessions`, store = new JsonlSessionStore(sessions), id = await seed(store);
  const manager = new SessionManager({store});
  assert.equal((await manager.loadFromStore(id)).commands[0].output,line);
  assert.deepEqual(manager.getEffectiveContext(id).map(m=>m.content),['[Context Summary] Summary','first','last']);
  const tokens = manager.estimateContextTokens(id); assert(tokens>0 && tokens<100);
  assert.equal((await manager.getActiveBranchEntries(id)).length,200004);
  console.log('native active path 200004, estimated tokens',tokens);
  const rpc = spawnSync(process.execPath,['/app/packages/cli/dist/index.js','--offline','--mode','rpc','--approve','--no-context-files',
    '--no-tools','--no-extensions','--session-dir',sessions,'--session-id',id,'--model','mock/mock-model'],
    {cwd:root,env:{PATH:process.env.PATH,HOME:root,AI_HARNESS_AGENT_DIR:`${root}/agent`},input,encoding:'utf8',timeout:90000});
  assert.equal(rpc.status,0,JSON.stringify([rpc.signal,rpc.stderr.slice(-500)]));
  const replies = rpc.stdout.trim().split('\n').map(s=>JSON.parse(s)).filter(r=>r.type==='response');
  assert.equal(replies.length,2);
  const stats = replies.find(r=>r.id==='stats'), state = replies.find(r=>r.id==='state');
  assert(stats?.success && state?.success);
  assert.equal(stats.data.userMessages,2); assert.equal(stats.data.contextUsage.tokens,tokens);
  assert.equal(state.data.sessionId,id); assert(!rpc.stdout.includes('aaaaaa'));
  console.log('emitted RPC cold reload');
  process.env.AI_HARNESS_ADMIN_TOKEN='synthetic-long-history';
  process.env.AI_HARNESS_AUTH_TOKEN='synthetic-ordinary';
  const { start,stop } = await import('/app/packages/server/dist/index.js');
  const server = await start({port:0,host:'127.0.0.1',dataDir:`${root}/data`,allowedRoots:[root],defaultCwd:root,enableMockProvider:true});
  try {
    const url = `http://127.0.0.1:${server.port}/api/agent/sessions/${id}/history?view=branches`;
    assert.equal((await fetch(url)).status,401);
    const reply = await fetch(url,{headers:{Authorization:'Bearer synthetic-long-history'}});
    assert.equal(reply.status,200);
    const result = await reply.json(); assert.equal(result.leaf,'last');
    assert.deepEqual(result.rows.map(r=>[r.text,r.active]),[['last',true],['first',true]]);
    assert(!JSON.stringify(result).includes('aaaaaa'));
    console.log('authenticated branch history');
  } finally { await stop(); }
}
try { await framing(); await reference(); await native(); } finally { await rm(root,{force:true,recursive:true}); }
