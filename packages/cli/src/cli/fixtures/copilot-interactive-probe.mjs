import assert from 'node:assert/strict';
import { spawn as spawnChild } from 'node:child_process';
import { createLocalTLSFixture } from './oauth-local-tls.mjs';
import { indexedCopilotArchiveBlocks, indexedCopilotArchiveHistory } from './copilot-indexed-archive.mjs';
import { createServer } from 'node:https';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { EncryptedCredentialStore, ProviderCredentialService } from '@ai-harness/core';
const { spawn } = await import(process.env.AIH_TEST_PTY_MODULE ?? 'node-pty');
const requestedMode = process.argv[2], newerProfile = requestedMode === 'private-r-gpt62-rpc', gemini4 = requestedMode === 'private-c-gemini4-rpc';
const toolHistory = requestedMode === 'private-r-history-rpc' || newerProfile, messagesHistory = requestedMode === 'private-a-history-rpc';
const fable52 = requestedMode === 'private-a-fable52-rpc' || messagesHistory;
const privateMode = /^private-([acr])-(print|json|rpc)$/u.exec(toolHistory ? 'private-r-rpc' : gemini4 ? 'private-c-rpc' : fable52 ? 'private-a-rpc' : requestedMode);
const decisions = requestedMode === 'decisions-json', lateSystems = requestedMode === 'systems-rpc', warming = requestedMode === 'cache-warm-rpc';
const mode = decisions ? 'json' : lateSystems || warming ? 'rpc' : privateMode ? privateMode[2] : requestedMode; assert(['regular', 'fullscreen', 'print', 'json', 'rpc'].includes(mode));
const model = fable52 || warming ? 'claude-fable-5.2' : gemini4 ? 'gemini-4-hydrogen' : lateSystems ? 'mai-code-2' : newerProfile ? 'gpt-6.2-sol' : toolHistory ? 'gpt-6.1-sol' : privateMode?.[1] === 'a' ? 'claude-fable-5.1' : privateMode?.[1] === 'c' ? 'gemini-3.5-flash' : 'gpt-5-mini';
// Reuse the archived protocol event sequence, not its selected model identity.
const fixtureModel = fable52 || warming ? 'claude-fable-5.1' : gemini4 ? 'gemini-3.5-flash' : lateSystems ? 'gpt-5-mini' : newerProfile ? 'gpt-6.1-sol' : model;
const root = await mkdtemp(path.join(os.tmpdir(), 'aih-copilot-terminal-'));
const cwd = root + '/work', agent = root + '/agent', sessions = root + '/sessions', trace = root + '/transport.jsonl';
const master = 'disposable-copilot-terminal-master', grant = 'private-terminal-github-grant', token = 'private-terminal-inference';
const rotatedTier = gemini4 || messagesHistory ? 'individual' : 'business';
const rotatedToken = `tid=private-terminal-rotation;proxy-ep=proxy.${rotatedTier}.githubcopilot.com`;
const replacementToken = 'tid=private-terminal-replacement;proxy-ep=proxy.individual.githubcopilot.com', replacementGrant = 'private-terminal-replacement-grant';
const opaque = 'private-terminal-copilot-state';
const reference = JSON.parse(await readFile(process.env.AIH_COPILOT_RESPONSE_FILE ?? new URL('../../../../../tests/fixtures/github-copilot-routing-reference.json', import.meta.url), 'utf8'));
const events = Array.isArray(reference) ? reference : reference.rows.find(row => row.model === fixtureModel && row.case === 'user').responseEvents;
const continuation = privateMode ? JSON.parse(await readFile(process.env.AIH_COPILOT_CONTINUATION_FILE ?? new URL('../../../../../tests/fixtures/github-copilot-continuation-reference.json', import.meta.url), 'utf8')) : undefined;
const row = continuation?.rows.find(row => row.model === fixtureModel && (row.api !== 'openai-completions' || row.lane === 'details'));
const decisionFixture = decisions ? JSON.parse(await readFile(process.env.AIH_COPILOT_DECISIONS_FILE ?? new URL('../../../../../tests/fixtures/github-copilot-decisions.json', import.meta.url), 'utf8')) : undefined;
const classifierIds = ['gpt-6-luna-decisions', 'microsoft-decision-1'];
const payload = (value, secret) => JSON.parse(JSON.stringify(value).replace(/opaque-copilot-(redacted|c-sensitive-one|sensitive-tail)/gu,
  (_match, suffix) => `opaque-${secret}-copilot-${suffix}`));
const redact = value => payload(value, '[REDACTED]');
const privateFinal = row?.seed.events.filter(event => row.api === 'anthropic-messages' ? event.index !== row.seed.blocks.findIndex(block => block.type === 'tool_call')
  : row.api !== 'openai-responses' || event.output_index !== row.seed.blocks.findIndex(block => block.type === 'tool_call'))
  .map(event => {
    if (event.type === 'message_delta') return { ...event, delta: { ...event.delta, stop_reason: 'end_turn' } };
    if (event.choices) return { ...event, choices: event.choices.map(choice => {
      const delta = { ...choice.delta }; delete delta.tool_calls;
      return { ...choice, delta, finish_reason: choice.finish_reason === 'tool_calls' ? 'stop' : choice.finish_reason };
    }) };
    if (event.type === 'response.completed') return { ...event, response: { ...event.response, output: event.response.output.filter(item => item.type !== 'function_call') } };
    return event;
  });
let privateTurns = 0, exchanges = 0, replaced = false;
let terminal, child, exit, output = '', privacyTail = '', wire, held, hold = true, fixtureError;
const calls = [];
const secrets = [token, rotatedToken, grant, 'private-terminal-device', ...(gemini4 ? [replacementToken, replacementGrant] : [])];
const overlap = Math.max(...secrets.map(secret => secret.length)) - 1;
const wait = async (predicate, label) => {
  const end = performance.now() + 5000;
  while (!await predicate()) {
    assert(performance.now() < end, label + ': ' + JSON.stringify({ exit, output: output.slice(-8192),
      calls: calls.map(({ url, method, path }) => ({ url, method, path })), fixtureError: fixtureError?.name,
      transport: await readFile(trace, 'utf8').catch(() => '') }));
    await pause(10);
  }
};
const shown = () => (mode === 'fullscreen' ? output.slice(Math.max(0, output.lastIndexOf('\x1b[2J\x1b[H'))) : output).replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '');
const ready = () => shown().includes('editor ready · Enter send') && /copilot-terminal:\s*$/u.test(shown());
const command = async (text, expected) => {
  output = ''; terminal.write(text + '\r');
  await wait(() => (expected === 'ok' ? /\bok\b/u.test(shown()) : shown().includes(expected)) && ready(), text);
};
const reader = () => new ProviderCredentialService({ store: new EncryptedCredentialStore(agent + '/credentials.enc', master) });
const absent = async () => {
  const credentials = reader(); await credentials.load();
  assert.equal(await credentials.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot' }), undefined);
};
try {
  await mkdir(cwd); await mkdir(agent);
  await writeFile(agent + '/settings.json', JSON.stringify({ ...(warming ? {} : { cacheWarming: 'off' }), ...(decisions ? { codemode: {} } : {}) }));
  wire = createServer(await createLocalTLSFixture(root), async (request, response) => {
    try {
      let body = ''; for await (const chunk of request) { body += chunk; assert(body.length < 2000000); }
      calls.push({ url: request.headers['x-fixture-original-url'], path: request.url, method: request.method, authorization: request.headers.authorization, apiKey: request.headers['x-api-key'], body });
      if (request.url === '/copilot_internal/v2/token') {
        assert.equal(request.headers['x-fixture-original-url'], 'https://api.github.com/copilot_internal/v2/token');
        assert.equal(request.method, 'GET'); assert.equal(request.headers.authorization, `Bearer ${grant}`); assert.equal(body, '');
        exchanges++;
      }
      const currentToken = replaced ? replacementToken : privateMode && exchanges > 1 ? rotatedToken : token;
      const currentEndpoint = privateMode && exchanges > 1 ? `https://api.${rotatedTier}.githubcopilot.com` : 'https://api.individual.githubcopilot.com';
      if (request.url === '/models' || ['/responses', '/chat/completions', '/v1/messages?beta=true', '/v1/systemone', '/v1/decisions'].includes(request.url)) {
        assert.equal(request.headers['x-fixture-original-url'], currentEndpoint + request.url);
        assert.equal(request.headers.authorization, `Bearer ${currentToken}`); assert.equal(request.headers['x-api-key'], undefined);
      }
      if (decisions && ['/v1/systemone', '/v1/decisions'].includes(request.url)) {
        const luna = request.url === '/v1/decisions';
        assert.equal(JSON.parse(body).model, classifierIds[luna ? 0 : 1]);
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(luna ? decisionFixture.decisions : decisionFixture.systemOne)); return;
      }
      if (['/responses', '/chat/completions', '/v1/messages?beta=true'].includes(request.url)) {
        assert.equal(JSON.parse(body).model, model);
        assert.equal(request.url, warming ? '/v1/messages?beta=true' : !row || row.api === 'openai-responses' ? '/responses' : row.api === 'openai-completions' ? '/chat/completions' : '/v1/messages?beta=true');
        let selected = decisions ? JSON.parse(body).input.some(item => item.type === 'function_call_output') ? events : decisionFixture.first
          : !row ? events : ++privateTurns === 1 ? payload(row.seed.events, token) : privateTurns === 2 ? payload(privateFinal, token) : events;
        if (warming) {
          const warm = JSON.parse(body).max_tokens === 1;
          const usage = warm ? { input_tokens: 0, output_tokens: 1, cache_read_input_tokens: 80_000 } : { input_tokens: 80_000, output_tokens: 2 };
          selected = selected.flatMap(event => event.type === 'message_start' ? [{ ...event, message: { ...event.message, usage } }]
            : event.type === 'message_delta' ? [{ ...event, usage }] : warm && event.type === 'content_block_delta' ? [] : [event]);
        }
        if (gemini4 && privateTurns <= 2) {
          if (privateTurns === 2) selected = selected.map(event => ({ ...event, choices: event.choices.map(choice => {
            const { reasoning, reasoning_content, reasoning_text, reasoning_details, ...delta } = choice.delta;
            return { ...choice, delta };
          }) }));
          selected = [{ choices: [{ index: 0, delta: { reasoning_opaque: opaque }, finish_reason: null }] }, ...selected];
        }
        if (gemini4 && privateTurns === 3) selected = selected.map(event => event.usage ? { ...event, usage: { ...event.usage, reasoning_tokens: 2 } } : event);
        if (messagesHistory && privateTurns === 3) selected = JSON.parse(JSON.stringify(payload(row.seed.events, currentToken))
          .replaceAll(row.seed.blocks.find(block => block.type === 'tool_call').id, 'toolu_removed_echo'));
        if (toolHistory && privateTurns === 3) {
          const call = row.seed.blocks.find(block => block.type === 'tool_call').id.split('|');
          selected = JSON.parse(JSON.stringify(payload(row.seed.events, currentToken)).replaceAll(call[0], 'call_removed').replaceAll(call[1], 'fc_removed'));
        }
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.end(selected.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + (selected[0].type ? '' : 'data: [DONE]\n\n')); return;
      }
      const value = request.url === '/login/device/code' ? { device_code: 'private-terminal-device', user_code: 'TERMINAL-CODE', verification_uri: 'https://github.com/login/device', expires_in: 60, interval: 0.01 }
        : request.url === '/login/oauth/access_token' ? { access_token: grant }
        : request.url === '/copilot_internal/v2/token' ? { token: currentToken, expires_at: Math.floor(Date.now() / 1000) + 3600 }
        : request.url === '/models' ? { data: [{ id: model, model_picker_enabled: true },
          ...(decisions ? classifierIds.map(id => ({ id, model_picker_enabled: false, capabilities: { type: 'decisions' } })) : [])] } : undefined;
      assert(value, 'Unexpected fixture target');
      response.setHeader('content-type', 'application/json');
      if (request.url === '/models' && hold) { held = response; return; }
      response.end(JSON.stringify(value));
    } catch (error) { fixtureError = error; response.writeHead(500).end(); }
  });
  await new Promise(resolve => wire.listen(0, '127.0.0.1', resolve));
  const endpoint = `https://127.0.0.1:${wire.address().port}`;
  const preload = root + '/routing.mjs';
  await writeFile(preload, `import {appendFileSync, existsSync} from 'node:fs';
  const alarm = process.env.AIH_TEST_COPILOT_WARM_ALARM;
  if (alarm) {
    const timeout = globalThis.setTimeout, now = Date.now; let advanced = 0;
    Date.now = () => now() + advanced;
    globalThis.setTimeout = (work, delay, ...args) => {
      if (delay !== 270000 || advanced) return timeout(work, delay, ...args);
      const handle = setInterval(() => {
        if (!existsSync(alarm)) return;
        clearInterval(handle); advanced = delay; work(...args);
      }, 10);
      return handle;
    };
  }
  const original = globalThis.fetch; globalThis.fetch = (input, init) => {
    const target = new URL(String(input));
    if (target.hostname === 'localhost' && target.port === '11434') return Promise.resolve(Response.json({data:[]}));
    if (!['github.com','api.github.com','api.individual.githubcopilot.com','api.business.githubcopilot.com'].includes(target.hostname)) throw new Error('Unexpected fixture host');
    const headers = new Headers(init?.headers); headers.set('x-fixture-original-url', target.href);
    return original(new URL(target.pathname + target.search, ${JSON.stringify(endpoint)}), {...init, headers}).then(response => {
      appendFileSync(${JSON.stringify(trace)},JSON.stringify({url:target.href,status:response.status,now:Date.now()})+'\\n'); return response;
    }).catch(error => {
      appendFileSync(${JSON.stringify(trace)},JSON.stringify({url:target.href,name:error.name,code:error.cause?.code})+'\\n'); throw error;
    });
  };`);
  const bin = process.env.AIH_COPILOT_COMMAND;
  const entry = bin ? [] : [fileURLToPath(new URL('../../../dist/index.js', import.meta.url))];
  const env = { PATH: process.env.PATH, HOME: root + '/home', TERM: 'xterm-256color', NO_COLOR: '1',
    AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_MASTER_KEY: master, NODE_EXTRA_CA_CERTS: root + '/cert.pem', NODE_OPTIONS: '--import=' + preload };
  if (['print', 'json', 'rpc'].includes(mode)) {
    hold = false;
    const run = (args, input = '', afterSettled) => new Promise((resolve, reject) => {
      const alarm = root + '/warm-alarm';
      const current = spawnChild(bin ?? process.execPath, [...entry, ...args], { cwd,
        env: { ...env, ...(afterSettled ? { AIH_TEST_COPILOT_WARM_ALARM: alarm } : {}) }, stdio: ['pipe', 'pipe', 'pipe'] });
      child = current;
      let stdout = '', stderr = '';
      const timer = setTimeout(() => current.kill('SIGKILL'), 15000);
      let triggered = false;
      current.stdout.on('data', text => {
        stdout += String(text); assert(stdout.length < 1000000);
        if (afterSettled && !triggered && stdout.includes('"type":"agent_settled"')) {
          triggered = true;
          void writeFile(alarm, '').then(afterSettled).then(() => current.stdin.end(), error => { reject(error); current.kill(); });
        }
      });
      current.stderr.on('data', text => { stderr += String(text); assert(stderr.length < 1000000); });
      current.once('error', error => { clearTimeout(timer); child = undefined; reject(error); });
      current.once('close', (code, signal) => { clearTimeout(timer); child = undefined; resolve({ code, signal, stdout, stderr }); });
      if (afterSettled) current.stdin.write(input); else current.stdin.end(input);
    });
    const login = await run(['auth', 'login', 'github-copilot', '--issuer', 'github-copilot']);
    assert.equal(login.code, 0, JSON.stringify(login)); assert.equal(login.signal, null);
    if (decisions) {
      const turn = await run(['--approve', '--no-extensions', '-e', 'builtin:codemode', '--no-context-files', '--tools', 'codemode',
        '--provider', 'github-copilot', '--model', model, '--thinking', 'off', '--session-dir', sessions, '--session-id', 'copilot-decisions', '--mode', 'json', 'probe']);
      assert.equal(turn.code, 0, JSON.stringify(turn)); assert.equal(turn.signal, null);
      const journal = await readFile(sessions + '/copilot-decisions.jsonl', 'utf8');
      const guest = journal.trim().split('\n').map(line => JSON.parse(line)).find(record => record.type === 'message' && record.role === 'tool');
      assert(guest && !guest.isError, JSON.stringify(guest));
      assert.deepEqual(guest.metadata.codemode.store.ids, classifierIds);
      assert.deepEqual(classifierIds.map(id => guest.metadata.codemode.store[id].value), [true, true]);
      assert.equal(guest.usage.totalTokens, 24); assert.equal(guest.usage.cacheReadTokens, 8);
      assert(Math.abs(guest.usage.costUsd - 0.00000121) < 1e-14);
      assert.deepEqual(calls.map(call => call.path), ['/login/device/code', '/login/oauth/access_token', '/copilot_internal/v2/token', '/models',
        '/responses', '/v1/decisions', '/v1/systemone', '/responses']);
      assert.equal(fixtureError, undefined);
      for (const secret of secrets) assert(!(JSON.stringify([login, turn]) + journal).includes(secret));
    } else if (warming) {
      const file = sessions + '/copilot-warm.jsonl';
      const refresh = async () => {
        await wait(async () => (await readFile(file, 'utf8')).includes('"customType":"provider.cache_warm"'), 'Cache receipt not written');
      };
      const turn = await run(['--approve', '--no-extensions', '--no-context-files', '--no-tools', '--provider', 'github-copilot', '--model', model,
        '--thinking', 'low', '--session-dir', sessions, '--session-id', 'copilot-warm', '--mode', 'rpc'],
      JSON.stringify({ type: 'prompt', id: 'foreground', message: 'synthetic warm prefix '.repeat(10_000) }) + '\n', refresh);
      assert.equal(turn.code, 0, JSON.stringify({ code: turn.code, signal: turn.signal, stderr: turn.stderr }));
      assert.equal(turn.signal, null); assert.equal(fixtureError, undefined);
      const bodies = calls.filter(call => call.path === '/v1/messages?beta=true').map(call => JSON.parse(call.body));
      assert.equal(bodies.length, 2); assert.deepEqual(bodies[1], { ...bodies[0], max_tokens: 1 });
      const journal = await readFile(file, 'utf8'), entries = journal.trim().split('\n').map(line => JSON.parse(line));
      assert.equal(entries.filter(row => row.type === 'message' && row.role === 'assistant').length, 1);
      const receipts = entries.filter(row => row.customType === 'provider.cache_warm');
      assert.equal(receipts.length, 1); assert.equal(receipts[0].data.usage.cacheReadTokens, 80_000);
      assert.equal(receipts[0].data.usage.outputTokens, 1); assert.equal(receipts[0].data.usage.costUsd, undefined);
      const logout = await run(['auth', 'logout', 'github-copilot']); assert.equal(logout.code, 0, JSON.stringify(logout)); await absent();
      assert.deepEqual(calls.map(call => call.path), ['/login/device/code', '/login/oauth/access_token', '/copilot_internal/v2/token', '/models', '/v1/messages?beta=true', '/v1/messages?beta=true']);
      for (const secret of secrets) assert(!(JSON.stringify([login, turn, logout]) + journal).includes(secret));
    } else if (privateMode) {
      const extension = cwd + '/echo.mjs', effects = root + '/echo-effects', journalFile = sessions + '/copilot-terminal.jsonl';
      const echo = continuation.tools[0];
      await writeFile(extension, `import { appendFile } from 'node:fs/promises';
        export default api => {
          api.registerTool({ ...${JSON.stringify(echo)}, execute: async input => {
            if (input.x !== 1) throw new Error('Invalid fixture input.');
            await appendFile(${JSON.stringify(effects)}, 'effect\\n'); return { content: 'result' };
          } });
          ${fable52 ? `api.before('before:provider', data => ({ ...data, options: { ...data.options, tools: data.options.tools.map(tool => tool.name === 'echo'
            ? { ...tool, constrainedSampling: { type: 'json_schema', strict: 'require' } } : tool) },
            messages: data.messages.at(-1)?.content === 'continue' ? [...data.messages.slice(0, -1),
              {id:'late-messages',role:'system',content:'Late CLI Messages instruction',timestamp:new Date(0)}, data.messages.at(-1)] : data.messages }));` : ''}
        };`);
      const args = (resume, prompt) => ['--approve', '--no-extensions', '--no-context-files', '-e', extension, ...(resume && (toolHistory || messagesHistory) ? ['--no-tools'] : ['--tools', 'echo']),
        '--provider', 'github-copilot', '--model', model, '--thinking', gemini4 ? 'xhigh' : toolHistory || fable52 ? resume ? 'xhigh' : 'low' : 'off', '--session-dir', sessions,
        ...(resume ? ['--session', journalFile] : ['--session-id', 'copilot-terminal']),
        ...(mode === 'print' ? ['--print', prompt] : ['--mode', mode, ...(mode === 'rpc' ? [] : [prompt])])];
      const input = prompt => mode === 'rpc' ? (gemini4 && prompt === 'continue' ? '{"type":"get_messages","id":"cold-usage"}\n' : '')
        + JSON.stringify({ type: 'prompt', id: 'copilot', message: prompt }) + '\n' : '';
      const history = body => {
        const items = body[row.api === 'openai-responses' ? 'input' : 'messages'];
        if (row.api === 'anthropic-messages') return items;
        const offset = toolHistory && items[0].type === 'additional_tools' ? 1 : 0;
        assert.equal(items[offset].role, row.api === 'openai-responses' ? 'developer' : 'system'); assert.equal(typeof items[offset].content, 'string');
        return items.slice(offset + 1);
      };
      const indexed = row.api === 'openai-completions' && row.lane === 'details';
      const archived = history(row.cases.find(item => item.name === 'same').body);
      const exact = redact(indexed ? indexedCopilotArchiveHistory(archived) : archived);
      const assistant = structuredClone(exact.find(item => item.role === 'assistant') ?? {});
      if (row.api === 'anthropic-messages') assistant.content = assistant.content.filter(item => item.type !== 'tool_use'); else delete assistant.tool_calls;
      if (gemini4) { delete assistant.reasoning_details; assistant.reasoning_opaque = opaque; }
      const final = row.api === 'openai-responses' ? exact.slice(1, -1).filter(item => item.type !== 'function_call') : [assistant];
      const user = { ...exact[0], content: row.api === 'openai-responses' ? [{ type: 'input_text', text: 'continue' }] : 'continue' };
      const effort = value => ({ type: 'configuration_update', reasoning: { effort: value } });
      const expected = resume => {
        let items = structuredClone(resume ? [...exact, ...final, user] : exact);
        if (toolHistory) {
          if (resume) items.splice(exact.length, 0, effort('low'));
          items.splice(1, 0, effort('low'));
          if (!resume) items.push(effort('low'));
        }
        if (row.api === 'anthropic-messages') {
          if (resume && fable52) items.push({ role: 'system', content: [{ type: 'text', text: 'Late CLI Messages instruction' }] });
          const last = items.at(-1); if (typeof last.content === 'string') last.content = [{ type: 'text', text: last.content }];
          last.content.at(-1).cache_control = { type: 'ephemeral' };
        }
        if (privateMode[1] === 'a') {
          const control = value => ({ role: 'system', content: [], output_config: { effort: value } });
          items = items.flatMap(item => item.role === 'assistant' ? [control('low'), item] : [item]);
          items.push(control(resume && fable52 ? 'xhigh' : 'low'));
        }
        return items;
      };
      const blocks = redact(indexed ? indexedCopilotArchiveBlocks(row.seed.blocks) : row.seed.blocks);
      const finalBlocks = blocks.filter(block => block.type !== 'tool_call' && (!gemini4 || block.type !== 'reasoning'));
      const bodies = () => calls.filter(call => ['/responses', '/chat/completions', '/v1/messages?beta=true'].includes(call.path)).map(call => JSON.parse(call.body));
      const first = await run(args(false, 'probe'), input('probe')); assert.equal(first.code, 0, JSON.stringify(first)); assert.equal(first.signal, null);
      if (mode === 'print') assert.equal(first.stdout, blocks.filter(block => block.type === 'text').map(block => block.text).join('') + '\n');
      else assert.equal(first.stdout.trim().split('\n').map(line => JSON.parse(line)).filter(record => record.type === 'message_end' && record.message?.role === 'assistant' && record.message.api === row.api).length, 2);
      assert.equal(bodies().length, 2); assert.deepEqual(history(bodies()[1]), expected(false)); assert.equal(await readFile(effects, 'utf8'), 'effect\n');
      const declaration = { type: 'additional_tools', role: 'developer', tools: continuation.tools.map(tool => ({ type: 'function', ...tool, strict: false })) };
      if (toolHistory) for (const body of bodies()) { assert.equal(body.tools, undefined); assert.deepEqual(body.input[0], declaration); }
      const journal = await readFile(journalFile, 'utf8'), records = journal.trim().split('\n').map(line => JSON.parse(line));
      const witness = records.find(record => record.type === 'loadout' && record.changes.toolReplayWitness)?.changes.toolReplayWitness;
      if (toolHistory || messagesHistory) assert.match(witness, /^[a-f0-9]{64}$/u);
      const firstAssistants = records.filter(record => record.type === 'message' && record.role === 'assistant');
      const capsule = firstAssistants[1].copilotOpaqueReplay;
      if (gemini4) {
        assert.equal(firstAssistants[0].copilotOpaqueReplay, undefined); // reasoning_details wins
        assert.match(capsule, /^[a-zA-Z0-9_-]+$/u); assert(!journal.includes(opaque));
      }
      assert.deepEqual(firstAssistants.map(record => record.blocks), [blocks, finalBlocks]);
      assert(records.some(record => record.type === 'message' && record.role === 'tool' && record.toolCallId === blocks.find(block => block.type === 'tool_call').id && record.content === 'result'));
      assert.equal((await stat(journalFile)).mode & 0o777, 0o600); assert(journal.includes('opaque-[REDACTED]-copilot'));
      const exports = [];
      for (const complete of [false, true]) {
        const file = cwd + '/' + (complete ? 'complete' : 'ordinary') + '.json';
        const exported = await run(['export', '--session', journalFile, '--session-dir', sessions, '--format', 'json', '--output', file, '--approve', ...(complete ? ['--include-opaque-continuations'] : [])]);
        assert.equal(exported.code, 0, JSON.stringify(exported)); assert.equal(exported.signal, null);
        const bytes = await readFile(file, 'utf8'); assert.equal(bytes.includes('opaque-'), complete); assert.equal(bytes.includes('thinkingSignature'), complete);
        if (row.api === 'openai-responses') assert.equal(bytes.includes('textSignature'), complete);
        assert.equal((await stat(file)).mode & 0o777, 0o600); exports.push(bytes, JSON.stringify(exported)); assert.equal(await readFile(journalFile, 'utf8'), journal);
      }
      const credentials = reader(); await credentials.load();
      const current = await credentials.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot', now: 0 });
      assert.equal(current?.credential.type, 'oauth'); assert.equal(current.credential.accessToken, token); assert.equal(current.credential.refreshToken, grant);
      assert.equal(exchanges, 1); assert.equal(calls.length, 6);
      if (toolHistory || gemini4 || messagesHistory) {
        const store = new EncryptedCredentialStore(agent + '/credentials.enc', master); await store.load();
        const slot = 'provider:github-copilot', raw = JSON.parse(store.get(slot));
        await store.set(slot, JSON.stringify({ ...raw, expiresAt: Date.now() - 1000 }));
      } else await credentials.setOAuth('github-copilot', { ...current.credential, expiresAt: 1 });
      const resumed = await run(args(true, 'continue'), input('continue')); assert.equal(resumed.code, 0, JSON.stringify(resumed)); assert.equal(resumed.signal, null);
      assert.equal(exchanges, 2);
      const refreshed = reader(); await refreshed.load();
      const durable = await refreshed.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot', now: 0 });
      assert.equal(durable?.credential.type, 'oauth'); assert.equal(durable.credential.accessToken, rotatedToken); assert.equal(durable.credential.refreshToken, grant);
      assert(durable.credential.expiresAt > Date.now()); assert.deepEqual(durable.credential.subscription, { provider: 'github-copilot', availableModelIds: [model], availableClassifierModelIds: [] });
      const turnCount = toolHistory || messagesHistory ? 4 : 3;
      assert.equal(bodies().length, turnCount);
      if (gemini4) for (const body of bodies()) {
        assert.equal(body.model, model); assert.equal(body.reasoning_effort, 'xhigh'); assert.equal(body.store, undefined);
      }
      if (fable52) for (const [index, body] of bodies().entries()) {
        assert.equal(body.model, model);
        assert.deepEqual(body.output_config, { effort: 'low' });
        assert.deepEqual(body.thinking, { type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } });
        assert.deepEqual(body.tools, [{ name: echo.name, description: echo.description, eager_input_streaming: true, strict: true,
          input_schema: { ...echo.parameters, additionalProperties: false }, cache_control: { type: 'ephemeral' } },
        ...(messagesHistory && index >= 2 ? [{ name: '__aih_deferred_placeholder__', description: 'Reserved placeholder. Never available. Never call this.',
          input_schema: { type: 'object', properties: {}, required: [] }, defer_loading: true }] : [])]);
      }
      if (toolHistory) {
        const removal = { role: 'developer', content: 'The following tools are no longer available. Do not call them:\n- echo' };
        assert.deepEqual(bodies()[2].input[0], declaration); assert.deepEqual(history(bodies()[2]), [...expected(true), removal, effort('xhigh')]);
        assert.deepEqual(bodies().map(body => body.reasoning), Array(4).fill({ effort: 'medium', summary: 'auto' }));
        assert.deepEqual(history(bodies()[3]).filter(item => item.type === 'configuration_update'), ['low', 'low', 'xhigh', 'xhigh'].map(effort));
        assert.deepEqual(bodies()[3].input[0], declaration); assert(bodies()[3].input.some(item => item.content === removal.content));
        assert(bodies()[3].input.some(item => item.type === 'function_call_output' && item.call_id === 'call_removed'
          && item.output.includes('Tool is not enabled for this run: echo')));
        assert(!JSON.stringify(bodies()).includes(witness)); assert(!exports.join('\n').includes(witness));
      } else if (messagesHistory) {
        const removal = { role: 'system', content: [{ type: 'tool_removal', tool: { type: 'tool_reference', name: 'echo' } }] };
        const requested = expected(true);
        delete requested.at(-2).content[0].cache_control;
        requested.splice(-1, 0, removal);
        assert.deepEqual(bodies()[2].messages, requested);
        const reply = bodies()[3].messages;
        assert(reply.some(item => JSON.stringify(item) === JSON.stringify(removal)));
        const denied = reply.findIndex(item => JSON.stringify(item).includes('Tool is not enabled for this run: echo'));
        assert(denied > 0);
        assert(reply[denied - 1].content.some(part => part.type === 'tool_use' && part.name === 'echo'));
        assert(!JSON.stringify(bodies()).includes(witness)); assert(!exports.join('\n').includes(witness));
      } else assert.deepEqual(history(bodies()[2]), expected(true));
      assert.equal(await readFile(effects, 'utf8'), 'effect\n');
      const restarted = await readFile(journalFile, 'utf8'), assistants = restarted.trim().split('\n').map(line => JSON.parse(line)).filter(record => record.type === 'message' && record.role === 'assistant');
      assert.equal(assistants.length, turnCount); assert.deepEqual(assistants.slice(0, 2).map(record => record.blocks), [blocks, finalBlocks]);
      if (fable52) assert(!restarted.includes('Late CLI Messages instruction'));
      if (toolHistory) assert.deepEqual(assistants.map(record => record.metadata?.providerThinkingLevel), ['low', 'low', 'xhigh', 'xhigh']);
      if (privateMode[1] === 'a') assert.deepEqual(assistants.map(record => record.metadata?.providerThinkingLevel),
        ['low', 'low', fable52 ? 'xhigh' : 'low', ...(messagesHistory ? ['xhigh'] : [])]);
      if (gemini4) assert.deepEqual(assistants.map(record => [record.usage?.reasoningTokens, record.usage?.outputTokens, record.usage?.totalTokens]),
        [[1, 2, 12], [1, 2, 12], [2, 2, 12]]);
      const last = assistants.at(-1);
      assert.equal(last.content, 'ok'); assert.equal(last.provider, 'github-copilot'); assert.equal(last.api, row.api); assert.equal(last.model, model);
      if (mode === 'print') assert.equal(resumed.stdout, 'ok\n');
      else {
        const events = resumed.stdout.trim().split('\n').map(line => JSON.parse(line));
        const completed = events.filter(record => record.type === 'message_end' && record.message?.role === 'assistant');
        assert.equal(completed.length, toolHistory || messagesHistory ? 2 : 1); assert.equal(completed.at(-1).message.api, row.api); assert.deepEqual(completed.at(-1).message.content, [{ type: 'text', text: 'ok' }]);
        if (gemini4) {
          const cold = events.find(record => record.type === 'response' && record.id === 'cold-usage');
          assert.equal(cold?.success, true);
          assert.deepEqual(cold.data.messages.filter(message => message.role === 'assistant').map(message =>
            [message.usage.reasoning, message.usage.output, message.usage.totalTokens]), [[1, 2, 12], [1, 2, 12]]);
          const { reasoning, output, totalTokens } = completed[0].message.usage;
          assert.deepEqual([reasoning, output, totalTokens], [2, 2, 12]);
        }
      }
      let replacedRun;
      if (gemini4) {
        await refreshed.setOAuth('github-copilot', { ...durable.credential, accessToken: replacementToken, refreshToken: replacementGrant });
        replaced = true;
        replacedRun = await run(args(true, 'replacement'), input('replacement'));
        assert.equal(replacedRun.code, 0, JSON.stringify(replacedRun)); assert.equal(replacedRun.signal, null);
        assert.equal(bodies().length, turnCount + 1);
        assert.equal(calls.at(-1).authorization, `Bearer ${replacementToken}`);
        const history = bodies().at(-1).messages;
        assert.deepEqual(history.find(item => item.role === 'assistant'), exact.find(item => item.role === 'assistant'));
        assert(history.every(item => !Object.hasOwn(item, 'reasoning_opaque')));
        assert(!(await readFile(journalFile, 'utf8')).includes(replacementToken));
      }
      const encrypted = await readFile(agent + '/credentials.enc', 'utf8'); assert.equal((await stat(agent + '/credentials.enc')).mode & 0o777, 0o600);
      const logout = await run(['auth', 'logout', 'github-copilot']); assert.equal(logout.code, 0); await absent();
      const count = calls.length, withdrawn = await run(args(true, 'withdrawn'), input('withdrawn')); assert.notEqual(withdrawn.code, 0); assert.equal(withdrawn.signal, null);
      assert.equal(calls.length, count); assert.equal(privateTurns, turnCount + Number(gemini4)); assert.equal(await readFile(effects, 'utf8'), 'effect\n');
      const publicOutput = JSON.stringify([login, first, resumed, replacedRun, logout, withdrawn]); assert(!publicOutput.includes('opaque-')); assert(!publicOutput.includes('thinkingSignature')); assert(!publicOutput.includes('textSignature'));
      if (toolHistory || messagesHistory) assert(!publicOutput.includes(witness));
      if (gemini4) for (const hidden of [opaque, capsule, 'copilotOpaqueReplay', 'reasoning_opaque']) assert(!(publicOutput + exports.join('\n')).includes(hidden));
      for (const secret of secrets) assert(!(publicOutput + journal + restarted + encrypted + exports.join('\n')).includes(secret));
      assert.equal(fixtureError, undefined); assert.equal(calls.length, 6 + turnCount + Number(gemini4)); assert.equal(exchanges, 2);
      const inferencePath = row.api === 'anthropic-messages' ? '/v1/messages?beta=true' : row.api === 'openai-completions' ? '/chat/completions' : '/responses';
      assert.deepEqual(calls.map(call => call.url), ['https://github.com/login/device/code', 'https://github.com/login/oauth/access_token',
        'https://api.github.com/copilot_internal/v2/token', 'https://api.individual.githubcopilot.com/models',
        ...Array(2).fill('https://api.individual.githubcopilot.com' + inferencePath),
        'https://api.github.com/copilot_internal/v2/token', `https://api.${rotatedTier}.githubcopilot.com/models`,
        ...Array(turnCount - 2).fill(`https://api.${rotatedTier}.githubcopilot.com` + inferencePath),
        ...(gemini4 ? ['https://api.individual.githubcopilot.com/chat/completions'] : [])]);
    } else {
    const extension = cwd + '/systems.mjs';
    const current = [{ name: 'echo', description: 'Optional current argument', parameters: { type: 'object', properties: { value: { type: 'string' } } } },
      { name: 'strict_echo', description: 'Strict current argument', parameters: { type: 'object', properties: { value: { type: 'string' } } } }];
    if (lateSystems) await writeFile(extension, `export default api => {
      for(const tool of ${JSON.stringify(current)}) api.registerTool({...tool,execute(){throw new Error('No tool call expected.');}});
      api.before('before:provider', data => ({...data, options:{...data.options,systemPrompt:'Initial instruction',tools:data.options.tools.map(tool => tool.name === 'strict_echo'
        ? {...tool,constrainedSampling:{type:'json_schema',strict:'require'}} : tool)}, messages:[...data.messages,
        {id:'empty-system',role:'system',content:'',timestamp:new Date(0)}, {id:'late-system',role:'system',content:'Late CLI instruction',timestamp:new Date(0)}]}));
    };`);
    const args = ['--approve', '--no-extensions', '--no-context-files', ...(lateSystems ? ['-e', extension, '--tools', 'echo,strict_echo'] : ['--no-tools']), '--provider', 'github-copilot', '--model', model,
      '--thinking', 'off', '--session-dir', sessions, '--session-id', 'copilot-terminal', ...(mode === 'print' ? ['--print'] : ['--mode', mode]), ...(mode === 'rpc' ? [] : ['probe'])];
    const input = mode === 'rpc' ? JSON.stringify({ type: 'prompt', id: 'copilot', message: 'probe' }) + '\n' : '';
    const turn = await run(args, input);
    assert.equal(turn.code, 0, JSON.stringify(turn)); assert.equal(turn.signal, null);
    if (mode === 'print') assert.equal(turn.stdout, 'ok\n');
    else assert(turn.stdout.trim().split('\n').map(line => JSON.parse(line)).some(record => record.type === 'message_end'
      && record.message?.role === 'assistant' && record.message.provider === 'github-copilot' && record.message.api === 'openai-responses'));
    const journal = await readFile(sessions + '/copilot-terminal.jsonl', 'utf8');
    assert(journal.trim().split('\n').map(line => JSON.parse(line)).some(record => record.type === 'message' && record.role === 'assistant'
      && record.provider === 'github-copilot' && record.model === model && record.api === 'openai-responses'));
    if (lateSystems) {
      const body = JSON.parse(calls.at(-1).body);
      assert.deepEqual(body.input, [{ role: 'developer', content: 'Initial instruction' }, { role: 'user', content: [{ type: 'input_text', text: 'probe' }] },
        { role: 'developer', content: 'Late CLI instruction' }]);
      assert.deepEqual(body.tools, [{ type: 'function', ...current[0], strict: false }, { type: 'function', ...current[1], strict: true,
        parameters: { type: 'object', properties: { value: { anyOf: [{ type: 'string' }, { type: 'null' }] } }, required: ['value'], additionalProperties: false } }]);
      assert.equal(body.tool_choice, undefined);
    }
    assert.equal((await stat(agent + '/credentials.enc')).mode & 0o777, 0o600);
    const encrypted = await readFile(agent + '/credentials.enc', 'utf8');
    const logout = await run(['auth', 'logout', 'github-copilot']); assert.equal(logout.code, 0, JSON.stringify(logout));
    await absent();
    const withdrawn = await run(args, input); assert.notEqual(withdrawn.code, 0); assert.equal(withdrawn.signal, null);
    for (const secret of secrets) assert(!(JSON.stringify([login, turn, logout, withdrawn]) + journal + encrypted).includes(secret));
    assert.equal(fixtureError, undefined); assert.equal(calls.length, 5);
    }
  } else {
  terminal = spawn(bin ?? process.execPath, [...entry,
    '--approve', '--no-extensions', '--no-context-files', '--no-tools', '--provider', 'mock', '--model', 'mock-model', '--thinking', 'off',
    '--session-dir', sessions, '--session-id', 'copilot-terminal', '--name', 'copilot-terminal', '--tui-mode', mode, '--theme', 'dark'], {
    cwd, cols: 120, rows: 40, env,
  });
  terminal.onData(text => {
    output += text; assert(output.length < 1000000);
    const complete = privacyTail + text;
    for (const secret of secrets) assert(!complete.includes(secret));
    privacyTail = complete.slice(-overlap);
  });
  terminal.onExit(value => { exit = value; });
  await wait(ready, 'startup');
  output = ''; terminal.write('/login github-copilot --issuer github-copilot\r');
  await wait(() => held, 'first held catalogue'); terminal.write('\x1b');
  await wait(() => shown().includes('Command failed.') && ready(), 'Escape retires login');
  await absent();
  if (!held.destroyed) held.end('{}'); held = undefined; hold = false;
  await command('/login github-copilot --issuer github-copilot', 'Authentification OAuth réussie');
  const credentials = reader(); await credentials.load();
  assert.equal((await credentials.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot' })).credential.refreshToken, grant);
  assert.equal(await credentials.resolve('github-copilot', { env: {} }), undefined);
  assert.equal((await stat(agent + '/credentials.enc')).mode & 0o777, 0o600);
  await command('/model github-copilot/gpt-5-mini', 'gpt-5-mini');
  await command('probe', 'ok');
  const journal = await readFile(sessions + '/copilot-terminal.jsonl', 'utf8');
  assert(journal.trim().split('\n').map(line => JSON.parse(line)).some(entry => entry.type === 'message' && entry.role === 'assistant' && entry.provider === 'github-copilot' && entry.model === 'gpt-5-mini' && entry.api === 'openai-responses'));
  const encrypted = await readFile(agent + '/credentials.enc', 'utf8');
  await command('/logout github-copilot', 'Identifiants supprimés'); await absent();
  hold = true; output = ''; terminal.write('/login github-copilot --issuer github-copilot\r');
  await wait(() => held, 'held shutdown catalogue'); terminal.kill('SIGTERM');
  await wait(() => exit !== undefined, 'shutdown');
  assert.equal(exit.exitCode, 0, JSON.stringify({exit, output})); assert(!exit.signal, JSON.stringify(exit));
  if (!held.destroyed) held.end('{}');
  await absent(); assert.equal(fixtureError, undefined);
  for (const secret of secrets) assert(!(journal + encrypted).includes(secret));
  assert.equal(calls.length, 13);
  assert.deepEqual(calls.map(call => call.url), [...Array(2).fill(['https://github.com/login/device/code', 'https://github.com/login/oauth/access_token', 'https://api.github.com/copilot_internal/v2/token', 'https://api.individual.githubcopilot.com/models']).flat(),
    'https://api.individual.githubcopilot.com/responses', 'https://github.com/login/device/code', 'https://github.com/login/oauth/access_token', 'https://api.github.com/copilot_internal/v2/token', 'https://api.individual.githubcopilot.com/models']);
  }
  assert(calls.filter(call => call.method === 'POST').every(call => call.path.startsWith('/login/')
    || ['/responses', '/chat/completions', '/v1/messages?beta=true', ...(decisions ? ['/v1/decisions', '/v1/systemone'] : [])].includes(call.path)));
  console.log('COPILOT_INTERACTIVE_OK ' + requestedMode);
} finally {
  if (child) { const pending = child; pending.kill('SIGKILL'); await new Promise(resolve => pending.once('close', resolve)); }
  if (terminal && !exit) { terminal.kill('SIGKILL'); await wait(() => exit !== undefined, 'cleanup'); }
  if (wire) { wire.closeAllConnections(); await new Promise(resolve => wire.close(resolve)); }
  await rm(root, { recursive: true, force: true });
}
