import { constants as fsConstants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { compileFileGlob } from '../security/file-glob.js';
import { CONFIGURABLE_CODEMODE_LIMITS, type ConfiguredCodemodeLimits } from './codemode-limits.js';
import type { AiProvider, ThinkingBudgets, ThinkingLevel } from '../providers/index.js';
import { getProviderPublishedModel } from '../providers/provider-model-metadata.js';
import type { ResourceFileSelector } from '../resources/resource-manager.js';
import {
  resolveAgentDirectory,
  resolvePreTrustAgentDirectory,
} from '../prompts/instruction-context.js';

export type AgentSettingsScope = 'global' | 'project';
export type AgentTuiMode = 'regular' | 'fullscreen';
export type AgentQueueMode = 'all' | 'one-at-a-time';
export type AgentCacheWarmingMode = 'off' | 'streaming' | 'idle';

export interface AgentCompactionModelOverride {
  reserveTokens?: number;
  keepRecentTokens?: number;
}

export interface AgentCompactionSettings {
  enabled?: boolean;
  reserveTokens?: number;
  keepRecentTokens?: number;
  modelOverrides?: Record<string, AgentCompactionModelOverride>;
}

export interface AgentRetrySettings {
  enabled?: boolean;
  maxRetries?: number;
  baseDelayMs?: number;
  maxAgentDelayMs?: number;
  provider?: {
    timeoutMs?: number;
    maxRetries?: number;
    maxRetryDelayMs?: number;
  };
}

/** Effective network policy passed to every built-in or extension provider. */
export interface AgentProviderNetworkSettings {
  transport: 'auto' | 'sse' | 'websocket' | 'websocket-cached';
  httpProxy?: string;
  httpIdleTimeoutMs: number;
  websocketConnectTimeoutMs: number;
  requestTimeoutMs: number;
  maxRetries: number;
  maxRetryDelayMs: number;
}

export interface AgentPackageSourceObject {
  source: string;
  autoload?: boolean;
  extensions?: string[];
  skills?: string[];
  prompts?: string[];
  themes?: string[];
}

export type AgentPackageSource = string | AgentPackageSourceObject;

/** Validated agent settings consumed by AiHarness runtimes. */
export interface AgentSettings {
  lastChangelogVersion?: string;
  defaultProvider?: string;
  defaultModel?: string;
  defaultThinkingLevel?: ThinkingLevel;
  modelThinkingLevels?: Record<string, ThinkingLevel>;
  thinkingBudgets?: Partial<Record<keyof ThinkingBudgets, number>>;
  enabledModels?: string[];
  hideThinkingBlock?: boolean;
  notices?: Partial<import('../providers/cache-notices.js').TranscriptNoticeSettings>;
  /** Legacy input; each layer fills missing terminal notice choices before merging. */
  showCacheMissNotices?: boolean;
  cacheWarming?: AgentCacheWarmingMode;
  steeringMode?: AgentQueueMode;
  followUpMode?: AgentQueueMode;
  externalEditor?: string;
  doubleEscapeAction?: 'tree' | 'fork' | 'none';
  treeFilterMode?: 'default' | 'no-tools' | 'user-only' | 'labeled-only' | 'all';
  defaultProjectTrust?: 'ask' | 'always' | 'never';
  defaultTools?: string[];
  codemode?: { mode?: 'on' | 'only'; inlineBudget?: number; limits?: ConfiguredCodemodeLimits };
  sessionDir?: string;
  compaction?: AgentCompactionSettings;
  branchSummary?: { reserveTokens?: number; skipPrompt?: boolean };
  theme?: string;
  quietStartup?: boolean | 'header';
  tuiMode?: AgentTuiMode;
  fullscreenExitOutput?: 'transcript' | 'resume-hint';
  fullscreenScrollbar?: 'auto' | 'always' | 'hidden';
  fullscreenCopyOnSelect?: boolean;
  fullscreenWheelScrollLines?: 'auto' | number;
  editorPaddingX?: number;
  outputPad?: 0 | 1;
  autocompleteMaxVisible?: number;
  showHardwareCursor?: boolean;
  terminal?: {
    showImages?: boolean;
    imageWidthCells?: number;
    clearOnShrink?: boolean;
    showTerminalProgress?: boolean;
    hyperlinks?: boolean | 'auto';
    images?: 'kitty' | 'iterm2' | 'auto' | false;
    trueColor?: boolean | 'auto';
  };
  images?: { autoResize?: boolean; blockImages?: boolean };
  markdown?: { codeBlockIndent?: string; mermaid?: 'off' | 'final' | 'streaming' };
  transport?: 'auto' | 'sse' | 'websocket' | 'websocket-cached';
  httpProxy?: string;
  httpIdleTimeoutMs?: number;
  websocketConnectTimeoutMs?: number;
  retry?: AgentRetrySettings;
  shellPath?: string;
  shellCommandPrefix?: string;
  npmCommand?: string[];
  /** Commands are trusted configuration; their stdout is cached only in process memory. */
  providerApiKeyCommands?: Record<string, string>;
  packages?: AgentPackageSource[];
  extensions?: string[];
  skills?: string[];
  prompts?: string[];
  themes?: string[];
  enableSkillCommands?: boolean;
  collapseChangelog?: boolean;
  enableInstallTelemetry?: boolean;
  enableAnalytics?: boolean;
  trackingId?: string;
  deviceId?: string;
  warnings?: { anthropicExtraUsage?: boolean };
}

export interface AgentSettingsDiagnostic {
  scope: AgentSettingsScope;
  path: string;
  setting?: string;
  message: string;
}

export interface AgentSettingProvenance {
  scopes: AgentSettingsScope[];
  paths: string[];
}

export interface ResolvedAgentSettings {
  agentDir: string;
  /** False when this directory is workspace-controlled and project trust is absent. */
  agentDirTrusted: boolean;
  cwd: string;
  projectTrusted: boolean;
  paths: Record<AgentSettingsScope, string>;
  globalSettings: AgentSettings;
  projectSettings: AgentSettings;
  settings: AgentSettings;
  /** Effective leaf setting to contributing files. Keys use dotted paths. */
  provenance: Record<string, AgentSettingProvenance>;
  diagnostics: AgentSettingsDiagnostic[];
}

export interface LoadAgentSettingsOptions {
  cwd: string;
  agentDir?: string;
  homeDir?: string;
  projectTrusted?: boolean;
  /** Trusted composition roots may mark an administrator-owned data directory explicitly. */
  agentDirTrusted?: boolean;
  /** Defaults to `<cwd>/.ai-harness/settings.json`. */
  projectSettingsPath?: string;
  maxFileBytes?: number;
}

type Schema =
  | { kind: 'string'; nonEmpty?: boolean; maxLength?: number }
  | { kind: 'boolean' }
  | { kind: 'enum'; values: readonly unknown[] }
  | { kind: 'integer'; minimum?: number; maximum?: number }
  | { kind: 'array'; item: Schema; maxItems?: number }
  | { kind: 'object'; fields: Record<string, Schema>; required?: readonly string[]; maxProperties?: number }
  | { kind: 'record'; value: Schema; maxEntries?: number; maxKeyLength?: number }
  | { kind: 'union'; variants: readonly Schema[] };

const DEFAULT_MAX_SETTINGS_BYTES = 256 * 1024;
const MAX_DIAGNOSTICS = 128;
const INVALID = Symbol('invalid-setting');
const THINKING_LEVELS: readonly ThinkingLevel[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const RESOURCE_FIELDS = ['packages', 'extensions', 'skills', 'prompts', 'themes'] as const;
const GLOBAL_ONLY_FIELDS = ['cacheWarming', 'defaultProjectTrust', 'httpProxy', 'deviceId'] as const;

const text = (maxLength = 4_096, nonEmpty = false): Schema => ({ kind: 'string', maxLength, nonEmpty });
const bool: Schema = { kind: 'boolean' };
const integer = (minimum = 0, maximum = Number.MAX_SAFE_INTEGER): Schema => ({
  kind: 'integer', minimum, maximum,
});
const enumeration = (...values: readonly unknown[]): Schema => ({ kind: 'enum', values });
const list = (item: Schema, maxItems = 256): Schema => ({ kind: 'array', item, maxItems });
const object = (
  fields: Record<string, Schema>,
  required: readonly string[] = [],
): Schema => ({ kind: 'object', fields, required, maxProperties: Math.max(32, Object.keys(fields).length + 8) });
const record = (value: Schema, maxEntries = 512, maxKeyLength = 500): Schema => ({
  kind: 'record', value, maxEntries, maxKeyLength,
});
const union = (...variants: readonly Schema[]): Schema => ({ kind: 'union', variants });

const pathList = list(text(4_096, true));
const packageSource = union(
  text(4_096, true),
  object({
    source: text(4_096, true),
    autoload: bool,
    extensions: pathList,
    skills: pathList,
    prompts: pathList,
    themes: pathList,
  }, ['source']),
);
const compactionModelOverride = object({ reserveTokens: integer(), keepRecentTokens: integer() });
const settingsSchema = object({
  lastChangelogVersion: text(128, true),
  defaultProvider: text(128, true),
  defaultModel: text(500, true),
  defaultThinkingLevel: enumeration(...THINKING_LEVELS),
  modelThinkingLevels: record(enumeration(...THINKING_LEVELS)),
  thinkingBudgets: object({ minimal: integer(), low: integer(), medium: integer(), high: integer() }),
  enabledModels: list(text(500, true)),
  hideThinkingBlock: bool,
  notices: object({ cacheMisses: bool, cacheWarming: bool, compactionCosts: bool, reasoningDrops: bool }),
  showCacheMissNotices: bool,
  cacheWarming: enumeration('off', 'streaming', 'idle'),
  steeringMode: enumeration('all', 'one-at-a-time'),
  followUpMode: enumeration('all', 'one-at-a-time'),
  externalEditor: text(4_096, true),
  doubleEscapeAction: enumeration('tree', 'fork', 'none'),
  treeFilterMode: enumeration('default', 'no-tools', 'user-only', 'labeled-only', 'all'),
  defaultProjectTrust: enumeration('ask', 'always', 'never'),
  defaultTools: list(text(128, true)),
  codemode: object({ mode: enumeration('on', 'only'), inlineBudget: integer(0, 3_000),
    limits: object(Object.fromEntries(Object.entries(CONFIGURABLE_CODEMODE_LIMITS).map(([key, maximum]) => [key, integer(1, maximum)]))),
  }),
  sessionDir: text(4_096, true),
  compaction: object({
    enabled: bool,
    reserveTokens: integer(),
    keepRecentTokens: integer(),
    modelOverrides: record(compactionModelOverride),
  }),
  branchSummary: object({ reserveTokens: integer(), skipPrompt: bool }),
  theme: text(4_096, true),
  quietStartup: union(bool, enumeration('header')),
  tuiMode: enumeration('regular', 'fullscreen'),
  fullscreenExitOutput: enumeration('transcript', 'resume-hint'),
  fullscreenScrollbar: enumeration('auto', 'always', 'hidden'),
  fullscreenCopyOnSelect: bool,
  fullscreenWheelScrollLines: union(enumeration('auto'), integer(1, 100)),
  editorPaddingX: integer(0, 3),
  outputPad: enumeration(0, 1),
  autocompleteMaxVisible: integer(3, 20),
  showHardwareCursor: bool,
  terminal: object({
    showImages: bool,
    imageWidthCells: integer(1, 1_000),
    clearOnShrink: bool,
    showTerminalProgress: bool,
    hyperlinks: union(bool, enumeration('auto')),
    images: union(enumeration('kitty', 'iterm2', 'auto'), enumeration(false)),
    trueColor: union(bool, enumeration('auto')),
  }),
  images: object({ autoResize: bool, blockImages: bool }),
  markdown: object({ codeBlockIndent: text(128), mermaid: enumeration('off', 'final', 'streaming') }),
  transport: enumeration('auto', 'sse', 'websocket', 'websocket-cached'),
  httpProxy: text(4_096, true),
  httpIdleTimeoutMs: integer(0, 3_600_000),
  websocketConnectTimeoutMs: integer(0, 3_600_000),
  retry: object({
    enabled: bool,
    maxRetries: integer(0, 10),
    baseDelayMs: integer(0, 3_600_000),
    maxAgentDelayMs: integer(0, 3_600_000),
    provider: object({
      timeoutMs: integer(0, 3_600_000),
      maxRetries: integer(0, 10),
      maxRetryDelayMs: integer(0, 3_600_000),
    }),
  }),
  shellPath: text(4_096, true),
  shellCommandPrefix: text(100_000),
  npmCommand: list(text(4_096, true), 64),
  providerApiKeyCommands: record(text(16_384, true), 128, 64),
  packages: list(packageSource),
  extensions: pathList,
  skills: pathList,
  prompts: pathList,
  themes: pathList,
  enableSkillCommands: bool,
  collapseChangelog: bool,
  enableInstallTelemetry: bool,
  enableAnalytics: bool,
  trackingId: text(256, true),
  deviceId: text(256, true),
  warnings: object({ anthropicExtraUsage: bool }),
});

type EditorSchema = Record<string, unknown>;

function editorSchema(schema: Schema): EditorSchema {
  switch (schema.kind) {
    case 'string': return { type: 'string', ...(schema.nonEmpty ? { minLength: 1, pattern: '\\S' } : {}),
      ...(schema.maxLength === undefined ? {} : { maxLength: schema.maxLength, 'x-maxUtf16CodeUnits': schema.maxLength }) };
    case 'boolean': return { type: 'boolean' };
    case 'enum': return { enum: structuredClone(schema.values) };
    case 'integer': return { type: 'integer', minimum: schema.minimum ?? Number.MIN_SAFE_INTEGER, maximum: schema.maximum ?? Number.MAX_SAFE_INTEGER };
    case 'array': return { type: 'array', items: editorSchema(schema.item), ...(schema.maxItems === undefined ? {} : { maxItems: schema.maxItems }) };
    case 'object': return { type: 'object', additionalProperties: false,
      properties: Object.fromEntries(Object.entries(schema.fields).map(([key, value]) => [key, editorSchema(value)])),
      ...(schema.required?.length ? { required: [...schema.required] } : {}),
      ...(schema.maxProperties === undefined ? {} : { maxProperties: schema.maxProperties }) };
    case 'record': return { type: 'object', additionalProperties: editorSchema(schema.value),
      ...(schema.maxEntries === undefined ? {} : { maxProperties: schema.maxEntries }),
      ...(schema.maxKeyLength === undefined ? {} : { propertyNames: { maxLength: schema.maxKeyLength, 'x-maxUtf16CodeUnits': schema.maxKeyLength } }) };
    case 'union': return { anyOf: schema.variants.map(editorSchema) };
  }
}

/** Owned editor data, not file/trust/execution authority or a replacement for
 * recoverable native validation. Character counts cannot enforce UTF-16/bytes. */
export function getAgentSettingsEditorSchema(scope: AgentSettingsScope = 'global'): EditorSchema {
  if (scope !== 'global' && scope !== 'project') throw new Error('Settings editor schema scope is invalid.');
  const fields = (settingsSchema as Extract<Schema, { kind: 'object' }>).fields;
  const document = editorSchema(settingsSchema);
  const properties = document.properties as Record<string, unknown>;
  properties.queueMode = { deprecated: true, description: 'Legacy steeringMode; ignored when steeringMode is present.' };
  properties.websockets = { deprecated: true, description: 'Legacy boolean true/false maps to websocket/sse if transport is absent; other values are ignored.' };
  const legacySkills = editorSchema(object({ customDirectories: pathList, enableSkillCommands: bool }, ['customDirectories']));
  // Migration discards unrelated legacy-object fields before native validation.
  legacySkills.additionalProperties = true;
  delete legacySkills.maxProperties;
  const legacyFields = legacySkills.properties as Record<string, unknown>;
  legacyFields.enableSkillCommands = {};
  properties.skills = { anyOf: [editorSchema(pathList), { ...legacySkills, deprecated: true }] };
  const retry = properties.retry as EditorSchema;
  const retryProperties = retry.properties as Record<string, unknown>;
  retryProperties.maxDelayMs = { deprecated: true, description: 'Legacy provider.maxRetryDelayMs; the modern provider value takes precedence.' };
  retry.allOf = [{ if: { required: ['provider'], properties: { provider: { type: 'object', properties: { maxRetryDelayMs: {} }, required: ['maxRetryDelayMs'] } } },
    then: { properties: { maxDelayMs: { type: 'number' } } },
    else: { properties: { maxDelayMs: editorSchema(integer(0, 3_600_000)) } } }];
  (properties.npmCommand as EditorSchema).minItems = 1;
  const credentialCommands = properties.providerApiKeyCommands as EditorSchema;
  (credentialCommands.propertyNames as EditorSchema).pattern = '^\\s*[A-Za-z0-9][A-Za-z0-9._-]*\\s*$';
  // URL parsing/normalization stays native. Do not pretend this lexical aid is a
  // URL parser, a proxy approval or permission to execute credential commands.
  (properties.httpProxy as EditorSchema).description = 'Global-only HTTP(S) proxy URL without a fragment; native URL parsing and secret handling remain authoritative.';
  if (scope === 'project') for (const field of GLOBAL_ONLY_FIELDS) properties[field] = false;
  return { $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: `urn:ai-harness:schemas:settings:${scope}:1`, title: `AiHarness ${scope} agent settings`,
    description: 'Canonical editor shape for native settings.json, including supported legacy forms. Native loading separately enforces stable UTF-8/UTF-16 bounds, project trust, URL parsing, normalized command identifiers and recoverable diagnostics; validation never executes commands or grants access. The editor may flag malformed legacy values salvaged or discarded by migration; it never tightens native loading. Host defaults are not file values.',
    'x-maxUtf8Bytes': DEFAULT_MAX_SETTINGS_BYTES, ...document,
    allOf: [
      { if: { properties: { steeringMode: {} }, required: ['steeringMode'] }, then: {}, else: { properties: { queueMode: editorSchema(fields.steeringMode!) } } },
      { if: { properties: { enableSkillCommands: {} }, required: ['enableSkillCommands'] }, then: {}, else: { properties: { skills: { anyOf: [editorSchema(pathList),
        { type: 'object', properties: { enableSkillCommands: { type: 'boolean' } } }] } } } },
    ],
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function matchesSchema(value: unknown, schema: Schema): boolean {
  switch (schema.kind) {
    case 'string': return typeof value === 'string'
      && (!schema.nonEmpty || value.trim().length > 0)
      && (schema.maxLength === undefined || value.length <= schema.maxLength);
    case 'boolean': return typeof value === 'boolean';
    case 'enum': return schema.values.some(candidate => Object.is(candidate, value));
    case 'integer': return typeof value === 'number' && Number.isSafeInteger(value)
      && value >= (schema.minimum ?? Number.MIN_SAFE_INTEGER)
      && value <= (schema.maximum ?? Number.MAX_SAFE_INTEGER);
    case 'array': return Array.isArray(value)
      && value.length <= (schema.maxItems ?? Number.MAX_SAFE_INTEGER)
      && value.every(item => matchesSchema(item, schema.item));
    case 'object': return isObject(value)
      && Object.keys(value).length <= (schema.maxProperties ?? Number.MAX_SAFE_INTEGER)
      && (schema.required ?? []).every(key => Object.hasOwn(value, key))
      && Object.entries(value).every(([key, item]) => schema.fields[key] !== undefined
        && matchesSchema(item, schema.fields[key]!));
    case 'record': return isObject(value)
      && Object.keys(value).length <= (schema.maxEntries ?? Number.MAX_SAFE_INTEGER)
      && Object.entries(value).every(([key, item]) => key.length <= (schema.maxKeyLength ?? Number.MAX_SAFE_INTEGER)
        && matchesSchema(item, schema.value));
    case 'union': return schema.variants.some(variant => matchesSchema(value, variant));
  }
}

function schemaDescription(schema: Schema): string {
  switch (schema.kind) {
    case 'string': return schema.nonEmpty ? 'a non-empty string' : 'a string';
    case 'boolean': return 'a boolean';
    case 'enum': return `one of ${schema.values.map(value => JSON.stringify(value)).join(', ')}`;
    case 'integer': return `a safe integer from ${schema.minimum ?? Number.MIN_SAFE_INTEGER} to ${schema.maximum ?? Number.MAX_SAFE_INTEGER}`;
    case 'array': return 'an array with valid entries';
    case 'object': return 'an object with documented fields';
    case 'record': return 'an object with valid entries';
    case 'union': return schema.variants.map(schemaDescription).join(' or ');
  }
}

function addDiagnostic(
  diagnostics: AgentSettingsDiagnostic[],
  diagnostic: AgentSettingsDiagnostic,
): void {
  if (diagnostics.length < MAX_DIAGNOSTICS) diagnostics.push(diagnostic);
}

function validateValue(
  value: unknown,
  schema: Schema,
  setting: string,
  scope: AgentSettingsScope,
  filePath: string,
  diagnostics: AgentSettingsDiagnostic[],
): unknown | typeof INVALID {
  const invalid = (): typeof INVALID => {
    addDiagnostic(diagnostics, {
      scope,
      path: filePath,
      ...(setting ? { setting } : {}),
      message: `Invalid setting "${setting || '<root>'}": expected ${schemaDescription(schema)}.`,
    });
    return INVALID;
  };

  if (schema.kind === 'object') {
    if (!isObject(value) || Object.keys(value).length > (schema.maxProperties ?? Number.MAX_SAFE_INTEGER)
      || !(schema.required ?? []).every(key => Object.hasOwn(value, key))) return invalid();
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const childSetting = setting ? `${setting}.${key}` : key;
      const childSchema = schema.fields[key];
      if (!childSchema) {
        addDiagnostic(diagnostics, {
          scope,
          path: filePath,
          setting: childSetting,
          message: `Unknown setting "${childSetting}" was ignored.`,
        });
        continue;
      }
      const validated = validateValue(item, childSchema, childSetting, scope, filePath, diagnostics);
      if (validated !== INVALID) result[key] = validated;
    }
    return result;
  }
  if (schema.kind === 'record') {
    if (!isObject(value) || Object.keys(value).length > (schema.maxEntries ?? Number.MAX_SAFE_INTEGER)) return invalid();
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [key, item] of Object.entries(value)) {
      if (key.length > (schema.maxKeyLength ?? Number.MAX_SAFE_INTEGER)) {
        addDiagnostic(diagnostics, {
          scope,
          path: filePath,
          setting,
          message: `Invalid setting "${setting}": a key exceeds the configured length limit.`,
        });
        continue;
      }
      const validated = validateValue(item, schema.value, `${setting}.${key}`, scope, filePath, diagnostics);
      if (validated !== INVALID) Object.defineProperty(result, key, {
        value: validated, enumerable: true, configurable: true, writable: true,
      });
    }
    return result;
  }
  if (schema.kind === 'union') {
    const variant = schema.variants.find(candidate => matchesSchema(value, candidate));
    return variant ? validateValue(value, variant, setting, scope, filePath, diagnostics) : invalid();
  }
  if (!matchesSchema(value, schema)) return invalid();
  if (schema.kind === 'array') return structuredClone(value);
  return value;
}

function migrateSettings(input: Record<string, unknown>): Record<string, unknown> {
  const settings = { ...input };
  if (settings.steeringMode === undefined && settings.queueMode !== undefined) {
    settings.steeringMode = settings.queueMode;
  }
  delete settings.queueMode;
  if (settings.transport === undefined && typeof settings.websockets === 'boolean') {
    settings.transport = settings.websockets ? 'websocket' : 'sse';
  }
  delete settings.websockets;
  if (isObject(settings.skills) && !Array.isArray(settings.skills)) {
    const legacy = settings.skills;
    if (settings.enableSkillCommands === undefined && legacy.enableSkillCommands !== undefined) {
      settings.enableSkillCommands = legacy.enableSkillCommands;
    }
    settings.skills = Array.isArray(legacy.customDirectories) ? legacy.customDirectories : undefined;
  }
  if (isObject(settings.retry) && typeof settings.retry.maxDelayMs === 'number') {
    const retry = { ...settings.retry };
    const provider = isObject(retry.provider) ? { ...retry.provider } : {};
    if (provider.maxRetryDelayMs === undefined) provider.maxRetryDelayMs = retry.maxDelayMs;
    delete retry.maxDelayMs;
    retry.provider = provider;
    settings.retry = retry;
  }
  return settings;
}

function validateSettings(
  input: Record<string, unknown>,
  scope: AgentSettingsScope,
  filePath: string,
  diagnostics: AgentSettingsDiagnostic[],
): AgentSettings {
  const migrated = migrateSettings(input);
  const validated = validateValue(migrated, settingsSchema, '', scope, filePath, diagnostics);
  if (validated === INVALID) return {};
  const settings = validated as AgentSettings;
  const legacy = settings.showCacheMissNotices;
  if (legacy !== undefined) {
    settings.notices = { cacheMisses: legacy, cacheWarming: legacy, compactionCosts: legacy, reasoningDrops: legacy, ...settings.notices };
  }
  if (settings.httpProxy !== undefined) {
    try {
      const proxy = new URL(settings.httpProxy);
      if (!['http:', 'https:'].includes(proxy.protocol) || proxy.hash) throw new Error('invalid');
      settings.httpProxy = proxy.toString();
    } catch {
      delete settings.httpProxy;
      addDiagnostic(diagnostics, {
        scope,
        path: filePath,
        setting: 'httpProxy',
        message: 'Invalid setting "httpProxy": expected an HTTP(S) URL without a fragment.',
      });
    }
  }
  if (settings.npmCommand?.length === 0) {
    delete settings.npmCommand;
    addDiagnostic(diagnostics, {
      scope,
      path: filePath,
      setting: 'npmCommand',
      message: 'Invalid setting "npmCommand": expected a non-empty command array.',
    });
  }
  if (settings.providerApiKeyCommands) {
    const commands: Record<string, string> = {};
    for (const [provider, command] of Object.entries(settings.providerApiKeyCommands)) {
      const normalized = provider.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(normalized)) {
        addDiagnostic(diagnostics, {
          scope,
          path: filePath,
          setting: `providerApiKeyCommands.${provider}`,
          message: 'Invalid provider credential command identifier.',
        });
        continue;
      }
      commands[normalized] = command;
    }
    settings.providerApiKeyCommands = commands;
  }
  return settings;
}

async function readBoundedSettingsFile(filePath: string, maxBytes: number): Promise<Record<string, unknown> | undefined> {
  const absolute = path.resolve(filePath);
  const parsedPath = path.parse(absolute);
  let current = parsedPath.root;
  for (const component of path.dirname(absolute).slice(parsedPath.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    try {
      const parent = await lstat(current);
      if (!parent.isDirectory() || parent.isSymbolicLink()) {
        throw new Error('Settings source parent directories cannot be symbolic links.');
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }
  let before;
  try {
    before = await lstat(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  if (before.isSymbolicLink() || !before.isFile() || before.nlink > 1) {
    throw new Error('Settings source must be a regular file and cannot be a symbolic link.');
  }
  if (before.size > maxBytes) throw new Error(`Settings source exceeds the ${maxBytes} byte limit.`);

  const parentPath = path.dirname(absolute);
  const parentBefore = await lstat(parentPath);
  const parentHandle = await open(
    parentPath,
    fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_DIRECTORY ?? 0),
  );
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const parentOpened = await parentHandle.stat();
    if (!parentOpened.isDirectory() || parentOpened.dev !== parentBefore.dev || parentOpened.ino !== parentBefore.ino) {
      throw new Error('Settings source parent changed while it was being opened.');
    }
    const anchoredPath = process.platform === 'linux'
      ? `/proc/self/fd/${parentHandle.fd}/${path.basename(absolute)}`
      : absolute;
    handle = await open(
      anchoredPath,
      fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
    );
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino
      || opened.size !== before.size || opened.mtimeMs !== before.mtimeMs || opened.ctimeMs !== before.ctimeMs) {
      throw new Error('Settings source changed while it was being opened.');
    }
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes + 1 - total));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) throw new Error(`Settings source exceeds the ${maxBytes} byte limit.`);
      chunks.push(buffer.subarray(0, bytesRead));
    }
    const after = await handle.stat();
    if (after.dev !== opened.dev || after.ino !== opened.ino || after.size !== opened.size
      || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) {
      throw new Error('Settings source changed while it was being read.');
    }
    const bytes = Buffer.concat(chunks, total);
    if (bytes.includes(0)) throw new Error('Settings source must be UTF-8 text, not binary data.');
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
    } catch {
      throw new Error('Settings source is not valid UTF-8 text.');
    }
    let parsed: unknown;
    try { parsed = JSON.parse(content); }
    catch { throw new Error('Settings source is not valid JSON.'); }
    if (!isObject(parsed)) throw new Error('Settings source root must be a JSON object.');
    return parsed;
  } finally {
    await handle?.close().catch(() => undefined);
    await parentHandle.close().catch(() => undefined);
  }
}

async function loadLayer(
  scope: AgentSettingsScope,
  filePath: string,
  maxBytes: number,
  diagnostics: AgentSettingsDiagnostic[],
): Promise<AgentSettings> {
  try {
    const parsed = await readBoundedSettingsFile(filePath, maxBytes);
    return parsed ? validateSettings(parsed, scope, filePath, diagnostics) : {};
  } catch (error) {
    addDiagnostic(diagnostics, {
      scope,
      path: filePath,
      message: error instanceof Error ? error.message : String(error),
    });
    return {};
  }
}

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function deepMerge(base: Record<string, unknown>, overrides: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...cloneValue(base) };
  for (const [key, value] of Object.entries(overrides)) {
    const inherited = Object.hasOwn(result, key) ? result[key] : undefined;
    Object.defineProperty(result, key, {
      value: isObject(inherited) && isObject(value)
        ? deepMerge(inherited, value)
        : cloneValue(value),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}

function onlyToolModifiers(entries: readonly string[]): boolean {
  return entries.every(entry => entry.startsWith('+') || entry.startsWith('-'));
}

/** Merge validated global/project layers using the agent object and resource-list rules. */
export function mergeAgentSettings(globalSettings: AgentSettings, projectSettings: AgentSettings): AgentSettings {
  const merged = deepMerge(
    globalSettings as Record<string, unknown>,
    projectSettings as Record<string, unknown>,
  ) as AgentSettings;
  for (const field of RESOURCE_FIELDS) {
    const globalValue = globalSettings[field];
    const projectValue = projectSettings[field];
    if (globalValue !== undefined || projectValue !== undefined) {
      Object.assign(merged, { [field]: [...(globalValue ?? []), ...(projectValue ?? [])] });
    }
  }
  if (projectSettings.defaultTools !== undefined) {
    merged.defaultTools = onlyToolModifiers(projectSettings.defaultTools)
      ? [...(globalSettings.defaultTools ?? []), ...projectSettings.defaultTools]
      : [...projectSettings.defaultTools];
  }
  return merged;
}

function hasOwnPath(value: unknown, segments: readonly string[]): boolean {
  let current = value;
  for (const segment of segments) {
    if (!isObject(current) || !Object.hasOwn(current, segment)) return false;
    current = current[segment];
  }
  return true;
}

function collectLeafPaths(value: unknown, prefix: string[] = [], output: string[][] = []): string[][] {
  if (isObject(value) && Object.keys(value).length > 0) {
    for (const [key, child] of Object.entries(value)) collectLeafPaths(child, [...prefix, key], output);
  } else {
    output.push(prefix);
  }
  return output;
}

function buildProvenance(
  settings: AgentSettings,
  globalSettings: AgentSettings,
  projectSettings: AgentSettings,
  paths: Record<AgentSettingsScope, string>,
): Record<string, AgentSettingProvenance> {
  const provenance: Record<string, AgentSettingProvenance> = {};
  for (const segments of collectLeafPaths(settings)) {
    if (!segments.length) continue;
    const top = segments[0]! as keyof AgentSettings;
    const global = hasOwnPath(globalSettings, segments);
    const project = hasOwnPath(projectSettings, segments);
    const mergedList = (RESOURCE_FIELDS as readonly string[]).includes(top)
      || (top === 'defaultTools' && projectSettings.defaultTools !== undefined
        && onlyToolModifiers(projectSettings.defaultTools));
    const scopes: AgentSettingsScope[] = mergedList
      ? [...(global ? ['global' as const] : []), ...(project ? ['project' as const] : [])]
      : project ? ['project'] : global ? ['global'] : [];
    if (scopes.length) {
      provenance[segments.join('.')] = { scopes, paths: scopes.map(scope => paths[scope]) };
    }
  }
  return provenance;
}

function pathIsInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

/**
 * Load bounded agent settings without creating files. Project files are never opened
 * until the caller has resolved canonical project trust. A custom global directory
 * located inside the project is project-controlled and receives the same gate.
 */
export async function loadAgentSettings(options: LoadAgentSettingsOptions): Promise<ResolvedAgentSettings> {
  const cwd = path.resolve(options.cwd);
  const homeDir = options.homeDir ?? os.homedir();
  const configuredValue = options.agentDir ?? process.env.AI_HARNESS_AGENT_DIR;
  const configuredAgentDir = resolveAgentDirectory(configuredValue, homeDir);
  const projectTrusted = options.projectTrusted === true;
  // An environment/configured "global" directory below the workspace is still
  // controlled by that project. Before trust, fall back to the real user scope
  // rather than opening settings, credentials, plugins, themes or prompts there.
  const agentDir = projectTrusted || options.agentDirTrusted === true
    ? configuredAgentDir
    : resolvePreTrustAgentDirectory(cwd, options.agentDir, homeDir);
  const maxBytes = options.maxFileBytes ?? DEFAULT_MAX_SETTINGS_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 1024 * 1024) {
    throw new Error('maxFileBytes must be a positive safe integer no larger than 1 MiB.');
  }
  const agentDirTrusted = options.agentDirTrusted === true
    || projectTrusted
    || !pathIsInside(cwd, agentDir);
  const paths = {
    global: path.join(agentDir, 'settings.json'),
    project: options.projectSettingsPath === undefined
      ? path.join(cwd, '.ai-harness', 'settings.json')
      : resolveAgentSettingsPath(options.projectSettingsPath, cwd, homeDir),
  };
  const diagnostics: AgentSettingsDiagnostic[] = [];
  const globalSettings = agentDirTrusted
    ? await loadLayer('global', paths.global, maxBytes, diagnostics)
    : {};
  let projectSettings: AgentSettings = {};
  if (projectTrusted) {
    projectSettings = await loadLayer('project', paths.project, maxBytes, diagnostics);
    for (const field of GLOBAL_ONLY_FIELDS) {
      if (projectSettings[field] !== undefined) {
        delete projectSettings[field];
        addDiagnostic(diagnostics, {
          scope: 'project',
          path: paths.project,
          setting: field,
          message: `Project setting "${field}" was ignored because it is global-only.`,
        });
      }
    }
  }
  const settings = mergeAgentSettings(globalSettings, projectSettings);
  return {
    agentDir,
    agentDirTrusted,
    cwd,
    projectTrusted,
    paths,
    globalSettings: cloneValue(globalSettings),
    projectSettings: cloneValue(projectSettings),
    settings: cloneValue(settings),
    provenance: buildProvenance(settings, globalSettings, projectSettings, paths),
    diagnostics,
  };
}

/** Resolve defaultTools modifiers against the built-in default declaration. */
export function resolveAgentDefaultTools(
  entries: readonly string[] | undefined,
  defaults: readonly string[],
): string[] | undefined {
  if (entries === undefined) return undefined;
  const plain = entries.filter(entry => !entry.startsWith('+') && !entry.startsWith('-'));
  const selected = plain.length > 0 || entries.length === 0 ? [...plain] : [...defaults];
  for (const entry of entries) {
    const operation = entry[0];
    if (operation !== '+' && operation !== '-') continue;
    const name = entry.slice(1);
    if (!name) continue;
    const index = selected.indexOf(name);
    if (operation === '+' && index < 0) selected.push(name);
    if (operation === '-' && index >= 0) selected.splice(index, 1);
  }
  return selected;
}

export function resolveAgentCompactionSettings(
  settings: AgentSettings,
  provider?: string,
  model?: string,
): { enabled: boolean; reserveTokens: number; keepRecentTokens: number } {
  const override = provider && model ? settings.compaction?.modelOverrides?.[`${provider}/${model}`] : undefined;
  return {
    enabled: settings.compaction?.enabled ?? true,
    reserveTokens: override?.reserveTokens ?? settings.compaction?.reserveTokens ?? 16_384,
    keepRecentTokens: override?.keepRecentTokens ?? settings.compaction?.keepRecentTokens ?? 20_000,
  };
}

/** Resolve passive adapter-owned limits, retaining legacy aliases/fallback and synthetic mock policy. */
export function resolveAgentCompactionContextWindow(
  provider?: string, model?: string, source?: Pick<AiProvider, 'getPublishedModels' | 'getModelApi'>,
): number | undefined {
  if (provider !== undefined && typeof provider !== 'string' || model !== undefined && typeof model !== 'string') {
    throw new Error('Compaction model identity is invalid.');
  }
  if (!provider) return undefined;
  return (model ? getProviderPublishedModel(provider, model, source)?.contextWindow : undefined)
    ?? (provider === 'mock' ? undefined : 128_000);
}

export function resolveAgentThinkingLevel(
  settings: AgentSettings,
  provider?: string,
  model?: string,
): ThinkingLevel | undefined {
  return (provider && model ? settings.modelThinkingLevels?.[`${provider}/${model}`] : undefined)
    ?? settings.defaultThinkingLevel;
}

/** Resolve bounded provider network defaults independently from agent-level retry. */
export function resolveAgentProviderNetworkSettings(settings: AgentSettings): AgentProviderNetworkSettings {
  const httpIdleTimeoutMs = settings.httpIdleTimeoutMs ?? 300_000;
  return {
    transport: settings.transport ?? 'auto',
    ...(settings.httpProxy ? { httpProxy: settings.httpProxy } : {}),
    httpIdleTimeoutMs,
    websocketConnectTimeoutMs: settings.websocketConnectTimeoutMs ?? 15_000,
    requestTimeoutMs: settings.retry?.provider?.timeoutMs ?? httpIdleTimeoutMs,
    maxRetries: settings.retry?.provider?.maxRetries ?? 0,
    maxRetryDelayMs: settings.retry?.provider?.maxRetryDelayMs ?? 60_000,
  };
}

function expandHome(value: string, homeDir: string): string {
  if (value === '~') return homeDir;
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(homeDir, value.slice(2));
  return value;
}

/** Resolve one configured path relative to the working directory. */
export function resolveAgentSettingsPath(value: string, cwd: string, homeDir = os.homedir()): string {
  return path.resolve(cwd, expandHome(value, homeDir));
}

export type AgentResourcePathField = 'extensions' | 'skills' | 'prompts' | 'themes';

function resolveResourceEntry(entry: string, base: string, homeDir: string): string {
  const marker = entry[0] === '+' || entry[0] === '-' || entry[0] === '!' ? entry[0] : '';
  const value = marker ? entry.slice(1) : entry;
  if (value.startsWith('builtin:')) return entry;
  const resolved = path.resolve(base, expandHome(value, homeDir));
  return `${marker}${resolved}`;
}

/** Apply ordered exact/glob exclusions to already resolved resource entries. */
export function selectAgentResourcePaths(entries: readonly string[]): string[] {
  const selected: string[] = [];
  for (const entry of entries) {
    const marker = entry[0] === '+' || entry[0] === '-' || entry[0] === '!' ? entry[0] : '';
    const value = marker ? entry.slice(1) : entry;
    if (!value) continue;
    if (marker === '-' || marker === '!') {
      const matches = marker === '!' ? compileFileGlob(value) : (candidate: string) => candidate === value;
      for (let index = selected.length - 1; index >= 0; index--) {
        if (matches(selected[index]!)) selected.splice(index, 1);
      }
    } else if (!selected.includes(value)) {
      selected.push(value);
    }
  }
  return selected;
}

/** Preserve literal declaring directories separately from Markdown selector syntax.
 * Legacy resolveAgentResourcePaths stays available with its unchanged string ABI. */
export function resolveAgentResourceSelectors(
  resolved: ResolvedAgentSettings,
  field: 'skills' | 'prompts',
  homeDir = os.homedir(),
  scope: AgentSettingsScope | 'all' = 'all',
): ResourceFileSelector[] {
  const entries = (values: readonly string[] | undefined, baseDir: string): ResourceFileSelector[] => (values ?? []).map(raw => {
    const marker = /^[+!-]/u.test(raw) ? raw[0]! : '';
    const value = marker ? raw.slice(1) : raw;
    const home = value === '~' || value.startsWith('~/') || value.startsWith('~\\');
    const pattern = home ? (value === '~' ? '.' : value.slice(2)) : value;
    return { pattern: `${marker}${pattern}`, baseDir: path.resolve(home ? homeDir : baseDir) };
  });
  return [
    ...(scope !== 'project' && resolved.agentDirTrusted ? entries(resolved.globalSettings[field], resolved.agentDir) : []),
    ...(scope !== 'global' && resolved.projectTrusted ? entries(resolved.projectSettings[field], path.dirname(resolved.paths.project)) : []),
  ];
}

/** Resolve resource paths from their layer-specific base directories without crossing trust. */
export function resolveAgentResourcePaths(
  resolved: ResolvedAgentSettings,
  field: AgentResourcePathField,
  homeDir = os.homedir(),
  scope: AgentSettingsScope | 'all' = 'all',
): string[] {
  return [
    ...(scope !== 'project' ? (resolved.globalSettings[field] ?? []).map(entry => (
      resolveResourceEntry(entry, resolved.agentDir, homeDir)
    )) : []),
    ...(scope !== 'global' && resolved.projectTrusted ? (resolved.projectSettings[field] ?? []).map(entry => (
      resolveResourceEntry(entry, path.dirname(resolved.paths.project), homeDir)
    )) : []),
  ];
}
