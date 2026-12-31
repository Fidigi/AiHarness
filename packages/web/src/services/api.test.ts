import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import { compactSession } from './compaction-queue';
import { deleteSession } from './session-deletion';
import { getFileManagerAvailability, openWorkspaceInFileManager } from './workspace-file-manager';
import { getFileContent } from './workspace-file-content';
import {
  appendSessionMessage,
  autoNameSession,
  checkPluginUpdates,
  cloneSession,
  createSubagentProfile,
  createSession,
  forkSession,
  getAgentRun,
  getAppUpdateStatus,
  getEffectiveConfiguration,
  getMcpConfig,
  getModelCatalog,
  getPluginCatalog,
  getProviders,
  getSession,
  getSessionMessages,
  getSessionTree,
  getSkillCatalog,
  getSubagentConfiguration,
  healthCheck,
  listSubagentRuns,
  listRunningAgentRuns,
  listSessions,
  mutatePlugin,
  reloadPluginResources,
  searchSessions,
  setAuthToken,
  setProviderApiKey,
  setPluginsEnabled,
  stopSubagentRun,
  streamAgentEvents,
  updateEnabledModels,
  updateEnabledSkills,
  updateSubagentSettings,
  updateSubagentProfile,
  acknowledgeSubagentRun,
  boundedSseRecords,
  uploadFiles,
} from './api';
import {
  cancelMcpOAuthFlow,
  getMcpOAuthStatuses,
  importMcpConfigServer,
  logoutMcpOAuth,
  previewMcpImport,
  removeMcpConfigServer,
  replaceMcpConfigServer,
  restoreMcpConfigServer,
  setMcpConfigEnabled,
  setMcpConfigExposure,
  startMcpOAuth,
  pasteMcpOAuthRedirect,
  readMcpOAuthFlow,
} from './mcp-api';

import { listSideChats, createSideChat } from './side-chat';
import { navigateSessionHistory } from './history-edit';
import { answerExtensionOAuth, enrollExtensionOAuth, getExtensionOAuthChoices } from './extension-oauth';

function sseResponse(chunks: string[], ok = true): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: ok ? 200 : 500 });
}

describe('Web API service', () => {
  afterEach(() => {
    setAuthToken('');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('parses sequenced detached-agent snapshots and replay events across fragmented SSE chunks', async () => {
    const event = {
      protocolVersion: 1,
      id: 'session-1:43',
      sequence: 43,
      sessionId: 'session-1',
      runId: 'run-1',
      type: 'message.delta',
      timestamp: '2026-01-01T00:00:00.000Z',
      data: { messageId: 'stream:run-1', content: 'hello' },
    };
    const response = sseResponse([
      'event: connection.ready\ndata: {"snapshot":{"sessionId":"session-1","lastSequence":42},',
      '"reset":true}\n\nid: session-1:43\nevent: message.delta\ndata: ',
      `${JSON.stringify(event)}\n\n`,
    ]);
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);

    const records = [];
    for await (const record of streamAgentEvents('session-1', 42)) records.push(record);
    expect(records).toEqual([
      { type: 'connection.ready', snapshot: { sessionId: 'session-1', lastSequence: 42 }, reset: true },
      { type: 'event', event },
    ]);
    expect(fetchMock).toHaveBeenCalledWith('/api/agent/sessions/session-1/events?after=42', {
      headers: { Accept: 'text/event-stream' }, signal: undefined, credentials: 'same-origin',
    });
  });

  it('does not expose the retired stateless chat clients or transport selector', () => {
    for (const name of ['sendChat', 'streamChat', 'setChatTransport', 'getChatTransport']) {
      expect(Object.hasOwn(api, name)).toBe(false);
    }
  });

  it('keeps the shared bounded SSE parser, including fragmented names and final CRLF/no-LF data', async () => {
    const response = sseResponse([
      'event: message.', 'delta\r\ndata: {"content":"chunk"}\r\n\r\n',
      'event: connection.ready\r\ndata: {"reset":true}',
    ]);
    const events = [];
    for await (const event of boundedSseRecords(response)) events.push(event);
    expect(events).toEqual([
      { event: 'message.delta', data: '{"content":"chunk"}' },
      { event: 'connection.ready', data: '{"reset":true}' },
    ]);
  });

  it('preserves detached SSE HTTP failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: 'Provider unavailable' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    )));
    await expect((async () => {
      for await (const _record of streamAgentEvents('session-1')) { /* Consume the owning stream. */ }
    })()).rejects.toThrow('Provider unavailable');
  });

  it('propagates cancellation to a manual compaction request', async () => {
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const pending = compactSession({ sessionId: 'session-1', provider: 'mock' }, controller.signal);
    controller.abort();

    await expect(pending).resolves.toMatchObject({ success: false, error: expect.any(String) });
    expect(fetchMock).toHaveBeenCalledWith('/api/agent/sessions/session-1/compact', expect.objectContaining({
      method: 'POST', signal: controller.signal,
    }));
  });

  it('loads application versions and explicitly requests a refreshed update check', async () => {
    const status = {
      webVersion: '0.1.0', agentVersion: '0.1.0', checkedAt: '2026-10-01T00:00:00.000Z',
      available: true, release: { version: '0.2.0', name: 'Release', url: 'https://example.test/release' },
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(status), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getAppUpdateStatus(true)).resolves.toEqual({ success: true, data: status });
    expect(fetchMock).toHaveBeenCalledWith('/api/app-update?refresh=true', { headers: {}, credentials: 'same-origin' });
  });

  it('loads effective scoped settings with project and session context', async () => {
    const configuration = {
      values: { thinking: 'high', toolPreset: 'read-only', autoCompaction: false },
      provenance: { thinking: { value: 'high', scope: 'project', source: 'workspace-1' } },
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(configuration), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getEffectiveConfiguration('workspace-1', 'session-1')).resolves.toEqual({
      success: true, data: configuration,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/configuration/effective?projectId=workspace-1&sessionId=session-1',
      { headers: {}, credentials: 'same-origin' },
    );
  });

  it('loads, refreshes and updates the scoped model catalogue', async () => {
    const catalog = {
      updatedAt: '2026-10-01T00:00:00.000Z', enabledScope: 'project', enabledSource: 'workspace-1',
      providers: [{
        provider: 'mock', configured: true,
        models: [{
          key: 'mock:mock-model', provider: 'mock', id: 'mock-model', name: 'Mock model',
          available: true, enabled: true, source: 'published',
          capabilities: { reasoning: false, imageInput: false, toolCalls: true },
        }],
      }],
    };
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(catalog), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getModelCatalog('workspace-1', true)).resolves.toEqual({ success: true, data: catalog });
    await expect(updateEnabledModels(['mock:mock-model'], 'workspace-1')).resolves.toEqual({ success: true, data: catalog });
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/models?projectId=workspace-1&refresh=true', {
      headers: {}, credentials: 'same-origin',
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/models/enabled', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ enabledModels: ['mock:mock-model'], projectId: 'workspace-1' }),
    }));
  });

  it('loads and updates workspace skill invocation settings without instruction bodies', async () => {
    const catalog = {
      updatedAt: '2026-10-01T00:00:00.000Z', projectId: 'workspace-1', cwd: '/workspace',
      projectTrusted: true, enabledScope: 'project', enabledSource: 'workspace-1', errorCount: 0,
      skills: [{
        key: 'project:review:key', name: 'review', description: 'Review code', scope: 'project',
        source: '.agents/skills', filePath: '.agents/skills/review/SKILL.md', trusted: true,
        defaultModelInvocable: true, modelInvocable: true,
      }],
    };
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(catalog), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getSkillCatalog('/workspace', 'workspace-1', true)).resolves.toEqual({ success: true, data: catalog });
    await expect(updateEnabledSkills(['project:review:key'], '/workspace', 'workspace-1'))
      .resolves.toEqual({ success: true, data: catalog });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1, '/api/skills?cwd=%2Fworkspace&projectId=workspace-1&refresh=true',
      { headers: {}, credentials: 'same-origin' },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/skills/enabled', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ enabledSkills: ['project:review:key'], cwd: '/workspace', projectId: 'workspace-1' }),
    }));
    expect(JSON.stringify(catalog)).not.toContain('instructions');
  });

  it('loads the redacted MCP inventory for the selected workspace', async () => {
    const inventory = {
      files: [{ scope: 'global', path: '/agent/mcp.json', exists: true, contentRead: true, problems: [] }],
      servers: [{
        name: 'docs', scope: 'global', sourcePath: '/agent/mcp.json', valid: true, enabled: true,
        exposure: 'direct', transport: 'http', url: 'https://example.test/•••', envNames: [],
        headerNames: ['Authorization'], commandFields: [], variableReferences: [], masked: true,
        shadowedByProject: false, replacesGlobal: false, problems: [],
      }],
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(inventory), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getMcpConfig('/workspace/project')).resolves.toEqual({ success: true, data: inventory });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/mcp?cwd=%2Fworkspace%2Fproject',
      { headers: {}, credentials: 'same-origin' },
    );
  });

  it('posts only pasted text and context for an MCP import preview', async () => {
    const preview = {
      ok: true,
      entries: [{
        name: 'docs', source: 'mcp-json', complete: true,
        persisted: {
          valid: true, enabled: true, exposure: 'direct', transport: 'stdio', command: 'npx',
          envNames: [], headerNames: [], oauthFields: [], commandFields: [], variableReferences: [], masked: false,
        },
        fields: [], variables: [], literalSecretFields: [], referenceableLiteralSecretFields: [],
        scopes: {
          global: { allowed: true, reasons: [], confirmations: [] },
          project: { allowed: false, reasons: ['no-project'], confirmations: [] },
        },
        notes: [],
      }],
      notes: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(preview), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(previewMcpImport({
      text: '{"mcpServers":{"docs":{"command":"npx"}}}',
      syntax: 'foreign',
      cwd: '/workspace',
    })).resolves.toEqual(preview);
    expect(fetchMock).toHaveBeenCalledWith('/api/mcp/preview', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        text: '{"mcpServers":{"docs":{"command":"npx"}}}',
        syntax: 'foreign',
        cwd: '/workspace',
      }),
      credentials: 'same-origin',
    }));
  });

  it('posts original MCP import text with explicit completion and confirmations', async () => {
    const inventory = { files: [], servers: [] };
    const payload = { inventory, added: { scope: 'project', name: 'docs' } };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(importMcpConfigServer({
      scope: 'project', cwd: '/workspace', revision: null, trustProject: true,
      syntax: 'foreign', entryIndex: 0, text: 'ORIGINAL-PASTE', name: 'docs',
      values: { 'headers.X-Tenant': { reference: 'TENANT_TOKEN' } },
      secretReferences: { 'headers.Authorization': 'DOCS_TOKEN' },
      confirmations: { remoteHostVariables: ['DOCS_TOKEN', 'TENANT_TOKEN'] },
    })).resolves.toEqual({ success: true, data: payload });
    expect(fetchMock).toHaveBeenCalledWith('/api/mcp/actions', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        action: 'import', scope: 'project', cwd: '/workspace', revision: null, trustProject: true,
        syntax: 'foreign', entryIndex: 0, text: 'ORIGINAL-PASTE', name: 'docs',
        values: { 'headers.X-Tenant': { reference: 'TENANT_TOKEN' } },
        secretReferences: { 'headers.Authorization': 'DOCS_TOKEN' },
        confirmations: { remoteHostVariables: ['DOCS_TOKEN', 'TENANT_TOKEN'] },
      }),
    }));
  });

  it('posts replacement preview identity and original text without a writable configuration', async () => {
    const revision = 'c'.repeat(64);
    const preview = { ok: true, entries: [], notes: [] };
    const inventory = { files: [], servers: [] };
    const payload = {
      inventory,
      updated: { scope: 'global', previousName: 'docs', name: 'renamed-docs' },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(preview), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(previewMcpImport({
      text: 'ORIGINAL-REPLACEMENT-PASTE',
      syntax: 'aiharness',
      cwd: '/workspace',
      replacement: { scope: 'global', name: 'docs', revision },
    })).resolves.toEqual(preview);
    await expect(replaceMcpConfigServer({
      scope: 'global', cwd: '/workspace', revision, targetName: 'docs',
      text: 'ORIGINAL-REPLACEMENT-PASTE', syntax: 'aiharness', entryIndex: 0,
      name: 'renamed-docs', values: {}, secretReferences: {}, confirmations: { literalSecret: true },
    })).resolves.toEqual({ success: true, data: payload });

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/mcp/preview', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        text: 'ORIGINAL-REPLACEMENT-PASTE', syntax: 'aiharness', cwd: '/workspace',
        replacement: { scope: 'global', name: 'docs', revision },
      }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/mcp/actions', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        action: 'replace', scope: 'global', cwd: '/workspace', revision, targetName: 'docs',
        text: 'ORIGINAL-REPLACEMENT-PASTE', syntax: 'aiharness', entryIndex: 0,
        name: 'renamed-docs', values: {}, secretReferences: {}, confirmations: { literalSecret: true },
      }),
    }));
    expect(Object.keys(JSON.parse((fetchMock.mock.calls[1]![1] as RequestInit).body as string))).not.toContain('configuration');
  });

  it('posts bounded MCP actions and retains typed certainty without exposing undo material', async () => {
    const inventory = {
      files: [{
        scope: 'global', path: '/agent/mcp.json', exists: true, contentRead: true,
        revision: 'b'.repeat(64), problems: [],
      }],
      servers: [],
    };
    const success = { inventory, outcomes: [{ name: 'docs', status: 'changed' }] };
    const removal = { inventory, undo: { token: 'opaque-token-1234', expiresAt: '2026-10-04T00:01:00.000Z' } };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(success), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ inventory }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(removal), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ inventory }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: 'Reload required.', code: 'stale-revision', uncertain: false, trustKept: true,
      }), { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(setMcpConfigEnabled('project', ['docs'], false, 'a'.repeat(64), '/workspace'))
      .resolves.toEqual({ success: true, data: success });
    await expect(setMcpConfigExposure('global', 'docs', 'deferred', 'b'.repeat(64), '/workspace'))
      .resolves.toEqual({ success: true, data: { inventory } });
    await expect(removeMcpConfigServer('global', 'private', 'b'.repeat(64), '/workspace'))
      .resolves.toEqual({ success: true, data: removal });
    await expect(restoreMcpConfigServer('opaque-token-1234', '/workspace'))
      .resolves.toEqual({ success: true, data: { inventory } });
    await expect(setMcpConfigEnabled('global', ['docs'], true, 'b'.repeat(64)))
      .resolves.toEqual({
        success: false, error: 'Reload required.', code: 'stale-revision', uncertain: false, trustKept: true,
      });
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/mcp/actions', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        action: 'set-enabled', scope: 'project', names: ['docs'], enabled: false,
        revision: 'a'.repeat(64), cwd: '/workspace',
      }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/mcp/actions', expect.objectContaining({
      body: JSON.stringify({
        action: 'set-exposure', scope: 'global', name: 'docs', exposure: 'deferred',
        revision: 'b'.repeat(64), cwd: '/workspace',
      }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, '/api/mcp/actions', expect.objectContaining({
      body: JSON.stringify({
        action: 'remove', scope: 'global', name: 'private', revision: 'b'.repeat(64), cwd: '/workspace',
      }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(4, '/api/mcp/actions', expect.objectContaining({
      body: JSON.stringify({ action: 'restore', undoToken: 'opaque-token-1234', cwd: '/workspace' }),
    }));
  });

  it('uses the explicit MCP OAuth endpoints without sending server URLs or receiving tokens', async () => {
    const descriptor = { scope: 'global' as const, name: 'docs', configKey: 'a'.repeat(64) };
    const flow = {
      flowId: 'oauth-flow-1234567890123456',
      scope: 'global' as const,
      name: 'docs',
      configKey: descriptor.configKey,
      phase: 'authorize' as const,
      authorizationUrl: 'https://login.example.test/authorize?state=public-state',
      redirectUrl: 'http://127.0.0.1:32123/oauth/callback',
      expiresAt: '2026-01-01T00:05:00.000Z',
    };
    const responses = [
      { statuses: [{ ...descriptor, available: true, stateStored: false, signedIn: false }] },
      { ...flow, joined: false },
      flow,
      flow,
      { ...flow, phase: 'cancelled' },
      { ...descriptor, removed: true },
    ];
    const fetchMock = vi.fn().mockImplementation(async () => new Response(
      JSON.stringify(responses.shift()),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);

    const inventoryRow = { ...descriptor, url: 'https://mcp.example.test/private', usesOAuth: true, enabled: true };
    await expect(getMcpOAuthStatuses([inventoryRow])).resolves.toMatchObject({
      success: true,
      data: { statuses: [expect.objectContaining({ signedIn: false })] },
    });
    await expect(startMcpOAuth(inventoryRow)).resolves.toMatchObject({
      success: true, data: { joined: false, ...flow },
    });
    await expect(readMcpOAuthFlow(flow.flowId)).resolves.toEqual({ success: true, data: flow });
    await expect(pasteMcpOAuthRedirect(flow.flowId, `${flow.redirectUrl}?code=public-code&state=public-state`))
      .resolves.toEqual({ success: true, data: flow });
    await expect(cancelMcpOAuthFlow(flow.flowId)).resolves.toMatchObject({
      success: true, data: { phase: 'cancelled' },
    });
    await expect(logoutMcpOAuth(inventoryRow)).resolves.toMatchObject({ success: true, data: { removed: true } });

    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
      '/api/mcp/oauth/status',
      '/api/mcp/oauth/start',
      `/api/mcp/oauth/flows/${flow.flowId}`,
      `/api/mcp/oauth/flows/${flow.flowId}/redirect`,
      `/api/mcp/oauth/flows/${flow.flowId}`,
      '/api/mcp/oauth/logout',
    ]);
    const bodies = fetchMock.mock.calls
      .map(call => (call[1] as RequestInit | undefined)?.body)
      .filter((value): value is string => typeof value === 'string');
    expect(bodies.map(value => JSON.parse(value))).toEqual([
      { servers: [descriptor] },
      descriptor,
      { redirectUrl: `${flow.redirectUrl}?code=public-code&state=public-state` },
      descriptor,
    ]);
    expect(JSON.stringify(bodies)).not.toContain('mcp.example');
    expect(JSON.stringify(flow)).not.toContain('access_token');
  });

  it('marks an MCP action timeout as uncertain so callers reload inventory', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    })));

    const pending = setMcpConfigEnabled('global', ['docs'], false, null);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(pending).resolves.toEqual({
      success: false,
      error: 'The MCP action timed out.',
      code: 'timeout',
      uncertain: true,
    });
  });

  it('loads and explicitly mutates, checks, and reloads the plugin catalogue', async () => {
    const catalog = {
      updatedAt: '2026-10-01T00:00:00.000Z', generation: 2, cwd: '/workspace', projectId: 'workspace-1',
      projectTrusted: true, projectResourcesLoaded: true, packages: [], standaloneExtensions: [],
      totals: { extensions: 0, skills: 0, prompts: 0, themes: 0 }, diagnostics: [],
    };
    const update = {
      key: 'global:global:01234567890123456789', source: 'npm:demo', scope: 'global', displayName: 'demo',
      type: 'npm', state: 'update-available', installedVersion: '1.0.0', availableVersion: '2.0.0',
    };
    const reload = {
      reloadedAt: '2026-10-01T00:00:00.000Z', generation: 3,
      resourceCounts: catalog.totals, restartRequired: false, message: 'Reloaded.',
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(catalog), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(catalog), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ updates: [update] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ catalog, reload }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getPluginCatalog('/workspace', 'workspace-1', true)).resolves.toEqual({ success: true, data: catalog });
    await expect(mutatePlugin({
      action: 'install', source: 'npm:demo', scope: 'project', cwd: '/workspace', projectId: 'workspace-1',
    })).resolves.toEqual({ success: true, data: catalog });
    await expect(checkPluginUpdates({ cwd: '/workspace', projectId: 'workspace-1' }))
      .resolves.toEqual({ success: true, data: [update] });
    await expect(reloadPluginResources({ cwd: '/workspace', projectId: 'workspace-1' }))
      .resolves.toEqual({ success: true, data: { catalog, reload } });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1, '/api/plugins?cwd=%2Fworkspace&projectId=workspace-1&refresh=true',
      { headers: {}, credentials: 'same-origin' },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/plugins', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        action: 'install', source: 'npm:demo', scope: 'project', cwd: '/workspace', projectId: 'workspace-1',
      }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, '/api/plugins/check', expect.objectContaining({ method: 'POST' }));
    expect(fetchMock).toHaveBeenNthCalledWith(4, '/api/plugins/reload', expect.objectContaining({ method: 'POST' }));
  });

  it('posts plugin group activation as one bounded request and retains partial outcomes', async () => {
    const catalog = {
      updatedAt: '2026-10-01T00:00:00.000Z', generation: 2, cwd: '/workspace', projectId: 'workspace-1',
      projectTrusted: false, projectResourcesLoaded: false, packages: [], standaloneExtensions: [],
      totals: { extensions: 0, skills: 0, prompts: 0, themes: 0 }, diagnostics: [],
    };
    const changes = [
      { key: 'global:global:01234567890123456789', scope: 'global' as const, enabled: true },
      { key: 'project:workspace-1:11234567890123456789', scope: 'project' as const, enabled: true },
    ];
    const batch = {
      catalog,
      outcomes: [
        { ...changes[0]!, state: 'changed' },
        { ...changes[1]!, state: 'failed', code: 'PROJECT_TRUST_REQUIRED' },
      ],
      reloadRequired: true,
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(batch), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(setPluginsEnabled({ cwd: '/workspace', projectId: 'workspace-1', changes }))
      .resolves.toEqual({ success: true, data: batch });
    expect(fetchMock).toHaveBeenCalledWith('/api/plugins/enabled', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ cwd: '/workspace', projectId: 'workspace-1', changes }),
    }));
  });

  it('loads sub-agent settings, creates profiles and controls child runs', async () => {
    const configuration = {
      updatedAt: '2026-10-01T00:00:00.000Z', cwd: '/workspace', projectId: 'workspace-1',
      scope: 'project', source: 'workspace-1', engineEnabled: true, maxConcurrency: 3, profiles: [],
    };
    const run = {
      id: 'subagent-1', parentSessionId: 'parent-1', childSessionId: 'child-1', workspaceId: 'workspace-1',
      profileId: 'explore', profileName: 'Explore', task: 'Inspect', provider: 'mock', status: 'running',
      phase: 'streaming', background: true, attention: false, turn: 1, maxTurns: 8,
      startedAt: '2026-10-01T00:00:00.000Z',
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(configuration), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(configuration), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(configuration), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([run]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...run, status: 'stopped' }), { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getSubagentConfiguration('/workspace', 'workspace-1', 'project')).resolves.toEqual({ success: true, data: configuration });
    await expect(updateSubagentSettings({ maxConcurrency: 3 }, '/workspace', 'workspace-1'))
      .resolves.toEqual({ success: true, data: configuration });
    await expect(createSubagentProfile({
      name: 'Review', description: 'Review', instructions: 'Review.', kind: 'custom', enabled: true,
      tools: [], skills: [], extensions: [], maxTurns: 8, inheritContext: true, background: true,
    }, '/workspace', 'workspace-1')).resolves.toEqual({ success: true, data: configuration });
    await expect(listSubagentRuns('parent-1')).resolves.toEqual({ success: true, data: [run] });
    await expect(stopSubagentRun('subagent-1')).resolves.toEqual({
      success: true, data: { ...run, status: 'stopped' },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/subagents/settings?cwd=%2Fworkspace&projectId=workspace-1&scope=project', {
      headers: {}, credentials: 'same-origin',
    });
    expect(fetchMock).toHaveBeenNthCalledWith(4, '/api/subagents/runs?parentSessionId=parent-1', {
      headers: {}, credentials: 'same-origin',
    });
  });

  it('clears only explicitly supplied profile overrides and forwards child-control cancellation', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await updateSubagentProfile('general', { model: undefined, thinking: undefined });
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).profile).toEqual({ model: null, thinking: null });
    await updateSubagentProfile('general', { enabled: false });
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).profile).toEqual({ enabled: false });
    const controller = new AbortController();
    await listSubagentRuns('parent', controller.signal);
    await stopSubagentRun('child', controller.signal);
    await acknowledgeSubagentRun('child', controller.signal);
    for (const call of fetchMock.mock.calls.slice(2)) expect(call[1].signal).toBe(controller.signal);
  });

  it('checks the public server health route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(healthCheck()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('/health', { headers: {}, credentials: 'same-origin' });
  });

  it('lists and refreshes detached run snapshots and forwards search cancellation', async () => {
    const run = {
      id: 'run-1', sessionId: 'session-1', cwd: '/workspace', provider: 'mock', phase: 'streaming',
      steerQueue: [], followUpQueue: [], lastSequence: 3,
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([run]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(run), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ query: 'needle', count: 0, results: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(listRunningAgentRuns(controller.signal)).resolves.toMatchObject({ success: true, data: [run] });
    await expect(getAgentRun('run/1', controller.signal)).resolves.toMatchObject({ success: true, data: run });
    await expect(searchSessions('needle', '/workspace', controller.signal)).resolves.toMatchObject({ success: true });
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/agent/running', expect.objectContaining({ signal: controller.signal }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/agent/runs/run%2F1', expect.objectContaining({ signal: controller.signal }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, '/api/sessions/search?q=needle&syntax=terms&cwd=%2Fworkspace', expect.objectContaining({ signal: controller.signal }));
  });

  it('covers successful JSON API operations and authentication headers', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({
      id: 'session-1',
      content: 'response',
      success: true,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    setAuthToken(' secret-token ');

    const results = await Promise.all([
      listSessions(),
      createSession('New'),
      getSession('session-1'),
      getSessionMessages('session-1', { before: 'message/20', limit: 40 }),
      appendSessionMessage('session-1', { role: 'assistant', content: 'Done' }),
      autoNameSession('session-1', 'mock', 'mock-model'),
      deleteSession('session-1'),
      forkSession('session-1', { messageIndex: 0, title: 'Fork' }),
      cloneSession('session-1', 'Clone'),
      getSessionTree('branch/with spaces'),
      getProviders(),
      setProviderApiKey('openai', 'key', 'https://example.test/v1'),
    ]);

    expect(results.every(result => result.success)).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions/tree?branchId=branch%2Fwith%20spaces',
      expect.objectContaining({ headers: { Authorization: 'Bearer secret-token' } }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions/session-1/messages?limit=40&before=message%2F20',
      expect.objectContaining({ headers: { Authorization: 'Bearer secret-token' } }),
    );
    expect(fetchMock.mock.calls.every(([, init]) => (
      (init as RequestInit | undefined)?.headers as Record<string, string> | undefined
    )?.Authorization === 'Bearer secret-token')).toBe(true);
  });

  it('normalizes failures from JSON API operations', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    const results = await Promise.all([
      listSessions(),
      createSession(),
      getSession('missing'),
      getSessionMessages('missing'),
      appendSessionMessage('missing', { role: 'user', content: 'test' }),
      autoNameSession('missing', 'mock'),
      deleteSession('missing'),
      forkSession('missing'),
      cloneSession('missing'),
      getSessionTree(),
      getProviders(),
      setProviderApiKey('openai', 'key'),
    ]);

    expect(results.every(result => !result.success && result.error === 'network down')).toBe(true);
    await expect(healthCheck()).resolves.toBe(false);
  });

  it('posts model title generation and surfaces branch cascade requirements', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: 'session/1', title: 'Generated title', updatedAt: '2024-01-01T00:00:00.000Z',
      }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: 'Cascade confirmation required', code: 'CASCADE_CONFIRMATION_REQUIRED',
        descendants: [{ id: 'branch-1', title: 'Branch' }],
      }), { status: 409, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(autoNameSession('session/1', 'mock', 'mock-model')).resolves.toMatchObject({
      success: true, data: { title: 'Generated title' },
    });
    await expect(deleteSession('session/1')).resolves.toMatchObject({
      success: false,
      data: { requiresCascade: true, descendants: [{ id: 'branch-1', title: 'Branch' }] },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/sessions/session%2F1/auto-name', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ provider: 'mock', model: 'mock-model' }),
    }));
  });

  it('binds worktree creation, confirmed removal, and trust withdrawal to the selected workspace', async () => {
    const cwd = '/projects/A & B';
    const path = '/projects/feature #1';
    const signal = new AbortController().signal;
    const worktree = { path, branch: 'topic' };
    const removal = { code: 'WORKTREE_DIRTY', error: 'Worktree has uncommitted changes' };
    const trust = { operationTrusted: false, trusted: false };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json([worktree]))
      .mockResolvedValueOnce(Response.json({ path }))
      .mockResolvedValueOnce(Response.json(removal, { status: 409 }))
      .mockResolvedValueOnce(Response.json(trust));
    vi.stubGlobal('fetch', fetchMock);

    const input = { cwd, path, branch: 'topic', createBranch: true, startPoint: 'main' };
    await expect(api.listWorktrees(cwd, signal)).resolves.toEqual({ success: true, data: [worktree] });
    await expect(api.createWorktree(input)).resolves.toEqual({ success: true, data: { path } });
    await expect(api.removeWorktree(cwd, path)).resolves.toEqual({ success: false, ...removal });
    await expect(api.setWorkspaceTrust(path, false)).resolves.toEqual({ success: true, data: trust });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/workspaces/worktrees?cwd=%2Fprojects%2FA%20%26%20B', { signal, headers: {}, credentials: 'same-origin' }],
      ['/api/workspaces/worktrees', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })],
      ['/api/workspaces/worktrees', expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ cwd, path, force: false, confirm: true }) })],
      ['/api/workspaces/trust', expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ cwd: path, confirm: true }) })],
    ]);
  });

  it('keeps bounded file descriptors and distinguishes a trust refusal from a missing editable file', async () => {
    const cwd = '/workspace?owner=one';
    const path = 'notes/ä #1.txt';
    const signal = new AbortController().signal;
    const error = 'File too large to preview';
    const descriptor = { downloadable: true, path, size: 12_345, error };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(descriptor, { status: 413 }))
      .mockResolvedValueOnce(Response.json({ downloadable: true, error }, { status: 413 }))
      .mockResolvedValueOnce(Response.json({ error: 'Trust required', code: 'PROJECT_TRUST_REQUIRED' }, { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getFileContent(cwd, path, signal)).resolves.toEqual({ success: false, error, data: descriptor });
    await expect(getFileContent(cwd, path, signal)).resolves.toEqual({ success: false, error });
    await expect(getFileContent(cwd, path, signal)).resolves.toEqual({ success: false, error: 'Trust required', code: 'FILE_READ_FORBIDDEN' });
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('/api/files/content?cwd=%2Fworkspace%3Fowner%3Done&path=notes%2F%C3%A4%20%231.txt');
      expect(init).toMatchObject({ signal, credentials: 'same-origin' });
    }
  });

  it('filters unrelated file events and rejects malformed revisions after a confirmed watch subscription', async () => {
    const signal = new AbortController().signal;
    const fetchMock = vi.fn().mockResolvedValue(sseResponse([
      'event: connection.ready\ndata: {"revision": 0}\n\n',
      'event: other\ndata: {"revision": 1}\n\n',
      'event: file.changed\ndata: {"revision": 2}\n\n',
      'event: file.unavailable\ndata: {"revision": -1}\n\n',
    ]));
    vi.stubGlobal('fetch', fetchMock);

    const stream = api.streamFileChanges('/workspace & logs', 'current #1.txt', signal);
    await expect(stream.next()).resolves.toEqual({ done: false, value: { type: 'connection.ready', revision: 0 } });
    await expect(stream.next()).resolves.toEqual({ done: false, value: { type: 'file.changed', revision: 2 } });
    await expect(stream.next()).rejects.toThrow('File event stream was invalid.');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/files/watch?cwd=%2Fworkspace%20%26%20logs&path=current%20%231.txt', {
      signal, headers: { Accept: 'text/event-stream' }, credentials: 'same-origin',
    });
  });

  it('uses the cookie auth boundary and clears a stale bearer after logout', async () => {
    const unauthenticated = { required: true, authenticated: false, role: 'anonymous' };
    const authenticated = { authenticated: true, role: 'user' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(unauthenticated))
      .mockResolvedValueOnce(Response.json(authenticated))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({}));
    vi.stubGlobal('fetch', fetchMock);
    setAuthToken('synthetic-stale-bearer');

    await expect(api.getWebAuthStatus()).resolves.toEqual({ success: true, data: unauthenticated });
    await expect(api.loginWeb('synthetic-login')).resolves.toEqual({ success: true, data: { required: true, ...authenticated } });
    await api.logoutWeb();
    await api.apiFetch('/api/probe');
    expect(fetchMock.mock.calls).toEqual([
      ['/api/auth/status', { credentials: 'same-origin' }],
      ['/api/auth/login', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'synthetic-login' }),
      }],
      ['/api/auth/logout', { method: 'POST', credentials: 'same-origin' }],
      ['/api/probe', { headers: {}, credentials: 'same-origin' }],
    ]);
  });

  it('keeps sign-in refusal codes without forwarding server or transport error strings', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ error: 'private fixture diagnostic' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ error: 'private rate-limit detail' }, { status: 429 }))
      .mockRejectedValueOnce(new Error('private transport detail')));
    await expect(api.loginWeb('synthetic')).resolves.toEqual({ success: false, code: '401' });
    await expect(api.loginWeb('synthetic')).resolves.toEqual({ success: false, code: '429' });
    await expect(api.loginWeb('synthetic')).resolves.toEqual({ success: false });
  });

  it('keeps extension view authority opt-in on the session-scoped command wire', async () => {
    const reply = { output: 'preview' };
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(Response.json(reply)));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.runExtensionCommand('session/one', 'show view', 'brief')).resolves.toEqual({ success: true, data: reply });
    await expect(api.runExtensionCommand('session/one', 'show view', 'brief', true)).resolves.toEqual({ success: true, data: reply });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/agent/sessions/session%2Fone/commands/show%20view', expect.objectContaining({ method: 'POST', body: JSON.stringify({ args: 'brief' }) })],
      ['/api/agent/sessions/session%2Fone/commands/show%20view', expect.objectContaining({ method: 'POST', body: JSON.stringify({
        args: 'brief', acceptDraftText: true, acceptEditorPaste: true, acceptViewSwitch: true, acceptViewCreate: true,
        acceptIdleWait: true, acceptViewTitle: true, acceptTreeNavigation: true, acceptTreeSummary: true,
        acceptCommandCompaction: true, acceptSessionReload: true,
      }) })],
    ]);
  });

  it('keeps terminal input, resize, and close bound to the returned terminal identity', async () => {
    const signal = new AbortController().signal;
    const input = { cwd: '/workspace #1', name: 'Test shell', cols: 80, rows: 24 };
    const active = { ...input, id: 'terminal/one', status: 'running' };
    const resized = { ...active, cols: 100, rows: 30 };
    const closed = { ...resized, status: 'exited', exitCode: 0 };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json(active))
      .mockResolvedValueOnce(new Response('gateway unavailable', { status: 503 }))
      .mockResolvedValueOnce(Response.json(resized))
      .mockResolvedValueOnce(Response.json(closed));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.listTerminals(input.cwd, signal)).resolves.toEqual({ success: true, data: [] });
    const created = await api.createTerminal(input, signal);
    expect(created).toEqual({ success: true, data: active });
    const id = created.data!.id;
    await expect(api.writeTerminal(id, 'synthetic input', signal)).resolves.toEqual({ success: false, error: 'HTTP 503' });
    await expect(api.resizeTerminal(id, 100, 30, signal)).resolves.toEqual({ success: true, data: resized });
    await expect(api.closeTerminal(id, signal)).resolves.toEqual({ success: true, data: closed });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/terminals?cwd=%2Fworkspace%20%231', expect.objectContaining({ signal })],
      ['/api/terminals', expect.objectContaining({ signal, method: 'POST', body: JSON.stringify(input) })],
      ['/api/terminals/terminal%2Fone/input', expect.objectContaining({ signal, method: 'POST', body: JSON.stringify({ data: 'synthetic input' }) })],
      ['/api/terminals/terminal%2Fone/resize', expect.objectContaining({ signal, method: 'POST', body: JSON.stringify({ cols: 100, rows: 30 }) })],
      ['/api/terminals/terminal%2Fone', expect.objectContaining({ signal, method: 'DELETE' })],
    ]);
  });

  it('replays terminal bytes from the requested offset and refuses a different terminal', async () => {
    const signal = new AbortController().signal;
    const terminalId = 'terminal/one';
    const event = { type: 'output', terminalId, offset: 7, endOffset: 9, data: 'é', timestamp: '2026-01-01T00:00:00Z' };
    const fetchMock = vi.fn().mockResolvedValue(sseResponse([
      `event: output\ndata: ${JSON.stringify(event)}\n\n`,
      `event: output\ndata: ${JSON.stringify({ ...event, terminalId: 'other' })}\n\n`,
    ]));
    vi.stubGlobal('fetch', fetchMock);
    const stream = api.streamTerminalEvents(terminalId, 7, signal);
    await expect(stream.next()).resolves.toEqual({ done: false, value: { type: 'event', event } });
    await expect(stream.next()).rejects.toThrow('Terminal stream unavailable');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/terminals/terminal%2Fone/events?after=7', {
      signal, headers: { Accept: 'text/event-stream' }, credentials: 'same-origin',
    });
  });

  it('keeps detached agent operations bound to the tree revision and the returned run', async () => {
    const signal = new AbortController().signal;
    const sessionId = 'session & one', runId = 'run/one';
    const input = { sessionId, input: 'summarize', expectedActiveLeafId: 'leaf', expectedTreeRevision: 'rev-9' };
    const run = { runId, sessionId, phase: 'running' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ state: { sessionId, activeLeafId: 'leaf', treeRevision: 'rev-9' } }))
      .mockResolvedValueOnce(Response.json({ error: 'Tree revision changed' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ run }))
      .mockResolvedValueOnce(Response.json(run))
      .mockResolvedValueOnce(Response.json(run))
      .mockResolvedValueOnce(Response.json({ ...run, phase: 'stopped' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.getAgentState(sessionId, 20, true, signal)).resolves.toMatchObject({ success: true });
    await expect(api.startAgentRun(input, signal)).resolves.toEqual({ success: false, error: 'Tree revision changed' });
    const updated = { ...input, expectedTreeRevision: 'rev-10' };
    await expect(api.startAgentRun(updated, signal)).resolves.toEqual({ success: true, data: { run } });
    const { enqueueAgentMessage, clearAgentQueue } = await import('./agent-queue');
    await expect(enqueueAgentMessage(runId, 'steer', 'follow this')).resolves.toEqual({ success: true, data: run });
    await expect(clearAgentQueue(runId, 'steer')).resolves.toEqual({ success: true, data: run });
    await expect(api.stopAgentRun(runId)).resolves.toEqual({ success: true, data: { ...run, phase: 'stopped' } });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/agent/sessions/session%20%26%20one/state?messageLimit=20&visibleCustom=true&widgets=true', expect.objectContaining({ signal })],
      ['/api/agent/runs', expect.objectContaining({ signal, method: 'POST', body: JSON.stringify(input) })],
      ['/api/agent/runs', expect.objectContaining({ signal, method: 'POST', body: JSON.stringify(updated) })],
      ['/api/agent/runs/run%2Fone/queue', expect.objectContaining({ method: 'POST', body: JSON.stringify({ kind: 'steer', content: 'follow this' }) })],
      ['/api/agent/runs/run%2Fone/queue?kind=steer', expect.objectContaining({ method: 'DELETE' })],
      ['/api/agent/runs/run%2Fone/stop', expect.objectContaining({ method: 'POST' })],
    ]);
  });

  it('keeps a private command separate from context and resumes only its own event stream', async () => {
    const input = { sessionId: 'session', command: 'synthetic', cwd: '/project', excludedFromContext: true };
    const command = { id: 'command/one', status: 'running', ...input };
    const event = { type: 'command.output', sequence: 6, commandId: command.id, data: { chunk: 'response' } };
    const signal = new AbortController().signal;
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(command))
      .mockResolvedValueOnce(sseResponse([
        `event: connection.ready\ndata: ${JSON.stringify({ snapshot: command })}\n\n`,
        `event: command.output\ndata: ${JSON.stringify(event)}\n\n`,
      ]))
      .mockResolvedValueOnce(Response.json({ ...command, status: 'cancelled' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.startCommand(input)).resolves.toEqual({ success: true, data: command });
    const records = [];
    for await (const item of api.streamCommandEvents(command.id, 5, signal)) records.push(item);
    expect(records).toEqual([{ snapshot: command }, { event }]);
    await expect(api.cancelCommand(command.id)).resolves.toEqual({ success: true, data: { ...command, status: 'cancelled' } });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/agent/commands', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })],
      ['/api/agent/commands/command%2Fone/events?after=5', { signal, headers: { Accept: 'text/event-stream' }, credentials: 'same-origin' }],
      ['/api/agent/commands/command%2Fone', expect.objectContaining({ method: 'DELETE' })],
    ]);
  });

  it('uses the requested provider OAuth method and only polls or cancels that synthetic flow', async () => {
    const flow = { id: 'flow/1', state: 'pending', provider: 'fixture/provider' };
    const signal = new AbortController().signal;
    const redirectUrl = 'http://127.0.0.1:19000/callback?code=synthetic';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(flow))
      .mockResolvedValueOnce(Response.json(flow))
      .mockResolvedValueOnce(Response.json({ error: 'Flow expired' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ state: 'cancelled' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.startProviderOAuth(flow.provider, signal, 'browser')).resolves.toEqual({ success: true, data: flow });
    await expect(api.getProviderOAuth(flow.id, signal)).resolves.toEqual({ success: true, data: flow });
    await expect(api.submitProviderOAuthRedirect(flow.id, redirectUrl, signal)).resolves.toEqual({ success: false, error: 'Flow expired' });
    await expect(api.cancelProviderOAuth(flow.id)).resolves.toEqual({ success: true, data: { state: 'cancelled' } });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/provider-registry/auth/fixture%2Fprovider/oauth', expect.objectContaining({ signal, method: 'POST', body: '{"method":"browser"}' })],
      ['/api/provider-registry/auth/oauth/flow%2F1', { signal, headers: {}, credentials: 'same-origin' }],
      ['/api/provider-registry/auth/oauth/flow%2F1/redirect', expect.objectContaining({ signal, method: 'POST', body: JSON.stringify({ redirectUrl }) })],
      ['/api/provider-registry/auth/oauth/flow%2F1', expect.objectContaining({ method: 'DELETE' })],
    ]);
  });

  it('keeps workspace browsing and explicit file-manager opening scoped to the canonical directory', async () => {
    const signal = new AbortController().signal;
    const cwd = '/projects/A & B';
    const selected = { cwd, id: 'canonical' };
    const listing = { currentPath: cwd, directories: [] };
    const mkdirRefusal = { code: 'DIRECTORY_EXISTS', error: 'Already exists' };
    const availability = { available: true };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(selected))
      .mockResolvedValueOnce(Response.json(selected)).mockResolvedValueOnce(Response.json(listing))
      .mockResolvedValueOnce(Response.json(mkdirRefusal, { status: 409 }))
      .mockResolvedValueOnce(Response.json(availability)).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.getDefaultWorkspace()).resolves.toEqual({ success: true, data: selected });
    await expect(api.validateWorkspace('./A & B')).resolves.toEqual({ success: true, data: selected });
    await expect(api.browseWorkspace(cwd, true)).resolves.toEqual({ success: true, data: listing });
    await expect(api.createWorkspaceDirectory(cwd, 'docs')).resolves.toEqual({ success: false, ...mkdirRefusal });
    await expect(getFileManagerAvailability(signal)).resolves.toEqual({ success: true, data: availability });
    await expect(openWorkspaceInFileManager(cwd)).resolves.toEqual({ success: true });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/workspaces/default', { credentials: 'same-origin', headers: {} }],
      ['/api/workspaces/validate', expect.objectContaining({ method: 'POST', body: JSON.stringify({ cwd: './A & B' }) })],
      ['/api/workspaces/browse?path=%2Fprojects%2FA+%26+B&parent=1', { credentials: 'same-origin', headers: {} }],
      ['/api/workspaces/browse', expect.objectContaining({ method: 'POST', body: JSON.stringify({ parent: cwd, name: 'docs' }) })],
      ['/api/workspaces/file-manager', expect.objectContaining({ signal, cache: 'no-store' })],
      ['/api/workspaces/file-manager', expect.objectContaining({ method: 'POST', cache: 'no-store', body: JSON.stringify({ cwd }) })],
    ]);
  });

  it('reads file listings, search results and Git diffs without dropping the workspace scope', async () => {
    const signal = new AbortController().signal;
    const cwd = '/projects/A & B';
    const path = 'docs/Note #1.md';
    const entries = { cwd, path: 'docs', entries: [{ path, name: 'Note #1.md' }] };
    const index = { files: [path], truncated: true, total: 99 };
    const git = { repository: true, files: [{ path, originalPath: 'old.md', status: 'renamed', staged: true }], total: 1 };
    const diff = { path, diff: 'rename from old.md', binary: false };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(entries))
      .mockResolvedValueOnce(Response.json(index)).mockResolvedValueOnce(Response.json(git)).mockResolvedValueOnce(Response.json(diff));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.listFiles(cwd, 'docs', signal)).resolves.toEqual({ success: true, data: entries });
    const { searchFiles } = await import('./file-index');
    await expect(searchFiles(cwd, 'Note #1', signal)).resolves.toEqual({ success: true, data: index });
    await expect(api.getGitStatus(cwd, signal)).resolves.toEqual({ success: true, data: git });
    await expect(api.getFileDiff(cwd, path, signal)).resolves.toEqual({ success: true, data: diff });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/files?cwd=%2Fprojects%2FA%20%26%20B&path=docs', expect.objectContaining({ signal })],
      ['/api/files/index?cwd=%2Fprojects%2FA%20%26%20B&q=Note%20%231', expect.objectContaining({ signal })],
      ['/api/files/git/status?cwd=%2Fprojects%2FA%20%26%20B', expect.objectContaining({ signal })],
      ['/api/files/git/diff?cwd=%2Fprojects%2FA%20%26%20B&path=docs%2FNote%20%231.md', expect.objectContaining({ signal })],
    ]);
  });

  it('does not retarget scoped settings writes or the defaults for new sessions', async () => {
    const projectId = 'project & one';
    const values = { autoCompaction: false };
    const tools = { enabledTools: ['read'], toolPreset: 'read-only', powershellEnabled: false, cwd: '/work', projectId };
    const thinking = { kind: 'thinking', thinking: 'low', projectId } as const;
    const defaults = { values: { thinking: 'low' }, overridden: [], effective: {} };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ values }))
      .mockResolvedValueOnce(Response.json({ values }))
      .mockResolvedValueOnce(Response.json(defaults))
      .mockResolvedValueOnce(Response.json(tools))
      .mockResolvedValueOnce(Response.json({ error: 'Workspace changed' }, { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.getConfigurationScope('project', projectId)).resolves.toEqual({ success: true, data: { values } });
    await expect(api.updateConfigurationScope('project', values, projectId)).resolves.toEqual({ success: true, data: { values } });
    await expect(api.saveNewSessionDefault(thinking)).resolves.toEqual({ success: true, data: defaults });
    await expect(api.getToolSettings(tools.cwd, projectId)).resolves.toEqual({ success: true, data: tools });
    await expect(api.updateToolSettings(tools)).resolves.toEqual({ success: false, error: 'Workspace changed' });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/configuration/scope?scope=project&scopeId=project+%26+one', { credentials: 'same-origin', headers: {} }],
      ['/api/configuration/scope', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ scope: 'project', scopeId: projectId, values }) })],
      ['/api/configuration/defaults', expect.objectContaining({ method: 'PATCH', body: JSON.stringify(thinking) })],
      ['/api/tools?cwd=%2Fwork&projectId=project+%26+one', { credentials: 'same-origin', headers: {} }],
      ['/api/tools', expect.objectContaining({ method: 'PATCH', body: JSON.stringify(tools) })],
    ]);
  });

  it('refuses a side-chat reply for another parent and sends the current leaf on history navigation', async () => {
    const signal = new AbortController().signal;
    const parent = 'parent/session';
    const child = { id: 'child', sideChat: { parentSessionId: parent } };
    const result = { session: { id: parent, activeLeafId: 'earlier' }, treeRevision: 'next' };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json([{ id: 'child' }]))
      .mockResolvedValueOnce(Response.json({ ...child, sideChat: { parentSessionId: 'other' } }))
      .mockResolvedValueOnce(Response.json(child))
      .mockResolvedValueOnce(Response.json(result));
    vi.stubGlobal('fetch', fetchMock);
    await expect(listSideChats(parent, signal)).resolves.toEqual([{ id: 'child' }]);
    await expect(createSideChat(parent, signal)).rejects.toThrow('HTTP 200');
    await expect(createSideChat(parent, signal)).resolves.toEqual(child);
    await expect(navigateSessionHistory({ id: parent, cwd: '/project', activeLeafId: 'current' }, 'earlier', true, signal)).resolves.toEqual(result);
    expect(fetchMock.mock.calls).toEqual([
      ['/api/sessions/parent%2Fsession/side-chats', expect.objectContaining({ signal })],
      ...Array.from({ length: 2 }, () => ['/api/sessions/parent%2Fsession/side-chats', expect.objectContaining({ signal, method: 'POST', body: '{}' })]),
      ['/api/agent/sessions/parent%2Fsession/history', expect.objectContaining({ signal, method: 'POST',
        body: JSON.stringify({ cwd: '/project', expectedActiveLeafId: 'current', entryId: 'earlier', beforeUser: true }) })],
    ]);
  });

  it('binds checkout recovery to the expected source and never retries a refused move', async () => {
    const signal = new AbortController().signal;
    const response = { error: 'Workspace changed' };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(response, { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.recoverCheckoutSession('session/one', '/work/original', '/work/destination', signal))
      .resolves.toEqual({ success: false, error: response.error });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/sessions/session%2Fone/recover', expect.objectContaining({
        method: 'POST', signal,
        body: JSON.stringify({ expectedCwd: '/work/original', destinationCwd: '/work/destination', confirm: true }),
      })],
    ]);
  });

  it('ties extension enrollment to its choice generation and rejects frames after the final result', async () => {
    const signal = new AbortController().signal;
    const route = '/api/provider-registry/extension-oauth';
    const choice = { id: 'extension/mock', name: 'Synthetic account', extensionId: 'extension', generation: '7' };
    const id = '12345678-1234-1234-1234-123456789abc';
    const stream = new Response(sseResponse([
      `event: prompt\ndata: {"id":"${id}","text":"Synthetic prompt"}\n\n`,
      'event: result\ndata: {"id":"extension/mock","state":"enrolled"}\n\n',
      'event: notice\ndata: {"text":"late"}\n\n',
    ]).body, { headers: { 'Content-Type': 'text/event-stream' } });
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json([choice]))
      .mockResolvedValueOnce(stream).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const choices = await getExtensionOAuthChoices('session/one', signal);
    expect(choices).toEqual([choice]);
    const flow = enrollExtensionOAuth(choices[0], 'session/one', signal);
    await expect(flow.next()).resolves.toEqual({ done: false, value: { kind: 'prompt', id, text: 'Synthetic prompt' } });
    await expect(answerExtensionOAuth(id, 'synthetic-response', signal)).resolves.toBe(true);
    await expect(flow.next()).resolves.toEqual({ done: false, value: { kind: 'result', enrolled: true } });
    await expect(flow.next()).rejects.toThrow('Unexpected OAuth frame after settlement.');
    expect(fetchMock.mock.calls).toEqual([
      [`${route}?sessionId=session%2Fone`, expect.objectContaining({ signal })],
      [`${route}/extension%2Fmock`, expect.objectContaining({ signal, method: 'POST', body: JSON.stringify({
        sessionId: 'session/one', generation: '7', confirm: true, interactive: true,
      }) })],
      [`${route}/prompt/${id}`, expect.objectContaining({ signal, method: 'POST', body: '{"value":"synthetic-response"}' })],
    ]);
  });

  it('reads session extension controls and preserves a rejected component revision', async () => {
    const signal = new AbortController().signal;
    const sessionId = 'session/one';
    const route = '/api/agent/sessions/session%2Fone';
    const widgets = [{ name: 'notice', content: 'configured', extensionId: 'fixture', placement: 'header' }];
    const capabilities = { systemPrompt: 'scoped prompt', toolPreset: 'read-only', tools: [] };
    const run = { sessionId, phase: 'running' };
    const response = { cancelled: true };
    const input = { revision: 5, keys: ['a'] };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(widgets))
      .mockResolvedValueOnce(Response.json(capabilities)).mockResolvedValueOnce(Response.json(run))
      .mockResolvedValueOnce(Response.json({ error: 'Stale component revision' }, { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.getExtensionWidgets(sessionId)).resolves.toEqual({ success: true, data: widgets });
    await expect(api.getAgentCapabilities(sessionId)).resolves.toEqual({ success: true, data: capabilities });
    await expect(api.respondToExtensionInteraction(sessionId, 'request/one', response, signal)).resolves.toEqual({ success: true, data: run });
    await expect(api.sendTerminalComponentInput(sessionId, 'component/one', input, signal)).resolves.toEqual({ success: false, error: 'Stale component revision' });
    expect(fetchMock.mock.calls).toEqual([
      [`${route}/extensions`, { credentials: 'same-origin', headers: {} }],
      [`${route}/capabilities`, { credentials: 'same-origin', headers: {} }],
      [`${route}/interactions/request%2Fone`, expect.objectContaining({ signal, method: 'POST', body: JSON.stringify(response) })],
      [`${route}/components/component%2Fone/input`, expect.objectContaining({ signal, method: 'POST', body: JSON.stringify(input) })],
    ]);
  });

  it('bounds untrusted argument completions and forwards the exact draft and cancellation signal', async () => {
    const controller = new AbortController();
    const draft = { cwd: '/project one', completionId: 'generation-7', text: 'open Do', cursor: 7 };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ insertion: 'Docs/é' }))
      .mockResolvedValueOnce(Response.json({ insertion: 'é'.repeat(2048) }))
      .mockResolvedValueOnce(Response.json({ insertion: 'é'.repeat(2049) }))
      .mockResolvedValueOnce(Response.json({ insertion: 'first\nsecond' }))
      .mockResolvedValueOnce(Response.json({ insertion: 'hidden\u202edirection' }))
      .mockResolvedValueOnce(new Response('not json'))
      .mockResolvedValueOnce(Response.json({ insertion: 'ignored' }, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));
    vi.stubGlobal('fetch', fetchMock);
    const { completeExtensionArgument } = await import('./argument-completion');
    const complete = () => completeExtensionArgument('session/one', 'fixture/open', draft, controller.signal);

    await expect(complete()).resolves.toEqual({ success: true, data: 'Docs/é' });
    await expect(complete()).resolves.toEqual({ success: true, data: 'é'.repeat(2048) });
    for (let i = 0; i < 5; i++) await expect(complete()).resolves.toEqual({ success: false });
    await expect(complete()).resolves.toEqual({ success: true });
    controller.abort();
    await expect(complete()).resolves.toEqual({ success: false });
    expect(fetchMock).toHaveBeenCalledTimes(9);
    for (const call of fetchMock.mock.calls) expect(call).toEqual([
      '/api/agent/sessions/session%2Fone/command-completion/fixture%2Fopen',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(draft), signal: controller.signal }),
    ]);
  });

  it('keeps command discovery read-only and returns uncommitted resource reload diagnostics', async () => {
    const cwd = '/workspace', projectId = 'project & one';
    const palette = [{ name: 'build/docs', description: 'Build docs', source: 'prompt' }];
    const resource = { content: 'Build selected docs', source: 'prompt' };
    const reload = { generation: 1, loadedExtensions: ['prior'], committed: false, errors: [{ path: 'extension', message: 'invalid' }] };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(palette))
      .mockResolvedValueOnce(Response.json(resource)).mockResolvedValueOnce(Response.json(reload));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.getAgentPalette(cwd, projectId, 'session/one')).resolves.toEqual({ success: true, data: palette });
    await expect(api.getPaletteResource('prompt', 'build/docs', cwd, projectId)).resolves.toEqual({ success: true, data: resource });
    await expect(api.reloadAgentResources({ cwd, projectId })).resolves.toEqual({ success: true, data: reload });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/agent/palette?cwd=%2Fworkspace&projectId=project+%26+one&sessionId=session%2Fone', { credentials: 'same-origin', headers: {} }],
      ['/api/agent/palette/prompt/build%2Fdocs?cwd=%2Fworkspace&projectId=project+%26+one', { credentials: 'same-origin', headers: {} }],
      ['/api/agent/reload', expect.objectContaining({ method: 'POST', body: JSON.stringify({ cwd, projectId }) })],
    ]);
  });

  it('separates release-note reads from explicit scoped initialization and acknowledgement', async () => {
    const scope = { cwd: '/work one', projectId: 'project/one' };
    const note = { ...scope, key: 'plugin/one', receipt: 'current-receipt' };
    const route = '/api/plugins/release-notes';
    const status = { ...scope, truncated: false, packages: [] };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(status))
      .mockResolvedValueOnce(Response.json(status))
      .mockResolvedValueOnce(Response.json({ error: 'private fixture detail' }, { status: 409 }))
      .mockResolvedValueOnce(new Response('invalid json'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.pluginReleaseNotes(scope)).resolves.toEqual({ success: true, data: status });
    await expect(api.pluginReleaseNotes(scope, 'initialize')).resolves.toEqual({ success: true, data: status });
    const refused = { success: false, error: 'Release notes unavailable' };
    await expect(api.pluginReleaseNotes(note, 'acknowledge')).resolves.toEqual(refused);
    await expect(api.pluginReleaseNotes({})).resolves.toEqual(refused);
    expect(fetchMock.mock.calls).toEqual([
      [`${route}?cwd=%2Fwork+one&projectId=project%2Fone`, { credentials: 'same-origin', headers: {} }],
      [`${route}/initialize`, expect.objectContaining({ method: 'POST', body: JSON.stringify(scope) })],
      [`${route}/acknowledge`, expect.objectContaining({ method: 'POST', body: JSON.stringify(note) })],
      [route, { credentials: 'same-origin', headers: {} }],
    ]);
  });

  it('reports preparation and real transport progress for file uploads', async () => {
    const requests: Array<{ url: string; body: FormData; headers: Record<string, string> }> = [];
    let conflict = false;
    class MockXMLHttpRequest {
      status = conflict ? 409 : 201;
      responseText = JSON.stringify(conflict ? { error: 'Already exists.', code: 'FILE_EXISTS' }
        : { files: ['progress.txt'], collision: 'reject' });
      readonly headers: Record<string, string> = {};
      private listeners = new Map<string, () => void>();
      readonly upload = {
        addEventListener: (type: string, listener: (event: ProgressEvent) => void) => {
          if (type === 'progress') this.uploadProgress = listener;
        },
      };
      private uploadProgress?: (event: ProgressEvent) => void;
      private url = '';
      open(_method: string, url: string): void { this.url = url; }
      setRequestHeader(name: string, value: string): void { this.headers[name] = value; }
      addEventListener(type: string, listener: () => void): void { this.listeners.set(type, listener); }
      send(body: FormData): void {
        requests.push({ url: this.url, body, headers: this.headers });
        this.uploadProgress?.({ loaded: 512, total: 512, lengthComputable: true } as ProgressEvent);
        this.listeners.get('load')?.();
      }
      abort(): void { this.listeners.get('abort')?.(); }
      withCredentials = false;
    }
    vi.stubGlobal('XMLHttpRequest', MockXMLHttpRequest);
    setAuthToken('upload-token');
    const progress: string[] = [];
    const file = new File(['progress'], 'progress.txt');
    const read = vi.spyOn(file, 'arrayBuffer');

    const result = await uploadFiles('/workspace', '.', [file], {
      onProgress: value => progress.push(value.phase),
    });

    expect(result).toMatchObject({ success: true, data: { files: ['progress.txt'] } });
    expect(progress).toEqual(['preparing', 'preparing', 'uploading', 'complete']);
    expect(requests[0]?.headers.Authorization).toBe('Bearer upload-token');
    const { body, url, headers } = requests[0]!;
    expect(headers).not.toHaveProperty('Content-Type');
    expect(Object.fromEntries(new URL(url, 'http://localhost').searchParams)).toEqual({ cwd: '/workspace', path: '.', collision: 'reject' });
    expect(body.getAll('files')).toEqual([file]);
    expect(read).not.toHaveBeenCalled();
    const cancelled = await uploadFiles('/workspace', '.', [file], { signal: AbortSignal.abort() });
    expect(cancelled.success).toBe(false);
    expect(requests).toHaveLength(1);

    conflict = true;
    progress.length = 0;
    await expect(uploadFiles('/workspace', '.', [file], { onProgress: value => progress.push(value.phase) }))
      .resolves.toEqual({ success: false, error: 'Already exists.', code: 'FILE_EXISTS' });
    expect(progress).not.toContain('complete');
  });

});
