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
assert.equal((await session.promptAndWait('configured sdk input')).phase, 'completed');
assert.ok(session.messages().some(message => message.content === 'configured reply'));
const id = session.id;
const fork = await session.fork(session.messages().find(message => message.role === 'user').id);
assert.equal(fork.capabilities.persistence, 'sdk-store');
await session.dispose();
assert.equal(await readFile(marker, 'utf8'), 'startup\n');
await fork.dispose();
assert.equal(await readFile(marker, 'utf8'), 'startup\ncleanup\n');
assert.deepEqual(await readFile(credentialFile), bytes);
await assert.rejects(access(path.join(agent, 'trust.json')), { code: 'ENOENT' });
const store = new JsonlSessionStore(path.join(agent, 'sessions'));
assert.equal((await store.loadSession(id)).messages.at(-1).content, 'configured reply');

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
