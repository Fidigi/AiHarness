import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as core from '/app/packages/core/dist/index.js';
import { resolveModelScopeFromModels } from './node_modules/@earendil-works/pi-coding-agent/dist/core/model-resolver.js';

// Compare released data with the same resolver for both sets. No real account discovery or generation.
const source = async pin => (await readFile(`/resolver-${pin}.ts`, 'utf8')).split('export function resolveModelScopeFromModels(')[1].split('\n}')[0];
assert.equal(await source('old'), await source('new'));
const chats = async (pin, file) => Object.values(JSON.parse(await readFile(`/catalogues/${pin}/${file}`, 'utf8')))
  .flatMap(group => Object.values(group)).filter(row => row.type === 'chat');
const adapters = { ...core.configuredNativeAdapters, 'amazon-bedrock': core.BedrockProvider, azure: core.AzureProvider,
  google: core.GeminiProvider, 'google-vertex': core.VertexGeminiProvider, mistral: core.MistralProvider, openai: core.OpenAiMixedProvider };
const totals = { withdrawn: 0, notProbed: 0, listed: 0, wildcard: 0, static: 0, first: 0 };
const filtered = process.argv.includes('--filtered');
const examples = new Map();
for (const file of (await readdir('/catalogues/old')).filter(file => !file.startsWith('.') && file !== 'radius.json').sort()) {
  const provider = file.slice(0, -5), patterns = [`${provider}/**`];
  const released = rows => resolveModelScopeFromModels(patterns, rows).scopedModels.map(row => row.model.id);
  const before = await chats('old', file), after = await chats('new', file);
  const current = new Set(released(after));
  const retired = new Set(released(before).filter(id => !current.has(id)));
  if (!retired.size) continue;
  totals.withdrawn += retired.size;
  const Adapter = adapters[provider];
  if (!Adapter) {
    assert(['github-copilot', 'qwen-token-plan-individual-cn'].includes(provider)); totals.notProbed += retired.size; continue;
  }
  const owner = new Adapter({ type: provider, region: 'us-east-1', baseUrl: 'http://127.0.0.1:49121/proxy', apiKey: 'synthetic-only' });
  const catalog = core.flattenModelCatalog(await core.collectProviderModelCatalog(new Map([[provider, owner]]), { discover: false, includePublishedProviders: false }));
  const scoped = core.resolveModelScope(patterns, catalog).models.map(row => row.model.id);
  const listed = catalog.filter(row => retired.has(row.id)).length, wildcard = scoped.filter(id => retired.has(id)).length;
  const available = owner.canDiscoverModels() ? undefined : await owner.getAvailableModels();
  const staticCount = available?.filter(id => retired.has(id)).length;
  const raw = owner.getPublishedModels().map(row => row.id);
  if (filtered && !['openai', 'azure'].includes(provider)) {
    const expected = raw.filter(id => !retired.has(id));
    const configured = owner.getConfiguredModel();
    if (configured && !expected.includes(configured)) expected.push(configured);
    assert.deepEqual(scoped, expected, provider);
    for (const id of raw.filter(id => retired.has(id))) {
      assert.equal(core.getProviderPublishedModel(provider, id, owner).id, id);
      assert.equal(core.getWithdrawnChatModel(owner, id).id, id);
    }
  }
  const first = filtered ? raw[0] : scoped[0], alternative = scoped.find(id => !retired.has(id));
  totals.listed += listed; totals.wildcard += wildcard; totals.static += staticCount ?? 0;
  const result = { provider, removed: retired.size, listed, wildcard, staticCount };
  if (retired.has(first)) {
    totals.first++; examples.set(provider, { first, alternative });
    const metadata = owner.getPublishedModels();
    const rates = [first, alternative].map(id => metadata.find(row => row.id === id)?.pricing?.outputPerMillion);
    Object.assign(result, { first, alternative, rates, alternativeListedByPi: current.has(alternative) });
  }
  console.log(JSON.stringify(result));
}
console.log(JSON.stringify(totals));
assert.deepEqual(totals, { withdrawn: 168, notProbed: 3, listed: filtered ? 0 : 119, wildcard: filtered ? 0 : 119, static: filtered ? 0 : 91, first: 7 });
const root = await mkdtemp(join(tmpdir(), 'aih-passive-'));
try {
  for (const id of ['baseten', 'huggingface', 'zai-coding-cn']) {
    const prefix = id.toUpperCase().replaceAll('-', '_');
    const { first, alternative } = examples.get(id);
    for (const source of ['flag', 'exact', 'saved']) {
      const pattern = source === 'exact' ? `${id}/${first}` : `${id}/**`;
      const agent = join(root, id, source);
      await mkdir(agent, { recursive: true });
      if (source === 'saved') await writeFile(join(agent, 'settings.json'), JSON.stringify({ enabledModels: [pattern] }));
      const records = await new Promise((resolve, reject) => {
        const child = execFile(process.execPath, ['/app/packages/cli/dist/index.js', '--approve', '--offline', '--no-extensions', '--no-context-files', '--no-tools',
          '--mode', 'rpc', '--session-dir', join(agent, 'sessions'), ...(source === 'saved' ? [] : ['--provider', id, '--models', pattern])], { cwd: root, timeout: 15000,
          env: { PATH: process.env.PATH, HOME: root, AI_HARNESS_AGENT_DIR: agent, NO_COLOR: '1',
            [`${prefix}_API_KEY`]: 'synthetic-scope-key', [`${prefix}_BASE_URL`]: 'http://127.0.0.1:49121/proxy' } },
        (error, stdout) => error ? reject(error) : resolve(stdout.trim().split('\n').map(line => JSON.parse(line))));
        const commands = [{ type: 'get_state', id: 'state' }, { type: 'get_available_models', id: 'available' }];
        if (filtered && source !== 'exact') commands.push({ type: 'cycle_model', id: 'cycle' },
          { type: 'set_model', id: 'retired', provider: id, modelId: first }, { type: 'get_state', id: 'selected' });
        child.stdin.end(commands.map(command => JSON.stringify(command)).join('\n') + '\n');
      });
      const selected = records.find(row => row.id === 'state').data.model;
      const exact = source === 'exact';
      assert.equal(selected.provider, id); assert.equal(selected.id, filtered && !exact ? alternative : first);
      assert.equal(records.find(row => row.id === 'available').data.models.some(row => row.provider === id && row.id === first), !filtered || exact);
      if (filtered && !exact) {
        const cycle = records.find(row => row.id === 'cycle').data;
        assert.equal(cycle.isScoped, true); assert.equal(cycle.model.provider, id); assert.notEqual(cycle.model.id, first);
        assert.equal(records.find(row => row.id === 'retired').data.id, first);
        assert.equal(records.find(row => row.id === 'selected').data.model.id, first);
      }
      if (source === 'saved') assert.deepEqual(JSON.parse(await readFile(join(agent, 'settings.json'), 'utf8')), { enabledModels: [pattern] });
      console.log(JSON.stringify({ id, source, pattern, selected: selected.id, ...(source === 'exact' ? {} : { firstIfFiltered: alternative }) }));
    }
  }
} finally { await rm(root, { force: true, recursive: true }); }
