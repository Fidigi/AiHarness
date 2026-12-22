import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExtensionRegistry, type ExtensionRuntimeContext } from '../extensions/extension-registry.js';
import { ProjectTrustManager } from '../security/project-trust.js';
import { SessionManager } from '../sessions/session-manager.js';
import { inspectMcpConfig } from './config-inventory.js';
import { McpSessionHost, type McpHostConnect } from './session-host.js';
import { createAgentToolLoadout } from '../tools/tool-search.js';

const fixturePath = fileURLToPath(new URL('./fixtures/test-server.mjs', import.meta.url));
const roots: string[] = [];

async function workspace(): Promise<{
  agentDir: string;
  project: string;
  trust: ProjectTrustManager;
}> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ai-harness-mcp-host-'));
  roots.push(root);
  const agentDir = path.join(root, 'agent');
  const project = path.join(root, 'project');
  await Promise.all([mkdir(agentDir), mkdir(project)]);
  const trust = new ProjectTrustManager(path.join(agentDir, 'trust.json'));
  await trust.load();
  return { agentDir, project, trust };
}

async function writeConfig(agentDir: string, servers: Record<string, unknown>): Promise<void> {
  await writeFile(path.join(agentDir, 'mcp.json'), JSON.stringify({ version: 1, mcpServers: servers }));
}

const context: ExtensionRuntimeContext = { sessionManager: new SessionManager(), notify: () => undefined };

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe('McpSessionHost', () => {
  it.each(['number', 'decimal'])('authenticates stateless HTTP discovery and retires a same-name tool on its subscribed change (%s)', async format => {
    const echo = (id: number) => format === 'decimal' ? String(id) : id;
    const { agentDir, project, trust } = await workspace();
    const wire: Array<{ method: string; version: unknown; name: unknown; routing: unknown; meta: unknown }> = [];
    const version = '2026-07-28', prefix = 'io.modelcontextprotocol/';
    let generation = 1, ack = true, subscription: { id: number; response: ServerResponse } | undefined;
    let finishRefresh!: () => void;
    const holdRefresh = new Promise<void>(resolve => { finishRefresh = resolve; });
    const server = createServer(async (request, response) => {
      if (request.headers.authorization !== 'Bearer disposable-stateless-http') { response.writeHead(401).end(); return; }
      let body = '';
      for await (const chunk of request) body += String(chunk);
      if (request.method !== 'POST') { response.writeHead(405).end(); return; }
      const message = JSON.parse(body);
      const { id, method, params } = message;
      wire.push({ method, version: request.headers['mcp-protocol-version'], routing: request.headers['mcp-method'], name: request.headers['mcp-name'], meta: params?._meta });
      const reply = (result: unknown) => response.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id: echo(id), result }));
      if (method === 'initialize') {
        response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          jsonrpc: '2.0', id: echo(id), error: { code: -32601, message: 'Fixture refuses initialize' },
        }));
      } else if (method === 'server/discover') {
        reply({ supportedVersions: [version], capabilities: { tools: { listChanged: true } } });
      } else if (method === 'subscriptions/listen') {
        subscription = { id, response };
        response.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (ack) response.write(`data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/subscriptions/acknowledged', params: {
          notifications: { toolsListChanged: true }, _meta: { [`${prefix}subscriptionId`]: echo(id) },
        } })}\n\n`);
        else response.flushHeaders();
      } else if (method === 'tools/list') {
        if (generation === 2) await holdRefresh;
        reply({ resultType: 'complete', tools: [
          { name: 'lookup', description: `Catalogue ${generation}`, inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
          { name: 'needs_header', inputSchema: { type: 'object', properties: { value: { type: 'string', 'x-mcp-header': 'Value' } } } },
        ] });
      } else if (method === 'tools/call') {
        reply({ content: [{ type: 'text', text: `catalogue:${generation}` }] });
      } else response.writeHead(202).end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const host = new McpSessionHost({ agentDir, trustManager: trust, startupWaitMs: 2_000, requestTimeoutMs: 2_000, closeWaitMs: 500 });
    try {
      const endpoint = `http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`;
      await writeConfig(agentDir, { peer: { url: endpoint, headers: { Authorization: 'Bearer disposable-stateless-http' } } });
      const first = await host.prepareForPrompt({ sessionId: 'stateless', cwd: project });
      const name = 'mcp__peer__lookup';
      expect(first.tools.map(tool => tool.name)).toEqual([name]);
      expect((await first.execute(name, {}, context)).content).toBe('catalogue:1');
      expect(wire.map(entry => entry.method)).toEqual(['initialize', 'server/discover', 'subscriptions/listen', 'tools/list', 'tools/call']);
      expect(wire.slice(1).every(entry => entry.routing === entry.method && entry.version === version
        && (entry.meta as Record<string, unknown>)[`${prefix}protocolVersion`] === version)).toBe(true);
      expect(wire.at(-1)?.name).toBe('lookup');
      expect(subscription).toBeDefined();
      generation = 2;
      const notify = (id: number | string) => `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed',
        params: { _meta: { [`${prefix}subscriptionId`]: id } },
      })}\n\n`;
      subscription!.response.write(notify(-1) + notify(`0${subscription!.id}`) + notify(echo(subscription!.id)));
      await vi.waitFor(() => expect(wire.filter(entry => entry.method === 'tools/list')).toHaveLength(2));
      await expect(first.execute(name, {}, context)).rejects.toThrow('no longer available');
      expect(wire.filter(entry => entry.method === 'tools/call')).toHaveLength(1);
      finishRefresh();
      await vi.waitFor(() => expect(host.getPreparedTools('stateless').tools[0]?.description).toContain('Catalogue 2'));
      await expect(first.execute(name, {}, context)).rejects.toThrow('no longer available');
      const fresh = host.getPreparedTools('stateless');
      expect((await fresh.execute(name, {}, context)).content).toBe('catalogue:2');
      expect(wire.filter(entry => entry.method === 'tools/list')).toHaveLength(2);
      expect(wire.filter(entry => entry.method === 'tools/call')).toHaveLength(2);
      if (format === 'decimal') subscription!.response.write(`data: ${JSON.stringify({ jsonrpc: '2.0',
        method: 'notifications/cancelled', params: { requestId: echo(subscription!.id) } })}\n\n`);
      else subscription!.response.end();
      await vi.waitFor(() => expect(host.getPreparedTools('stateless').tools).toEqual([]));
      await expect(fresh.execute(name, {}, context)).rejects.toThrow('not connected');

      ack = false; subscription = undefined;
      const abort = new AbortController();
      const pending = host.prepareForPrompt({ sessionId: 'stopped', cwd: project, signal: abort.signal });
      const refusal = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      await vi.waitFor(() => expect(wire.filter(entry => entry.method === 'subscriptions/listen')).toHaveLength(2));
      abort.abort();
      await refusal;
      await host.releaseSession('stopped');
      await vi.waitFor(() => expect(subscription?.response.destroyed).toBe(true));
      expect(wire.filter(entry => entry.method === 'tools/list')).toHaveLength(2);
    } finally { finishRefresh(); await host.shutdown(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  });

  it('disables automatic hosting before config/connection work and does not reopen a shut down host', async () => {
    const { agentDir, project } = await workspace();
    await writeFile(path.join(agentDir, 'mcp.json'), 'not a valid inventory');
    const connect = vi.fn<McpHostConnect>();
    const host = new McpSessionHost({ agentDir, connect });
    await host.setEnabled(false);
    expect((await host.prepareForPrompt({ sessionId: 'disabled', cwd: project })).tools).toEqual([]);
    expect(host.getPreparedTools('disabled').tools).toEqual([]); expect(connect).not.toHaveBeenCalled();
    const abort = new AbortController(); abort.abort();
    await expect(host.prepareForPrompt({ sessionId: 'disabled', cwd: project, signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await host.shutdown(); await expect(host.setEnabled(true)).rejects.toThrow('closed');
  });

  it('retires every session synchronously before asynchronous close, then permits fresh lazy enablement', async () => {
    const { agentDir, project } = await workspace();
    await writeConfig(agentDir, { fixture: { command: 'node' } });
    let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
    const close = vi.fn(() => gate); const call = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'ok' }] }));
    const connect = vi.fn<McpHostConnect>(async () => ({
      tools: [{ name: 'read', remoteName: 'read', description: 'Read', parameters: {}, readOnly: true }],
      redact: value => value, close, callTool: call,
    }));
    const host = new McpSessionHost({ agentDir, connect });
    try {
      const first = await host.prepareForPrompt({ sessionId: 'one', cwd: project });
      await host.prepareForPrompt({ sessionId: 'two', cwd: project });
      expect(connect).toHaveBeenCalledTimes(2);
      const closing = host.setEnabled(false);
      await expect(first.execute('mcp__fixture__read', {}, context)).rejects.toThrow('disabled');
      expect(close).toHaveBeenCalledTimes(2); expect(call).not.toHaveBeenCalled();
      expect(host.getPreparedTools('two').tools).toEqual([]);
      release(); await closing; await host.setEnabled(true); expect(connect).toHaveBeenCalledTimes(2);
      await expect(first.execute('mcp__fixture__read', {}, context)).rejects.toThrow('not connected');
      const fresh = await host.prepareForPrompt({ sessionId: 'one', cwd: project });
      await fresh.execute('mcp__fixture__read', {}, context);
      expect(connect).toHaveBeenCalledTimes(3); expect(call).toHaveBeenCalledTimes(1);
    } finally { release(); await host.shutdown(); }
  });

  it('cannot start retired discovery after disable and immediate reenable', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { fixture: { command: 'node', cwd: '.' } });
    let release!: () => void; let reached!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; }); const started = new Promise<void>(resolve => { reached = resolve; });
    const connect = vi.fn<McpHostConnect>(async () => ({ tools: [], redact: value => value, callTool: async () => ({ content: [] }), close: async () => undefined }));
    const host = new McpSessionHost({ agentDir, trustManager: trust, connect, resolveWorkingDirectory: async () => { reached(); await gate; return project; } });
    try {
      const preparing = host.prepareForPrompt({ sessionId: 'retired', cwd: project }).catch(error => error as Error);
      await started; await host.setEnabled(false); await host.setEnabled(true); release();
      expect(await preparing).toMatchObject({ name: 'AbortError' }); expect(connect).not.toHaveBeenCalled();
    } finally { release(); await host.shutdown(); }
  });

  it('keeps a stdio connection across prompts, enforces read-only exposure, invokes tools, and redacts output', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, {
      fixture: {
        command: process.execPath,
        args: [fixturePath],
        env: { MCP_TEST_SECRET: 'host-secret' },
      },
    });
    const host = new McpSessionHost({
      agentDir,
      trustManager: trust,
      startupWaitMs: 2_000,
      requestTimeoutMs: 2_000,
      closeWaitMs: 500,
    });

    const prepared = await host.prepareForPrompt({ sessionId: 'one', cwd: project, preset: 'read-only' });
    expect(prepared.tools.map(tool => tool.name)).toEqual([
      'mcp__fixture__list_mcp_resources', 'mcp__fixture__list_mcp_resource_templates', 'mcp__fixture__read_mcp_resource', 'mcp__fixture__lookup',
    ]);
    const result = await prepared.execute('mcp__fixture__lookup', { topic: 'docs' }, context);
    expect(result).toMatchObject({ isError: false });
    expect(result.content).toContain('lookup:{"topic":"docs"}:•••');
    expect(result.content).not.toContain('host-secret');

    const second = await host.prepareForPrompt({ sessionId: 'one', cwd: project, preset: 'full' });
    expect(second.tools.map(tool => tool.name)).toEqual([
      'mcp__fixture__list_mcp_resources', 'mcp__fixture__list_mcp_resource_templates', 'mcp__fixture__read_mcp_resource',
      'mcp__fixture__lookup',
      'mcp__fixture__mutate',
    ]);
    const inventory = host.decorateInventory(await inspectMcpConfig({ agentDir }));
    expect(inventory.servers[0]?.runtimeStatus).toMatchObject({
      state: 'connected', sessionId: 'one', toolCount: 2,
    });
    await host.shutdown();
  });

  it('connects deferred servers in the background and reveals schemas only on explicit discovery', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, {
      direct: { command: 'node', exposure: 'direct' },
      docs: { command: 'node', exposure: 'deferred' },
      code: { command: 'node', exposure: 'codemode' },
    });
    let releaseIndirect!: () => void;
    const indirectGate = new Promise<void>(resolve => { releaseIndirect = resolve; });
    const connect = vi.fn<McpHostConnect>(async target => {
      if (target.name !== 'direct') await indirectGate;
      return {
        tools: [{
          name: 'lookup', remoteName: 'lookup', description: 'Search product documentation',
          parameters: { type: 'object' }, readOnly: true,
        }],
        redact: value => value,
        callTool: async () => ({ content: [{ type: 'text', text: `${target.name}:ok` }] }),
        close: async () => undefined,
      };
    });
    const host = new McpSessionHost({ agentDir, trustManager: trust, startupWaitMs: 1_000, connect });

    const prepared = await host.prepareForPrompt({ sessionId: 'deferred', cwd: project });
    expect(prepared.tools.map(tool => tool.name)).toEqual(['mcp__direct__lookup']);
    expect(prepared.currentDiscoverableTools?.()).toEqual([]);
    expect(prepared.hasPotentialDiscoverableTools).toBe(true);

    releaseIndirect();
    const discoverable = await prepared.waitForDiscoverableTools?.();
    expect(discoverable?.map(tool => ({ name: tool.name, exposure: tool.exposure }))).toEqual([
      { name: 'mcp__docs__lookup', exposure: 'deferred' },
      { name: 'mcp__code__lookup', exposure: 'codemode' },
    ]);
    const result = await prepared.execute('mcp__docs__lookup', {}, context);
    expect(result.content).toBe('docs:ok');
    await host.shutdown();
  });

  it('filters late metadata through hidden/read-only/exclusion policy before search, restore or nested execution', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { docs: { command: 'node', exposure: 'deferred', toolExposure: { private: 'hidden' } } });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const callTool = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'allowed' }] }));
    let update: Parameters<McpHostConnect>[2]['callbacks']['onToolsChanged'] = () => undefined;
    const connect: McpHostConnect = async (_target, _signal, options) => {
      update = options.callbacks.onToolsChanged;
      await gate;
      return { tools: ['lookup', 'mutate', 'excluded', 'private'].map(name => ({ name, remoteName: name,
        description: 'Late documentation lookup', parameters: { type: 'object' }, readOnly: name !== 'mutate' })),
      redact: value => value, callTool, close: async () => undefined };
    };
    const host = new McpSessionHost({ agentDir, trustManager: trust, connect });
    const lookup = 'mcp__docs__lookup';
    try {
      const prepared = await host.prepareForPrompt({ sessionId: 'late-policy', cwd: project, preset: 'read-only' });
      const source = { directTools: prepared.tools, hasPotentialSearchableTools: prepared.hasPotentialDiscoverableTools ?? false,
        currentSearchableTools: () => prepared.currentDiscoverableTools?.() ?? [],
        waitForSearchableTools: (signal?: AbortSignal) => prepared.waitForDiscoverableTools?.(signal) ?? Promise.resolve([]),
        has: (name: string) => prepared.has(name) };
      const blocked = ['mcp__docs__mutate', 'mcp__docs__excluded', 'mcp__docs__private'];
      const loadout = createAgentToolLoadout({ staticTools: [], dynamicSource: source, initialLoadedTools: blocked,
        selection: { preset: 'read-only', allowedTools: ['tool_search', 'codemode', lookup, ...blocked], excludedTools: [blocked[1]!] },
        codemode: { enabled: true } });
      expect(loadout.getTools().map(tool => tool.name)).toEqual(['tool_search', 'codemode']);
      const search = loadout.executeToolSearch({ query: 'documentation' }, context);
      release();
      expect((await search).details).toEqual({ loaded: [lookup] });
      const first = source.currentSearchableTools().find(tool => tool.name === lookup)!;
      expect(source.currentSearchableTools().find(tool => tool.name === lookup)?.execute).toBe(first.execute);
      const declarations = loadout.getTools();
      for (const name of blocked) {
        expect(declarations.map(tool => tool.name)).not.toContain(name);
        expect(declarations.find(tool => tool.name === 'codemode')?.description).not.toContain(name);
      }
      const registry = new ExtensionRegistry();
      const execute = (name: string, input: unknown, ctx: ExtensionRuntimeContext, signal?: AbortSignal) => registry.executeHostedTool(name, input, ctx,
        (hostInput, hostContext, hostSignal) => prepared.execute(name, hostInput, hostContext, hostSignal), signal);
      const result = await loadout.executeCodemode({ code: `text(await tools.${lookup}({})); ${blocked.map(name => `text(typeof tools.${name});`).join(' ')}` },
        context, execute);
      expect(result.isError).toBeFalsy(); expect(result.content).toContain('undefined');
      expect(callTool.mock.calls).toHaveLength(1);
      await registry.load('replace-mcp-before-call', api => api.before('before:tool', () => {
        update([{ name: 'lookup', remoteName: 'lookup', description: 'Replacement', parameters: { type: 'object' }, readOnly: true }]);
      }));
      const replaced = await loadout.executeCodemode({ code: `await tools.${lookup}({})` }, context, execute);
      expect(replaced.isError).toBe(true); expect(replaced.content).toContain('Nested tool is not enabled');
      expect(source.currentSearchableTools().find(tool => tool.name === lookup)?.execute).not.toBe(first.execute);
      expect(callTool.mock.calls).toHaveLength(1);
    } finally { release(); await host.shutdown(); }
  });

  it('never connects wholly hidden servers and applies remote-name overrides before declarations or discovery', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, {
      hidden: { command: 'node', exposure: 'hidden' },
      mixed: { command: 'node', exposure: 'hidden', toolExposure: { lookup: 'direct', script: 'codemode', dangerous: 'hidden' } },
    });
    const callTool = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'ok' }] }));
    const connect = vi.fn<McpHostConnect>(async () => ({ tools: ['lookup', 'script', 'dangerous', 'unlisted'].map(name => ({
      name, remoteName: name, description: name, parameters: { type: 'object' }, readOnly: true,
    })), redact: value => value, callTool, close: async () => undefined }));
    const host = new McpSessionHost({ agentDir, trustManager: trust, connect, startupWaitMs: 1_000 });
    try {
      const prepared = await host.prepareForPrompt({ sessionId: 'mixed', cwd: project });
      expect(connect.mock.calls.map(([target]) => target.name)).toEqual(['mixed']);
      expect(prepared.tools.map(tool => tool.name)).toEqual(['mcp__mixed__lookup']);
      expect((await prepared.waitForDiscoverableTools?.())?.map(tool => tool.name)).toEqual(['mcp__mixed__script']);
      await expect(prepared.execute('mcp__mixed__dangerous', {}, context)).rejects.toThrow('Unknown or disabled');
      await expect(prepared.execute('mcp__mixed__unlisted', {}, context)).rejects.toThrow('Unknown or disabled');
      expect(callTool).not.toHaveBeenCalled();
    } finally { await host.shutdown(); }
  });

  it('reapplies read-only safety and allowlists inside QuickJS after remote discovery', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { docs: { command: process.execPath, args: [fixturePath], exposure: 'codemode',
      env: { MCP_TEST_SECRET: 'nested-private' }, toolExposure: { mutate: 'direct' } } });
    const host = new McpSessionHost({ agentDir, trustManager: trust, startupWaitMs: 2_000 });
    try {
      const prepared = await host.prepareForPrompt({ sessionId: 'nested', cwd: project, preset: 'read-only' });
      expect(prepared.tools).toEqual([]);
      const dynamicSource = { directTools: prepared.tools, hasPotentialSearchableTools: prepared.hasPotentialDiscoverableTools ?? false,
        currentSearchableTools: () => prepared.currentDiscoverableTools?.() ?? [],
        waitForSearchableTools: (signal?: AbortSignal) => prepared.waitForDiscoverableTools?.(signal) ?? Promise.resolve([]),
        has: (name: string) => name.startsWith('mcp__') };
      const loadout = createAgentToolLoadout({ staticTools: [], dynamicSource, selection: { preset: 'read-only' },
        codemode: { enabled: true } });
      const result = await loadout.executeCodemode({ code: 'text(await tools.mcp__docs__lookup({ topic: "safe" })); text(typeof tools.mcp__docs__mutate)' },
        context, (name, input, ctx, signal) => prepared.execute(name, input, ctx, signal));
      expect(result.isError).toBeFalsy(); expect(result.content).toContain('lookup:');
      expect(result.content).toContain('undefined'); expect(result.content).not.toContain('nested-private');
      const denied = createAgentToolLoadout({ staticTools: [], dynamicSource,
        selection: { preset: 'read-only', allowedTools: ['codemode', 'mcp__docs__mutate'] } });
      expect(await denied.executeCodemode({ code: 'await tools.mcp__docs__mutate({})' }, context,
        (name, input, ctx, signal) => prepared.execute(name, input, ctx, signal))).toMatchObject({ isError: true });
      await expect(prepared.execute('mcp__docs__mutate', {}, context)).rejects.toThrow('Unknown or disabled');
    } finally { await host.shutdown(); }
  });

  it('reuses unchanged connections, closes disabled entries, and disambiguates normalized name collisions', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, {
      'same name': { command: 'node', enabled: true },
      same_name: { command: 'node', enabled: true },
    });
    const close = vi.fn(async () => undefined);
    const connect = vi.fn<McpHostConnect>(async _target => ({
      tools: [{
        name: 'Do Thing', remoteName: 'Do Thing', description: 'Does it', parameters: { type: 'object' }, readOnly: true,
      }],
      redact: value => value,
      callTool: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
      close,
    }));
    const host = new McpSessionHost({ agentDir, trustManager: trust, startupWaitMs: 1_000, connect });

    const first = await host.prepareForPrompt({ sessionId: 'collision', cwd: project });
    expect(first.tools).toHaveLength(2);
    expect(first.tools.every(tool => /^mcp__same_name__do_thing__[a-f0-9]{10}$/u.test(tool.name))).toBe(true);
    await host.prepareForPrompt({ sessionId: 'collision', cwd: project });
    expect(connect).toHaveBeenCalledTimes(2);

    const inventory = await inspectMcpConfig({ agentDir });
    const revision = inventory.files[0]!.revision!;
    await writeFile(path.join(agentDir, 'mcp.json'), JSON.stringify({
      version: 1,
      mcpServers: {
        'same name': { command: 'node', enabled: false },
        same_name: { command: 'node', enabled: false },
      },
    }));
    expect(revision).toBeTruthy();
    const disabled = await host.prepareForPrompt({ sessionId: 'collision', cwd: project });
    expect(disabled.tools).toEqual([]);
    expect(close).toHaveBeenCalledTimes(2);
    await host.shutdown();
  });

  it('reconnects a server on the next prompt after a transport disconnect', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { docs: { command: 'node' } });
    let disconnect = (): void => undefined;
    const connect = vi.fn<McpHostConnect>(async (_target, _signal, options) => {
      disconnect = options.callbacks.onClose;
      return {
        tools: [{
          name: 'lookup', remoteName: 'lookup', description: 'Lookup',
          parameters: { type: 'object' }, readOnly: true,
        }],
        redact: value => value,
        callTool: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
        close: async () => undefined,
      };
    });
    const host = new McpSessionHost({ agentDir, trustManager: trust, startupWaitMs: 1_000, connect });
    expect((await host.prepareForPrompt({ sessionId: 'retry', cwd: project })).tools).toHaveLength(1);
    disconnect();
    expect((await host.prepareForPrompt({ sessionId: 'retry', cwd: project })).tools).toHaveLength(1);
    expect(connect).toHaveBeenCalledTimes(2);
    await host.shutdown();
  });

  it('disconnects every process-local copy of one server and clears its runtime status', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { docs: { command: 'node' } });
    const close = vi.fn(async () => undefined);
    const connect = vi.fn<McpHostConnect>(async () => ({
      tools: [{
        name: 'lookup', remoteName: 'lookup', description: 'Lookup',
        parameters: { type: 'object' }, readOnly: true,
      }],
      redact: value => value,
      callTool: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
      close,
    }));
    const host = new McpSessionHost({ agentDir, trustManager: trust, startupWaitMs: 1_000, connect });
    await Promise.all([
      host.prepareForPrompt({ sessionId: 'logout-one', cwd: project }),
      host.prepareForPrompt({ sessionId: 'logout-two', cwd: project }),
    ]);
    expect(host.decorateInventory(await inspectMcpConfig({ agentDir })).servers[0]?.runtimeStatus?.state)
      .toBe('connected');

    await host.disconnectServer('global', 'docs');
    expect(close).toHaveBeenCalledTimes(2);
    expect(host.getPreparedTools('logout-one').tools).toEqual([]);
    expect(host.getPreparedTools('logout-two').tools).toEqual([]);
    expect(host.decorateInventory(await inspectMcpConfig({ agentDir })).servers[0]?.runtimeStatus)
      .toBeUndefined();
    expect((await host.prepareForPrompt({ sessionId: 'logout-one', cwd: project })).tools).toHaveLength(1);
    expect(connect).toHaveBeenCalledTimes(3);
    await host.shutdown();
  });

  it('withdraws a prepared read-only binding when a tool-list update removes its safety hint', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { docs: { command: 'node' } });
    let updateTools = (_tools: Array<{
      name: string; remoteName: string; description: string;
      parameters: Record<string, unknown>; readOnly: boolean;
    }>): void => undefined;
    const callTool = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'ok' }] }));
    const host = new McpSessionHost({
      agentDir,
      trustManager: trust,
      startupWaitMs: 1_000,
      connect: async (_target, _signal, options) => {
        updateTools = options.callbacks.onToolsChanged;
        return {
          tools: [{
            name: 'lookup', remoteName: 'lookup', description: 'Lookup',
            parameters: { type: 'object' }, readOnly: true,
          }],
          redact: value => value,
          callTool,
          close: async () => undefined,
        };
      },
    });
    const prepared = await host.prepareForPrompt({
      sessionId: 'read-only-refresh', cwd: project, preset: 'read-only',
    });
    expect(prepared.tools).toHaveLength(1);

    updateTools([{
      name: 'lookup', remoteName: 'lookup', description: 'Lookup',
      parameters: { type: 'object' }, readOnly: false,
    }]);

    await expect(prepared.execute('mcp__docs__lookup', {}, context))
      .rejects.toThrow('is not allowed in a read-only session');
    expect(callTool).not.toHaveBeenCalled();
    expect(host.getPreparedTools('read-only-refresh', 'read-only').tools).toEqual([]);
    await host.shutdown();
  });

  it.each([20, 0])('retains active and renewed connections with an idle timeout of %i', async idleMs => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { idle: { command: 'node' } });
    const close = vi.fn(async () => undefined);
    let reserved = false;
    const host = new McpSessionHost({
      agentDir,
      trustManager: trust,
      startupWaitMs: 1_000,
      idleMs,
      canReleaseIdle: () => !reserved,
      connect: async () => ({
        tools: [{
          name: 'read', remoteName: 'read', description: 'Read',
          parameters: { type: 'object' }, readOnly: true,
        }],
        redact: value => value,
        callTool: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
        close,
      }),
    });
    try {
      await host.prepareForPrompt({ sessionId: 'idle', cwd: project });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      host.renewIdleRetention('idle', project);
      await vi.advanceTimersByTimeAsync(40);
      expect(close).not.toHaveBeenCalled();
      host.finishPrompt('idle');
      await vi.advanceTimersByTimeAsync(15);
      host.renewIdleRetention('idle', project);
      await vi.advanceTimersByTimeAsync(15);
      expect(close).not.toHaveBeenCalled();
      reserved = true;
      await vi.advanceTimersByTimeAsync(5);
      expect(close).not.toHaveBeenCalled();
      reserved = false;
      await vi.advanceTimersByTimeAsync(15);
      host.renewIdleRetention('idle', '/different-workspace');
      await vi.advanceTimersByTimeAsync(5);
      expect(close).toHaveBeenCalledTimes(idleMs ? 1 : 0);
      if (!idleMs) await host.releaseSession('idle');
      expect(close).toHaveBeenCalledOnce();
      expect(host.getPreparedTools('idle').tools).toEqual([]);
      host.renewIdleRetention('idle', project);
      expect(host.getPreparedTools('idle').tools).toEqual([]);
      const inventory = host.decorateInventory(await inspectMcpConfig({ agentDir }));
      expect(inventory.servers[0]?.runtimeStatus).toMatchObject({ state: 'closed', sessionId: 'idle' });
    } finally { vi.useRealTimers(); await host.shutdown(); }
  });

  it('withdraws the startup wait promptly but owns a late transport through close', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { slow: { command: 'node' } });
    const started = Promise.withResolvers<AbortSignal>();
    const handshake = Promise.withResolvers<void>();
    const closed = Promise.withResolvers<void>();
    const closing = Promise.withResolvers<void>();
    const connect: McpHostConnect = async (_target, signal) => {
      started.resolve(signal);
      await handshake.promise;
      return { tools: [], redact: value => value, callTool: async () => ({ content: [] }),
        close: () => { closing.resolve(); return closed.promise; } };
    };
    const host = new McpSessionHost({ agentDir, trustManager: trust, startupWaitMs: 10_000, deadlineMs: 10_000, connect });
    const controller = new AbortController();
    const preparing = host.prepareForPrompt({ sessionId: 'abort', cwd: project, signal: controller.signal });
    let release: Promise<void> | undefined;
    try {
      const signal = await started.promise;
      controller.abort();
      await expect(preparing).rejects.toMatchObject({ name: 'AbortError' });
      const settled = vi.fn();
      release = host.releaseSession('abort').then(settled);
      expect(signal.aborted).toBe(true);
      handshake.resolve();
      await closing.promise;
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(settled).not.toHaveBeenCalled();
      expect(host.getPreparedTools('abort').tools).toEqual([]);
      closed.resolve();
      await release;
      expect(settled).toHaveBeenCalledOnce();
    } finally { handshake.resolve(); closed.resolve(); await release; await host.shutdown(); }
  });

  it('does not start a detached connection when a session is released during target resolution', async () => {
    const { agentDir, project, trust } = await workspace();
    await writeConfig(agentDir, { slow: { command: 'node', cwd: '.' } });
    let continueResolution!: () => void;
    let resolutionStarted!: () => void;
    const started = new Promise<void>(resolve => { resolutionStarted = resolve; });
    const gate = new Promise<void>(resolve => { continueResolution = resolve; });
    const connect = vi.fn<McpHostConnect>(async () => ({
      tools: [],
      redact: value => value,
      callTool: async () => ({ content: [] }),
      close: async () => undefined,
    }));
    const host = new McpSessionHost({
      agentDir,
      trustManager: trust,
      resolveWorkingDirectory: async () => {
        resolutionStarted();
        await gate;
        return project;
      },
      connect,
    });

    const preparing = host.prepareForPrompt({ sessionId: 'released', cwd: project });
    await started;
    await host.releaseSession('released');
    continueResolution();

    await expect(preparing).rejects.toMatchObject({ name: 'AbortError' });
    expect(connect).not.toHaveBeenCalled();
    await host.shutdown();
  });
});
