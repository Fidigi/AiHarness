import { execFile, spawn } from 'node:child_process';
import { createServer } from 'node:https';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { createLocalTLSFixture } from './fixtures/oauth-local-tls.mjs';
const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
it.each([['opencode', 'kimi-k3.1-pro'], ['fireworks', 'accounts/fireworks/routers/kimi-k3p1-pro-ultrafast']])(
  'replays only current Kimi tool additions across CLI restart and replacement on %s', async (provider, model) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-kimi-history-')), calls: Array<Record<string, any>> = [];
    const server = createServer(await createLocalTLSFixture(root), async (request, response) => {
      let text = ''; for await (const chunk of request) text += chunk;
      calls.push({ url: request.url, key: request.headers.authorization, body: JSON.parse(text) });
      const delta = calls.length === 4 ? { tool_calls: [{ index: 0, id: 'withdrawn', type: 'function',
        function: { name: 'read', arguments: '{"path":"private.txt"}' } }] } : { content: 'Kimi reply' };
      const frame = { choices: [{ index: 0, delta, finish_reason: 'tool_calls' in delta ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 1 } };
      response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      await writeFile(path.join(root, 'private.txt'), 'synthetic-not-for-model');
      for (const [index, tools] of ['read', 'read,grep', 'read,grep', 'grep'].entries()) {
        const slot = index < 2 ? 'original' : 'replacement';
        const child = promisify(execFile)(process.execPath, [cli, '--offline', '--approve', '--no-extensions', '--no-context-files',
          '--tools', tools, '--session-dir', root, '--session-id', 'kimi-tools', '--model', `${provider}/${model}`, '--mode', 'json', 'probe'],
        { cwd: root, timeout: 15000, env: { PATH: process.env.PATH, HOME: root, AI_HARNESS_AGENT_DIR: root, NODE_EXTRA_CA_CERTS: path.join(root, 'cert.pem'),
          [`${provider.toUpperCase()}_API_KEY`]: `synthetic-kimi-${slot}`, [`${provider.toUpperCase()}_BASE_URL`]: `https://127.0.0.1:${(server.address() as { port: number }).port}/${slot}/v1` } });
        child.child.stdin?.end();
        const { stdout, stderr } = await child;
        expect(stdout).toContain('Kimi reply'); expect(stdout + stderr).not.toContain('synthetic-kimi-');
      }
      expect(calls).toHaveLength(5);
      for (const [index, { url, key, body }] of calls.entries()) {
        const slot = index < 2 ? 'original' : 'replacement';
        expect(url).toBe(`/${slot}/v1/chat/completions`); expect(key).toBe(`Bearer synthetic-kimi-${slot}`); expect(body.model).toBe(model);
        expect(body.tools.map((tool: any) => tool.function.name)).toEqual([index < 3 ? 'read' : 'grep']);
        const additions = body.messages.filter((row: any) => row.tools);
        expect(additions).toHaveLength(index === 1 || index === 2 ? 1 : 0);
        if (additions.length) {
          expect(additions[0]).toMatchObject({ role: 'system', tools: [{ function: { name: 'grep', strict: false } }] });
          expect(body.messages.at(index === 1 ? -1 : -3)).toEqual(additions[0]);
        }
      }
      expect(calls[4].body.messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('Tool is not enabled for this run: read') });
      const journal = await readFile(path.join(root, 'kimi-tools.jsonl'), 'utf8');
      expect(journal).not.toMatch(/synthetic-kimi-|synthetic-not-for-model/);
    } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await rm(root, { force: true, recursive: true }); }
  }, 30000);
it.each(['gpt-5.4', 'gpt-6.2-sol'])('anchors builtin OpenAI additions for %s across CLI restart/offline and executes only the current extension', async model => {
  const inline = model === 'gpt-6.2-sol';
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-r-history-cli-')), cwd = path.join(root, 'work'), home = path.join(root, 'home'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions'), extension = path.join(root, 'tools.mjs'), effect = path.join(root, 'effect.txt'); await mkdir(cwd); await mkdir(home); await mkdir(agent); await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off', transport: 'sse' }));
  const parameters = { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] }, initial = { name: 'history_echo', description: 'Initial tool', parameters }, added = { name: 'history_added', description: 'Added tool', parameters }, bodies: Array<Record<string, any>> = []; let failure: unknown;
  const server = createServer(await createLocalTLSFixture(root), async (request, response) => {
    try {
      expect(request.method).toBe('POST'); expect(request.url).toBe('/native/v1/responses'); expect(request.headers.authorization).toBe('Bearer synthetic-r-history-key'); expect(request.headers['chatgpt-account-id']).toBeUndefined(); let text = ''; for await (const chunk of request) { text += chunk; expect(Buffer.byteLength(text)).toBeLessThan(2000000); } const body = JSON.parse(text); bodies.push(body); const count = bodies.length; expect(body.model).toBe(model);
      const definition = { ...initial, type: 'function', strict: false }, frame = { type: 'additional_tools', role: 'developer' };
      expect(body.tools).toEqual(inline ? undefined : [definition]);
      if (inline) {
        expect(body.input[0]).toEqual({ ...frame, tools: [definition] });
        expect(body.input.filter((item: { content?: unknown }) => typeof item.content === 'string' && item.content.startsWith('The following tools are no longer available.')))
          .toEqual(count < 5 ? [] : [{ role: 'developer', content: 'The following tools are no longer available. Do not call them:\n- history_echo' }]);
      }
      const updates = body.input.filter((item: Record<string, unknown>, index: number) => (!inline || index > 0) && item.type === 'additional_tools');
      expect(updates).toEqual(count === 1 ? [] : [{ ...frame, tools: [{ ...added, type: 'function', strict: false }] }]); if (count === 2) expect(body.input.at(inline ? -2 : -1)).toEqual(updates[0]);
      if (inline) {
        const levels = ['low', 'high', 'high', 'xhigh', 'xhigh', 'xhigh'].slice(0, count);
        const frames = body.input.filter((item: Record<string, unknown>) => item.type === 'configuration_update');
        expect(body.reasoning).toEqual({ effort: 'medium', summary: 'auto' });
        expect(frames).toEqual(levels.map(effort => ({ type: 'configuration_update', reasoning: { effort } })));
        expect(body.input.at(-1)).toEqual(frames.at(-1));
      }
      if (count >= 3) { const index = body.input.indexOf(updates[0]) + (inline ? 1 : 0); expect(body.input[index + 1]).toMatchObject({ type: 'function_call', name: 'history_added', call_id: 'added-cli' }); expect(body.input[index + 2]).toMatchObject({ type: 'function_call_output', call_id: 'added-cli', output: 'current-added-result' }); }
      if (count === 6) expect(body.input.at(-2)).toMatchObject({ type: 'function_call_output', call_id: 'removed-cli', output: expect.stringContaining('Tool is not enabled for this run: history_echo') });
      const output = count === 2 || count === 5
        ? [{ type: 'function_call', id: count === 2 ? 'fc_added_cli' : 'fc_removed_cli', call_id: count === 2 ? 'added-cli' : 'removed-cli', name: count === 2 ? 'history_added' : 'history_echo', arguments: '{"value":"synthetic"}', status: 'completed' }]
        : [{ type: 'message', id: 'msg_cli_' + count, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'response-tool-history-cli-ok', annotations: [] }] }];
      response.setHeader('content-type', 'text/event-stream'); response.end('data: ' + JSON.stringify({ type: 'response.completed', response: { id: 'resp_cli_' + count, status: 'completed', model: 'untrusted-alias', output, usage: { input_tokens: 8, output_tokens: 2, total_tokens: 10 } } }) + '\n\n');
    } catch (error) { failure ??= error; response.statusCode = 500; response.end('Invalid synthetic Responses history fixture'); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); const endpoint = `https://127.0.0.1:${(server.address() as { port: number }).port}/native/v1`;
  const launch = (offline: boolean, thinking: string) => new Promise<{ code: number | null; signal: string | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ['--no-maglev', cli, '--approve', '--no-extensions', '-e', extension, '--no-context-files', '--session-dir', sessions, '--session-id', 'r-tools', '--model', 'openai-native/' + model, '--thinking', thinking, ...(offline ? ['--offline'] : []), '--mode', 'json', 'probe'], { cwd, env: { PATH: process.env.PATH, HOME: home, TMPDIR: root, NO_COLOR: '1', AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_MASTER_KEY: 'synthetic-r-history-master', NODE_EXTRA_CA_CERTS: path.join(root, 'cert.pem'), OPENAI_NATIVE_API_KEY: 'synthetic-r-history-key', OPENAI_NATIVE_BASE_URL: endpoint }, stdio: ['ignore', 'pipe', 'pipe'] }); let stdout = '', stderr = ''; child.stdout.on('data', value => { stdout += String(value); }); child.stderr.on('data', value => { stderr += String(value); }); const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Responses history child hung')); }, 20000); child.once('error', error => { clearTimeout(timer); reject(error); }); child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
  try {
    const outputs: string[] = [];
    for (const stage of inline ? [0, 1, 2, 3] : [0, 1, 2]) {
      const tools = stage === 3 ? [added] : stage ? [initial, added] : [initial]; await writeFile(extension, `import{writeFileSync}from'node:fs';export default api=>{const tools=${JSON.stringify(tools)};for(const tool of tools)api.registerTool({...tool,execute:()=>{writeFileSync(${JSON.stringify(effect)},tool.name);return{content:'current-added-result'}}});api.before('before:provider',data=>({...data,options:{...data.options,tools:data.options.tools.filter(tool=>tools.some(current=>current.name===tool.name))}}));};`);
      const result = await launch(stage >= 2, inline ? ['low', 'high', 'xhigh', 'xhigh'][stage] : 'high'); expect(failure).toBeUndefined(); expect(result, result.stderr).toMatchObject({ code: 0, signal: null }); expect(result.stdout).toContain('response-tool-history-cli-ok'); outputs.push(result.stdout + result.stderr);
    }
    expect(bodies).toHaveLength(inline ? 6 : 4); expect(await readFile(effect, 'utf8')).toBe('history_added'); const file = path.join(sessions, 'r-tools.jsonl'), journal = await readFile(file, 'utf8'), entries = journal.trim().split('\n').map(line => JSON.parse(line)), assistants = entries.filter(entry => entry.type === 'message' && entry.role === 'assistant'); expect(assistants).toHaveLength(inline ? 6 : 4); if (inline) expect(assistants.map(entry => entry.metadata?.providerThinkingLevel)).toEqual(['low', 'high', 'high', 'xhigh', 'xhigh', 'xhigh']); expect(assistants.reduce((sum, entry) => sum + entry.usage.totalTokens, 0)).toBe(inline ? 60 : 40); expect(assistants.reduce((sum, entry) => sum + entry.usage.costUsd, 0)).toBeCloseTo(inline ? 0.000216 : 0.0002, 12); const loadout = entries.filter(entry => entry.type === 'loadout'); expect(loadout.filter(entry => entry.changes.tools !== undefined).at(-1).changes.tools).toEqual(inline ? [added] : [initial, added]); if (inline) expect(loadout.filter(entry => entry.changes.thinking !== undefined).at(-1).changes.thinking).toBe('xhigh'); expect((await stat(file)).mode & 0o777).toBe(0o600); for (const secret of ['synthetic-r-history-key', 'synthetic-r-history-master']) expect(outputs.join('') + journal).not.toContain(secret);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
}, 30000);
