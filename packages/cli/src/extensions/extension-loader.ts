import os from 'node:os';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  ExtensionModuleLoader,
  resolveBuiltinExtensionPolicy,
  type BuiltinExtensionPolicy,
  type ExtensionModuleSelector,
  type ResolvedAgentSettings,
  type ExtensionModuleLoaderOptions,
  type ExtensionModuleLoadResult,
  type ExtensionRegistry,
} from '@ai-harness/core';

export type ExtensionLoaderOptions = ExtensionModuleLoaderOptions;
export type ExtensionLoadResult = ExtensionModuleLoadResult;

/** CLI facade over shared Node admission and host-selected package isolation. */
export class ExtensionLoader extends ExtensionModuleLoader {
  constructor(registry: ExtensionRegistry, options: ExtensionLoaderOptions = {}) {
    super(registry, options);
  }
}

/** Keep selectors ordered until Core has discovered actual files. Built-in
 * capability switches are not executable paths and remain host-owned. */
export function configuredBuiltinExtensions(settings: ResolvedAgentSettings, options: {
  extensions?: readonly string[]; noExtensions?: boolean; noMcp?: boolean;
}): BuiltinExtensionPolicy {
  const policy = resolveBuiltinExtensionPolicy({
    global: settings.globalSettings.extensions,
    project: settings.projectSettings.extensions,
    projectTrusted: settings.projectTrusted,
    noExtensions: options.noExtensions,
    explicit: options.extensions,
  });
  // An explicit host denial wins over settings and explicit capability IDs.
  // Other built-ins/executable extensions retain their native policy.
  return options.noMcp === true ? Object.freeze({ ...policy, mcp: false }) : policy;
}

export function temporaryPackageSources(entries: readonly string[] = []): string[] {
  return entries.filter(entry => !entry.startsWith('builtin:') && (/^(?:npm:|git:)/.test(entry)
    || existsSync(path.resolve(entry,'package.json'))));
}

export function explicitExtensionFiles(entries: readonly string[] = []): string[] {
  const packages = new Set(temporaryPackageSources(entries));
  return entries.filter(entry => !entry.startsWith('builtin:') && !packages.has(entry));
}

export function configuredExtensionSelectors(settings: ResolvedAgentSettings, noExtensions = false): ExtensionModuleSelector[] {
  if (noExtensions) return [];
  const layer = (entries: readonly string[] | undefined, baseDir: string): ExtensionModuleSelector[] => (
    (entries ?? []).filter(entry => !/^[+!-]?builtin:/u.test(entry)).map(entry => {
      const marker = /^[+!-]/u.test(entry) ? entry[0]! : '';
      const value = marker ? entry.slice(1) : entry;
      if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) {
        return { pattern: `${marker}${value === '~' ? '.' : value.slice(2)}`, baseDir: os.homedir() };
      }
      return { pattern: entry, baseDir };
    })
  );
  return [
    ...layer(settings.globalSettings.extensions, settings.agentDir),
    ...(settings.projectTrusted ? layer(settings.projectSettings.extensions, path.dirname(settings.paths.project)) : []),
  ];
}

/** Parse repeatable `--extension <path>` and `--extension=<path>` arguments. */
export function getExtensionPaths(args: string[]): string[] {
  const paths: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--extension' && args[index + 1]) paths.push(args[++index]);
    else if (argument.startsWith('--extension=')) paths.push(argument.slice('--extension='.length));
  }
  return paths;
}
