import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { request as httpRequest, createServer as createHTTPServer } from 'node:http';
import { spawn as spawnChild } from 'node:child_process';
import { createServer } from 'node:https';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { EncryptedCredentialStore, ProviderCredentialService } from '@ai-harness/core';
import { createLocalTLSFixture } from './oauth-local-tls.mjs';
const { spawn } = await import(process.env.AIH_TEST_PTY_MODULE ?? 'node-pty');
const requestedMode = process.argv[2], browser = requestedMode.startsWith('browser-'), privateReplay = requestedMode.startsWith('private-');
const mode = requestedMode.replace(/^(?:browser|private)-/u, '');
assert(!privateReplay || ['print', 'json', 'rpc'].includes(mode));
assert(['regular', 'fullscreen', 'print', 'json', 'rpc', 'deadline', 'sigint', 'sigterm', 'logout', 'replace', 'rpc-refresh', 'port', 'wait', 'return'].includes(mode));
const root = await mkdtemp(os.tmpdir() + '/aih-codex-cli-');
const cwd = root + '/work', agent = root + '/agent', sessions = root + '/sessions';
const checkProfile = requestedMode === 'rpc';
const master = 'disposable-codex-cli-master', refresh = 'private-codex-cli-refresh', account = 'cli-codex-account', model = checkProfile ? 'gpt-6.2-sol' : 'gpt-6.1-sol';
const token = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: account } })).toString('base64url') + '.c2ln';
const rotatedToken = token.slice(0, token.lastIndexOf('.') + 1) + 'cm90YXRlZA', rotatedRefresh = 'private-codex-cli-rotated-refresh';
const events = JSON.parse(await readFile(process.env.AIH_CODEX_RESPONSE_FILE ?? new URL('../../../../../tests/fixtures/openai-codex-reference.json', import.meta.url), 'utf8')).responseEvents;
const replay = privateReplay ? JSON.parse(await readFile(process.env.AIH_CODEX_CONTINUATION_FILE ?? new URL('../../../../../tests/fixtures/codex-continuation-reference.json', import.meta.url), 'utf8')) : undefined;
const privateFinal = replay?.events.filter(event => !String(event.type).includes('function_call_arguments') && event.item?.type !== 'function_call')
  .map(event => event.type === 'response.completed' ? { ...event, response: { ...event.response, output: replay.items.filter(item => item.type !== 'function_call') } } : event);
let privateTurns = 0, refreshes = 0;
const secrets = [token, refresh, 'private-codex-device', 'private-codex-code', 'private-codex-verifier', ...(privateReplay ? [rotatedToken, rotatedRefresh] : [])];
let wire, occupied, terminal, exit, output = '', privacyTail = '', held, hold = false, fixtureError, browserAuthorization;
const calls = [], children = new Set(), deliveredStates = new Set();
const wait = async (predicate, label) => {
  const end = performance.now() + 5000;
  while (!await predicate()) {
    assert(performance.now() < end, label + ': ' + JSON.stringify({ exit, output: output.slice(-4096), calls: calls.map(call => call.url), fixtureError: fixtureError?.name }));
    await pause(10);
  }
};
const authorization = text => [...text.replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '').replace(/\s/gu, '').matchAll(/https:\/\/auth\.openai\.com\/oauth\/authorize\?[^]*?originator=ai-harness/gu)].at(-1)?.[0];
const loopback = target => new Promise((resolve, reject) => {
  const request = httpRequest({ host: '127.0.0.1', port: 1455, path: target.pathname + target.search, headers: { Host: 'localhost:1455' } }, response => {
    let body = ''; response.on('data', chunk => { body += chunk; assert(body.length < 1000); });
    response.on('end', () => resolve({ status: response.statusCode, body })); response.on('error', reject);
  });
  request.on('error', reject); request.end();
});
const deliver = async text => {
  await wait(() => { const candidate = authorization(text()); return candidate && !deliveredStates.has(new URL(candidate).searchParams.get('state')); }, 'fresh PKCE authorization state');
  browserAuthorization = new URL(authorization(text())); deliveredStates.add(browserAuthorization.searchParams.get('state'));
  assert.equal(browserAuthorization.searchParams.get('redirect_uri'), 'http://localhost:1455/auth/callback');
  const target = new URL(browserAuthorization.searchParams.get('redirect_uri'));
  target.searchParams.set('code', 'private-codex-code'); target.searchParams.set('state', 'wrong-state');
  const count = calls.length;
  const invalid = await loopback(target).catch(error => { throw new Error('PKCE invalid-state callback at login ' + deliveredStates.size, { cause: error }); });
  assert.equal(invalid.status, 400); assert.equal(calls.length, count);
  target.searchParams.set('state', browserAuthorization.searchParams.get('state'));
  const done = loopback(target).catch(error => ({ error: error.code })); return { done };
};
const released = async () => { assert.equal((await loopback(new URL('http://localhost:1455/auth/callback')).catch(error => ({ error: error.code }))).error, 'ECONNREFUSED'); };
const reader = () => new ProviderCredentialService({ store: new EncryptedCredentialStore(agent + '/credentials.enc', master) });
const absent = async () => { const credentials = reader(); await credentials.load(); assert.equal(await credentials.resolve('openai-codex', { env: {}, subscriptionProvider: 'openai-codex' }), undefined); };
const shown = () => (mode === 'fullscreen' ? output.slice(Math.max(0, output.lastIndexOf('\x1b[2J\x1b[H'))) : output).replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '');
const ready = () => shown().includes('editor ready · Enter send') && /codex-terminal:\s*$/u.test(shown());
const command = async (text, expected) => { output = ''; terminal.write(text + '\r'); await wait(() => (expected === 'ok' ? /\bok\b/u.test(shown()) : shown().includes(expected)) && ready(), text); };
try {
  await mkdir(cwd); await mkdir(agent);
  await writeFile(agent + '/settings.json', JSON.stringify({ cacheWarming: 'off' }));
  wire = createServer(await createLocalTLSFixture(root), async (request, response) => {
    try {
      let body = ''; for await (const chunk of request) { body += chunk; assert(body.length < 2000000); }
      calls.push({ url: request.headers['x-fixture-original-url'], method: request.method, body });
      const url = new URL(request.headers['x-fixture-original-url']);
      if (url.hostname === 'auth.openai.com') {
        assert.equal(request.method, 'POST'); assert.equal(request.headers.authorization, undefined);
        const renewing = privateReplay && url.pathname === '/oauth/token' && new URLSearchParams(body).get('grant_type') === 'refresh_token';
        if (renewing) {
          assert.equal(url.href, 'https://auth.openai.com/oauth/token'); assert.equal(request.headers['x-api-key'], undefined); assert.equal(refreshes, 0);
          assert.deepEqual(Object.fromEntries(new URLSearchParams(body)), { grant_type: 'refresh_token', client_id: 'app_EMoamEEZ73f0CkXaXp7hrann', refresh_token: refresh });
          refreshes++;
        }
        const data = url.pathname.endsWith('/usercode') ? { device_auth_id: 'private-codex-device', user_code: 'CODEX-CODE', interval: 1 }
          : url.pathname.endsWith('/deviceauth/token') ? { authorization_code: 'private-codex-code', code_verifier: 'private-codex-verifier' }
          : url.pathname === '/oauth/token' ? { access_token: renewing ? rotatedToken : token, refresh_token: renewing ? rotatedRefresh : refresh, expires_in: 3600 } : undefined;
        assert(data, 'Unexpected issuer target'); response.setHeader('content-type', 'application/json');
        if (browser && url.pathname === '/oauth/token' && new URLSearchParams(body).get('grant_type') === 'authorization_code') {
          const form = new URLSearchParams(body), verifier = form.get('code_verifier');
          assert.match(verifier, /^[A-Za-z0-9_-]{43}$/u); secrets.push(verifier);
          assert.equal(createHash('sha256').update(verifier).digest('base64url'), browserAuthorization.searchParams.get('code_challenge'));
          assert.deepEqual(Object.fromEntries(form), { grant_type: 'authorization_code', client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
            code: 'private-codex-code', code_verifier: verifier, redirect_uri: 'http://localhost:1455/auth/callback' });
        }
        if (url.pathname === '/oauth/token' && hold) { held = response; return; }
        response.end(JSON.stringify(data)); return;
      }
      const inferenceToken = privateReplay && refreshes ? rotatedToken : token;
      assert.equal(request.headers.authorization, `Bearer ${inferenceToken}`); assert.equal(request.headers['chatgpt-account-id'], account);
      assert.equal(request.headers['x-api-key'], undefined);
      if (url.pathname === '/backend-api/codex/models') {
        assert.equal(url.search, '?client_version=0.167.2'); assert.equal(request.method, 'GET');
        response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ models: [{ slug: model, visibility: 'list' }] })); return;
      }
      assert.equal(url.href, 'https://chatgpt.com/backend-api/codex/responses'); assert.equal(request.method, 'POST');
      const requestBody = JSON.parse(body); assert.equal(requestBody.model, model); assert.equal(requestBody.store, false);
      if (checkProfile) {
        assert.equal(requestBody.instructions, undefined);
        assert.deepEqual(requestBody.input[0], { role: 'developer', content: `Synthetic Codex guard\n\n<cwd>\n${cwd}\n</cwd>` });
      }
      const selected = !privateReplay ? events : ++privateTurns === 1 ? replay.events : privateTurns === 2 ? privateFinal
        : requestedMode === 'private-rpc' && privateTurns === 3 ? [{ type: 'response.completed', response: { id: 'resp_removed', status: 'completed',
          output: [{ type: 'function_call', id: 'fc_removed', call_id: 'call_removed', name: 'echo', arguments: '{"x":1}', status: 'completed' }],
          usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } } }]
        : replay.finalEvents;
      const frames = JSON.parse(JSON.stringify(selected).replaceAll('opaque-sensitive-tail', 'opaque-' + inferenceToken + '-tail'));
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end(requestedMode === 'private-rpc' ? frames.map(event => JSON.stringify(event, null, 2).split('\n').map(line => `data: ${line}`).join('\r\n')).join('\r\n\r\n')
        : frames.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''));
    } catch (error) { fixtureError = error; response.writeHead(500).end(); }
  });
  await new Promise(resolve => wire.listen(0, '127.0.0.1', resolve));
  const endpoint = `https://127.0.0.1:${wire.address().port}`, preload = root + '/routing.mjs';
  await writeFile(preload, `import { Server } from 'node:http';
  if (${JSON.stringify(mode === 'return')}) {
    const close = Server.prototype.close;
    Server.prototype.close = function (callback) {
      const owned = this.address()?.port === 1455;
      return close.call(this, owned && typeof callback === 'function' ? (...args) => { process.emit('SIGTERM'); callback(...args); } : callback);
    };
  }
  const original = globalThis.fetch; globalThis.fetch = (input, init) => {
    const target = new URL(String(input));
    if (target.hostname === 'localhost' && target.port === '11434') return Promise.resolve(Response.json({data:[]}));
    if (!['auth.openai.com','chatgpt.com'].includes(target.hostname)) throw new Error('Unexpected fixture host');
    const headers = new Headers(init?.headers); headers.set('x-fixture-original-url', target.href);
    return original(new URL(target.pathname + target.search, ${JSON.stringify(endpoint)}), {...init, headers});
  };`);
  const bin = process.env.AIH_CODEX_COMMAND;
  const entry = bin ? [] : [fileURLToPath(new URL('../../../dist/index.js', import.meta.url))];
  const env = { PATH: process.env.PATH, HOME: root + '/home', TERM: 'xterm-256color', NO_COLOR: '1',
    AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_MASTER_KEY: master, NODE_EXTRA_CA_CERTS: root + '/cert.pem', NODE_OPTIONS: '--import=' + preload,
    AI_HARNESS_OAUTH_OPENAI_CODEX_DEVICE_URL: 'https://unrelated.invalid/device', AI_HARNESS_OAUTH_OPENAI_CODEX_TOKEN_URL: 'https://unrelated.invalid/token', AI_HARNESS_OAUTH_OPENAI_CODEX_CLIENT_ID: 'not-authority' };
  const launch = (args, input = '') => {
    const current = spawnChild(bin ?? process.execPath, [...entry, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] }); children.add(current);
    let stdout = '', stderr = '';
    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => current.kill('SIGKILL'), 15000);
      current.stdout.on('data', text => { stdout += String(text); assert(stdout.length < 1000000); });
      current.stderr.on('data', text => { stderr += String(text); assert(stderr.length < 1000000); });
      current.once('error', error => { clearTimeout(timer); children.delete(current); reject(error); });
      current.once('close', (code, signal) => { clearTimeout(timer); children.delete(current); resolve({ code, signal, stdout, stderr }); });
      current.stdin.end(input);
    });
    return { current, done, stderr: () => stderr };
  };
  const run = (args, input) => launch(args, input).done;
  const login = ['auth', 'login', 'openai-codex', '--issuer', 'openai-codex', ...(browser ? ['--method=browser'] : [])];
  const runLogin = async () => {
    const pending = launch(login);
    if (browser) assert.equal((await (await deliver(pending.stderr)).done).status, 200);
    const result = await pending.done; if (browser) await released(); return result;
  };
  const turn = ['--approve', '--no-extensions', '--no-context-files', '--no-tools', '--provider', 'openai-codex', '--model', model,
    ...(checkProfile ? ['--system-prompt', 'Synthetic Codex guard'] : []), '--thinking', 'off', '--session-dir', sessions, '--session-id', 'codex-terminal', ...(mode === 'print' ? ['--print', 'probe'] : ['--mode', mode === 'rpc-refresh' ? 'rpc' : mode, ...(mode === 'rpc' || mode === 'rpc-refresh' ? [] : ['probe'])])];
  if (privateReplay) {
    const authorized = await runLogin(); assert.equal(authorized.code, 0, JSON.stringify(authorized)); assert.equal(authorized.signal, null);
    const extension = cwd + '/echo.mjs', effects = root + '/echo-effects', journalFile = sessions + '/codex-terminal.jsonl';
    await writeFile(extension, `import { appendFile } from 'node:fs/promises';
      export default api => api.registerTool({ ...${JSON.stringify(replay.tools[0])}, execute: async input => {
        if (input.x !== 1) throw new Error('Invalid fixture input.');
        await appendFile(${JSON.stringify(effects)}, 'effect\\n'); return { content: 'result' };
      } });`);
    const managedEffort = mode === 'rpc';
    const args = (resume, prompt) => ['--approve', '--no-extensions', '--no-context-files', '-e', extension,
      ...(managedEffort && resume ? ['--no-tools'] : ['--tools', 'echo']),
      '--provider', 'openai-codex', '--model', model, '--thinking', managedEffort ? (resume ? 'xhigh' : 'high') : 'off', '--session-dir', sessions,
      ...(resume ? ['--session', journalFile] : ['--session-id', 'codex-terminal']),
      ...(mode === 'print' ? ['--print', prompt] : ['--mode', mode, ...(mode === 'rpc' ? [] : [prompt])])];
    const input = prompt => mode === 'rpc' ? JSON.stringify({ type: 'prompt', id: 'codex', message: prompt }) + '\n' : '';
    const row = replay.rows.find(row => row.model === model);
    const redact = value => JSON.parse(JSON.stringify(value).replaceAll('opaque-sensitive-tail', 'opaque-[REDACTED]-tail'));
    const exact = redact(row.projections.find(vector => vector.case === 'exact').expected)
      .map(item => item.type === 'function_call' ? { ...item, status: 'completed' } : item), toolInput = exact.slice(0, -1);
    const finalInput = exact.slice(1, -2).filter(item => item.type !== 'function_call');
    const blocks = redact(row.firstObserved.content.map(block => block.type === 'thinking'
      ? { type: 'reasoning', text: block.thinking, thinkingSignature: block.thinkingSignature }
      : block.type === 'text' ? block : { type: 'tool_call', id: block.id, name: block.name, input: block.arguments }));
    const result = await run(args(false, 'probe'), input('probe')); assert.equal(result.code, 0, JSON.stringify(result)); assert.equal(result.signal, null);
    if (mode === 'print') assert.equal(result.stdout, 'leftright\n');
    else assert.equal(result.stdout.trim().split('\n').map(line => JSON.parse(line)).filter(record => record.type === 'message_end' && record.message?.role === 'assistant' && record.message.api === 'openai-codex-responses').length, 2);
    const bodies = () => calls.filter(call => call.url.endsWith('/responses')).map(call => JSON.parse(call.body));
    const declaration = { type: 'additional_tools', role: 'developer', tools: replay.tools.map(tool => ({ ...tool, type: 'function', strict: null })) };
    assert.equal(bodies().length, 2); assert.equal(bodies()[0].tools, undefined);
    assert.deepEqual(bodies()[0].input[0], declaration); assert.deepEqual(bodies()[1].input, [declaration, ...toolInput]);
    assert.equal(await readFile(effects, 'utf8'), 'effect\n');
    const journal = await readFile(journalFile, 'utf8'), records = journal.trim().split('\n').map(line => JSON.parse(line));
    const witness = records.find(record => record.type === 'loadout' && record.changes.toolReplayWitness)?.changes.toolReplayWitness;
    assert.match(witness, /^[a-f0-9]{64}$/u); assert(!JSON.stringify(bodies()).includes(witness));
    assert.deepEqual(records.filter(record => record.type === 'message' && record.role === 'assistant').map(record => record.blocks), [blocks, blocks.filter(block => block.type !== 'tool_call')]);
    assert(records.some(record => record.type === 'message' && record.role === 'tool' && record.toolCallId === 'call_native|fc_native' && record.content === 'result'));
    assert.equal((await stat(journalFile)).mode & 0o777, 0o600); assert(journal.includes('opaque-[REDACTED]-tail'));
    const exports = [];
    for (const complete of [false, true]) {
      const file = cwd + '/' + (complete ? 'complete' : 'ordinary') + '.json';
      const exported = await run(['export', '--session', journalFile, '--session-dir', sessions, '--format', 'json', '--output', file, '--approve', ...(complete ? ['--include-opaque-continuations'] : [])]);
      assert.equal(exported.code, 0, JSON.stringify(exported)); assert.equal(exported.signal, null);
      const bytes = await readFile(file, 'utf8'); assert.equal(bytes.includes('opaque-'), complete); assert.equal(bytes.includes('textSignature'), complete);
      assert(bytes.includes('visible thought')); assert(!bytes.includes(witness));
      assert.equal((await stat(file)).mode & 0o777, 0o600); exports.push(bytes, JSON.stringify(exported));
      assert.equal(await readFile(journalFile, 'utf8'), journal);
    }
    const credentials = reader(); await credentials.load();
    const current = await credentials.resolve('openai-codex', { env: {}, subscriptionProvider: 'openai-codex', now: 0 });
    assert.equal(current?.credential.type, 'oauth'); assert.equal(current.credential.accessToken, token); assert.equal(current.credential.refreshToken, refresh);
    assert.equal(refreshes, 0);
    // Expire only this disposable encrypted record; setOAuth would replace the local grant.
    const store = new EncryptedCredentialStore(agent + '/credentials.enc', master); await store.load();
    const slot = 'provider:openai-codex', raw = JSON.parse(store.get(slot));
    await store.set(slot, JSON.stringify({ ...raw, expiresAt: Date.now() - 1000 }));
    const beforeResume = calls.length;
    const resumed = await run(args(true, 'continue'), input('continue')); assert.equal(resumed.code, 0, JSON.stringify(resumed)); assert.equal(resumed.signal, null);
    assert.equal(refreshes, 1);
    const resumedCalls = calls.slice(beforeResume).map(call => call.url);
    assert(resumedCalls.length >= 3); assert.equal(resumedCalls[0], 'https://auth.openai.com/oauth/token');
    assert.equal(resumedCalls.at(-1), 'https://chatgpt.com/backend-api/codex/responses');
    assert(resumedCalls.slice(1).every(url => url === 'https://chatgpt.com/backend-api/codex/models?client_version=0.167.2' || url === 'https://chatgpt.com/backend-api/codex/responses'));
    assert.equal(resumedCalls.filter(url => url.endsWith('/responses')).length, managedEffort ? 2 : 1);
    const refreshed = reader(); await refreshed.load();
    const durable = await refreshed.resolve('openai-codex', { env: {}, subscriptionProvider: 'openai-codex', now: 0 });
    assert.equal(durable?.credential.type, 'oauth'); assert.equal(durable.credential.accessToken, rotatedToken); assert.equal(durable.credential.refreshToken, rotatedRefresh);
    assert.deepEqual(durable.credential.subscription, { provider: 'openai-codex', accountId: account }); assert(durable.credential.expiresAt > Date.now());
    assert.equal(bodies().length, managedEffort ? 4 : 3);
    const removal = { role: 'developer', content: 'The following tools are no longer available. Do not call them:\n- echo' };
    assert.deepEqual(bodies()[2].input, [declaration, ...toolInput, ...finalInput, exact.at(-1),
      ...(managedEffort ? [removal, { type: 'configuration_update', reasoning: { effort: 'xhigh' } }] : []),
    ]);
    if (managedEffort) {
      assert.deepEqual(bodies().map(body => body.reasoning), Array(4).fill({ effort: 'high', summary: 'auto' }));
      assert.deepEqual(bodies()[3].input[0], declaration); assert(bodies()[3].input.some(item => item.content === removal.content));
      assert(bodies()[3].input.some(item => item.type === 'function_call_output' && item.call_id === 'call_removed'
        && item.output.includes('Tool is not enabled for this run: echo')));
    }
    assert.equal(await readFile(effects, 'utf8'), 'effect\n');
    const restarted = await readFile(journalFile, 'utf8'), assistants = restarted.trim().split('\n').map(line => JSON.parse(line)).filter(record => record.type === 'message' && record.role === 'assistant');
    if (managedEffort) assert.deepEqual(assistants.map(message => message.metadata?.providerThinkingLevel), ['high', 'high', 'xhigh', 'xhigh']);
    assert.equal(assistants.length, managedEffort ? 4 : 3); assert.deepEqual(assistants.slice(0, 2).map(record => record.blocks), [blocks, blocks.filter(block => block.type !== 'tool_call')]);
    const last = assistants.at(-1);
    assert.equal(last.provider, 'openai-codex'); assert.equal(last.api, 'openai-codex-responses'); assert.equal(last.model, model);
    assert.deepEqual(last.blocks, [{ type: 'text', text: 'ok', textSignature: '{"v":1,"id":"msg_final"}' }]);
    if (mode === 'print') assert.equal(resumed.stdout, 'ok\n');
    else {
      const completed = resumed.stdout.trim().split('\n').map(line => JSON.parse(line)).filter(record => record.type === 'message_end' && record.message?.role === 'assistant');
      assert.equal(completed.length, managedEffort ? 2 : 1); assert.equal(completed.at(-1).message.api, 'openai-codex-responses');
      assert.deepEqual(completed.at(-1).message.content, [{ type: 'text', text: 'ok' }]);
    }
    const encrypted = await readFile(agent + '/credentials.enc', 'utf8'); assert.equal((await stat(agent + '/credentials.enc')).mode & 0o777, 0o600);
    const logout = await run(['auth', 'logout', 'openai-codex']); assert.equal(logout.code, 0, JSON.stringify(logout)); assert.equal(logout.signal, null); await absent();
    const count = calls.length, withdrawn = await run(args(true, 'withdrawn'), input('withdrawn')); assert.notEqual(withdrawn.code, 0); assert.equal(withdrawn.signal, null); assert.equal(calls.length, count);
    assert.equal(await readFile(effects, 'utf8'), 'effect\n'); assert.equal(privateTurns, managedEffort ? 4 : 3);
    const publicOutput = JSON.stringify([authorized, result, resumed, logout, withdrawn]); assert(!publicOutput.includes('opaque-')); assert(!publicOutput.includes('textSignature'));
    for (const secret of secrets) assert(!(publicOutput + journal + restarted + encrypted + exports.join('\n')).includes(secret));
  } else if (mode === 'return') {
    assert(browser); const result = await runLogin(); assert.equal(result.code, 130, JSON.stringify(result)); assert.equal(result.signal, null);
    assert.equal(result.stdout, ''); assert(result.stderr.endsWith('Auth cancelled.\n'));
    const credentials = reader(); await credentials.load();
    assert.equal((await credentials.resolve('openai-codex', { env: {}, subscriptionProvider: 'openai-codex' })).credential.accessToken, token);
    assert.equal(calls.length, 1); for (const secret of secrets) assert(!JSON.stringify(result).includes(secret));
  } else if (mode === 'port') {
    assert(browser); occupied = createHTTPServer((_request, response) => response.writeHead(418).end('incumbent'));
    await new Promise(resolve => occupied.listen(1455, '127.0.0.1', resolve));
    const result = await run(login); assert.equal(result.code, 1, JSON.stringify(result)); assert.equal(result.signal, null);
    assert.equal(result.stdout, ''); assert.equal(result.stderr, 'Auth operation failed.\n'); await absent(); assert.equal(calls.length, 0);
    assert.equal((await loopback(new URL('http://localhost:1455/auth/callback'))).status, 418);
  } else if (mode === 'wait') {
    assert(browser); const pending = launch(login); await wait(() => authorization(pending.stderr()), 'waiting browser callback');
    pending.current.kill('SIGTERM'); const result = await pending.done; assert.equal(result.code, 130, JSON.stringify(result)); assert.equal(result.signal, null);
    await released(); await absent(); assert.equal(calls.length, 0);
  } else if (['deadline', 'sigint', 'sigterm', 'logout', 'replace', 'rpc-refresh'].includes(mode)) {
    if (mode === 'rpc-refresh') {
      assert.equal((await runLogin()).code, 0);
      const credentials = reader(); await credentials.load();
      const original = (await credentials.resolve('openai-codex', { env: {}, subscriptionProvider: 'openai-codex' })).credential;
      await credentials.setOAuth('openai-codex', { ...original, expiresAt: 1 });
    }
    hold = true;
    const previous = await readFile(agent + '/credentials.enc', 'utf8').catch(() => undefined);
    const pending = launch(mode === 'rpc-refresh' ? turn : [...login, '--timeout', mode === 'deadline' ? '1' : '30']);
    const delivery = browser && mode !== 'rpc-refresh' ? await deliver(pending.stderr) : undefined;
    await wait(() => held, 'held token exchange');
    if (mode === 'sigint') pending.current.kill('SIGINT');
    else if (mode === 'sigterm' || mode === 'rpc-refresh') pending.current.kill('SIGTERM');
    else if (mode === 'logout') assert.equal((await run(['auth', 'logout', 'openai-codex'])).code, 0);
    else if (mode === 'replace') await reader().setApiKey('openai-codex', 'replacement-key');
    if (mode === 'logout' || mode === 'replace') held.end(JSON.stringify({ access_token: token, refresh_token: refresh, expires_in: 3600 }));
    const result = await pending.done;
    if (delivery) await delivery.done;
    if (browser) await released();
    assert.equal(result.signal, null); assert.equal(result.code, mode === 'deadline' ? 124 : mode === 'rpc-refresh' ? 143 : mode === 'sigint' || mode === 'sigterm' ? 130 : 1, JSON.stringify(result));
    if (mode === 'rpc-refresh') assert.equal(await readFile(agent + '/credentials.enc', 'utf8'), previous);
    else await absent();
    if (mode === 'replace') { const credentials = reader(); await credentials.load(); assert.equal((await credentials.resolve('openai-codex', { env: {} })).credential.apiKey, 'replacement-key'); }
    for (const secret of secrets) assert(!JSON.stringify(result).includes(secret));
  } else if (['print', 'json', 'rpc'].includes(mode)) {
    const authorized = await runLogin(); assert.equal(authorized.code, 0, JSON.stringify(authorized)); assert.equal(authorized.signal, null);
    if (browser) assert(authorization(authorized.stderr));
    else { assert(authorized.stderr.includes('https://auth.openai.com/codex/device')); assert(authorized.stderr.includes('CODEX-CODE')); }
    if (mode === 'print' || checkProfile) {
      const offline = await run(['--list-models', 'openai-codex', '--offline']); assert.equal(offline.code, 0); assert(!offline.stdout.includes(model));
      const listed = await run(['--list-models', 'openai-codex']); assert.equal(listed.code, 0, JSON.stringify(listed)); assert(listed.stdout.includes(model)); assert(!listed.stdout.includes('gpt-5.3-codex-spark'));
    }
    const input = mode === 'rpc' ? [{ type: 'get_state', id: 'cx-state' }, { type: 'get_available_models', id: 'cx-models' },
      { type: 'prompt', id: 'codex', message: 'probe' }].map(command => JSON.stringify(command)).join('\n') + '\n' : '';
    const result = await run(turn, input); assert.equal(result.code, 0, JSON.stringify(result)); assert.equal(result.signal, null);
    if (mode === 'print') assert.equal(result.stdout, 'ok\n');
    else {
      const records = result.stdout.trim().split('\n').map(line => JSON.parse(line));
      assert(records.some(record => record.type === 'message_end' && record.message?.provider === 'openai-codex' && record.message.api === 'openai-codex-responses'));
      if (checkProfile) {
        const selected = records.find(record => record.id === 'cx-state').data.model;
        assert.equal(selected.id, model); assert.equal(selected.contextWindow, 500000); assert.equal(selected.maxTokens, 128000);
        const descriptors = records.find(record => record.id === 'cx-models').data.models.filter(row => row.provider === 'openai-codex');
        assert.equal(descriptors.find(row => row.id === model).contextWindow, 500000);
        assert.equal(descriptors.find(row => row.id === 'gpt-6.1-sol').contextWindow, 500000);
      }
    }
    const journal = await readFile(sessions + '/codex-terminal.jsonl', 'utf8');
    assert(journal.trim().split('\n').map(line => JSON.parse(line)).some(record => record.type === 'message' && record.role === 'assistant' && record.provider === 'openai-codex' && record.model === model && record.api === 'openai-codex-responses'));
    assert.equal((await stat(agent + '/credentials.enc')).mode & 0o777, 0o600);
    const encrypted = await readFile(agent + '/credentials.enc', 'utf8');
    const logout = await run(['auth', 'logout', 'openai-codex']); assert.equal(logout.code, 0); await absent();
    const count = calls.length, withdrawn = await run(turn, input); assert.notEqual(withdrawn.code, 0); assert.equal(withdrawn.signal, null); assert.equal(calls.length, count);
    for (const secret of secrets) assert(!(JSON.stringify([authorized, result, logout, withdrawn]) + journal + encrypted).includes(secret));
  } else {
    terminal = spawn(bin ?? process.execPath, [...entry, '--approve', '--no-extensions', '--no-context-files', '--no-tools', '--provider', 'mock', '--model', 'mock-model', '--thinking', 'off',
      '--session-dir', sessions, '--session-id', 'codex-terminal', '--name', 'codex-terminal', '--tui-mode', mode, '--theme', 'dark'], { cwd, cols: 120, rows: 40, env });
    terminal.onData(text => { output += text; assert(output.length < 1000000); const complete = privacyTail + text; for (const secret of secrets) assert(!complete.includes(secret)); privacyTail = complete.slice(-(Math.max(...secrets.map(secret => secret.length)) - 1)); });
    terminal.onExit(value => { exit = value; }); await wait(ready, 'startup');
    const interactiveLogin = browser ? '/login openai-codex --method browser --issuer "openai-codex"' : '/login openai-codex --issuer openai-codex';
    hold = true; output = ''; terminal.write(interactiveLogin + '\r');
    const cancelledDelivery = browser ? await deliver(() => output) : undefined;
    await wait(() => held, 'held login'); terminal.write('\x1b'); await wait(() => shown().includes('Command failed.') && ready(), 'Escape retires login'); await absent();
    if (cancelledDelivery) { await cancelledDelivery.done; await released(); }
    if (!held.destroyed) held.end('{}'); held = undefined; hold = false;
    if (browser) {
      output = ''; terminal.write('/login openai-codex --issuer=openai-codex --method=browser\r');
      assert.equal((await (await deliver(() => output)).done).status, 200);
      await wait(() => shown().includes('Authentification OAuth réussie') && ready(), 'browser login'); await released();
    } else await command('/login openai-codex --issuer=openai-codex', 'Authentification OAuth réussie');
    await command('/model openai-codex/' + model, model); await command('probe', 'ok');
    const journal = await readFile(sessions + '/codex-terminal.jsonl', 'utf8');
    assert(journal.trim().split('\n').map(line => JSON.parse(line)).some(record => record.type === 'message' && record.role === 'assistant' && record.provider === 'openai-codex' && record.api === 'openai-codex-responses' && record.model === model));
    const encrypted = await readFile(agent + '/credentials.enc', 'utf8'); assert.equal((await stat(agent + '/credentials.enc')).mode & 0o777, 0o600);
    await command('/logout openai-codex', 'Identifiants supprimés'); await absent();
    hold = true; output = ''; terminal.write(interactiveLogin + '\r');
    const shutdownDelivery = browser ? await deliver(() => output) : undefined;
    await wait(() => held, 'held shutdown login'); terminal.kill('SIGTERM');
    await wait(() => exit !== undefined, 'shutdown'); assert.equal(exit.exitCode, 0, JSON.stringify(exit)); assert(!exit.signal, JSON.stringify(exit)); await absent();
    if (shutdownDelivery) { await shutdownDelivery.done; await released(); }
    for (const secret of secrets) assert(!(journal + encrypted).includes(secret));
  }
  assert.equal(fixtureError, undefined);
  assert(calls.every(call => /^https:\/\/auth\.openai\.com\/(?:api\/accounts\/deviceauth\/(?:usercode|token)|oauth\/token)$/u.test(call.url)
    || /^https:\/\/chatgpt\.com\/backend-api\/codex\/(?:models\?client_version=0\.167\.2|responses)$/u.test(call.url)));
  if (browser) assert(calls.filter(call => call.url.startsWith('https://auth.openai.com/')).every(call => call.url === 'https://auth.openai.com/oauth/token'));
  console.log('CODEX_CLI_OK ' + requestedMode);
} finally {
  await Promise.all([...children].map(pending => { pending.kill('SIGKILL'); return new Promise(resolve => pending.once('close', resolve)); }));
  if (terminal && !exit) { terminal.kill('SIGKILL'); await wait(() => exit !== undefined, 'cleanup'); }
  if (occupied) { occupied.closeAllConnections(); await new Promise(resolve => occupied.close(resolve)); }
  if (wire) { wire.closeAllConnections(); await new Promise(resolve => wire.close(resolve)); }
  await rm(root, { recursive: true, force: true });
}
