import { afterEach, describe, expect, it, vi } from 'vitest';
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { ProjectTrustManager } from '../security/project-trust.js';
import { WorkspaceManager } from '../security/workspace-manager.js';
import {
  parsePluginSource,
  PluginService,
  type PluginCommandRunner,
  type PluginNpmCommandOptions,
} from './plugin-service.js';
import { createPluginCommandRunner, resolvePluginNpmCommand } from './package-command.js';
import { loadAgentSettings } from '../config/agent-settings.js';
import { ExtensionModuleLoader } from '../extensions/module-loader.js';
import { ExtensionRegistry, type ExtensionRuntimeContext } from '../extensions/extension-registry.js';
import { PluginService as PublicPluginService, ProjectTrustManager as PublicProjectTrustManager,
  WorkspaceManager as PublicWorkspaceManager, resolvePluginNpmCommand as publicNpmOptions } from '@ai-harness/core';

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aih-plugins-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function fixturePackage(root: string, version = '1.0.0'): Promise<void> {
  await mkdir(path.join(root, 'src'), { recursive: true });
  await mkdir(path.join(root, 'skills', 'review'), { recursive: true });
  await mkdir(path.join(root, 'prompts'), { recursive: true });
  await mkdir(path.join(root, 'themes'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: '@demo/plugin',
    version,
    description: 'Safe test plugin',
    aiHarness: {
      extensions: ['src/**/*.js'],
      skills: ['skills'],
      prompts: ['prompts/*.md'],
      themes: ['themes/*.json'],
    },
  }));
  await writeFile(path.join(root, 'src', 'tool.js'), 'export default () => undefined;');
  await writeFile(path.join(root, 'skills', 'review', 'SKILL.md'), '---\nname: review\ndescription: Review files\n---\nSecret instructions');
  await writeFile(path.join(root, 'prompts', 'review.md'), '# Review');
  await writeFile(path.join(root, 'themes', 'night.json'), '{"name":"night"}');
}

async function setup(root: string, runner?: PluginCommandRunner, npmOptions?: PluginNpmCommandOptions): Promise<{
  project: string;
  data: string;
  trust: ProjectTrustManager;
  workspaces: WorkspaceManager;
  service: PluginService;
}> {
  const project = path.join(root, 'project');
  const data = path.join(root, 'data');
  await mkdir(project, { recursive: true });
  await mkdir(data, { recursive: true });
  const workspaces = new WorkspaceManager({ allowedRoots: [root], defaultCwd: project });
  await workspaces.initialize();
  const trust = new ProjectTrustManager(path.join(data, 'trust.json'));
  await trust.load();
  const service = new PluginService(workspaces, trust, path.join(data, 'plugins.json'), data, runner, npmOptions);
  await service.load();
  return { project, data, trust, workspaces, service };
}

async function setupPublic(root: string) {
  const project = path.join(root, 'project'); const data = path.join(root, 'data');
  await mkdir(project, { recursive: true }); await mkdir(data, { recursive: true });
  const workspaces = new PublicWorkspaceManager({ allowedRoots: [root], defaultCwd: project }); await workspaces.initialize();
  const trust = new PublicProjectTrustManager(path.join(data, 'trust.json')); await trust.load();
  return { project, data, trust, workspaces };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('parsePluginSource', () => {
  it('normalizes supported sources and rejects ambiguous or credential-bearing input', () => {
    expect(parsePluginSource(' npm:@scope/tool@^2.0.0 ')).toMatchObject({
      normalized: 'npm:@scope/tool@^2.0.0', type: 'npm', packageName: '@scope/tool', configuredVersion: '^2.0.0',
    });
    expect(parsePluginSource('git:github.com/example/plugin.git#main')).toMatchObject({
      normalized: 'git:https://github.com/example/plugin.git#main', type: 'git', gitRef: 'main',
    });
    expect(parsePluginSource('/tmp/plugin')).toMatchObject({ type: 'path', localPath: '/tmp/plugin' });
    expect(parsePluginSource('./plugin', '/workspace')).toMatchObject({
      normalized: path.join('/workspace', 'plugin'), type: 'path', localPath: path.join('/workspace', 'plugin'),
    });
    expect(() => parsePluginSource('ambiguous-package-name')).toThrow(/npm|git|local/i);
    expect(() => parsePluginSource('git:https://token@github.com/example/plugin')).toThrow(/credentials/i);
    expect(() => parsePluginSource('git:https://localhost/example/plugin')).toThrow(/refusée/i);
    expect(() => parsePluginSource('npm:--registry=evil')).toThrow(/invalide/i);
  });
});

describe('PluginService', () => {
  it('persists silent initial baselines, passive unread state, exact acknowledgements and highest seen versions', async () => {
    const root=await temporaryDirectory(),source=path.join(root,'seen-notes');await fixturePackage(source,'1.0.0');
    const notesFile=path.join(source,'CHANGELOG.md'), manifestFile=path.join(source,'package.json');
    await writeFile(notesFile,'## 3.0.0\nFuture\n## 2.0.0\nNew\n## 1.0.0\nInitial');
    const {project,data,service}=await setup(root);await service.install({cwd:project,scope:'global',source});
    const before=await readFile(path.join(data,'plugins.json'));
    const first=(await service.getReleaseNoteStatus({cwd:project})).packages[0]!;
    expect(first.firstEncounter).toBe(true);expect(first.unreadEntries).toEqual([]);expect(await readFile(path.join(data,'plugins.json'))).toEqual(before);
    await service.initializeReleaseNotes({cwd:project});
    const changeVersion=async(version:string)=>{const manifest=JSON.parse(await readFile(manifestFile,'utf8'));manifest.version=version;await writeFile(manifestFile,JSON.stringify(manifest));};
    await changeVersion('2.0.0');
    const next=(await service.getReleaseNoteStatus({cwd:project})).packages[0]!;expect(next.unreadEntries.map(entry=>entry.version)).toEqual(['2.0.0']);
    await service.initializeReleaseNotes({cwd:project});expect((await service.getReleaseNoteStatus({cwd:project})).packages[0]!.unreadEntries).toHaveLength(1);
    await writeFile(notesFile,'## 3.0.0\nFuture\n## 2.0.0\nEdited\n## 1.0.0\nInitial');
    await expect(service.acknowledgeReleaseNotes({cwd:project,key:next.key,receipt:next.receipt})).rejects.toMatchObject({code:'PLUGIN_NOTES_STALE'});
    const current=(await service.getReleaseNoteStatus({cwd:project})).packages[0]!;
    await service.acknowledgeReleaseNotes({cwd:project,key:current.key,receipt:current.receipt});
    await changeVersion('1.0.0');const down=(await service.getReleaseNoteStatus({cwd:project})).packages[0]!;expect(down.unreadEntries).toEqual([]);
    await service.acknowledgeReleaseNotes({cwd:project,key:down.key,receipt:down.receipt});await changeVersion('3.0.0');
    const reloaded=(await setup(root)).service;expect((await reloaded.getReleaseNoteStatus({cwd:project})).packages[0]!.unreadEntries.map(entry=>entry.version)).toEqual(['3.0.0']);
    expect((await reloaded.getCatalog({cwd:project})).generation).toBe(0);
  });

  it('isolates global, project and temporary watermarks without trusting another workspace receipt', async () => {
    const root=await temporaryDirectory(),source=path.join(root,'isolated-notes');await fixturePackage(source,'1.0.0');await writeFile(path.join(source,'CHANGELOG.md'),'## 2.0.0\nNew\n## 1.0.0\nInitial');
    const {project,data,service,trust}=await setup(root);await trust.trust(project);
    await service.install({cwd:project,scope:'global',source});await service.initializeReleaseNotes({cwd:project});
    const manifest=JSON.parse(await readFile(path.join(source,'package.json'),'utf8'));manifest.version='2.0.0';await writeFile(path.join(source,'package.json'),JSON.stringify(manifest));
    const installed=await service.install({cwd:project,scope:'project',source});
    const selected=(await service.getReleaseNoteStatus({cwd:project})).packages[0]!;expect(selected.firstEncounter).toBe(true);await service.initializeReleaseNotes({cwd:project});
    await service.setEnabled({cwd:project,scope:'project',key:installed.packages.find(pkg=>pkg.scope==='project')!.key,enabled:false});
    expect((await service.getReleaseNoteStatus({cwd:project})).packages[0]!.unreadEntries).toHaveLength(1);
    const settings=await loadAgentSettings({cwd:project,agentDir:data,agentDirTrusted:true,projectTrusted:true});await service.resolveRuntimePackages(settings,{temporarySources:[source]});
    const temporary=(await service.getReleaseNoteStatus({cwd:project})).packages[0]!;expect(temporary.firstEncounter).toBe(true);await service.initializeReleaseNotes({cwd:project});
    const other=path.join(root,'other');await mkdir(other);
    const otherSettings=await loadAgentSettings({cwd:other,agentDir:data,agentDirTrusted:true,projectTrusted:false});await service.resolveRuntimePackages(otherSettings,{temporarySources:[source]});
    const elsewhere=(await service.getReleaseNoteStatus({cwd:other})).packages[0]!;expect(elsewhere.firstEncounter).toBe(true);
    await expect(service.acknowledgeReleaseNotes({cwd:other,key:temporary.key,receipt:temporary.receipt})).rejects.toMatchObject({code:'PLUGIN_NOTES_STALE'});
  });

  it('silently tracks an optional missing changelog so later publisher notes can become unread', async () => {
    const root=await temporaryDirectory(),source=path.join(root,'optional-notes');await fixturePackage(source,'1.0.0');const {project,service}=await setup(root);
    await service.install({cwd:project,scope:'global',source});const baseline=await service.initializeReleaseNotes({cwd:project});expect(baseline.packages[0]).toMatchObject({state:'missing',firstEncounter:false});
    const file=path.join(source,'package.json'),manifest=JSON.parse(await readFile(file,'utf8'));manifest.version='2.0.0';await writeFile(file,JSON.stringify(manifest));await writeFile(path.join(source,'CHANGELOG.md'),'## 2.0.0\nPublisher added notes');
    expect((await service.getReleaseNoteStatus({cwd:project})).packages[0]!.unreadEntries.map(entry=>entry.version)).toEqual(['2.0.0']);
  });

  it('refuses corrupt saved watermarks without resetting or overwriting them', async () => {
    const root=await temporaryDirectory(),{project,data,service}=await setup(root),file=path.join(data,'plugins.json');
    const bad=JSON.stringify({version:1,generation:0,packages:[],releaseNoteVersions:{invalid:'99.0.0'}});await writeFile(file,bad);
    await expect(service.initializeReleaseNotes({cwd:project})).rejects.toThrow('Plugin state is invalid');expect(await readFile(file,'utf8')).toBe(bad);
  });

  it('reads publisher notes for all four active resource kinds without executing, installing or marking anything seen', async () => {
    const root = await temporaryDirectory(), run = vi.fn(async () => { throw new Error('Passive read spawned a process'); });
    const {project,data,service} = await setup(root,{run});
    const fields = {extensions:['src/**/*.js'],skills:['skills'],prompts:['prompts/*.md'],themes:['themes/*.json']};
    for(const kind of Object.keys(fields) as Array<keyof typeof fields>) {
      const source = path.join(root,'notes-'+kind);await fixturePackage(source,'2.0.0');
      const manifest = JSON.parse(await readFile(path.join(source,'package.json'),'utf8'));
      manifest.aiHarness = {extensions:[],skills:[],prompts:[],themes:[],[kind]:fields[kind]};
      await writeFile(path.join(source,'package.json'),JSON.stringify(manifest));
      await writeFile(path.join(source,'src/tool.js'),'throw new Error("Release notes imported executable code");');
      await writeFile(path.join(source,'CHANGELOG.md'),'## [3.0.0]\nFUTURE\n## [2.0.0]\nPUBLISHER_NOTE <script>inert()</script>\n## [1.0.0]\nOLD');
      await service.install({cwd:project,scope:'global',source});
    }
    const state=await readFile(path.join(data,'plugins.json')), files=await readdir(data);
    const all=await service.getReleaseNotes({cwd:project});expect(all.packages).toHaveLength(4);
    expect(all.packages.every(pkg=>pkg.state==='available'&&pkg.entries.length===2)).toBe(true);
    const afterVersions=Object.fromEntries(all.packages.map(pkg=>[pkg.key,'1.0.0']));
    const delta=await service.getReleaseNotes({cwd:project,afterVersions});
    expect(delta.packages.every(pkg=>pkg.entries.length===1&&pkg.entries[0]!.version==='2.0.0')).toBe(true);
    expect(JSON.stringify(delta)).not.toContain('FUTURE');expect(JSON.stringify(delta)).toContain('<script>');
    expect(JSON.stringify(await service.getCatalog({cwd:project}))).not.toContain('PUBLISHER_NOTE');
    expect(await readFile(path.join(data,'plugins.json'))).toEqual(state);expect(await readdir(data)).toEqual(files);expect(run).not.toHaveBeenCalled();
    const again=await service.getReleaseNotes({cwd:project,afterVersions});expect(again).toEqual(delta);
  });

  it('handles optional/missing/disabled/local custom notes and refuses unsafe paths, links, bounds and UTF-8', async () => {
    const root=await temporaryDirectory(),source=path.join(root,'notes-source'),outside=path.join(root,'outside');
    await fixturePackage(source,'2.0.0');await mkdir(outside);await writeFile(path.join(outside,'leak.md'),'## 2.0.0\nDO_NOT_LEAK');
    const {project,service}=await setup(root);await service.install({cwd:project,scope:'global',source});
    const manifest=JSON.parse(await readFile(path.join(source,'package.json'),'utf8'));
    const read=async(value?:unknown)=>{if(value===undefined)delete manifest.aiHarness.changelogPath;else manifest.aiHarness.changelogPath=value;
      await writeFile(path.join(source,'package.json'),JSON.stringify(manifest));return(await service.getReleaseNotes({cwd:project})).packages[0]!;};
    expect((await read()).state).toBe('missing');expect((await read('')).state).toBe('disabled');
    await mkdir(path.join(source,'docs'));await writeFile(path.join(source,'docs/NOTES.md'),'## 2.0.0\nPublisher custom notes');
    expect(await read('./docs/NOTES.md')).toMatchObject({state:'available',entries:[{version:'2.0.0'}]});
    await symlink(outside,path.join(source,'linked-dir'));await symlink(path.join(outside,'leak.md'),path.join(source,'linked.md'));
    await link(path.join(outside,'leak.md'),path.join(source,'hard.md'));
    await writeFile(path.join(source,'big.md'),'x'.repeat(256*1024+1));await writeFile(path.join(source,'bad.md'),Buffer.from([0xc3,0x28]));
    for(const file of ['../outside/leak.md',path.join(outside,'leak.md'),'https://invalid.example/notes','C:\\outside.md','linked-dir/leak.md','linked.md','hard.md','big.md','bad.md']) {
      expect(await read(file)).toMatchObject({state:'unavailable',entries:[]});
    }
    await writeFile(path.join(source,'CHANGELOG.md'),'## 2.0.0\nDefault notes');
    expect((await read(17)).state).toBe('available'); // Ill-typed metadata keeps the existing convention fallback.
    const all=await service.getReleaseNotes({cwd:project});
    expect((await service.getReleaseNotes({cwd:project,afterVersions:{[all.packages[0]!.key]:'bad-version'}})).packages[0]).toMatchObject({state:'unsupported-version',entries:[]});
    expect(JSON.stringify(all)).not.toContain('DO_NOT_LEAK');
  });

  it('uses native project masking and current filters for notes, and drops bytes after trust is revoked', async () => {
    const root=await temporaryDirectory(),source=path.join(root,'notes-scope');await fixturePackage(source,'2.0.0');await writeFile(path.join(source,'CHANGELOG.md'),'## 2.0.0\nSCOPED_NOTE');
    const {project,service,trust}=await setup(root);await trust.trust(project);
    await service.install({cwd:project,scope:'global',source});const installed=await service.install({cwd:project,scope:'project',source});
    const selected=installed.packages.find(pkg=>pkg.scope==='project')!;
    expect((await service.getReleaseNotes({cwd:project})).packages.map(pkg=>pkg.scope)).toEqual(['project']);
    await service.configure({cwd:project,scope:'project',key:selected.key,resourceFilters:{extensions:[],skills:[],prompts:[],themes:[]}});
    expect((await service.getReleaseNotes({cwd:project})).packages).toEqual([]); // Empty project masks global; no notes fallback.
    await service.setEnabled({cwd:project,scope:'project',key:selected.key,enabled:false});
    expect((await service.getReleaseNotes({cwd:project})).packages.map(pkg=>pkg.scope)).toEqual(['global']);
    await service.setEnabled({cwd:project,scope:'project',key:selected.key,enabled:true});
    await service.configure({cwd:project,scope:'project',key:selected.key,resourceFilters:{}});
    const trusted=vi.spyOn(trust,'isTrusted').mockResolvedValueOnce(true).mockResolvedValue(false);
    expect((await service.getReleaseNotes({cwd:project})).packages).toEqual([]);trusted.mockRestore();
  });

  it('bounds candidate and aggregate note work, reports truncation and continues after a package cannot fit', async () => {
    const root=await temporaryDirectory(), {project,data,service}=await setup(root), sources:string[]=[];
    for(let index=0;index<101;index++) {
      const source=path.join(root,'bounded-notes-'+index);sources.push(source);await mkdir(source);
      await writeFile(path.join(source,'package.json'),JSON.stringify({name:'synthetic-notes-'+index,version:'2.0.0',aiHarness:{prompts:['prompt.md']}}));
      await writeFile(path.join(source,'prompt.md'),'# Synthetic prompt');
      await writeFile(path.join(source,'CHANGELOG.md'),'## 2.0.0\n'+(index>=1&&index<=10?'x'.repeat(230_000):'small'));
    }
    const settings=await loadAgentSettings({cwd:project,agentDir:data,agentDirTrusted:true,projectTrusted:false});
    await service.install({cwd:project,scope:'global',source:sources[0]!});
    await service.resolveRuntimePackages(settings,{temporarySources:sources.slice(1)});
    const notes=await service.getReleaseNotes({cwd:project});expect(notes.truncated).toBe(true);expect(notes.packages).toHaveLength(100);
    expect(notes.packages.slice(0,9).every(pkg=>pkg.state==='available')).toBe(true);
    expect(notes.packages[9]).toMatchObject({state:'unavailable',entries:[]});expect(notes.packages[10]!.state).toBe('available');
    expect(notes.packages.reduce((bytes,pkg)=>bytes+Buffer.byteLength(JSON.stringify(pkg.entries)),0)).toBeLessThan(2*1024*1024);
  });

  it('reads configured and temporary local notes without materializing from a passive read', async () => {
    const root=await temporaryDirectory(),source=path.join(root,'notes-configured');await fixturePackage(source,'2.0.0');await writeFile(path.join(source,'CHANGELOG.md'),'## 2.0.0\nDECLARED_NOTE');
    const {project,data,service}=await setup(root);await writeFile(path.join(data,'settings.json'),JSON.stringify({packages:[source]}));
    const settings=await loadAgentSettings({cwd:project,agentDir:data,agentDirTrusted:true,projectTrusted:false});
    await service.resolveRuntimePackages(settings,{temporarySources:[source]});
    const before=await readdir(data), notes=await service.getReleaseNotes({cwd:project});
    expect(notes.packages).toHaveLength(1);expect(notes.packages[0]).toMatchObject({configurationSource:'<temporary>',state:'available'});
    expect(notes.packages[0]!.key).toContain(':temporary:');expect(await readdir(data)).toEqual(before);
  });
  it('checks only requested package scopes even without an individual key', async () => {
    const root = await temporaryDirectory();
    const source = path.join(root, 'source-plugin');
    await fixturePackage(source);
    const runner = { run: vi.fn(async () => { throw new Error('No process expected.'); }) };
    const { project, data, trust, service } = await setup(root, runner);
    await service.install({ cwd: project, scope: 'global', source });
    await trust.trust(project);
    const catalog = await service.install({ cwd: project, scope: 'project', source });
    const originalState = await readFile(path.join(data, 'plugins.json'), 'utf8');
    for (const scope of ['global', 'project'] as const) {
      const result = await service.checkUpdates({ cwd: project, scope });
      expect(result.map(item => item.scope)).toEqual([scope]);
      const other = catalog.packages.find(item => item.scope !== scope)!;
      await expect(service.checkUpdates({ cwd: project, scope, key: other.key })).rejects.toMatchObject({
        code: 'PLUGIN_NOT_FOUND',
      });
    }
    expect(await service.checkUpdates({ cwd: project })).toHaveLength(2);
    await trust.refuse(project);
    // Administration still exposes the safe metadata-only local-source outcome.
    expect(await service.checkUpdates({ cwd: project, scope: 'project' })).toMatchObject([
      { scope: 'project', state: 'unsupported' },
    ]);
    expect(await readFile(path.join(data, 'plugins.json'), 'utf8')).toBe(originalState);
    expect(runner.run).not.toHaveBeenCalled();
  });

  it('discovers conventional resources after malformed package metadata without relaxing filesystem safety', async () => {
    const root = await temporaryDirectory(), invalid = path.join(root,'invalid'), valid = path.join(root,'valid');
    await fixturePackage(invalid);await fixturePackage(valid);
    const { project, service } = await setup(root);
    const installed = await service.install({cwd:project,scope:'global',source:invalid});
    await service.install({cwd:project,scope:'global',source:valid});
    await mkdir(path.join(invalid,'extensions'));
    const conventional = path.join(invalid,'extensions','default.mjs');
    await writeFile(conventional,'export default()=>{};');
    await writeFile(path.join(invalid,'package.json'),'{PRIVATE_INVALID_MANIFEST');
    const surviving = [path.join(valid,'src/tool.js')];
    expect(await service.getEnabledExtensionFiles({cwd:project})).toEqual([conventional,...surviving]);
    expect(await service.getEnabledExtensionFiles({cwd:project},{rejectInvalid:true})).toEqual([conventional,...surviving]);
    const fallback = await service.getCatalog({cwd:project,refresh:true});
    expect(fallback.packages.find(pkg=>pkg.source===invalid)?.diagnostics).toContainEqual(expect.objectContaining({code:'PLUGIN_MANIFEST_FALLBACK',severity:'warning'}));
    expect(JSON.stringify(fallback)).not.toContain('PRIVATE_INVALID_MANIFEST');
    await writeFile(path.join(invalid,'package.json'),JSON.stringify({aiHarness:{extensions:42,themes:['themes/*.json']}}));
    expect((await service.getEnabledResourceLocations('theme',{cwd:project})).filter(resource=>resource.source===invalid)).toHaveLength(1);
    await rm(path.join(invalid,'package.json'));
    await symlink(path.join(valid,'package.json'),path.join(invalid,'package.json'));
    await expect(service.getEnabledExtensionFiles({cwd:project},{rejectInvalid:true})).rejects.toMatchObject({code:'PLUGIN_RESOURCE_DISCOVERY_FAILED'});
    await service.setEnabled({cwd:project,scope:'global',key:installed.packages[0]!.key,enabled:false});
    expect(await service.getEnabledExtensionFiles({cwd:project},{rejectInvalid:true})).toEqual(surviving);
  });

  it('activates executable JavaScript/TypeScript formats without counting declarations as extensions', async () => {
    const root = await temporaryDirectory(); const source = path.join(root, 'typed-package');
    await mkdir(path.join(source, 'src'), { recursive: true });
    await writeFile(path.join(source, 'package.json'), JSON.stringify({ name: '@fixture/typed', version: '1.0.0', aiHarness: { extensions: ['src/*'] } }));
    const suffixes = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'tsx'];
    for (const suffix of [...suffixes, 'd.ts', 'd.mts', 'd.cts']) await writeFile(path.join(source, `src/entry.${suffix}`), 'export default () => {};');
    const { project, service } = await setup(root);
    const installed = await service.install({ cwd: project, scope: 'global', source });
    expect(installed.packages[0]?.counts.extensions).toBe(suffixes.length);
    expect((await service.getEnabledExtensionFiles({ cwd: project })).sort()).toEqual(suffixes.map(suffix => path.join(source, `src/entry.${suffix}`)).sort());
    await service.configure({ cwd: project, scope: 'global', key: installed.packages[0]!.key, resourceFilters: { extensions: ['+src/entry.ts'] } });
    expect(await service.getEnabledExtensionFiles({ cwd: project })).toEqual([path.join(source, 'src/entry.ts')]);
    await expect(service.install({ cwd: project, scope: 'global', source: path.join(source, 'src/entry.d.ts') })).rejects.toThrow();
  });

  it('inventories package resources without contents or symlink traversal and gates project changes on trust', async () => {
    const root = await temporaryDirectory();
    const source = path.join(root, 'source-plugin');
    const outside = path.join(root, 'outside');
    await fixturePackage(source);
    const localBytes = await Promise.all(['package.json', 'src/tool.js'].map(file => readFile(path.join(source, file))));
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(outside, 'leak.js'), 'credential=do-not-expose');
    await symlink(outside, path.join(source, 'extensions-link'));
    const { project, trust, service } = await setup(root);

    const global = await service.install({ cwd: project, scope: 'global', source });
    const globalPackage = global.packages[0]!;
    expect(globalPackage).toMatchObject({
      scope: 'global', enabled: true, trusted: true, status: 'active', version: '1.0.0',
      counts: { extensions: 1, skills: 1, prompts: 1, themes: 1 },
      restartRequired: true,
    });
    expect(JSON.stringify(global)).not.toContain('Secret instructions');
    expect(JSON.stringify(global)).not.toContain('do-not-expose');
    await expect(service.install({ cwd: project, scope: 'project', source })).rejects.toMatchObject({
      code: 'PROJECT_TRUST_REQUIRED',
    });

    await trust.trust(project);
    const projectCatalog = await service.install({ cwd: project, scope: 'project', source });
    const projectPackage = projectCatalog.packages.find(item => item.scope === 'project')!;
    expect(projectPackage.trusted).toBe(true);
    const roots = await service.getEnabledSkillRoots({ cwd: project, projectId: projectCatalog.projectId });
    expect(roots).toHaveLength(1);
    expect(roots[0]?.scope).toBe('project');
    expect(roots.every(item => item.directory.endsWith(path.join('skills', 'review')))).toBe(true);

    const configured = await service.configure({
      cwd: project,
      projectId: projectCatalog.projectId,
      scope: 'project',
      key: projectPackage.key,
      resourceFilters: { extensions: [], skills: ['+skills/review'], prompts: ['!prompts/review.md'] },
    });
    expect(configured.packages.find(item => item.key === projectPackage.key)).toMatchObject({
      counts: { extensions: 0, skills: 1, prompts: 0, themes: 1 },
      resourceFilters: { extensions: [], skills: ['+skills/review'], prompts: ['!prompts/review.md'] },
    });
    expect(await service.getEnabledResourceLocations('extension', {
      cwd: project, projectId: projectCatalog.projectId,
    })).toHaveLength(0);

    const disabled = await service.setEnabled({
      cwd: project, projectId: projectCatalog.projectId, scope: 'project', key: projectPackage.key, enabled: false,
    });
    expect(disabled.packages.find(item => item.key === projectPackage.key)).toMatchObject({ enabled: false, status: 'disabled' });
    expect((await service.getEnabledResourceLocations('extension', { cwd: project }))[0]?.scope).toBe('global');
    const enabled = await service.setEnabled({
      cwd: project, projectId: projectCatalog.projectId, scope: 'project', key: projectPackage.key, enabled: true,
    });
    expect(enabled.packages.find(item => item.key === projectPackage.key)?.status).toBe('active');
    const removed = await service.remove({
      cwd: project, projectId: projectCatalog.projectId, scope: 'project', key: projectPackage.key,
    });
    expect(removed.packages).toHaveLength(1);

    const persisted = JSON.parse(await readFile(path.join(root, 'data', 'plugins.json'), 'utf8')) as { packages: unknown[] };
    expect(persisted.packages).toHaveLength(1);
    expect(await Promise.all(['package.json', 'src/tool.js'].map(file => readFile(path.join(source, file))))).toEqual(localBytes);
    expect((await service.remove({cwd: project, scope: 'global', key: globalPackage.key})).packages).toHaveLength(0);
    expect(await Promise.all(['package.json', 'src/tool.js'].map(file => readFile(path.join(source, file))))).toEqual(localBytes);
  });

  it('applies group activation in one write and reports untrusted entries independently', async () => {
    const root = await temporaryDirectory();
    const source = path.join(root, 'batch-plugin');
    await fixturePackage(source);
    const { project, trust, service, workspaces } = await setup(root);

    const globalCatalog = await service.install({ cwd: project, scope: 'global', source });
    await trust.trust(project);
    const installed = await service.install({ cwd: project, scope: 'project', source });
    const globalPackage = globalCatalog.packages[0]!;
    const projectPackage = installed.packages.find(pkg => pkg.scope === 'project')!;
    const globalFilters = { extensions: ['src/**/*.js'], skills: ['skills/review'], prompts: [], themes: ['themes/night.json'] };
    const projectFilters = { extensions: ['src/tool.js'], skills: [], prompts: ['prompts/review.md'], themes: [] };
    for (const [pkg, resourceFilters] of [[globalPackage, globalFilters], [projectPackage, projectFilters]] as const) {
      await service.configure({ cwd: project, key: pkg.key, scope: pkg.scope, resourceFilters });
    }
    const expectFilters = (catalog: typeof installed) => {
      expect(catalog.packages.find(pkg => pkg.key === globalPackage.key)?.resourceFilters).toEqual(globalFilters);
      expect(catalog.packages.find(pkg => pkg.key === projectPackage.key)?.resourceFilters).toEqual(projectFilters);
    };

    const changes = [
      { key: globalPackage.key, scope: 'global' as const, enabled: false },
      { key: projectPackage.key, scope: 'project' as const, enabled: false },
    ];
    const persist = vi.spyOn(service as unknown as { persist(): Promise<void> }, 'persist');
    const saved = await readFile(path.join(root, 'data/plugins.json'));
    persist.mockRejectedValueOnce(new Error('simulated batch persistence failure'));
    await expect(service.setEnabledBatch({ cwd: project, projectId: installed.projectId, changes }))
      .rejects.toThrow('simulated batch persistence failure');
    const rolledBack = await service.getCatalog({ cwd: project, projectId: installed.projectId, refresh: true });
    expect(rolledBack.packages.filter(pkg => [globalPackage.key, projectPackage.key].includes(pkg.key)))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ key: globalPackage.key, enabled: true }),
        expect.objectContaining({ key: projectPackage.key, enabled: true }),
      ]));

    expectFilters(rolledBack);
    expect(await readFile(path.join(root, 'data/plugins.json'))).toEqual(saved);
    persist.mockClear();
    const disabled = await service.setEnabledBatch({
      cwd: project,
      projectId: installed.projectId,
      changes,
    });
    expect(disabled.outcomes).toEqual([
      expect.objectContaining({ key: globalPackage.key, state: 'changed' }),
      expect.objectContaining({ key: projectPackage.key, state: 'changed' }),
    ]);
    expect(disabled.reloadRequired).toBe(true);
    expect(disabled.catalog.packages.find(pkg => pkg.key === globalPackage.key)).toMatchObject({
      enabled: false,
      resourceFilters: { prompts: [] },
    });
    expect(persist).toHaveBeenCalledTimes(1);
    expectFilters(disabled.catalog);

    await service.setEnabled({
      cwd: project,
      projectId: installed.projectId,
      key: projectPackage.key,
      scope: 'project',
      enabled: true,
    });
    persist.mockClear();
    await trust.untrust(project);
    const cleanup = await service.setEnabledBatch({
      cwd: project,
      projectId: installed.projectId,
      changes: [{ key: projectPackage.key, scope: 'project', enabled: false }],
    });
    expect(cleanup.outcomes).toEqual([expect.objectContaining({ state: 'changed' })]);
    expect(cleanup.reloadRequired).toBe(true);
    expectFilters(cleanup.catalog);
    expect(persist).toHaveBeenCalledTimes(1);

    persist.mockClear();
    const missingKey = `global:global:${'f'.repeat(20)}`;
    const partial = await service.setEnabledBatch({
      cwd: project,
      projectId: installed.projectId,
      changes: [
        { key: globalPackage.key, scope: 'global', enabled: true },
        { key: projectPackage.key, scope: 'project', enabled: true },
        { key: missingKey, scope: 'global', enabled: true },
      ],
    });
    expect(partial.outcomes).toEqual([
      expect.objectContaining({ key: globalPackage.key, state: 'changed' }),
      expect.objectContaining({ key: projectPackage.key, state: 'failed', code: 'PROJECT_TRUST_REQUIRED' }),
      expect.objectContaining({ key: missingKey, state: 'failed', code: 'PLUGIN_NOT_FOUND' }),
    ]);
    expect(partial.reloadRequired).toBe(true);
    expect(partial.catalog.packages.find(pkg => pkg.key === globalPackage.key)).toMatchObject({
      enabled: true,
      resourceFilters: { prompts: [] },
    });
    expect(partial.catalog.packages.find(pkg => pkg.key === projectPackage.key)?.enabled).toBe(false);
    expectFilters(partial.catalog);
    expect(persist).toHaveBeenCalledTimes(1);
    await trust.trust(project);persist.mockClear();
    const restored = await service.setEnabledBatch({ cwd: project, changes: [
      { key: globalPackage.key, scope: 'global', enabled: true },
      { key: projectPackage.key, scope: 'project', enabled: true },
    ] });
    expect(restored.outcomes.map(outcome => outcome.state)).toEqual(['unchanged', 'changed']);
    expect(persist).toHaveBeenCalledTimes(1);expectFilters(restored.catalog);
    for (const pkg of [globalPackage, projectPackage]) {
      await service.setEnabled({ cwd: project, key: pkg.key, scope: pkg.scope, enabled: false });
      expectFilters(await service.setEnabled({ cwd: project, key: pkg.key, scope: pkg.scope, enabled: true }));
    }
    const reloaded = new PluginService(workspaces, trust, path.join(root, 'data/plugins.json'), path.join(root, 'data'));
    await reloaded.load();expectFilters(await reloaded.getCatalog({ cwd: project }));
    await service.configure({ cwd: project, key: projectPackage.key, scope: 'project', resourceFilters: { ...projectFilters, extensions: [] } });
    const unmasked = await service.setEnabledBatch({ cwd: project, changes: [{ key: projectPackage.key, scope: 'project', enabled: false }] });
    expect(unmasked.reloadRequired).toBe(true); // Empty project extensions can expose executable global code.
    const masked = await service.setEnabledBatch({ cwd: project, changes: [{ key: projectPackage.key, scope: 'project', enabled: true }] });
    expect(masked.reloadRequired).toBe(true); // The same empty package can withdraw that code again.
    await expect(service.setEnabledBatch({ cwd: project, changes: [] }))
      .rejects.toMatchObject({ code: 'INVALID_PLUGIN_BATCH' });
  });

  it('rejects linked local roots, manifests, and persisted state', async () => {
    const root = await temporaryDirectory();
    const realSource = path.join(root, 'real-source');
    const linkedSource = path.join(root, 'linked-source');
    await fixturePackage(realSource);
    await symlink(realSource, linkedSource);
    const { project, data, service } = await setup(root);

    await expect(service.install({ cwd: project, scope: 'global', source: linkedSource }))
      .rejects.toMatchObject({ code: 'PLUGIN_SYMLINK_REJECTED' });

    const linkedManifestSource = path.join(root, 'linked-manifest-source');
    const outsideManifest = path.join(root, 'outside-package.json');
    await fixturePackage(linkedManifestSource);
    await writeFile(outsideManifest, JSON.stringify({ name: 'outside' }));
    await rm(path.join(linkedManifestSource, 'package.json'));
    await symlink(outsideManifest, path.join(linkedManifestSource, 'package.json'));
    await expect(service.install({ cwd: project, scope: 'global', source: linkedManifestSource }))
      .rejects.toThrow(/bounded regular file/i);

    const outsideState = path.join(root, 'outside-state.json');
    await writeFile(outsideState, '{"version":1,"generation":0,"packages":[]}');
    const stateFile = path.join(data, 'plugins.json');
    await symlink(outsideState, stateFile);
    await expect(service.getCatalog({ cwd: project })).rejects.toThrow(/regular file|symbolic link/i);
    await rm(stateFile);
    await writeFile(stateFile, '{not-json');
    await expect(service.getCatalog({ cwd: project })).rejects.toBeInstanceOf(SyntaxError);
  });

  it('hides untrusted project resources while retaining actionable metadata', async () => {
    const root = await temporaryDirectory();
    const source = path.join(root, 'source-plugin');
    await fixturePackage(source);
    const first = await setup(root);
    await first.trust.trust(first.project);
    const installed = await first.service.install({ cwd: first.project, scope: 'project', source });
    await first.trust.untrust(first.project);

    const catalog = await first.service.getCatalog({ cwd: first.project, projectId: installed.projectId, refresh: true });
    expect(catalog.projectResourcesLoaded).toBe(false);
    expect(catalog.packages[0]).toMatchObject({ trusted: false, status: 'installed', counts: EMPTY_COUNTS_FOR_TEST });
    expect(catalog.packages[0]?.diagnostics[0]?.code).toBe('PROJECT_TRUST_REQUIRED');
    expect(await first.service.getEnabledSkillRoots({ cwd: first.project })).toEqual([]);
  });

  it('serializes state across service instances and observes external mutations without losing packages', async () => {
    const root = await temporaryDirectory();
    const firstSource = path.join(root, 'first-plugin');
    const secondSource = path.join(root, 'second-plugin');
    await fixturePackage(firstSource);
    await fixturePackage(secondSource);
    await writeFile(path.join(secondSource, 'package.json'), JSON.stringify({
      name: '@demo/second',
      version: '1.0.0',
      other: { extensions: ['src/**/*.js'], prompts: [] },
      aiHarness: { extensions: [], prompts: ['prompts/*.md'] },
    }));
    const first = await setup(root);
    const second = await setup(root);

    await Promise.all([
      first.service.install({ cwd: first.project, scope: 'global', source: '../first-plugin' }),
      second.service.install({ cwd: second.project, scope: 'global', source: '../second-plugin' }),
    ]);

    const refreshed = await first.service.getCatalog({ cwd: first.project });
    expect(refreshed.packages.map(pkg => pkg.packageName).sort()).toEqual(['@demo/plugin', '@demo/second']);
    expect(refreshed.packages.find(pkg => pkg.packageName === '@demo/second')?.counts).toMatchObject({
      extensions: 0,
      prompts: 1,
    });
    const state = JSON.parse(await readFile(path.join(root, 'data', 'plugins.json'), 'utf8')) as { packages: unknown[] };
    expect(state.packages).toHaveLength(2);
    await expect(readFile(path.join(root, 'data', 'plugins.json.lock'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('restores missing saved packages explicitly with offline, disabled/trust gates, rollback and isolated retry', async () => {
    const root = await temporaryDirectory();let version = 0;
    const run = vi.fn<PluginCommandRunner['run']>(async (command,args) => {
      expect(command).toBe('npm');expect(args[0]).toBe('install');expect(args).toContain('--legacy-peer-deps');
      await fixturePackage(path.join(args[args.indexOf('--prefix')+1]!,'node_modules/@demo/plugin'),`${++version}.0.0`);
      return {stdout:'',stderr:''};
    });
    const {project,data,trust,service,workspaces} = await setup(root,{run});await trust.trust(project);
    const global = (await service.install({cwd:project,scope:'global',source:'npm:@demo/plugin'})).packages[0]!;
    const both = await service.install({cwd:project,scope:'project',source:'npm:@demo/plugin'});
    const local = both.packages.find(pkg=>pkg.scope==='project')!;
    await service.configure({cwd:project,key:global.key,scope:'global',resourceFilters:{extensions:[]}});
    await service.setEnabled({cwd:project,key:local.key,scope:'project',enabled:false});
    for (const pkg of both.packages) await rm(path.join(data,pkg.installedPath!),{recursive:true});
    const saved = await readFile(path.join(data,'plugins.json'));
    expect((await service.getCatalog({cwd:project,refresh:true})).packages.find(pkg=>pkg.key===global.key)?.status).toBe('missing');
    expect(run).toHaveBeenCalledTimes(2); // Passive reads never repair or fetch.
    const offlineInput = {cwd:project,offline:true};
    const offlinePending = service.restoreMissingPackages(offlineInput);offlineInput.offline = false;
    const offline = await offlinePending;
    expect(offline.failures).toEqual([{key:global.key,reason:'offline'}]);expect(run).toHaveBeenCalledTimes(2);
    expect(await readFile(path.join(data,'plugins.json'))).toEqual(saved);
    const persist = vi.spyOn(service as unknown as {persist():Promise<void>},'persist');
    persist.mockRejectedValueOnce(new Error('PRIVATE_PERSIST_FAILURE'));
    const failed = await service.restoreMissingPackages({cwd:project});
    expect(failed.failures).toEqual([{key:global.key,reason:'install-failed'}]);
    expect(JSON.stringify(failed)).not.toContain('PRIVATE_PERSIST_FAILURE');
    expect(await readFile(path.join(data,'plugins.json'))).toEqual(saved);
    await expect(readFile(path.join(data,global.installedPath!,'node_modules/@demo/plugin/package.json'))).rejects.toMatchObject({code:'ENOENT'});
    const recovered = await service.restoreMissingPackages({cwd:project});expect(recovered.failures).toEqual([]);
    expect(recovered.catalog.packages.find(pkg=>pkg.key===global.key)).toMatchObject({key:global.key,version:'4.0.0',enabled:true,resourceFilters:{extensions:[]}});
    expect(recovered.catalog.packages.find(pkg=>pkg.key===local.key)?.enabled).toBe(false);
    const calls = run.mock.calls.length;
    await service.setEnabled({cwd:project,key:local.key,scope:'project',enabled:true});await trust.refuse(project);
    expect((await service.restoreMissingPackages({cwd:project})).failures).toEqual([]);expect(run).toHaveBeenCalledTimes(calls);
    await trust.trust(project);await rm(path.join(data,global.installedPath!),{recursive:true});
    run.mockRejectedValueOnce(new Error('PRIVATE_TRANSPORT_FAILURE'));
    const partial = await service.restoreMissingPackages({cwd:project});
    expect(partial.failures).toHaveLength(1);expect(partial.catalog.packages.filter(pkg=>pkg.status==='missing')).toHaveLength(1);
    expect(JSON.stringify(partial)).not.toContain('PRIVATE_TRANSPORT_FAILURE');
    expect((await service.restoreMissingPackages({cwd:project})).failures).toEqual([]);
    expect((await service.getCatalog({cwd:project,refresh:true})).packages.some(pkg=>pkg.status==='missing')).toBe(false);
    const settledCalls = run.mock.calls.length;
    expect((await service.restoreMissingPackages({cwd:project,offline:true})).failures).toEqual([]);expect(run).toHaveBeenCalledTimes(settledCalls);
    expect((await readdir(path.join(data,'plugins'))).filter(name=>/staging|backup/.test(name))).toEqual([]);
    await rm(path.join(data,global.installedPath!),{recursive:true});
    const peer = new PluginService(workspaces,trust,path.join(data,'plugins.json'),data,{run});await peer.load();
    const concurrent = await Promise.all([service.restoreMissingPackages({cwd:project}),peer.restoreMissingPackages({cwd:project})]);
    expect(concurrent.every(result=>result.failures.length===0)).toBe(true);expect(run).toHaveBeenCalledTimes(settledCalls+1);
    await rm(path.join(data,global.installedPath!),{recursive:true});
    const aborted = new AbortController();aborted.abort();
    await expect(service.restoreMissingPackages({cwd:project},aborted.signal)).rejects.toMatchObject({code:'PLUGIN_OPERATION_ABORTED'});
    expect(run).toHaveBeenCalledTimes(settledCalls+1);
    const localSource = path.join(root,'missing-local');await fixturePackage(localSource);
    const withLocal = await service.install({cwd:project,scope:'global',source:localSource});
    const localKey = withLocal.packages.find(pkg=>pkg.sourceType==='path')!.key;
    await rm(localSource,{recursive:true});
    const localMissing = await service.restoreMissingPackages({cwd:project,offline:true});
    expect(localMissing.catalog.packages.find(pkg=>pkg.key===localKey)?.status).toBe('missing');
    expect(localMissing.failures).toContainEqual({key:localKey,reason:'local-source-missing'});expect(run).toHaveBeenCalledTimes(settledCalls+1);
  });

  it('selects the enabled trusted project installation by identity without mixing global resources', async () => {
    const root = await temporaryDirectory();
    const run = vi.fn<PluginCommandRunner['run']>(async (_command, args) => {
      const version = args.at(-1)!.endsWith('@2.0.0') ? '2.0.0' : '1.0.0';
      const prefix = args[args.indexOf('--prefix') + 1]!;
      const destination = path.join(prefix, 'node_modules', '@demo/plugin');
      await fixturePackage(destination, version);
      await writeFile(path.join(destination, 'src', 'tool.js'), `export default api => api.registerCommand('scope-proof', {description:'Selected package', handler:()=>${JSON.stringify(version)}});`);
      return { stdout: '', stderr: '' };
    });
    const { project, data, trust, service } = await setup(root, { run });
    await trust.trust(project);
    const global = (await service.install({ cwd: project, scope: 'global', source: 'npm:@demo/plugin@1.0.0' })).packages[0]!;
    const installed = await service.install({ cwd: project, scope: 'project', source: 'npm:@demo/plugin@2.0.0' });
    const local = installed.packages.find(pkg => pkg.scope === 'project')!;
    const before = await readFile(path.join(data, 'plugins.json'), 'utf8');
    for (const kind of ['extension', 'skill', 'prompt', 'theme'] as const) {
      const resources = await service.getEnabledResourceLocations(kind, { cwd: project });
      expect(resources).toHaveLength(1);
      expect(resources[0]).toMatchObject({ scope: 'project', source: local.source });
    }
    const registry = new ExtensionRegistry();
    const loader = new ExtensionModuleLoader(registry, { cwd: project, includeGlobalLocation: false, includeProjectLocation: false, includeEnvironmentPaths: false,
      isProjectTrusted: () => trust.isTrusted(project), paths: () => service.getEnabledExtensionFiles({ cwd: project }) });
    expect((await loader.loadAll()).committed).toBe(true);
    expect(await registry.getCommand('scope-proof')?.handler('', {} as ExtensionRuntimeContext)).toBe('2.0.0');
    await service.configure({ cwd: project, scope: 'project', key: local.key, resourceFilters: { prompts: [] } });
    expect(await service.resolvePrompt('review', { cwd: project })).toBeUndefined();
    await service.setEnabled({ cwd: project, scope: 'project', key: local.key, enabled: false });
    expect((await service.getEnabledResourceLocations('prompt', { cwd: project }))[0]).toMatchObject({ scope: 'global', source: global.source });
    expect((await loader.reload()).committed).toBe(true);
    expect(await registry.getCommand('scope-proof')?.handler('', {} as ExtensionRuntimeContext)).toBe('1.0.0');
    await registry.unloadAll();
    await service.setEnabled({ cwd: project, scope: 'project', key: local.key, enabled: true });
    await trust.refuse(project);
    expect((await service.getEnabledResourceLocations('extension', { cwd: project }))[0]).toMatchObject({ scope: 'global' });
    await trust.trust(project);
    expect(await service.getEnabledResourceLocations('prompt', { cwd: project })).toEqual([]);
    expect(JSON.parse(before).packages).toHaveLength(2);
    expect((await service.getCatalog({ cwd: project })).packages).toHaveLength(2);
    expect(run).toHaveBeenCalledTimes(2);
    const settings = await loadAgentSettings({ cwd: project, agentDir: data, projectTrusted: true });
    expect(await service.resolveRuntimePackages(settings, { temporarySources: ['npm:@demo/plugin@3.0.0'] })).toEqual([]);
    const coLoaded = await service.getEnabledResourceLocations('extension', { cwd: project });
    expect(coLoaded.map(resource=>resource.source)).toEqual(['npm:@demo/plugin@3.0.0', 'npm:@demo/plugin@2.0.0']);
    expect(coLoaded[0]?.path).toContain(path.join('tmp', 'extensions'));
    expect((await service.getEnabledExtensionFiles({ cwd: project }))).toEqual(coLoaded.map(resource=>resource.path));
    expect((await service.getCatalog({ cwd: project })).packages).toHaveLength(3);
    await service.resolveRuntimePackages(settings, { offline: true });
    expect((await service.getEnabledResourceLocations('extension', { cwd: project })).map(resource=>resource.source)).toEqual([local.source]);
    await rm(path.join(data,local.installedPath!),{recursive:true});
    expect(await service.resolveRuntimePackages(settings,{offline:true})).toContainEqual({source:local.source,reason:'offline'});
    expect(await service.getEnabledExtensionFiles({cwd:project},{rejectInvalid:true})).toEqual([]);
    expect((await service.getCatalog({cwd:project})).packages.find(pkg=>pkg.key===global.key)?.enabled).toBe(true);
  });

  it('consumes configured declarations with scoped filter deltas, passive inventory and withdrawal without permanent registration', async () => {
    const root=await temporaryDirectory();
    const run=vi.fn<PluginCommandRunner['run']>(async(command,args)=>{
      expect(command).toBe('npm');expect(args).toContain('--legacy-peer-deps');
      await fixturePackage(path.join(args[args.indexOf('--prefix')+1]!,'node_modules/@demo/plugin'));
      return {stdout:'',stderr:''};
    });
    const {project,data,trust,service,workspaces}=await setup(root,{run});await trust.trust(project);
    await writeFile(path.join(data,'settings.json'),JSON.stringify({packages:[{source:'npm:@demo/plugin',extensions:[]}]}));
    await mkdir(path.join(project,'.ai-harness'));
    await writeFile(path.join(project,'.ai-harness/settings.json'),JSON.stringify({packages:[{source:'npm:@demo/plugin',autoload:false,skills:[],prompts:[]},{source:'npm:@demo/orphan',autoload:false}]}));
    const settings=()=>loadAgentSettings({cwd:project,agentDir:data,projectTrusted:true});
    expect((await service.getCatalog({cwd:project})).packages).toEqual([]);expect(run).not.toHaveBeenCalled();
    expect(await service.resolveRuntimePackages(await settings(),{passive:true})).toMatchObject([{reason:'not-resolved'}]);expect(run).not.toHaveBeenCalled();
    expect(await service.resolveRuntimePackages(await settings(),{offline:true})).toMatchObject([{reason:'offline-missing'}]);expect(run).not.toHaveBeenCalled();
    const peer=new PluginService(workspaces,trust,path.join(data,'plugins.json'),data,{run});
    const configured=await settings();
    const concurrent=await Promise.all([service.resolveRuntimePackages(configured),peer.resolveRuntimePackages(configured)]);
    expect(concurrent).toEqual([[],[]]);expect(run).toHaveBeenCalledTimes(1);
    expect(await service.getEnabledExtensionFiles({cwd:project})).toEqual([]);
    expect(await service.getEnabledSkillRoots({cwd:project})).toEqual([]);expect(await service.resolvePrompt('review',{cwd:project})).toBeUndefined();
    expect((await service.getCatalog({cwd:project})).packages[0]).toMatchObject({configurationSource:path.join(project,'.ai-harness/settings.json'),counts:{extensions:0,skills:0,prompts:0,themes:1}});
    await expect(readFile(path.join(data,'plugins.json'))).rejects.toMatchObject({code:'ENOENT'});
    await writeFile(path.join(project,'.ai-harness/settings.json'),JSON.stringify({packages:[]}));
    expect(await service.resolveRuntimePackages(await settings(),{resolveNpmOptions:()=>{throw new Error('Cached reads must not validate npm');}})).toEqual([]);
    expect(await service.resolvePrompt('review',{cwd:project})).toMatchObject({content:'# Review'});expect(await service.getEnabledSkillRoots({cwd:project})).toHaveLength(1);
    await writeFile(path.join(project,'.ai-harness/settings.json'),JSON.stringify({packages:['npm:@demo/project-only']}));
    const staleSettings=await settings();await trust.refuse(project);
    await service.resolveRuntimePackages(staleSettings);expect(run).toHaveBeenCalledTimes(1);
    expect((await service.getCatalog({cwd:project})).packages).toHaveLength(1);
    await writeFile(path.join(data,'settings.json'),'{PRIVATE_BROKEN_DECLARATIONS');
    await expect(service.resolveRuntimePackages(await settings())).rejects.toMatchObject({code:'PLUGIN_DECLARATIONS_INVALID'});
    expect(await service.getEnabledSkillRoots({cwd:project})).toHaveLength(1);
    await writeFile(path.join(data,'settings.json'),JSON.stringify({packages:[]}));
    await service.resolveRuntimePackages(await settings());expect((await service.getCatalog({cwd:project})).packages).toEqual([]);expect(run).toHaveBeenCalledTimes(1);
    await writeFile(path.join(data,'settings.json'),JSON.stringify({packages:['npm:@demo/unavailable','npm:@demo/plugin']}));
    expect(await service.resolveRuntimePackages(await settings())).toMatchObject([{source:'npm:@demo/unavailable',reason:'install-failed'}]);
    expect((await service.getCatalog({cwd:project})).packages).toHaveLength(1);expect(run).toHaveBeenCalledTimes(2);
    await service.resolveRuntimePackages(await settings());expect(run).toHaveBeenCalledTimes(3);
  });

  it('retains temporary caches, refreshes unpinned sources, falls back on failure/offline and never refreshes exact pins', async () => {
    const root=await temporaryDirectory();let version='1.0.0';
    const run=vi.fn<PluginCommandRunner['run']>(async(_command,args)=>{
      if(args[0]==='view') return {stdout:JSON.stringify(version),stderr:''};
      const name=parsePluginSource('npm:'+args.at(-1)!).packageName!;
      await fixturePackage(path.join(args[args.indexOf('--prefix')+1]!,'node_modules',...name.split('/')),version);
      return {stdout:'',stderr:''};
    });
    const {project,data,service}=await setup(root,{run});
    const settings=await loadAgentSettings({cwd:project,agentDir:data});
    const options={temporarySources:['npm:@demo/plugin']};
    expect(await service.resolveRuntimePackages(settings,options)).toEqual([]);
    const file=(await service.getEnabledExtensionFiles({cwd:project},{onlyTemporary:true}))[0]!;
    expect(await service.getEnabledSkillRoots({cwd:project})).toHaveLength(1);
    expect(await service.getEnabledResourceLocations('theme',{cwd:project})).toHaveLength(1);
    expect(await service.resolvePrompt('review',{cwd:project})).toMatchObject({content:'# Review'});
    version='2.0.0';await service.resolveRuntimePackages(settings,options);
    expect((await service.getCatalog({cwd:project})).packages[0]).toMatchObject({version:'2.0.0',configurationSource:'<temporary>'});expect(run).toHaveBeenCalledTimes(3);
    expect(await service.resolveRuntimePackages(settings,options)).toEqual([]);
    expect(run.mock.calls.filter(([,args])=>args[0]==='install')).toHaveLength(2);expect(run).toHaveBeenCalledTimes(4);
    expect(await service.resolveRuntimePackages(settings,{...options,offline:true,resolveNpmOptions:()=>{throw new Error('No offline command validation');}})).toEqual([]);expect(run).toHaveBeenCalledTimes(4);
    const other=path.join(root,'other');await mkdir(other);
    const otherSettings=await loadAgentSettings({cwd:other,agentDir:data});
    expect(await service.resolveRuntimePackages(otherSettings,{...options,offline:true})).toEqual([]);
    expect((await service.getEnabledExtensionFiles({cwd:other}))[0]).toBe(file);expect(run).toHaveBeenCalledTimes(4);
    const cancel=new AbortController();run.mockImplementationOnce(async()=>{cancel.abort();return {stdout:JSON.stringify(version),stderr:''};});
    await expect(service.resolveRuntimePackages(settings,{...options,signal:cancel.signal})).rejects.toMatchObject({code:'PLUGIN_OPERATION_ABORTED'});
    expect((await service.getEnabledExtensionFiles({cwd:other}))[0]).toBe(file);
    run.mockRejectedValueOnce(new Error('PRIVATE_REGISTRY_ERROR'));
    expect(await service.resolveRuntimePackages(settings,options)).toMatchObject([{reason:'cached-refresh-failed'}]);
    expect((await service.getCatalog({cwd:project})).packages[0]?.version).toBe('2.0.0');expect(await readFile(file,'utf8')).toContain('export default');
    version='1.2.3';const pinned={temporarySources:['npm:@demo/plugin@1.2.3']};
    await service.resolveRuntimePackages(settings,pinned);const count=run.mock.calls.length;
    await service.resolveRuntimePackages(settings,pinned);expect(run).toHaveBeenCalledTimes(count);
    expect(await service.resolveRuntimePackages(settings,{temporarySources:['npm:@demo/absent'],offline:true})).toMatchObject([{reason:'offline-missing'}]);
    expect(await service.getEnabledExtensionFiles({cwd:project})).toEqual([]);expect(await readFile(file,'utf8')).toContain('export default');
    await expect(readFile(path.join(data,'plugins.json'))).rejects.toMatchObject({code:'ENOENT'});
  });

  it('refreshes temporary Git sources through the existing staged transport and keeps last-good bytes on failure/offline',async()=>{
    const root=await temporaryDirectory();let clones=0,fail=false;
    const run=vi.fn<PluginCommandRunner['run']>(async(command,args)=>{
      if(command==='git'&&args[0]==='clone') {if(fail)throw new Error('PRIVATE_GIT_ERROR');await fixturePackage(args.at(-1)!,`${++clones}.0.0`);}
      else if(command==='git') return {stdout:(clones===1?'a':'b').repeat(40),stderr:''};
      else expect(args).toContain('--legacy-peer-deps');
      return {stdout:'',stderr:''};
    });
    const {project,data,service}=await setup(root,{run});const settings=await loadAgentSettings({cwd:project,agentDir:data});
    const options={temporarySources:['git:https://github.com/demo/runtime#main']};
    expect(await service.resolveRuntimePackages(settings,options)).toEqual([]);expect(clones).toBe(1);
    await service.resolveRuntimePackages(settings,options);expect(clones).toBe(2);
    fail=true;expect(await service.resolveRuntimePackages(settings,options)).toMatchObject([{reason:'cached-refresh-failed'}]);
    expect((await service.getCatalog({cwd:project})).packages[0]?.version).toBe('2.0.0');const calls=run.mock.calls.length;
    expect(await service.resolveRuntimePackages(settings,{...options,offline:true})).toEqual([]);expect(run).toHaveBeenCalledTimes(calls);
    expect(await service.getEnabledExtensionFiles({cwd:project})).toHaveLength(1);
  });

  it('installs and updates npm packages in staging, checks versions only on request, and keeps state across reloads', async () => {
    const root = await temporaryDirectory();
    let installCount = 0;
    let failInstall = false;
    const calls: Array<{ command: string; args: string[] }> = [];
    const runner: PluginCommandRunner = {
      async run(command, args) {
        calls.push({ command, args });
        if (command === 'npm' && args[0] === 'install') {
          if (failInstall) throw new Error('sanitized install failure');
          installCount++;
          const prefix = args[args.indexOf('--prefix') + 1]!;
          await fixturePackage(path.join(prefix, 'node_modules', '@demo', 'plugin'), `${installCount}.0.0`);
          return { stdout: '', stderr: '' };
        }
        if (command === 'npm' && args[0] === 'view') return { stdout: '"2.0.0"', stderr: '' };
        throw new Error(`Unexpected command: ${command}`);
      },
    };
    const { project, data, service } = await setup(root, runner);
    const installed = await service.install({ cwd: project, scope: 'global', source: 'npm:@demo/plugin' });
    const pkg = installed.packages[0]!;
    expect(pkg).toMatchObject({ sourceType: 'npm', version: '1.0.0', installedPath: expect.stringContaining('plugins/') });
    expect((await service.getEnabledSkillRoots({ cwd: project }))[0]?.displayRoot).toMatch(/^plugins\//);
    expect(calls.filter(call => call.args[0] === 'view')).toHaveLength(0);

    await expect(service.checkUpdates({ cwd: project, key: pkg.key, scope: 'global' }))
      .resolves.toEqual([expect.objectContaining({ state: 'update-available', availableVersion: '2.0.0' })]);

    const persist = vi.spyOn(service as unknown as { persist(): Promise<void> }, 'persist');
    const originalUpdatedAt = pkg.updatedAt;
    persist.mockRejectedValueOnce(new Error('state write failed'));
    await expect(service.setEnabled({ cwd: project, key: pkg.key, scope: 'global', enabled: false }))
      .rejects.toThrow('state write failed');
    expect((await service.getCatalog({ cwd: project, refresh: true })).packages[0]).toMatchObject({
      enabled: true,
      updatedAt: originalUpdatedAt,
    });

    persist.mockRejectedValueOnce(new Error('state write failed'));
    await expect(service.remove({ cwd: project, key: pkg.key, scope: 'global' })).rejects.toThrow('state write failed');
    expect((await service.getCatalog({ cwd: project, refresh: true })).packages[0]).toMatchObject({
      key: pkg.key,
      status: 'active',
    });

    const localSource = path.join(root, 'local-rollback-plugin');
    await fixturePackage(localSource);
    persist.mockRejectedValueOnce(new Error('state write failed'));
    await expect(service.install({ cwd: project, scope: 'global', source: localSource })).rejects.toThrow('state write failed');
    expect((await service.getCatalog({ cwd: project, refresh: true })).packages).toHaveLength(1);

    persist.mockRejectedValueOnce(new Error('state write failed'));
    await expect(service.update({ cwd: project, key: pkg.key, scope: 'global' })).rejects.toThrow('state write failed');
    expect((await service.getCatalog({ cwd: project, refresh: true })).packages[0]?.version).toBe('1.0.0');
    installCount = 1;

    const updated = await service.update({ cwd: project, key: pkg.key, scope: 'global' });
    expect(updated.packages[0]?.version).toBe('2.0.0');
    failInstall = true;
    await expect(service.update({ cwd: project, key: pkg.key, scope: 'global' })).rejects.toThrow('sanitized install failure');
    expect((await service.getCatalog({ cwd: project, refresh: true })).packages[0]?.version).toBe('2.0.0');
    failInstall = false;

    const workspaces = new WorkspaceManager({ allowedRoots: [root], defaultCwd: project });
    await workspaces.initialize();
    const trust = new ProjectTrustManager(path.join(data, 'trust.json'));
    await trust.load();
    const restored = new PluginService(workspaces, trust, path.join(data, 'plugins.json'), data, runner);
    await restored.load();
    await expect(restored.getCatalog({ cwd: project })).resolves.toMatchObject({
      packages: [expect.objectContaining({ version: '2.0.0', status: 'active' })],
    });
  });

  it('resolves real npm exact, tag and range specifications only through a synthetic loopback registry', async () => {
    const root=await temporaryDirectory(),home=path.join(root,'home'),marker=path.join(root,'SCRIPT_RAN');await mkdir(home);vi.stubEnv('HOME',home);
    const execute=promisify(execFile),requests:string[]=[],tarballs=new Map<string,Buffer>(),tags={latest:'2.0.0',next:'1.9.0'};
    let manifest:Record<string,unknown>={};
    const server=createServer((request,response)=>{
      const route=decodeURIComponent(new URL(request.url!,'http://localhost').pathname);requests.push(route);
      if(route==='/@demo/plugin') {response.setHeader('Content-Type','application/json');response.setHeader('Cache-Control','no-store');response.end(JSON.stringify(manifest));}
      else if(tarballs.has(route)) response.end(tarballs.get(route));
      else {response.statusCode=404;response.end('{}');}
    });
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address() as {port:number},base=`http://127.0.0.1:${address.port}`;
    const user=path.join(root,'user.npmrc'),global=path.join(root,'global.npmrc');
    // npm 12 separately requires an operator allow-list; do not override manager policy in production.
    await writeFile(user,'allow-scripts=@demo/plugin\n');await writeFile(global,'');
    const prefix=['--registry',base,'--cache',path.join(root,'cache'),'--userconfig',user,'--globalconfig',global,'--fetch-retries=0'];
    try {
      const versions:Record<string,unknown>={};
      for(const version of ['1.2.3','1.9.0','2.0.0']) {
        const directory=path.join(root,version);await fixturePackage(directory,version);
        const file=path.join(directory,'package.json'),pkg=JSON.parse(await readFile(file,'utf8'));
        pkg.type='module';pkg.peerDependencies={'@ai-harness/core':'999.0.0'};
        const extension=`export default api=>api.registerCommand('npm-proof',{description:'Npm proof',handler:()=>${JSON.stringify(version)}});`;
        await rm(path.join(directory,'src/tool.js'));
        const build=`const fs=require('node:fs');fs.mkdirSync('src',{recursive:true});fs.writeFileSync('src/tool.js',${JSON.stringify(extension)});fs.writeFileSync(${JSON.stringify(marker)},${JSON.stringify(version)});`;
        pkg.scripts={postinstall:`node -e ${JSON.stringify(build+(version==='2.0.0'?"throw new Error('Synthetic build failure');":''))}`};await writeFile(file,JSON.stringify(pkg));
        const packed=await execute('npm',[...prefix,'--cache',path.join(root,'pack-cache'),'pack','--ignore-scripts','--json'],{cwd:directory,env:{PATH:process.env.PATH,HOME:home},timeout:20_000});
        const output=JSON.parse(packed.stdout),archive=Array.isArray(output)?output[0]:output['@demo/plugin'];
        const bytes=await readFile(path.join(directory,archive.filename)),route=`/tarball-${version}.tgz`;tarballs.set(route,bytes);
        versions[version]={...pkg,dist:{tarball:base+route,integrity:'sha512-'+createHash('sha512').update(bytes).digest('base64')}};
      }
      manifest={name:'@demo/plugin','dist-tags':tags,versions};
      const {project,data,service}=await setup(root,createPluginCommandRunner(),{npmCommand:['npm',...prefix]});
      for(const [spec,version] of [['1.2.3','1.2.3'],['next','1.9.0'],['^1.0.0','1.9.0']] as const) {
        const installed=await service.install({cwd:project,scope:'global',source:`npm:@demo/plugin@${spec}`});const pkg=installed.packages[0]!;
        expect(pkg).toMatchObject({version,configuredVersion:spec,counts:{extensions:1,skills:1,prompts:1,themes:1}});
        const registry=new ExtensionRegistry();const loader=new ExtensionModuleLoader(registry,{cwd:project,includeGlobalLocation:false,includeProjectLocation:false,includeEnvironmentPaths:false,paths:()=>service.getEnabledExtensionFiles({cwd:project})});
        expect((await loader.loadAll()).committed).toBe(true);expect(await registry.getCommand('npm-proof')?.handler('',{} as ExtensionRuntimeContext)).toBe(version);
        const count=requests.length;await service.getCatalog({cwd:project});expect(requests).toHaveLength(count);
        expect((await service.checkUpdates({cwd:project,key:pkg.key,scope:'global'}))[0]).toMatchObject({state:'up-to-date',availableVersion:version});
        expect(await readFile(marker,'utf8')).toBe(version);
        if(spec==='next') {
          const saved=await readFile(path.join(data,'plugins.json'));tags.next='2.0.0';
          await expect(service.update({cwd:project,key:pkg.key,scope:'global'})).rejects.toMatchObject({code:'PLUGIN_COMMAND_FAILED'});
          expect(await readFile(path.join(data,'plugins.json'))).toEqual(saved);
          expect((await service.getCatalog({cwd:project})).packages[0]?.version).toBe(version);
          expect(await readFile(marker,'utf8')).toBe('2.0.0'); // External script effects are not rolled back.
          expect((await loader.reload()).committed).toBe(true);expect(await registry.getCommand('npm-proof')?.handler('',{} as ExtensionRuntimeContext)).toBe(version);tags.next=version;
        }
        await loader.clear();
        await service.remove({cwd:project,key:pkg.key,scope:'global'});
      }
      await expect(service.install({cwd:project,scope:'global',source:'npm:@demo/plugin@missing-tag'})).rejects.toThrow();
      expect((await service.getCatalog({cwd:project})).packages).toEqual([]);
      expect((await readdir(path.join(data,'plugins'))).filter(name=>/staging|backup|lock/.test(name))).toEqual([]);
      expect(requests.some(route=>route.startsWith('/tarball-'))).toBe(true);
      expect(requests.some(route=>route.includes('@ai-harness/core'))).toBe(false);
    } finally {await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
  },45_000);

  it('installs real Git branches, annotated tags and older pinned commits using only a disposable repository', async () => {
    const root=await temporaryDirectory(),work=path.join(root,'work'),remote=path.join(root,'remote.git'),home=path.join(root,'home');
    await mkdir(work);await mkdir(home);
    const execute=promisify(execFile);
    const env={PATH:process.env.PATH,HOME:home,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',LC_ALL:'C'};
    const git=async(args:string[],cwd=root,signal?:AbortSignal)=>(await execute('git',['-c','protocol.file.allow=always',...args],{cwd,env,signal,timeout:20_000}));
    await git(['init','--initial-branch=main',work]);await git(['config','user.name','Synthetic package'],work);await git(['config','user.email','package@example.invalid'],work);
    const publish=async(value:string,directory=work)=>{await mkdir(path.join(directory,'extensions'),{recursive:true});await writeFile(path.join(directory,'extensions/proof.mjs'),`export default api=>{api.registerCommand('git-proof',{description:'Git proof',handler:()=>${JSON.stringify(value)}});api.before('before:message',()=>({content:${JSON.stringify(value)}}));};`);await git(['add','.'],directory);await git(['commit','-m',value],directory);return (await git(['rev-parse','HEAD'],directory)).stdout.trim();};
    const first=await publish('COMMIT_FIRST');
    const second=await publish('COMMIT_SECOND');await git(['tag','-a','release-v1','-m','Synthetic tag'],work);
    const third=await publish('COMMIT_THIRD');await git(['clone','--bare',work,remote]);
    const url='https://github.com/example/disposable-plugin.git',url256='https://github.com/example/disposable-sha256.git',remote256=path.join(root,'remote256.git');const calls:string[][]=[];let failFetch=false;
    const runner:PluginCommandRunner={run:async(command,args,options)=>{
      expect(command).toBe('git');calls.push([...args]);
      for(const arg of args) if(/^https?:/.test(arg)) expect([url,url256]).toContain(arg);
      if(failFetch&&args.includes('fetch')) throw new Error('Synthetic pinned fetch failure');
      return git(args.map(arg=>arg===url?`file://${remote}`:arg===url256?`file://${remote256}`:arg),options.cwd??root,options.signal);
    }};
    const {project,data,service}=await setup(root,runner);
    for(const [ref,revision,body] of [['main',third,'COMMIT_THIRD'],['release-v1',second,'COMMIT_SECOND'],[first,first,'COMMIT_FIRST']] as const) {
      const result=await service.install({cwd:project,scope:'global',source:`git:github.com/example/disposable-plugin.git#${ref}`});
      const pkg=result.packages[0]!;expect(pkg.installedRevision).toBe(revision);
      const registry=new ExtensionRegistry();const loader=new ExtensionModuleLoader(registry,{cwd:project,includeGlobalLocation:false,includeProjectLocation:false,includeEnvironmentPaths:false,paths:()=>service.getEnabledExtensionFiles({cwd:project})});
      expect((await loader.loadAll()).committed).toBe(true);expect(await registry.getCommand('git-proof')?.handler('',{} as ExtensionRuntimeContext)).toBe(body);await loader.clear();
      const count=calls.length;expect((await service.getCatalog({cwd:project})).packages).toHaveLength(1);expect(calls).toHaveLength(count);
      expect((await service.checkUpdates({cwd:project,scope:'global',key:pkg.key}))[0]).toMatchObject({state:'up-to-date',availableVersion:revision});
      if(ref===first) {
        expect(calls).toHaveLength(count);const saved=await readFile(path.join(data,'plugins.json'));failFetch=true;
        await expect(service.update({cwd:project,scope:'global',key:pkg.key})).rejects.toThrow('Synthetic pinned fetch failure');
        expect(await readFile(path.join(data,'plugins.json'))).toEqual(saved);expect((await service.getCatalog({cwd:project})).packages[0]?.installedRevision).toBe(first);
        failFetch=false;await service.update({cwd:project,scope:'global',key:pkg.key});expect((await service.getCatalog({cwd:project})).packages[0]?.installedRevision).toBe(first);
        const reconciled=await service.updateAll({cwd:project});expect(reconciled.packages[0]?.installedRevision).toBe(first);expect(reconciled.updateBatch?.outcomes[0]?.state).toBe('updated');
      }
      await service.remove({cwd:project,scope:'global',key:pkg.key});
    }
    const work256=path.join(root,'work256');await git(['init','--object-format=sha256','--initial-branch=main',work256]);
    await git(['config','user.name','Synthetic package'],work256);await git(['config','user.email','package@example.invalid'],work256);
    const hash256=await publish('COMMIT_SHA256',work256);expect(hash256).toHaveLength(64);await git(['clone','--bare',work256,remote256]);
    const sha256=await service.install({cwd:project,scope:'global',source:`git:${url256}#${hash256}`});
    expect(sha256.packages[0]?.installedRevision).toBe(hash256);
    await service.remove({cwd:project,scope:'global',key:sha256.packages[0]!.key});
    const bin=path.join(root,'bin'),cliData=path.join(root,'cli-data'),gitLog=path.join(root,'git-calls');await mkdir(bin);
    const isolatedEnv={...env,PATH:env.PATH};
    await writeFile(path.join(bin,'git'),`#!${process.execPath}\nconst fs=require('node:fs'),cp=require('node:child_process');const args=process.argv.slice(2);if(args.some(arg=>/^https?:/.test(arg)&&arg!==${JSON.stringify(url)}))process.exit(99);fs.appendFileSync(${JSON.stringify(gitLog)},JSON.stringify(args)+'\\n');const result=cp.spawnSync('/usr/bin/git',['-c','protocol.file.allow=always',...args.map(arg=>arg===${JSON.stringify(url)}?${JSON.stringify('file://'+remote)}:arg)],{stdio:'inherit',env:${JSON.stringify(isolatedEnv)}});process.exit(result.status??1);`);await chmod(path.join(bin,'git'),0o700);
    const cli=path.resolve('packages/cli/dist/index.js'),cliEnv={...process.env,...env,AI_HARNESS_AGENT_DIR:cliData,AI_HARNESS_EXTENSIONS:'',PATH:bin+path.delimiter+env.PATH};
    const installed=await execute(process.execPath,[cli,'package','install',`git:${url}#${first}`,'--global','--approve','--json'],{cwd:project,env:cliEnv,timeout:20_000});
    expect(JSON.parse(installed.stdout).packages[0]).toMatchObject({installedRevision:first});
    const printing=execute(process.execPath,[cli,'--approve','--offline','--no-session','--no-context-files','-p','--model','mock/mock-model','Hello.'],{cwd:project,env:cliEnv,timeout:20_000});
    printing.child.stdin?.end();const printed=await printing;
    expect(printed.stdout.trim()).toBe('COMMIT_FIRST');
    const remoteCalls=async()=> (await readFile(gitLog,'utf8')).trim().split('\n').map(line=>JSON.parse(line) as string[]).filter(args=>args.some(arg=>['clone','fetch','ls-remote'].includes(arg)));
    const log=await remoteCalls();
    const checked=await execute(process.execPath,[cli,'package','check','--approve','--json'],{cwd:project,env:cliEnv,timeout:20_000});
    expect(JSON.parse(checked.stdout)[0].state).toBe('up-to-date');expect(await remoteCalls()).toEqual(log);
    await expect(service.install({cwd:project,scope:'global',source:`git:${url}#${'f'.repeat(40)}`})).rejects.toThrow();
    expect((await service.getCatalog({cwd:project})).packages).toEqual([]);
    expect((await readdir(path.join(data,'plugins'))).filter(name=>/staging|backup|lock/.test(name))).toEqual([]);
  },30_000);

  it.each(['npm', 'pnpm', 'bun'])('executes real %s package and Git dependencies with host identity, build rollback and cancellation', async manager => {
    const root = await temporaryDirectory();
    const home = path.join(root, 'home');
    await mkdir(home); vi.stubEnv('HOME', home);
    const execute = promisify(execFile);
    const requests: string[] = [];
    const archives = new Map<string, Buffer>();
    const metadata = new Map<string, unknown>();
    const server = createServer((request, response) => {
      const route = decodeURIComponent(new URL(request.url!, 'http://localhost').pathname);
      requests.push(route);
      response.setHeader('Cache-Control', 'no-store');
      if (metadata.has(route)) { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(metadata.get(route))); }
      else if (archives.has(route)) response.end(archives.get(route));
      else { response.statusCode = 404; response.end('{}'); }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as {port: number}).port}`;
    const empty = path.join(root, 'empty.npmrc'); await writeFile(empty, '');
    await writeFile(path.join(home, '.npmrc'), `registry=${base}\ncache=${root}/cache\nstore-dir=${root}/store\nglobalconfig=${empty}\nfetch-retries=0\nallow-scripts=@demo/plugin\n`);
    const control = path.join(root, 'control'), started = path.join(root, 'started');
    await writeFile(control, 'ok');
    const source = path.join(root, 'source'), dependency = path.join(root, 'dependency'), dev = path.join(root, 'dev'), peer = path.join(root, 'peer');
    await mkdir(path.join(source, 'extensions'), { recursive: true }); await mkdir(dependency);await mkdir(dev);await mkdir(peer);
    const extension = (body: string) => `import {ExtensionRegistry} from '@ai-harness/core';import dep from 'ordinary-dependency';export default api=>{api.registerCommand('dependency-proof',{description:'Dependency proof',handler:()=>({body:${JSON.stringify(body)},dep,Class:ExtensionRegistry})});api.before('before:message',()=>({content:${JSON.stringify(body)}+':'+dep}));};`;
    const pkg = { name: '@demo/plugin', version: '1.0.0', type: 'module', aiHarness: {extensions: ['extensions']},
      dependencies: {'ordinary-dependency': '1.0.0'}, peerDependencies: {'@ai-harness/core': '999.0.0'}, devDependencies: {'dev-only': '1.0.0'} };
    const env = {PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0'};
    const git = (args: string[], cwd = root, signal?: AbortSignal) => execute('git', ['-c', 'protocol.file.allow=always', ...args], {cwd, env, signal, timeout: 20_000});
    try {
      await writeFile(path.join(dependency, 'package.json'), JSON.stringify({name: 'ordinary-dependency', version: '1.0.0', type: 'module', main: 'index.js'}));
      await writeFile(path.join(dependency, 'index.js'), 'export default "ORDINARY_DEPENDENCY";');
      for(const [directory,name,version] of [[dev,'dev-only','1.0.0'],[peer,'@ai-harness/core','999.0.0']]) {
        await writeFile(path.join(directory!, 'package.json'),JSON.stringify({name,version,type:'module',main:'index.js'}));
        await writeFile(path.join(directory!, 'index.js'),"throw new Error('Omitted dependency must not execute');");
      }
      await writeFile(path.join(source, 'package.json'), JSON.stringify(pkg));
      await writeFile(path.join(source, 'extensions/proof.mjs'), extension('NPM_PREBUILT'));
      for (const directory of [dependency, dev, peer, source]) {
        const pack = await execute('npm', ['pack', '--ignore-scripts', '--json', '--cache', path.join(root, 'pack-cache')], {cwd: directory, env, timeout: 20_000});
        const output = JSON.parse(pack.stdout), packageJson = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
        const archive = Array.isArray(output) ? output[0] : output[packageJson.name];
        const route = `/${archive.filename}`; const bytes = await readFile(path.join(directory, archive.filename)); archives.set(route, bytes);
        const version = {...packageJson, dist: {tarball: base + route, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64')}};
        metadata.set('/' + packageJson.name, {name: packageJson.name, 'dist-tags': {latest: packageJson.version}, versions: {[packageJson.version]: version}});
      }
      const build = `const fs=require('node:fs');fs.mkdirSync('extensions',{recursive:true});fs.writeFileSync('extensions/proof.mjs',${JSON.stringify(extension('GIT_BUILD'))});fs.writeFileSync(${JSON.stringify(started)},'started');const state=fs.readFileSync(${JSON.stringify(control)},'utf8');if(state==='fail')process.exit(7);if(state==='wait')setInterval(()=>{},1000);`;
      await writeFile(path.join(source, 'package.json'), JSON.stringify({...pkg, scripts: {postinstall: `node -e ${JSON.stringify(build)}`}}));
      await rm(path.join(source, 'extensions/proof.mjs'));
      await git(['init', '--initial-branch=main', source]);
      await git(['config', 'user.name', 'Synthetic fixture'], source); await git(['config', 'user.email', 'fixture@example.invalid'], source);
      await git(['add', 'package.json'], source); await git(['commit', '-m', 'Build-needed synthetic plugin'], source);
      const remote = path.join(root, 'remote.git'); await git(['clone', '--bare', source, remote]);
      const url = 'https://github.com/example/dependency-policy.git';
      const actual = createPluginCommandRunner();
      const runner: PluginCommandRunner = {run: async (command, args, options) => {
        if (command !== 'git') return actual.run(command, args, options);
        for (const arg of args) if (/^https?:/.test(arg)) expect(arg).toBe(url);
        return git(args.map(arg => arg === url ? `file://${remote}` : arg), options.cwd ?? root, options.signal);
      }};
      const {project, data, service} = await setup(root, runner, {npmCommand: [manager]});
      for (const [spec, body] of [['npm:@demo/plugin@1.0.0', 'NPM_PREBUILT'], [`git:${url}#main`, 'GIT_BUILD']]) {
        await rm(started, {force: true});
        const installed = await service.install({cwd: project, scope: 'global', source: spec!}); const record = installed.packages[0]!;
        const files = await service.getEnabledExtensionFiles({cwd: project});
        // Independent emitted Core verifies exact host class identity, not merely matching API fields.
        const probe = `import assert from 'node:assert/strict';import{createRequire}from'node:module';import*as core from ${JSON.stringify(path.resolve('packages/core/dist/index.js'))};assert.throws(()=>createRequire(${JSON.stringify(files[0])}).resolve('@ai-harness/core/package.json'),{code:'MODULE_NOT_FOUND'});const registry=new core.ExtensionRegistry();const loader=new core.ExtensionModuleLoader(registry,{cwd:${JSON.stringify(project)},includeGlobalLocation:false,includeProjectLocation:false,includeEnvironmentPaths:false,paths:${JSON.stringify(files)}});assert.equal((await loader.loadAll()).committed,true);const result=await registry.getCommand('dependency-proof').handler('',{});assert.equal(result.Class,core.ExtensionRegistry);assert.equal(result.dep,'ORDINARY_DEPENDENCY');assert.equal(result.body,${JSON.stringify(body)});await loader.clear();console.log('HOST_IDENTITY_OK');`;
        const verifyInstalled = async () => {
          const { stdout } = await execute(process.execPath, ['--input-type=module', '-e', probe], {cwd: project, env, timeout: 20_000}).catch(error => {
            console.error('[plugin-service] Host identity probe failed.', { code: error.code ?? null, signal: error.signal ?? null });
            throw error;
          });
          expect(stdout.trim()).toBe('HOST_IDENTITY_OK');
        };
        await verifyInstalled();
        const count = requests.length; await service.getCatalog({cwd: project}); expect(requests).toHaveLength(count);
        expect((await service.checkUpdates({cwd: project, scope: 'global', key: record.key}))[0]).toMatchObject({state: 'up-to-date'});
        if (spec!.startsWith('git:')) {
          expect(await readFile(started, 'utf8')).toBe('started');
          await expect(readFile(path.join(path.dirname(path.dirname(files[0]!)), 'node_modules/dev-only/package.json'))).rejects.toMatchObject({code:'ENOENT'});
          await writeFile(path.join(data, 'settings.json'), JSON.stringify({npmCommand: [manager]}));
          const printing = execute(process.execPath, [path.resolve('packages/cli/dist/index.js'), '--approve', '--offline', '--no-context-files', '--no-session', '-p', '--model', 'mock/mock-model', 'Hello'], {cwd: project, env: {...env, AI_HARNESS_AGENT_DIR: data}, timeout: 20_000});
          printing.child.stdin?.end(); expect((await printing).stdout.trim()).toBe('GIT_BUILD:ORDINARY_DEPENDENCY');
          const saved = await readFile(path.join(data, 'plugins.json'));
          await writeFile(control, 'fail');
          await expect(service.update({cwd: project, scope: 'global', key: record.key})).rejects.toMatchObject({code: 'PLUGIN_COMMAND_FAILED'});
          expect(await readFile(path.join(data, 'plugins.json'))).toEqual(saved);
          await verifyInstalled();
          await rm(started); await writeFile(control, 'wait');
          const controller = new AbortController();
          const pending = service.update({cwd: project, scope: 'global', key: record.key}, controller.signal);
          const rejected = expect(pending).rejects.toMatchObject({code: 'PLUGIN_COMMAND_FAILED'});
          try {
            const deadline = Date.now() + 10_000;
            while (!(await readFile(started, 'utf8').catch(() => '')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
            expect(await readFile(started, 'utf8')).toBe('started');
          } finally {controller.abort();await rejected;}
          expect(await readFile(path.join(data, 'plugins.json'))).toEqual(saved);
          await verifyInstalled();
          await writeFile(control, 'ok');await service.update({cwd: project, scope: 'global', key: record.key});await verifyInstalled();
          expect((await readdir(path.join(data, 'plugins'))).filter(name => /staging|backup|lock/.test(name))).toEqual([]);
        }
        await service.remove({cwd: project, scope: 'global', key: record.key});
      }
      // Managers may resolve omitted metadata for their lock graph; absence on disk is the contract.
      expect(requests).toContain('/ordinary-dependency');
    } finally {await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));}
  }, 60_000);

  it('selects Pi-aligned npm/pnpm/Bun install arguments from literal configured commands and refuses ambiguous wrappers', async () => {
    const variants=[
      {prefix:['npm'],manager:'npm'},
      {prefix:['/tools/pnpm.cmd'],manager:'pnpm'},
      {prefix:['/tools/bun.exe'],manager:'bun'},
      {prefix:[process.execPath,'wrapper.mjs','--','pnpm'],manager:'pnpm'},
      {prefix:['wrapper','bun'],manager:'bun'},
      {prefix:['opaque-wrapper'],manager:'unknown'},
    ];
    for(const {prefix,manager} of variants) for(const source of ['npm:@demo/plugin','git:https://github.com/example/plugin.git#main']) {
      const root=await temporaryDirectory(),calls:Array<{command:string;args:string[];cwd?:string}>=[];
      const runner:PluginCommandRunner={run:async(command,args,options)=>{
        calls.push({command,args,cwd:options.cwd});
        if(command==='git') {
          if(args[0]==='clone') await fixturePackage(args.at(-1)!);
          return {stdout:args.includes('rev-parse')?'a'.repeat(40):'',stderr:''};
        }
        const marker=args.includes('--cwd')?'--cwd':'--prefix',index=args.indexOf(marker);
        if(source.startsWith('npm:')) await fixturePackage(path.join(args[index+1]!,'node_modules/@demo/plugin'));
        return {stdout:'',stderr:''};
      }};
      const {project,service}=await setup(root,runner,{npmCommand:prefix});
      await service.install({cwd:project,scope:'global',source});
      const install=calls.find(call=>call.command!=='git')!;
      expect(install.command).toBe(prefix[0]);expect(install.args.slice(0,prefix.length-1)).toEqual(prefix.slice(1));
      const args=install.args.slice(prefix.length-1);expect(args[0]).toBe('install');expect(args).not.toContain('--ignore-scripts');
      if(manager==='npm'||(manager==='unknown'&&source.startsWith('npm:'))) expect(args).toContain('--legacy-peer-deps');
      if(manager==='pnpm') expect(args).toEqual(expect.arrayContaining(['--config.auto-install-peers=false','--config.strict-peer-dependencies=false','--config.strict-dep-builds=false','--config.node-linker=hoisted','--config.package-import-method=copy']));
      if(manager==='bun') {expect(args).toContain('--omit=peer');expect(args).toContain('--backend=copyfile');expect(args).not.toContain('--prefix');}
      if(source.startsWith('git:')&&manager==='unknown') expect(args).toEqual(['install']);
      if(source.startsWith('git:')&&manager!=='unknown') expect(args).toContain(manager==='pnpm'?'--prod':'--omit=dev');
    }
    const root=await temporaryDirectory(),run=vi.fn();const {project,service}=await setup(root,{run},{npmCommand:['wrapper','npm','pnpm']});
    await expect(service.install({cwd:project,scope:'global',source:'git:https://github.com/example/plugin.git#main'})).rejects.toMatchObject({code:'INVALID_PLUGIN_NPM_COMMAND'});
    expect(run).not.toHaveBeenCalled();
  });

  it('reports per-package update-all failures, pin skips and cancellation without undoing committed packages', async () => {
    const root=await temporaryDirectory();let version='1.0.0',failure='',controller:AbortController|undefined;const installed:string[]=[];
    const runner:PluginCommandRunner={run:async(command,args)=>{
      expect(command).toBe('npm');const spec=args.at(-1)!,parsed=parsePluginSource('npm:'+spec);installed.push(spec);
      const directory=path.join(args[args.indexOf('--prefix')+1]!,'node_modules',...parsed.packageName!.split('/'));
      await fixturePackage(directory,parsed.configuredVersion?.replace(/^v/,'')??version);
      if(parsed.packageName===failure){controller?.abort();throw new Error('Private command output must not escape');}
      return {stdout:'',stderr:''};
    }};
    const {project,data,service}=await setup(root,runner);
    for(const source of ['npm:@demo/a','npm:@demo/b','npm:@demo/c','npm:@demo/pin@v1.2.3']) await service.install({cwd:project,scope:'global',source});
    const initial=await service.getCatalog({cwd:project});const key=(name:string)=>initial.packages.find(pkg=>pkg.source===`npm:@demo/${name}`)!.key;
    await service.configure({cwd:project,scope:'global',key:key('c'),resourceFilters:{prompts:[]}});
    await service.setEnabled({cwd:project,scope:'global',key:key('c'),enabled:false});
    version='2.0.0';failure='@demo/b';installed.length=0;
    const partial=await service.updateAll({cwd:project});
    expect(partial.updateBatch).toMatchObject({cancelled:false,outcomes:[{state:'updated'},{state:'failed',code:'PLUGIN_UPDATE_FAILED'},{state:'updated'},{state:'skipped',reason:'pinned'}]});
    expect(partial.packages.map(pkg=>pkg.version)).toEqual(['2.0.0','1.0.0','2.0.0','1.2.3']);
    expect(partial.packages.find(pkg=>pkg.key===key('c'))).toMatchObject({enabled:false,resourceFilters:{prompts:[]}});
    expect(installed).toEqual(['@demo/a','@demo/b','@demo/c']);expect(JSON.stringify(partial)).not.toContain('Private command output');
    expect((await service.getCatalog({cwd:project})).updateBatch).toBeUndefined();
    controller=new AbortController();version='3.0.0';installed.length=0;
    const cancelled=await service.updateAll({cwd:project},controller.signal);
    expect(cancelled.updateBatch).toMatchObject({cancelled:true,outcomes:[{state:'updated'},{state:'cancelled'},{state:'not-attempted'},{state:'not-attempted'}]});
    expect(cancelled.packages.map(pkg=>pkg.version)).toEqual(['3.0.0','1.0.0','2.0.0','1.2.3']);expect(installed).toEqual(['@demo/a','@demo/b']);
    failure='';controller=undefined;installed.length=0;
    const pinned=initial.packages.find(pkg=>pkg.source.endsWith('@v1.2.3'))!;
    await service.update({cwd:project,key:pinned.key,scope:'global'});expect(installed).toEqual(['@demo/pin@v1.2.3']);
    expect((await readdir(path.join(data,'plugins'))).filter(name=>/staging|backup|lock/.test(name))).toEqual([]);
  });

  it('rechecks project trust between update-all targets instead of promoting its initial trust snapshot', async () => {
    const root=await temporaryDirectory();let updating=false;let revoke=async()=>{};const calls:string[]=[];
    const runner:PluginCommandRunner={run:async(_command,args)=>{
      const spec=args.at(-1)!;calls.push(spec);await fixturePackage(path.join(args[args.indexOf('--prefix')+1]!,'node_modules',...spec.split('/')),updating?'2.0.0':'1.0.0');
      if(updating&&spec==='@demo/a')await revoke();return{stdout:'',stderr:''};
    }};
    const {project,trust,service}=await setup(root,runner);await trust.trust(project);
    for(const name of ['a','b'])await service.install({cwd:project,scope:'project',source:'npm:@demo/'+name});
    revoke=()=>trust.untrust(project);updating=true;calls.length=0;
    const result=await service.updateAll({cwd:project});
    expect(result.updateBatch?.outcomes).toMatchObject([{state:'updated'},{state:'failed',code:'PROJECT_TRUST_REQUIRED'}]);
    expect(calls).toEqual(['@demo/a']);expect(result.projectTrusted).toBe(false);
    expect(result.packages.map(pkg=>pkg.version)).toEqual(['2.0.0','1.0.0']);
  });

  it('uses a shallow Git checkout, permits manager lifecycle policy, and compares the installed revision explicitly', async () => {
    const root = await temporaryDirectory();
    const calls: Array<{ command: string; args: string[]; cwd?: string }> = [];
    const runner: PluginCommandRunner = {
      async run(command, args, options) {
        calls.push({ command, args, cwd: options.cwd });
        if (command === 'git' && args[0] === 'clone') {
          await fixturePackage(args.at(-1)!, '0.4.0');
          return { stdout: '', stderr: '' };
        }
        if (command === 'npm' && args[0] === 'install') return { stdout: '', stderr: '' };
        if (command === 'git' && args.includes('rev-parse')) return { stdout: `${'a'.repeat(40)}\n`, stderr: '' };
        if (command === 'git' && args[0] === 'ls-remote') return { stdout: `${'b'.repeat(40)}\trefs/heads/main\n`, stderr: '' };
        throw new Error(`Unexpected command: ${command}`);
      },
    };
    const { project, trust, service } = await setup(root, runner);
    await trust.trust(project);
    const catalog = await service.install({
      cwd: project,
      scope: 'project',
      source: 'git:https://github.com/example/plugin.git#main',
    });
    const pkg = catalog.packages[0]!;
    expect(pkg).toMatchObject({ sourceType: 'git', version: '0.4.0', configuredVersion: 'main', installedRevision: 'a'.repeat(40) });
    expect(calls.find(call => call.command === 'git' && call.args[0] === 'clone')?.args).toEqual([
      'clone', '--depth', '1', '--single-branch', '--branch', 'main', '--',
      'https://github.com/example/plugin.git', expect.stringContaining('.staging-'),
    ]);
    expect(calls.find(call => call.command === 'npm')?.args).toContain('--legacy-peer-deps');
    expect(calls.find(call => call.command === 'npm')?.args).not.toContain('--ignore-scripts');
    await expect(service.checkUpdates({ cwd: project, projectId: catalog.projectId, key: pkg.key, scope: 'project' }))
      .resolves.toEqual([expect.objectContaining({ state: 'update-available', availableVersion: 'b'.repeat(40) })]);
  });

  it('executes a real disposable configured npm wrapper for install/check/update/all, preserving literal argv, trust and rollback', async () => {
    const root = await temporaryDirectory();
    const executable = path.join(root, 'npm wrapper');
    const log = path.join(root, 'process-log.jsonl');
    const control = path.join(root, 'control.json');
    const marker = path.join(root, 'shell-must-not-run');
    const literal = `$(touch ${marker}); echo private|cat > ${marker}`;
    await writeFile(control, JSON.stringify({ version: '1.0.0' }));
    await writeFile(executable, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const [log, control, literal, ...args] = process.argv.slice(2);
fs.appendFileSync(log, JSON.stringify({ args, literal, cwd: process.cwd(), env: process.env }) + '\\n');
const state = JSON.parse(fs.readFileSync(control, 'utf8'));
if (state.fail) { console.error('private-child-stderr'); console.log('private-child-stdout'); process.exit(9); }
if (args[0] === 'view') { console.log(JSON.stringify(state.version)); process.exit(0); }
if (args[0] !== 'install' || !args.includes('--legacy-peer-deps') || args.includes('--ignore-scripts')) process.exit(10);
const prefix = args.indexOf('--prefix');
const dest = prefix < 0 ? process.cwd() : path.join(args[prefix + 1], 'node_modules', ...args.at(-1).split('/'));
fs.mkdirSync(path.join(dest, 'prompts'), { recursive: true });
fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify({ name: prefix < 0 ? '@demo/git' : args.at(-1), version: state.version }));
fs.writeFileSync(path.join(dest, 'prompts', 'review.md'), 'inert prompt');
`);
    await chmod(executable, 0o700);
    vi.stubEnv('OPENAI_API_KEY', 'disposable-parent-secret');
    vi.stubEnv('NODE_OPTIONS', '--require=/must-not-execute');
    vi.stubEnv('NPM_CONFIG_IGNORE_SCRIPTS', 'false');
    const command = ['./npm wrapper', log, control, literal];
    const { project, data, service } = await setup(root, undefined, { npmCommand: command, npmCommandBaseDirectory: root });
    // The service snapshots caller-owned argv, and list/reload cannot execute it.
    command[0] = './not-the-wrapper';
    await service.getCatalog({ cwd: project });
    await expect(readFile(log)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(service.install({ cwd: project, scope: 'project', source: 'npm:@demo/blocked' }))
      .rejects.toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    await expect(readFile(log)).rejects.toMatchObject({ code: 'ENOENT' });
    const installed = await service.install({ cwd: project, scope: 'global', source: 'npm:@demo/plugin' });
    const pkg = installed.packages[0]!;
    await service.reload({ cwd: project });
    await writeFile(control, JSON.stringify({ version: '2.0.0' }));
    expect(await service.checkUpdates({ cwd: project, key: pkg.key })).toEqual([
      expect.objectContaining({ state: 'update-available', availableVersion: '2.0.0' }),
    ]);
    await service.update({ cwd: project, key: pkg.key, scope: 'global' });
    await writeFile(control, JSON.stringify({ version: '3.0.0' }));
    expect((await service.updateAll({ cwd: project })).packages[0]?.version).toBe('3.0.0');
    const before = await readFile(path.join(data, 'plugins.json'), 'utf8');
    const persist = vi.spyOn(service as unknown as { persist(): Promise<void> }, 'persist');
    persist.mockRejectedValueOnce(new Error('simulated persistence failure'));
    await writeFile(control, JSON.stringify({ version: '4.0.0' }));
    await expect(service.update({ cwd: project, key: pkg.key, scope: 'global' })).rejects.toThrow('simulated persistence failure');
    expect(await readFile(path.join(data, 'plugins.json'), 'utf8')).toBe(before);
    expect((await service.getCatalog({ cwd: project, refresh: true })).packages[0]?.version).toBe('3.0.0');
    await writeFile(control, JSON.stringify({ fail: true }));
    await expect(service.update({ cwd: project, key: pkg.key, scope: 'global' }))
      .rejects.toMatchObject({ message: 'npm a échoué (9).' });
    await expect(service.install({ cwd: project, scope: 'global', source: 'npm:@demo/failed' }))
      .rejects.toMatchObject({ message: 'npm a échoué (9).' });
    expect(await service.checkUpdates({ cwd: project, key: pkg.key })).toEqual([
      expect.objectContaining({ state: 'error', message: 'Vérification impossible.' }),
    ]);
    expect(await readFile(path.join(data, 'plugins.json'), 'utf8')).toBe(before);
    expect(await readdir(path.join(data, 'plugins'))).toEqual(['installed']);
    await expect(readFile(path.join(data, 'plugins.json.lock'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    const entries = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as {
      args: string[]; literal: string; env: Record<string, string>;
    });
    expect(entries.map(entry => entry.args[0])).toEqual(['install', 'view', 'install', 'install', 'install', 'install', 'install', 'view']);
    for (const entry of entries) {
      expect(entry.literal).toBe(literal);
      expect(entry.env.OPENAI_API_KEY).toBeUndefined();
      expect(entry.env.NODE_OPTIONS).toBeUndefined();
      expect(entry.env.NPM_CONFIG_IGNORE_SCRIPTS).toBeUndefined();
      expect(entry.env.npm_config_ignore_scripts).toBeUndefined();
      if (entry.args[0] === 'install') {
        expect(entry.args).toEqual([
          'install', '--prefix', expect.stringContaining('.staging-'), '--legacy-peer-deps', '--no-audit', '--no-fund',
          '--package-lock=false', expect.stringMatching(/^@demo\//),
        ]);
      }
    }
    expect(JSON.stringify(await service.getCatalog({ cwd: project }))).not.toContain('private-child');
  });

  it('routes Git dependency installation and reinstallation through the configured npm executable', async () => {
    const root = await temporaryDirectory();
    const executable = path.join(root, 'dependency npm');
    const log = path.join(root, 'dependencies.jsonl');
    await writeFile(executable, `#!/usr/bin/env node
require('node:fs').appendFileSync(process.argv[2], JSON.stringify({ args: process.argv.slice(3), cwd: process.cwd() }) + '\\n');
`);
    await chmod(executable, 0o700);
    const actual = createPluginCommandRunner();
    const runner: PluginCommandRunner = {
      async run(command, args, options) {
        if (command !== 'git') return actual.run(command, args, options);
        if (args[0] === 'clone') await fixturePackage(args.at(-1)!);
        return { stdout: args.includes('rev-parse') ? 'a'.repeat(40) : '', stderr: '' };
      },
    };
    const { project, service } = await setup(root, runner, { npmCommand: [executable, log] });
    const installed = await service.install({ cwd: project, scope: 'global', source: 'git:https://github.com/example/plugin.git' });
    await service.update({ cwd: project, key: installed.packages[0]!.key, scope: 'global' });
    const entries = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    expect(entries).toHaveLength(2);
    for (const entry of entries) expect(entry).toEqual({
      args: ['install'],
      cwd: expect.stringMatching(/\.staging-.*[/\\]repository$/),
    });
  });

  it('public Core admitted project command refuses global install/check/update with saved revocation, including after a lock wait', async () => {
    const root = await temporaryDirectory();
    const { project, data, trust, workspaces } = await setupPublic(root);
    const local = path.join(project, '.ai-harness'); await mkdir(local);
    const log = path.join(root, 'executed'); const executable = path.join(local, 'npm.cjs');
    await writeFile(executable, `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n');
const args = process.argv.slice(2);
if (args.includes('view')) console.log('"2.0.0"');
else { const dest = path.join(args[args.indexOf('--prefix') + 1], 'node_modules', args.at(-1));
fs.mkdirSync(dest, { recursive: true }); fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify({ name: args.at(-1), version: '1.0.0' })); }
`);
    await chmod(executable, 0o700);
    const settingsPath = path.join(local, 'settings.json');
    await writeFile(settingsPath, JSON.stringify({ npmCommand: ['./npm.cjs', 'project prefix'] }));
    await trust.trust(project);
    const resolved = await loadAgentSettings({ cwd: project, agentDir: data, projectTrusted: true });
    const options = { ...publicNpmOptions(resolved) };
    const admitted = new PublicPluginService(workspaces, trust, path.join(data, 'plugins.json'), data, undefined, options);
    await admitted.load();
    // Mutating caller data cannot remove the captured source binding.
    options.npmCommandSourceWorkspace = undefined;
    resolved.projectSettings.npmCommand![0] = '/not-the-captured-command';
    const installed = await admitted.install({ cwd: project, scope: 'global', source: 'npm:core-seed' });
    const key = installed.packages[0]!.key;
    const files = [path.join(data, 'plugins.json'), settingsPath, executable, log];
    const bytes = await Promise.all(files.map(file => readFile(file)));
    const alias = path.join(root, 'source-alias'); await symlink(project, alias, 'dir');
    const aliased = new PublicPluginService(workspaces, trust, path.join(data, 'plugins.json'), data, undefined,
      { ...options, npmCommandSourceWorkspace: alias });
    await aliased.load();
    // Even a saved allow for the target cannot authorize a noncanonical source binding.
    await expect(aliased.install({ cwd: project, scope: 'global', source: 'npm:aliased-source' }))
      .rejects.toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    const writer = new ProjectTrustManager(path.join(data, 'trust.json')); await writer.load();
    const lock = path.join(data, 'plugins.json.lock'); await writeFile(lock, '', { mode: 0o600 });
    const pending = admitted.install({ cwd: project, projectTrusted: true, scope: 'global', source: 'npm:core-refused' });
    const refusal = expect(pending).rejects.toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    await new Promise(resolve => setTimeout(resolve, 50)); // Actual Core lock is held by the test.
    await writer.setDecision(project, false); await rm(lock);
    await refusal;
    await expect(admitted.update({ cwd: project, projectTrusted: true, key, scope: 'global' }))
      .rejects.toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    await expect(admitted.updateAll({ cwd: project, projectTrusted: true, scope: 'global' }))
      .rejects.toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    expect(await admitted.checkUpdates({ cwd: project, projectTrusted: true, key, scope: 'global' }))
      .toMatchObject([{ state: 'error', message: 'Vérification impossible.' }]);
    // Different operation cwd/trust never substitutes for trust of the captured source.
    await expect(admitted.install({ cwd: data, projectTrusted: true, scope: 'global', source: 'npm:other-target' }))
      .rejects.toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    expect(await Promise.all(files.map(file => readFile(file)))).toEqual(bytes);
    expect(await readdir(path.join(data, 'plugins'))).toEqual(['installed']);
    expect((await readdir(data)).filter(name => /lock|tmp/.test(name))).toEqual([]);
  });

  it('rechecks captured project source trust after a genuine delayed Git clone before npm dependency execution', async () => {
    const root = await temporaryDirectory();
    const { project, data, trust, workspaces } = await setupPublic(root);
    const local = path.join(project, '.ai-harness'); const bin = path.join(root, 'bin');
    await mkdir(local); await mkdir(bin);
    const marker = path.join(root, 'clone-started'); const release = path.join(root, 'clone-release');
    const npmLog = path.join(root, 'npm-executed'); const gitLog = path.join(root, 'git-executed');
    const npm = path.join(local, 'npm.cjs'); const git = path.join(bin, 'git');
    await writeFile(npm, `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(npmLog)}, 'executed');`);
    await writeFile(git, `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
// Workspace descriptions also probe Git. Only the admitted clone is delayed.
if (process.argv[2] !== 'clone') {
  if (process.argv.includes('rev-parse') && process.argv.at(-1) === 'HEAD') console.log('a'.repeat(40));
  process.exit(0);
}
fs.appendFileSync(${JSON.stringify(gitLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');
fs.writeFileSync(${JSON.stringify(marker)}, 'started');
const wait = setInterval(() => { if (!fs.existsSync(${JSON.stringify(release)})) return;
clearInterval(wait); const dest = process.argv.at(-1); fs.mkdirSync(dest, { recursive: true });
fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify({ name: 'git-fixture', version: '1.0.0' })); }, 10);
`);
    await chmod(npm, 0o700); await chmod(git, 0o700);
    vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH}`);
    const settingsPath = path.join(local, 'settings.json');
    await writeFile(settingsPath, JSON.stringify({ npmCommand: ['./npm.cjs', 'project prefix'] }));
    await trust.trust(project);
    const options = publicNpmOptions(await loadAgentSettings({ cwd: project, agentDir: data, projectTrusted: true }));
    const admitted = new PublicPluginService(workspaces, trust, path.join(data, 'plugins.json'), data, undefined, options);
    await admitted.load();
    const before = await Promise.all([settingsPath, npm, git].map(file => readFile(file)));
    const pending = admitted.install({ cwd: project, scope: 'global', source: 'git:https://github.com/example/plugin.git' });
    const refusal = expect(pending).rejects.toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    const deadline = Date.now() + 3000;
    while (!await readFile(marker).then(() => true, () => false)) {
      if (Date.now() > deadline) throw new Error('Disposable Git process did not start.');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const writer = new ProjectTrustManager(path.join(data, 'trust.json')); await writer.load();
    await writer.setDecision(project, false); await writeFile(release, 'release');
    await refusal;
    await expect(readFile(npmLog)).rejects.toMatchObject({ code: 'ENOENT' });
    const calls = (await readFile(gitLog, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    expect(calls).toHaveLength(1); expect(calls[0][0]).toBe('clone');
    // Revoked policy also refuses Git at preflight, even when npm might not be needed.
    await expect(admitted.install({ cwd: project, scope: 'global', source: 'git:https://github.com/example/second.git' }))
      .rejects.toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
    expect((await readFile(gitLog, 'utf8')).trim().split('\n')).toHaveLength(1);
    expect(await Promise.all([settingsPath, npm, git].map(file => readFile(file)))).toEqual(before);
    await expect(readFile(path.join(data, 'plugins.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readdir(path.join(data, 'plugins'))).toEqual([]);
    expect((await readdir(data)).filter(name => /lock|tmp/.test(name))).toEqual([]);
  });

  it('invalid configured npm argv cleans staging and never reaches the runner', async () => {
    const root = await temporaryDirectory();
    const run = vi.fn();
    const { project, data, service } = await setup(root, { run }, { npmCommand: ['npm', 'private\nargument'] });
    await expect(service.install({ cwd: project, scope: 'global', source: 'npm:@demo/plugin' }))
      .rejects.toMatchObject({ code: 'INVALID_PLUGIN_NPM_COMMAND' });
    expect(run).not.toHaveBeenCalled();
    expect(await readdir(path.join(data, 'plugins'))).toEqual([]);
    expect((await service.getCatalog({ cwd: project })).packages).toEqual([]);
  });

  it('does not start Git or publish a package when settings diagnostics block npm policy', async () => {
    const root = await temporaryDirectory();
    const agentDir = path.join(root, 'agent');
    await mkdir(agentDir);
    await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({ npmCommand: null }));
    const resolved = await loadAgentSettings({ cwd: path.join(root, 'project'), agentDir });
    const run = vi.fn();
    const { project, data, service } = await setup(root, { run }, resolvePluginNpmCommand(resolved));
    expect((await service.getCatalog({ cwd: project })).packages).toEqual([]);
    await service.reload({ cwd: project });
    const state = await readFile(path.join(data, 'plugins.json'), 'utf8');
    for (const source of ['npm:@demo/plugin', 'git:https://github.com/example/plugin']) {
      await expect(service.install({ cwd: project, scope: 'global', source }))
        .rejects.toMatchObject({ code: 'INVALID_PLUGIN_NPM_COMMAND' });
    }
    expect(run).not.toHaveBeenCalled();
    expect(await readFile(path.join(data, 'plugins.json'), 'utf8')).toBe(state);
    expect(await readdir(path.join(data, 'plugins'))).toEqual([]);
    expect((await service.getCatalog({ cwd: project })).packages).toEqual([]);
  });

  it('commits reload generations only after every active package validates and inventories standalone extensions by trust', async () => {
    const root = await temporaryDirectory();
    const source = path.join(root, 'source-plugin');
    await fixturePackage(source);
    const { project, data, trust, service } = await setup(root);
    await mkdir(path.join(data, 'extensions'), { recursive: true });
    await writeFile(path.join(data, 'extensions', 'global.js'), 'export default () => undefined;');
    await mkdir(path.join(project, '.ai-harness', 'extensions'), { recursive: true });
    await writeFile(path.join(project, '.ai-harness', 'extensions', 'project.js'), 'export default () => undefined;');
    const installed = await service.install({ cwd: project, scope: 'global', source });
    const otherProject = path.join(root, 'other-project');
    await mkdir(otherProject);
    expect((await service.getCatalog({ cwd: otherProject })).generation).toBe(0);

    const untrustedReload = await service.reload({ cwd: project });
    expect(untrustedReload.catalog.standaloneExtensions.map(item => item.name)).toEqual(['global']);
    expect(untrustedReload.reload).toMatchObject({ generation: 1, restartRequired: true });
    expect((await service.getCatalog({ cwd: otherProject })).generation).toBe(1);
    await trust.trust(project);
    const trusted = await service.getCatalog({ cwd: project, refresh: true });
    expect(trusted.standaloneExtensions.map(item => item.name).sort()).toEqual(['global', 'project']);

    await rm(source, { recursive: true, force: true });
    await expect(service.reload({ cwd: project })).rejects.toMatchObject({ code: 'PLUGIN_RELOAD_FAILED' });
    const failed = await service.getCatalog({ cwd: project, refresh: true });
    expect(failed.generation).toBe(1);
    expect(failed.packages.find(item => item.key === installed.packages[0]!.key)?.status).toBe('missing');
  });
});

const EMPTY_COUNTS_FOR_TEST = { extensions: 0, skills: 0, prompts: 0, themes: 0 };
