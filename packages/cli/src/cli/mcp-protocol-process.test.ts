import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const peer = fileURLToPath(new URL('../../../core/src/mcp/fixtures/test-server.mjs', import.meta.url));

it('keeps the explicit standalone profile separate from literal MCP child arguments', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-mcp-profile-'));
  try {
    const cwd = path.join(root, 'work'), selected = path.join(root, 'selected'), other = path.join(root, 'other');
    await mkdir(cwd); await mkdir(selected);
    const result = await promisify(execFile)(process.execPath, [cli, 'mcp', '--agent-dir', selected, 'add', 'peer', '--',
      process.execPath, peer, '--agent-dir', other], { cwd, timeout: 15_000,
      env: { PATH: process.env.PATH, HOME: root, AI_HARNESS_AGENT_DIR: other } });
    expect(result.stderr).toBe('');
    expect(JSON.parse(await readFile(path.join(selected, 'mcp.json'), 'utf8')).mcpServers.peer.args).toEqual([peer, '--agent-dir', other]);
    await expect(readFile(path.join(other, 'mcp.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally { await rm(root, { force: true, recursive: true }); }
});

it.each(['number', 'decimal'])('imports and tests an explicit stateless server from the emitted CLI (%s)', async format => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-mcp-dialect-'));
  try {
    const cwd = path.join(root, 'work'), profile = path.join(root, 'profile'), wire = path.join(root, 'wire.jsonl');
    await mkdir(cwd); await mkdir(profile);
    const launch = async (...args: string[]) => promisify(execFile)(process.execPath, [cli, 'mcp', ...args], { cwd, timeout: 15_000,
      env: { PATH: process.env.PATH, HOME: root, AI_HARNESS_AGENT_DIR: profile } });
    const config = { command: process.execPath, args: [peer, '--stateless', ...(format === 'decimal' ? ['--decimal-echo'] : [])], protocolVersion: '2026-07-28', env: { MCP_TEST_WIRE_LOG: wire } };
    await launch('add', 'peer', '--config', JSON.stringify(config), '--json');
    expect(JSON.parse(await readFile(path.join(profile, 'mcp.json'), 'utf8')).mcpServers.peer).toEqual(config);
    await expect(readFile(wire)).rejects.toMatchObject({ code: 'ENOENT' });
    const result = await launch('test', 'peer', '--json');
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toMatchObject({ result: { state: 'connected', toolCount: 2, serverInfo: { name: 'stateless-stdio' } } });
    expect((await readFile(wire, 'utf8')).trim().split('\n').map(line => JSON.parse(line).method)).toEqual([
      'server/discover', 'tools/list', 'resources/list', 'resources/templates/list', 'prompts/list',
    ]);
  } finally { await rm(root, { force: true, recursive: true }); }
});
