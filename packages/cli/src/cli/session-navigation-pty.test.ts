import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { spawn as spawnPty } from 'node-pty';
import { describe, expect, it, vi } from 'vitest';
import { JsonlSessionStore, SessionManager } from '@ai-harness/core';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));

it.each(['default', 'explicit'] as const)('reopens an exact journal without changing the %s destination for new sessions', async placement => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-external-journal-'));
  const cwd = path.join(root, 'work'), home = path.join(root, 'home'), agent = path.join(root, 'agent');
  const archive = new JsonlSessionStore(path.join(root, 'archives'));
  const destination = placement === 'default' ? path.join(home, '.ai-harness', 'sessions') : path.join(root, 'custom');
  const normal = new JsonlSessionStore(destination);
  let terminal: ReturnType<typeof spawnPty> | undefined;
  let exited: { exitCode: number; signal?: number } | undefined;
  let output = '';
  const wait = (text: string) => vi.waitFor(() => expect(stripVTControlCharacters(output), JSON.stringify(exited)).toContain(text), { timeout: 2_000 });
  const send = (line: string) => { output = ''; terminal!.write(`${line}\r`); };
  try {
    await mkdir(cwd); await mkdir(agent);
    const source = new SessionManager({ store: archive });
    const session = await source.create({ id: 'outside', title: 'Archived source', cwd });
    await source.addMessage(session.id, { role: 'user', content: 'Archived prompt' });
    await source.create({ id: 'unselected', title: 'Unselected archive', cwd });
    const file = archive.getSessionFilePath(session.id)!;
    const collision = placement === 'explicit' ? await new SessionManager({ store: normal }).create({ id: session.id, title: 'Normal collision', cwd }) : undefined;
    terminal = spawnPty(process.execPath, [cli, '--offline', '--no-approve', '--no-extensions', '--no-context-files',
      '--model', 'mock/mock-model', '--verbose', '--tui-mode', 'regular', '--theme', 'dark',
      '--session', file, '--name', 'Resumed archive', ...(placement === 'explicit' ? ['--session-dir', destination] : [])], {
      cwd, cols: 200, rows: 40, env: { PATH: process.env.PATH, HOME: home, AI_HARNESS_AGENT_DIR: agent, TERM: 'xterm-256color', NO_COLOR: '1' },
    });
    terminal.onData(text => { output += text; }); terminal.onExit(value => { exited = value; });
    await wait('editor ready · Enter send');
    expect((await archive.loadSession(session.id))?.title).toBe('Resumed archive');
    if (!collision) await expect(readFile(path.join(destination, 'outside.jsonl'))).rejects.toMatchObject({ code: 'ENOENT' });
    send('/list'); await wait('Resumed archive');
    expect(stripVTControlCharacters(output)).not.toMatch(/Unselected archive|Normal collision/);
    send('/fork outside 0 Forked from archive'); await wait('Forked session'); await wait('editor ready · Enter send');
    send('/clone outside Cloned from archive'); await wait('Cloned session'); await wait('editor ready · Enter send');
    send('/new New from archive'); await wait('Created:'); await wait('editor ready · Enter send');
    send('/quit'); await vi.waitFor(() => expect(exited).toMatchObject({ exitCode: 0 }), { timeout: 2_000 });
    const loaded = new SessionManager({ store: normal }); await loaded.loadAllSessions();
    expect(loaded.list().map(row => row.title).sort()).toEqual([
      'Cloned from archive', 'Forked from archive', 'New from archive', ...(collision ? ['Normal collision'] : []),
    ]);
    expect(loaded.list().find(row => row.title === 'Cloned from archive')?.messages.map(message => message.content)).toEqual(['Archived prompt']);
    expect((await archive.listSessionIds()).sort()).toEqual(['outside', 'unselected']);
  } finally {
    if (terminal && !exited) terminal.kill();
    await rm(root, { recursive: true, force: true });
  }
}, 15_000);

describe.each(['regular', 'fullscreen'] as const)('real %s terminal session selector', mode => {
  it.each(['tree', 'fork', 'none'] as const)('owns /tree and double Escape (%s)', async action => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-selector-pty-'));
    const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
    let terminal: ReturnType<typeof spawnPty> | undefined;
    let exited: { exitCode: number; signal?: number } | undefined;
    let output = '';
    const visible = () => stripVTControlCharacters(output);
    const wait = (text: string) => vi.waitFor(() => expect(visible(), JSON.stringify(exited)).toContain(text), { timeout: 2_000 });
    const ready = () => wait('editor ready · Enter send');
    const send = (keys: string) => { output = ''; terminal!.write(keys); };
    try {
      await mkdir(cwd); await mkdir(agent);
      await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ quietStartup: true,
        treeFilterMode: 'no-tools', ...(action === 'tree' ? {} : { doubleEscapeAction: action }) }));
      const store = new JsonlSessionStore(sessions);
      const manager = new SessionManager({ store });
      const source = await manager.create({ title: 'Selector fixture', cwd });
      await manager.addMessage(source.id, { role: 'user', content: 'Common root' });
      const branchPoint = source.activeLeafId!;
      await manager.addMessage(source.id, { role: 'tool', content: 'Tool result marker', toolCallId: 'fixture-tool' });
      await manager.appendCustomMessage(source.id, 'private', 'PRIVATE SELECTOR CONTENT', { display: false });
      await manager.addMessage(source.id, { role: 'assistant', content: 'Inactive branch marker' });
      const inactive = source.activeLeafId!;
      const off = manager.onBeforeBranch(event => event.entryId === inactive ? { label: 'Audit label' } : undefined);
      await manager.navigateTree(source.id, branchPoint);
      await manager.navigateTree(source.id, inactive);
      off();
      await manager.navigateTree(source.id, branchPoint);
      await manager.addMessage(source.id, { role: 'user', content: '!never-execute' });
      await manager.addMessage(source.id, { role: 'assistant', content: 'Active leaf marker' });
      const leaf = source.activeLeafId!;
      const file = store.getSessionFilePath(source.id)!;
      const before = await readFile(file);
      const launch = () => {
        exited = undefined; output = '';
        terminal = spawnPty(process.execPath, [cli, '--offline', '--no-approve', '--no-extensions', '--no-context-files', '--model', 'mock/mock-model',
          '--session-dir', sessions, '--session-id', source.id, '--verbose', '--tui-mode', mode, '--theme', 'dark'], {
          cwd, cols: 200, rows: 40, env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent,
            TERM: 'xterm-256color', NO_COLOR: '1' },
        });
        terminal.onData(text => { output += text; }); terminal.onExit(value => { exited = value; });
      };
      const quit = async () => {
        send('/quit\r');
        await vi.waitFor(() => expect(exited, visible()).toMatchObject({ exitCode: 0 }), { timeout: 2_000 });
      };
      launch(); await ready();
      if (action === 'fork') {
        send('\x1b\x1b'); await wait('Fork before user message');
        expect(visible()).toMatch(/> ○ +\[user\] !never-execute/u);
        send('\r'); await wait('Forked to new session.'); await wait('!never-execute'); await ready();
        send('\u0015'); await quit();
        const reloaded = new SessionManager({ store }); await reloaded.loadAllSessions();
        const copy = reloaded.list().find(row => row.id !== source.id);
        expect(copy?.parentId).toBe(source.id);
        expect(copy?.messages.map(message => message.content)).toEqual(['Common root']);
        expect((await readFile(file)).equals(before)).toBe(true);
        return;
      }
      // A nonempty draft cannot trigger the shortcut, and is not cleared by it.
      send('kept\x1b[D\x1b\x1b'); await wait('kept'); await delay(175);
      expect(visible()).not.toContain('Session tree [');
      send('X'); await wait('kepXt'); terminal!.write('\u0005\u0015');
      send('\x1b'); await delay(170);
      expect(visible()).not.toContain('Session tree [');
      send('\x1b');
      if (action === 'none') {
        await delay(175);
        expect(visible()).not.toContain('Session tree [');
        send('/tree\r');
      }
      await wait('Session tree [no-tools]');
      expect(visible()).not.toContain('[tool] Tool result marker');
      send('\x1b[Z'); await wait('Session tree [default]'); await wait('Tool result marker');
      send('\t\t'); await wait('Session tree [user-only]'); await wait('[user] Common root');
      send('\t'); await wait('Session tree [labeled-only]'); await wait('Audit label — Inactive branch marker');
      send('\t'); await wait('Session tree [all]'); await wait('[custom_message]');
      expect(visible()).not.toContain('PRIVATE SELECTOR CONTENT');
      send('\x1b'); await ready();
      expect((await readFile(file)).equals(before)).toBe(true);
      send('/tree\r'); await wait('Session tree [no-tools]');
      if (action === 'tree') {
        send('\x1b[27;2;65~\x1b[39:34;2u\x1b[27;2;58~'); await wait('Search: A":');
        send('\x1b[127;2u\x1b[27;2;127~\x1b[127;2u'); await wait('Search: ');
      }
      send('inactive branch'); await wait('Search: inactive branch');
      send('\r'); await wait('Summarize branch?');
      send('\x1b'); await wait('Search: inactive branch');
      send('\r'); await wait('Summarize branch?');
      send('\r'); await wait(`Navigated to ${inactive}.`); await ready();
      await quit();
      const reloaded = new SessionManager({ store }); await reloaded.loadAllSessions();
      expect(reloaded.get(source.id)?.activeLeafId).toBe(inactive);
      expect((await reloaded.getRawEntries(source.id)).some(row => row.id === leaf)).toBe(true);
      expect(await reloaded.getBranchSummaries(source.id)).toEqual([]);
      if (action === 'tree') {
        launch(); await ready();
        send('/tree\r'); await wait('Session tree [no-tools]');
        expect(visible()).toMatch(/> ● +\[assistant\] Audit label — Inactive branch marker/u);
        send('\x1b'); await ready(); await quit();
      }
    } finally {
      if (terminal && !exited) terminal.kill();
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('real terminal optional branch navigation', () => {
  for (const mode of ['regular', 'fullscreen'] as const) for (const scenario of ['choice', 'summary', 'abort', 'recall'] as const) {
    it(`${mode}/${scenario}: preserves foreground ownership and the durable branch`, async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'aih-navigation-pty-'));
      const sockets = new Set<Socket>();
      const requests: unknown[] = [];
      let heldClosed = 0;
      let terminal: ReturnType<typeof spawnPty> | undefined;
      let exited: { exitCode: number; signal?: number } | undefined;
      const server = createServer(async (request, response) => {
        let body = '';
        for await (const chunk of request) body += String(chunk);
        requests.push(JSON.parse(body));
        if (scenario === 'abort') {
          response.on('close', () => { if (!response.writableEnded) heldClosed++; });
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ id: 'pty-summary', object: 'chat.completion', model: 'fixture-model',
          choices: [{ index: 0, message: { role: 'assistant', content: 'Terminal branch outcome.' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } }));
      });
      server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
      try {
        await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
        const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
        await mkdir(cwd); await mkdir(agent);
        await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ quietStartup: true, enabledModels: ['local/*'] }));
        const manager = new SessionManager({ store: new JsonlSessionStore(sessions) });
        const session = await manager.create({ title: 'PTY navigation', cwd });
        const rootRecall = scenario === 'recall' && mode === 'fullscreen';
        const draft = rootRecall ? '!never-execute-root' : '/new Never submit recalled text';
        await manager.addMessage(session.id, { role: 'user', content: rootRecall ? draft : 'Common root' });
        const parent = session.activeLeafId!;
        if (!rootRecall) await manager.appendCustomMessage(session.id, 'notice', scenario === 'recall' ? draft : 'Useful custom context',
          scenario === 'recall' ? { display: true, details: { marker: 'PRIVATE_CUSTOM_DETAILS' } } : { display: false });
        const target = session.activeLeafId!;
        if (scenario !== 'recall') await manager.addMessage(session.id, { role: 'assistant', content: 'Abandoned result' });
        const source = session.activeLeafId!;
        terminal = spawnPty(process.execPath, [cli, '--offline', '--no-approve', '--no-extensions', '--no-context-files',
          '--model', 'local/fixture-model', '--session-dir', sessions, '--session-id', session.id,
          '--verbose', '--tui-mode', mode, '--theme', 'dark'], { cwd, cols: 200, rows: 40,
          env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent,
            LOCAL_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, LOCAL_MODEL: 'fixture-model',
            TERM: 'xterm-256color', NO_COLOR: '1' } });
        let output = '';
        terminal.onData(text => { output += text; }); terminal.onExit(value => { exited = value; });
        const visible = () => stripVTControlCharacters(output);
        const ready = () => vi.waitFor(() => expect(visible(), `PTY readiness observation: ${JSON.stringify({ exited, outputBytes: Buffer.byteLength(output) })}`).toContain('editor ready · Enter send'), { timeout: 2_000 });
        await ready();
        output = '';
        const wait = (message: string) => vi.waitFor(() => expect(visible(), JSON.stringify(exited)).toContain(message), { timeout: 2_000 });
        if (scenario === 'recall') {
          terminal.write('/tree\r'); await wait('Session tree [default]');
          expect(visible()).toContain(`> ● ${rootRecall ? '[user]' : '  [custom_message]'}`);
          output = ''; terminal.write('\r'); await wait('Summarize branch?');
          output = ''; terminal.write(rootRecall ? '\r' : '\x1b[B\r');
          await wait('Message recalled as draft.'); await ready();
          output = ''; terminal.write('\x1b[DX');
          await wait(`${draft.slice(0, -1)}X${draft.at(-1)}`);
          terminal.write(mode === 'regular' ? '\u0005\u0015' : '\u0015');
        } else terminal.write(`/navigate ${target}${scenario === 'choice' ? '' : ' --summarize'}\r`);
        if (scenario === 'abort') {
          await vi.waitFor(() => expect(requests).toHaveLength(1), { timeout: 2_000 });
          terminal.write('/new MustNotRun\r');
          await vi.waitFor(() => expect(visible()).toContain('Une commande ou saisie est déjà en cours.'), { timeout: 1_000 });
          terminal.write('\x1b\x1b');
          await vi.waitFor(() => expect(visible()).toContain('Navigation cancelled.'), { timeout: 2_000 });
          expect(visible()).not.toContain('Session tree [');
        } else if (scenario !== 'recall') {
          await vi.waitFor(() => expect(visible()).toContain(scenario === 'choice'
            ? 'Repeat with --summarize or --no-summary' : 'Branch summary saved.'), { timeout: 2_000 });
        }
        if (scenario !== 'recall') await ready();
        // Rejected concurrent input remains a draft. Readline Ctrl-U erases to
        // the caret, unlike fullscreen's clear-all: move to its end first.
        if (scenario === 'abort') terminal.write(mode === 'regular' ? '\u0005\u0015' : '\u0015');
        terminal.write('/quit\r');
        await vi.waitFor(() => expect(exited, visible()).toMatchObject({ exitCode: 0 }), { timeout: 2_000 });
        const reloaded = new SessionManager({ store: new JsonlSessionStore(sessions) });
        await reloaded.loadAllSessions();
        expect(reloaded.list()).toHaveLength(1);
        expect(requests).toHaveLength(scenario === 'choice' || rootRecall ? 0 : 1);
        expect((await reloaded.getRawEntries(session.id)).some(entry => entry.id === source)).toBe(true);
        if (scenario === 'recall') {
          const summaries = await reloaded.getBranchSummaries(session.id);
          if (rootRecall) {
            expect(reloaded.get(session.id)?.activeLeafId).toBeUndefined();
            expect(reloaded.getEffectiveContext(session.id)).toEqual([]);
            expect(summaries).toEqual([]);
          } else {
            expect(summaries).toMatchObject([{ parentEntryId: parent, fromEntryId: source, usage: { inputTokens: 12 } }]);
            expect(reloaded.get(session.id)?.activeLeafId).toBe(summaries[0].id);
            expect(JSON.stringify(requests[0])).toContain(draft);
            expect(JSON.stringify(requests[0])).not.toMatch(/Common root|PRIVATE_CUSTOM_DETAILS/);
          }
        } else if (scenario === 'summary') {
          expect(await reloaded.getBranchSummaries(session.id)).toMatchObject([
            { parentEntryId: target, fromEntryId: source, usage: { inputTokens: 12 } },
          ]);
          expect(reloaded.getEffectiveContext(session.id).flatMap(entry => entry.type === 'message' ? [entry.content] : []))
            .toEqual(['Common root', '[Custom Message: notice]\nUseful custom context',
              '[Branch Summary: PTY navigation]\nTerminal branch outcome.']);
        } else {
          expect(reloaded.get(session.id)?.activeLeafId).toBe(source);
          expect(await reloaded.getBranchSummaries(session.id)).toEqual([]);
          if (scenario === 'abort') expect(heldClosed).toBe(1);
        }
      } finally {
        if (terminal && !exited) terminal.kill();
        for (const socket of sockets) socket.destroy();
        await new Promise<void>(resolve => { server.close(() => resolve()); });
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});
