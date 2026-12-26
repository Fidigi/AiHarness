// Network-none, disposable issuer certificate trusted only by the synthetic CLI child.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as secureServer } from 'node:https';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { networkInterfaces } from 'node:os';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createLocalTLSFixture } from '/app/packages/cli/src/cli/fixtures/oauth-local-tls.mjs';
import { bedrockText } from '/app/tests/fixtures/bedrock-event-stream.ts';
import { syntheticAssumeRoleXml, syntheticStsRole, syntheticStsSession } from '/app/tests/fixtures/sts-web-identity.ts';

assert(Object.values(networkInterfaces()).flat().every(address => address.internal));
const root = mkdtempSync('/tmp/synthetic-role-'), agent = `${root}/agent`, cache = `${root}/.aws/sso/cache`;
const model = 'anthropic.claude-opus-4-6-v1', targets = ['oidc.eu-west-1', 'portal.sso.eu-west-1', 'sts.eu-west-1', 'bedrock-runtime.us-west-2'].map(host => `${host}.amazonaws.com`);
const hits = [], tunnels = [], proxy = createServer();
const peer = secureServer(await createLocalTLSFixture(root, targets), async (request, response) => {
  const { headers, url } = request; let body = ''; for await (const chunk of request) body += chunk;
  assert.equal(headers.host, targets[hits.length]); assert.equal(headers['proxy-authorization'], undefined); hits.push(headers.host);
  response.setHeader('content-type', 'application/json');
  if (hits.length === 1) {
    assert.equal(url, '/token'); assert.equal(headers.authorization, undefined);
    assert.deepEqual(JSON.parse(body), { clientId: 'private-id', clientSecret: 'private-secret', grantType: 'refresh_token', refreshToken: 'private-refresh' });
    return response.end(JSON.stringify({ accessToken: 'private-renewed', expiresIn: 3600 }));
  }
  if (hits.length === 2) {
    assert.equal(url, '/federation/credentials?account_id=123456789012&role_name=SyntheticAccess');
    assert.equal(headers['x-amz-sso_bearer_token'], 'private-renewed'); assert.equal(headers.authorization, undefined);
    return response.end(JSON.stringify({ roleCredentials: { accessKeyId: 'SOURCE', secretAccessKey: 'SourceSecret', sessionToken: 'SourceSession', expiration: Date.now() + 3600000 } }));
  }
  assert.equal(headers['x-amz-sso_bearer_token'], undefined);
  if (hits.length === 3) {
    assert.equal(new URLSearchParams(body).get('RoleArn'), syntheticStsRole); assert.match(headers.authorization, /Credential=SOURCE\//);
    assert.equal(headers['x-amz-security-token'], 'SourceSession'); response.setHeader('content-type', 'text/xml');
    return response.end(syntheticAssumeRoleXml('FINAL'));
  }
  assert.equal(url, `/model/${model}/converse-stream`); assert.match(headers.authorization, /Credential=FINAL\//);
  assert.equal(headers['x-amz-security-token'], syntheticStsSession); response.setHeader('content-type', 'application/vnd.amazon.eventstream');
  response.end(bedrockText('tunnel-ok', 'end_turn', { inputTokens: 7, outputTokens: 2, totalTokens: 9 }));
});
proxy.on('connect', (req, socket, head) => {
  assert.equal(head.length, 0); assert.equal(req.url, targets[tunnels.length] + ':443');
  assert.doesNotMatch(JSON.stringify(req.headers), /private-|aws4|security-token|sso_bearer/i);
  tunnels.push(req.url); socket.write('HTTP/1.1 200 Connection Established\r\n\r\n'); peer.emit('connection', socket);
});
try {
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve)); mkdirSync(cache, { recursive: true }); mkdirSync(agent);
  writeFileSync(`${agent}/settings.json`, JSON.stringify({ cacheWarming: 'off', retry: { enabled: false } }));
  writeFileSync(`${root}/.aws/config`, `[profile chosen]\nrole_arn=${syntheticStsRole}\nsource_profile=base\nregion=eu-west-1\n` +
    '[profile base]\nsso_session=sample\nsso_account_id=123456789012\nsso_role_name=SyntheticAccess\n[sso-session sample]\nsso_start_url=https://synthetic.awsapps.com/start\nsso_region=eu-west-1\n');
  const file = `${cache}/${createHash('sha1').update('sample').digest('hex')}.json`;
  const bytes = JSON.stringify({ accessToken: 'private-expired', expiresAt: new Date(0).toISOString(), clientId: 'private-id', clientSecret: 'private-secret', refreshToken: 'private-refresh' });
  writeFileSync(file, bytes);
  const pending = promisify(execFile)(process.execPath, ['/app/packages/cli/dist/index.js', '--approve', '--no-extensions', '--no-context-files', '--no-tools',
    '--session-dir', `${root}/sessions`, '--session-id', 'proxy', '--model', `bedrock/${model}`, '--thinking', 'off', '--mode', 'json', 'probe'],
    { cwd: root, timeout: 15000, env: { PATH: process.env.PATH, HOME: root, NODE_EXTRA_CA_CERTS: `${root}/cert.pem`, AWS_REGION: 'us-west-2', AWS_PROFILE: 'chosen',
      HTTPS_PROXY: `http://127.0.0.1:${proxy.address().port}`, NO_PROXY: '.eu-west-1.amazonaws.com', AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_MASTER_KEY: 'synthetic-only-master' } });
  pending.child.stdin.end(); const { stdout, stderr } = await pending;
  assert.match(stdout, /tunnel-ok/); assert.deepEqual(hits, targets); assert.equal(tunnels.length, 4); assert.equal(readFileSync(file, 'utf8'), bytes);
  const journal = readFileSync(`${root}/sessions/proxy.jsonl`, 'utf8'); assert.doesNotMatch(journal + stdout + stderr, /private-|SourceSession|SourceSecret|SyntheticSTSSession/);
  assert.equal(journal.trim().split('\n').map(line => JSON.parse(line)).find(row => row.type === 'metadata').usage.totalTokens, 9);
  console.log(JSON.stringify({ tunnels, tokens: 9 }));
} finally { proxy.close(); peer.closeAllConnections(); rmSync(root, { recursive: true, force: true }); }
