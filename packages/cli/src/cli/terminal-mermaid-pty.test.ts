import { createServer } from 'node:https';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { spawn as spawnPty } from 'node-pty';
import { expect, it, vi } from 'vitest';
import { createLocalTLSFixture } from './fixtures/oauth-local-tls.mjs';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const model = 'MiniMax-M3';
const source = '```mermaid\nflowchart LR\n  A[AlphaMarker] --> B[BetaMarker]\n```\n';
const drawing = /│ *AlphaMarker *├/u;
const prefix = `TERMINAL_MERMAID_START ${'.'.repeat(90)}\n`;
const wide = '```mermaid\nflowchart LR\n  ' + Array.from({ length: 10 }, (_, i) => `N${i}[Marker${i}]`).join(' --> ') + '\n```\n';
const warning = 'Mermaid diagram not rendered: needs 146 columns';
const trailing = `TERMINAL_MERMAID_END ${'.'.repeat(90)}\n`;

it.each([['regular', 'off'], ['regular', 'final'], ['regular', 'streaming'],
  ['fullscreen', 'off'], ['fullscreen', 'final'], ['fullscreen', 'streaming'], ['print', 'streaming']] as const)('renders %s Mermaid in mode %s', async (mode, mermaid) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-mermaid-pty-'));
  const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
  let terminal: ReturnType<typeof spawnPty> | undefined;
  let output = '', exited: number | undefined, requests = 0;
  let release: (() => void) | undefined;
  const wire = createServer(await createLocalTLSFixture(root), async (request, response) => {
    if (request.url !== '/prefix/v1/messages' || request.headers['x-api-key'] !== 'fixture-mermaid-key') { response.writeHead(400).end(); return; }
    for await (const _chunk of request) { /* Loopback fixture. */ }
    requests++;
    const send = (event: Record<string, unknown>) => response.write(`data: ${JSON.stringify(event)}\n\n`);
    response.setHeader('content-type', 'text/event-stream');
    send({ type: 'message_start', message: { id: 'diagram', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 8, output_tokens: 0 } } });
    send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    for (const text of [prefix + source.slice(0, 7), source.slice(7) + wide + trailing]) send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
    release = () => {
      send({ type: 'content_block_stop', index: 0 });
      send({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 12 } });
      send({ type: 'message_stop' }); response.end();
    };
  });
  try {
    await mkdir(cwd); await mkdir(agent);
    await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off', markdown: { mermaid }, fullscreenExitOutput: 'resume-hint' }));
    await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
    const base = `https://127.0.0.1:${(wire.address() as { port: number }).port}/prefix`;
    const preload = path.join(root, 'transport.mjs');
    await writeFile(preload, `const f=fetch;globalThis.fetch=(url,init)=>{if(!String(url).startsWith(${JSON.stringify(base + '/')}))throw new Error('Non-fixture transport');return f(url,init);};`);
    terminal = spawnPty(process.execPath, [cli, '--no-approve', '--no-extensions', '--no-context-files', '--session-dir', sessions, '--session-id', 'mermaid-fixture',
      '--model', `minimax/${model}`, '--thinking', 'off', '--verbose', '--theme', 'dark',
      ...(mode === 'print' ? ['--print', 'Draw one diagram'] : ['--tui-mode', mode])], { cwd, cols: 140, rows: 40,
      env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent, NODE_OPTIONS: '--import=' + preload,
        NODE_EXTRA_CA_CERTS: path.join(root, 'cert.pem'), MINIMAX_API_KEY: 'fixture-mermaid-key', MINIMAX_BASE_URL: base, TERM: 'xterm-256color', NO_COLOR: '1' } });
    terminal.onData(text => { output += text; }); terminal.onExit(event => { exited = event.exitCode; });
    const visible = () => stripVTControlCharacters(output);
    const wait = (text: string) => vi.waitFor(() => expect(visible().slice(-14000), `exit ${exited}`).toContain(text), { timeout: 4_000 });
    if (mode === 'print') {
      await vi.waitFor(() => expect(release).toBeTypeOf('function'), { timeout: 4_000 });
      release!(); release = undefined;
      await wait('TERMINAL_MERMAID_END');
      expect(visible().replace(/\r/g, '')).toContain(source);
      expect(output).not.toMatch(drawing);
      expect(output).not.toContain('\x1b[>7u');
      expect(visible()).not.toContain(warning);
    } else {
      await wait('editor ready · Enter send');
      output = ''; terminal.write('Draw one diagram\r');
      await wait('TERMINAL_MERMAID_START');
      if (mermaid === 'streaming') await vi.waitFor(() => expect(visible()).toMatch(drawing), { timeout: 4_000 });
      else { if (mode === 'fullscreen' || mermaid === 'off') await wait('flowchart LR'); expect(visible()).not.toMatch(drawing); }
      expect(visible()).not.toContain(warning);
      const boundary = output.length;
      expect(release).toBeTypeOf('function'); release!(); release = undefined;
      await wait('TERMINAL_MERMAID_END');
      await vi.waitFor(() => expect(stripVTControlCharacters(output.slice(boundary))).toContain('editor ready · Enter send'), { timeout: 4_000 });
      if (mermaid === 'off') expect(visible()).not.toMatch(drawing);
      else await vi.waitFor(() => expect(visible()).toMatch(drawing), { timeout: 4_000 });
      expect(visible()).toContain('N0[Marker0]');
      if (mermaid === 'off') expect(visible()).not.toContain(warning);
      else expect(stripVTControlCharacters(output.slice(boundary))).toContain(`${warning}, ${mode === 'regular' ? 136 : 138} available`);
      terminal.write('/quit\r');
    }
    await vi.waitFor(() => expect(exited).toBe(0), { timeout: 4_000 });
    expect(requests).toBe(1);
    const journal = await readFile(path.join(sessions, 'mermaid-fixture.jsonl'), 'utf8');
    expect(journal).toContain(JSON.stringify(source).slice(1, -1));
    expect(journal).toContain(JSON.stringify(wide).slice(1, -1));
    expect(journal).not.toContain(warning);
    expect(journal).not.toMatch(drawing);
  } finally {
    release?.();
    if (terminal && exited === undefined) terminal.kill();
    wire.closeAllConnections(); if (wire.listening) await new Promise<void>(resolve => wire.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
