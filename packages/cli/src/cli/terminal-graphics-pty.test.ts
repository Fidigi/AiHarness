import { createServer } from 'node:https';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn as spawnPty } from 'node-pty';
import { expect, it, vi } from 'vitest';
import { createLocalTLSFixture } from './fixtures/oauth-local-tls.mjs';
import { modelImagePng } from '../../../../tests/fixtures/model-image.mjs';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const model = 'MiniMax-M3';

it.each([['regular', 'kitty'], ['fullscreen', 'iterm2'], ['fullscreen', 'kitty'], ['regular', 'fallback']] as const)(
  'renders an admitted recent tool image in %s (%s)', async (mode, protocol) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-graphics-pty-'));
    const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), extension = path.join(root, 'fixture.mjs');
    let terminal: ReturnType<typeof spawnPty> | undefined;
    let requests = 0, exited: number | undefined, output = '';
    const wire = createServer(await createLocalTLSFixture(root), async (request, response) => {
      if (request.url !== '/prefix/v1/messages' || request.headers['x-api-key'] !== 'synthetic-terminal-image') { response.writeHead(400).end(); return; }
      for await (const _chunk of request) { /* Drain the synthetic request. */ }
      const tool = ++requests === 1;
      const events = [
        { type: 'message_start', message: { id: 'terminal-image', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 8, output_tokens: 0 } } },
        { type: 'content_block_start', index: 0, content_block: tool ? { type: 'tool_use', id: 'image-1', name: 'image_fixture', input: {} } : { type: 'text', text: 'IMAGE_PTY_READY' } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 2 } }, { type: 'message_stop' },
      ];
      response.setHeader('content-type', 'text/event-stream');
      response.end(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''));
    });
    try {
      await mkdir(cwd); await mkdir(agent);
      const data = modelImagePng(320, 160).toString('base64');
      await writeFile(extension, `export default api => api.registerTool({name:'image_fixture',description:'Synthetic fixture',parameters:{type:'object',properties:{}},execute(){return {content:'IMAGE_TOOL_RESULT',blocks:[{type:'image',mediaType:'image/png',url:'data:image/png;base64,${data}'}]}}});`);
      await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off', terminal: { imageWidthCells: 12 } }));
      await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
      const base = `https://127.0.0.1:${(wire.address() as { port: number }).port}/prefix`;
      const preload = path.join(root, 'transport.mjs');
      // Exercise the highest allocatable ID rather than relying on a random sample.
      await writeFile(preload, `import crypto from 'node:crypto';import {syncBuiltinESMExports} from 'node:module';
        const random=crypto.randomInt;crypto.randomInt=(...args)=>args.length===2&&args[0]===1&&args[1]>=2**31?args[1]-1:random(...args);
        syncBuiltinESMExports();const fetcher=fetch;globalThis.fetch=(url,init)=>{if(!String(url).startsWith(${JSON.stringify(base + '/')}))throw new Error('Non-fixture transport');return fetcher(url,init);};`);
      terminal = spawnPty(process.execPath, [cli, '--approve', '--no-extensions', '-e', extension, '--no-context-files', '--no-session',
        '--model', `minimax/${model}`, '--thinking', 'off', '--verbose', '--theme', 'dark', '--tui-mode', mode], { cwd, cols: 160, rows: 34,
        env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent, NODE_OPTIONS: '--import=' + preload,
          NODE_EXTRA_CA_CERTS: path.join(root, 'cert.pem'), MINIMAX_API_KEY: 'synthetic-terminal-image', MINIMAX_BASE_URL: base,
          TERM: 'xterm-256color', TERM_PROGRAM: protocol === 'iterm2' ? 'iTerm.app' : protocol === 'kitty' ? 'kitty' : 'unknown', NO_COLOR: '1' } });
      terminal.onData(chunk => { output += chunk; }); terminal.onExit(event => { exited = event.exitCode; });
      const wait = (marker: string) => vi.waitFor(() => expect(output, `exit ${exited}`).toContain(marker), { timeout: 4_000 });
      await wait('editor ready · Enter send'); terminal.write('use the synthetic image tool\r');
      await wait('IMAGE_PTY_READY'); await wait('[Image d’outil]');
      expect(requests).toBe(2);
      if (protocol !== 'fallback') {
        const encoded = protocol === 'kitty'
          ? [...output.matchAll(/\x1b_G(?:a=T[^;]+,)?m=([01]);([A-Za-z0-9+/=]+)\x1b\\/gu)] : undefined;
        const last = encoded?.findIndex(match => match[1] === '0');
        const blob = encoded ? encoded.slice(0, (last ?? -1) + 1).map(match => match[2]).join('')
          : /\x1b\]1337;File=size=\d+;width=12;height=3;preserveAspectRatio=1;inline=1:([A-Za-z0-9+/=]+)\x07/u.exec(output)?.[1];
        expect(blob).toBeTruthy(); expect(blob).not.toBe(data);
        const bytes = Buffer.from(blob!, 'base64');
        expect(bytes.subarray(1, 4).toString()).toBe('PNG'); expect(bytes.readUInt32BE(16)).toBe(320);
      } else expect(output).not.toMatch(/\x1b_Ga=T|\x1b\]1337;File=/u);
      terminal.write('/quit\r');
      await vi.waitFor(() => expect(exited).toBe(0), { timeout: 4_000 });
      if (mode === 'fullscreen') expect(output.split('\x1b[?1049l')[1]).not.toMatch(/\x1b_Ga=T|\x1b\]1337;File=/u);
      if (protocol === 'kitty') {
        expect(output).toContain('\x1b_Ga=T,t=d,f=100,q=2,i=2147483647,');
        if (mode === 'fullscreen') expect(output).toContain('\x1b_Ga=d,d=I,q=2,i=2147483647');
        else expect(output).not.toMatch(/\x1b\[[23]J/u);
      }
    } finally {
      if (terminal && exited === undefined) terminal.kill();
      wire.closeAllConnections(); if (wire.listening) await new Promise<void>(resolve => wire.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  }, 20_000);
