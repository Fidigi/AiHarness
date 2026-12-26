// Run only in a network-none container. Both proxies deny CONNECT before TLS; no credentials reach them.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BedrockProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';

assert(Object.values(networkInterfaces()).flat().every(address => address.internal));
const approved = process.argv.includes('--approved');
const root = mkdtempSync('/tmp/synthetic-sso-'), hits = [], servers = [];
async function proxy(name) {
  const server = createServer((_, res) => res.writeHead(502).end());
  server.on('connect', (req, socket, head) => {
    assert.equal(head.length, 0); assert.doesNotMatch(JSON.stringify(req.headers), /authorization|private-|bearer|token/i);
    hits.push([name, req.url]); socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
  });
  servers.push(server); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}
const startUrl = 'https://synthetic.awsapps.com/start', configFile = `${root}/config`, credentialsFile = `${root}/credentials`;
const cache = `${root}/.aws/sso/cache`, model = 'us.anthropic.claude-opus-4-8', user = { role: 'user', content: 'probe', timestamp: 0 };
const cases = {};
function check(label, expected) {
  cases[label] = hits.splice(0); console.log(label, JSON.stringify(cases[label])); assert.deepEqual(cases[label], expected);
}
try {
  for (const key of Object.keys(process.env)) if (/^(AWS_|.*_proxy$)/i.test(key)) delete process.env[key];
  const ambient = await proxy('ambient'), explicit = await proxy('explicit');
  const env = { HOME: root, USERPROFILE: root, AWS_CONFIG_FILE: configFile, AWS_SHARED_CREDENTIALS_FILE: credentialsFile,
    AWS_REGION: 'us-east-1', AWS_MAX_ATTEMPTS: '1', AWS_EC2_METADATA_DISABLED: 'true', AWS_ENDPOINT_URL_SSO: 'https://sso.invalid', HTTPS_PROXY: ambient };
  Object.assign(process.env, env); mkdirSync(cache, { recursive: true }); writeFileSync(credentialsFile, '[unused]\n');
  const recipe = '[profile chosen]\nregion=us-east-1\nsso_account_id=123456789012\nsso_role_name=SyntheticAccess\n';
  const realm = `sso_start_url=${startUrl}\nsso_region=us-east-1\n`;
  function seed(renew) {
    writeFileSync(configFile, recipe + (renew ? 'sso_session=sample\n[sso-session sample]\n' : '') + realm);
    const path = `${cache}/${createHash('sha1').update(renew ? 'sample' : startUrl).digest('hex')}.json`;
    writeFileSync(path, JSON.stringify({ startUrl, region: 'us-east-1', accessToken: 'private-access',
      expiresAt: new Date(Date.now() + (renew ? -1 : 1) * 3600000).toISOString(),
      ...(renew ? { clientId: 'private-client', clientSecret: 'private-secret', refreshToken: 'private-refresh' } : {}) }));
    return path;
  }
  seed(false); seed(true);
  writeFileSync(configFile, recipe + realm + recipe.replace('chosen', 'modern') + 'sso_session=sample\n[sso-session sample]\n' + realm);
  for (const pin of ['old', 'new']) {
    const path = pin === 'old' ? '/old' : '/reference';
    const { stream } = await import(`${path}/node_modules/@earendil-works/pi-ai/dist/api/bedrock-converse-stream.js`);
    const row = JSON.parse(readFileSync(`/catalogues/${pin}/amazon-bedrock.json`))['bedrock-converse-stream'][`chat:${model}`];
    for (const bypass of pin === 'old' ? [''] : ['', 'sso.invalid', 'bedrock-runtime.us-east-1.amazonaws.com']) {
      process.env.NO_PROXY = bypass;
      const answer = await stream(row, { messages: [user] }, { cacheRetention: 'none', profile: 'chosen', maxRetries: 0 }).result();
      assert.equal(answer.stopReason, 'error');
      if (pin === 'old' || bypass.startsWith('bedrock')) assert.match(answer.errorMessage, /sso\.invalid/);
      check(`${pin}:${bypass}`, pin === 'old' || bypass.startsWith('bedrock') ? [] : [['ambient', 'sso.invalid:443']]);
    }
    delete process.env.NO_PROXY;
    const expired = await stream(row, { messages: [user] }, { cacheRetention: 'none', profile: 'modern', maxRetries: 0 }).result();
    assert.equal(expired.stopReason, 'error');
    check(`${pin}:expired`, pin === 'old' ? [] : [['ambient', 'oidc.us-east-1.amazonaws.com:443']]);
  }
  delete process.env.NO_PROXY;
  const role = 'portal.sso.us-east-1.amazonaws.com:443', oidc = 'oidc.us-east-1.amazonaws.com:443';
  for (const renew of [false, true]) {
    const file = seed(renew), original = readFileSync(file);
    for (const mode of approved ? ['ambient', 'explicit', 'issuer-excluded', 'runtime-excluded', 'all-excluded'] : ['ambient', 'explicit']) {
      const configured = mode === 'explicit';
      env.NO_PROXY = mode === 'all-excluded' || (configured && approved) ? '*' : mode === 'runtime-excluded' ? '.us-east-1.amazonaws.com:443'
        : mode === 'issuer-excluded' ? (renew ? oidc : role) : '';
      process.env.NO_PROXY = env.NO_PROXY;
      const provider = new BedrockProvider({ type: 'bedrock', model, providerMaxRetries: 0,
        bedrockProfile: { profile: 'chosen', configFile, credentialsFile, ssoCacheDirectory: cache }, ...(configured ? { httpProxy: explicit } : {}) });
      const expected = configured || (approved && ['issuer-excluded', 'ambient'].includes(mode)) ? [[configured ? 'explicit' : 'ambient', renew ? oidc : role]] : [];
      assert.equal(provider.getNetworkSettings().proxyConfigured, configured);
      await assert.rejects(provider.chat([{ ...user, id: 'u', timestamp: new Date(0) }]), /Bedrock profile authentication failed/);
      check(`sdk:${renew}:${mode}`, expected);
      const agent = `${root}/agent`; mkdirSync(agent, { recursive: true });
      writeFileSync(`${agent}/settings.json`, JSON.stringify({ cacheWarming: 'off', retry: { enabled: false }, ...(configured ? { httpProxy: explicit } : {}) }));
      const pending = promisify(execFile)(process.execPath, ['/app/packages/cli/dist/index.js', '--approve', '--no-extensions', '--no-context-files',
        '--model', `bedrock/${model}`, '--thinking', 'off', '--mode', 'json', 'probe'], { cwd: root, timeout: 15000,
        env: { ...env, AWS_PROFILE: 'chosen', PATH: process.env.PATH, AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_MASTER_KEY: 'synthetic-proxy-only' } });
      pending.child.stdin.end();
      const result = await pending.catch(error => error);
      assert.equal(result.code, 1); assert.match(result.stderr, /Bedrock profile authentication failed/);
      assert.doesNotMatch(result.stdout + result.stderr, /private-|127\.0\.0\.1|amazonaws\.com/);
      check(`cli:${renew}:${mode}`, expected); assert.deepEqual(readFileSync(file), original);
    }
  }
} finally {
  await closeProviderNetworkDispatchers(); for (const server of servers) server.close(); rmSync(root, { recursive: true, force: true });
}
