// ============================================================
// API Service Layer - Connects React frontend to Express backend
// Handles: detached agents, sessions, workspaces and provider config
// ============================================================

import type {
  AgentEvent,
  AgentRunSnapshot,
  AgentStateSnapshot,
  TerminalComponentInput,
  ExtensionInteractionSnapshot,
  CustomModelDefinition,
  CustomProviderDefinition,
  EffectiveConfiguration,
  GitWorktree,
  Message,
  McpConfigInventory,
  ModelCatalog,
  PluginCatalog,
  PluginReleaseNotesStatus,
  PluginEnableBatchResult,
  PluginEnableChange,
  PluginReloadResult,
  PluginScope,
  PluginUpdateResult,
  ProjectTrustStatus,
  ProviderAuthStatus,
  SkillCatalog,
  SkillRegistry,
  SkillRegistryEntry,
  SerializedSession,
  Session,
  ShellCommandEvent,
  ShellCommandSnapshot,
  SubagentConfiguration,
  SubagentProfile,
  SubagentRunSnapshot,
  ToolSettings,
  WorkspaceDescriptor,
} from '@ai-harness/core';

import { apiFetch, authenticateXhr, boundedSseRecords, setAuthToken } from './api-transport';
export { apiFetch, boundedSseRecords, setAuthToken } from './api-transport';

const API_BASE = '/api';

export interface WebAuthStatus {
  required: boolean;
  authenticated: boolean;
  basicAuthAvailable?: true;
  role?: 'anonymous' | 'user' | 'admin';
  expiresAt?: string;
}

export async function getWebAuthStatus(): Promise<ApiResponse<WebAuthStatus>> {
  try {
    const response = await fetch(`${API_BASE}/auth/status`, { credentials: 'same-origin' });
    const data = await response.json().catch(() => ({})) as WebAuthStatus & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Authentication status failed' };
  }
}

export async function loginWeb(token: string): Promise<ApiResponse<WebAuthStatus>> {
  try {
    const response = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const data = await response.json().catch(() => ({})) as WebAuthStatus & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data: { ...data, required: true } };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Login failed' };
  }
}

export async function logoutWeb(): Promise<void> {
  await fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'same-origin' });
  setAuthToken('');
}

export interface AppUpdateStatus {
  webVersion: string;
  agentVersion: string;
  checkedAt: string;
  available: boolean;
  release?: {
    version: string;
    name: string;
    url: string;
    publishedAt?: string;
    notes?: string;
  };
  error?: { code: 'disabled' | 'unavailable' | 'invalid-response'; message: string };
}

export async function getAppUpdateStatus(refresh = false): Promise<ApiResponse<AppUpdateStatus>> {
  try {
    const suffix = refresh ? '?refresh=true' : '';
    const response = await apiFetch(`${API_BASE}/app-update${suffix}`);
    const data = await response.json().catch(() => ({})) as Omit<AppUpdateStatus, 'error'> & { error?: AppUpdateStatus['error'] | string };
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${response.status}`);
    return { success: true, data: data as AppUpdateStatus };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Update check failed' };
  }
}

/** Standardized response wrapper */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export interface SessionMessagePageInfo {
  start: number;
  end: number;
  total: number;
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
  nextBefore?: string;
  nextAfter?: string;
  revision: number;
  tailMessageId?: string;
  readEpoch?: string;
  targetIndex?: number;
}

/** Session JSON contract. Dates are ISO strings until the store hydrates them. */
export interface CacheNoticeProjection {
  cacheNotices?: import('@ai-harness/core').CacheTranscriptNotice[];
  showCacheMissNotices?: boolean;
}
export type ApiSession = SerializedSession & CacheNoticeProjection & { messagePage?: SessionMessagePageInfo; activeNavigationLabel?: string;
  sideChat?: { parentSessionId: string; boundaryEntryId: string } };

export interface SessionMessagePage extends SessionMessagePageInfo, CacheNoticeProjection {
  source?: Pick<ApiSession, 'id' | 'cwd' | 'title'> & { recoveryRoot?: true };
  messages: SerializedSession['messages'];
  /** Compatibility with the first server-side pagination response. */
  hasMore?: boolean;
}

export type AgentStartResponse = {
  run: AgentRunSnapshot;
  handled?: false;
  session: ApiSession;
  workspace: WorkspaceDescriptor;
} | {handled:true;run?:never;session:ApiSession;workspace:WorkspaceDescriptor};

export interface AgentStateResponse extends AgentStateSnapshot {
  session: ApiSession;
  visibleCustom?:{cwd:string;items:Array<{id:string;text:string}>};
  widgets?:ExtensionWidget[];
}

export interface WorkspaceBrowseResponse {
  cwd: string;
  parent?: string;
  entries: Array<{ name: string; path: string; isDirectory: boolean; isSymbolicLink: boolean }>;
  truncated?: boolean;
}

export interface FileManagerAvailability {
  available: boolean;
  reason?: 'remote-request' | 'unsupported-platform';
}

/** Provider configuration from backend */
export interface ApiProvider {
  type: string;
  configured: boolean;
}

/** Resolve non-secret settings and their winning scope for the active context. */
export async function getEffectiveConfiguration(
  projectId?: string,
  sessionId?: string,
): Promise<ApiResponse<EffectiveConfiguration>> {
  try {
    const query = new URLSearchParams();
    if (projectId) query.set('projectId', projectId);
    if (sessionId) query.set('sessionId', sessionId);
    const response = await apiFetch(`${API_BASE}/configuration/effective${query.size ? `?${query}` : ''}`);
    const data = await response.json().catch(() => ({})) as EffectiveConfiguration & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load effective configuration' };
  }
}

// ===================================================================
// Detached agent API - survives browser navigation and reconnects by sequence
// ===================================================================

export async function startAgentRun(input: {
  sessionId?: string;
  expectedActiveLeafId?: string | null;
  expectedTreeRevision?: string;
  sessionQuotes?: import('@ai-harness/core').SessionQuoteSelection[];
  cwd?: string;
  provider?: string;
  input: string;
  blocks?: Message['blocks'];
  model?: string;
  thinking?: string;
  toolPreset?: string;
  autoCompaction?: boolean;
  settingOverrides?: Array<'model' | 'thinking' | 'toolPreset' | 'autoCompaction'>;
}, signal?: AbortSignal): Promise<ApiResponse<AgentStartResponse>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/runs`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as AgentStartResponse & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to start agent' };
  }
}

export async function getAgentState(sessionId: string, messageLimit = 80, visibleCustom = false, signal?: AbortSignal): Promise<ApiResponse<AgentStateResponse>> {
  try {
    const params = new URLSearchParams({ messageLimit: String(messageLimit), ...(visibleCustom?{visibleCustom:'true',widgets:'true'}:{}) });
    const response = await apiFetch(`${API_BASE}/agent/sessions/${encodeURIComponent(sessionId)}/state?${params}`, { signal });
    const data = await response.json().catch(() => ({})) as AgentStateResponse & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load agent state' };
  }
}

export async function listRunningAgentRuns(signal?: AbortSignal): Promise<ApiResponse<AgentRunSnapshot[]>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/running`, { signal });
    const data = await response.json().catch(() => []) as AgentRunSnapshot[] & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load running agents' };
  }
}

export async function getAgentRun(runId: string, signal?: AbortSignal): Promise<ApiResponse<AgentRunSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/runs/${encodeURIComponent(runId)}`, { signal });
    const data = await response.json().catch(() => ({})) as AgentRunSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load agent run' };
  }
}

export async function stopAgentRun(runId: string): Promise<ApiResponse<AgentRunSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/runs/${encodeURIComponent(runId)}/stop`, { method: 'POST' });
    const data = await response.json().catch(() => ({})) as AgentRunSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to stop agent' };
  }
}

export async function enqueueAgentMessage(
  runId: string,
  kind: 'steer' | 'follow-up',
  content: string,
  blocks?: Message['blocks'],
): Promise<ApiResponse<AgentRunSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/runs/${encodeURIComponent(runId)}/queue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, content, blocks }),
    });
    const data = await response.json().catch(() => ({})) as AgentRunSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to queue message' };
  }
}

export type CommandSnapshot = ShellCommandSnapshot;

export type CommandEvent = Omit<ShellCommandEvent, 'data'> & {
  data: { stream?: string; chunk?: string; truncated?: boolean; exitCode?: number; message?: string };
};

export interface PaletteItem {
  name: string;
  description: string;
  usage?: string;
  source: 'builtin' | 'extension' | 'prompt' | 'skill';
  completionId?: string;
}

export async function getAgentPalette(cwd?: string, projectId?: string, sessionId?: string): Promise<ApiResponse<PaletteItem[]>> {
  try {
    const query = new URLSearchParams();
    if (cwd) query.set('cwd', cwd);
    if (projectId) query.set('projectId', projectId);
    if (sessionId) query.set('sessionId', sessionId);
    const response = await apiFetch(`${API_BASE}/agent/palette${query.size ? `?${query}` : ''}`);
    const data = await response.json().catch(() => []) as PaletteItem[];
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load commands' };
  }
}

export async function reloadAgentResources(input: { cwd?: string; projectId?: string } = {}): Promise<ApiResponse<{
  generation: number;
  loadedExtensions: string[];
  committed?: boolean;
  packageWarnings?: Array<{source:string;reason:string}>;
  errors: Array<{ path: string; message: string }>;
}>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/reload`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as {
      generation: number; loadedExtensions: string[]; errors: Array<{ path: string; message: string }>; error?: string;
    };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Resource reload failed' };
  }
}

export async function getPaletteResource(
  source: 'prompt' | 'skill',
  name: string,
  cwd?: string,
  projectId?: string,
): Promise<ApiResponse<{ content: string; source: string }>> {
  try {
    const query = new URLSearchParams();
    if (cwd) query.set('cwd', cwd);
    if (projectId) query.set('projectId', projectId);
    const response = await apiFetch(`${API_BASE}/agent/palette/${source}/${encodeURIComponent(name)}${query.size ? `?${query}` : ''}`);
    const data = await response.json().catch(() => ({})) as { content: string; source: string; error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Palette resource failed' };
  }
}

export interface AgentCapabilities {
  systemPrompt: string;
  promptInspection?: {
    sessionId: string;
    observedAt: string;
    configured: string;
    resolvedPreview: string;
    historical?: { stage: 'post-hook-pre-dispatch'; branchLeafId: string | null; provider: string; model: string | null; systemPrompt: string };
  };
  toolPreset: string;
  tools: Array<{ name: string; description: string; parameters: Record<string, unknown>; extensionId: string }>;
}

export interface ExtensionWidget {
  name: string;
  placement: 'header' | 'status';
  content: string;
  extensionId: string;
}

export async function getExtensionWidgets(sessionId: string): Promise<ApiResponse<ExtensionWidget[]>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/sessions/${encodeURIComponent(sessionId)}/extensions`);
    const data = await response.json().catch(() => []) as ExtensionWidget[] & { error?: string };
    if (!response.ok) throw new Error((data as { error?: string }).error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load extension widgets' };
  }
}

export async function completeExtensionArgument(sessionId: string, name: string, draft: {
  cwd: string; completionId: string; text: string; cursor: number;
}, signal: AbortSignal): Promise<string | undefined> {
  const response = await apiFetch(`${API_BASE}/agent/sessions/${encodeURIComponent(sessionId)}/command-completion/${encodeURIComponent(name)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft), signal,
  }).catch(() => undefined);
  if (response?.status !== 200) return;
  const data = await response.json().catch(() => undefined);
  const value = data?.insertion;
  return typeof value === 'string' && value.length <= 4096 && new TextEncoder().encode(value).length <= 4096
    && !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/u.test(value) ? value : undefined;
}

interface CommandReply { output:string; extensionsReloaded?:true; titleIntent?: {sessionId:string; cwd:string; text:string}; draftIntent?: {sessionId:string; cwd:string; text:string; kind?:'paste'}; viewSwitch?: {sessionId:string; cwd:string; targetId:string; text?:string} }

export async function runExtensionCommand(
  sessionId: string,
  name: string,
  args: string,
  acceptViewIntents = false,
): Promise<ApiResponse<CommandReply>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/sessions/${encodeURIComponent(sessionId)}/commands/${encodeURIComponent(name)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ args, ...(acceptViewIntents ? {acceptDraftText:true,acceptEditorPaste:true,acceptViewSwitch:true,acceptViewCreate:true,acceptIdleWait:true,acceptViewTitle:true,acceptTreeNavigation:true,acceptTreeSummary:true,acceptCommandCompaction:true,acceptSessionReload:true} : {}) }),
    });
    const data = await response.json().catch(() => ({})) as CommandReply & {error?:string};
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Extension command failed' };
  }
}

/** Validate partial transport payloads before any declarative controls consume them. */
function isInteraction(value: unknown): value is ExtensionInteractionSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const request = value as Record<string, unknown>;
  const optionsValid = (options: unknown) => options === undefined || (Array.isArray(options)
    && options.every(option => option && typeof option === 'object'
      && typeof option.value === 'string' && typeof option.label === 'string'));
  return typeof request.id === 'string' && request.id.length > 0 && typeof request.title === 'string'
    && typeof request.createdAt === 'string' && ['confirm', 'input', 'select', 'editor', 'custom'].includes(String(request.kind))
    && ['message', 'placeholder', 'output'].every(key => request[key] === undefined || typeof request[key] === 'string')
    && optionsValid(request.options) && (request.fields === undefined || (Array.isArray(request.fields)
      && request.fields.every(field => field && typeof field === 'object' && typeof field.name === 'string'
        && typeof field.label === 'string' && ['text', 'textarea', 'select', 'checkbox'].includes(field.type)
        && (field.required === undefined || typeof field.required === 'boolean')
        && (field.placeholder === undefined || typeof field.placeholder === 'string') && optionsValid(field.options))));
}

/** Explicit plural (including []) wins; only absent plural uses the legacy primary. */
export function orderedExtensionRequests(run?: AgentRunSnapshot): ExtensionInteractionSnapshot[] {
  if (!run || ['completed', 'failed', 'stopped'].includes(run.phase)) return [];
  const requests = run.extensionRequests === undefined ? (run.extensionRequest ? [run.extensionRequest] : []) : run.extensionRequests;
  if (!Array.isArray(requests)) return [];
  const ordered = new Map<string, ExtensionInteractionSnapshot>();
  for (const request of requests.slice(0, 16)) if (isInteraction(request)) ordered.set(request.id, request);
  return [...ordered.values()];
}

export function reconcileInteractionSnapshot(run?: AgentRunSnapshot, closed: ReadonlySet<string> = new Set()): AgentRunSnapshot | undefined {
  if (!run) return undefined;
  const extensionRequests = orderedExtensionRequests(run).filter(request => !closed.has(request.id));
  return { ...run, extensionRequests, extensionRequest: extensionRequests[0] };
}

/** Compare session-wide sequences, not just IDs: old runs and missing-run snapshots can be stale too. */
export function isFreshInteractionSnapshot(snapshot: AgentStateSnapshot, current: AgentRunSnapshot | undefined, watermark: number): boolean {
  return !(current && snapshot.run?.id === current.id && snapshot.run.lastSequence === current.lastSequence
    && !['completed', 'failed', 'stopped'].includes(snapshot.run.phase)
    && JSON.stringify(orderedExtensionRequests(snapshot.run).map(request => request.id)) !== JSON.stringify(orderedExtensionRequests(current).map(request => request.id)))
    && Number.isSafeInteger(snapshot.lastSequence) && snapshot.lastSequence >= Math.max(watermark, current?.lastSequence ?? 0)
    && (!snapshot.run || (snapshot.run.sessionId === snapshot.sessionId
      && Number.isSafeInteger(snapshot.run.lastSequence) && snapshot.run.lastSequence >= 0 && snapshot.run.lastSequence <= snapshot.lastSequence
      && (snapshot.run.id !== current?.id || snapshot.run.lastSequence >= current.lastSequence)))
    && !(current && snapshot.run && current.id !== snapshot.run.id && snapshot.lastSequence <= current.lastSequence)
    && !(current && ['completed', 'failed', 'stopped'].includes(current.phase)
      && snapshot.run?.id === current.id && !['completed', 'failed', 'stopped'].includes(snapshot.run.phase));
}

export function extensionInteractionChanges(run: AgentRunSnapshot, data: unknown, closed: ReadonlySet<string> = new Set()): Partial<AgentRunSnapshot> {
  const event = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  let requests = orderedExtensionRequests(run);
  if (event.action === 'request' && isInteraction(event.request) && !closed.has(event.request.id)
    && !['completed', 'failed', 'stopped'].includes(run.phase)) {
    const request = event.request;
    const index = requests.findIndex(entry => entry.id === request.id);
    requests = index < 0 ? [...requests, request].slice(0, 16)
      : requests.map((entry, position) => position === index ? request : entry);
  } else if (event.action === 'resolved' && typeof event.requestId === 'string') {
    requests = requests.filter(request => request.id !== event.requestId);
  }
  return { extensionRequests: requests, extensionRequest: requests[0] };
}

/** Same-ID replacements retain only values compatible with both the old and new schema. */
export function interactionDraft(request: ExtensionInteractionSnapshot, previous?: ExtensionInteractionSnapshot, value?: unknown): unknown {
  const same = request.id === previous?.id && request.kind === previous.kind;
  if (request.kind === 'custom') {
    const values = same && value && typeof value === 'object' ? value as Record<string, unknown> : {};
    return Object.fromEntries((request.fields ?? []).map(field => {
      const old = previous?.fields?.find(entry => entry.name === field.name);
      const compatible = same && old?.type === field.type;
      const draft = compatible ? values[field.name] : undefined;
      return [field.name, field.type === 'checkbox' ? draft === true
        : field.type === 'select' ? field.options?.some(option => option.value === draft) ? draft
          : field.required ? field.options?.[0]?.value ?? '' : ''
          : typeof draft === 'string' ? draft : ''];
    }));
  }
  if (request.kind === 'select') return same && request.options?.some(option => option.value === value) ? value : request.options?.[0]?.value ?? '';
  return same && typeof value === 'string' ? value : '';
}

export async function respondToExtensionInteraction(
  sessionId: string,
  requestId: string,
  responseValue: { cancelled: boolean; value?: unknown },
  signal?: AbortSignal,
): Promise<ApiResponse<AgentRunSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/sessions/${encodeURIComponent(sessionId)}/interactions/${encodeURIComponent(requestId)}`, {
      signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(responseValue),
    });
    const data = await response.json().catch(() => ({})) as AgentRunSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Extension interaction failed' };
  }
}

export async function sendTerminalComponentInput(sessionId: string, componentId: string,
  input: TerminalComponentInput, signal?: AbortSignal): Promise<ApiResponse<AgentStateSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/sessions/${encodeURIComponent(sessionId)}/components/${encodeURIComponent(componentId)}/input`, {
      signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as AgentStateSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : 'Component input failed' }; }
}

export async function getAgentCapabilities(sessionId: string): Promise<ApiResponse<AgentCapabilities>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/sessions/${encodeURIComponent(sessionId)}/capabilities`);
    const data = await response.json().catch(() => ({})) as AgentCapabilities & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load agent capabilities' };
  }
}

export async function compactSession(input: {
  sessionId: string;
  provider: string;
  model?: string;
  instruction?: string;
  cwd?: string;
  parkPrompts?: true;
}, signal?: AbortSignal): Promise<ApiResponse<{
  session: ApiSession;
  summary: string;
  tokensBefore: number;
  tokensAfter: number;
  tokensSaved: number;
}>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/sessions/${encodeURIComponent(input.sessionId)}/compact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    });
    const data = await response.json().catch(() => ({})) as {
      session: ApiSession;
      summary: string;
      tokensBefore: number;
      tokensAfter: number;
      tokensSaved: number;
      error?: string;
    };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Compaction failed' };
  }
}

export async function startCommand(input: {
  sessionId: string;
  command: string;
  cwd: string;
  excludedFromContext: boolean;
}): Promise<ApiResponse<CommandSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as CommandSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to run command' };
  }
}

export async function cancelCommand(commandId: string): Promise<ApiResponse<CommandSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/agent/commands/${encodeURIComponent(commandId)}`, { method: 'DELETE' });
    const data = await response.json().catch(() => ({})) as CommandSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to cancel command' };
  }
}

export async function* streamCommandEvents(
  commandId: string,
  after = 0,
  signal?: AbortSignal,
): AsyncGenerator<{ snapshot?: CommandSnapshot; event?: CommandEvent }, void> {
  const response = await apiFetch(
    `${API_BASE}/agent/commands/${encodeURIComponent(commandId)}/events?after=${after}`,
    { headers: { Accept: 'text/event-stream' }, signal },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  for await (const record of boundedSseRecords(response)) {
    const parsed: unknown = JSON.parse(record.data);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Command event stream was invalid.');
    if (record.event === 'connection.ready' && 'snapshot' in parsed) {
      yield { snapshot: (parsed as { snapshot: CommandSnapshot }).snapshot };
    } else if ('sequence' in parsed) yield { event: parsed as CommandEvent };
  }
}

export async function clearAgentQueue(
  runId: string,
  kind?: 'steer' | 'follow-up',
): Promise<ApiResponse<AgentRunSnapshot>> {
  try {
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : '';
    const response = await apiFetch(`${API_BASE}/agent/runs/${encodeURIComponent(runId)}/queue${query}`, { method: 'DELETE' });
    const data = await response.json().catch(() => ({})) as AgentRunSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to clear queue' };
  }
}

export type AgentStreamRecord =
  | { type: 'connection.ready'; snapshot: AgentStateSnapshot; reset: boolean }
  | { type: 'event'; event: AgentEvent };

export async function* streamAgentEvents(
  sessionId: string,
  after = 0,
  signal?: AbortSignal,
): AsyncGenerator<AgentStreamRecord, void> {
  const response = await apiFetch(
    `${API_BASE}/agent/sessions/${encodeURIComponent(sessionId)}/events?after=${after}`,
    { headers: { Accept: 'text/event-stream' }, signal },
  );
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(payload.error || `HTTP ${response.status}`);
  }
  for await (const record of boundedSseRecords(response)) {
    const data: unknown = JSON.parse(record.data);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Agent event stream was invalid.');
    if (record.event === 'connection.ready' && 'snapshot' in data) {
      const ready = data as { snapshot: AgentStateSnapshot; reset?: boolean };
      yield { type: 'connection.ready', snapshot: ready.snapshot, reset: Boolean(ready.reset) };
    } else if ('sequence' in data) {
      yield { type: 'event', event: data as AgentEvent };
    }
  }
}

// ===================================================================
// Bounded SSE transport for detached agents, commands and terminals
// ===================================================================

// ===================================================================
// Session API - CRUD operations via backend
// ===================================================================

/** Get lightweight session summaries; message history is loaded only for the active conversation. */
export async function listSessions(cwd?: string, signal?: AbortSignal): Promise<ApiResponse<ApiSession[]>> {
  try {
    const params = new URLSearchParams({ messageLimit: '0', includeCommands: 'false' });
    if (cwd) params.set('cwd', cwd);
    const response = await apiFetch(`${API_BASE}/sessions?${params}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to load sessions' 
    };
  }
}

/** Create a new session on the server */
export async function createSession(title?: string, cwd?: string): Promise<ApiResponse<ApiSession>> {
  try {
    const response = await apiFetch(`${API_BASE}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, cwd }),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to create session' 
    };
  }
}

export interface SessionSearchResult {
  sessionId: string;
  parentSessionId?: string;
  messageId?: string;
  title?: string;
  cwd?: string;
  updatedAt: string;
  excerpt?: string;
  matchStart?: number;
  matchLength?: number;
  field: 'title' | 'content';
}

export async function searchSessions(
  query: string,
  cwd?: string,
  signal?: AbortSignal,
  scope?: 'project' | 'all',
): Promise<ApiResponse<{ query: string; count: number; truncated?: boolean; results: SessionSearchResult[] }>> {
  try {
    const params = new URLSearchParams({ q: query, syntax: 'terms' });
    if (cwd) params.set('cwd', cwd);
    if (scope) params.set('scope', scope);
    const response = await apiFetch(`${API_BASE}/sessions/search?${params}`, { signal });
    const data = await response.json().catch(() => ({})) as {
      query: string;
      count: number;
      results: SessionSearchResult[];
      error?: string;
    };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Search failed' };
  }
}

/** Get the bounded tail of a session. */
export async function getSession(sessionId: string, messageLimit = 80, signal?: AbortSignal): Promise<ApiResponse<ApiSession>> {
  try {
    const params = new URLSearchParams({ messageLimit: String(messageLimit) });
    const response = await apiFetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}?${params}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to load session'
    };
  }
}

/** Load a bounded page before a cursor or around an exact search result. */
export async function getSessionMessages(
  sessionId: string,
  options: { before?: string; around?: string; limit?: number; expectedCwd?: string; expectedParentId?: string; expectedSideParentId?: string; signal?: AbortSignal } = {},
): Promise<ApiResponse<SessionMessagePage>> {
  try {
    const params = new URLSearchParams({ limit: String(options.limit ?? 80) });
    if (options.before) params.set('before', options.before);
    if (options.around) params.set('around', options.around);
    if (options.expectedCwd !== undefined) params.set('expectedCwd', options.expectedCwd);
    if (options.expectedParentId !== undefined) params.set('expectedParentId', options.expectedParentId);
    if (options.expectedSideParentId !== undefined) params.set('expectedSideParentId', options.expectedSideParentId);
    const response = await apiFetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}/messages?${params}`, {
      signal: options.signal,
    });
    const data = await response.json().catch(() => ({})) as SessionMessagePage & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load message history' };
  }
}

export interface SessionInfo {
  id: string;
  file: string;
  cwd?: string;
  gitBranch?: string;
  createdAt: string;
  updatedAt: string;
  durationMs: number;
  counts: Record<'user' | 'assistant' | 'tool' | 'toolCalls' | 'toolResults' | 'system' | 'commands' | 'total', number>;
  usage?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number; totalTokens?: number; costUsd?: number };
  contextWindowTokens?: number;
  contextUsedTokens?: number;
  contextUtilization?: number;
  cacheHitRate?: number;
  model?: string;
  provider?: string;
}

export async function getSessionInfo(sessionId: string): Promise<ApiResponse<SessionInfo>> {
  try {
    const response = await apiFetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}/info`);
    const data = await response.json().catch(() => ({})) as SessionInfo & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load session information' };
  }
}

/** Persist a message in an existing server session. */
export async function appendSessionMessage(
  sessionId: string,
  message: { role: 'user' | 'assistant'; content: string },
): Promise<ApiResponse<{ id: string }>> {
  try {
    const response = await apiFetch(`${API_BASE}/sessions/${sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { success: true, data: await response.json() };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to persist message' };
  }
}

/** Update mutable session settings. */
export async function updateSession(
  sessionId: string,
  changes: {
    title?: string;
    model?: string | null;
    thinking?: string | null;
    toolPreset?: string | null;
    autoCompaction?: boolean | null;
    activeLeafId?: string;
  },
): Promise<ApiResponse<ApiSession>> {
  try {
    const response = await apiFetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    });
    const data = await response.json().catch(() => ({})) as ApiSession & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to update session' };
  }
}

export interface AutoNameSessionResult {
  id: string;
  title: string;
  updatedAt: string;
}

/** Generate and persist a concise session title with a server-side provider. */
export async function autoNameSession(
  sessionId: string,
  provider: string,
  model?: string,
  signal?: AbortSignal,
): Promise<ApiResponse<AutoNameSessionResult>> {
  try {
    const response = await apiFetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}/auto-name`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, ...(model ? { model } : {}) }),
      signal,
    });
    const data = await response.json().catch(() => ({})) as AutoNameSessionResult & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to generate session title' };
  }
}

export interface DeleteSessionResult {
  deletedCount?: number;
  requiresCascade?: boolean;
  descendants?: Array<{ id: string; title?: string }>;
}

/** Delete a session, surfacing branch descendants before an explicit cascade. */
export async function deleteSession(sessionId: string, cascade = false): Promise<ApiResponse<DeleteSessionResult>> {
  try {
    const query = cascade ? '?cascade=true' : '';
    const response = await apiFetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}${query}`, { method: 'DELETE' });
    const payload = await response.json().catch(() => ({})) as {
      error?: string; code?: string; deletedCount?: number; descendants?: Array<{ id: string; title?: string }>;
    };
    if (response.status === 409 && payload.code === 'CASCADE_CONFIRMATION_REQUIRED') {
      return {
        success: false,
        error: payload.error || 'Cascade confirmation required',
        data: { requiresCascade: true, descendants: payload.descendants ?? [] },
      };
    }
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return { success: true, data: { deletedCount: payload.deletedCount } };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to delete session',
    };
  }
}

/** Fork a session from a specific message index */
export async function forkSession(
  sessionId: string,
  options?: { messageIndex?: number; messageId?: string; before?: boolean; title?: string },
): Promise<ApiResponse<{ id: string; title?: string }>> {
  try {
    const response = await apiFetch(`${API_BASE}/sessions/${sessionId}/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to fork session' 
    };
  }
}

/** Clone a session */
export function recoverCheckoutSession(sessionId: string, expectedCwd: string, destinationCwd: string, signal?: AbortSignal) {
  return jsonApi<{ id: string; cwd: string; model?: string; thinking?: string }>(`/sessions/${encodeURIComponent(sessionId)}/recover`, {
    method: 'POST', signal, body: JSON.stringify({ expectedCwd, destinationCwd, confirm: true }),
  });
}

export async function cloneSession(
  sessionId: string,
  title?: string,
  messageTarget?: number | string,
): Promise<ApiResponse<{ id: string; title?: string }>> {
  try {
    const response = await apiFetch(`${API_BASE}/sessions/${sessionId}/clone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        ...(typeof messageTarget === 'string' ? { messageId: messageTarget } : { messageIndex: messageTarget }),
      }),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to clone session' 
    };
  }
}

/** Get the session tree structure */
export async function getSessionTree(branchId?: string): Promise<ApiResponse<Array<{ id: string; title?: string; parentId?: string; depth: number }>>> {
  try {
    const params = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const response = await apiFetch(`${API_BASE}/sessions/tree${params}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to load session tree' 
    };
  }
}

// ===================================================================
// Workspace and trust API
// ===================================================================

export async function getDefaultWorkspace(): Promise<ApiResponse<WorkspaceDescriptor>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/default`);
    const data = await response.json().catch(() => ({})) as WorkspaceDescriptor & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load workspace' };
  }
}

export async function validateWorkspace(cwd: string): Promise<ApiResponse<WorkspaceDescriptor>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd }),
    });
    const data = await response.json().catch(() => ({})) as WorkspaceDescriptor & { error?: string; code?: string };
    if (!response.ok) return { success: false, error: data.error || `HTTP ${response.status}`,
      code: response.status === 404 && data.code === 'not-found' ? 'not-found' : undefined };
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Invalid workspace' };
  }
}

export async function browseWorkspace(path?: string, parent = false, signal?: AbortSignal): Promise<ApiResponse<WorkspaceBrowseResponse>> {
  try {
    const query = new URLSearchParams();
    if (path) query.set('path', path);
    if (parent) query.set('parent', '1');
    const response = await apiFetch(`${API_BASE}/workspaces/browse?${query}`, { signal });
    const data = await response.json().catch(() => ({})) as WorkspaceBrowseResponse & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to browse workspace' };
  }
}

export async function createWorkspaceDirectory(parent: string, name: string): Promise<ApiResponse<{ path: string }>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/browse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parent, name }),
    });
    const data = await response.json().catch(() => ({})) as { path?: string; error?: string; code?: string };
    if (!response.ok || !data.path) return {
      success: false,
      error: data.error || `HTTP ${response.status}`,
      code: data.code,
    };
    return { success: true, data: { path: data.path } };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to create directory' };
  }
}

export async function getFileManagerAvailability(signal?: AbortSignal): Promise<ApiResponse<FileManagerAvailability>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/file-manager`, { signal, cache: 'no-store' });
    const data = await response.json().catch(() => ({})) as FileManagerAvailability & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'File manager availability failed' };
  }
}

export async function openWorkspaceInFileManager(cwd: string): Promise<ApiResponse<void>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/file-manager`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd }),
    });
    const data = await response.json().catch(() => ({})) as { error?: string; code?: string };
    if (!response.ok) return { success: false, error: data.error || `HTTP ${response.status}`, code: data.code };
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to open the file manager' };
  }
}

export async function listWorktrees(cwd: string, signal?: AbortSignal): Promise<ApiResponse<GitWorktree[]>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/worktrees?cwd=${encodeURIComponent(cwd)}`, { signal });
    const data = await response.json().catch(() => []) as GitWorktree[] & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to list worktrees' };
  }
}

export async function createWorktree(input: {
  cwd: string;
  path: string;
  branch: string;
  createBranch?: boolean;
  startPoint?: string;
}): Promise<ApiResponse<WorkspaceDescriptor>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/worktrees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as WorkspaceDescriptor & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to create worktree' };
  }
}

export async function removeWorktree(cwd: string, path: string, force = false): Promise<ApiResponse<void>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/worktrees`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd, path, force, confirm: true }),
    });
    const data = await response.json().catch(() => ({})) as { error?: string; code?: string };
    if (!response.ok) return {
      success: false,
      error: data.error || `HTTP ${response.status}`,
      code: data.code,
    };
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to remove worktree' };
  }
}

export type WorkspaceTrustStatus = ProjectTrustStatus & { operationTrusted: boolean };

export async function setWorkspaceTrust(cwd: string, trusted: boolean): Promise<ApiResponse<WorkspaceTrustStatus>> {
  try {
    const response = await apiFetch(`${API_BASE}/workspaces/trust`, {
      method: trusted ? 'POST' : 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd, confirm: true }),
    });
    const data = await response.json().catch(() => ({})) as WorkspaceTrustStatus & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to change trust' };
  }
}

// ===================================================================
// Workspace files and Git
// ===================================================================

export interface WorkspaceFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymbolicLink: boolean;
  hidden: boolean;
  gitStatus?: string;
}

export interface WorkspaceFileListing {
  cwd: string;
  path: string;
  entries: WorkspaceFileEntry[];
  truncated?: boolean;
}

export interface WorkspaceFileContent {
  path: string;
  name: string;
  size: number;
  modifiedAt: string;
  language: string;
  binary: boolean;
  tooLarge?: boolean;
  sourcePageable?: boolean;
  lineCount?: number;
  content?: string;
}

export async function listFiles(cwd: string, path = '.', signal?: AbortSignal): Promise<ApiResponse<WorkspaceFileListing>> {
  try {
    const response = await apiFetch(`${API_BASE}/files?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`, { signal });
    const data = await response.json().catch(() => ({})) as WorkspaceFileListing & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to list files' };
  }
}

export async function getFileContent(cwd: string, path: string, signal?: AbortSignal): Promise<ApiResponse<WorkspaceFileContent>> {
  try {
    const response = await apiFetch(`${API_BASE}/files/content?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`, { signal });
    const data = await response.json().catch(() => ({})) as WorkspaceFileContent & { error?: string; downloadable?: boolean };
    if (!response.ok) {
      return {
        success: false,
        error: data.error || `HTTP ${response.status}`,
        ...(data.downloadable && data.path ? { data } : {}),
      };
    }
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to read file' };
  }
}

export interface WorkspaceFileIndex {
  files: string[];
  directories?: string[];
  truncated: boolean;
  total: number;
  directoryTotal?: number;
}

export async function searchFiles(cwd: string, query: string, signal?: AbortSignal): Promise<ApiResponse<WorkspaceFileIndex>> {
  try {
    const response = await apiFetch(`${API_BASE}/files/index?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(query)}`, { signal });
    const data = await response.json().catch(() => ({})) as WorkspaceFileIndex & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to search files' };
  }
}

export interface GitStatusFile {
  path: string;
  originalPath?: string;
  status: string;
  staged: boolean;
  additions?: number;
  deletions?: number;
}
export async function getGitStatus(cwd: string, signal?: AbortSignal): Promise<ApiResponse<{
  repository: boolean;
  files: GitStatusFile[];
  total: number;
  additions: number;
  deletions: number;
}>> {
  try {
    const response = await apiFetch(`${API_BASE}/files/git/status?cwd=${encodeURIComponent(cwd)}`, { signal });
    const data = await response.json().catch(() => ({})) as {
      repository: boolean; files: GitStatusFile[]; total: number; additions: number; deletions: number; error?: string;
    };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load Git status' };
  }
}

export async function getFileDiff(cwd: string, path: string, signal?: AbortSignal): Promise<ApiResponse<{ path: string; diff: string; binary: boolean }>> {
  try {
    const response = await apiFetch(`${API_BASE}/files/git/diff?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`, { signal });
    const data = await response.json().catch(() => ({})) as { path: string; diff: string; binary: boolean; error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load diff' };
  }
}

export interface FileUploadProgress {
  phase: 'preparing' | 'uploading' | 'complete';
  loadedBytes: number;
  totalBytes: number;
  completedFiles: number;
  totalFiles: number;
}

export async function uploadFiles(
  cwd: string,
  path: string,
  files: File[],
  options: {
    collision?: 'reject' | 'rename' | 'overwrite';
    onProgress?: (progress: FileUploadProgress) => void;
    signal?: AbortSignal;
  } = {},
): Promise<ApiResponse<{ files: string[]; collision?: string }>> {
  try {
    const maxBytes = 100 * 1024 * 1024;
    if (!Array.isArray(files) || files.length < 1 || files.length > 20
      || files.some(file => !file || !Number.isSafeInteger(file.size) || file.size < 0
        || file.size > maxBytes || typeof file.name !== 'string' || file.name.length > 255)) {
      throw new Error('Invalid upload selection.');
    }
    const totalSourceBytes = files.reduce((total, file) => total + file.size, 0);
    if (totalSourceBytes > maxBytes) throw new Error('Upload selection is too large.');
    const body = new FormData();
    let preparedBytes = 0;
    options.onProgress?.({
      phase: 'preparing', loadedBytes: 0, totalBytes: totalSourceBytes,
      completedFiles: 0, totalFiles: files.length,
    });
    for (const [fileIndex, file] of files.entries()) {
      if (options.signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError');
      body.append('files', file);
      preparedBytes += file.size;
      options.onProgress?.({
        phase: 'preparing', loadedBytes: preparedBytes, totalBytes: totalSourceBytes,
        completedFiles: fileIndex + 1, totalFiles: files.length,
      });
    }

    if (options.signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError');
    const query = new URLSearchParams({ cwd, path, collision: options.collision ?? 'reject' });
    const data = await new Promise<{ files: string[]; collision?: string; error?: string }>((resolve, reject) => {
      const request = new XMLHttpRequest();
      const abort = () => request.abort();
      request.open('POST', `${API_BASE}/files/upload?${query}`);
      request.timeout = 120_000;
      request.withCredentials = true;
      authenticateXhr(request);
      request.upload.addEventListener('progress', event => {
        options.onProgress?.({
          phase: 'uploading', loadedBytes: event.loaded,
          totalBytes: event.lengthComputable ? event.total : Math.max(totalSourceBytes, event.loaded),
          completedFiles: 0, totalFiles: files.length,
        });
      });
      request.addEventListener('load', () => {
        options.signal?.removeEventListener('abort', abort);
        let response: { files: string[]; collision?: string; error?: string };
        try {
          if (request.responseText.length > 1024 * 1024) throw new Error('limit');
          response = JSON.parse(request.responseText || '{}') as typeof response;
        } catch { response = { files: [], error: `HTTP ${request.status}` }; }
        if (request.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new Event('aih-auth-required'));
        if (request.status < 200 || request.status >= 300) reject(new Error(response.error || `HTTP ${request.status}`));
        else resolve(response);
      });
      request.addEventListener('error', () => {
        options.signal?.removeEventListener('abort', abort);
        reject(new Error('Upload network failure.'));
      });
      request.addEventListener('abort', () => {
        options.signal?.removeEventListener('abort', abort);
        reject(new DOMException('Upload cancelled.', 'AbortError'));
      });
      request.addEventListener('timeout', () => {
        options.signal?.removeEventListener('abort', abort);
        reject(new Error('Upload timed out.'));
      });
      options.signal?.addEventListener('abort', abort, { once: true });
      request.send(body);
    });
    options.onProgress?.({
      phase: 'complete', loadedBytes: totalSourceBytes, totalBytes: totalSourceBytes,
      completedFiles: files.length, totalFiles: files.length,
    });
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Upload failed' };
  }
}

export async function* streamFileChanges(
  cwd: string,
  path: string,
  signal?: AbortSignal,
): AsyncGenerator<{ type: 'connection.ready' | 'file.changed' | 'file.unavailable'; revision: number }, void> {
  const response = await apiFetch(
    `${API_BASE}/files/watch?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`,
    { headers: { Accept: 'text/event-stream' }, signal },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  for await (const record of boundedSseRecords(response)) {
    const payload: unknown = JSON.parse(record.data);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('File event stream was invalid.');
    const revision = (payload as { revision?: unknown }).revision ?? 0;
    if (!Number.isSafeInteger(revision) || (revision as number) < 0) throw new Error('File event stream was invalid.');
    if (record.event === 'connection.ready' || record.event === 'file.changed' || record.event === 'file.unavailable') {
      yield { type: record.event, revision: revision as number };
    }
  }
}

// ===================================================================
// Interactive workspace terminals
// ===================================================================

export type TerminalStatus = 'running' | 'exited' | 'killed' | 'failed';
export interface TerminalSnapshot {
  id: string;
  cwd: string;
  name: string;
  shell: string;
  pid: number;
  cols: number;
  rows: number;
  status: TerminalStatus;
  startedAt: string;
  completedAt?: string;
  exitCode?: number;
  signal?: number;
  lastOffset: number;
}

export type TerminalEvent =
  | { type: 'output'; terminalId: string; offset: number; endOffset: number; data: string; timestamp: string }
  | { type: 'exit'; terminalId: string; offset: number; endOffset: number; exitCode: number; signal?: number; timestamp: string };

export type TerminalStreamRecord =
  | { type: 'connection.ready'; snapshot: TerminalSnapshot; reset: boolean; oldestOffset: number; lastOffset: number }
  | { type: 'event'; event: TerminalEvent };

export async function listTerminals(cwd: string, signal?: AbortSignal): Promise<ApiResponse<TerminalSnapshot[]>> {
  try {
    const response = await apiFetch(`${API_BASE}/terminals?cwd=${encodeURIComponent(cwd)}`, { signal });
    const data = await response.json().catch(() => []) as TerminalSnapshot[] & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to list terminals' };
  }
}

export async function createTerminal(input: {
  cwd: string;
  name?: string;
  cols?: number;
  rows?: number;
}, signal?: AbortSignal): Promise<ApiResponse<TerminalSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/terminals`, {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as TerminalSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to create terminal' };
  }
}

export async function writeTerminal(terminalId: string, data: string, signal?: AbortSignal): Promise<ApiResponse<TerminalSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/terminals/${encodeURIComponent(terminalId)}/input`, {
      signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }),
    });
    const payload = await response.json().catch(() => ({})) as TerminalSnapshot & { error?: string };
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return { success: true, data: payload };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to write terminal input' };
  }
}

export async function resizeTerminal(terminalId: string, cols: number, rows: number, signal?: AbortSignal): Promise<ApiResponse<TerminalSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/terminals/${encodeURIComponent(terminalId)}/resize`, {
      signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cols, rows }),
    });
    const payload = await response.json().catch(() => ({})) as TerminalSnapshot & { error?: string };
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return { success: true, data: payload };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to resize terminal' };
  }
}

export async function closeTerminal(terminalId: string, signal?: AbortSignal): Promise<ApiResponse<TerminalSnapshot>> {
  try {
    const response = await apiFetch(`${API_BASE}/terminals/${encodeURIComponent(terminalId)}`, { method: 'DELETE', signal });
    const payload = await response.json().catch(() => ({})) as TerminalSnapshot & { error?: string };
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return { success: true, data: payload };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to close terminal' };
  }
}

export async function* streamTerminalEvents(
  terminalId: string,
  after = 0,
  signal?: AbortSignal,
): AsyncGenerator<TerminalStreamRecord, void> {
  const { readTerminalEvents } = await import('./terminal-replay');
  yield* readTerminalEvents(terminalId, after, signal);
}

// ===================================================================
// Provider API - Configuration and management
// ===================================================================

/** Load the provider-grouped model catalogue and its effective enabled state. */
export async function getModelCatalog(projectId?: string, refresh = false,sessionId?:string): Promise<ApiResponse<ModelCatalog>> {
  try {
    const query = new URLSearchParams();
    if (projectId) query.set('projectId', projectId);
    if (refresh) query.set('refresh', 'true');
    if (sessionId) query.set('sessionId',sessionId);
    const response = await apiFetch(`${API_BASE}/models${query.size ? `?${query}` : ''}`);
    const data = await response.json().catch(() => ({})) as ModelCatalog & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load model catalogue' };
  }
}

/** Replace the project (or global) enabled-model set. */
export async function updateEnabledModels(
  enabledModels: string[],
  projectId?: string,
): Promise<ApiResponse<ModelCatalog>> {
  try {
    const response = await apiFetch(`${API_BASE}/models/enabled`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabledModels, ...(projectId ? { projectId } : {}) }),
    });
    const data = await response.json().catch(() => ({})) as ModelCatalog & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to update enabled models' };
  }
}

/** Discover skills for a workspace without transferring their instruction bodies. */
export async function getSkillCatalog(
  cwd?: string,
  projectId?: string,
  refresh = false,
): Promise<ApiResponse<SkillCatalog>> {
  try {
    const query = new URLSearchParams();
    if (cwd) query.set('cwd', cwd);
    if (projectId) query.set('projectId', projectId);
    if (refresh) query.set('refresh', 'true');
    const response = await apiFetch(`${API_BASE}/skills${query.size ? `?${query}` : ''}`);
    const data = await response.json().catch(() => ({})) as SkillCatalog & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load skills' };
  }
}

/** Replace the workspace set of skills available for autonomous model invocation. */
export async function updateEnabledSkills(
  enabledSkills: string[],
  cwd?: string,
  projectId?: string,
): Promise<ApiResponse<SkillCatalog>> {
  try {
    const response = await apiFetch(`${API_BASE}/skills/enabled`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabledSkills, ...(cwd ? { cwd } : {}), ...(projectId ? { projectId } : {}) }),
    });
    const data = await response.json().catch(() => ({})) as SkillCatalog & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to update enabled skills' };
  }
}

/** Read a redacted file-only inventory. The server never connects or resolves MCP values for this request. */
export async function getMcpConfig(cwd?: string): Promise<ApiResponse<McpConfigInventory>> {
  try {
    const query = new URLSearchParams();
    if (cwd) query.set('cwd', cwd);
    const response = await apiFetch(`${API_BASE}/mcp${query.size ? `?${query}` : ''}`);
    const data = await response.json().catch(() => ({})) as McpConfigInventory & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load MCP configuration' };
  }
}

export type PluginMutationAction = 'install' | 'enable' | 'disable' | 'remove' | 'update';

/** Read metadata only. Install and remote checks always require an explicit POST action. */
export async function pluginReleaseNotes(input: { cwd?: string; projectId?: string; key?: string; receipt?: string }, action?: 'initialize' | 'acknowledge'): Promise<ApiResponse<PluginReleaseNotesStatus>> {
  try {
    const query = new URLSearchParams();
    if (input.cwd) query.set('cwd', input.cwd);
    if (input.projectId) query.set('projectId', input.projectId);
    const response = await apiFetch(`${API_BASE}/plugins/release-notes${action ? '/' + action : query.size ? '?' + query : ''}`, action ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    } : undefined);
    const data = await response.json() as PluginReleaseNotesStatus;
    if (!response.ok) return { success: false, error: 'Release notes unavailable' };
    return { success: true, data };
  } catch { return { success: false, error: 'Release notes unavailable' }; }
}

export async function getPluginCatalog(
  cwd?: string,
  projectId?: string,
  refresh = false,
): Promise<ApiResponse<PluginCatalog>> {
  try {
    const query = new URLSearchParams();
    if (cwd) query.set('cwd', cwd);
    if (projectId) query.set('projectId', projectId);
    if (refresh) query.set('refresh', 'true');
    const response = await apiFetch(`${API_BASE}/plugins${query.size ? `?${query}` : ''}`);
    const data = await response.json().catch(() => ({})) as PluginCatalog & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to load plugins' };
  }
}

export async function mutatePlugin(input: {
  action: PluginMutationAction;
  cwd?: string;
  projectId?: string;
  key?: string;
  source?: string;
  scope?: PluginScope;
}): Promise<ApiResponse<PluginCatalog>> {
  try {
    const response = await apiFetch(`${API_BASE}/plugins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as PluginCatalog & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Plugin action failed' };
  }
}

export async function setPluginsEnabled(input: {
  cwd?: string;
  projectId?: string;
  changes: PluginEnableChange[];
}): Promise<ApiResponse<PluginEnableBatchResult>> {
  try {
    const response = await apiFetch(`${API_BASE}/plugins/enabled`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as PluginEnableBatchResult & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Plugin group action failed' };
  }
}

export async function checkPluginUpdates(input: {
  cwd?: string;
  projectId?: string;
  key?: string;
  scope?: PluginScope;
}): Promise<ApiResponse<PluginUpdateResult[]>> {
  try {
    const response = await apiFetch(`${API_BASE}/plugins/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as { updates?: PluginUpdateResult[]; error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data: data.updates ?? [] };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Plugin update check failed' };
  }
}

export async function reloadPluginResources(input: {
  cwd?: string;
  projectId?: string;
  sessionId?: string;
}): Promise<ApiResponse<{ catalog: PluginCatalog; reload: PluginReloadResult }>> {
  try {
    const response = await apiFetch(`${API_BASE}/plugins/reload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await response.json().catch(() => ({})) as {
      catalog: PluginCatalog;
      reload: PluginReloadResult;
      error?: string;
    };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Plugin reload failed' };
  }
}

async function jsonApi<T>(path: string, init?: RequestInit): Promise<ApiResponse<T>> {
  try {
    const response = await apiFetch(`${API_BASE}${path}`, {
      ...init,
      headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(init?.headers ?? {}) },
    });
    const data = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Request failed' };
  }
}

export function getProviderAuthStatuses(): Promise<ApiResponse<ProviderAuthStatus[]>> {
  return jsonApi('/provider-registry/auth');
}

export interface ProviderOAuthFlow {
  id: string;
  provider: string;
  state: 'pending' | 'connected' | 'failed' | 'cancelled' | 'expired';
  userCode?: string;
  verificationUri?: string;
  verificationUriComplete?: string;
  authorizationUrl?: string;
  expiresAt: string;
  error?: string;
}

export function startProviderOAuth(type: string, signal?: AbortSignal, method: 'device' | 'browser' | 'copy-code' = 'device'): Promise<ApiResponse<ProviderOAuthFlow>> {
  return jsonApi(`/provider-registry/auth/${encodeURIComponent(type)}/oauth`, { method: 'POST', signal,
    ...(method !== 'device' ? { body: JSON.stringify({ method }) } : {}) });
}

export function submitProviderOAuthRedirect(flowId: string, redirectUrl: string, signal?: AbortSignal): Promise<ApiResponse<ProviderOAuthFlow>> {
  return jsonApi(`/provider-registry/auth/oauth/${encodeURIComponent(flowId)}/redirect`, {
    method: 'POST', signal, body: JSON.stringify({ redirectUrl }),
  });
}

export function getProviderOAuth(flowId: string, signal?: AbortSignal): Promise<ApiResponse<ProviderOAuthFlow>> {
  return jsonApi(`/provider-registry/auth/oauth/${encodeURIComponent(flowId)}`, { signal });
}

export function cancelProviderOAuth(flowId: string): Promise<ApiResponse<{ state: 'cancelled' }>> {
  return jsonApi(`/provider-registry/auth/oauth/${encodeURIComponent(flowId)}`, { method: 'DELETE' });
}

export function testProviderConnection(type: string): Promise<ApiResponse<{ ok: true; models: string[]; checkedAt: string }>> {
  return jsonApi(`/provider-registry/auth/${encodeURIComponent(type)}/test`, { method: 'POST' });
}

export function disconnectProvider(type: string): Promise<ApiResponse<unknown>> {
  return jsonApi(`/provider-registry/auth/${encodeURIComponent(type)}`, { method: 'DELETE' });
}

export interface ProviderRenameCapability {
  supported: boolean;
  mode: 'disabled' | 'exclusive-host-single-writer';
  reason: 'exclusive-host-required' | 'restricted-single-writer' | 'unavailable';
}

/** Array data remains compatible; capability is additive to the client envelope.
 * Missing/invalid metadata fails closed, including older/shared hosts. */
export async function getCustomProviders(): Promise<ApiResponse<CustomProviderDefinition[]> & {
  renameCapability: ProviderRenameCapability;
}> {
  const disabled: ProviderRenameCapability = { supported: false, mode: 'disabled', reason: 'unavailable' };
  try {
    const response = await apiFetch(`${API_BASE}/provider-registry/custom`);
    if (!response.ok) return { success: false, renameCapability: disabled };
    const data: unknown = await response.json();
    if (!Array.isArray(data)) return { success: false, renameCapability: disabled };
    let renameCapability = disabled;
    try {
      const metadata = JSON.parse(response.headers.get('X-AiHarness-Provider-Rename') || '{}') as ProviderRenameCapability;
      if (metadata.supported === true && metadata.mode === 'exclusive-host-single-writer'
        && metadata.reason === 'restricted-single-writer') renameCapability = metadata;
      else if (metadata.supported === false && metadata.mode === 'disabled'
        && metadata.reason === 'exclusive-host-required') renameCapability = metadata;
    } catch { /* Older hosts have no capability metadata. */ }
    return { success: true, data: data as CustomProviderDefinition[], renameCapability };
  } catch { return { success: false, renameCapability: disabled }; }
}

export function saveCustomProvider(
  input: Record<string, unknown>,
  id?: string,
): Promise<ApiResponse<CustomProviderDefinition>> {
  return jsonApi(`/provider-registry/custom${id ? `/${encodeURIComponent(id)}` : ''}`, {
    method: id ? 'PUT' : 'POST', body: JSON.stringify(input),
  });
}

export function deleteCustomProvider(id: string): Promise<ApiResponse<{ success: true }>> {
  return jsonApi(`/provider-registry/custom/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function importCustomProviderModels(id: string): Promise<ApiResponse<CustomModelDefinition[]>> {
  return jsonApi(`/provider-registry/custom/${encodeURIComponent(id)}/import-models`, { method: 'POST' });
}

export function getCustomModels(): Promise<ApiResponse<CustomModelDefinition[]>> {
  return jsonApi('/provider-registry/models');
}

export function saveCustomModel(
  input: Record<string, unknown>,
  key?: string,
): Promise<ApiResponse<CustomModelDefinition>> {
  return jsonApi(`/provider-registry/models${key ? `/${encodeURIComponent(key)}` : ''}`, {
    method: key ? 'PUT' : 'POST', body: JSON.stringify(input),
  });
}

export function deleteCustomModel(key: string): Promise<ApiResponse<{ success: true }>> {
  return jsonApi(`/provider-registry/models/${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export function testCustomModel(key: string): Promise<ApiResponse<{ ok: true; model: string; checkedAt: string }>> {
  return jsonApi(`/provider-registry/models/${encodeURIComponent(key)}/test`, { method: 'POST' });
}

export function getSkillRegistry(
  query?: string, cwd?: string, projectId?: string, refresh = false,
): Promise<ApiResponse<SkillRegistry>> {
  const parameters = new URLSearchParams();
  if (query) parameters.set('query', query);
  if (cwd) parameters.set('cwd', cwd);
  if (projectId) parameters.set('projectId', projectId);
  if (refresh) parameters.set('refresh', 'true');
  return jsonApi(`/skills/registry${parameters.size ? `?${parameters}` : ''}`);
}

export function installRegistrySkill(input: {
  id: string; scope: 'global' | 'project'; cwd?: string; projectId?: string;
}): Promise<ApiResponse<{ entry: SkillRegistryEntry; catalog: SkillCatalog }>> {
  return jsonApi('/skills/registry/install', { method: 'POST', body: JSON.stringify(input) });
}

export function updateRegistrySkills(input: {
  id?: string; all?: boolean; scope: 'global' | 'project'; cwd?: string; projectId?: string;
}): Promise<ApiResponse<unknown>> {
  return jsonApi('/skills/registry/update', { method: 'POST', body: JSON.stringify(input) });
}

export function getToolSettings(cwd?: string, projectId?: string): Promise<ApiResponse<ToolSettings>> {
  const parameters = new URLSearchParams();
  if (cwd) parameters.set('cwd', cwd);
  if (projectId) parameters.set('projectId', projectId);
  return jsonApi(`/tools${parameters.size ? `?${parameters}` : ''}`);
}

export function updateToolSettings(input: {
  enabledTools: string[]; toolPreset: string; powershellEnabled: boolean; cwd?: string; projectId?: string;
  codemodeEnabled?: boolean; codemodeMode?: 'on' | 'only'; codemodeInlineBudget?: number;
  codemodeLimits?: NonNullable<ToolSettings['codemode']>['limits'];
}): Promise<ApiResponse<ToolSettings>> {
  return jsonApi('/tools', { method: 'PATCH', body: JSON.stringify(input) });
}

export function saveNewSessionDefault(
  input: ({ kind: 'model'; provider: string; model: string } | { kind: 'thinking'; thinking: NonNullable<Session['thinking']> }) & { projectId?: string },
): Promise<ApiResponse<{ values: Record<string, unknown>; overridden: string[]; effective: EffectiveConfiguration }>> {
  return jsonApi('/configuration/defaults', { method: 'PATCH', body: JSON.stringify(input) });
}

export function getConfigurationScope(scope: 'global' | 'project', scopeId?: string): Promise<ApiResponse<{ values: Record<string, unknown> }>> {
  const parameters = new URLSearchParams({ scope });
  if (scopeId) parameters.set('scopeId', scopeId);
  return jsonApi(`/configuration/scope?${parameters}`);
}

export function updateConfigurationScope(
  scope: 'global' | 'project', values: Record<string, unknown>, scopeId?: string,
): Promise<ApiResponse<{ values: Record<string, unknown> }>> {
  return jsonApi('/configuration/scope', {
    method: 'PATCH', body: JSON.stringify({ scope, scopeId, values }),
  });
}

/** Get configured providers from the backend */
export async function getProviders(): Promise<ApiResponse<ApiProvider[]>> {
  try {
    const response = await apiFetch(`${API_BASE}/providers`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to load providers' 
    };
  }
}

/** Set API key for a provider */
export async function setProviderApiKey(
  type: string,
  apiKey: string,
  baseUrl?: string,
  vertexAuthMode?: 'api-key' | 'bearer',
): Promise<ApiResponse<{ success: boolean; message: string }>> {
  try {
    const response = await apiFetch(`${API_BASE}/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, apiKey, baseUrl, vertexAuthMode }),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return { success: true, data };
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to configure provider' 
    };
  }
}

export function getPushPublicKey(): Promise<ApiResponse<{ publicKey: string; persistent: boolean }>> {
  return jsonApi('/push/public-key');
}

export function registerPushSubscription(
  subscription: PushSubscriptionJSON,
  categories: Array<'completion' | 'attention'>,
): Promise<ApiResponse<{ subscribed: true; categories: string[] }>> {
  return jsonApi('/push/subscribe', {
    method: 'POST', body: JSON.stringify({ subscription, categories }),
  });
}

export function unregisterPushSubscription(endpoint: string): Promise<ApiResponse<{ subscribed: false }>> {
  return jsonApi('/push/subscribe', {
    method: 'DELETE', body: JSON.stringify({ endpoint }),
  });
}

// ===================================================================
// Health check utility
// ===================================================================

async function subagentRequest<T>(path: string, init: RequestInit = {}): Promise<ApiResponse<T>> {
  try {
    const response = await apiFetch(`${API_BASE}${path}`, {
      ...init,
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    });
    const data = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Subagent request failed' };
  }
}

export async function getSubagentConfiguration(
  cwd?: string,
  projectId?: string,
  scope?: 'global' | 'project',
): Promise<ApiResponse<SubagentConfiguration>> {
  const query = new URLSearchParams();
  if (cwd) query.set('cwd', cwd);
  if (projectId) query.set('projectId', projectId);
  if (scope) query.set('scope', scope);
  return subagentRequest<SubagentConfiguration>(`/subagents/settings${query.size ? `?${query}` : ''}`);
}

export async function updateSubagentSettings(
  changes: { engineEnabled?: boolean; maxConcurrency?: number },
  cwd?: string,
  projectId?: string,
  scope?: 'global' | 'project',
): Promise<ApiResponse<SubagentConfiguration>> {
  return subagentRequest<SubagentConfiguration>('/subagents/settings', {
    method: 'PATCH',
    body: JSON.stringify({ ...changes, cwd, projectId, scope: scope ?? (projectId ? 'project' : 'global') }),
  });
}

export async function createSubagentProfile(
  profile: Omit<SubagentProfile, 'id' | 'builtIn'> & { id?: string },
  cwd?: string,
  projectId?: string,
  scope?: 'global' | 'project',
): Promise<ApiResponse<SubagentConfiguration>> {
  return subagentRequest<SubagentConfiguration>('/subagents/profiles', {
    method: 'POST',
    body: JSON.stringify({ profile, cwd, projectId, scope: scope ?? (projectId ? 'project' : 'global') }),
  });
}

export async function updateSubagentProfile(
  profileId: string,
  profile: Partial<SubagentProfile>,
  cwd?: string,
  projectId?: string,
  scope?: 'global' | 'project',
): Promise<ApiResponse<SubagentConfiguration>> {
  return subagentRequest<SubagentConfiguration>(`/subagents/profiles/${encodeURIComponent(profileId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ profile: { ...profile,
      ...(Object.hasOwn(profile, 'model') ? { model: profile.model ?? null } : {}),
      ...(Object.hasOwn(profile, 'thinking') ? { thinking: profile.thinking ?? null } : {}),
    }, cwd, projectId, scope: scope ?? (projectId ? 'project' : 'global') }),
  });
}

export async function duplicateSubagentProfile(
  profileId: string,
  cwd?: string,
  projectId?: string,
  scope?: 'global' | 'project',
): Promise<ApiResponse<SubagentConfiguration>> {
  return subagentRequest<SubagentConfiguration>(`/subagents/profiles/${encodeURIComponent(profileId)}/duplicate`, {
    method: 'POST',
    body: JSON.stringify({ cwd, projectId, scope: scope ?? (projectId ? 'project' : 'global') }),
  });
}

export async function deleteSubagentProfile(
  profileId: string,
  cwd?: string,
  projectId?: string,
  scope?: 'global' | 'project',
): Promise<ApiResponse<SubagentConfiguration>> {
  return subagentRequest<SubagentConfiguration>(`/subagents/profiles/${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ cwd, projectId, scope: scope ?? (projectId ? 'project' : 'global') }),
  });
}

export async function listSubagentRuns(parentSessionId?: string, signal?: AbortSignal): Promise<ApiResponse<SubagentRunSnapshot[]>> {
  const query = parentSessionId ? `?parentSessionId=${encodeURIComponent(parentSessionId)}` : '';
  return subagentRequest<SubagentRunSnapshot[]>(`/subagents/runs${query}`, { signal });
}

export async function stopSubagentRun(runId: string, signal?: AbortSignal): Promise<ApiResponse<SubagentRunSnapshot>> {
  return subagentRequest<SubagentRunSnapshot>(`/subagents/runs/${encodeURIComponent(runId)}/stop`, { method: 'POST', signal });
}

export async function acknowledgeSubagentRun(runId: string, signal?: AbortSignal): Promise<ApiResponse<SubagentRunSnapshot>> {
  return subagentRequest<SubagentRunSnapshot>(`/subagents/runs/${encodeURIComponent(runId)}/acknowledge`, { method: 'POST', signal });
}

/** Check if the backend server is running */
export async function healthCheck(): Promise<boolean> {
  try {
    const response = await apiFetch('/health');
    return response.ok;
  } catch {
    return false;
  }
}
