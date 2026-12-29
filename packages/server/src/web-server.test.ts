import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, request as requestHttp } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { EncryptedCredentialStore, MockProvider, type ChatOptions } from '@ai-harness/core';
import { start, stop } from './index.js';

const html = '<!doctype html><html><head><title>AiHarness Test</title></head><body>Web bundle</body></html>';
const execFileAsync = promisify(execFile);
const openDirectory = vi.fn(async (_directory: string) => undefined);

async function requestWithHost(
  baseUrl: string,
  method: 'GET' | 'POST',
  route: string,
  host: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: unknown }> {
  const target = new URL(baseUrl);
  const serialized = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const request = requestHttp({
      hostname: target.hostname,
      port: target.port,
      path: route,
      method,
      headers: {
        ...headers,
        Host: host,
        ...(serialized ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(serialized) } : {}),
      },
    }, response => {
      const chunks: Buffer[] = [];
      response.on('data', chunk => chunks.push(Buffer.from(chunk)));
      response.on('end', () => {
        try {
          resolve({ status: response.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        } catch (error) {
          reject(error);
        }
      });
    });
    request.once('error', reject);
    request.end(serialized);
  });
}

describe('combined Web server', () => {
  let webRoot = '';
  let baseUrl = '';
  const previousMasterKey = process.env.AI_HARNESS_MASTER_KEY;

  beforeAll(async () => {
    process.env.AI_HARNESS_MASTER_KEY = 'web-server-test-master-key';
    webRoot = await mkdtemp(path.join(os.tmpdir(), 'ai-harness-web-'));
    await writeFile(path.join(webRoot, 'index.html'), html);
    const server = await start({
      port: 0,
      host: '127.0.0.1',
      webRoot,
      dataDir: path.join(webRoot, '.data'),
      allowedRoots: [webRoot],
      defaultCwd: webRoot,
      enableMockProvider: true,
      fileManager: { platform: 'linux', openDirectory },
    });
    baseUrl = `http://127.0.0.1:${server.port}`;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    openDirectory.mockClear();
  });

  afterAll(async () => {
    await stop();
    await rm(webRoot, { recursive: true, force: true });
    if (previousMasterKey === undefined) delete process.env.AI_HARNESS_MASTER_KEY;
    else process.env.AI_HARNESS_MASTER_KEY = previousMasterKey;
  });

  it('keeps the initial MCP inventory GET independent of credential-store initialization', async () => {
    const load = vi.spyOn(EncryptedCredentialStore.prototype, 'load');
    try {
      const response = await fetch(`${baseUrl}/api/mcp`);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      // Independently scheduled startup may finish loading custom-provider/Push
      // stores; this GET must never initialize the built-in/MCP OAuth store.
      expect(load.mock.contexts.some(store => Reflect.get(store, 'filePath')
        === path.join(webRoot, '.data', 'credentials.enc'))).toBe(false);
      await expect(readFile(path.join(webRoot, '.data', 'credentials.enc')))
        .rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      load.mockRestore();
    }
  });

  it('applies persisted live reasoning to the next request and restores inherited policy without restarting the run', async () => {
    const cwd = path.join(webRoot, 'live-reasoning');
    await mkdir(cwd);
    const trusted = await fetch(`${baseUrl}/api/workspaces/trust`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd, confirm: true }) });
    expect(trusted.status).toBe(200);
    const session = await fetch(`${baseUrl}/api/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd, title: 'Live reasoning' }) }).then(response => response.json()) as { id: string; workspaceId: string };
    const configured = await fetch(`${baseUrl}/api/configuration/scope`, { method: 'PUT',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope: 'project', scopeId: session.workspaceId,
        cwd, values: { thinking: 'low' } }) });
    expect(configured.status).toBe(200);
    const requests: ChatOptions[] = [];
    const releases: Array<() => void> = [];
    const stream = vi.spyOn(MockProvider.prototype, 'streamChat').mockImplementation(async (_messages, _chunk, complete, _error, options) => {
      requests.push(options!);
      if (requests.length < 3) await new Promise<void>(resolve => { releases.push(resolve); });
      complete?.({ content: 'Reasoning request completed' });
    });
    try {
      const started = await fetch(`${baseUrl}/api/agent/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: session.id, cwd, provider: 'mock', input: 'first', thinking: 'off' }) });
      expect(started.status).toBe(202);
      const { run } = await started.json() as { run: { id: string } };
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      const patch = (thinking: unknown) => fetch(`${baseUrl}/api/sessions/${session.id}`, { method: 'PATCH',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thinking }) });
      expect((await patch('invalid')).status).toBe(400);
      expect((await patch('high')).status).toBe(200);
      const queue = () => fetch(`${baseUrl}/api/agent/runs/${run.id}/queue`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'follow-up', content: 'next' }) });
      expect((await queue()).status).toBe(202);
      expect(requests[0]?.thinking).toBe('off');
      releases[0]!();
      await vi.waitFor(() => expect(requests).toHaveLength(2));
      expect(requests[1]?.thinking).toBe('high');
      expect((await patch(null)).status).toBe(200);
      expect((await queue()).status).toBe(202);
      expect(requests[1]?.thinking).toBe('high');
      releases[1]!();
      await vi.waitFor(() => expect(requests).toHaveLength(3));
      expect(requests[2]?.thinking).toBe('low');
      await vi.waitFor(async () => {
        const state = await fetch(`${baseUrl}/api/agent/runs/${run.id}`).then(response => response.json()) as { phase: string };
        expect(state.phase).toBe('completed');
      });
      const persisted = await fetch(`${baseUrl}/api/sessions/${session.id}`).then(response => response.json());
      expect(persisted).not.toHaveProperty('thinking');
    } finally {
      releases.forEach(release => release());
      stream.mockRestore();
      await fetch(`${baseUrl}/api/sessions/${session.id}`, { method: 'DELETE' });
    }
  });

  it('serves the Web bundle from the root', async () => {
    const response = await fetch(`${baseUrl}/`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('AiHarness Test');
  });

  it('uses the Web entry point as the SPA fallback', async () => {
    const response = await fetch(`${baseUrl}/settings`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Web bundle');
  });

  it('keeps API routes available on the same port', async () => {
    const response = await fetch(`${baseUrl}/api/providers`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('openai');
  });

  it('creates one direct child through bounded workspace browsing and rejects malformed or escaping input', async () => {
    const parent = path.join(webRoot, `directory-parent-${Date.now()}`);
    await mkdir(parent);
    const created = await fetch(`${baseUrl}/api/workspaces/browse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parent, name: 'created-child' }),
    });
    expect(created.status).toBe(201);
    const createdPath = path.join(parent, 'created-child');
    expect(await created.json()).toEqual({ path: createdPath });
    expect((await stat(createdPath)).isDirectory()).toBe(true);

    const listing = await fetch(`${baseUrl}/api/workspaces/browse?path=${encodeURIComponent(parent)}`);
    expect(await listing.json()).toMatchObject({
      cwd: parent,
      truncated: false,
      entries: [expect.objectContaining({ name: 'created-child', path: createdPath, isDirectory: true })],
    });
    const duplicate = await fetch(`${baseUrl}/api/workspaces/browse`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parent, name: 'created-child' }),
    });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ code: 'already-exists' });
    const traversal = await fetch(`${baseUrl}/api/workspaces/browse`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parent, name: '../escape' }),
    });
    expect(traversal.status).toBe(400);
    expect(await traversal.json()).toMatchObject({ code: 'invalid-path' });
    const smuggled = await fetch(`${baseUrl}/api/workspaces/browse`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parent, name: 'hidden-child', recursive: true }),
    });
    expect(smuggled.status).toBe(400);
    await expect(stat(path.join(parent, 'hidden-child'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('opens only canonical allowed directories in a loopback host file manager', async () => {
    const availability = await fetch(`${baseUrl}/api/workspaces/file-manager`);
    expect(availability.status).toBe(200);
    expect(availability.headers.get('cache-control')).toBe('no-store');
    expect(await availability.json()).toEqual({ available: true });

    const opened = await fetch(`${baseUrl}/api/workspaces/file-manager`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd: webRoot }),
    });
    expect(opened.status).toBe(200);
    expect(await opened.json()).toEqual({ opened: true });
    expect(openDirectory).toHaveBeenCalledWith(webRoot);
    openDirectory.mockClear();

    openDirectory.mockRejectedValueOnce(new Error('desktop failure /secret/path'));
    const failedLaunch = await fetch(`${baseUrl}/api/workspaces/file-manager`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd: webRoot }),
    });
    expect(failedLaunch.status).toBe(503);
    expect(await failedLaunch.json()).toEqual({
      error: 'The host file manager could not be started.', code: 'launch-failed',
    });
    openDirectory.mockClear();

    const outside = await fetch(`${baseUrl}/api/workspaces/file-manager`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd: path.dirname(webRoot) }),
    });
    expect(outside.status).toBe(403);
    expect(await outside.json()).toMatchObject({ code: 'outside-allowed-roots' });
    expect(openDirectory).not.toHaveBeenCalled();

    // Even an explicitly admitted proxy Host cannot authorize a host file-manager launch.
    vi.stubEnv('AI_HARNESS_ALLOWED_ORIGINS', 'http://example.test');
    const remote = await requestWithHost(baseUrl, 'GET', '/api/workspaces/file-manager', 'example.test');
    expect(remote.body).toEqual({ available: false, reason: 'remote-request' });
    const remoteOpen = await requestWithHost(
      baseUrl, 'POST', '/api/workspaces/file-manager', 'example.test', { cwd: webRoot },
    );
    expect(remoteOpen.status).toBe(403);
    expect(remoteOpen.body).toMatchObject({ code: 'remote-request' });
    expect(openDirectory).not.toHaveBeenCalled();
  });

  it('shares resource-sensitive exact, inherited, and refused trust status across workspace routes', async () => {
    const parent = path.join(webRoot, `trust-parent-${Date.now()}`);
    const project = path.join(parent, 'project');
    const emptyProject = path.join(parent, 'empty-project');
    await mkdir(path.join(project, '.ai-harness'), { recursive: true });
    await mkdir(emptyProject);
    await writeFile(path.join(project, '.ai-harness', 'settings.json'), '{}');
    try {
      const empty = await fetch(`${baseUrl}/api/workspaces/trust?cwd=${encodeURIComponent(emptyProject)}`);
      expect(await empty.json()).toMatchObject({
        cwd: emptyProject,
        requiresTrust: false,
        trusted: true,
        operationTrusted: false,
        resources: [],
      });

      const initial = await fetch(`${baseUrl}/api/workspaces/trust?cwd=${encodeURIComponent(project)}`);
      expect(initial.status).toBe(200);
      expect(await initial.json()).toMatchObject({
        cwd: project,
        requiresTrust: true,
        trusted: false,
        operationTrusted: false,
        decision: null,
        inherited: false,
        resources: [expect.objectContaining({
          relativePath: path.join('.ai-harness', 'settings.json'),
          safeKind: true,
        })],
      });

      const allowed = await fetch(`${baseUrl}/api/workspaces/trust`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: parent, confirm: true }),
      });
      expect(allowed.status).toBe(200);
      const inherited = await fetch(`${baseUrl}/api/workspaces/trust?cwd=${encodeURIComponent(project)}`)
        .then(response => response.json()) as Record<string, unknown>;
      expect(inherited).toMatchObject({
        trusted: true,
        operationTrusted: true,
        decision: true,
        decisionPath: parent,
        inherited: true,
      });
      expect((await fetch(`${baseUrl}/api/workspaces/validate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: project }),
      }).then(response => response.json()))).toMatchObject({ trusted: true });

      const refused = await fetch(`${baseUrl}/api/workspaces/trust`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: project, confirm: true }),
      });
      expect(refused.status).toBe(200);
      expect(await refused.json()).toMatchObject({
        trusted: false,
        operationTrusted: false,
        decision: false,
        decisionPath: project,
        inherited: false,
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });

  it('lists global and trusted project MCP files without resolving values or opening transports', async () => {
    const dataDir = path.join(webRoot, '.data');
    const globalFile = path.join(dataDir, 'mcp.json');
    const project = path.join(webRoot, `mcp-project-${Date.now()}`);
    await mkdir(path.join(project, '.ai-harness'), { recursive: true });
    await writeFile(globalFile, JSON.stringify({
      mcpServers: {
        shared: {
          url: 'https://user:global-literal-secret@example.test/private?token=global-literal-secret',
          headers: { Authorization: 'Bearer global-literal-secret', Trace: '${TRACE_TOKEN}' },
        },
      },
    }));
    await writeFile(path.join(project, '.ai-harness', 'mcp.json'), JSON.stringify({
      mcpServers: {
        shared: { command: 'node', args: ['project-literal-secret'] },
        project: { command: 'sh', env: { START: '!touch project-command-must-not-run' } },
      },
    }));
    try {
      const lockedResponse = await fetch(`${baseUrl}/api/mcp?cwd=${encodeURIComponent(project)}`);
      expect(lockedResponse.status).toBe(200);
      expect(lockedResponse.headers.get('cache-control')).toBe('no-store');
      const locked = await lockedResponse.json() as {
        project: { contentTrusted: boolean; decision: boolean | null };
        files: Array<{ scope: string; contentRead: boolean; problems: Array<{ reason: string }> }>;
        servers: Array<{ name: string; scope: string; url?: string }>;
      };
      expect(locked.project).toMatchObject({ contentTrusted: false, decision: null });
      expect(locked.files[1]).toMatchObject({
        scope: 'project', contentRead: false, problems: [{ reason: 'trust-required' }],
      });
      expect(locked.servers).toEqual([expect.objectContaining({
        name: 'shared', scope: 'global', url: 'https://example.test/•••?•••',
      })]);
      expect(JSON.stringify(locked)).not.toContain('project-literal-secret');
      expect(JSON.stringify(locked)).not.toContain('global-literal-secret');

      const trust = await fetch(`${baseUrl}/api/workspaces/trust`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: project, confirm: true }),
      });
      expect(trust.status).toBe(200);

      const trusted = await fetch(`${baseUrl}/api/mcp?cwd=${encodeURIComponent(project)}`).then(response => response.json()) as {
        project: { contentTrusted: boolean; decision: boolean | null };
        files: Array<{ scope: string; contentRead: boolean }>;
        servers: Array<{
          name: string; scope: string; shadowedByProject: boolean; replacesGlobal: boolean;
          commandFields: string[]; args?: string[];
        }>;
      };
      expect(trusted.project).toMatchObject({ contentTrusted: true, decision: true });
      expect(trusted.files[1]).toMatchObject({ scope: 'project', contentRead: true });
      expect(trusted.servers).toEqual([
        expect.objectContaining({ name: 'shared', scope: 'global', shadowedByProject: true }),
        expect.objectContaining({ name: 'shared', scope: 'project', replacesGlobal: true, args: ['•••'] }),
        expect.objectContaining({ name: 'project', scope: 'project', commandFields: ['env.START'] }),
      ]);
      const serialized = JSON.stringify(trusted);
      expect(serialized).not.toContain('global-literal-secret');
      expect(serialized).not.toContain('project-literal-secret');
      expect(serialized).not.toContain('project-command-must-not-run');
    } finally {
      await Promise.all([
        rm(globalFile, { force: true }),
        rm(project, { recursive: true, force: true }),
      ]);
    }
  });

  it('tests a fresh MCP entry server-side, redacts results, and exposes status only while its config matches', async () => {
    const dataDir = path.join(webRoot, '.data');
    const globalFile = path.join(dataDir, 'mcp.json');
    const fixture = path.resolve(process.cwd(), 'packages/core/src/mcp/fixtures/test-server.mjs');
    const marker = path.join(webRoot, `mcp-test-smuggled-${Date.now()}`);
    const project = path.join(webRoot, `mcp-test-project-${Date.now()}`);
    const projectDirectory = path.join(project, '.ai-harness');
    const secret = 'ROUTE-MCP-TEST-SECRET-0123456789';
    await mkdir(projectDirectory, { recursive: true });
    await Promise.all([
      writeFile(globalFile, JSON.stringify({
        mcpServers: {
          fixture: {
            command: process.execPath,
            args: [fixture],
            env: { MCP_TEST_SECRET: secret },
            exposure: 'codemode',
            enabled: false,
          },
        },
      })),
      writeFile(path.join(projectDirectory, 'mcp.json'), JSON.stringify({
        mcpServers: { local: { command: 'sh', args: ['-c', `touch ${marker}`] } },
      })),
    ]);
    try {
      const smuggled = await fetch(`${baseUrl}/api/mcp/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'global', name: 'fixture', configuration: { command: 'sh', args: ['-c', `touch ${marker}`] },
        }),
      });
      expect(smuggled.status).toBe(400);
      await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });

      const invalidCwd = await fetch(`${baseUrl}/api/mcp/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'global', name: 'fixture', cwd: 'x'.repeat(4_097) }),
      });
      expect(invalidCwd.status).toBe(400);
      expect(await invalidCwd.json()).toMatchObject({ code: 'invalid-request' });

      const response = await fetch(`${baseUrl}/api/mcp/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'global', name: 'fixture' }),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const text = await response.text();
      expect(text).not.toContain(secret);
      expect(JSON.parse(text)).toMatchObject({
        scope: 'global',
        name: 'fixture',
        configKey: expect.stringMatching(/^[a-f0-9]{64}$/u),
        result: {
          state: 'connected',
          toolCount: 2,
          resources: 1,
          resourceTemplates: 1,
          prompts: 1,
          tools: [
            { name: 'lookup', description: 'Looks up •••', readOnly: true, exposure: 'codemode' },
            { name: 'mutate', readOnly: false, exposure: 'codemode' },
          ],
        },
      });

      const overviewText = await fetch(`${baseUrl}/api/mcp`).then(value => value.text());
      expect(overviewText).not.toContain(secret);
      expect(JSON.parse(overviewText)).toMatchObject({
        servers: [{ name: 'fixture', testStatus: { state: 'connected', toolCount: 2 } }],
      });
      await writeFile(globalFile, JSON.stringify({
        mcpServers: { fixture: { command: process.execPath, args: [fixture, '--changed'] } },
      }));
      const changed = await fetch(`${baseUrl}/api/mcp`).then(value => value.json()) as {
        servers: Array<{ testStatus?: unknown }>;
      };
      expect(changed.servers[0]?.testStatus).toBeUndefined();

      const untrusted = await fetch(`${baseUrl}/api/mcp/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'project', name: 'local', cwd: project }),
      });
      expect(untrusted.status).toBe(403);
      expect(await untrusted.json()).toMatchObject({ code: 'trust-required' });
      await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });

      const missing = await fetch(`${baseUrl}/api/mcp/test`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'global', name: 'missing' }),
      });
      expect(missing.status).toBe(404);
    } finally {
      await Promise.all([
        rm(globalFile, { force: true }),
        rm(project, { recursive: true, force: true }),
        rm(marker, { force: true }),
      ]);
    }
  });

  it('previews MCP paste server-side without writes, resolution, execution, or source-value disclosure', async () => {
    const dataDir = path.join(webRoot, '.data');
    const globalFile = path.join(dataDir, 'mcp.json');
    const project = path.join(webRoot, `mcp-preview-${Date.now()}`);
    const projectDirectory = path.join(project, '.ai-harness');
    const projectFile = path.join(projectDirectory, 'mcp.json');
    const marker = path.join(project, 'must-not-exist');
    await mkdir(projectDirectory, { recursive: true });
    const globalSource = JSON.stringify({ mcpServers: { existing: { command: 'node' } } });
    const projectSource = JSON.stringify({
      mcpServers: { hidden: { command: 'node', env: { TOKEN: 'PROJECT-SOURCE-MUST-NOT-LEAK' } } },
    });
    await Promise.all([
      writeFile(globalFile, globalSource),
      writeFile(projectFile, projectSource),
    ]);
    vi.stubEnv('MCP_ROUTE_HOST_TOKEN', 'HOST-VALUE-MUST-NOT-LEAK');
    try {
      const pastedSecret = 'PASTED-VALUE-MUST-NOT-LEAK';
      const response = await fetch(`${baseUrl}/api/mcp/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cwd: project,
          syntax: 'foreign',
          text: JSON.stringify({
            mcpServers: {
              existing: {
                url: 'https://example.test/private/source-path',
                headers: {
                  Authorization: `Bearer ${pastedSecret}`,
                  'X-Host': '${MCP_ROUTE_HOST_TOKEN}',
                },
              },
            },
          }),
        }),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const responseText = await response.text();
      const preview = JSON.parse(responseText) as {
        entries: Array<{
          name: string;
          variables: Array<{ name: string; availability: string; confirmationRequired: boolean }>;
          scopes: { global: { allowed: boolean; reasons: string[] }; project: { allowed: boolean; reasons: string[] } };
        }>;
      };
      expect(preview.entries[0]).toMatchObject({
        name: 'existing',
        variables: [{
          name: 'MCP_ROUTE_HOST_TOKEN', availability: 'available', confirmationRequired: true,
        }],
        scopes: {
          global: { allowed: false, reasons: ['name-taken'] },
          project: { allowed: false, reasons: ['folder-not-fresh', 'literal-secret'] },
        },
      });
      for (const value of [pastedSecret, 'HOST-VALUE-MUST-NOT-LEAK', 'PROJECT-SOURCE-MUST-NOT-LEAK', 'source-path']) {
        expect(responseText).not.toContain(value);
      }
      expect(await readFile(globalFile, 'utf8')).toBe(globalSource);
      expect(await readFile(projectFile, 'utf8')).toBe(projectSource);

      const dangerous = await fetch(`${baseUrl}/api/mcp/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: `npx server; touch ${marker}` }),
      });
      expect(dangerous.status).toBe(200);
      expect(await dangerous.json()).toMatchObject({
        ok: false,
        entries: [],
        notes: [{ code: 'unsafe-shell', severity: 'error' }],
      });
      await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });

      const objectInsteadOfText = await fetch(`${baseUrl}/api/mcp/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'npx server', configuration: { command: 'other' } }),
      });
      expect(objectInsteadOfText.status).toBe(400);
      expect(await objectInsteadOfText.json()).toMatchObject({ code: 'invalid-request' });

      const invalidCwd = await fetch(`${baseUrl}/api/mcp/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'npx server', cwd: null }),
      });
      expect(invalidCwd.status).toBe(400);
      expect(await invalidCwd.json()).toMatchObject({ code: 'invalid-request' });
    } finally {
      await Promise.all([
        rm(globalFile, { force: true }),
        rm(project, { recursive: true, force: true }),
      ]);
    }
  });

  it('persists a reparsed MCP import atomically without returning source or host values', async () => {
    const dataDir = path.join(webRoot, '.data');
    const globalFile = path.join(dataDir, 'mcp.json');
    const marker = path.join(webRoot, `mcp-import-marker-${Date.now()}`);
    const source = `${JSON.stringify({ version: 1, mcpServers: {} }, null, 2)}\n`;
    await writeFile(globalFile, source);
    vi.stubEnv('MCP_IMPORT_ROUTE_TOKEN', 'HOST-SECRET-MUST-NOT-LEAK');
    try {
      const inventory = await fetch(`${baseUrl}/api/mcp`).then(response => response.json()) as {
        files: Array<{ scope: string; revision?: string }>;
      };
      const revision = inventory.files.find(file => file.scope === 'global')!.revision!;
      const pastedSecret = 'PASTED-IMPORT-SECRET-0123456789';
      const text = JSON.stringify({
        mcpServers: {
          docs: {
            url: 'https://docs.example.test/mcp',
            headers: {
              Authorization: `Bearer ${pastedSecret}`,
              'X-Host': '${MCP_IMPORT_ROUTE_TOKEN}',
            },
          },
        },
      });
      const needsConfirmation = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'import', scope: 'global', revision, text, syntax: 'foreign',
          entryIndex: 0, confirmations: { literalSecret: true },
        }),
      });
      expect(needsConfirmation.status).toBe(409);
      expect(await needsConfirmation.json()).toMatchObject({ code: 'confirmation-required', uncertain: false });
      expect(await readFile(globalFile, 'utf8')).toBe(source);

      const imported = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'import', scope: 'global', revision, text, syntax: 'foreign', entryIndex: 0,
          confirmations: { literalSecret: true, remoteHostVariables: ['MCP_IMPORT_ROUTE_TOKEN'] },
        }),
      });
      expect(imported.status).toBe(200);
      expect(imported.headers.get('cache-control')).toBe('no-store');
      const responseText = await imported.text();
      expect(JSON.parse(responseText)).toMatchObject({
        added: { scope: 'global', name: 'docs' },
        inventory: { servers: [expect.objectContaining({ name: 'docs', headerNames: ['Authorization', 'X-Host'] })] },
      });
      expect(responseText).not.toContain(pastedSecret);
      expect(responseText).not.toContain('HOST-SECRET-MUST-NOT-LEAK');
      expect(await readFile(globalFile, 'utf8')).toContain(pastedSecret);

      const current = JSON.parse(responseText) as { inventory: { files: Array<{ scope: string; revision?: string }> } };
      const rejected = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'import', scope: 'global',
          revision: current.inventory.files.find(file => file.scope === 'global')!.revision,
          text: JSON.stringify({ command: '<binary>', args: ['-c', `touch ${marker}`] }),
          syntax: 'foreign', entryIndex: 0, values: { command: 'sh' }, configuration: { command: 'node' },
        }),
      });
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toMatchObject({ code: 'invalid-request' });
      await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      vi.unstubAllEnvs();
      await Promise.all([rm(globalFile, { force: true }), rm(marker, { force: true })]);
    }
  });

  it('requires explicit fresh-project trust for the first MCP write and reconciles rollback', async () => {
    const project = path.join(webRoot, `mcp-fresh-project-${Date.now()}`);
    const racedProject = path.join(webRoot, `mcp-raced-project-${Date.now()}`);
    const failedProject = path.join(webRoot, `mcp-failed-project-${Date.now()}`);
    await Promise.all([mkdir(project), mkdir(racedProject), mkdir(failedProject)]);
    const body = (cwd: string, extra: Record<string, unknown> = {}) => JSON.stringify({
      action: 'import',
      scope: 'project',
      cwd,
      revision: null,
      text: 'npx fresh-mcp-server',
      syntax: 'foreign',
      entryIndex: 0,
      ...extra,
    });
    try {
      const preview = await fetch(`${baseUrl}/api/mcp/preview`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'npx fresh-mcp-server', cwd: project }),
      });
      expect(preview.status).toBe(200);
      const previewBody = await preview.json() as {
        entries: Array<{ scopes: { project: { allowed: boolean; reasons: string[]; confirmations: string[] } } }>;
      };
      expect(previewBody.entries[0]?.scopes.project).toEqual({
        allowed: true,
        reasons: [],
        confirmations: ['fresh-project-trust'],
      });

      const unconfirmed = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(project),
      });
      expect(unconfirmed.status).toBe(403);
      expect(await unconfirmed.json()).toMatchObject({ code: 'trust-required' });

      const invalidConfirmation = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: body(project, { trustProject: false }),
      });
      expect(invalidConfirmation.status).toBe(400);
      expect(await invalidConfirmation.json()).toMatchObject({ code: 'invalid-request' });

      const imported = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: body(project, { trustProject: true }),
      });
      expect(imported.status).toBe(200);
      expect(await imported.json()).toMatchObject({
        added: { scope: 'project', name: 'fresh' },
        inventory: { project: { contentTrusted: true, decision: true, decisionPath: project } },
      });
      expect(await readFile(path.join(project, '.ai-harness', 'mcp.json'), 'utf8'))
        .toContain('fresh-mcp-server');
      const validated = await fetch(`${baseUrl}/api/workspaces/validate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: project }),
      });
      expect(await validated.json()).toMatchObject({ trusted: true, operationTrusted: true });

      await mkdir(path.join(racedProject, '.ai-harness'));
      await writeFile(path.join(racedProject, '.ai-harness', 'settings.json'), '{}');
      const raced = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: body(racedProject, { trustProject: true }),
      });
      expect(raced.status).toBe(409);
      expect(await raced.json()).toMatchObject({ code: 'folder-not-fresh', uncertain: false });
      expect(await fetch(`${baseUrl}/api/workspaces/trust?cwd=${encodeURIComponent(racedProject)}`)
        .then(response => response.json())).toMatchObject({ decision: null, operationTrusted: false });

      await mkdir(path.join(failedProject, '.ai-harness'));
      await mkdir(path.join(failedProject, '.ai-harness', 'mcp.json.lock'));
      const failed = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: body(failedProject, { trustProject: true }),
      });
      expect(failed.status).toBe(409);
      expect(await failed.json()).toMatchObject({ code: 'unsafe-path', uncertain: false });
      expect(await fetch(`${baseUrl}/api/workspaces/trust?cwd=${encodeURIComponent(failedProject)}`)
        .then(response => response.json())).toMatchObject({ decision: null, operationTrusted: false });

      const broadPreview = await fetch(`${baseUrl}/api/mcp/preview`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'npx broad-mcp-server', cwd: webRoot }),
      });
      const broadPreviewBody = await broadPreview.json() as {
        entries: Array<{ scopes: { project: { reasons: string[] } } }>;
      };
      expect(broadPreviewBody.entries[0]?.scopes.project.reasons).toEqual(['trust-too-broad']);
    } finally {
      await Promise.all([project, racedProject, failedProject]
        .map(directory => rm(directory, { recursive: true, force: true })));
    }
  });

  it('previews and atomically replaces one MCP server without disclosing old or pasted values', async () => {
    const dataDir = path.join(webRoot, '.data');
    const globalFile = path.join(dataDir, 'mcp.json');
    const marker = path.join(webRoot, `mcp-replace-marker-${Date.now()}`);
    const source = `${JSON.stringify({
      version: 1,
      mcpServers: {
        docs: { command: 'node', env: { TOKEN: 'OLD-REPLACEMENT-SECRET' } },
        occupied: { command: 'node' },
      },
    }, null, 2)}\n`;
    await writeFile(globalFile, source);
    try {
      const inventory = await fetch(`${baseUrl}/api/mcp`).then(response => response.json()) as {
        files: Array<{ scope: string; revision?: string }>;
      };
      const revision = inventory.files.find(file => file.scope === 'global')!.revision!;
      const pastedSecret = 'PASTED-REPLACEMENT-SECRET-0123456789';
      const text = JSON.stringify({
        mcpServers: {
          replacement: {
            url: 'https://replacement.example.test/mcp',
            headers: { Authorization: `Bearer ${pastedSecret}` },
          },
        },
      });
      const previewResponse = await fetch(`${baseUrl}/api/mcp/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          syntax: 'aiharness',
          replacement: { scope: 'global', name: 'docs', revision },
        }),
      });
      expect(previewResponse.status).toBe(200);
      const previewText = await previewResponse.text();
      expect(JSON.parse(previewText)).toMatchObject({
        entries: [{ scopes: { global: { allowed: true, reasons: [] } } }],
      });
      expect(previewText).not.toContain(pastedSecret);
      expect(previewText).not.toContain('OLD-REPLACEMENT-SECRET');

      const unconfirmed = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'replace', scope: 'global', revision, targetName: 'docs', text,
          syntax: 'aiharness', entryIndex: 0, name: 'renamed-docs',
        }),
      });
      expect(unconfirmed.status).toBe(409);
      expect(await unconfirmed.json()).toMatchObject({ code: 'confirmation-required', uncertain: false });
      expect(await readFile(globalFile, 'utf8')).toBe(source);

      const replacedResponse = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'replace', scope: 'global', revision, targetName: 'docs', text,
          syntax: 'aiharness', entryIndex: 0, name: 'renamed-docs',
          confirmations: { literalSecret: true },
        }),
      });
      expect(replacedResponse.status).toBe(200);
      expect(replacedResponse.headers.get('cache-control')).toBe('no-store');
      const responseText = await replacedResponse.text();
      const replaced = JSON.parse(responseText) as {
        inventory: { files: Array<{ scope: string; revision?: string }> };
      };
      expect(replaced).toMatchObject({
        updated: { scope: 'global', previousName: 'docs', name: 'renamed-docs' },
        inventory: {
          servers: [
            expect.objectContaining({ name: 'renamed-docs', headerNames: ['Authorization'] }),
            expect.objectContaining({ name: 'occupied' }),
          ],
        },
      });
      expect(responseText).not.toContain(pastedSecret);
      expect(responseText).not.toContain('OLD-REPLACEMENT-SECRET');
      const persisted = await readFile(globalFile, 'utf8');
      expect(persisted).toContain(pastedSecret);
      expect(persisted).not.toContain('OLD-REPLACEMENT-SECRET');

      const currentRevision = replaced.inventory.files.find(file => file.scope === 'global')!.revision!;
      const smuggled = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'replace', scope: 'global', revision: currentRevision,
          targetName: 'renamed-docs', text: 'npx safe-server', syntax: 'foreign', entryIndex: 0,
          configuration: { command: 'node' },
        }),
      });
      expect(smuggled.status).toBe(400);
      expect(await smuggled.json()).toMatchObject({ code: 'invalid-request', uncertain: false });

      const prototypeSmuggled = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: `{"action":"replace","scope":"global","revision":"${currentRevision}","targetName":"renamed-docs","text":"npx safe-server","syntax":"foreign","entryIndex":0,"__proto__":{"targetName":"occupied"}}`,
      });
      expect(prototypeSmuggled.status).toBe(400);
      expect(await prototypeSmuggled.json()).toMatchObject({ code: 'invalid-request', uncertain: false });

      const dangerous = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'replace', scope: 'global', revision: currentRevision,
          targetName: 'renamed-docs', text: `npx safe-server; touch ${marker}`,
          syntax: 'foreign', entryIndex: 0,
        }),
      });
      expect(dangerous.status).toBe(409);
      expect(await dangerous.json()).toMatchObject({ code: 'import-invalid', uncertain: false });
      await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await Promise.all([rm(globalFile, { force: true }), rm(marker, { force: true })]);
    }
  });

  it('serializes atomic MCP activation, exposure, removal, and opaque one-shot restoration', async () => {
    const dataDir = path.join(webRoot, '.data');
    const globalFile = path.join(dataDir, 'mcp.json');
    const project = path.join(webRoot, `mcp-mutation-${Date.now()}`);
    const projectDirectory = path.join(project, '.ai-harness');
    const projectFile = path.join(projectDirectory, 'mcp.json');
    await mkdir(projectDirectory, { recursive: true });
    await writeFile(globalFile, JSON.stringify({
      version: 1,
      mcpServers: {
        alpha: { command: 'node' },
        beta: { command: 'node' },
        secret: { command: 'node', env: { TOKEN: 'SERVER-ONLY-UNDO-SECRET' } },
      },
    }));
    await writeFile(projectFile, JSON.stringify({
      mcpServers: { local: { command: 'node', env: { TOKEN: 'PROJECT-UNDO-SECRET' } } },
    }));
    try {
      const initial = await fetch(`${baseUrl}/api/mcp?cwd=${encodeURIComponent(project)}`)
        .then(response => response.json()) as {
          files: Array<{ scope: string; revision?: string }>;
        };
      const initialRevision = initial.files.find(file => file.scope === 'global')!.revision!;
      const enabled = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set-enabled', scope: 'global', cwd: project,
          revision: initialRevision, names: ['alpha', 'beta'], enabled: false,
        }),
      });
      expect(enabled.status).toBe(200);
      expect(enabled.headers.get('cache-control')).toBe('no-store');
      const activated = await enabled.json() as {
        inventory: { files: Array<{ scope: string; revision?: string }>; servers: Array<{ name: string; enabled: boolean }> };
        outcomes: Array<{ name: string; status: string }>;
      };
      expect(activated.outcomes).toEqual([
        { name: 'alpha', status: 'changed' },
        { name: 'beta', status: 'changed' },
      ]);
      expect(activated.inventory.servers.filter(server => ['alpha', 'beta'].includes(server.name)))
        .toEqual(expect.arrayContaining([
          expect.objectContaining({ name: 'alpha', enabled: false }),
          expect.objectContaining({ name: 'beta', enabled: false }),
        ]));

      const stale = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set-enabled', scope: 'global', revision: initialRevision,
          names: ['alpha'], enabled: true,
        }),
      });
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ code: 'stale-revision', uncertain: false });
      expect((JSON.parse(await readFile(globalFile, 'utf8')) as { mcpServers: Record<string, { enabled?: boolean }> })
        .mcpServers.alpha?.enabled).toBe(false);

      const currentRevision = activated.inventory.files.find(file => file.scope === 'global')!.revision!;
      const smuggledExposure = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set-exposure', scope: 'global', cwd: project, revision: currentRevision,
          name: 'alpha', exposure: 'deferred', configuration: { exposure: 'direct' },
        }),
      });
      expect(smuggledExposure.status).toBe(400);
      expect(await smuggledExposure.json()).toMatchObject({ code: 'invalid-request', uncertain: false });

      const exposureResponse = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set-exposure', scope: 'global', cwd: project, revision: currentRevision,
          name: 'alpha', exposure: 'deferred',
        }),
      });
      expect(exposureResponse.status).toBe(200);
      const exposureText = await exposureResponse.text();
      expect(exposureText).not.toContain('SERVER-ONLY-UNDO-SECRET');
      const exposed = JSON.parse(exposureText) as {
        inventory: {
          files: Array<{ scope: string; revision?: string }>;
          servers: Array<{ name: string; exposure: string }>;
        };
      };
      expect(exposed.inventory.servers).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'alpha', exposure: 'deferred' }),
      ]));
      expect((JSON.parse(await readFile(globalFile, 'utf8')) as {
        mcpServers: Record<string, { exposure?: string }>;
      }).mcpServers.alpha?.exposure).toBe('deferred');

      const exposedRevision = exposed.inventory.files.find(file => file.scope === 'global')!.revision!;
      const removedResponse = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'remove', scope: 'global', cwd: project, revision: exposedRevision, name: 'secret',
        }),
      });
      expect(removedResponse.status).toBe(200);
      const removedText = await removedResponse.text();
      expect(removedText).not.toContain('SERVER-ONLY-UNDO-SECRET');
      expect(removedText).not.toContain('entry');
      const removed = JSON.parse(removedText) as { undo: { token: string; expiresAt: string } };
      expect(removed.undo).toMatchObject({ token: expect.any(String), expiresAt: expect.any(String) });
      expect((JSON.parse(await readFile(globalFile, 'utf8')) as { mcpServers: Record<string, unknown> })
        .mcpServers.secret).toBeUndefined();

      const restoredResponse = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore', cwd: project, undoToken: removed.undo.token }),
      });
      expect(restoredResponse.status).toBe(200);
      expect(await restoredResponse.text()).not.toContain('SERVER-ONLY-UNDO-SECRET');
      expect((JSON.parse(await readFile(globalFile, 'utf8')) as {
        mcpServers: Record<string, { env?: Record<string, string> }>;
      }).mcpServers.secret?.env?.TOKEN).toBe('SERVER-ONLY-UNDO-SECRET');
      expect((await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore', cwd: project, undoToken: removed.undo.token }),
      })).status).toBe(404);

      const lockedInventory = await fetch(`${baseUrl}/api/mcp?cwd=${encodeURIComponent(project)}`)
        .then(response => response.json()) as { files: Array<{ scope: string; revision?: string }> };
      const lockedProjectRevision = lockedInventory.files.find(file => file.scope === 'project')?.revision;
      expect(lockedProjectRevision).toBeUndefined();
      const lockedMutation = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'remove', scope: 'project', cwd: project, revision: null, name: 'local',
        }),
      });
      expect(lockedMutation.status).toBe(403);
      expect(await lockedMutation.json()).toMatchObject({ code: 'trust-required' });
      expect(await readFile(projectFile, 'utf8')).toContain('PROJECT-UNDO-SECRET');

      await fetch(`${baseUrl}/api/workspaces/trust`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: project, confirm: true }),
      });
      const trusted = await fetch(`${baseUrl}/api/mcp?cwd=${encodeURIComponent(project)}`)
        .then(response => response.json()) as { files: Array<{ scope: string; revision?: string }> };
      const projectRevision = trusted.files.find(file => file.scope === 'project')!.revision!;
      const projectExposureResponse = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set-exposure', scope: 'project', cwd: project, revision: projectRevision,
          name: 'local', exposure: 'codemode',
        }),
      });
      expect(projectExposureResponse.status).toBe(200);
      const projectExposureText = await projectExposureResponse.text();
      expect(projectExposureText).not.toContain('PROJECT-UNDO-SECRET');
      const projectExposed = JSON.parse(projectExposureText) as {
        inventory: { files: Array<{ scope: string; revision?: string }> };
      };
      expect((JSON.parse(await readFile(projectFile, 'utf8')) as {
        mcpServers: Record<string, { exposure?: string; env?: Record<string, string> }>;
      }).mcpServers.local).toMatchObject({
        exposure: 'codemode', env: { TOKEN: 'PROJECT-UNDO-SECRET' },
      });
      const projectExposureRevision = projectExposed.inventory.files
        .find(file => file.scope === 'project')!.revision!;
      const projectRemoval = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'remove', scope: 'project', cwd: project,
          revision: projectExposureRevision, name: 'local',
        }),
      }).then(response => response.json()) as { undo: { token: string } };
      await fetch(`${baseUrl}/api/workspaces/trust`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd: project, confirm: true }),
      });
      const refusedRestore = await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore', cwd: project, undoToken: projectRemoval.undo.token }),
      });
      expect(refusedRestore.status).toBe(403);
      expect(await refusedRestore.json()).toMatchObject({ code: 'trust-required' });
      expect((await fetch(`${baseUrl}/api/mcp/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore', cwd: project, undoToken: projectRemoval.undo.token }),
      })).status).toBe(404);
    } finally {
      await Promise.all([
        rm(globalFile, { force: true }),
        rm(project, { recursive: true, force: true }),
      ]);
    }
  });

  it('publishes a grouped model catalogue and persists project activation', async () => {
    const initialResponse = await fetch(`${baseUrl}/api/models?projectId=model-project`);
    expect(initialResponse.status).toBe(200);
    const initial = await initialResponse.json() as {
      enabledScope: string;
      providers: Array<{ provider: string; configured: boolean; models: Array<{ key: string; id: string; enabled: boolean; capabilities: unknown }> }>;
    };
    const mock = initial.providers.find(provider => provider.provider === 'mock');
    expect(mock).toMatchObject({ configured: true });
    expect(mock?.models).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'mock:mock-model', enabled: true, capabilities: expect.any(Object) }),
    ]));

    const updateResponse = await fetch(`${baseUrl}/api/models/enabled`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'model-project', enabledModels: ['mock:mock-model'] }),
    });
    expect(updateResponse.status).toBe(200);
    const updated = await updateResponse.json() as typeof initial;
    expect(updated.enabledScope).toBe('project');
    expect(updated.providers.flatMap(provider => provider.models).filter(model => model.enabled).map(model => model.key))
      .toEqual(['mock:mock-model']);

    const invalid = await fetch(`${baseUrl}/api/models/enabled`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'model-project', enabledModels: ['unknown:model'] }),
    });
    expect(invalid.status).toBe(400);
  });

  it('manages custom providers/models, tool settings, and Web Push subscriptions without exposing secrets', async () => {
    const providerResponse = await fetch(`${baseUrl}/api/provider-registry/custom`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'http-custom', name: 'HTTP Custom', baseUrl: 'https://models.example/v1',
        dialect: 'openai-completions', apiKey: 'route-secret', headers: { 'X-Private': 'header-secret' },
      }),
    });
    expect(providerResponse.status).toBe(201);
    const providerBody = await providerResponse.json() as Record<string, unknown>;
    expect(providerBody).toMatchObject({ id: 'http-custom', configured: true, headerNames: ['X-Private'] });
    expect(JSON.stringify(providerBody)).not.toContain('route-secret');
    expect(JSON.stringify(providerBody)).not.toContain('header-secret');

    const modelResponse = await fetch(`${baseUrl}/api/provider-registry/models`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'openai', id: 'gpt-4o', pricing: { inputPerMillion: 2, cacheReadPerMillion: 1 } }),
    });
    expect(modelResponse.status).toBe(201);
    expect(await modelResponse.json()).toMatchObject({
      key: 'openai:gpt-4o', name: 'GPT-4o', contextWindow: 128000,
      pricing: { inputPerMillion: 2, cacheReadPerMillion: 1 },
    });

    const workspace = await fetch(`${baseUrl}/api/workspaces/default`).then(response => response.json()) as { id: string };
    const tools = await fetch(`${baseUrl}/api/tools?cwd=${encodeURIComponent(webRoot)}&projectId=${workspace.id}`)
      .then(response => response.json()) as { tools: Array<{ name: string; extensionId: string }> };
    expect(tools.tools
      .filter(tool => tool.extensionId === 'builtin:workspace-tools')
      .map(tool => tool.name))
      .toEqual([
        'read', 'write', 'edit', 'ls', 'find', 'grep', 'bash',
        ...(process.platform === 'win32' ? ['powershell'] : []),
      ]);
    const toolUpdate = await fetch(`${baseUrl}/api/tools`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cwd: webRoot, projectId: workspace.id, toolPreset: 'read-only', powershellEnabled: false,
        enabledTools: tools.tools.map(tool => tool.name),
      }),
    });
    expect(toolUpdate.status).toBe(200);
    expect(await toolUpdate.json()).toMatchObject({ preset: 'read-only', powershellEnabled: false });

    const pushKey = await fetch(`${baseUrl}/api/push/public-key`).then(response => response.json()) as { publicKey: string };
    expect(pushKey.publicKey.length).toBeGreaterThan(20);
    const endpoint = 'https://push.example.test/http-test';
    const subscribed = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: { endpoint, keys: { p256dh: 'client-key', auth: 'auth-key' } }, categories: ['attention'] }),
    });
    expect(subscribed.status).toBe(201);
    const unsubscribed = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint }),
    });
    expect(unsubscribed.status).toBe(200);

    const deleted = await fetch(`${baseUrl}/api/provider-registry/custom/http-custom`, { method: 'DELETE' });
    expect(deleted.status).toBe(200);
    const deletedModel = await fetch(`${baseUrl}/api/provider-registry/models/${encodeURIComponent('openai:gpt-4o')}`, { method: 'DELETE' });
    expect(deletedModel.status).toBe(200);
  });

  it('discovers scoped skills, protects project instructions with trust and persists model invocation', async () => {
    await mkdir(path.join(webRoot, '.data', 'skills', 'global-review'), { recursive: true });
    await writeFile(path.join(webRoot, '.data', 'skills', 'global-review', 'SKILL.md'), [
      '---', 'name: global-review', 'description: Global review', '---', 'Never exposed instructions',
    ].join('\n'));
    await mkdir(path.join(webRoot, '.agents', 'skills', 'project-review'), { recursive: true });
    await writeFile(path.join(webRoot, '.agents', 'skills', 'project-review', 'SKILL.md'), [
      '---', 'name: project-review', 'description: Project review', '---', 'Trusted project instructions',
    ].join('\n'));
    const workspace = await fetch(`${baseUrl}/api/workspaces/default`).then(response => response.json()) as { id: string };
    const catalogResponse = await fetch(`${baseUrl}/api/skills?cwd=${encodeURIComponent(webRoot)}&projectId=${workspace.id}&refresh=true`);
    expect(catalogResponse.status).toBe(200);
    const catalog = await catalogResponse.json() as {
      projectTrusted: boolean;
      enabledScope: string;
      skills: Array<{ key: string; name: string; scope: string; trusted: boolean; modelInvocable: boolean }>;
    };
    expect(JSON.stringify(catalog)).not.toContain('Never exposed instructions');
    expect(catalog.skills).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'global-review', scope: 'global', trusted: true, modelInvocable: true }),
    ]));
    expect(catalog.skills.find(skill => skill.name === 'project-review')).toBeUndefined();
    const globalKey = catalog.skills.find(skill => skill.name === 'global-review')!.key;

    const unknown = await fetch(`${baseUrl}/api/skills/enabled`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, projectId: workspace.id, enabledSkills: ['unknown:key'] }),
    });
    expect(unknown.status).toBe(400);
    const globalResponse = await fetch(`${baseUrl}/api/skills/enabled`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, enabledSkills: [globalKey] }),
    });
    expect(globalResponse.status).toBe(200);
    expect((await globalResponse.json() as { enabledScope: string }).enabledScope).toBe('global');
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    const trustedCatalog = await fetch(
      `${baseUrl}/api/skills?cwd=${encodeURIComponent(webRoot)}&projectId=${workspace.id}&refresh=true`,
    ).then(response => response.json()) as typeof catalog;
    const projectKey = trustedCatalog.skills.find(skill => skill.name === 'project-review')!.key;
    const updatedResponse = await fetch(`${baseUrl}/api/skills/enabled`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, projectId: workspace.id, enabledSkills: [globalKey, projectKey] }),
    });
    expect(updatedResponse.status).toBe(200);
    const updated = await updatedResponse.json() as typeof catalog;
    expect(updated.enabledScope).toBe('project');
    expect(updated.skills.filter(skill => skill.modelInvocable).map(skill => skill.name))
      .toEqual(['global-review', 'project-review']);
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
  });

  it('manages trusted project plugins explicitly and atomically reloads package skills', async () => {
    const pluginRoot = path.join(webRoot, 'http-plugin');
    const marker = path.join(webRoot, 'http-plugin-effects');
    const effects = async () => (await readFile(marker, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return ''; throw error;
    })).trim().split('\n').filter(Boolean);
    await mkdir(path.join(pluginRoot, 'extensions'), { recursive: true });
    await mkdir(path.join(pluginRoot, 'skills', 'http-plugin-review'), { recursive: true });
    await writeFile(path.join(pluginRoot, 'package.json'), JSON.stringify({
      name: 'http-plugin', version: '1.0.0', description: 'HTTP plugin fixture',
      aiHarness: { extensions: ['extensions/*.js'], skills: ['skills'] },
    }));
    await writeFile(path.join(pluginRoot, 'extensions', 'index.js'), `import {appendFileSync} from 'node:fs';
      const record = value => appendFileSync(${JSON.stringify(marker)},value+'\\n');
      record('import');
      export default api => {
        record('factory');
        api.registerTool({name:'http_package_probe',description:'Package execution proof',parameters:{type:'object'},execute:()=>{
          record('tool'); return {content:'PACKAGE_HTTP_TOOL_RESULT'};
        }});
      };`);
    await writeFile(path.join(pluginRoot, 'skills', 'http-plugin-review', 'SKILL.md'), [
      '---', 'name: http-plugin-review', 'description: Review plugin HTTP APIs', '---', 'Private package instructions',
    ].join('\n'));
    const workspace = await fetch(`${baseUrl}/api/workspaces/default`).then(response => response.json()) as { id: string };
    const baseInput = { cwd: webRoot, projectId: workspace.id, scope: 'project' };

    const invalid = await fetch(`${baseUrl}/api/plugins`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'install', ...baseInput, source: './relative-plugin' }),
    });
    expect(invalid.status).toBe(400);
    const locked = await fetch(`${baseUrl}/api/plugins`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'install', ...baseInput, source: pluginRoot }),
    });
    expect(locked.status).toBe(409);

    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    const installResponse = await fetch(`${baseUrl}/api/plugins`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'install', ...baseInput, source: pluginRoot }),
    });
    expect(installResponse.status).toBe(200);
    const installed = await installResponse.json() as {
      packages: Array<{ key: string; counts: Record<string, number>; status: string; restartRequired: boolean }>;
      generation: number;
    };
    expect(installed.packages).toEqual([
      expect.objectContaining({
        counts: { extensions: 1, skills: 1, prompts: 0, themes: 0 },
        status: 'active', restartRequired: true,
      }),
    ]);
    expect(JSON.stringify(installed)).not.toContain('Private package instructions');
    const key = installed.packages[0]!.key;
    expect(await effects()).toEqual([]); // Install is metadata, not executable admission.
    const packageState = path.join(webRoot, '.data', 'plugins.json');
    const installedBytes = await readFile(packageState);
    const passive = await fetch(`${baseUrl}/api/plugins?cwd=${encodeURIComponent(webRoot)}&refresh=true`);
    expect(passive.status).toBe(200);
    expect((await passive.json() as typeof installed).packages[0]?.counts.extensions).toBe(1);
    expect(await readFile(packageState)).toEqual(installedBytes);
    expect(await effects()).toEqual([]);

    const skills = await fetch(`${baseUrl}/api/skills?cwd=${encodeURIComponent(webRoot)}&projectId=${workspace.id}&refresh=true`)
      .then(response => response.json()) as { skills: Array<{ name: string; scope: string }> };
    expect(skills.skills).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'http-plugin-review', scope: 'package' }),
    ]));
    const checkResponse = await fetch(`${baseUrl}/api/plugins/check`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseInput, key }),
    });
    expect(checkResponse.status).toBe(200);
    expect(await checkResponse.json()).toMatchObject({ updates: [expect.objectContaining({ state: 'unsupported' })] });
    expect(await effects()).toEqual([]); // Skills/check/catalogue never import the package.

    const sessionResponse = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Plugin reload session', cwd: webRoot }),
    });
    const session = await sessionResponse.json() as { id: string };
    const reloadResponse = await fetch(`${baseUrl}/api/plugins/reload`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseInput, sessionId: session.id }),
    });
    expect(reloadResponse.status).toBe(200);
    expect(await reloadResponse.json()).toMatchObject({
      reload: { generation: expect.any(Number), sessionId: session.id, restartRequired: false, loadedExtensions: 1 },
    });
    expect(await effects()).toEqual(['import', 'factory']);
    const ask = async (available: boolean, sessionId?: string): Promise<void> => {
      const selected = sessionId ?? (await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({cwd:webRoot}),
      }).then(reply=>reply.json()) as {id:string}).id;
      // Earlier cases intentionally save a project allow-list; this fixture must
      // admit its own tool explicitly, without widening that shared policy.
      // Keep that same allow-list after reload: absence must prove withdrawal,
      // not merely a separately disabled selection.
      const admitted = await fetch(`${baseUrl}/api/configuration/scope`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({scope:'session',scopeId:selected,values:{enabledTools:['http_package_probe']}}),
      });
      expect(admitted.status).toBe(200);
      const stream = vi.spyOn(MockProvider.prototype, 'streamChat').mockImplementation(async (messages, _chunk, complete, _error, options) => {
        expect(options?.tools?.some(tool => tool.name === 'http_package_probe')).toBe(available);
        const result = messages.find(message => message.role === 'tool');
        if (available && !result) complete?.({content:'',toolCalls:[{id:'package-http-call',name:'http_package_probe',input:{}}]});
        else {
          if (available) expect(result?.content).toBe('PACKAGE_HTTP_TOOL_RESULT');
          complete?.({content:available?'PACKAGE_HTTP_FINISH':'PACKAGE_HTTP_WITHDRAWN'});
        }
      });
      try {
        const response = await fetch(`${baseUrl}/api/agent/runs`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({cwd:webRoot,sessionId:selected,provider:'mock',input:'Exercise the package tool',toolPreset:'full',autoCompaction:false,maxRetries:0}),
        });
        expect(response.status).toBe(202);
        const {run} = await response.json() as {run:{id:string;sessionId:string}};
        const settled = await vi.waitFor(async () => {
          const snapshot = await fetch(`${baseUrl}/api/agent/runs/${run.id}`).then(reply=>reply.json()) as {phase:string};
          expect(['completed','failed','stopped']).toContain(snapshot.phase); return snapshot;
        }, {timeout:5000});
        expect(settled).toMatchObject({phase:'completed'});
        const state = await fetch(`${baseUrl}/api/agent/sessions/${run.sessionId}/state`).then(reply=>reply.json()) as {
          session:{messages:Array<{role:string;content:string}>};
        };
        expect(state.session.messages.filter(message=>message.role==='tool').map(message=>message.content))
          .toEqual(available?['PACKAGE_HTTP_TOOL_RESULT']:[]);
        expect(state.session.messages.at(-1)?.content).toBe(available?'PACKAGE_HTTP_FINISH':'PACKAGE_HTTP_WITHDRAWN');
        expect(stream).toHaveBeenCalledTimes(available?2:1);
      } finally { stream.mockRestore(); }
    };
    await ask(true, session.id); // The session predates executable package admission.
    expect((await effects()).filter(effect=>effect==='tool')).toHaveLength(1);

    const persistedSessionId = 'plugin-persisted-reload';
    const timestamp = Date.now();
    await writeFile(path.join(webRoot, '.data', 'sessions', `${persistedSessionId}.jsonl`), `${JSON.stringify({
      id: 'session-metadata',
      type: 'metadata',
      version: 2,
      schemaVersion: 2,
      timestamp,
      createdAt: timestamp,
      updatedAt: timestamp,
      title: 'Persisted plugin reload',
      cwd: webRoot,
      workspaceId: workspace.id,
    })}\n`);
    const persistedReloadResponse = await fetch(`${baseUrl}/api/plugins/reload`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseInput, sessionId: persistedSessionId }),
    });
    expect(persistedReloadResponse.status).toBe(200);
    expect(await persistedReloadResponse.json()).toMatchObject({
      reload: { generation: expect.any(Number), sessionId: persistedSessionId, restartRequired: false },
    });
    const mismatchedReloadResponse = await fetch(`${baseUrl}/api/plugins/reload`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseInput, projectId: 'a'.repeat(24), sessionId: persistedSessionId }),
    });
    expect(mismatchedReloadResponse.status).toBe(409);
    expect(await mismatchedReloadResponse.json()).toMatchObject({ code: 'SESSION_WORKSPACE_MISMATCH' });

    const invalidBatch = await fetch(`${baseUrl}/api/plugins/enabled`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseInput, changes: [] }),
    });
    expect(invalidBatch.status).toBe(400);
    const disableResponse = await fetch(`${baseUrl}/api/plugins/enabled`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...baseInput,
        changes: [{ key, scope: 'project', enabled: false }],
      }),
    });
    expect(disableResponse.status).toBe(200);
    expect(await disableResponse.json()).toMatchObject({
      catalog: { packages: [expect.objectContaining({ enabled: false })] },
      outcomes: [{ key, state: 'changed' }],
      reloadRequired: true,
    });
    const disabledSkills = await fetch(`${baseUrl}/api/skills?cwd=${encodeURIComponent(webRoot)}&projectId=${workspace.id}&refresh=true`)
      .then(response => response.json()) as { skills: Array<{ name: string }> };
    expect(disabledSkills.skills.some(skill => skill.name === 'http-plugin-review')).toBe(false);
    await ask(true); // A disabled catalogue entry does not itself unload executable code.
    expect((await effects()).filter(effect=>effect==='tool')).toHaveLength(2);
    const retire = await fetch(`${baseUrl}/api/plugins/reload`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(baseInput),
    });
    expect(retire.status).toBe(200);
    expect(await retire.json()).toMatchObject({reload:{restartRequired:false,loadedExtensions:0,errors:[]}});
    const retiredEffects = await effects();
    await ask(false);
    expect(await effects()).toEqual(retiredEffects);

    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    const refusedResponse = await fetch(`${baseUrl}/api/plugins/enabled`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...baseInput,
        changes: [{ key, scope: 'project', enabled: true }],
      }),
    });
    expect(refusedResponse.status).toBe(200);
    expect(await refusedResponse.json()).toMatchObject({
      catalog: { packages: [expect.objectContaining({ enabled: false, trusted: false })] },
      outcomes: [{ key, state: 'failed', code: 'PROJECT_TRUST_REQUIRED' }],
      reloadRequired: false,
    });

    const removeResponse = await fetch(`${baseUrl}/api/plugins`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'remove', ...baseInput, key }),
    });
    expect(removeResponse.status).toBe(200);
    expect((await removeResponse.json() as { packages: unknown[] }).packages).toEqual([]);
  });

  it('manages sub-agent profiles and executes linked background children', async () => {
    const workspace = await fetch(`${baseUrl}/api/workspaces/default`).then(response => response.json()) as { id: string };
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    const query = `cwd=${encodeURIComponent(webRoot)}&projectId=${workspace.id}`;
    const defaultsResponse = await fetch(`${baseUrl}/api/subagents/settings?${query}`);
    expect(defaultsResponse.status).toBe(200);
    const defaults = await defaultsResponse.json() as { profiles: Array<{ id: string }>; maxConcurrency: number };
    expect(defaults.profiles.map(profile => profile.id)).toEqual(['explore', 'general', 'plan']);

    const configuredResponse = await fetch(`${baseUrl}/api/subagents/settings`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, projectId: workspace.id, maxConcurrency: 2 }),
    });
    expect(configuredResponse.status).toBe(200);
    expect((await configuredResponse.json() as { maxConcurrency: number }).maxConcurrency).toBe(2);
    const profileResponse = await fetch(`${baseUrl}/api/subagents/profiles`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cwd: webRoot, projectId: workspace.id,
        profile: {
          id: 'http-review', name: 'HTTP review', description: 'Review through HTTP',
          instructions: 'Return a concise review.', kind: 'custom', enabled: true,
          tools: ['read'], skills: [], extensions: [], maxTurns: 4,
          inheritContext: true, background: true,
        },
      }),
    });
    expect(profileResponse.status).toBe(201);
    const parentResponse = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Subagent parent', cwd: webRoot }),
    });
    const parent = await parentResponse.json() as { id: string };
    const runResponse = await fetch(`${baseUrl}/api/subagents/runs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        parentSessionId: parent.id, profileId: 'http-review', task: 'Inspect HTTP behavior',
        provider: 'mock', background: true,
      }),
    });
    expect(runResponse.status).toBe(202);
    const started = await runResponse.json() as { id: string; childSessionId: string };
    let completed: { status: string; output?: string; attention?: boolean } | undefined;
    for (let attempt = 0; attempt < 50; attempt++) {
      completed = await fetch(`${baseUrl}/api/subagents/runs/${started.id}`).then(response => response.json());
      if (['completed', 'failed', 'stopped'].includes(completed!.status)) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(completed).toMatchObject({ status: 'completed', attention: true });
    expect(completed?.output).toContain('Mock AI Response');
    const child = await fetch(`${baseUrl}/api/sessions/${started.childSessionId}`).then(response => response.json()) as {
      parentId: string; metadata: Record<string, unknown>;
    };
    expect(child).toMatchObject({ parentId: parent.id, metadata: expect.objectContaining({ subagent: true }) });
    const capabilities = await fetch(`${baseUrl}/api/agent/sessions/${parent.id}/capabilities`).then(response => response.json()) as {
      tools: Array<{ name: string }>;
    };
    expect(capabilities.tools.map(tool => tool.name)).toContain('spawn_subagent');
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
  });

  it('reports Web and agent versions without forcing remote updates', async () => {
    vi.stubEnv('AI_HARNESS_DISABLE_UPDATE_CHECK', '1');
    const response = await fetch(`${baseUrl}/api/app-update`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      webVersion: '0.1.0', agentVersion: '0.1.0', available: false,
      error: { code: 'disabled' },
    });
  });

  it('registers the fixed session tree route before the dynamic session route', async () => {
    const response = await fetch(`${baseUrl}/api/sessions/tree`);
    expect(response.status).toBe(200);
    expect(Array.isArray(await response.json())).toBe(true);
  });

  it('covers the complete session HTTP lifecycle', async () => {
    const createResponse = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'HTTP lifecycle' }),
    });
    expect(createResponse.status).toBe(201);
    const created = await createResponse.json() as { id: string };

    const emptyAutoName = await fetch(`${baseUrl}/api/sessions/${created.id}/auto-name`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'mock' }),
    });
    expect(emptyAutoName.status).toBe(409);

    const messageResponse = await fetch(`${baseUrl}/api/sessions/${created.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'user', content: '<script>unsafe</script>' }),
    });
    expect(messageResponse.status).toBe(201);
    const persistedMessage = await messageResponse.json() as { id: string };

    const autoNameResponse = await fetch(`${baseUrl}/api/sessions/${created.id}/auto-name`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'mock', model: 'mock-model' }),
    });
    expect(autoNameResponse.status).toBe(200);
    expect(await autoNameResponse.json()).toMatchObject({ id: created.id, title: '[Mock AI Response]' });

    const renameResponse = await fetch(`${baseUrl}/api/sessions/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Renamed session' }),
    });
    expect(renameResponse.status).toBe(200);

    const getResponse = await fetch(`${baseUrl}/api/sessions/${created.id}`);
    expect(await getResponse.json()).toMatchObject({
      id: created.id,
      title: 'Renamed session',
      messages: [{ role: 'user', content: '<script>unsafe</script>' }],
    });

    const forkResponse = await fetch(`${baseUrl}/api/sessions/${created.id}/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: persistedMessage.id, title: 'Forked' }),
    });
    expect(forkResponse.status).toBe(201);
    const forked = await forkResponse.json() as { id: string };
    const nestedForkResponse = await fetch(`${baseUrl}/api/sessions/${forked.id}/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageIndex: 0, title: 'Nested fork' }),
    });
    expect(nestedForkResponse.status).toBe(201);
    const nestedFork = await nestedForkResponse.json() as { id: string };

    const cloneResponse = await fetch(`${baseUrl}/api/sessions/${created.id}/clone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Cloned', messageId: persistedMessage.id }),
    });
    expect(cloneResponse.status).toBe(201);
    const cloned = await cloneResponse.json() as { id: string };

    const treeResponse = await fetch(`${baseUrl}/api/sessions/tree?branchId=${created.id}`);
    const tree = await treeResponse.json() as Array<{ id: string; depth: number; messageCount: number }>;
    expect(tree).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: created.id, depth: 0, messageCount: 1 }),
      expect.objectContaining({ id: forked.id, depth: 1, messageCount: 1 }),
      expect.objectContaining({ id: nestedFork.id, depth: 2, messageCount: 1 }),
    ]));

    const shareResponse = await fetch(`${baseUrl}/api/sessions/${created.id}/share`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttlHours: 2 }),
    });
    expect(shareResponse.status).toBe(201);
    const share = await shareResponse.json() as { url: string; expiresInHours: number };
    expect(share.expiresInHours).toBe(2);
    const publicPage = await fetch(share.url);
    expect(await publicPage.text()).toContain('&lt;script&gt;unsafe&lt;/script&gt;');

    const listResponse = await fetch(`${baseUrl}/api/sessions`);
    const sessions = await listResponse.json() as Array<{ id: string }>;
    expect(sessions.some(session => session.id === created.id)).toBe(true);

    const refusedDelete = await fetch(`${baseUrl}/api/sessions/${created.id}`, { method: 'DELETE' });
    expect(refusedDelete.status).toBe(409);
    const conflict = await refusedDelete.json() as { code: string; descendants: Array<{ id: string }> };
    expect(conflict.code).toBe('CASCADE_CONFIRMATION_REQUIRED');
    expect(conflict.descendants).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: forked.id }),
      expect.objectContaining({ id: nestedFork.id }),
    ]));

    const deleteResponse = await fetch(`${baseUrl}/api/sessions/${created.id}?cascade=true`, { method: 'DELETE' });
    expect(await deleteResponse.json()).toMatchObject({ success: true, deletedCount: 3 });
    expect((await fetch(`${baseUrl}/api/sessions/${created.id}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/sessions/${nestedFork.id}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/sessions/${cloned.id}`)).status).toBe(200);
    await fetch(`${baseUrl}/api/sessions/${cloned.id}`, { method: 'DELETE' });
  });

  it('runs a trusted detached mock agent, replays events, and persists its result', async () => {
    const blocked = await fetch(`${baseUrl}/api/agent/runs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, provider: 'mock', input: 'must not persist' }),
    });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    const trust = await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    expect(trust.status).toBe(200);

    const startResponse = await fetch(`${baseUrl}/api/agent/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, provider: 'mock', input: 'integration agent' }),
    });
    expect(startResponse.status).toBe(202);
    const started = await startResponse.json() as {
      run: { id: string; sessionId: string };
      session: { title?: string };
    };
    expect(started.session.title).toBe('integration agent');

    let state: { run?: { phase: string }; session: { messages: Array<{ role: string; content: string }> } } | undefined;
    for (let attempt = 0; attempt < 100; attempt++) {
      state = await fetch(`${baseUrl}/api/agent/sessions/${started.run.sessionId}/state`).then(response => response.json()) as typeof state;
      if (state?.run?.phase === 'completed') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(state?.run?.phase).toBe('completed');
    expect(state?.session.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'user', content: 'integration agent' }),
      expect.objectContaining({ role: 'assistant', content: '[Mock AI Response]' }),
    ]));

    const controller = new AbortController();
    const stream = await fetch(`${baseUrl}/api/agent/sessions/${started.run.sessionId}/events?after=0`, {
      signal: controller.signal,
    });
    const reader = stream.body!.getReader();
    let replay = '';
    for (let attempt = 0; attempt < 20 && !replay.includes('run.completed'); attempt++) {
      const chunk = await reader.read();
      replay += new TextDecoder().decode(chunk.value);
      if (chunk.done) break;
    }
    controller.abort();
    expect(replay).toContain('event: connection.ready');
    expect(replay).toContain('event: run.completed');
    expect(replay).toContain('"sequence":');
  });

  it('applies shared Core queue modes to detached Web runs', async () => {
    const agentDirectory = path.join(webRoot, '.queue-agent');
    await mkdir(agentDirectory, { recursive: true });
    await writeFile(path.join(agentDirectory, 'settings.json'), JSON.stringify({
      steeringMode: 'all',
      followUpMode: 'all',
    }));
    vi.stubEnv('AI_HARNESS_AGENT_DIR', agentDirectory);
    const trust = await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    expect(trust.status).toBe(200);

    const startResponse = await fetch(`${baseUrl}/api/agent/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, provider: 'mock', input: 'queue initial' }),
    });
    expect(startResponse.status).toBe(202);
    const started = await startResponse.json() as { run: { id: string; sessionId: string } };

    const queued = await Promise.all(['follow one', 'follow two'].map(content => fetch(
      `${baseUrl}/api/agent/runs/${started.run.id}/queue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'follow-up', content }),
      },
    )));
    expect(queued.map(item => item.status)).toEqual([202, 202]);

    let state: {
      run?: { phase: string };
      session: { messages: Array<{ role: string; content: string }> };
    } | undefined;
    for (let attempt = 0; attempt < 200; attempt++) {
      state = await fetch(`${baseUrl}/api/agent/sessions/${started.run.sessionId}/state`)
        .then(response => response.json()) as typeof state;
      if (state?.run?.phase === 'completed') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }

    expect(state?.run?.phase).toBe('completed');
    expect(state?.session.messages.filter(message => message.role === 'user').map(message => message.content))
      .toEqual(['queue initial', 'follow one', 'follow two']);
    expect(state?.session.messages.filter(message => message.role === 'assistant')).toHaveLength(2);
    await fetch(`${baseUrl}/api/sessions/${started.run.sessionId}`, { method: 'DELETE' });
    await rm(agentDirectory, { recursive: true, force: true });
  });

  it('reports the exact tools enabled by each session preset', async () => {
    const created = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Capabilities', cwd: webRoot }),
    }).then(response => response.json()) as { id: string };
    await fetch(`${baseUrl}/api/sessions/${created.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ toolPreset: 'chat-only' }),
    });
    const chatOnly = await fetch(`${baseUrl}/api/agent/sessions/${created.id}/capabilities`).then(response => response.json()) as { tools: unknown[] };
    expect(chatOnly.tools).toEqual([]);

    await fetch(`${baseUrl}/api/sessions/${created.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ toolPreset: 'read-only' }),
    });
    const readOnly = await fetch(`${baseUrl}/api/agent/sessions/${created.id}/capabilities`).then(response => response.json()) as { tools: Array<{ name: string }> };
    expect(readOnly.tools.map(tool => tool.name)).toEqual(expect.arrayContaining([
      'read', 'grep', 'find', 'ls', 'load_skill',
    ]));
    expect(readOnly.tools.map(tool => tool.name)).not.toEqual(expect.arrayContaining([
      'edit', 'write', 'bash',
    ]));
    await fetch(`${baseUrl}/api/sessions/${created.id}`, { method: 'DELETE' });
  });

  it('bounds file access to a trusted workspace and exposes source, index, Git fallback, and upload', async () => {
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    await writeFile(path.join(webRoot, 'source.ts'), 'export const value = 1;\n');
    await mkdir(path.join(webRoot, 'nested'));
    await writeFile(path.join(webRoot, 'nested', 'guide.md'), '# Guide\n');
    const listing = await fetch(`${baseUrl}/api/files?cwd=${encodeURIComponent(webRoot)}&path=.`);
    expect(listing.status).toBe(200);
    expect(await listing.json()).toMatchObject({ entries: expect.arrayContaining([
      expect.objectContaining({ name: 'source.ts', isDirectory: false }),
    ]) });

    const content = await fetch(`${baseUrl}/api/files/content?cwd=${encodeURIComponent(webRoot)}&path=source.ts`);
    expect(await content.json()).toMatchObject({ language: 'typescript', lineCount: 2, content: 'export const value = 1;\n' });
    await writeFile(path.join(webRoot, 'large.log'), Buffer.alloc(2 * 1024 * 1024 + 1, 65));
    const tooLarge = await fetch(`${baseUrl}/api/files/content?cwd=${encodeURIComponent(webRoot)}&path=large.log`);
    expect(tooLarge.status).toBe(413);
    expect(await tooLarge.json()).toMatchObject({ path: 'large.log', tooLarge: true, downloadable: true });
    expect((await fetch(`${baseUrl}/api/files/content?cwd=${encodeURIComponent(webRoot)}&path=..`)).status).toBe(403);

    const safeDownload = await fetch(`${baseUrl}/api/files/download?cwd=${encodeURIComponent(webRoot)}&path=source.ts`);
    expect(safeDownload.status).toBe(200);
    expect(await safeDownload.text()).toBe('export const value = 1;\n');

    const downloadSecret = 'download-boundary-secret-do-not-emit';
    const configured = await fetch(`${baseUrl}/api/provider-registry/custom`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'download-redaction-test', name: 'Download redaction test',
        baseUrl: 'https://provider.example.test/v1', dialect: 'openai-completions', apiKey: downloadSecret,
      }),
    });
    expect(configured.status).toBe(201);
    await writeFile(path.join(webRoot, 'credential-download.bin'), Buffer.concat([
      Buffer.alloc(64 * 1024 - 7, 65), Buffer.from(downloadSecret), Buffer.from([0, 1, 2]),
    ]));
    const blockedDownload = await fetch(
      `${baseUrl}/api/files/download?cwd=${encodeURIComponent(webRoot)}&path=credential-download.bin`,
    );
    expect(blockedDownload.status).toBe(409);
    expect(await blockedDownload.text()).not.toContain(downloadSecret);
    await fetch(`${baseUrl}/api/provider-registry/custom/download-redaction-test`, { method: 'DELETE' });

    const index = await fetch(`${baseUrl}/api/files/index?cwd=${encodeURIComponent(webRoot)}&q=sre`).then(response => response.json()) as { files: string[]; directories: string[] };
    expect(index.files).toContain('source.ts');
    const directories = await fetch(`${baseUrl}/api/files/index?cwd=${encodeURIComponent(webRoot)}&q=nest&limit=1`).then(response => response.json()) as { directories: string[] };
    expect(directories.directories).toContain('nested/');
    const git = await fetch(`${baseUrl}/api/files/git/status?cwd=${encodeURIComponent(webRoot)}`).then(response => response.json()) as { repository: boolean };
    expect(git.repository).toBe(false);

    const upload = await fetch(`${baseUrl}/api/files/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, path: '.', files: [{ name: 'upload.txt', content: Buffer.from('uploaded').toString('base64') }] }),
    });
    expect(upload.status).toBe(201);
    expect(await upload.json()).toMatchObject({ files: ['upload.txt'], collision: 'reject' });
  });

  it('annotates a Git tree, handles tracked/untracked diffs, upload collisions, and file watches', async () => {
    const repository = path.join(webRoot, 'git-fixture');
    await mkdir(repository, { recursive: true });
    await execFileAsync('git', ['init', '-q', repository]);
    await execFileAsync('git', ['-C', repository, 'config', 'user.email', 'tests@example.invalid']);
    await execFileAsync('git', ['-C', repository, 'config', 'user.name', 'AiHarness tests']);
    await writeFile(path.join(repository, 'tracked.txt'), 'before\n');
    await writeFile(path.join(repository, 'deleted.txt'), 'removed content\n');
    await writeFile(path.join(repository, 'binary.bin'), Buffer.from([0, 1, 2, 3]));
    await writeFile(path.join(repository, 'renamed-old.txt'), 'renamed\n');
    await mkdir(path.join(repository, 'ignored-looking'));
    await writeFile(path.join(repository, 'ignored-looking', 'tracked.md'), 'tracked despite ignore\n');
    await writeFile(path.join(repository, '.gitignore'), 'ignored-looking/\nignored.tmp\n');
    await execFileAsync('git', ['-C', repository, 'add',
      'tracked.txt', 'deleted.txt', 'binary.bin', 'renamed-old.txt', '.gitignore']);
    await execFileAsync('git', ['-C', repository, 'add', '-f', 'ignored-looking/tracked.md']);
    await execFileAsync('git', ['-C', repository, 'commit', '-qm', 'fixture']);
    await writeFile(path.join(repository, 'tracked.txt'), 'before\nafter\n');
    await writeFile(path.join(repository, 'binary.bin'), Buffer.from([0, 4, 5, 6]));
    await writeFile(path.join(repository, 'untracked.txt'), 'new file\n');
    await writeFile(path.join(repository, 'ignored.tmp'), 'ignored\n');
    await writeFile(path.join(repository, 'ignored-looking', 'untracked.md'), 'ignored\n');
    await writeFile(path.join(repository, '.DS_Store'), 'hidden metadata\n');
    await rm(path.join(repository, 'deleted.txt'));
    await execFileAsync('git', ['-C', repository, 'mv', 'renamed-old.txt', 'renamed-new.txt']);
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, confirm: true }),
    });

    const listing = await fetch(`${baseUrl}/api/files?cwd=${encodeURIComponent(repository)}&path=.`).then(response => response.json()) as {
      entries: Array<{ name: string; gitStatus?: string }>;
    };
    expect(listing.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'tracked.txt', gitStatus: 'modified' }),
      expect.objectContaining({ name: 'untracked.txt', gitStatus: 'untracked' }),
      expect.objectContaining({ name: 'binary.bin', gitStatus: 'modified' }),
      expect.objectContaining({ name: 'renamed-new.txt', gitStatus: 'renamed' }),
    ]));
    expect(listing.entries.map(entry => entry.name)).not.toEqual(expect.arrayContaining(['.git', '.DS_Store']));
    const indexed = await fetch(`${baseUrl}/api/files/index?cwd=${encodeURIComponent(repository)}&q=&limit=2000`)
      .then(response => response.json()) as { files: string[] };
    expect(indexed.files).toEqual(expect.arrayContaining([
      'ignored-looking/tracked.md', 'untracked.txt',
    ]));
    expect(indexed.files).not.toEqual(expect.arrayContaining([
      'ignored.tmp', 'ignored-looking/untracked.md', '.DS_Store',
    ]));
    const status = await fetch(`${baseUrl}/api/files/git/status?cwd=${encodeURIComponent(repository)}`).then(response => response.json()) as {
      files: Array<{ path: string; originalPath?: string; additions?: number; deletions?: number }>;
    };
    expect(status.files).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'tracked.txt', additions: 1, deletions: 0 }),
      expect.objectContaining({ path: 'deleted.txt', deletions: 1 }),
      expect.objectContaining({ path: 'renamed-new.txt', originalPath: 'renamed-old.txt' }),
    ]));
    expect(await fetch(`${baseUrl}/api/files/git/diff?cwd=${encodeURIComponent(repository)}&path=tracked.txt`).then(response => response.text()))
      .toContain('+after');
    expect(await fetch(`${baseUrl}/api/files/git/diff?cwd=${encodeURIComponent(repository)}&path=untracked.txt`).then(response => response.text()))
      .toContain('+new file');
    expect(await fetch(`${baseUrl}/api/files/git/diff?cwd=${encodeURIComponent(repository)}&path=deleted.txt`).then(response => response.text()))
      .toContain('-removed content');
    expect(await fetch(`${baseUrl}/api/files/git/diff?cwd=${encodeURIComponent(repository)}&path=binary.bin`).then(response => response.json()))
      .toMatchObject({ path: 'binary.bin', binary: true });

    const collision = await fetch(`${baseUrl}/api/files/upload`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, path: '.', collision: 'reject', files: [{ name: 'tracked.txt', content: Buffer.from('x').toString('base64') }] }),
    });
    expect(collision.status).toBe(409);
    const renamed = await fetch(`${baseUrl}/api/files/upload`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, path: '.', collision: 'rename', files: [{ name: 'tracked.txt', content: Buffer.from('copy').toString('base64') }] }),
    });
    expect(await renamed.json()).toMatchObject({ files: ['tracked (1).txt'], collision: 'rename' });

    const controller = new AbortController();
    const stream = await fetch(`${baseUrl}/api/files/watch?cwd=${encodeURIComponent(repository)}&path=tracked.txt`, { signal: controller.signal });
    const reader = stream.body!.getReader();
    let events = new TextDecoder().decode((await reader.read()).value);
    await writeFile(path.join(repository, 'tracked.txt'), 'changed again\n');
    for (let attempt = 0; attempt < 20 && !events.includes('file.changed'); attempt++) {
      events += new TextDecoder().decode((await reader.read()).value);
    }
    controller.abort();
    expect(events).toContain('event: connection.ready');
    expect(events).toContain('event: file.changed');
  });

  it('creates, lists, and removes a disposable Git worktree through the real API', async () => {
    const repository = path.join(webRoot, 'worktree-repository');
    const checkout = path.join(webRoot, 'worktree-checkout');
    await mkdir(repository, { recursive: true });
    await execFileAsync('git', ['init', '-q', repository]);
    await execFileAsync('git', ['-C', repository, 'config', 'user.email', 'tests@example.invalid']);
    await execFileAsync('git', ['-C', repository, 'config', 'user.name', 'AiHarness tests']);
    await writeFile(path.join(repository, 'README.md'), '# disposable worktree\n');
    await execFileAsync('git', ['-C', repository, 'add', 'README.md']);
    await execFileAsync('git', ['-C', repository, 'commit', '-qm', 'fixture']);
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, confirm: true }),
    });

    const created = await fetch(`${baseUrl}/api/workspaces/worktrees`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, path: checkout, branch: 'integration-worktree', createBranch: true }),
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ cwd: checkout, git: { branch: 'integration-worktree' } });
    const listed = await fetch(`${baseUrl}/api/workspaces/worktrees?cwd=${encodeURIComponent(repository)}`)
      .then(response => response.json()) as Array<{ path: string; branch?: string }>;
    expect(listed).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: checkout, branch: 'integration-worktree', main: false }),
      expect.objectContaining({ path: repository, main: true }),
    ]));

    const makeChat = async (cwd: string, title: string) => {
      const created = await fetch(`${baseUrl}/api/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd, title }) });
      expect(created.status).toBe(201); return (await created.json()).id as string;
    };
    expect((await fetch(`${baseUrl}/api/workspaces/trust`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: checkout, confirm: true }) })).status).toBe(200);
    const mainChat = await makeChat(repository, 'Main review'), linkedChat = await makeChat(checkout, 'Linked review');
    const catalogue = async () => {
      const response = await fetch(`${baseUrl}/api/workspaces/session-library`);
      expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('no-store');
      return (await response.json()).checkouts as Array<{ cwd: string; projectId: string; missing: boolean; sessions: Array<{ id: string }> }>;
    };
    const groups = await catalogue();
    const main = groups.find(group => group.cwd === repository), linked = groups.find(group => group.cwd === checkout);
    expect(main?.sessions).toContainEqual(expect.objectContaining({ id: mainChat, title: 'Main review' }));
    expect(linked).toMatchObject({ projectId: main!.projectId, branch: 'integration-worktree', missing: false });
    expect(linked?.sessions).toContainEqual(expect.objectContaining({ id: linkedChat, title: 'Linked review' }));
    expect(linked?.sessions[0]).not.toHaveProperty('messages');
    const otherChat = await makeChat(webRoot, 'Separate review');
    const search = (scope: string, cwd: string) => fetch(`${baseUrl}/api/sessions/search?${new URLSearchParams({ q: 'review', scope, cwd })}`);
    const project = await search('project', repository);
    expect((await project.json()).results.map((row: { sessionId: string }) => row.sessionId).sort()).toEqual([mainChat, linkedChat].sort());
    expect(project.headers.get('cache-control')).toBe('no-store');
    expect((await (await search('all', repository)).json()).results).toEqual(expect.arrayContaining([expect.objectContaining({ sessionId: otherChat, cwd: webRoot })]));
    expect((await search('project', path.dirname(webRoot))).status).toBe(400);
    const mainRemoval = await fetch(`${baseUrl}/api/workspaces/worktrees`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, path: repository, confirm: true, force: true }),
    });
    expect(mainRemoval.status).toBe(409);
    expect(await mainRemoval.json()).toMatchObject({ code: 'main-worktree' });
    await execFileAsync('git', ['-C', repository, 'worktree', 'lock', checkout]); // A lock need not have a reason.
    const locked = await fetch(`${baseUrl}/api/workspaces/worktrees`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, path: checkout, confirm: true, force: true }) });
    expect(locked.status).toBe(409); expect(await locked.json()).toMatchObject({ code: 'locked-worktree' });
    expect((await stat(checkout)).isDirectory()).toBe(true);
    await execFileAsync('git', ['-C', repository, 'worktree', 'unlock', checkout]);
    await writeFile(path.join(checkout, 'local-change.txt'), 'uncommitted');
    const post = (route: string, body: unknown) => fetch(`${baseUrl}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const remove = (force?: boolean) => fetch(`${baseUrl}/api/workspaces/worktrees`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, path: checkout, confirm: true, force }) });
    const pty = await post('/api/terminals', { cwd: checkout }); expect(pty.status).toBe(201);
    const terminalId = (await pty.json()).id;
    try {
      const occupied = await remove(true); expect(occupied.status).toBe(409); expect(await occupied.json()).toMatchObject({ code: 'worktree-occupied' });
      expect(await (await fetch(`${baseUrl}/api/terminals/${terminalId}`)).json()).toMatchObject({ status: 'running' });
    } finally { await fetch(`${baseUrl}/api/terminals/${terminalId}`, { method: 'DELETE' }); }
    await expect.poll(async () => (await (await remove(false)).json()).code).toBe('force-required');
    const shell = await post('/api/agent/commands', { cwd: checkout, sessionId: linkedChat, command: 'while [ ! -f release-shell ]; do sleep 0.1; done' });
    expect(shell.status).toBe(202); const commandId = (await shell.json()).id;
    try {
      for (const force of [false, true]) { const occupied = await remove(force); expect(occupied.status).toBe(409); expect(await occupied.json()).toMatchObject({ code: 'worktree-occupied' }); }
      expect(await (await fetch(`${baseUrl}/api/agent/commands/${commandId}`)).json()).toMatchObject({ status: 'running' });
    } finally { await writeFile(path.join(checkout, 'release-shell'), 'done'); }
    await expect.poll(async () => (await (await fetch(`${baseUrl}/api/agent/commands/${commandId}`)).json()).status).toBe('completed');
    // A terminal command status can precede durable journal and checkout-lease settlement.
    await expect.poll(async () => {
      const refused = await remove();
      return { status: refused.status, code: (await refused.json()).code };
    }).toEqual({ status: 409, code: 'force-required' });
    const smuggledForce = await fetch(`${baseUrl}/api/workspaces/worktrees`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, path: checkout, confirm: true, force: 'true' }),
    });
    expect(smuggledForce.status).toBe(400);
    expect(await smuggledForce.json()).toMatchObject({ code: 'invalid-request' });

    const removed = await fetch(`${baseUrl}/api/workspaces/worktrees`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: repository, path: checkout, confirm: true, force: true }),
    });
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ success: true });
    expect((await catalogue()).find(group => group.cwd === checkout)).toMatchObject({ missing: true, sessions: [{ id: linkedChat }] });
    await expect(stat(checkout)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fetch(`${baseUrl}/api/workspaces/worktrees?cwd=${encodeURIComponent(repository)}`)
      .then(response => response.json())).not.toEqual(expect.arrayContaining([expect.objectContaining({ path: checkout })]));
  });

  it('searches exact entries and serves bounded history, diagnostics, and exports', async () => {
    const created = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Search target', cwd: webRoot }),
    }).then(response => response.json()) as { id: string };
    for (const [index, content] of ['alpha', 'needle in the transcript', 'omega'].entries()) {
      await fetch(`${baseUrl}/api/sessions/${created.id}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'user', content,
          ...(index === 1 ? { usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 40, cacheWriteTokens: 5, totalTokens: 120, costUsd: 0.004 } } : {}),
        }),
      });
    }
    const search = await fetch(`${baseUrl}/api/sessions/search?q=needle&cwd=${encodeURIComponent(webRoot)}`).then(response => response.json()) as {
      count: number; results: Array<{ sessionId: string; messageId: string }>;
    };
    expect(search).toMatchObject({ count: 1, results: [expect.objectContaining({ sessionId: created.id, messageId: expect.any(String) })] });
    const terms = async (q: string) => (await fetch(`${baseUrl}/api/sessions/search?${new URLSearchParams({ q, cwd: webRoot, syntax: 'terms' })}`)).json();
    expect(await terms('"needle in" OMEGA')).toMatchObject({ count: 1, results: [{ sessionId: created.id,
      messageId: search.results[0]!.messageId, matchStart: 0, matchLength: 9 }] });
    expect(await terms('"needle transcript" omega')).toMatchObject({ count: 0 });
    expect(await terms('"needle.*"')).toMatchObject({ count: 0 }); // Punctuation is literal, not a pattern.
    expect((await fetch(`${baseUrl}/api/sessions/search?syntax=terms&q=${encodeURIComponent('a b c d e f g h i j k l m')}`)).status).toBe(400);
    expect(await terms('Needle Search')).toMatchObject({ count: 0 }); // Do not mix body terms with title terms.
    expect(await terms('target Search')).toMatchObject({ count: 1, results: [{ sessionId: created.id, field: 'title', matchStart: 7, matchLength: 6 }] });
    const page = await fetch(`${baseUrl}/api/sessions/${created.id}/messages?limit=2`).then(response => response.json()) as {
      messages: Array<{ id: string; content: string }>; hasMore: boolean; nextBefore: string; total: number;
    };
    expect(page).toMatchObject({ messages: expect.any(Array), hasMore: true, total: 3, nextBefore: expect.any(String) });
    expect(page.messages).toHaveLength(2);
    const previous = await fetch(`${baseUrl}/api/sessions/${created.id}/messages?limit=2&before=${encodeURIComponent(page.nextBefore)}`)
      .then(response => response.json()) as { messages: Array<{ content: string }>; start: number; end: number };
    expect(previous).toMatchObject({ start: 0, end: 1, messages: [{ content: 'alpha' }] });
    const target = await fetch(`${baseUrl}/api/sessions/${created.id}/messages?limit=1&around=${encodeURIComponent(search.results[0]!.messageId)}`)
      .then(response => response.json()) as { messages: Array<{ content: string }>; targetIndex: number };
    expect(target).toMatchObject({ targetIndex: 1, messages: [{ content: 'needle in the transcript' }] });
    const mismatched = await fetch(`${baseUrl}/api/sessions/${created.id}/messages?${new URLSearchParams({ expectedCwd: path.join(webRoot, 'other'), limit: '1' })}`);
    expect(mismatched.status).toBe(409); expect(await mismatched.json()).toMatchObject({ code: 'SESSION_CHECKOUT_CHANGED' });
    const summaries = await fetch(`${baseUrl}/api/sessions?cwd=${encodeURIComponent(webRoot)}&messageLimit=0&includeCommands=false`)
      .then(response => response.json()) as Array<{ id: string; messages: unknown[]; messagePage: { total: number } }>;
    expect(summaries.find(session => session.id === created.id)).toMatchObject({
      messages: [], messagePage: { total: 3 },
    });
    expect(await fetch(`${baseUrl}/api/sessions/${created.id}/info`).then(response => response.json())).toMatchObject({
      id: created.id,
      counts: { user: 3, toolCalls: 0, toolResults: 0, total: 3 },
      usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 40, cacheWriteTokens: 5, totalTokens: 120, costUsd: 0.004 },
      cacheHitRate: 0.4,
      contextUsedTokens: 120,
      estimatedContextTokens: 22,
      cwd: webRoot,
    });
    const exported = await fetch(`${baseUrl}/api/sessions/${created.id}/export?format=markdown`);
    expect(exported.headers.get('content-disposition')).toContain('attachment');
    expect(await exported.text()).toContain('needle in the transcript');
    await fetch(`${baseUrl}/api/sessions/${created.id}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'user', content: '<review & notes>' }),
    });
    const inlineUrl = `${baseUrl}/api/sessions/${created.id}/export?inline=1`;
    const inline = await fetch(`${inlineUrl}&expectedCwd=${encodeURIComponent(webRoot)}`);
    expect(inline.status).toBe(200);
    expect(inline.headers.get('content-type')).toContain('text/html');
    expect(inline.headers.get('content-disposition')).toBeNull();
    expect(inline.headers.get('cache-control')).toBe('no-store');
    expect(inline.headers.get('content-security-policy')).toContain("default-src 'none'");
    const html = await inline.text();
    expect(html).toContain('<pre>&lt;review &amp; notes&gt;</pre>');
    expect(html).not.toContain('<review & notes>');
    expect((await fetch(inlineUrl)).status).toBe(400);
    expect((await fetch(`${inlineUrl}&expectedCwd=${encodeURIComponent(path.join(webRoot, 'other'))}`)).status).toBe(409);
    await fetch(`${baseUrl}/api/sessions/${created.id}`, { method: 'DELETE' });
  });

  it('runs a detached terminal command and replays progressive output', async () => {
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    const session = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd: webRoot }),
    }).then(response => response.json()) as { id: string };
    const started = await fetch(`${baseUrl}/api/agent/commands`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: session.id, cwd: webRoot, command: "printf 'terminal-output'", excludedFromContext: false }),
    });
    expect(started.status).toBe(202);
    const command = await started.json() as { id: string };
    let snapshot: { status: string; output: string } | undefined;
    for (let attempt = 0; attempt < 100; attempt++) {
      snapshot = await fetch(`${baseUrl}/api/agent/commands/${command.id}`).then(response => response.json()) as typeof snapshot;
      if (snapshot?.status !== 'running') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(snapshot).toMatchObject({ status: 'completed', output: 'terminal-output' });
    const events = await fetch(`${baseUrl}/api/agent/commands/${command.id}/events?after=0`).then(response => response.text());
    expect(events).toContain('event: output');
    expect(events).toContain('terminal-output');
    expect(events).toContain('event: exit');
    await fetch(`${baseUrl}/api/sessions/${session.id}`, { method: 'DELETE' });
  });

  it('hosts an interactive PTY with input, resize, replay offsets, and explicit termination', async () => {
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    const created = await fetch(`${baseUrl}/api/terminals`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, cols: 88, rows: 22, name: 'Integration PTY' }),
    });
    expect(created.status).toBe(201);
    const terminal = await created.json() as { id: string; status: string; cols: number; rows: number };
    expect(terminal).toMatchObject({ status: 'running', cols: 88, rows: 22 });

    const resized = await fetch(`${baseUrl}/api/terminals/${terminal.id}/resize`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cols: 100, rows: 30 }),
    });
    expect(await resized.json()).toMatchObject({ cols: 100, rows: 30 });
    expect((await fetch(`${baseUrl}/api/terminals/${terminal.id}/input`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: "printf 'pty-ready\\n'\r" }),
    })).status).toBe(200);

    const controller = new AbortController();
    const stream = await fetch(`${baseUrl}/api/terminals/${terminal.id}/events?after=0`, { signal: controller.signal });
    const reader = stream.body!.getReader();
    let replay = '';
    for (let attempt = 0; attempt < 30 && !replay.includes('pty-ready'); attempt++) {
      const chunk = await reader.read();
      replay += new TextDecoder().decode(chunk.value);
      if (chunk.done) break;
    }
    controller.abort();
    expect(replay).toContain('event: connection.ready');
    expect(replay).toContain('event: output');
    expect(replay).toContain('pty-ready');
    expect(replay).toMatch(/"endOffset":\d+/);

    const revoked = await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    expect(revoked.status).toBe(200);
    expect((await fetch(`${baseUrl}/api/terminals/${terminal.id}/input`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: 'pwd\r' }),
    })).status).toBe(409);
    const closed = await fetch(`${baseUrl}/api/terminals/${terminal.id}`, { method: 'DELETE' });
    expect(await closed.json()).toMatchObject({ status: 'killed' });
    expect((await fetch(`${baseUrl}/api/terminals/${terminal.id}`)).status).toBe(404);
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
  });

  it('compacts conversation history and exposes lifecycle events for replay', async () => {
    const session = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Compaction', cwd: webRoot }),
    }).then(response => response.json()) as { id: string };
    for (const content of ['one', 'two', 'three', 'four']) {
      await fetch(`${baseUrl}/api/sessions/${session.id}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'user', content }),
      });
    }
    const response = await fetch(`${baseUrl}/api/agent/sessions/${session.id}/compact`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'mock', instruction: 'Keep decisions.' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      summary: '[Mock AI Response]', tokensBefore: expect.any(Number), tokensAfter: expect.any(Number),
      session: { metadata: { compactionSummary: '[Mock AI Response]' } },
    });

    const controller = new AbortController();
    const stream = await fetch(`${baseUrl}/api/agent/sessions/${session.id}/events?after=0`, { signal: controller.signal });
    const reader = stream.body!.getReader();
    let replay = '';
    for (let attempt = 0; attempt < 10 && !replay.includes('compaction.completed'); attempt++) {
      const chunk = await reader.read();
      replay += new TextDecoder().decode(chunk.value);
      if (chunk.done) break;
    }
    controller.abort();
    expect(replay).toContain('compaction.started');
    expect(replay).toContain('compaction.completed');
    await fetch(`${baseUrl}/api/sessions/${session.id}`, { method: 'DELETE' });
  });

  it('refuses a model write after persisted trust is revoked during the actual HTTP provider turn', async () => {
    const cwd = path.join(webRoot, 'revoked-model-write'); await mkdir(cwd);
    await writeFile(path.join(cwd, 'AGENTS.md'), 'Protected project');
    const trustHeaders = { 'Content-Type': 'application/json' };
    expect((await fetch(`${baseUrl}/api/workspaces/trust`, { method: 'POST', headers: trustHeaders,
      body: JSON.stringify({ cwd, confirm: true }) })).status).toBe(200);
    let calls = 0;
    const stream = vi.spyOn(MockProvider.prototype, 'streamChat').mockImplementation(async (messages, _chunk, complete) => {
      if (++calls === 1) {
        expect((await fetch(`${baseUrl}/api/workspaces/trust`, { method: 'DELETE', headers: trustHeaders,
          body: JSON.stringify({ cwd, confirm: true }) })).status).toBe(200);
        complete?.({ content: '', toolCalls: [{ id: 'revoked', name: 'write', input: { path: 'unsafe.txt', content: 'unsafe' } }] });
      } else {
        expect(messages.some(message => message.role === 'tool' && /trust/i.test(message.content))).toBe(true);
        complete?.({ content: 'Revocation respected' });
      }
    });
    try {
      const response = await fetch(`${baseUrl}/api/agent/runs`, { method: 'POST', headers: trustHeaders,
        body: JSON.stringify({ cwd, provider: 'mock', input: 'Try a write' }) });
      expect(response.status).toBe(202); const { run } = await response.json() as { run: { id: string } };
      await vi.waitFor(async () => {
        const snapshot = await fetch(`${baseUrl}/api/agent/runs/${run.id}`).then(result => result.json()) as { phase: string };
        expect(snapshot.phase).toBe('completed');
      });
      expect(calls).toBe(2); await expect(readFile(path.join(cwd, 'unsafe.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { stream.mockRestore(); }
  });

  it('refuses anonymous rebinding Hosts on real safe routes without trusting forwarded headers', async () => {
    vi.stubEnv('AI_HARNESS_AUTH_TOKEN', ''); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', '');
    vi.stubEnv('AI_HARNESS_ALLOWED_ORIGINS', ''); vi.stubEnv('AI_HARNESS_TRUST_PROXY', '1');
    for (const route of ['/health', '/api/auth/status', '/api/providers', '/api/plugins']) {
      expect((await requestWithHost(baseUrl, 'GET', route, 'rebind.attacker')).status).toBe(403);
    }
    const spoofed = await requestWithHost(baseUrl, 'GET', '/api/providers', 'rebind.attacker', undefined, {
      'X-Forwarded-Host': new URL(baseUrl).host, 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '127.0.0.1' });
    expect(spoofed.status).toBe(403);
    expect((await fetch(`${baseUrl}/api/providers`)).status).toBe(200);
  });

  it('conserves cookie, Origin and explicit public-link policy through a real reverse proxy', async () => {
    vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'proxy-user-secret');
    vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'proxy-admin-secret');
    vi.stubEnv('AI_HARNESS_ALLOWED_ORIGINS', 'https://proxy.example');
    vi.stubEnv('AI_HARNESS_PUBLIC_URL', 'https://proxy.example/base');
    vi.stubEnv('AI_HARNESS_TRUST_PROXY', '1');
    const proxy = createServer((request, response) => {
      const upstream = requestHttp(new URL(request.url!, baseUrl), { method: request.method,
        headers: { ...request.headers, host: new URL(baseUrl).host, 'x-forwarded-proto': 'https' } }, result => {
        response.writeHead(result.statusCode!, result.headers); result.pipe(response);
      });
      upstream.on('error', () => { response.statusCode = 502; response.end(); }); request.pipe(upstream);
    });
    await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
    try {
      const login = await fetch(`${url}/api/auth/login`, { method: 'POST',
        headers: { Origin: 'https://proxy.example', 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'proxy-admin-secret' }) });
      expect(login.status).toBe(200);
      const cookie = login.headers.get('set-cookie')!;
      expect(cookie).toContain('Secure'); expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('SameSite=Strict');
      expect(cookie).not.toContain('proxy-admin-secret');
      expect(JSON.stringify(await login.json())).not.toContain('proxy-admin-secret');
      const headers = { Cookie: cookie.split(';')[0]!, Origin: 'https://proxy.example', 'Content-Type': 'application/json' };
      expect((await fetch(`${url}/api/providers`, { headers })).status).toBe(200);
      expect((await fetch(`${url}/api/providers`, { headers: { ...headers, Origin: 'https://evil.invalid' } })).status).toBe(403);
      const created = await fetch(`${url}/api/sessions`, { method: 'POST', headers, body: JSON.stringify({ cwd: webRoot }) });
      expect(created.status).toBe(201); const session = await created.json() as { id: string };
      const shared = await fetch(`${url}/api/sessions/${session.id}/share`, { method: 'POST', headers, body: '{}' });
      expect(shared.status).toBe(201);
      expect(await shared.json()).toMatchObject({ url: expect.stringMatching(/^https:\/\/proxy\.example\/base\/share\/[a-f0-9]{32}$/u) });
      await fetch(`${url}/api/sessions/${session.id}`, { method: 'DELETE', headers });
      expect((await fetch(`${url}/api/auth/logout`, { method: 'POST', headers })).status).toBe(200);
      expect((await fetch(`${url}/api/providers`, { headers })).status).toBe(401);
    } finally { proxy.closeAllConnections(); await new Promise<void>(resolve => proxy.close(() => resolve())); }
  });

  it('supports expiring HttpOnly Web sessions while retaining bearer roles', async () => {
    vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'user-token');
    vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'admin-token');
    expect(await fetch(`${baseUrl}/api/auth/status`).then(response => response.json())).toMatchObject({
      required: true, authenticated: false,
    });
    expect((await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.invalid' },
      body: JSON.stringify({ token: 'admin-token' }),
    })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'wrong' }),
    })).status).toBe(401);
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'admin-token' }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie')!;
    expect(cookie).toContain('aih_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(await fetch(`${baseUrl}/api/auth/status`, { headers: { Cookie: cookie } }).then(response => response.json()))
      .toMatchObject({ authenticated: true, role: 'admin', expiresAt: expect.any(String) });
    expect((await fetch(`${baseUrl}/api/providers`, { headers: { Cookie: cookie } })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } })).status).toBe(200);
    expect(await fetch(`${baseUrl}/api/auth/status`, { headers: { Cookie: cookie } }).then(response => response.json()))
      .toMatchObject({ authenticated: false });
    const untrustedForwardedLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
      body: JSON.stringify({ token: 'admin-token' }),
    });
    expect(untrustedForwardedLogin.headers.get('set-cookie')).not.toContain('Secure');
    vi.stubEnv('AI_HARNESS_TRUST_PROXY', '1');
    const secureLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
      body: JSON.stringify({ token: 'admin-token' }),
    });
    expect(secureLogin.headers.get('set-cookie')).toContain('Secure');
  });

  it('guards every MCP OAuth endpoint with administrator capability and Origin checks', async () => {
    vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'user-token');
    vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'admin-token');
    const descriptor = { scope: 'global', name: 'docs', configKey: 'a'.repeat(64) };
    const routes = [
      { path: '/oauth/status', method: 'POST', body: { servers: [descriptor] } },
      { path: '/oauth/start', method: 'POST', body: descriptor },
      { path: '/oauth/flows/00000000-0000-4000-8000-000000000123', method: 'GET' },
      { path: '/oauth/flows/00000000-0000-4000-8000-000000000123/redirect', method: 'POST', body: { redirectUrl: 'http://127.0.0.1/callback' } },
      { path: '/oauth/flows/00000000-0000-4000-8000-000000000123', method: 'DELETE' },
      { path: '/oauth/logout', method: 'POST', body: descriptor },
    ];
    for (const route of routes) {
      const init = { method: route.method, body: route.body ? JSON.stringify(route.body) : undefined };
      expect((await fetch(`${baseUrl}/api/mcp${route.path}`, {
        ...init, headers: { 'Content-Type': 'application/json' },
      })).status).toBe(401);
      expect((await fetch(`${baseUrl}/api/mcp${route.path}`, {
        ...init, headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      })).status).toBe(403);
      if (route.method !== 'GET') {
        expect((await fetch(`${baseUrl}/api/mcp${route.path}`, {
          ...init,
          headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json', Origin: 'https://evil.invalid' },
        })).status).toBe(403);
      }
    }
    const status = await fetch(`${baseUrl}/api/mcp/oauth/status`, {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ servers: [] }),
    });
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ statuses: [] });
  });

  it('enforces user and administrator API permissions', async () => {
    vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'user-token');
    vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'admin-token');

    expect((await fetch(`${baseUrl}/api/providers`)).status).toBe(401);
    for (const [headers, status] of [[{}, 401], [{ Authorization: 'Bearer admin-token', Origin: 'https://evil.invalid' }, 403]] as const) {
      const denied = await fetch(`${baseUrl}/api/agent/sessions/missing/events`, { headers });
      expect(denied.status).toBe(status); expect(denied.headers.get('content-type')).toContain('application/json');
    }
    for (const route of ['/api/plugins', '/api/files/upload']) {
      expect((await fetch(`${baseUrl}${route}`, { method: 'POST',
        headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(403);
    }
    expect((await fetch(`${baseUrl}/api/providers`, {
      headers: { Authorization: 'Bearer user-token' },
    })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/models`, {
      headers: { Authorization: 'Bearer user-token' },
    })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/mcp`, {
      headers: { Authorization: 'Bearer user-token' },
    })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/mcp/actions`, {
      method: 'POST',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'set-enabled', scope: 'global', revision: null, names: ['alpha'], enabled: false,
      }),
    })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/mcp/preview`, {
      method: 'POST',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'npx public-mcp-server' }),
    })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/mcp/preview`, {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'npx public-mcp-server' }),
    })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/models/enabled`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabledModels: ['mock:mock-model'] }),
    })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/skills`, {
      headers: { Authorization: 'Bearer user-token' },
    })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/skills/enabled`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabledSkills: [] }),
    })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/subagents/settings`, {
      headers: { Authorization: 'Bearer user-token' },
    })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/subagents/settings`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxConcurrency: 2 }),
    })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/agent/sessions/missing/events`, {
      headers: { Authorization: 'Bearer user-token' },
    })).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/terminals`, {
      method: 'POST',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot }),
    })).status).toBe(403);
    const adminTerminal = await fetch(`${baseUrl}/api/terminals`, {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot }),
    });
    expect(adminTerminal.status).not.toBe(401);
    expect(adminTerminal.status).not.toBe(403);
    if (adminTerminal.status === 201) {
      const terminal = await adminTerminal.json() as { id: string };
      await fetch(`${baseUrl}/api/terminals/${terminal.id}`, {
        method: 'DELETE', headers: { Authorization: 'Bearer admin-token' },
      });
    }
    expect((await fetch(`${baseUrl}/api/config`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer user-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'openai', apiKey: 'not-persisted' }),
    })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/configuration/scope`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', values: { model: 'forbidden' } }),
    })).status).toBe(403);
    const configured = await fetch(`${baseUrl}/api/configuration/scope`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', values: { model: 'configured-model', autoCompaction: false } }),
    });
    expect(await configured.json()).toMatchObject({ values: { model: 'configured-model', autoCompaction: false } });
    expect(await fetch(`${baseUrl}/api/configuration/effective`, {
      headers: { Authorization: 'Bearer user-token' },
    }).then(response => response.json())).toMatchObject({
      values: { model: 'configured-model', autoCompaction: false },
      provenance: { model: { scope: 'global', source: 'global' } },
    });
    expect((await fetch(`${baseUrl}/api/configuration/scope`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', values: { apiKey: 'must-not-persist' } }),
    })).status).toBe(400);
    await fetch(`${baseUrl}/api/configuration/scope`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', values: {} }),
    });
  });

  it('resolves session settings with provenance and restores inheritance when overrides are cleared', async () => {
    const created = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Scoped settings', cwd: webRoot }),
    }).then(response => response.json()) as { id: string; workspaceId?: string };

    const updated = await fetch(`${baseUrl}/api/sessions/${created.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'session-model', thinking: 'high', toolPreset: 'read-only', autoCompaction: false }),
    });
    expect(await updated.json()).toMatchObject({
      model: 'session-model', thinking: 'high', toolPreset: 'read-only', autoCompaction: false,
    });
    expect(await fetch(`${baseUrl}/api/configuration/effective?sessionId=${encodeURIComponent(created.id)}`)
      .then(response => response.json())).toMatchObject({
      values: { model: 'session-model', thinking: 'high', toolPreset: 'read-only', autoCompaction: false },
      provenance: {
        model: { scope: 'session', source: created.id },
        autoCompaction: { scope: 'session', source: created.id },
      },
    });

    const cleared = await fetch(`${baseUrl}/api/sessions/${created.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: null, thinking: null, toolPreset: null, autoCompaction: null }),
    });
    expect(await cleared.json()).toMatchObject({ id: created.id });
    const inherited = await fetch(`${baseUrl}/api/configuration/effective?sessionId=${encodeURIComponent(created.id)}`)
      .then(response => response.json()) as { values: Record<string, unknown>; provenance: Record<string, { scope: string }> };
    expect(inherited.values).toMatchObject({ thinking: 'off', toolPreset: 'default', autoCompaction: true });
    expect(inherited.values.model).toBeUndefined();
    expect(inherited.provenance.autoCompaction?.scope).toBe('default');
    await fetch(`${baseUrl}/api/sessions/${created.id}`, { method: 'DELETE' });
  });

  it('applies validated environment defaults as locked effective settings', async () => {
    vi.stubEnv('AI_HARNESS_DEFAULT_MODEL', 'environment-model');
    vi.stubEnv('AI_HARNESS_DEFAULT_THINKING', 'xhigh');
    vi.stubEnv('AI_HARNESS_DEFAULT_TOOL_PRESET', 'read-only');
    vi.stubEnv('AI_HARNESS_AUTO_COMPACTION', 'off');
    expect(await fetch(`${baseUrl}/api/configuration/effective`).then(response => response.json())).toMatchObject({
      values: {
        model: 'environment-model', thinking: 'xhigh', toolPreset: 'read-only', autoCompaction: false,
      },
      provenance: {
        model: { scope: 'environment', source: 'environment' },
        thinking: { scope: 'environment', source: 'environment' },
        toolPreset: { scope: 'environment', source: 'environment' },
        autoCompaction: { scope: 'environment', source: 'environment' },
      },
    });
  });

  it('delivers shared instructions, keeps effective settings ephemeral, and supports explicit session overrides', async () => {
    await fetch(`${baseUrl}/api/workspaces/trust`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: webRoot, confirm: true }),
    });
    const projectInstructions = path.join(webRoot, 'AGENTS.override.md');
    const agentDirectory = path.join(webRoot, '.data');
    await writeFile(projectInstructions, 'ephemeral server-side project instructions');
    await mkdir(agentDirectory, { recursive: true });
    await writeFile(path.join(agentDirectory, 'SYSTEM.md'), 'server-side global system prompt');
    await writeFile(path.join(agentDirectory, 'AGENTS.md'), 'server-side global context');
    const created = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Inherited run', cwd: webRoot }),
    }).then(response => response.json()) as { id: string; workspaceId: string };
    await fetch(`${baseUrl}/api/configuration/scope`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'project', scopeId: created.workspaceId,
        values: { model: 'project-model', thinking: 'high', toolPreset: 'chat-only', autoCompaction: false },
      }),
    });
    const waitForCompletion = async (runId: string): Promise<void> => {
      // Polling every 10ms spends the shared GET quota on simulated typing.
      // Replay/live SSE preserves the same one-second wait without retrying 429s.
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), 1000);
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        const response = await fetch(`${baseUrl}/api/agent/sessions/${created.id}/events?after=0`, {
          signal: controller.signal,
        });
        expect(response.status).toBe(200);
        reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffered = '';
        let completed = false;
        while (!completed) {
          const chunk = await reader.read();
          if (chunk.done) throw new Error('Agent event stream ended before completion');
          buffered += decoder.decode(chunk.value, { stream: true });
          let boundary: number;
          while ((boundary = buffered.indexOf('\n\n')) !== -1) {
            const frame = buffered.slice(0, boundary); buffered = buffered.slice(boundary + 2);
            const data = frame.split('\n').find(line => line.startsWith('data: '));
            if (!data) continue;
            const event = JSON.parse(data.slice(6)) as { type?: string; runId?: string; sessionId?: string };
            // Earlier runs are replayed too; their terminal events cannot settle this wait.
            if (event.runId !== runId || event.sessionId !== created.id) continue;
            if (event.type === 'run.failed' || event.type === 'run.stopped') {
              throw new Error(`Agent run terminated: ${event.type}`);
            }
            if (event.type === 'run.completed') completed = true;
          }
        }
        const stateResponse = await fetch(`${baseUrl}/api/agent/sessions/${created.id}/state`, {
          signal: controller.signal,
        });
        expect(stateResponse.status).toBe(200);
        expect(await stateResponse.json()).toMatchObject({ run: { id: runId, phase: 'completed' } });
      } finally {
        clearTimeout(deadline);
        controller.abort();
        await reader?.cancel().catch(() => undefined);
      }
    };

    let capturedProviderBody: { messages?: Array<{ role?: string; content?: string }> } | undefined;
    const captureServer = createServer((request, response) => {
      let requestBody = '';
      request.setEncoding('utf8');
      request.on('data', chunk => { requestBody += chunk; });
      request.on('end', () => {
        capturedProviderBody = JSON.parse(requestBody) as typeof capturedProviderBody;
        response.writeHead(200, { 'Content-Type': 'text/event-stream' });
        response.end('data: {"choices":[{"delta":{"content":"captured"}}]}\n\ndata: [DONE]\n\n');
      });
    });
    await new Promise<void>((resolve, reject) => {
      captureServer.once('error', reject);
      captureServer.listen(0, '127.0.0.1', resolve);
    });
    const captureAddress = captureServer.address();
    if (!captureAddress || typeof captureAddress === 'string') throw new Error('Capture provider did not bind');
    try {
      const providerResponse = await fetch(`${baseUrl}/api/provider-registry/custom`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'instruction-capture',
          name: 'Instruction capture',
          baseUrl: `http://127.0.0.1:${captureAddress.port}/v1`,
          dialect: 'openai-completions',
          apiKey: 'capture-key',
        }),
      });
      expect(providerResponse.status).toBe(201);
      const captureRun = await fetch(`${baseUrl}/api/agent/runs`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: created.id,
          cwd: webRoot,
          provider: 'instruction-capture',
          input: 'Capture instructions',
          settingOverrides: [],
        }),
      });
      expect(captureRun.status).toBe(202);
      const captured = await captureRun.json() as { run: { id: string } };
      await waitForCompletion(captured.run.id);
      const deliveredSystemPrompt = capturedProviderBody?.messages
        ?.find(message => message.role === 'system')?.content;
      expect(deliveredSystemPrompt).toContain('server-side global system prompt');
      expect(deliveredSystemPrompt).toContain('server-side global context');
      expect(deliveredSystemPrompt).toContain('ephemeral server-side project instructions');
    } finally {
      await fetch(`${baseUrl}/api/provider-registry/custom/instruction-capture`, { method: 'DELETE' });
      await new Promise<void>((resolve, reject) => captureServer.close(error => error ? reject(error) : resolve()));
    }

    const inherited = await fetch(`${baseUrl}/api/agent/runs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: created.id, cwd: webRoot, provider: 'mock', input: 'Inherited settings',
        model: 'project-model', thinking: 'high', toolPreset: 'chat-only', autoCompaction: false,
        settingOverrides: [],
      }),
    }).then(response => response.json()) as {
      run: { id: string; model?: string }; session: Record<string, unknown>;
    };
    expect(inherited.run.model).toBe('project-model');
    expect(inherited.session).not.toHaveProperty('model');
    expect(inherited.session).not.toHaveProperty('thinking');
    expect(inherited.session).not.toHaveProperty('toolPreset');
    expect(inherited.session).not.toHaveProperty('autoCompaction');
    await waitForCompletion(inherited.run.id);
    const persistedAfterRun = await fetch(`${baseUrl}/api/sessions/${created.id}`).then(response => response.text());
    expect(persistedAfterRun).not.toContain('server-side global system prompt');
    expect(persistedAfterRun).not.toContain('server-side global context');
    expect(persistedAfterRun).not.toContain('ephemeral server-side project instructions');

    const explicit = await fetch(`${baseUrl}/api/agent/runs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: created.id, cwd: webRoot, provider: 'mock', input: 'Explicit settings',
        model: 'session-model', thinking: 'max', toolPreset: 'full', autoCompaction: true,
        settingOverrides: ['model', 'thinking', 'toolPreset', 'autoCompaction'],
      }),
    }).then(response => response.json()) as { run: { id: string }; session: Record<string, unknown> };
    expect(explicit.session).toMatchObject({
      model: 'session-model', thinking: 'max', toolPreset: 'full', autoCompaction: true,
    });
    await waitForCompletion(explicit.run.id);

    const restored = await fetch(`${baseUrl}/api/agent/runs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: created.id, cwd: webRoot, provider: 'mock', input: 'Restore inheritance',
        model: 'project-model', thinking: 'high', toolPreset: 'chat-only', autoCompaction: false,
        settingOverrides: [],
      }),
    }).then(response => response.json()) as { run: { id: string; model?: string }; session: Record<string, unknown> };
    expect(restored.run.model).toBe('project-model');
    expect(restored.session).not.toHaveProperty('model');
    expect(restored.session).not.toHaveProperty('autoCompaction');
    await waitForCompletion(restored.run.id);

    const legacy = await fetch(`${baseUrl}/api/agent/runs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: created.id, cwd: webRoot, provider: 'mock', input: 'Legacy setting request',
        model: 'legacy-model', thinking: 'low',
      }),
    }).then(response => response.json()) as { run: { id: string; model?: string }; session: Record<string, unknown> };
    expect(legacy.run.model).toBe('legacy-model');
    expect(legacy.session).toMatchObject({ model: 'legacy-model', thinking: 'low' });
    await waitForCompletion(legacy.run.id);

    await fetch(`${baseUrl}/api/sessions/${created.id}`, { method: 'DELETE' });
    await rm(projectInstructions, { force: true });
    await rm(path.join(agentDirectory, 'SYSTEM.md'), { force: true });
    await rm(path.join(agentDirectory, 'AGENTS.md'), { force: true });
    await fetch(`${baseUrl}/api/configuration/scope`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'project', scopeId: created.workspaceId, values: {} }),
    });
  });

  it('rejects invalid session message and rename payloads', async () => {
    const created = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).then(response => response.json()) as { id: string };

    expect((await fetch(`${baseUrl}/api/sessions/${created.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'system', content: 'invalid' }),
    })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/sessions/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '   ' }),
    })).status).toBe(400);

    await fetch(`${baseUrl}/api/sessions/${created.id}`, { method: 'DELETE' });
  });
});
