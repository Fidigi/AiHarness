import path from 'node:path';
import {
  ExtensionRegistry, loadAgentSettings, PluginService,
  resolvePreTrustAgentDirectory, WorkspaceManager,
} from '@ai-harness/core';
import { configuredBuiltinExtensions, configuredExtensionSelectors, explicitExtensionFiles, temporaryPackageSources, ExtensionLoader } from '../extensions/extension-loader.js';
import { ProjectTrustManager, resolveProjectTrust } from '../security/project-trust.js';
import { CliArgumentError, parseCliArguments, type CliArguments } from './args.js';
import { resolvePackageNpmOptions } from './package-command.js';

/** Load once, behind the ordinary trust policy, before final argument validation or session IO. */
export async function prepareExtensionStartup(raw: readonly string[], bootstrap: CliArguments): Promise<{
  arguments: CliArguments;
  registry: ExtensionRegistry;
  loader: ExtensionLoader;
  packages: PluginService;
  setDiscovery(paths: () => Promise<string[]>, trusted: () => boolean, selectors: () => ReturnType<typeof configuredExtensionSelectors>): void;
}> {
  const cwd = process.cwd();
  const trustManager = new ProjectTrustManager(path.join(resolvePreTrustAgentDirectory(cwd), 'trust.json'));
  await trustManager.load();
  const global = await loadAgentSettings({ cwd, projectTrusted: false });
  const trust = await resolveProjectTrust({
    cwd, trustManager, override: bootstrap.projectTrust,
    defaultProjectTrust: global.settings.defaultProjectTrust,
    includeContextFiles: !bootstrap.noContextFiles,
  });
  const settings = await loadAgentSettings({ cwd, projectTrusted: trust.resourceTrusted });
  configuredBuiltinExtensions(settings, bootstrap);
  const workspaceManager = new WorkspaceManager({ allowedRoots: [cwd], defaultCwd: cwd });
  await workspaceManager.initialize();
  const descriptor = await workspaceManager.describe(cwd, trust.trusted);
  const plugins = new PluginService(workspaceManager, trustManager, path.join(settings.agentDir, 'plugins.json'), settings.agentDir,
    undefined,resolvePackageNpmOptions(settings,cwd,bootstrap.projectTrust));
  let packagePaths: string[] = [];
  if (settings.agentDirTrusted) {
    await plugins.load();
    const warnings=await plugins.resolveRuntimePackages(settings,{projectTrusted:bootstrap.projectTrust,offline:bootstrap.offline||bootstrap.extensionHelp||bootstrap.completion!==undefined,
      temporarySources:temporaryPackageSources(bootstrap.extensions)});
    for(const warning of warnings) process.stderr.write(`Warning: Package ${warning.reason}\n`);
    packagePaths = await plugins.getEnabledExtensionFiles({ cwd, projectId: descriptor.id, projectTrusted: trust.resourceTrusted },{onlyTemporary:bootstrap.noExtensions});
  }
  const registry = new ExtensionRegistry();
  let currentTrusted: () => boolean = () => trust.resourceTrusted;
  let currentPaths: () => Promise<string[]> = async () => [
    ...(settings.agentDirTrusted && !bootstrap.noExtensions ? [path.join(settings.agentDir, 'extensions') + path.sep] : []),
    ...explicitExtensionFiles(bootstrap.extensions),
    ...packagePaths,
  ];
  let currentSelectors = () => configuredExtensionSelectors(settings, bootstrap.noExtensions);
  const loader = new ExtensionLoader(registry, {
    cwd,
    includeGlobalLocation: false,
    includeProjectLocation: !bootstrap.noExtensions,
    includeEnvironmentPaths: !bootstrap.noExtensions,
    paths: () => currentPaths(),
    selectors: () => currentSelectors(),
    isProjectTrusted: () => currentTrusted(),
  });
  // Factories are executable code. Keep their incidental output off protocol/print stdout.
  const originalWrite = process.stdout.write;
  process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
  try {
    const loaded = await loader.loadAll();
    if (!loaded.committed) throw new CliArgumentError('Extension startup registration failed. Check trusted extension metadata.');
    const parsed = parseCliArguments(raw, registry.getOptions());
    registry.setOptionValues(parsed.extensionOptions);
    return { arguments: parsed, registry, loader, packages:plugins, setDiscovery: (paths, trusted, selectors) => {
      currentPaths = paths;
      currentTrusted = trusted;
      currentSelectors = selectors;
    } };
  } catch (error) {
    await registry.unloadAll();
    throw error;
  } finally {
    process.stdout.write = originalWrite;
  }
}
