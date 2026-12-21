// Installed or emitted CLI. The caller supplies only the executable path; all credentials and traffic stay synthetic.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
const key = 'synthetic-personal-cli-key', previous = 'google/gemma-4-26b-a4b-it:free', added = 'amazon/ergo-1.0';
const calls = [], root = await mkdtemp('/tmp/aih-router-default-');
const server = createServer(async (req, res) => {
  assert.equal(req.headers.authorization, `Bearer ${key}`);
  if (req.url === '/v1/models/user') {
    calls.push('list'); res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: [{ id: added }, { id: previous }] })); return;
  }
  assert.equal(req.url, '/v1/chat/completions');
  let raw = ''; for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw); calls.push(body.model);
  assert.equal(body.messages.at(-1).content, 'synthetic input');
  res.setHeader('content-type', 'text/event-stream');
  const frame = { model: body.model, choices: [{ index: 0, delta: { content: 'done' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 } };
  res.end(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  for (const explicit of [false, true]) {
    const invocation = promisify(execFile)(process.argv[2], ['--no-extensions','--no-context-files','--no-session','--no-approve',
      ...(explicit ? ['--model', `openrouter/${previous}`] : []), '--print', 'synthetic input'], {
      cwd: root, timeout: 15000, env: { HOME: root, PATH: process.env.PATH, AI_HARNESS_AGENT_DIR: `${root}/agent`,
        AI_HARNESS_DEFAULT_PROVIDER: 'openrouter', OPENROUTER_API_KEY: key, OPENROUTER_BASE_URL: `http://127.0.0.1:${server.address().port}/v1` } });
    invocation.child.stdin.end();
    const { stdout, stderr } = await invocation;
    assert.equal(stdout.trim(), 'done'); assert.equal(stderr, '');
  }
  assert.deepEqual(calls, ['list', process.argv.includes('--approved') ? added : previous, 'list', previous]); console.log('OpenRouter personal fallback CLI OK');
} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(root, { force: true, recursive: true }); }
