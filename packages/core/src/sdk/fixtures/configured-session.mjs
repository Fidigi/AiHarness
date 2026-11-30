import assert from 'node:assert/strict';
import { access, mkdir, readFile, rename } from 'node:fs/promises';
import path from 'node:path';
const { createAgentSession, EncryptedCredentialStore, JsonlSessionStore, ProviderCredentialService } = await import(process.argv[2]);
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
assert.equal(await readFile(marker, 'utf8'), 'startup\n');
assert.equal(session.snapshot().model, 'configured-project-model');
assert.equal(session.snapshot().providerConfig.type, 'local');
assert.ok(session.resources().some(resource => resource.name === 'project-prompt'));
assert.match(await session.expandPrompt('project-prompt', ['argument']), /argument/);
assert.deepEqual(await session.submit('/configured-local-command hello'), { disposition: 'handled' });
assert.deepEqual(session.messages(), []);
assert.equal(await readFile(path.join(cwd, 'command.log'), 'utf8'), 'hello');
assert.equal((await session.promptAndWait('/project-prompt "configured sdk input"')).phase, 'completed');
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
await session.dispose();
assert.equal(await readFile(marker, 'utf8'), 'startup\n');
await fork.dispose();
assert.equal(await readFile(marker, 'utf8'), 'startup\ncleanup\n');
assert.deepEqual(await readFile(credentialFile), bytes);
await assert.rejects(access(path.join(agent, 'trust.json')), { code: 'ENOENT' });
const store = new JsonlSessionStore(path.join(agent, 'sessions'));
assert.equal((await store.loadSession(id)).messages.at(-1).content, 'sibling reply');

const retired = await createAgentSession();
await rename(cwd, `${cwd}-retired`);
await mkdir(cwd);
try {
  await assert.rejects(retired.promptAndWait('retired scope input'), /approved|approuvé|workspace|directory/i);
  assert.ok(!retired.messages().some(message => message.content === 'retired scope input'));
} finally {
  await retired.dispose();
}
console.log('configured SDK startup witness');
