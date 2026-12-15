import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';
const previous = { AI_HARNESS_AUTH_TOKEN: process.env.AI_HARNESS_AUTH_TOKEN, AI_HARNESS_ADMIN_TOKEN: process.env.AI_HARNESS_ADMIN_TOKEN };
let root: string, cwd: string, base: string, services: RuntimeServices;
beforeAll(async () => {
  process.env.AI_HARNESS_AUTH_TOKEN = 'disposable-content-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'disposable-content-admin';
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-mcp-content-http-')); cwd = path.join(root, 'work');
  await mkdir(path.join(cwd, '.ai-harness'), { recursive: true });
  await writeFile(path.join(cwd, '.ai-harness/mcp.json'), JSON.stringify({ mcpServers: { docs: { command: process.execPath,
    args: [fileURLToPath(new URL('../../../core/src/mcp/fixtures/resource-server.mjs', import.meta.url))] } } }));
  await writeFile(path.join(root, 'index.html'), '<!doctype html><title>Content boundary</title>');
  const server = await start({ host: '127.0.0.1', port: 0, defaultCwd: cwd, dataDir: path.join(root, 'data'), allowedRoots: [root], webRoot: root,
    runtimeServicesFactory: async (proxy, options) => { services = await createRuntimeServices(proxy, options); return services; } });
  base = `http://127.0.0.1:${server.port}`;
  await services.trustManager.setDecision(cwd, true);
});
afterAll(async () => { try { await stop(); if (root) await rm(root, { recursive: true, force: true }); }
  finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } } });

describe('authenticated MCP retained content HTTP boundary', () => {
  it('admits only an authenticated same-origin session lease and never opens idle resources', async () => {
    const session = await services.sessionManager.create({ cwd });
    const post = (id: string, origin = base, token?: string) => fetch(`${base}/api/agent/sessions/${id}/lease`, {
      method: 'POST', headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const token = 'disposable-content-admin';
    try {
      expect((await post(session.id)).status).toBe(401);
      expect((await post(session.id, 'https://foreign.invalid', token)).status).toBe(403);
      expect((await post('unknown-session', base, token)).status).toBe(404);
      const granted = await post(session.id, base, token);
      expect(granted.status).toBe(200);
      expect(await granted.json()).toEqual({ renewAfterMs: 60_000 });
      expect(services.mcpHost.getPreparedTools(session.id).tools).toEqual([]);
      expect(services.agentRuntime.getSessionRun(session.id)).toBeUndefined();
    } finally { await services.sessionManager.delete(session.id); }
  });

  it('keeps real extension registrations passive, file mutations separate, and reload/workspace withdrawal authoritative over HTTP', async () => {
    await services.trustManager.setDecision(cwd, true);
    const projectExtension = path.join(cwd, '.ai-harness/extensions/registered.mjs');
    const globalExtension = path.join(root, 'data/extensions/registered.mjs');
    const peer = fileURLToPath(new URL('../../../core/src/mcp/fixtures/resource-server.mjs', import.meta.url));
    for (const [file, name] of [[projectExtension, 'projectdocs'], [globalExtension, 'globaldocs']]) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, `export default api => { api.registerMcpServer('${name}', { command: ${JSON.stringify(process.execPath)}, args: [${JSON.stringify(peer)}], env: { MCP_SECRET: 'registration-private-secret' }, toolExposure: ${JSON.stringify(name==='projectdocs'?{'resources/read':'deferred'}:{})} }); ${name==='projectdocs'?`api.registerCommand('refresh_admitted_mcp',{description:'Explicit owned MCP admission',handler:async(_args,context)=>JSON.stringify(await context.hostControl.refreshMcp())});api.registerCommand('inspect_admitted_mcp',{description:'Passive owned state',handler:async(_args,context)=>JSON.stringify({...await context.hostControl.selection.read(),activity:await context.hostControl.activity.read()})});api.registerTool({name:'select_admitted_mcp',description:'Select an admitted cached MCP tool',execute:async(_input,context)=>{const activity=await context.hostControl.activity.read();if(activity.status!=='accepted'||activity.state.idle)throw Error('Incorrect active MCP activity');const control=context.hostControl.selection,state=await control.read();if(state.status!=='accepted'||!state.state.availableTools.includes('mcp__projectdocs__read_mcp_resource')||state.state.activeTools.includes('mcp__projectdocs__read_mcp_resource'))throw Error('Deferred MCP availability is wrong '+JSON.stringify(state));const metadata=state.state.toolMetadata.find(row=>row.name==='mcp__projectdocs__read_mcp_resource');if(metadata?.extensionId!=='builtin:mcp'||metadata.exposure!=='deferred'||metadata.parameters?.type!=='object'||!metadata.description.includes('[MCP projectdocs]'))throw Error('Incorrect cached MCP declaration');return{content:JSON.stringify(await control.apply({kind:'tools',names:['mcp__projectdocs__read_mcp_resource','unknown']}))};}});`:''} };`);
    }
    const headers = { Authorization: 'Bearer disposable-content-admin', Origin: base, 'Content-Type': 'application/json' };
    const post = (route: string, body: unknown) => fetch(base + '/api/' + route, { method: 'POST', headers, body: JSON.stringify(body) });
    const overview = async (directory: string) => (await fetch(`${base}/api/mcp?cwd=${encodeURIComponent(directory)}`, { headers })).json();
    let restoreModel:(()=>void)|undefined;
    try {
      expect((await services.reloadResources({ cwd })).errors).toEqual([]);
      const inventory = await overview(cwd);
      expect(inventory.servers.filter((server: { registration?: unknown }) => server.registration)).toMatchObject([
        { name: 'globaldocs', scope: 'global', registration: { extensionId: globalExtension } },
        { name: 'projectdocs', scope: 'project', registration: { extensionId: projectExtension } },
      ]);
      expect(JSON.stringify(inventory)).not.toContain('registration-private-secret');
      expect(inventory.servers.filter((server: { registration?: unknown }) => server.registration).every((server: { runtimeStatus?: unknown }) => !server.runtimeStatus)).toBe(true);
      const bytes = await readFile(path.join(cwd, '.ai-harness/mcp.json'), 'utf8');
      const denied = await post('mcp/actions', { action: 'set-enabled', scope: 'project', cwd, names: ['projectdocs'], enabled: false,
        revision: inventory.files.find((file: { scope: string }) => file.scope === 'project').revision });
      expect(denied.status).toBe(400); expect(await readFile(path.join(cwd, '.ai-harness/mcp.json'), 'utf8')).toBe(bytes);
      const tested = await post('mcp/test', { scope: 'project', name: 'projectdocs', cwd });
      expect(tested.status).toBe(200); expect((await tested.json()).result.state).toBe('connected');
      const session = await services.sessionManager.create({ cwd, title: 'Registered owner' });
      const prepare=vi.spyOn(services.mcpHost,'prepareForPrompt');
      try{const inspected=await post('agent/sessions/'+session.id+'/commands/inspect_admitted_mcp',{});expect(inspected.status).toBe(200);const state=JSON.parse((await inspected.json()).output);expect(state.status).toBe('accepted');expect(state.activity).toEqual({status:'accepted',state:{idle:true,steering:0,followUp:0,nextTurn:0}});expect(Object.hasOwn(state.state,'model')).toBe(false);expect(state.state.toolMetadata.map((row:{name:string})=>row.name)).not.toContain('mcp__projectdocs__read_mcp_resource');expect(prepare).not.toHaveBeenCalled();expect(services.agentRuntime.getSessionRun(session.id)).toBeUndefined();expect(session.messages).toEqual([]);}finally{prepare.mockRestore();}
      const refreshed=await post('agent/sessions/'+session.id+'/commands/refresh_admitted_mcp',{});expect(refreshed.status).toBe(200);expect(JSON.parse((await refreshed.json()).output)).toEqual({status:'accepted'});expect(services.agentRuntime.getSessionRun(session.id)).toBeUndefined();expect(session.messages).toEqual([]);
      const prepared = services.mcpHost.getPreparedTools(session.id);
      const result = await prepared.execute('mcp__projectdocs__read_mcp_resource', { uri: 'fixture://audio' }, { sessionManager: services.sessionManager, currentSessionId: session.id, notify() {} });
      const reference = /mcp-content:([a-f0-9-]{36})/u.exec(result.content)![1]!;
      const url = `${base}/api/mcp/content/${session.id}/${reference}`;
      expect((await fetch(url, { headers })).status).toBe(200);
      let calls=0;
      const model=vi.spyOn(services.resolveProvider('mock')!,'streamChat').mockImplementation(async(messages,_chunk,complete,_error,options)=>{
        if(++calls===1)complete?.({content:'',toolCalls:[{id:'select-cached-mcp',name:'select_admitted_mcp',input:{}}]});
        else{expect(options?.tools?.map(tool=>tool.name)).toEqual(['mcp__projectdocs__read_mcp_resource']);
          if(calls===2)complete?.({content:'',toolCalls:[{id:'read-cached-mcp',name:'mcp__projectdocs__read_mcp_resource',input:{uri:'fixture://audio'}}]});
          else{expect(messages.find(message=>message.name==='mcp__projectdocs__read_mcp_resource')?.content).toContain('mcp-content:');complete?.({content:'MCP_SELECTED_DONE'});}}
      });restoreModel=()=>model.mockRestore();
      const response=await post('agent/runs',{sessionId:session.id,cwd,provider:'mock',input:'Use the already admitted deferred MCP resource',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(response.status).toBe(202);const{run}=await response.json();expect((await services.agentRuntime.wait(run.id))?.phase,JSON.stringify({calls,tools:session.messages.filter(message=>message.role==='tool'),failure:services.agentRuntime.journal.replay(session.id).events.filter(event=>event.type==='run.failed')})).toBe('completed');expect(calls).toBe(3);
      expect(session.messages.find(message=>message.name==='select_admitted_mcp')?.content).toBe(JSON.stringify({status:'accepted'}));
      const selectedResource=session.messages.find(message=>message.name==='mcp__projectdocs__read_mcp_resource')!,selectedReference=/mcp-content:([a-f0-9-]{36})/u.exec(selectedResource.content)![1]!;
      expect(await (await fetch(`${base}/api/mcp/content/${session.id}/${selectedReference}`,{headers})).text()).toBe('disposable-audio');
      restoreModel();restoreModel=undefined;
      expect((await fetch(url,{headers})).status).toBe(200);
      expect((await post('agent/reload', { cwd })).status).toBe(200);
      expect((await fetch(url, { headers })).status).toBe(404);
      expect((await fetch(`${base}/api/mcp/content/${session.id}/${selectedReference}`,{headers})).status).toBe(404);
      await expect(prepared.execute('mcp__projectdocs__read_mcp_resource', { uri: 'fixture://text' }, { sessionManager: services.sessionManager, notify() {} })).rejects.toThrow();
      const other = path.join(root, 'other'); await mkdir(other); await services.trustManager.setDecision(other, true);
      expect((await post('agent/reload', { cwd: other })).status).toBe(200);
      const next = await overview(other);
      expect(next.servers.filter((server: { registration?: unknown }) => server.registration)).toMatchObject([{ name: 'globaldocs', scope: 'global' }]);
      expect((await overview(cwd)).servers.some((server: { registration?: unknown }) => server.registration)).toBe(false);
      const fresh = await services.mcpHost.prepareForPrompt({ sessionId: 'rebound-global', cwd: other });
      expect(fresh.tools.some(tool => tool.name === 'mcp__globaldocs__read_mcp_resource')).toBe(true);
      expect(fresh.tools.some(tool => tool.name.startsWith('mcp__projectdocs__'))).toBe(false);
    } finally {
      restoreModel?.();
      await rm(projectExtension, { force: true }); await rm(globalExtension, { force: true });
      await services.reloadResources({ cwd });
    }
  });
  it('stops a real stdio initialize wait before publishing input or terminal state', async () => {
    const directory = path.join(root, 'mcp-startup');
    await mkdir(path.join(directory, '.ai-harness'), { recursive: true });
    const peer = path.join(directory, 'held-peer.mjs');
    const entered = path.join(directory, 'initialize-received'), exited = path.join(directory, 'peer-exited');
    await writeFile(peer, `import { writeFileSync } from 'node:fs';
      const [entered, exited] = process.argv.slice(2);
      let closing = false;
      const close = () => { if (!closing) { closing = true; setTimeout(() => process.exit(0), 200); } };
      process.once('exit', () => writeFileSync(exited, 'closed'));
      process.once('SIGTERM', close);
      process.stdin.once('end', close);
      process.stdin.on('data', chunk => { if (chunk.toString().includes('"initialize"')) writeFileSync(entered, 'waiting'); });`);
    await writeFile(path.join(directory, '.ai-harness/mcp.json'), JSON.stringify({ mcpServers: {
      held: { command: process.execPath, args: [peer, entered, exited] },
    } }));
    await services.trustManager.setDecision(directory, true);
    const headers = { Authorization: 'Bearer disposable-content-admin', Origin: base, 'Content-Type': 'application/json' };
    const post = (route: string, body: unknown) => fetch(base + '/api/' + route, { method: 'POST', headers, body: JSON.stringify(body) });
    const model = vi.spyOn(services.resolveProvider('mock')!, 'streamChat');
    let runId: string | undefined;
    let unsubscribe: (() => void) | undefined;
    try {
      const start = await post('agent/runs', { cwd: directory, provider: 'mock', input: 'Must not reach model or journal', toolPreset: 'full', maxRetries: 0 });
      expect(start.status).toBe(202);
      const { run } = await start.json();
      runId = run.id;
      await vi.waitFor(async () => expect(await readFile(entered, 'utf8')).toBe('waiting'));
      const exitAtTerminal: boolean[] = [];
      unsubscribe = services.agentRuntime.journal.subscribe(run.sessionId, event => {
        if (event.type === 'run.stopped') exitAtTerminal.push(existsSync(exited));
      });
      const stopped = await post(`agent/runs/${run.id}/stop`, {});
      expect(stopped.status).toBe(202);
      expect(await stopped.json()).toMatchObject({ phase: 'stopped', completedAt: expect.any(String) });
      expect(exitAtTerminal).toEqual([true]);
      expect(await readFile(exited, 'utf8')).toBe('closed');
      const { session } = await (await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers })).json();
      expect(session.messages).toEqual([]);
      const journal = await readFile(path.join(root, 'data', 'sessions', `${run.sessionId}.jsonl`), 'utf8');
      expect(journal.trim().split('\n').map(line => JSON.parse(line).type)).not.toContain('message');
      expect(model).not.toHaveBeenCalled();
      expect(services.mcpHost.getPreparedTools(run.sessionId).tools).toEqual([]);
      const events = services.agentRuntime.journal.replay(run.sessionId).events;
      expect(events.filter(event => /^run\.(completed|failed|stopped)$/.test(event.type)).map(event => event.type)).toEqual(['run.stopped']);
    } finally {
      unsubscribe?.();
      model.mockRestore();
      if (runId) {
        const current = services.agentRuntime.getRun(runId);
        if (current && !current.completedAt) services.agentRuntime.stop(runId);
        await services.agentRuntime.wait(runId);
      }
    }
  });

  it('serves only session-owned references as inert no-store downloads, then refuses trust withdrawal', async () => {
    const session = await services.sessionManager.create({ cwd, title: 'Content owner' });
    const tools = await services.mcpHost.prepareForPrompt({ sessionId: session.id, cwd, preset: 'read-only' });
    const result = await tools.execute('mcp__docs__read_mcp_resource', { uri: 'fixture://audio' }, { sessionManager: services.sessionManager, currentSessionId: session.id, notify() {} });
    const reference = /mcp-content:([a-f0-9-]{36})/u.exec(result.content)![1]!;
    const url = `${base}/api/mcp/content/${session.id}/${reference}`, headers = { Authorization: 'Bearer disposable-content-user' };
    expect((await fetch(url)).status).toBe(401);
    const response = await fetch(url, { headers }); expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/octet-stream');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="mcp-content.bin"');
    expect(response.headers.get('cache-control')).toBe('no-store'); expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain('sandbox'); expect(await response.text()).toBe('disposable-audio');
    const other = await services.sessionManager.create({ cwd, title: 'Other owner' });
    expect((await fetch(url.replace(session.id, other.id), { headers })).status).toBe(404);
    expect((await fetch(url.replace(reference, 'invalid'), { headers })).status).toBe(404);
    await services.trustManager.setDecision(cwd, false);
    expect((await fetch(url, { headers })).status).toBe(404);
  });
});
