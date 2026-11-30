import assert from 'node:assert/strict';
import { access, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
const { createAgentSession, EncryptedCredentialStore, JsonlSessionStore, ProjectTrustManager, ProviderCredentialService } = await import(process.argv[2]);
const cwd = process.cwd(), agent = process.env.AI_HARNESS_AGENT_DIR, marker = path.join(cwd, 'extension.log');
const credentialFile = path.join(agent, 'credentials.enc');
const stored = new ProviderCredentialService({ store: new EncryptedCredentialStore(credentialFile, process.env.AI_HARNESS_MASTER_KEY) });
await stored.setApiKey('local', 'configured-sdk-disposable-credential', true);
const bytes = await readFile(credentialFile);

const explicit = await createAgentSession({ cwd, provider: { kind: 'config', config: { type: 'mock' } } });
assert.equal(explicit.capabilities.executableLoading, false);
assert.deepEqual(explicit.resources(), []);
await assert.rejects(access(marker), { code: 'ENOENT' });
await explicit.dispose();

const session = await createAgentSession();
assert.equal(session.cwd, cwd);
assert.equal(session.capabilities.executableLoading, true);
assert.equal(session.capabilities.persistence, 'sdk-store');
assert.equal(session.ownership.registry, 'sdk');
assert.equal(session.theme().name, 'configured-theme');
assert.ok(session.themes().some(row => row.name === 'configured-theme' && row.active && row.valid));
assert.equal(await readFile(marker, 'utf8'), 'startup\n');
assert.equal(session.snapshot().model, 'configured-project-model');
assert.equal(session.snapshot().providerConfig.type, 'local');
assert.ok(session.resources().some(resource => resource.name === 'project-prompt'));
assert.match(await session.expandPrompt('project-prompt', ['argument']), /argument/);
assert.deepEqual(await session.submit('/configured-local-command hello'), { disposition: 'handled' });
assert.deepEqual(session.messages(), []);
assert.equal(await readFile(path.join(cwd, 'command.log'), 'utf8'), 'hello');
const image = { type: 'image', mediaType: 'image/png', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aONcAAAAASUVORK5CYII=' };
assert.equal((await session.promptAndWait('/project-prompt "configured sdk input"', { blocks: [{ type: 'text', text: '/project-prompt "configured sdk input"' }, image] })).phase, 'completed');
assert.ok(session.messages().some(message => message.blocks?.some(block => block.type === 'image')));
assert.ok(session.messages().some(message => message.content === 'configured reply'));
const id = session.id;
const settings = path.join(agent, 'settings.json'), originalSettings = await readFile(settings);
assert.deepEqual(session.models().map(model => `${model.provider}/${model.id}`), ['local/configured-project-model', 'sdk-alternate/sibling-model']);
await assert.rejects(session.setModel({ provider: 'unknown', id: 'unavailable' }), /provider is unavailable/);
assert.equal(session.snapshot().providerConfig.type, 'local');
assert.equal((await session.cycleModel()).provider, 'sdk-alternate');
assert.equal(session.snapshot().model, 'sibling-model');
assert.equal(session.snapshot().id, id);
assert.equal((await session.promptAndWait('configured switch input')).phase, 'completed');
assert.deepEqual(await readFile(settings), originalSettings);
await session.setModel({ provider: 'local', id: 'configured-project-model' }, { persist: true });
assert.equal(JSON.parse(await readFile(settings, 'utf8')).defaultModel, 'configured-project-model');
const fork = await session.fork(session.messages().find(message => message.role === 'user').id);
assert.equal(fork.capabilities.persistence, 'sdk-store');
await assert.rejects(session.switchSession(fork.id), /live SDK handle/);
const veto = path.join(cwd, 'veto-new');
await writeFile(veto, '');
let streamed;
const delta = new Promise(resolve => { streamed = resolve; });
const lease = session.subscribe(event => { if (event.type === 'message.delta') streamed(); });
await session.prompt('held-runtime-replacement');
const settled = session.wait();
await delta;
assert.equal(await session.newSession(), undefined);
assert.equal(session.snapshot().id, id);
await unlink(veto);
const fresh = await session.newSession();
assert.equal((await settled).phase, 'stopped');
assert.throws(() => session.snapshot(), /disposed/);
lease();
assert.notEqual(fresh.id, id);
assert.deepEqual(fresh.messages(), []);
const resumed = await fresh.switchSession(id);
assert.equal(resumed.id, id);
assert.equal(resumed.snapshot().model, 'configured-project-model');
assert.ok(resumed.messages().some(message => message.content === 'sibling reply'));
const selected = resumed.messages().find(message => message.role === 'user');
const replacement = await resumed.forkSession(selected.id);
assert.deepEqual(replacement.messages(), []);
assert.throws(() => resumed.snapshot(), /disposed/);
await replacement.dispose();
assert.deepEqual((await readFile(path.join(cwd, 'selection.log'), 'utf8')).trim().split('\n'), [
  `activate startup ${id}`, `deactivate new ${id}`, `activate new ${fresh.id}`,
  `deactivate switch ${fresh.id}`, `activate switch ${id}`,
  `deactivate fork ${id}`, `activate fork ${replacement.id}`, `deactivate quit ${replacement.id}`,
]);
assert.equal(await readFile(marker, 'utf8'), 'startup\n');
await fork.dispose();
assert.equal(await readFile(marker, 'utf8'), 'startup\ncleanup\n');
assert.deepEqual(await readFile(credentialFile), bytes);
await assert.rejects(access(path.join(agent, 'trust.json')), { code: 'ENOENT' });
const store = new JsonlSessionStore(path.join(agent, 'sessions'));
const saved = await store.loadSession(id);
assert.ok(saved.messages.some(message => message.content === 'sibling reply'));
assert.ok(saved.messages.some(message => message.role === 'user' && message.content.includes('held-runtime-replacement')));

const decisionFile = path.join(agent, 'trust.json');
const trust = new ProjectTrustManager(decisionFile);
await trust.refuse(cwd);
const refused = await readFile(decisionFile);
const retired = await createAgentSession();
assert.equal(await readFile(marker, 'utf8'), 'startup\ncleanup\nstartup\n');
assert.equal(await trust.isTrusted(cwd), false);
assert.deepEqual(await readFile(decisionFile), refused);
await rename(cwd, `${cwd}-retired`);
await mkdir(cwd);
try {
  await assert.rejects(retired.promptAndWait('retired scope input'), /approved|approuvé|workspace|directory/i);
  assert.ok(!retired.messages().some(message => message.content === 'retired scope input'));
} finally {
  await retired.dispose();
}
console.log('configured SDK startup witness');
