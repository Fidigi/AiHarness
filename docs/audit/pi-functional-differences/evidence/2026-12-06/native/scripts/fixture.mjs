// Audit-only disposable fixtures. Run inside the collected Docker images.
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:http';
const platform=process.argv[2];
if(!['native','pi-web'].includes(platform))throw Error('platform required');
const root='/audit-fixture',cwd=root+'/project',agent=root+'/agent',out='/audit/evidence';
await fs.mkdir(out,{recursive:true});await fs.mkdir(cwd,{recursive:true});await fs.mkdir(agent,{recursive:true});
const git=(...args)=>execFileSync('git',['-c','user.name=Synthetic audit','-c','user.email=audit@example.invalid','-c','commit.gpgsign=false','-C',cwd,...args],{env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'},encoding:'utf8'});
git('init','-q','--initial-branch=main');
const readme='# Worktree review\n\nSynthetic project for the Pi Web comparison.\n\n- Review the implementation\n- Keep worktrees isolated\n- Compare parallel conversations\n';
await fs.writeFile(cwd+'/README.md',readme);await fs.mkdir(cwd+'/src');await fs.writeFile(cwd+'/src/review.ts','export function review(value: string) {\n  return value.trim();\n}\n');
git('add','.');git('commit','-qm','Synthetic audit fixture');
for(const branch of ['a','b'])git('worktree','add','-b','feature/'+branch,root+'/project-worktrees/'+branch);
await fs.mkdir(root+'/other-project');await fs.writeFile(root+'/other-project/README.md','# Other synthetic project\n');
const records=[],gates=new Map();let sequence=0;
const provider=createServer(async(req,res)=>{
 if(req.url==='/audit/state'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({records,waiting:[...gates.keys()]}));}
 if(req.url?.startsWith('/audit/release?')){const marker=new URL(req.url,'http://127.0.0.1').searchParams.get('marker');gates.get(marker)?.();res.end('released');return;}
 if(req.url?.endsWith('/models')){res.setHeader('content-type','application/json');return res.end(JSON.stringify({data:[{id:'audit-model',object:'model',owned_by:'synthetic'}]}));}
 if(req.method!=='POST'||!req.url?.endsWith('/chat/completions'))return res.writeHead(404).end();
 const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString());
 const text=m=>typeof m.content==='string'?m.content:(m.content??[]).filter(b=>b.type==='text').map(b=>b.text).join('\n');
 const last=body.messages.filter(m=>m.role==='user').map(text).at(-1)??'';
 const marker=last.match(/AUDIT_WAIT_[A-Z]+/)?.[0];
 const toolResult=body.messages.at(-1)?.role==='tool';
 const call=++sequence;const row={call,model:body.model,prompt:last.slice(0,200),marker,toolResult,tools:body.tools?.map(t=>t.function?.name??t.name),closed:false};records.push(row);
 res.on('close',()=>{row.closed=true;});
 const ask=last.includes('AUDIT_ASK')&&!toolResult;
 const answer=toolResult?'Audit questionnaire completed. The approved review is recorded.':'## Worktree review\n\nThe implementation is ready for an independent review.\n\n- Keep each checkout isolated.\n- Open a side conversation for a focused question.\n\n```ts\nexport const reviewed = true;\n```';
 if(!body.stream){res.setHeader('content-type','application/json');return res.end(JSON.stringify({id:'audit-'+call,object:'chat.completion',model:'audit-model',choices:[{index:0,message:{role:'assistant',content:answer},finish_reason:'stop'}],usage:{prompt_tokens:40,completion_tokens:20,total_tokens:60}}));}
 res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});
 const delta=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'audit-'+call,object:'chat.completion.chunk',model:'audit-model',choices:[{index:0,delta,finish_reason}]})+'\n\n');
 if(ask){delta({tool_calls:[{index:0,id:'audit-question-'+call,type:'function',function:{name:'audit_question',arguments:'{}'}}]},'tool_calls');}
 else {delta({content:marker?'Audit running '+marker+'. ':answer});if(marker){await new Promise(resolve=>{gates.set(marker,resolve);res.on('close',resolve);});gates.delete(marker);if(res.destroyed)return;delta({content:'Audit independent run completed.'});}delta({},'stop');}
 res.write('data: '+JSON.stringify({choices:[],usage:{prompt_tokens:40,completion_tokens:20,total_tokens:60}})+'\n\n');res.end('data: [DONE]\n\n');
 await fs.writeFile(out+'/provider-records.json',JSON.stringify(records,null,2));
});
await new Promise(resolve=>provider.listen(3190,'127.0.0.1',resolve));
const prompt='Review the implementation in this checkout. Summarize the changes and suggest an independent follow-up.';
const answer='## Worktree review\n\nThe implementation is ready for an independent review.\n\n- Keep each checkout isolated.\n- Open a side conversation for a focused question.\n\n```ts\nexport const reviewed = true;\n```\n\nSee [README.md](README.md) for the review checklist.';
const seeds=[['main','Worktree review',cwd],['a','Review feature A',root+'/project-worktrees/a'],['b','Review feature B',root+'/project-worktrees/b'],['other','Other project review',root+'/other-project']];
const sessions={};let nativeHost,next;
if(platform==='native'){
 process.env.AI_HARNESS_AUTH_TOKEN='audit-synthetic-auth';process.env.AI_HARNESS_ADMIN_TOKEN='audit-synthetic-auth';process.env.AI_HARNESS_MASTER_KEY='a2'.repeat(32);process.env.AI_HARNESS_AGENT_DIR=agent;
 await fs.mkdir(agent+'/extensions',{recursive:true});await fs.copyFile('/audit/scripts/native-extension.mjs',agent+'/extensions/audit.mjs');
 const {JsonlSessionStore,SessionManager}=await import('/app/packages/core/dist/index.js');
 const sm=new SessionManager({store:new JsonlSessionStore(root+'/data/sessions')});
 for(const [key,title,dir]of seeds){const s=await sm.create({title,cwd:dir,providerConfig:{type:'audit-loopback',model:'audit-model'},model:'audit-model',thinking:'off',toolPreset:'full',autoCompaction:false});await sm.addMessage(s.id,{role:'user',content:prompt});await sm.addMessage(s.id,{role:'assistant',content:answer,provider:'audit-loopback',model:'audit-model',usage:{inputTokens:40,outputTokens:20,totalTokens:60,costUsd:0}});sessions[key]={id:s.id,cwd:dir};}
 const {start}=await import('/app/packages/server/dist/index.js');
 nativeHost=await start({port:3088,host:'127.0.0.1',dataDir:root+'/data',defaultCwd:cwd,allowedRoots:[root],webRoot:'/app/packages/web/dist',enableMockProvider:true});
 const post=async(route,data)=>{const r=await fetch('http://127.0.0.1:3088'+route,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer audit-synthetic-auth'},body:JSON.stringify(data)});const body=await r.json();if(!r.ok)throw Error(route+' '+r.status+' '+JSON.stringify(body));return body;};
 for(const dir of seeds.map(s=>s[2]))await post('/api/workspaces/trust',{cwd:dir,confirm:true});
 await post('/api/provider-registry/custom',{id:'audit-loopback',name:'Audit synthetic provider',dialect:'openai-completions',baseUrl:'http://127.0.0.1:3190/v1',apiKey:'audit-synthetic-model-key'});
 await post('/api/provider-registry/models',{provider:'audit-loopback',id:'audit-model',name:'Audit model',contextWindow:128000,maxOutputTokens:4096,capabilities:{toolCalls:true,imageInput:true,reasoning:false}});
 const reload=await post('/api/agent/reload',{cwd});
 await fs.writeFile(out+'/native-reload.json',JSON.stringify(reload,null,2));
}else{
 const dir=agent+'/sessions/audit';await fs.mkdir(dir,{recursive:true});
 const timestamp='2026-12-06T12:00:00.000Z';let index=0;
 for(const [key,title,dirpath]of seeds){const n=++index,id=String(n).repeat(8)+'-'+String(n).repeat(4)+'-4'+String(n).repeat(3)+'-8'+String(n).repeat(3)+'-'+String(n).repeat(12);
 const entries=[{type:'session',version:3,id,timestamp,cwd:dirpath},{type:'session_info',id:'name-'+n,parentId:null,timestamp,name:title},{type:'message',id:'user-'+n,parentId:'name-'+n,timestamp,message:{role:'user',content:prompt}},{type:'message',id:'answer-'+n,parentId:'user-'+n,timestamp,message:{role:'assistant',content:[{type:'text',text:answer}],provider:'audit-loopback',api:'openai-completions',model:'audit-model',stopReason:'stop',timestamp:Date.parse(timestamp),usage:{input:40,output:20,cacheRead:0,cacheWrite:0,totalTokens:60,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}}];
 await fs.writeFile(dir+'/'+timestamp.replaceAll(':','-')+'_'+id+'.jsonl',entries.map(e=>JSON.stringify(e)).join('\n')+'\n');sessions[key]={id,cwd:dirpath};}
 await fs.writeFile(agent+'/settings.json',JSON.stringify({defaultProvider:'audit-loopback',defaultModel:'audit-model',defaultThinkingLevel:'off',cacheWarming:'off',compaction:{enabled:false},defaultTools:['read','bash','edit','write','audit_question']}));
 await fs.writeFile(agent+'/models.json',JSON.stringify({providers:{'audit-loopback':{baseUrl:'http://127.0.0.1:3190/v1',apiKey:'audit-synthetic-model-key',api:'openai-completions',models:[{id:'audit-model',name:'Audit model',reasoning:false,input:['text','image'],contextWindow:128000,maxTokens:4096,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}]}}}));
 await fs.mkdir(agent+'/extensions/web',{recursive:true});await fs.copyFile('/audit/scripts/pi-extension.mjs',agent+'/extensions/audit.mjs');await fs.copyFile('/audit/scripts/card.mjs',agent+'/extensions/web/card.mjs');
 const log=await fs.open(out+'/next-server.log','a');next=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','-H','127.0.0.1','-p','3088'],{cwd:'/audit/pi-web',env:{...process.env,HOME:root+'/home',PI_CODING_AGENT_DIR:agent,PI_WEB_PASSWORD:'',PI_WEB_SKIP_VERSION_CHECK:'1',NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore',log.fd,log.fd]});
 next.on('exit',(code,signal)=>{console.error('Next exit',code,signal);process.exitCode=code||1;provider.close();});
}
await fs.writeFile(out+'/fixture.json',JSON.stringify({platform,root,cwd,agent,base:'http://127.0.0.1:3088',providerBase:'http://127.0.0.1:3190',sessions},null,2));
console.log('AUDIT_FIXTURE_READY',platform);
let ending=false;async function close(){if(ending)return;ending=true;await fs.writeFile(out+'/provider-records.json',JSON.stringify(records,null,2));next?.kill('SIGTERM');if(nativeHost){const{stop}=await import('/app/packages/server/dist/index.js');await stop(nativeHost);}provider.closeAllConnections();provider.close();setTimeout(()=>process.exit(0),1000).unref();}
process.on('SIGTERM',close);process.on('SIGINT',close);
