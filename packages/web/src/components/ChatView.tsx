import { Fragment, lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import type { CSSProperties, FormEvent, KeyboardEvent, ReactNode } from 'react';
import { parseShellCommandInput } from '@ai-harness/core/shell-input';
import type { AgentEvent, AgentRunSnapshot, AgentStateSnapshot, ManualCompactionQueue, TerminalComponentSnapshot, EffectiveConfiguration, Message, ModelCatalog, ProviderType, Session, SessionQuotePreview } from '@ai-harness/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { AgentCapabilities, CommandSnapshot, ExtensionWidget, PaletteItem, SessionInfo } from '../services/api';
import type { DraftAttachment, StoredSession } from '../store/session-store';
import { restoreWhileOwned } from './scroll-restoration';
import { unseenMessagesAfter } from './history-reading';
import type { CapturedSelection } from './SelectionActions';
import { replyMessages } from './reply-messages';
import type { TranslationFunction } from '../i18n/types';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { registerFeatureLocaleMessages } from '../i18n/registry';
import { canSyncCanonicalSession, captureCanonicalRunGuard, captureInteractionReplyGuard, interactionReplyComparison, getSessionRecord, getRunAuthority, getStoredRun, useSessionStore, type RunRequestGuard } from '../store/session-store';
import { usePreferences } from '../store/preferences';
import TranscriptOutput from './TranscriptOutput';
import { applyCodemodeProgress, codemodeDetails } from './codemode-state';
import { applyToolProgress } from './tool-progress-state';
import ToolProgressBoundary from './ToolProgressBoundary';
import ProcessBlock from './ProcessBlockBoundary';
import { Icon } from './Icon';
import { MessageCopy } from './PaneMessageCopy';
import { processTurns, type ProcessTurn } from './process-turns';
import { composerKeySubmits } from './composer-submit';
import ComposerOptions from './ComposerOptions';
import type { TopPanel } from './ConversationActions';
import { readSidePreference, writeSidePreference } from './side-view';
import { sessionLinkTo } from './session-address';
import type { SideTabFocus } from './SideChatPanel';
import type { FamilyTab, WorkspaceTabHosts } from './WorkspacePanelBoundary';
import { clipboardTextToMarkdown } from './markdown-paste';
import { getMarkdownListContinuation } from './markdown-list-continuation';
import { InteractionPresentationLedger } from '../services/interaction-presentation';
import { InteractionViewLifetime, interactionEpochKey, interactionViewKey as queueInteractionViewKey } from '../services/interaction-scope';
import { publishNotice, type NoticeLevel } from '../services/notices';
import ExtensionInteractionBoundary from './ExtensionInteractionBoundary';
import { mobileKeyboardViewKey, useMobileKeyboard } from '../hooks/useMobileKeyboard';
import {
  cancelCommand,
  clearAgentQueue,
  compactSession,
  completeExtensionArgument,
  cloneSession,
  createSession as createApiSession,
  enqueueAgentMessage,
  getAgentCapabilities,
  getAgentPalette,
  getAgentState,
  getModelCatalog,
  getEffectiveConfiguration,
  getPaletteResource,
  getSession,
  getSessionInfo,
  type AgentStateResponse,
  getSessionMessages,
  getSessionTree,
  reloadAgentResources,
  respondToExtensionInteraction,
  sendTerminalComponentInput,
  orderedExtensionRequests,
  reconcileInteractionSnapshot,
  extensionInteractionChanges,
  isFreshInteractionSnapshot,
  runExtensionCommand,
  searchFiles,
  saveNewSessionDefault,
  startAgentRun,
  startCommand,
  stopAgentRun,
  streamAgentEvents,
  streamCommandEvents,
  updateSession,
} from '../services/api';

// Presentation-only copy uses the accepted synchronous bounded fill-only registry.
registerFeatureLocaleMessages({
  en: { 'chat.moreControls': 'More controls', 'chat.actionsUnavailable': 'Conversation actions could not be loaded.', 'chat.extensionInteraction.waiting': '{count} waiting', 'side.title': 'Side chats', 'side.unavailable': 'Use a saved chat without attachments.' },
  fr: { 'chat.moreControls': 'Plus de réglages', 'chat.actionsUnavailable': 'Impossible de charger les actions de conversation.', 'chat.extensionInteraction.waiting': '{count} en attente', 'side.title': 'Chats latéraux', 'side.unavailable': 'Utilisez un chat enregistré sans pièce jointe.' },
});

interface ChatViewProps {
  onStreamingUpdate?: (content: string) => void;
  terminalControl?: ReactNode;
  chooseDraftCheckout?: () => void;
  workspaceTabs?: WorkspaceTabHosts;
  familyTab?: FamilyTab;
  selectFamilyTab?: (tab: FamilyTab) => void;
}

function SubagentUnavailable() {
  const { t } = useI18n();
  return <span role="alert">{t('subagents.statusUnavailable')}</span>;
}
const SubagentPanel = lazy(() => import('./SubagentPanel').then(module => ({ default: module.SubagentPanel }))
  .catch(() => ({ default: SubagentUnavailable })));
const PromptInspection = lazy(() => import('./PromptInspection').catch(() => ({ default: () => {
  const { t } = useI18n();
  return <p>{t('chat.capabilitiesFailed')}</p>;
} })));
const SessionRead = lazy(() => import('./SessionRead').catch(() => ({ default: () => null })));
const SideChatPanel = lazy(() => import('./SideChatPanel'));
const ChildHistoryPanel = lazy(() => import('./SubagentPanel').then(module => ({ default: module.ChildHistoryPanel })));
const SessionInfoPanel = lazy(() => import('./SessionInfoPanel'));
const SessionHistory = lazy(() => import('./SessionHistory'));
const ConversationMinimap = lazy(() => import('./ConversationMinimap'));
const ConversationActions = lazy(() => import('./ConversationActions').catch(() => ({ default: () => {
  const { t } = useI18n();
  return <span role="alert">{t('chat.actionsUnavailable')}</span>;
} })));
const CacheNotices = lazy(() => import('./CacheNotices'));
const SessionQuotes = lazy(() => import('./SessionQuotes'));
const MessageUsage = lazy(() => import('./CacheNotices').then(module => ({ default: module.MessageUsage })));
const CodemodeCard = lazy(() => import('./CodemodeCard').then(module => ({ default: module.CodemodeCard })));
const SelectionActions = lazy(() => import('./SelectionActions').catch(() => ({ default: () => null })));
const WrittenFiles = lazy(() => import('./ProcessBlock').then(module => ({ default: module.FilesWritten })).catch(() => ({ default: () => null })));

type QueueMode = 'steer' | 'follow-up';
const EMPTY_ATTACHMENTS: DraftAttachment[] = [];
const SESSION_SCROLL_PREFIX = 'ai-harness:scroll:v1:';
const SESSION_SCROLL_LIMIT = 24;
const SESSION_SCROLL_MAX_AGE_MS = 24 * 60 * 60 * 1_000;

interface SessionScrollPosition {
  top: number;
  fromBottom: number;
  anchorId?: string;
  anchorOffset?: number;
  updatedAt: number;
}

function scrollStorageKey(cwd: string): string {
  return `${SESSION_SCROLL_PREFIX}${encodeURIComponent(cwd)}`;
}

function normalizeSessionScroll(value: unknown): SessionScrollPosition | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Partial<SessionScrollPosition>;
  if (!Number.isFinite(input.top) || !Number.isFinite(input.fromBottom) || !Number.isFinite(input.updatedAt)
    || Date.now() - input.updatedAt! > SESSION_SCROLL_MAX_AGE_MS) return undefined;
  return {
    top: Math.max(0, Math.min(1_000_000_000, input.top!)),
    fromBottom: Math.max(0, Math.min(1_000_000_000, input.fromBottom!)),
    ...(typeof input.anchorId === 'string' && input.anchorId.length <= 500 ? { anchorId: input.anchorId } : {}),
    ...(Number.isFinite(input.anchorOffset) ? { anchorOffset: Math.max(-1_000_000, Math.min(1_000_000, input.anchorOffset!)) } : {}),
    updatedAt: input.updatedAt!,
  };
}

function readSessionScroll(cwd: string, sessionId: string): SessionScrollPosition | undefined {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(scrollStorageKey(cwd)) ?? '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    return normalizeSessionScroll(getSessionRecord(parsed as Record<string, unknown>, sessionId));
  } catch {
    return undefined;
  }
}

function captureSessionScroll(container: HTMLElement): SessionScrollPosition {
  const containerTop = container.getBoundingClientRect().top;
  const anchor = Array.from(container.querySelectorAll<HTMLElement>('article.message[id]'))
    .find(element => element.getBoundingClientRect().bottom >= containerTop);
  return {
    top: Math.max(0, container.scrollTop),
    fromBottom: Math.max(0, container.scrollHeight - container.scrollTop - container.clientHeight),
    anchorId: anchor?.id,
    anchorOffset: anchor ? anchor.getBoundingClientRect().top - containerTop : undefined,
    updatedAt: Date.now(),
  };
}

function writeSessionScroll(cwd: string, sessionId: string, position: SessionScrollPosition): void {
  try {
    const key = scrollStorageKey(cwd);
    const parsed = JSON.parse(sessionStorage.getItem(key) ?? '{}') as unknown;
    const previous = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? Object.entries(parsed as Record<string, unknown>)
      : [];
    const entries: Array<[string, SessionScrollPosition]> = [[sessionId, position]];
    for (const [id, value] of previous) {
      const normalized = normalizeSessionScroll(value);
      if (id !== sessionId && id.length <= 500 && normalized) entries.push([id, normalized]);
    }
    const bounded = Object.fromEntries(entries
      .sort(([, left], [, right]) => right.updatedAt - left.updatedAt)
      .slice(0, SESSION_SCROLL_LIMIT));
    sessionStorage.setItem(key, JSON.stringify(bounded));
  } catch {
    // Scroll restoration is a best-effort view preference.
  }
}

function isActivePhase(phase?: string): boolean {
  return Boolean(phase && !['completed', 'failed', 'stopped'].includes(phase));
}

function displayToolName(name: string): string {
  const match = /^mcp__([^_]+(?:_[^_]+)*)__([^_]+(?:_[^_]+)*?)(?:__[a-f0-9]{10})?$/u.exec(name);
  return match ? `MCP ${match[1]} / ${match[2]}` : name;
}

interface FileSuggestion {
  path: string;
  isDirectory: boolean;
}

function rankFileSuggestions(items: FileSuggestion[], query: string): FileSuggestion[] {
  const normalized = query.toLocaleLowerCase();
  const scored = items.flatMap(item => {
    if (!normalized) return [{ item, score: item.isDirectory ? 0 : 1 }];
    const value = item.path.toLocaleLowerCase();
    const exact = value.indexOf(normalized);
    if (exact >= 0) return [{ item, score: exact * 2 + (item.isDirectory ? 0 : 1) }];
    let cursor = 0;
    let gaps = 0;
    for (const character of normalized) {
      const found = value.indexOf(character, cursor);
      if (found < 0) return [];
      gaps += found - cursor;
      cursor = found + 1;
    }
    return [{ item, score: 1_000 + gaps + (item.isDirectory ? 0 : 1) }];
  });
  return scored.sort((left, right) => left.score - right.score || left.item.path.localeCompare(right.item.path))
    .map(entry => entry.item);
}

function locationMessageId(hash: string): string | undefined {
  if (!hash.startsWith('#') || hash.length < 2) return undefined;
  try { return decodeURIComponent(hash.slice(1)); } catch { return undefined; }
}

function historyGapMessageIds(session: StoredSession | undefined): Set<string> {
  const gaps = new Set<string>();
  const ranges = session?.messagePage?.loadedRanges ?? [];
  let offset = 0;
  ranges.forEach((range, index) => {
    if (index > 0 && session?.messages[offset]) gaps.add(session.messages[offset]!.id);
    offset += range.end - range.start;
  });
  return gaps;
}

function ChatView({ onStreamingUpdate, terminalControl, chooseDraftCheckout, workspaceTabs, familyTab, selectFamilyTab }: ChatViewProps) {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const sessions = useSessionStore(state => state.sessions);
  const currentSession = sessions.find(session => session.id === id);
  const lastMessageId = currentSession?.messages.at(-1)?.id;
  const workspace = useSessionStore(state => state.workspace);
  const mobileKeyboard = useMobileKeyboard(mobileKeyboardViewKey(workspace?.id, workspace?.cwd, id, location.key));
  const selectedProviderType = useSessionStore(state => state.providers.active);
  const [hostProvider,setHostProvider]=useState<{sessionId:string;provider:string}>();
  const providerIntent=useRef(selectedProviderType);
  useEffect(()=>{
    if(providerIntent.current!==selectedProviderType){providerIntent.current=selectedProviderType;setHostProvider(undefined);}
  },[selectedProviderType]);
  useEffect(()=>{
    setHostProvider(currentSession?.providerConfig?.type?{sessionId:currentSession.id,provider:currentSession.providerConfig.type}:undefined);
  },[currentSession?.id,currentSession?.providerConfig?.type]);
  const [effectiveConfiguration, setEffectiveConfiguration] = useState<EffectiveConfiguration>();
  const configurationKey = `${workspace?.id ?? ''}:${currentSession?.id ?? ''}`;
  const [configurationReadyFor, setConfigurationReadyFor] = useState<string>();
  // A routed assistant records the logical selection separately from physical billing.
  // Restore that saved selection, rather than the global provider's startup fallback.
  const savedVirtualSelection = [...currentSession?.messages ?? []].reverse()
    .find(message => message.role === 'assistant' && !message.metadata?.outputError)?.metadata?.selection as { provider?: unknown; id?: unknown } | undefined;
  const savedVirtualProvider = typeof savedVirtualSelection?.provider === 'string'
    && savedVirtualSelection.id === (currentSession?.model ?? effectiveConfiguration?.values.model)
    ? savedVirtualSelection.provider as ProviderType : undefined;
  const activeProviderType = (effectiveConfiguration?.provenance.provider?.scope === 'environment'
    ? effectiveConfiguration.values.provider
    : currentSession?.draft ? effectiveConfiguration?.values.provider : savedVirtualProvider ?? (hostProvider?.sessionId===currentSession?.id?hostProvider?.provider:undefined)) as ProviderType | undefined ?? selectedProviderType;
  const providerConfig = useSessionStore(state => state.providers.available[activeProviderType]);
  const sharedModelCatalog = useSessionStore(state => state.providers.catalog);
  const [modelFrame,setModelFrame]=useState<{view:string;data?:ModelCatalog}>();
  const modelRequest=useRef(0);
  const currentRun = useSessionStore(state => id ? getStoredRun(state.runs, id) : undefined);
  const input = useSessionStore(state => id ? getSessionRecord(state.drafts, id) ?? '' : '');
  const attachments = useSessionStore(state => id ? getSessionRecord(state.attachments, id) ?? EMPTY_ATTACHMENTS : EMPTY_ATTACHMENTS);
  const setDraft = useSessionStore(state => state.setDraft);
  const createLocalSession = useSessionStore(state => state.createSession);
  const addAttachments = useSessionStore(state => state.addAttachments);
  const removeAttachment = useSessionStore(state => state.removeAttachment);
  const clearAttachments = useSessionStore(state => state.clearAttachments);
  const setActiveSession = useSessionStore(state => state.setActiveSession);
  const removeSession = useSessionStore(state => state.removeSession);
  const replaceSession = useSessionStore(state => state.replaceSession);
  const syncSession = useSessionStore(state => state.syncSession);
  const mergeMessagePage = useSessionStore(state => state.mergeMessagePage);
  const setRun = useSessionStore(state => state.setRun);
  const upsertAssistantMessage = useSessionStore(state => state.upsertAssistantMessage);
  const updateSessionSettings = useSessionStore(state => state.updateSessionSettings);
  const renameLocalSession = useSessionStore(state => state.renameSession);
  const { t, locale } = useI18n();
  const [preferences] = usePreferences();
  const [starting, setStarting] = useState(false);
  const [stagedEdit, setStagedEdit] = useState<{ sessionId: string; messageId: string; previousDraft: string; previousAttachments: DraftAttachment[] }>();
  useEffect(() => { setStagedEdit(undefined); }, [id, workspace?.cwd]);
  const [queueMode, setQueueMode] = useState<QueueMode>('steer');
  const setNotice = (message?: string, level: NoticeLevel = 'error', options: { id?: string; progress?: number; timeoutMs?: number } = {}) => {
    if (message) publishNotice(message, { level, ...options });
  };
  // Failure can settle before SSE attaches (or be restored by readiness/GET).
  // Publish from admitted state as well as the live frame, using one stable ID.
  useEffect(() => {
    if (currentRun?.phase === 'failed') publishNotice(currentRun.error || t('chat.unexpectedError'), {
      level: 'error', id: `run-error:${currentRun.sessionId}:${currentRun.id}`,
    });
  }, [currentRun?.id, currentRun?.sessionId, currentRun?.phase, currentRun?.error, t]);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [top, setTop] = useState<{ owner: string; kind: TopPanel; familyHost?: HTMLDivElement }>();
  const [sideFamilyHost, setSideFamilyHost] = useState<HTMLDivElement | null>(null);
  const topRequest = useRef(0), toolbar = useRef<HTMLElement>(null), topInvoker = useRef<HTMLElement | null>(null);
  const closeTop = () => { ++topRequest.current; setTop(undefined); };
  const dismissTop = () => { closeTop(); if (topInvoker.current?.isConnected) topInvoker.current.focus(); };
  const [branches, setBranches] = useState<Array<{ id: string; title?: string; parentId?: string; depth: number }>>([]);
  const [info, setInfo] = useState<SessionInfo>();
  const [sidePanel, setSidePanel] = useState<{ view: string; open: boolean; id?: string; seed?: string; focusOnOpen?: boolean }>();
  const [preview, setPreview] = useState<{ view: string | WorkspaceTabHosts; child: string }>();
  const [sideMember, setSideMember] = useState<{ view: string; id: string }>();
  const openingSide = useRef<AbortController | undefined>(undefined);
  const sideTabFocus = useRef<SideTabFocus | undefined>(undefined);
  const [commandRun, setCommandRun] = useState<CommandSnapshot>();
  const hasCommands = !!(commandRun || currentSession?.commands?.length);
  useEffect(() => {
    if (hasCommands) void import('./command-run-card.css').catch(() => undefined);
  }, [hasCommands]);
  const [paletteFrame, setPaletteFrame] = useState<{view:string;items:PaletteItem[]}>();
  const paletteRequest=useRef(0);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string>();
  useEffect(() => { setDismissedSuggestions(undefined); }, [input, currentSession?.id]);
  const [fileIndex, setFileIndex] = useState<{ items: FileSuggestion[]; truncated: boolean }>({ items: [], truncated: false });
  const [remoteFileSuggestions, setRemoteFileSuggestions] = useState<FileSuggestion[]>([]);
  const [nearBottom, setNearBottom] = useState(true);
  const [unseenMessages, setUnseenMessages] = useState(0);
  const [capabilities, setCapabilities] = useState<AgentCapabilities>();
  const [widgetFrame,setWidgetFrame]=useState<{view:string;rows:ExtensionWidget[]}>();
  const [compactionRequest, setCompactionRequest] = useState<string>();
  const [compactionFrame, setCompactionFrame] = useState<{ view: string; queue?: ManualCompactionQueue }>();
  const [automaticCompacting, setAutomaticCompacting] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultWarning, setDefaultWarning] = useState(false);
  const [selection, setSelection] = useState<CapturedSelection>();
  const [sessionUnavailable, setSessionUnavailable] = useState<string>();
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [connectionEpoch, reconnect] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const interactionLifetime = useRef(new InteractionViewLifetime());
  const interactionView = interactionLifetime.current.enter(queueInteractionViewKey(workspace?.id, workspace?.cwd, id, location.key,
    { pathname: location.pathname, search: location.search, hash: location.hash }));
  // Map selection navigates within this journal; other popovers belong to the exact address.
  const activeTop = top && top.owner === (top.kind === 'map' ? configurationKey : interactionView)
    && (top.kind !== 'agents' || top.familyHost === (sideFamilyHost ?? undefined)) ? top.kind : undefined;
  useEscapeLayer(!!activeTop, 'menu', dismissTop, toolbar);
  const interactionMount = useRef<symbol | undefined>(Symbol('interaction owner'));
  useLayoutEffect(() => {
    const mount = interactionMount.current ?? Symbol('mounted interaction owner');
    interactionMount.current = mount;
    return () => { if (interactionMount.current === mount) interactionMount.current = undefined; };
  }, []);
  const interactionEpoch = interactionEpochKey(interactionView, currentRun?.id);
  const manualQueue = compactionFrame?.view === interactionView ? compactionFrame.queue : undefined;
  const compacting = Boolean(manualQueue ? manualQueue.phase !== 'recall' : compactionRequest === interactionView);
  const canPark = manualQueue?.phase === 'compacting';
  const historyMutation = useRef<AbortController | undefined>(undefined);
  useLayoutEffect(() => {
    setStarting(false);
    return () => { historyMutation.current?.abort(); historyMutation.current = undefined; };
  }, [interactionView]);
  const interactionScopeRef = useRef({ workspaceId: workspace?.id, cwd: workspace?.cwd, sessionId: id, runId: currentRun?.id });
  interactionScopeRef.current = { workspaceId: workspace?.id, cwd: workspace?.cwd, sessionId: id, runId: currentRun?.id };
  const palette=paletteFrame?.view===interactionView?paletteFrame.items:[];
  const paletteSession=currentSession?.draft?undefined:currentSession?.id;
  const modelCatalog=modelFrame?.view===interactionView?modelFrame.data:paletteSession?undefined:sharedModelCatalog;
  const loadModelCatalog=async()=>{
    const ticket=++modelRequest.current;
    const {data}=await getModelCatalog(workspace?.id,false,paletteSession);
    if(ticket===modelRequest.current && interactionMount.current && interactionAddressRef.current===interactionView)
      setModelFrame({view:interactionView,data});
  };
  const interactionAddressRef = useRef(interactionView);
  interactionAddressRef.current = interactionView;
  const interactionEpochRef = useRef(interactionEpoch);
  interactionEpochRef.current = interactionEpoch;
  const interactionWatermark = useRef({ view: interactionView, sequence: 0 });
  if (interactionWatermark.current.view !== interactionView) interactionWatermark.current = { view: interactionView, sequence: 0 };
  const [componentFrames, setComponentFrames] = useState<{ view: string; requests: TerminalComponentSnapshot[] }>({ view: interactionView, requests: [] });
  const componentAuthority = useRef({ view: interactionView, sequence: -1, requests: [] as TerminalComponentSnapshot[] });
  if (componentAuthority.current.view !== interactionView) componentAuthority.current = { view: interactionView, sequence: -1, requests: [] };
  const ownsPresentation=(snapshot:AgentStateSnapshot,sequence:number)=>interactionMount.current && interactionAddressRef.current===interactionView && snapshot.sessionId===id
    && Number.isSafeInteger(snapshot.lastSequence) && snapshot.lastSequence>=Math.max(sequence,interactionWatermark.current.sequence)
    && !getRunAuthority(useSessionStore.getState().runAuthorities,snapshot.sessionId)?.deleted;
  const acceptComponents = (snapshot: AgentStateSnapshot) => {
    if (!Array.isArray(snapshot.components) || !ownsPresentation(snapshot,componentAuthority.current.sequence)) return;
    const requests = (snapshot.components ?? []).filter(frame => typeof frame.id === 'string' && typeof frame.output === 'string'
      && Number.isSafeInteger(frame.revision) && frame.revision >= 0 && frame.cwd === workspace?.cwd).slice(0, 16);
    componentAuthority.current = { view: interactionView, sequence: snapshot.lastSequence, requests };
    setComponentFrames({ view: interactionView, requests });
  };
  const [markdownFrames,setMarkdownFrames]=useState<{view:string;items:ReadonlyMap<string,string>;calls:ReadonlyMap<string,{text:string;sequence?:number}>}>({view:interactionView,items:new Map(),calls:new Map()});
  const [customRows,setCustomRows]=useState<{view:string;items:Array<{id:string;text:string}>}>();
  const syncTranscript=(state:AgentStateResponse,sequence:number)=>{
    syncSession(state.session);
    const rows=state.visibleCustom;
    if(!ownsPresentation(state,-1))return;
    if(state.lastSequence>=sequence)setWidgetFrame({view:interactionView,rows:state.session.cwd===workspace?.cwd && Array.isArray(state.widgets)?state.widgets:[]});
    setCustomRows({view:interactionView,items:rows?.cwd===workspace?.cwd && Array.isArray(rows?.items) && rows.items.length<=256
      ?rows.items.filter(row=>row && typeof row.id==='string' && typeof row.text==='string'):[]});
  };
  const markdownAuthority=useRef({view:interactionView,sequence:-1});
  if(markdownAuthority.current.view!==interactionView)markdownAuthority.current={view:interactionView,sequence:-1};
  const acceptMarkdown=(snapshot:AgentStateSnapshot)=>{
    if(!ownsPresentation(snapshot,markdownAuthority.current.sequence))return;
    const owner=markdownAuthority.current={view:interactionView,sequence:snapshot.lastSequence};
    if(!snapshot.markdown){setMarkdownFrames({view:interactionView,items:new Map(),calls:new Map()});return;}
    void import('./markdown-snapshot').then(({readMarkdownSnapshot})=>{
      if(markdownAuthority.current!==owner || !ownsPresentation(snapshot,owner.sequence))return;
      const value=readMarkdownSnapshot(snapshot.markdown,workspace?.cwd);
      if(value)setMarkdownFrames({view:interactionView,items:value.items,calls:value.calls});
    }).catch(()=>{});
  };
  const componentAction = async (componentId: string, input: { keys?: string[]; cancelled?: boolean }, signal?: AbortSignal) => {
    const authority = componentAuthority.current;
    const frame = authority.requests.find(item => item.id === componentId);
    if (!id || authority.view !== interactionView || interactionAddressRef.current !== interactionView || !frame) return;
    const response = await sendTerminalComponentInput(id, componentId, { revision: frame.revision, ...input }, signal);
    if (interactionAddressRef.current !== interactionView || !interactionMount.current || signal?.aborted) return;
    if (response.success && response.data) acceptComponents(response.data);
    else {
      const canonical = await getAgentState(id);
      if (canonical.success && canonical.data) acceptComponents(canonical.data);
      throw new Error(t('chat.extensionInteractionFailed'));
    }
  };
  const interactionLedger = useRef(new InteractionPresentationLedger());
  const ledgerFor = (runId: string) => interactionLedger.current.forRun(runId);
  // Observe the accepted store, not just Chat's own GET/SSE path. App polling can
  // commit an empty baseline and then a new head before Chat's next resync.
  useLayoutEffect(() => {
    if (!id) return;
    interactionLedger.current.clear();
    const observe = () => {
      const state = useSessionStore.getState();
      const run = getStoredRun(state.runs, id);
      if (!run || run.sessionId !== id || (workspace && run.cwd !== workspace.cwd)) return;
      interactionLedger.current.observe(run);
    };
    observe();
    return useSessionStore.subscribe(observe);
  }, [interactionView]);
  const acceptInteractionSnapshot = (snapshot: AgentStateSnapshot, captured?: RunRequestGuard): boolean => {
    acceptComponents(snapshot);acceptMarkdown(snapshot);
    if (!interactionMount.current || !id || interactionWatermark.current.view !== interactionView || snapshot.sessionId !== id
      || (snapshot.run && workspace && snapshot.run.cwd !== workspace.cwd)) return false;
    const current = useSessionStore.getState();
    const live = getStoredRun(current.runs, id);
    const authority = getRunAuthority(current.runAuthorities, id);
    if (authority?.deleted || !isFreshInteractionSnapshot(snapshot, interactionReplyComparison(current, id, captured),
      Math.max(interactionWatermark.current.sequence, authority?.sequence ?? 0))) return false;
    const ledger = snapshot.run ? ledgerFor(snapshot.run.id) : undefined;
    // The store also owns retired IDs, deletion tombstones and workspace epochs.
    // Do not consume a watermark (or close a ledger) when it rejects this run.
    const admitted = setRun(id, reconcileInteractionSnapshot(snapshot.run, ledger?.closed), {
      ...(captured ?? { epoch: current.runEpoch, authority, activeSessionId: current.activeSessionId }),
      ...(snapshot.run ? { snapshotSequence: snapshot.lastSequence } : { absenceSequence: snapshot.lastSequence }),
    });
    if (!admitted) return false;
    interactionWatermark.current.sequence = snapshot.lastSequence;
    if (live && live.id !== snapshot.run?.id) for (const request of orderedExtensionRequests(live)) ledgerFor(live.id).closed.add(request.id);
    if (ledger) {
      const requests = orderedExtensionRequests(snapshot.run);
      for (const request of requests) {
        // The first accepted projection is restoration, not live attention.
        // Later new IDs in this observed run can first appear via polling/resync.
        if (!ledger.restored && !ledger.known.has(request.id)) ledger.sounded.add(request.id);
        ledger.known.add(request.id);
      }
      ledger.restored = true;
      if (live?.id === snapshot.run?.id) for (const request of orderedExtensionRequests(live)) {
        if (!requests.some(entry => entry.id === request.id)) ledger.closed.add(request.id);
      }
    }
    return true;
  };
  const interactions = currentRun && currentRun.sessionId === id && (!workspace || currentRun.cwd === workspace.cwd)
    ? orderedExtensionRequests(currentRun).filter(request => !ledgerFor(currentRun.id).closed.has(request.id)) : [];
  const nativeComponents = componentFrames.view === interactionView ? componentFrames.requests : [];
  const displayedComponent = nativeComponents[0] && (!interactions[0] || nativeComponents[0].createdAt < interactions[0].createdAt) ? nativeComponents[0] : undefined;
  const displayedInteraction = displayedComponent ? undefined : interactions[0];
  useEffect(() => {
    if (!displayedInteraction || !currentRun) return;
    const ledger = ledgerFor(currentRun.id);
    // App may render a poll before Chat classifies it; do not consume unknown attention.
    if (!ledger.known.has(displayedInteraction.id) || ledger.sounded.has(displayedInteraction.id)) return;
    ledger.sounded.add(displayedInteraction.id);
    if (preferences.sound && preferences.soundEvents.attention) playCompletionSound(preferences.soundVolume, true);
    if (preferences.notifications && preferences.notificationEvents.attention
      && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(useSessionStore.getState().sessions.find(session => session.id === id)?.title || 'AiHarness', { body: displayedInteraction.message, tag: `agent:${id}:attention` });
    }
  }, [interactionEpoch, displayedInteraction, preferences.sound, preferences.soundEvents.attention,
    preferences.soundVolume, preferences.notifications, preferences.notificationEvents.attention, currentSession?.title, id]);
  useEffect(() => {
    interactionEpochRef.current = interactionEpoch;
    return () => { interactionEpochRef.current = ''; };
  }, [interactionEpoch]);
  const interactionViewKey = interactionEpoch;
  const interactionViewRef = useRef(interactionViewKey);
  interactionViewRef.current = interactionViewKey;
  const interactionFocusKey = JSON.stringify([workspace?.id, workspace?.cwd, id, currentRun?.id,
    displayedInteraction?.id, displayedInteraction?.kind]);
  const interactionFocusAdmission = useRef({ view: interactionViewKey, request: interactionFocusKey, allowed: true });
  if (interactionFocusAdmission.current.request !== interactionFocusKey) {
    interactionFocusAdmission.current = { view: interactionViewKey, request: interactionFocusKey, allowed: true };
  } else if (interactionFocusAdmission.current.view !== interactionViewKey) {
    // Re-presenting the same pending request in a replacement route is not new focus intent.
    interactionFocusAdmission.current = { view: interactionViewKey, request: interactionFocusKey, allowed: false };
  }
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const previousMessageCount = useRef(0);
  const readingTail = useRef<string | undefined>(undefined);
  const pendingScrollAnchor = useRef<{
    messageId: string;
    offset: number;
    scrollTop: number;
    scrollHeight: number;
    messageCount: number;
  } | undefined>(undefined);
  const pendingSessionScroll = useRef<SessionScrollPosition | undefined>(undefined);
  const latestSessionScroll = useRef<{ cwd: string; sessionId: string; position: SessionScrollPosition } | undefined>(undefined);
  const scrollSaveTimer = useRef<number | undefined>(undefined);
  const requestedScrollTarget = useRef<string | undefined>(undefined);
  const lastScrolledTarget = useRef<string | undefined>(undefined);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const settingMutationVersions = useRef(new Map<string, number>());
  const effectiveRefreshVersion = useRef(0);
  const composingRef = useRef(false);
  const lastCompositionEndRef = useRef(-Infinity);
  const scrollRestoration = useRef<(() => void) | undefined>(undefined);
  const streamContent = useRef(new Map<string, string>());
  const streamReasoning = useRef(new Map<string, string>());
  const mentionMatch = input.match(/(^|\s)@(?:"([^"]*)|([^\s"]*))$/);
  const mentionQuery = mentionMatch ? (mentionMatch[2] ?? mentionMatch[3] ?? '') : undefined;
  const targetMessageId = locationMessageId(location.hash);
  const targetMessageLoaded = Boolean(targetMessageId
    && currentSession?.messages.some(message => message.id === targetMessageId));
  const virtualized = (currentSession?.messages.length ?? 0) > 120;
  const messageVirtualizer = useVirtualizer({
    count: virtualized ? currentSession?.messages.length ?? 0 : 0,
    getScrollElement: () => messagesContainerRef.current,
    estimateSize: () => 148,
    overscan: 8,
    getItemKey: index => currentSession?.messages[index]?.id ?? index,
  });

  useEffect(() => {
    setSessionUnavailable(undefined);
    if (currentSession) setActiveSession(currentSession.id);
  }, [id, currentSession?.id, setActiveSession]);

  const refreshPalette=useCallback(async()=>{
    if(interactionAddressRef.current!==interactionView)return;
    const mount=interactionMount.current, ticket=++paletteRequest.current;
    const result=await getAgentPalette(workspace?.cwd,workspace?.id,paletteSession);
    if(interactionMount.current!==mount || interactionAddressRef.current!==interactionView || ticket!==paletteRequest.current)return;
    if(result.success && result.data)setPaletteFrame({view:interactionView,items:result.data});
    return result;
  },[workspace?.cwd,workspace?.id,paletteSession,interactionView]);

  const paletteReady=!!currentSession && !!workspace?.cwd;
  useEffect(() => { if(paletteReady) void refreshPalette(); }, [paletteReady,refreshPalette]);

  useEffect(() => {
    let current = true;
    setAutomaticCompacting(false);
    setEffectiveConfiguration(undefined);
    setConfigurationReadyFor(undefined);
    setDefaultWarning(false);
    if (!workspace?.id) {
      setEffectiveConfiguration(undefined);
      return () => { current = false; };
    }
    void getEffectiveConfiguration(
      workspace.id,
      currentSession?.draft ? undefined : currentSession?.id,
    ).then(result => {
      if (!current) return;
      if (!result.success || !result.data) {
        setNotice(result.error || t('settings.defaults.failed'));
        return;
      }
      setEffectiveConfiguration(result.data);
      setConfigurationReadyFor(configurationKey);
    });
    return () => { current = false; };
  }, [currentSession?.draft, currentSession?.id, workspace?.id, configurationKey]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || CSS.supports('field-sizing', 'content')) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(240, Math.max(44, textarea.scrollHeight))}px`;
  }, [input, currentSession?.id, locale, activeProviderType]);

  useEffect(() => {
    const focusPrompt = () => textareaRef.current?.focus();
    window.addEventListener('aih-focus-prompt', focusPrompt);
    return () => window.removeEventListener('aih-focus-prompt', focusPrompt);
  }, []);


  useEffect(() => {
    if (!(workspace?.operationTrusted ?? workspace?.trusted)) {
      setFileIndex({ items: [], truncated: false });
      return;
    }
    const controller = new AbortController();
    void searchFiles(workspace.cwd, '', controller.signal).then(result => {
      if (controller.signal.aborted || !result.success || !result.data) return;
      setFileIndex({
        items: [
          ...(result.data.directories ?? []).map(path => ({ path, isDirectory: true })),
          ...result.data.files.map(path => ({ path, isDirectory: false })),
        ],
        truncated: result.data.truncated,
      });
    });
    return () => controller.abort();
  }, [workspace?.cwd, workspace?.operationTrusted, workspace?.trusted]);

  useEffect(() => {
    if (mentionQuery === undefined || !(workspace?.operationTrusted ?? workspace?.trusted) || !fileIndex.truncated || !mentionQuery) {
      setRemoteFileSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchFiles(workspace.cwd, mentionQuery, controller.signal).then(result => {
        if (controller.signal.aborted || !result.success || !result.data) return;
        setRemoteFileSuggestions([
          ...(result.data.directories ?? []).map(path => ({ path, isDirectory: true })),
          ...result.data.files.map(path => ({ path, isDirectory: false })),
        ]);
      });
    }, 160);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [fileIndex.truncated, mentionQuery, workspace?.cwd, workspace?.operationTrusted, workspace?.trusted]);

  useLayoutEffect(() => {
    const sessionId = currentSession?.id;
    const cwd = workspace?.cwd;
    const saved = sessionId && cwd && !targetMessageId ? readSessionScroll(cwd, sessionId) : undefined;
    const startsNearBottom = !saved || saved.fromBottom < 96;
    latestSessionScroll.current = undefined;
    pendingSessionScroll.current = saved;
    nearBottomRef.current = startsNearBottom;
    previousMessageCount.current = currentSession?.messages.length ?? 0;
    readingTail.current = lastMessageId;
    requestedScrollTarget.current = undefined;
    setNearBottom(startsNearBottom);
    setUnseenMessages(0);
    return () => {
      if (scrollSaveTimer.current !== undefined) {
        window.clearTimeout(scrollSaveTimer.current);
        scrollSaveTimer.current = undefined;
      }
      const latest = latestSessionScroll.current;
      if (latest && latest.sessionId === sessionId && latest.cwd === cwd) {
        writeSessionScroll(latest.cwd, latest.sessionId, latest.position);
      }
    };
  }, [currentSession?.id, workspace?.cwd]);

  useLayoutEffect(() => {
    pendingScrollAnchor.current = undefined;
    lastScrolledTarget.current = undefined;
    if (targetMessageId) pendingSessionScroll.current = undefined;
    setLoadingHistory(false);
    return () => scrollRestoration.current?.();
  }, [interactionView]);

  useEffect(() => {
    const sessionId = currentSession?.id;
    const cwd = workspace?.cwd;
    if (!sessionId || !cwd) return;
    const save = () => {
      const container = messagesContainerRef.current;
      if (!container) return;
      const position = captureSessionScroll(container);
      latestSessionScroll.current = { cwd, sessionId, position };
      writeSessionScroll(cwd, sessionId, position);
    };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [currentSession?.id, workspace?.cwd]);

  useEffect(() => {
    const resume = () => reconnect(epoch => epoch + 1);
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, []);

  useLayoutEffect(() => {
    let disposeRestoration: (() => void) | undefined;
    const count = currentSession?.messages.length ?? 0;
    const container = messagesContainerRef.current;
    const preserved = pendingScrollAnchor.current;
    const savedPosition = pendingSessionScroll.current;
    const savedAnchorLoaded = !savedPosition?.anchorId
      || Boolean(currentSession?.messages.some(message => message.id === savedPosition.anchorId));
    if (container && savedPosition && count > 0 && savedAnchorLoaded) {
      pendingSessionScroll.current = undefined;
      if (savedPosition.fromBottom < 96) {
        container.scrollTop = container.scrollHeight;
      } else {
        if (virtualized) messageVirtualizer.scrollToOffset(savedPosition.top, { align: 'start' });
        else container.scrollTop = savedPosition.top;
        const restoreSavedAnchor = (): boolean => {
          if (!savedPosition.anchorId) return false;
          const anchor = document.getElementById(savedPosition.anchorId);
          if (!anchor) return false;
          const currentOffset = anchor.getBoundingClientRect().top - container.getBoundingClientRect().top;
          const target = container.scrollTop + currentOffset - (savedPosition.anchorOffset ?? 0);
          if (virtualized) messageVirtualizer.scrollToOffset(target, { align: 'start' });
          else container.scrollTop = target;
          return true;
        };
        if (!restoreSavedAnchor() && virtualized && savedPosition.anchorId) {
          const index = currentSession?.messages.findIndex(message => message.id === savedPosition.anchorId) ?? -1;
          if (index >= 0) messageVirtualizer.scrollToIndex(index, { align: 'start' });
        }
        disposeRestoration = restoreWhileOwned(container, restoreSavedAnchor);
      }
    } else if (savedPosition) {
      // Keep the position until cached or remote messages have been materialized.
    } else if (container && preserved && count !== preserved.messageCount) {
      const restoreAnchor = (): boolean => {
        const currentAnchor = document.getElementById(preserved.messageId);
        if (!currentAnchor) return false;
        const nextOffset = currentAnchor.getBoundingClientRect().top - container.getBoundingClientRect().top;
        const targetScrollTop = container.scrollTop + nextOffset - preserved.offset;
        if (virtualized) messageVirtualizer.scrollToOffset(targetScrollTop, { align: 'start' });
        else container.scrollTop = targetScrollTop;
        return true;
      };
      if (restoreAnchor()) {
        pendingScrollAnchor.current = undefined;
        disposeRestoration = restoreWhileOwned(container, restoreAnchor);
      } else if (virtualized) {
        const index = currentSession?.messages.findIndex(message => message.id === preserved.messageId) ?? -1;
        if (index >= 0) messageVirtualizer.scrollToIndex(index, { align: 'start' });
        let attempts = 0;
        disposeRestoration = restoreWhileOwned(container, () => {
          if (restoreAnchor()) {
            if (pendingScrollAnchor.current === preserved) pendingScrollAnchor.current = undefined;
          } else if (++attempts === 5) {
            container.scrollTop = preserved.scrollTop + Math.max(0, container.scrollHeight - preserved.scrollHeight);
            if (pendingScrollAnchor.current === preserved) pendingScrollAnchor.current = undefined;
          }
        });
      } else {
        container.scrollTop = preserved.scrollTop + Math.max(0, container.scrollHeight - preserved.scrollHeight);
        pendingScrollAnchor.current = undefined;
      }
    } else if (preserved) {
      // Keep the anchor until the requested page actually changes the message window.
    } else if (container && targetMessageId) {
      const targetKey = `${currentSession?.id ?? ''}:${targetMessageId}`;
      const target = document.getElementById(targetMessageId);
      if (target && lastScrolledTarget.current !== targetKey) {
        target.scrollIntoView({ block: 'center' });
        lastScrolledTarget.current = targetKey;
      } else if (virtualized && targetMessageLoaded && lastScrolledTarget.current !== targetKey) {
        const index = currentSession?.messages.findIndex(message => message.id === targetMessageId) ?? -1;
        if (index >= 0) {
          messageVirtualizer.scrollToIndex(index, { align: 'center' });
          scrollRestoration.current?.();
          scrollRestoration.current = restoreWhileOwned(container, () => {
            if (interactionAddressRef.current !== interactionView) return;
            document.getElementById(targetMessageId)?.scrollIntoView({ block: 'center' });
            lastScrolledTarget.current = targetKey;
          });
        }
      }
    } else if (nearBottomRef.current && nearBottom) {
      container?.scrollTo({ top: container.scrollHeight, behavior: previousMessageCount.current ? 'smooth' : 'auto' });
    }
    // Reading evidence is independent of anchor/target restoration ownership.
    if (!nearBottom) setUnseenMessages(unseenMessagesAfter(currentSession?.messages ?? [], readingTail.current));
    previousMessageCount.current = count;
    // Layout/near-bottom rerenders do not retire this same-view settling lease.
    // A new lease or the identity-scoped effect above does; newer offsets also do.
    if (disposeRestoration) {
      scrollRestoration.current?.();
      scrollRestoration.current = disposeRestoration;
    }
  }, [currentSession?.messages, interactionView, messageVirtualizer, nearBottom, targetMessageId, targetMessageLoaded, virtualized]);

  // Presentation language must not retire an in-flight read for the same address.
  const reportHistoryTargetFailure = useEffectEvent((error?: string) => setNotice(error || t('chat.historyLoadFailed')));
  useEffect(() => {
    if (!id || id.startsWith('draft:') || !currentSession || !targetMessageId || targetMessageLoaded) return;
    const controller = new AbortController();
    setLoadingHistory(true);
    void getSessionMessages(id, { around: targetMessageId, limit: 80, signal: controller.signal }).then(result => {
      if (controller.signal.aborted || interactionAddressRef.current !== interactionView) return;
      if (result.success && result.data) mergeMessagePage(id, result.data);
      else reportHistoryTargetFailure(result.error);
      setLoadingHistory(false);
    });
    return () => controller.abort();
  }, [currentSession?.id, id, interactionView, mergeMessagePage, targetMessageId, targetMessageLoaded]);

  useEffect(() => {
    const saved = pendingSessionScroll.current;
    const anchorId = saved?.anchorId;
    if (!id || id.startsWith('draft:') || !anchorId
      || currentSession?.messages.some(message => message.id === anchorId)) return;
    const requestKey = `${interactionView}:${anchorId}`;
    if (requestedScrollTarget.current === requestKey) return;
    requestedScrollTarget.current = requestKey;
    const controller = new AbortController();
    void getSessionMessages(id, { around: anchorId, limit: 80, signal: controller.signal }).then(result => {
      if (controller.signal.aborted || interactionAddressRef.current !== interactionView) return;
      if (result.success && result.data) mergeMessagePage(id, result.data);
      else {
        pendingSessionScroll.current = { ...saved, anchorId: undefined, anchorOffset: undefined };
        setNotice(result.error || t('chat.historyLoadFailed'));
      }
    });
    return () => {
      controller.abort();
      if (requestedScrollTarget.current === requestKey) requestedScrollTarget.current = undefined;
    };
  }, [currentSession?.messages, id, interactionView, mergeMessagePage, t]);

  useEffect(() => {
    // Do not start a disposable unknown-cwd stream before workspace bootstrap.
    // Its first frames cannot belong to the later admitted workspace lifetime.
    if (!workspace?.id || !workspace.cwd || !id || id.startsWith('draft:')) return;
    const controller = new AbortController();
    let sequence = 0, terminalSequence = 0, compactionSequence = -1;
    const ownsView = () => !controller.signal.aborted && interactionAddressRef.current === interactionView;
    const restoreCompaction = (at: number, queue?: ManualCompactionQueue) => {
      if (ownsView() && at >= compactionSequence) {
        compactionSequence = at;
        setCompactionFrame({ view: interactionView, queue });
      }
    };
    const restorePartial = (run?: AgentRunSnapshot) => {
      const partial = run?.partialMessage;
      if (!partial) return;
      streamContent.current.set(partial.id, partial.content);
      streamReasoning.current.set(partial.id, partial.reasoning ?? '');
      upsertAssistantMessage(id, partial.id, partial.content, partial.reasoning);
    };
    let frame = 0;
    const showMessage = (messageId: string) => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (!ownsView() || !isActivePhase(getStoredRun(useSessionStore.getState().runs, id)?.phase)) return;
        const content = streamContent.current.get(messageId) ?? '';
        upsertAssistantMessage(id, messageId, content, streamReasoning.current.get(messageId));
        onStreamingUpdate?.(content);
      });
    };

    let progressRefresh:number|undefined;
    const readTranscript=()=>getAgentState(id,80,true,controller.signal);
    const applyTranscript=(data:AgentStateResponse,guard:RunRequestGuard)=>{
      restoreCompaction(data.lastSequence, data.manualCompaction);
      const accepted=acceptInteractionSnapshot(data,guard);
      const synced=accepted||canSyncCanonicalSession(useSessionStore.getState(),id,data,guard,interactionWatermark.current.sequence);
      if(synced)syncTranscript(data,sequence);
      if(accepted)sequence=Math.max(sequence,data.lastSequence);
      return {accepted,synced};
    };
    const syncCanonical = () => {
      const guard = captureCanonicalRunGuard(useSessionStore.getState(), id);
      return readTranscript().then(state=>{
        if(state.success && state.data && ownsView() && applyTranscript(state.data,guard).accepted)restorePartial(state.data.run);
      });
    };
    const applyEvent = async (event: AgentEvent): Promise<void> => {
      const state = useSessionStore.getState();
      if (event.type === 'compaction.queue') {
        if (event.sessionId === id && !getRunAuthority(state.runAuthorities, id)?.deleted) {
          restoreCompaction(event.sequence, (event.data ?? undefined) as ManualCompactionQueue | undefined);
          sequence = Math.max(sequence, event.sequence);
        }
        return;
      }
      const run = getStoredRun(state.runs, id);
      const terminalEvent = ['run.completed', 'run.failed', 'run.stopped'].includes(event.type);
      const terminalCompletion = terminalEvent && event.runId === run?.id && run?.phase === event.type.slice(4);
      const watermark = Math.max(sequence, interactionWatermark.current.sequence, terminalCompletion ? 0 : run?.lastSequence ?? 0);
      // Canonical discovery can acknowledge this version before its actual final
      // frame arrives. Re-read once, without replaying phase/notification effects.
      const lateTerminal = terminalCompletion && event.sequence <= watermark && event.sequence > terminalSequence;
      if (!ownsView() || event.sessionId !== id
        || !Number.isSafeInteger(event.sequence) || event.sequence < 0
        || (event.sequence <= watermark && !lateTerminal)) return;
      const authority = getRunAuthority(state.runAuthorities, id);
      // Event correlation must be admitted before consuming sequence/presentation state.
      // Discovery/connection.ready, not an arbitrary foreign event, admits a new run.
      const sessionEvent = event.type === 'extension.widgets' || event.type === 'session.tree' || event.type === 'notice' || event.type === 'extension.selection' || event.type === 'extension.presentation' || event.type === 'extension.component' || event.type.startsWith('compaction.') || event.type.startsWith('subagent.');
      // Core publishes terminal run.phase before its corresponding settlement
      // event. Admit that exact final event, not late tool/UI/notice callbacks.
      if (authority?.deleted) return;
      if (event.runId && run?.id !== event.runId) {
        // A run started outside this browser can finish before the running-list
        // poll ever sees it. Its lifecycle frame is only a discovery hint: do
        // not consume its version or payload, and require fresh canonical state
        // to independently name that exact run before admitting anything.
        if (event.type === 'run.started' && !authority?.retired.includes(event.runId)) {
          const discoveryGuard = captureCanonicalRunGuard(state, id);
          const discovered = await readTranscript();
          if (!ownsView()) return;
          if (discovered.success && discovered.data?.run?.id === event.runId) {
            applyTranscript(discovered.data,discoveryGuard);
          }
        }
        return;
      }
      if ((!event.runId && !sessionEvent) || (event.runId && ((authority?.terminal && !terminalCompletion)
        || authority?.retired.includes(event.runId)))) return;
      if (lateTerminal) { terminalSequence = event.sequence; syncCanonical(); return; }
      sequence = event.sequence;
      if(event.type==='extension.widgets'){setWidgetFrame(undefined);return;}
      if(event.type==='session.tree'){latestCommand.current++;setWidgetFrame(undefined);syncCanonical();return;}
      if(event.type==='extension.presentation'){
        // Many coalesced native text updates can land in a burst. Read latest state, never poll.
        if(event.data && typeof event.data==='object' && 'progress' in event.data && event.data.progress===true){progressRefresh??=window.setTimeout(()=>{progressRefresh=undefined;if(ownsView())syncCanonical();},1000);}
        else syncCanonical();return;
      }
      if (event.type === 'extension.selection') {
        const revision=++effectiveRefreshVersion.current;
        const intent=()=>['model','thinking','toolPreset','autoCompaction'].map(key=>settingMutationVersions.current.get(`${id}:${key}`)??0).join(',');
        const mutation=intent();
        const guard=captureCanonicalRunGuard(useSessionStore.getState(),id);
        const [canonical,configuration]=await Promise.all([readTranscript(),getEffectiveConfiguration(workspace.id,id)]);
        if(!ownsView()||revision!==effectiveRefreshVersion.current||mutation!==intent())return;
        if(canonical.success&&canonical.data&&canonical.data.lastSequence>=event.sequence){
          if(applyTranscript(canonical.data,guard).synced){
            const provider=canonical.data.session?.providerConfig?.type;
            setHostProvider(provider?{sessionId:id,provider}:undefined);
            if(configuration.success&&configuration.data)setEffectiveConfiguration(configuration.data);
          }
        }
        return;
      }
      if (event.type === 'extension.component') {
        const data = event.data as { action?: string; request?: TerminalComponentSnapshot; id?: string };
        let requests = componentAuthority.current.requests;
        if (data.action === 'request' && data.request) requests = requests.some(frame => frame.id === data.request!.id)
          ? requests.map(frame => frame.id === data.request!.id ? data.request! : frame) : [...requests, data.request];
        else if (data.action === 'resolved') requests = requests.filter(frame => frame.id !== data.id);
        acceptComponents({ sessionId: id, lastSequence: event.sequence, components: requests });
      }
      if (terminalEvent) terminalSequence = sequence;
      interactionWatermark.current.sequence = sequence;
      const runId = event.runId;
      const patchRun = (changes: Partial<AgentRunSnapshot>): void => {
        const existing = getStoredRun(useSessionStore.getState().runs, id);
        if (!existing || (runId && existing.id !== runId)) return;
        const before = useSessionStore.getState();
        setRun(id, { ...existing, ...changes, lastSequence: sessionEvent ? existing.lastSequence : event.sequence },
          { epoch: before.runEpoch, authority: getRunAuthority(before.runAuthorities, id), snapshotSequence: event.sequence });
      };
      const eventData = (event.data && typeof event.data === 'object' ? event.data : {}) as { content?: unknown; messageId?: unknown; followUp?: unknown };
      const messageId = typeof eventData.messageId === 'string'
        ? eventData.messageId
        : runId ? `stream:${runId}` : undefined;
      if (event.type === 'run.phase') {
        const phase = (event.data as { phase?: unknown }).phase;
        if (typeof phase === 'string') patchRun({ phase: phase as AgentRunSnapshot['phase'] });
      }
      if (event.type === 'message.start' && messageId) {
        streamContent.current.set(messageId, '');
        streamReasoning.current.set(messageId, '');
        patchRun({ phase: 'streaming', retry: undefined });
        // Catch up the durable prompt before consuming this reply's live deltas.
        if (eventData.followUp === true) return syncCanonical();
      }
      if (event.type === 'message.delta' && messageId) {
        const chunk = typeof eventData.content === 'string' ? eventData.content : '';
        const content = `${streamContent.current.get(messageId) ?? ''}${chunk}`;
        streamContent.current.set(messageId, content);
        showMessage(messageId);
      }
      if (event.type === 'reasoning.delta' && messageId) {
        const chunk = typeof eventData.content === 'string' ? eventData.content : '';
        const reasoning = `${streamReasoning.current.get(messageId) ?? ''}${chunk}`;
        streamReasoning.current.set(messageId, reasoning);
        showMessage(messageId);
      }
      if (event.type === 'message.completed' && typeof eventData.messageId === 'string' && messageId && typeof eventData.content === 'string') {
        const complete = event.data as { content: string; reasoning?: unknown };
        const reasoning = typeof complete.reasoning === 'string' ? complete.reasoning : '';
        streamContent.current.set(messageId, complete.content);
        streamReasoning.current.set(messageId, reasoning);
        showMessage(messageId);
      }
      if (event.type === 'retry.scheduled') {
        const retry = event.data as AgentRunSnapshot['retry'];
        if (retry && typeof retry.attempt === 'number' && typeof retry.max === 'number'
          && typeof retry.delayMs === 'number' && typeof retry.message === 'string') {
          patchRun({ retry });
        }
      }
      if (event.type === 'tool.started') {
        const tool = event.data as { id?: unknown; name?: unknown; input?: unknown; parentId?: unknown };
        if (tool.parentId === undefined && typeof tool.id === 'string' && typeof tool.name === 'string') {
          const tools = [...runTools(getStoredRun(useSessionStore.getState().runs, id))];
          if (!tools.some(item => item.id === tool.id) && tools.length < 4) tools.push({ id: tool.id, name: tool.name, input: tool.input, startedAt: event.timestamp });
          patchRun({ phase: 'tool', ...toolPatch(tools) });
        }
      }
      if (event.type === 'tool.progress') {
        const tools = runTools(getStoredRun(useSessionStore.getState().runs, id));
        const next = tools.map(tool => applyToolProgress(applyCodemodeProgress(tool, event.data), event.data)!);
        if (next.some((tool, index) => tool !== tools[index])) patchRun(toolPatch(next));
      }
      if (event.type === 'tool.completed' || event.type === 'tool.failed') {
        const data = event.data as { call?: { id?: unknown }; id?: unknown; parentId?: unknown };
        if (data.parentId === undefined) patchRun(toolPatch(runTools(getStoredRun(useSessionStore.getState().runs, id))
          .filter(tool => tool.id !== (data.call?.id ?? data.id))));
      }
      if (event.type === 'extension.ui') {
        const existing = getStoredRun(useSessionStore.getState().runs, id);
        if (existing && (!runId || existing.id === runId)) {
          const ledger = ledgerFor(existing.id);
          const data = eventData as { action?: unknown; requestId?: unknown };
          if (data.action === 'resolved' && typeof data.requestId === 'string') ledger.closed.add(data.requestId);
          const changes = extensionInteractionChanges(existing, event.data, ledger.closed);
          for (const request of orderedExtensionRequests({ ...existing, ...changes })) ledger.known.add(request.id);
          patchRun(changes);
        }
      }
      if (event.type === 'notice') {
        const data = event.data as { message?: unknown; level?: unknown; progress?: unknown; id?: unknown };
        const level: NoticeLevel = ['info', 'success', 'warning', 'error'].includes(String(data.level))
          ? data.level as NoticeLevel
          : 'info';
        if (typeof data.message === 'string') setNotice(data.message, level, {
          id: typeof data.id === 'string' ? data.id : event.id,
          ...(typeof data.progress === 'number' ? { progress: data.progress } : {}),
        });
      }
      if (event.type === 'compaction.started' && (event.data as { automatic?: unknown }).automatic === true) {
        setAutomaticCompacting(true);
        setNotice(t('chat.status.compacting'), 'info', {
          id: `automatic-compaction:${id}`,
          progress: 0,
          timeoutMs: 0,
        });
      }
      if (event.type === 'compaction.completed' && (event.data as { automatic?: unknown }).automatic === true) {
        const statistics = event.data as { tokensBefore?: unknown; tokensAfter?: unknown; tokensSaved?: unknown };
        setAutomaticCompacting(false);
        setNotice(t('chat.compactComplete', {
          before: typeof statistics.tokensBefore === 'number' ? statistics.tokensBefore : 0,
          after: typeof statistics.tokensAfter === 'number' ? statistics.tokensAfter : 0,
          saved: typeof statistics.tokensSaved === 'number' ? statistics.tokensSaved : 0,
        }), 'success', {
          id: `automatic-compaction:${id}`,
          progress: 1,
        });
      }
      if (event.type === 'compaction.failed' && (event.data as { automatic?: unknown }).automatic === true) {
        const data = event.data as { message?: unknown; cancelled?: unknown };
        const cancelled = data.cancelled === true;
        setAutomaticCompacting(false);
        setNotice(cancelled
          ? t('chat.compactCancelled')
          : typeof data.message === 'string' ? data.message : t('chat.compactFailed'), cancelled ? 'warning' : 'error', {
          id: `automatic-compaction:${id}`,
        });
      }
      if (event.type === 'run.completed') {
        if (preferences.sound && preferences.soundEvents.completion) playCompletionSound(preferences.soundVolume);
        if (preferences.notifications && preferences.notificationEvents.completion
          && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          const notification = new Notification(useSessionStore.getState().sessions.find(session => session.id === id)?.title || 'AiHarness', {
            body: t('chat.agentCompleted'),
            tag: `agent:${id}:${event.runId ?? ''}`,
          });
          notification.onclick = () => {
            window.focus();
            navigate(`/chat/${encodeURIComponent(id)}?cwd=${encodeURIComponent(workspace?.cwd ?? '')}`);
            notification.close();
          };
        }
      }
      if (terminalEvent) {
        const live = getStoredRun(useSessionStore.getState().runs, id);
        if (live && (!runId || runId === live.id)) for (const request of orderedExtensionRequests(live)) ledgerFor(live.id).closed.add(request.id);
      }
      if (event.type === 'run.failed') {
        const message = (event.data as { message?: unknown }).message;
        const detail = typeof message === 'string' ? message : t('chat.unexpectedError');
        patchRun({ phase: 'failed', error: typeof message === 'string' ? message : undefined, retry: undefined, ...toolPatch([]) });
        setNotice(detail, 'error', { id: `run-error:${id}:${event.runId}` });
        if (preferences.sound && preferences.soundEvents.attention) playCompletionSound(preferences.soundVolume, true);
        if (preferences.notifications && preferences.notificationEvents.attention
          && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          new Notification(useSessionStore.getState().sessions.find(session => session.id === id)?.title || 'AiHarness', { body: detail, tag: `agent:${id}:attention` });
        }
      }
      if (event.type === 'run.completed' || event.type === 'run.stopped') patchRun({
        phase: event.type === 'run.completed' ? 'completed' : 'stopped', retry: undefined, ...toolPatch([]),
      });
      // Stamp the event after its queue/phase projection, never before it.
      // An eager version-only stamp would make this event's real membership
      // change look like a same-version forged snapshot to the store.
      patchRun({});
      if (terminalEvent || ['tool.completed', 'tool.failed', 'compaction.completed', 'compaction.failed'].includes(event.type)) {
        syncCanonical();
      }
    };

    void (async () => {
      while (ownsView()) {
        try {
          const before = useSessionStore.getState();
          const guard = captureCanonicalRunGuard(before, id);
          const state = await readTranscript();
          if (!ownsView()) break;
          if (!state.success || !state.data) {
            if (/\b404\b|not found|introuvable/i.test(state.error ?? '')) {
              removeSession(id);
              setSessionUnavailable(state.error || t('chat.sessionUnavailable'));
              break;
            }
            throw new Error(state.error || t('chat.unexpectedError'));
          }
          setSessionUnavailable(undefined);
          const {accepted,synced}=applyTranscript(state.data,guard);
          sequence = Math.max(sequence, interactionWatermark.current.sequence, getStoredRun(useSessionStore.getState().runs, id)?.lastSequence ?? 0);
          const canonicalSequence = synced ? state.data.lastSequence : -1;
          if (accepted) restorePartial(state.data.run);
          const beforeStream = useSessionStore.getState();
          const streamGuard = captureCanonicalRunGuard(beforeStream, id);
          for await (const record of streamAgentEvents(id, sequence, controller.signal)) {
            if (!ownsView()) break;
            if (record.type === 'connection.ready') {
              restoreCompaction(record.snapshot.lastSequence, record.snapshot.manualCompaction);
              const readyAccepted = acceptInteractionSnapshot(record.snapshot, streamGuard);
              if (readyAccepted) sequence = Math.max(sequence, record.snapshot.lastSequence);
              let snapshot = readyAccepted ? record.snapshot : undefined;
              // Readiness contains no transcript. Replay through its watermark
              // is skipped, so catch up durable messages with a fresh owned GET.
              if (record.reset || record.snapshot.lastSequence > canonicalSequence) {
                const resumedGuard = captureCanonicalRunGuard(useSessionStore.getState(), id);
                const resumed = await readTranscript();
                if (!ownsView()) break;
                if (!resumed.success || !resumed.data) throw new Error(resumed.error || t('chat.unexpectedError'));
                if(applyTranscript(resumed.data,resumedGuard).accepted)snapshot=resumed.data;
              }
              restorePartial(snapshot?.run);
            } else await applyEvent(record.event);
          }
          // A real SSE response stays open. Avoid a hot reconnect loop when a proxy closes it cleanly.
          if (ownsView()) await new Promise(resolve => setTimeout(resolve, 100));
        } catch (error) {
          if (!ownsView()) break;
          const message = error instanceof Error ? error.message : t('chat.unexpectedError');
          if (/\b404\b|not found|introuvable/i.test(message)) {
            removeSession(id);
            setSessionUnavailable(message);
            break;
          }
          setNotice(message);
          await new Promise(resolve => setTimeout(resolve, 1_000));
        }
      }
    })();

    return () => {
      controller.abort();window.clearTimeout(progressRefresh);
      window.cancelAnimationFrame(frame);
    };
  }, [connectionEpoch, id, interactionView, navigate, onStreamingUpdate, preferences.notificationEvents, preferences.notifications, preferences.sound, preferences.soundEvents, preferences.soundVolume, removeSession, setRun, syncSession, t, upsertAssistantMessage, workspace?.cwd]);

  const active = isActivePhase(currentRun?.phase);

  const modelLocked = effectiveConfiguration?.provenance.model?.scope === 'environment';
  const thinkingLocked = effectiveConfiguration?.provenance.thinking?.scope === 'environment';
  const toolPresetLocked = effectiveConfiguration?.provenance.toolPreset?.scope === 'environment';
  const autoCompactionLocked = effectiveConfiguration?.provenance.autoCompaction?.scope === 'environment';
  const model = (modelLocked ? undefined : currentSession?.model)
    ?? effectiveConfiguration?.values.model
    ?? providerConfig?.model
    ?? '';
  const models=modelCatalog?.providers.find(group => group.provider === activeProviderType)?.models;
  const modelSupportsTools = models?.find(entry => entry.id === model)?.capabilities.toolCalls !== false;
  const thinking = (thinkingLocked ? undefined : currentSession?.thinking)
    ?? effectiveConfiguration?.values.thinking
    ?? 'off';
  const toolPreset = (toolPresetLocked ? undefined : currentSession?.toolPreset)
    ?? effectiveConfiguration?.values.toolPreset
    ?? 'default';
  const autoCompaction = (autoCompactionLocked ? undefined : currentSession?.autoCompaction)
    ?? effectiveConfiguration?.values.autoCompaction
    ?? true;
  const settingOverrides: Array<'model' | 'thinking' | 'toolPreset' | 'autoCompaction'> = [
    ...(currentSession?.model !== undefined ? ['model' as const] : []),
    ...(currentSession?.thinking !== undefined ? ['thinking' as const] : []),
    ...(currentSession?.toolPreset !== undefined ? ['toolPreset' as const] : []),
    ...(currentSession?.autoCompaction !== undefined ? ['autoCompaction' as const] : []),
  ];
  const settingScope = (
    key: 'model' | 'thinking' | 'toolPreset' | 'autoCompaction',
    explicit: boolean,
  ) => explicit && effectiveConfiguration?.provenance[key]?.scope !== 'environment'
    ? 'session'
    : effectiveConfiguration?.provenance[key]?.scope ?? 'default';
  const modelScope = settingScope('model', currentSession?.model !== undefined);
  const thinkingScope = settingScope('thinking', currentSession?.thinking !== undefined);
  const saveDefault = async (kind: 'model' | 'thinking', button: HTMLButtonElement) => {
    if (savingDefault) return;
    // Disabling a focused button blurs the mobile disclosure to the document body.
    button.closest('details')?.querySelector('summary')?.focus({ preventScroll: true });
    setSavingDefault(true);
    try {
      const result = await saveNewSessionDefault({ projectId: workspace?.id,
        ...(kind === 'model' ? { kind, provider: activeProviderType, model } : { kind, thinking }) });
      if (!result.success || !result.data) { setNotice(result.error || t('settings.defaults.failed')); return; }
      setDefaultWarning(result.data.overridden.length > 0);
      setNotice(t(result.data.overridden.length ? 'settings.defaults.overrideWarning' : 'settings.defaults.saved'),
        result.data.overridden.length ? 'warning' : 'success');
    } finally { setSavingDefault(false); }
  };
  const toolPresetScope = settingScope('toolPreset', currentSession?.toolPreset !== undefined);
  const autoCompactionScope = settingScope('autoCompaction', currentSession?.autoCompaction !== undefined);
  const slashQuery = dismissedSuggestions !== input && input.startsWith('/') && !input.includes(' ')
    ? input.slice(1).toLocaleLowerCase() : undefined;
  const paletteResults = slashQuery === undefined ? [] : palette
    .filter(item => item.name.toLocaleLowerCase().includes(slashQuery))
    .slice(0, 10);
  const fileResults = mentionQuery === undefined || dismissedSuggestions === input ? [] : rankFileSuggestions(
    [...new Map([...fileIndex.items, ...remoteFileSuggestions].map(item => [item.path, item])).values()],
    mentionQuery,
  ).slice(0, 10);
  const suggestionCount = paletteResults.length || fileResults.length;
  const busyCompacting = compacting || automaticCompacting || currentRun?.phase === 'compacting';
  const workspaceOperationTrusted = Boolean(workspace
    && (workspace.operationTrusted ?? workspace.trusted));
  const [quotesByDraft, setQuotesByDraft] = useState<Record<string, SessionQuotePreview[]>>({});
  const quoteKey = JSON.stringify([workspace?.cwd, id]);
  const sessionQuotes = quotesByDraft[quoteKey];
  const setSessionQuotes = (quotes: SessionQuotePreview[]) => setQuotesByDraft(previous => ({ ...previous, [quoteKey]: quotes }));
  const canQuote = !!currentSession && !currentSession.sideChat && currentSession.metadata?.subagent !== true
    && workspaceOperationTrusted && !active && !starting && !busyCompacting && !stagedEdit;
  const quoteOpen = canQuote && (sessionQuotes?.length ?? 0) < 3 && !suggestionCount && dismissedSuggestions !== input
    && /(?:^| )#$/u.test(input) && !/[\n`]/u.test(input) && !/^[!/]/u.test(input.trimStart());
  const argumentPrefix = /^\/([^\s/]+) /.exec(input)?.[0];
  const argumentName = argumentPrefix?.slice(1, -1);
  const argumentOwner = argumentName && palette.find(item => item.name === argumentName);
  const completionId = argumentOwner && argumentOwner.source === 'extension' && !currentSession?.draft
    && !currentSession?.sideChat && currentSession?.metadata?.subagent !== true && currentSession?.cwd === workspace?.cwd
    && workspaceOperationTrusted && !starting && !busyCompacting && !stagedEdit && !displayedInteraction && !displayedComponent
    && !input.includes('\n') && (argumentName === 'mcp' || !palette.some(item => item.name === argumentName && (item.source === 'prompt' || item.source === 'skill')))
    ? argumentOwner.completionId : undefined;
  const completion = useRef<{ controller: AbortController; cursor: number } | undefined>(undefined);
  const [completing, setCompleting] = useState(false);
  const cancelCompletion = () => { completion.current?.controller.abort(); };
  useLayoutEffect(() => cancelCompletion, [interactionView, input, completionId]);
  useEscapeLayer(completing || suggestionCount > 0 || quoteOpen, 'menu', () => {
    if (completion.current && !completion.current.controller.signal.aborted) cancelCompletion();
    else {
      setDismissedSuggestions(input);
      if (quoteOpen && document.activeElement?.closest('.session-quote-picker')) textareaRef.current?.focus();
    }
  }, textareaRef);
  const sideQuery = new URLSearchParams(location.search);
  const sideTarget = sideQuery.get('side') ?? undefined;
  useLayoutEffect(() => {
    if (location.state?.sideTabFocusFrom !== sideTabFocus.current?.from) sideTabFocus.current = undefined;
  }, [location]);
  const canOpenSide = !!currentSession && !currentSession.draft && !currentSession.sideChat && currentSession.metadata?.subagent !== true && workspaceOperationTrusted;
  const sideKey = canOpenSide ? `aih-side-view:${JSON.stringify([workspace!.cwd, currentSession.id])}` : undefined;
  const savedSide = useMemo(() => sideKey && readSidePreference(sideKey) === 'open' ? { open: true, id: undefined } : undefined, [sideKey, interactionView]);
  const openedSide = sidePanel?.view === interactionView ? sidePanel : sideTarget ? { open: true, id: sideTarget } : savedSide;
  const child = canOpenSide && preview && (preview.view === interactionView || preview.view === workspaceTabs) ? preview.child : undefined;
  const childPreview = child && (!workspaceTabs || familyTab === 'child') ? child : undefined;
  const sideVisible = !childPreview && !!openedSide?.open && (!workspaceTabs || familyTab === 'side');
  const activeSideMember = canOpenSide && sideVisible && sideMember?.view === interactionView ? sideMember.id : undefined;
  const returnToFile = (focus: boolean) => {
    selectFamilyTab?.(undefined);
    if (focus) workspaceTabs?.terminal.parentElement?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  };
  const showSideMember = useCallback((id?: string) => setSideMember(id ? { view: interactionView, id } : undefined), [interactionView]);
  const showSide = (open: boolean, id?: string, seed?: string, focusOnOpen?: boolean) => {
    if (!sideKey) return;
    if (workspaceTabs) selectFamilyTab?.(open ? 'side' : undefined);
    else setPreview(undefined);
    setSidePanel({ view: interactionView, open, id, seed, focusOnOpen });
    writeSidePreference(sideKey, open ? 'open' : undefined);
    if (!open) {
      openingSide.current?.abort();
      if (sideTarget) {
        sideQuery.delete('side'); sideQuery.delete('sideMessage');
        navigate({ pathname: location.pathname, search: sideQuery.toString(), hash: location.hash }, {
          replace: true, state: workspaceTabs ? { workspaceTabsFrom: location.key } : undefined,
        });
      }
    }
  };
  useEffect(() => () => { openingSide.current?.abort(); openingSide.current = undefined; }, [interactionView]);
  useEffect(() => {
    const side = currentSession?.sideChat;
    if (side && id === currentSession.id) navigate(sessionLinkTo(side.parentSessionId, currentSession.cwd, locationMessageId(location.hash), id), { replace: true });
  }, [id, currentSession, location.hash, navigate]);
  const canSend = Boolean((input.trim() || attachments.length) && currentSession && !currentSession.sideChat && workspaceOperationTrusted
    && !starting && (!busyCompacting || canPark && !stagedEdit && !/^[!/]/u.test(input.trimStart()))
    && !quoteOpen && (!sessionQuotes?.length || canQuote && !/^[!/]/u.test(input.trimStart()))
    && (!stagedEdit || !active) && (!currentSession.draft || configurationReadyFor === configurationKey));
  const retry = currentRun?.retry;
  const status = busyCompacting
    ? t('chat.status.compacting')
    : starting
    ? t('chat.status.starting')
    : retry
      ? undefined // The retry banner owns the diagnostic and announcement.
      : currentRun?.phase === 'tool' && currentRun.activeTool
        ? t('chat.status.toolNamed', { tool: displayToolName(currentRun.activeTool.name) })
        : active
          ? t(`chat.status.${currentRun?.phase}`)
          : undefined;
  const stopLabel = busyCompacting
    ? t('chat.stop.compaction')
    : currentRun?.phase === 'tool'
      ? t('chat.stop.tool')
      : currentRun?.phase === 'command'
        ? t('chat.stop.command')
        : currentRun?.phase === 'streaming' || currentRun?.phase === 'prompting'
          ? t('chat.stop.model')
          : t('chat.stop');

  const commandStatus = (status: CommandSnapshot['status'] | 'queued', code?: number) =>
    code === undefined ? t(status === 'queued' ? 'chat.status.queued' : `chat.codemode.${status}`).toLowerCase()
      : t('chat.commandExit', { code });

  const attachImages = async (files: File[]) => {
    if (!currentSession || starting) return;
    const before = getSessionRecord(useSessionStore.getState().attachments, currentSession.id);
    const images = files.filter(file => file.type.startsWith('image/'));
    if (images.length !== files.length) setNotice(t('chat.imagesOnly'), 'warning');
    if (attachments.length + images.length > 8) {
      setNotice(t('chat.imageCountLimit'), 'warning');
      return;
    }
    try {
      const { prepareImage } = await import('./prepare-image');
      const prepared = await Promise.all(images.map(prepareImage));
      if (interactionAddressRef.current !== interactionView || historyMutation.current
        || getSessionRecord(useSessionStore.getState().attachments, currentSession.id) !== before) return;
      const totalSize = [...attachments, ...prepared].reduce((sum, image) => sum + image.size, 0);
      if (totalSize > 6 * 1024 * 1024) throw new Error(t('chat.imageTotalLimit'));
      addAttachments(currentSession.id, prepared);
      if (!['openai', 'anthropic', 'google', 'azure', 'vertex'].includes(activeProviderType)) {
        setNotice(t('chat.imageSupportWarning', { provider: activeProviderType }), 'warning');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t('chat.imageFailed'));
    }
  };

  const pasteDraft=(sessionId:string,text:string,limit?:number)=>{
    const target=textareaRef.current,store=useSessionStore.getState();
    if(!text || !target || store.activeSessionId!==sessionId || target.value!==(getSessionRecord(store.drafts,sessionId)??''))return;
    const start=target.selectionStart,original=target.value;
    const next=original.slice(0,start)+text+original.slice(target.selectionEnd);
    if(limit!==undefined && (next.length>limit || new TextEncoder().encode(next).length>limit))return;
    setDraft(sessionId,next);
    const drafts=useSessionStore.getState().drafts;
    requestAnimationFrame(()=>{if(target.isConnected && textareaRef.current===target && target.value===next && interactionAddressRef.current===interactionView && useSessionStore.getState().drafts===drafts)target.setSelectionRange(start+text.length,start+text.length);});
  };
  const completeArgument = async () => {
    const target = textareaRef.current;
    if (!target || !workspace || !currentSession || !argumentPrefix || !argumentName || !completionId
      || composingRef.current || completion.current) return;
    const cursor = target.selectionStart;
    if (target.value !== input || cursor !== target.selectionEnd || cursor < argumentPrefix.length) return;
    target.focus({preventScroll:true});
    const { drafts } = useSessionStore.getState();
    const controller = new AbortController();
    completion.current = { controller, cursor };
    setCompleting(true);
    try {
      const insertion = await completeExtensionArgument(currentSession.id, argumentName, {
        cwd: workspace.cwd, completionId, text: input.slice(argumentPrefix.length), cursor: cursor - argumentPrefix.length,
      }, controller.signal);
      if (insertion && !controller.signal.aborted && textareaRef.current === target && document.activeElement === target
        && interactionAddressRef.current === interactionView && useSessionStore.getState().drafts === drafts
        && target.selectionStart === cursor && target.selectionEnd === cursor && !composingRef.current) {
        pasteDraft(currentSession.id, insertion, 65_536);
      }
    } finally { completion.current = undefined; setCompleting(false); }
  };
  const latestCommand=useRef(0);
  const [tabTitle,setTabTitle]=useState<{view:string;text:string}>();
  useLayoutEffect(()=>{
    if(tabTitle?.view!==interactionView)return;
    const previous=document.title;
    document.title=tabTitle.text;
    return ()=>{if(document.title===tabTitle.text)document.title=previous;};
  },[tabTitle,interactionView]);

  const executeSlashCommand = async (raw: string): Promise<boolean> => {
    if (!currentSession || !workspace || !raw.startsWith('/')) return false;
    const [name, ...parts] = raw.slice(1).trim().split(/\s+/);
    const argument = parts.join(' ');
    const mount = interactionMount.current, drafts = useSessionStore.getState().drafts, ticket=++latestCommand.current;
    const runOwnedCommand = async (command:string) => {
      const result = await runExtensionCommand(currentSession.id, command, argument, true);
      const intent = result.data?.draftIntent, viewSwitch=result.data?.viewSwitch;
      const ownsView=()=>{
        const state=useSessionStore.getState();
        return ticket===latestCommand.current && mount && mount===interactionMount.current && interactionEpochRef.current===interactionEpoch
          && drafts===state.drafts && !getRunAuthority(state.runAuthorities,currentSession.id)?.deleted;
      };
      const safeDraft=(text:unknown):text is string=>typeof text==='string' && text.length<=65_536
        && new TextEncoder().encode(text).length<=65_536 && !/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text);
      if(result.success && viewSwitch){
        if(viewSwitch.sessionId!==currentSession.id || viewSwitch.cwd!==workspace.cwd || !ownsView())return;
        const target=viewSwitch.targetId;
        if(typeof target==='string' && target.length>0 && target.length<=256 && target!=='.' && target!=='..' && target!==currentSession.id && !/[\\/\x00-\x1f\x7f]/.test(target)){
          const loaded=await getSession(target);
          if(loaded.success && loaded.data?.id===target && loaded.data.cwd===workspace.cwd && (!loaded.data.workspaceId||loaded.data.workspaceId===workspace.id) && ownsView() && !getRunAuthority(useSessionStore.getState().runAuthorities,target)?.deleted){
            syncSession(loaded.data);
            if(safeDraft(viewSwitch.text) && getSessionRecord(useSessionStore.getState().drafts,target)===undefined)setDraft(target,viewSwitch.text);
            navigate(`/chat/${encodeURIComponent(target)}?cwd=${encodeURIComponent(workspace.cwd)}`);
          }
        }
        return;
      }
      if(result.data?.extensionsReloaded && interactionAddressRef.current===interactionView){
        modelRequest.current++;setModelFrame(undefined);void refreshPalette();
      }
      const title=result.data?.titleIntent;
      if(result.success && title?.sessionId===currentSession.id && title.cwd===workspace.cwd && ownsView()
        && typeof title.text==='string' && title.text.trim() && title.text.length<=1024 && new TextEncoder().encode(title.text).length<=1024
        && !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(title.text))setTabTitle({view:interactionView,text:title.text});
      // Draft map identity also rejects text ABA, without persisting a capability or revision.
      if (result.success && intent?.sessionId === currentSession.id && intent.cwd === workspace.cwd
        && ownsView()
        && safeDraft(intent.text)) {
        if(intent.kind==='paste')pasteDraft(currentSession.id,intent.text,65_536);
        else if(intent.kind===undefined)setDraft(currentSession.id,intent.text);
      }
      return result;
    };
    // Resolve ownership afresh: a reload can change who owns /mcp while a run streams.
    if (name.toLocaleLowerCase() === 'mcp') {
      const latest = await refreshPalette();
      if (!latest) return true;
      if (!latest.success || !latest.data) {
        setNotice(latest.error || t('chat.extensionCommandFailed'));
        return true;
      }
      const owner = latest.data.find(item => item.name === 'mcp' && item.source === 'extension');
      if (owner) {
        if (currentSession.draft) setNotice(t('chat.extensionCommandFailed'), 'warning');
        else {
          const result = await runOwnedCommand('mcp');
          if (!result) return true;
          if (!result.success) setNotice(result.error || t('chat.extensionCommandFailed'));
          else if (result.data?.output) setNotice(result.data.output, 'info');
        }
        return true;
      }
      if (!argument) navigate('/settings#mcp');
      else setNotice(t('chat.unknownCommand', { command: raw }), 'warning');
      return true;
    }
    switch (name.toLocaleLowerCase()) {
      case 'auto-compact': {
        const mode = argument.trim().toLocaleLowerCase();
        if (!mode) {
          setNotice(t('chat.autoCompactStatus', { state: autoCompaction ? t('common.on') : t('common.off') }), 'info');
          return true;
        }
        if (!['auto', 'on', 'off'].includes(mode)) {
          setNotice(t('chat.autoCompactUsage'), 'warning');
          return true;
        }
        await changeSetting('autoCompaction', mode === 'auto' ? undefined : mode === 'on');
        setNotice(t('chat.autoCompactChanged', {
          state: mode === 'auto' ? t('chat.setting.auto') : mode === 'on' ? t('common.on') : t('common.off'),
        }), 'success');
        return true;
      }
      case 'compact': {
        if (currentSession.draft) {
          setNotice(t('chat.compactDraft'), 'warning');
          return true;
        }
        setCompactionRequest(interactionView);
        try {
          const result = await compactSession({
            sessionId: currentSession.id, cwd: workspace.cwd, parkPrompts: true,
            provider: activeProviderType,
            model: model || undefined,
            instruction: argument || undefined,
          });
          if (interactionAddressRef.current !== interactionView) return true;
          if (!result.success || !result.data) setNotice(result.error || t('chat.compactFailed'));
          else {
            setNotice(t('chat.compactComplete', {
              before: result.data.tokensBefore,
              after: result.data.tokensAfter,
              saved: result.data.tokensSaved,
            }), 'success');
          }
        } finally {
          setCompactionRequest(previous => previous === interactionView ? undefined : previous);
        }
        return true;
      }
      case 'clone': {
        if (currentSession.draft) return true;
        const result = await cloneSession(currentSession.id, argument || `${currentSession.title || t('sidebar.untitled')} (copy)`);
        if (!result.success || !result.data) setNotice(result.error || t('session.cloneFailed'));
        else {
          const loaded = await getSession(result.data.id);
          if (loaded.success && loaded.data) syncSession(loaded.data);
          navigate(`/chat/${encodeURIComponent(result.data.id)}?cwd=${encodeURIComponent(workspace.cwd)}`);
        }
        return true;
      }
      case 'copy': {
        const latest = [...currentSession.messages].reverse().find(message => message.role === 'assistant');
        if (latest) await navigator.clipboard?.writeText(latest.content);
        setNotice(latest ? t('chat.copied') : t('chat.noAssistantMessage'), latest ? 'success' : 'warning');
        return true;
      }
      case 'name': {
        if (!argument) {
          setNotice(t('chat.nameMissing'), 'warning');
          return true;
        }
        if (!currentSession.draft) {
          const result = await updateSession(currentSession.id, { title: argument });
          if (!result.success) {
            setNotice(result.error || t('session.renameFailed'));
            return true;
          }
        }
        renameLocalSession(currentSession.id, argument);
        return true;
      }
      case 'stats': {
        if (!currentSession.draft) await openTop('info', true);
        return true;
      }
      case 'reload': {
        const reload = await reloadAgentResources({ cwd: workspace.cwd, projectId: workspace.id });
        if (!reload.success || !reload.data) {
          setNotice(reload.error || t('chat.resourceReloadFailed'));
          return true;
        }
        const [, nextCapabilities] = await Promise.all([
          refreshPalette(),
          currentSession.draft ? Promise.resolve(undefined) : getAgentCapabilities(currentSession.id),
        ]);
        if (nextCapabilities?.success && nextCapabilities.data) setCapabilities(nextCapabilities.data);
        if(interactionAddressRef.current===interactionView)setWidgetFrame(undefined);
        const reloadProblems=[...reload.data.errors.map(error=>`${error.path}: ${error.message}`),
          ...(reload.data.packageWarnings??[]).map(warning=>`${warning.source}: ${warning.reason}`)];
        setNotice(reloadProblems.length?reloadProblems.join('\n'):t('chat.resourcesReloaded'),reloadProblems.length?'warning':'success');
        return true;
      }
      default: {
        const resource = palette.find(item => item.name === name && (item.source === 'prompt' || item.source === 'skill'));
        if (resource) {
          const loaded = await getPaletteResource(resource.source as 'prompt' | 'skill', name, workspace.cwd, workspace.id);
          if (!loaded.success || !loaded.data) setNotice(loaded.error || t('chat.paletteResourceFailed'));
          else {
            const expanded = loaded.data.content.includes('{{input}}')
              ? loaded.data.content.replaceAll('{{input}}', argument)
              : `${loaded.data.content}${argument ? `\n\n${argument}` : ''}`;
            setDraft(currentSession.id, expanded);
            window.setTimeout(() => textareaRef.current?.focus(), 0);
            setNotice(t('chat.paletteResourceLoaded', { source: loaded.data.source }), 'success');
          }
          return true;
        }
        const extension = palette.find(item => item.name === name && item.source === 'extension');
        if (extension && !currentSession.draft) {
          const result = await runOwnedCommand(name);
          if (!result) return true;
          if (!result.success) setNotice(result.error || t('chat.extensionCommandFailed'));
          else if (result.data?.output) setNotice(result.data.output, 'info', { timeoutMs: 10_000 });
          return true;
        }
        setNotice(t('chat.unknownCommand', { command: name }), 'warning');
        return true;
      }
    }
  };

  const runShellCommand = async (raw: string) => {
    if (!currentSession || !workspace) return;
    const parsed = parseShellCommandInput(raw);
    if (!parsed?.command) {
      setNotice(t('chat.commandMissing'), 'warning');
      return;
    }
    const { command, excludedFromContext } = parsed;
    let sessionId = currentSession.id;
    if (currentSession.draft) {
      const created = await createApiSession(command.slice(0, 50), workspace.cwd);
      if (!created.success || !created.data) {
        setNotice(created.error || t('chat.commandFailed'));
        return;
      }
      replaceSession(currentSession.id, created.data);
      sessionId = created.data.id;
      navigate(`/chat/${encodeURIComponent(sessionId)}?cwd=${encodeURIComponent(workspace.cwd)}`, { replace: true });
    }
    const started = await startCommand({ sessionId, command, cwd: workspace.cwd, excludedFromContext });
    if (!started.success || !started.data) {
      setNotice(started.error || t('chat.commandFailed'));
      return;
    }
    setCommandRun(started.data);
    const commandId = started.data.id;
    try {
      for await (const record of streamCommandEvents(commandId)) {
        if (record.snapshot) setCommandRun(record.snapshot);
        if (record.event?.type === 'output') {
          // The opening snapshot may already include output replayed from zero.
          setCommandRun(previous => previous?.id === commandId && previous.lastSequence < record.event!.sequence ? {
            ...previous,
            output: `${previous.output}${record.event?.data.chunk ?? ''}`,
            truncated: previous.truncated || Boolean(record.event?.data.truncated),
            lastSequence: record.event!.sequence,
          } : previous);
        }
        if (record.event && ['exit', 'error', 'cancelled'].includes(record.event.type)) {
          setCommandRun(previous => previous ? {
            ...previous,
            status: record.event!.type === 'cancelled' ? 'cancelled'
              : record.event!.type === 'error' || Number(record.event!.data.exitCode) !== 0 ? 'failed' : 'completed',
            exitCode: typeof record.event!.data.exitCode === 'number' ? record.event!.data.exitCode : previous.exitCode,
          } : previous);
          window.setTimeout(() => void getSession(sessionId).then(result => {
            if (result.success && result.data) syncSession(result.data);
          }), 50);
          break;
        }
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t('chat.commandFailed'));
    }
  };

  const moveHistory = async (entryId: string, beforeUser: boolean, signal: AbortSignal) => {
    const { navigateSessionHistory } = await import('../services/history-edit');
    const moved = await navigateSessionHistory(currentSession!, entryId, beforeUser, signal);
    if (signal.aborted || interactionAddressRef.current !== interactionView
      || getRunAuthority(useSessionStore.getState().runAuthorities, moved.session.id)?.deleted) return;
    syncSession(moved.session);
    return moved;
  };

  const sendMessage = async () => {
    if (!canSend || !currentSession || !workspace) return;
    const content = input.trim() || (attachments.length ? '[Image attachment]' : '');
    const sideCommand = !stagedEdit ? /^\/side(?:\s+([\s\S]*))?$/u.exec(content) : null;
    if (sideCommand) {
      if (!canOpenSide || attachments.length) { setNotice(t('side.unavailable')); return; }
      if (openingSide.current) return;
      const controller = new AbortController(); openingSide.current = controller; setNotice(undefined);
      try {
        const { createSideChat } = await import('../services/side-chat');
        const side = await createSideChat(currentSession.id, controller.signal);
        const state = useSessionStore.getState();
        if (controller.signal.aborted || interactionAddressRef.current !== interactionView || state.activeSessionId !== currentSession.id) return;
        showSide(true, side.id, sideCommand[1]);
        if (state.drafts[currentSession.id] === input) setDraft(currentSession.id, '');
      } catch (error) { if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : t('side.unavailable')); }
      finally { if (openingSide.current === controller) openingSide.current = undefined; }
      return;
    }
    if (historyMutation.current) return;
    if (canPark && manualQueue) {
      setStarting(true);
      try {
        const { changeCompactionQueue } = await import('../services/compaction-queue');
        await changeCompactionQueue(currentSession.id, manualQueue.id, workspace.cwd, 'park', { content, blocks: [
          { type: 'text', text: content }, ...attachments.map(({ id: _id, ...attachment }) => ({ type: 'image' as const, ...attachment })),
        ] });
        const state = useSessionStore.getState();
        if (getSessionRecord(state.drafts, currentSession.id) === input) setDraft(currentSession.id, '');
        for (const attachment of attachments) removeAttachment(currentSession.id, attachment.id);
      } catch (error) {
        if (interactionAddressRef.current === interactionView) setNotice(error instanceof Error ? error.message : t('chat.queueFailed'));
      } finally { if (interactionAddressRef.current === interactionView) setStarting(false); }
      return;
    }
    if (!stagedEdit) setDraft(currentSession.id, '');
    setHistory(previous => [content, ...previous.filter(item => item !== content)].slice(0, 100));
    setHistoryIndex(-1);
    setNotice(undefined);

    if (!stagedEdit && content.startsWith('/')) {
      await executeSlashCommand(content);
      return;
    }

    if (!stagedEdit && content.startsWith('!')) {
      await runShellCommand(content);
      return;
    }

    if (!stagedEdit && active && currentRun) {
      const queued = await enqueueAgentMessage(currentRun.id, queueMode, content, [
        { type: 'text', text: content },
        ...attachments.map(attachment => ({
          type: 'image' as const,
          mediaType: attachment.mediaType,
          name: attachment.name,
          size: attachment.size,
          url: attachment.url,
        })),
      ]);
      if (queued.success && queued.data) {
        if (interactionEpochRef.current === interactionEpoch) acceptInteractionSnapshot({ sessionId: currentSession.id, lastSequence: queued.data.lastSequence, run: queued.data });
        clearAttachments(currentSession.id);
      }
      else {
        setDraft(currentSession.id, content);
        setNotice(queued.error || t('chat.queueFailed'));
      }
      return;
    }

    setStarting(true);
    const localId = currentSession.id;
    const originMount = interactionMount.current;
    const ownsView = () => originMount && interactionMount.current === originMount && interactionAddressRef.current === interactionView
      && !getRunAuthority(useSessionStore.getState().runAuthorities, localId)?.deleted;
    const ownsStart = () => ownsView() && (stagedEdit || interactionEpochRef.current === interactionEpoch);
    const controller = stagedEdit ? new AbortController() : undefined;
    if (controller) historyMutation.current = controller;
    const beforeStart = useSessionStore.getState();
    let completedView: string | undefined;
    try {
      let historyPosition: { expectedActiveLeafId: string | null; expectedTreeRevision: string } | undefined;
      if (controller && stagedEdit?.sessionId === localId) {
        const moved = await moveHistory(stagedEdit.messageId, true, controller.signal);
        if (!moved || !ownsView()) return;
        setStagedEdit(undefined);
        historyPosition = { expectedActiveLeafId: moved.session.activeLeafId ?? null, expectedTreeRevision: moved.treeRevision };
      }
      const result = await startAgentRun({
        ...(currentSession.draft ? {} : { sessionId: localId }),
        ...historyPosition,
        cwd: workspace.cwd,
        provider: activeProviderType,
        input: content,
        ...(sessionQuotes?.length ? { sessionQuotes: sessionQuotes.map(({ sessionId, revision }) => ({ sessionId, revision })) } : {}),
        blocks: [
          { type: 'text', text: content },
          ...attachments.map(attachment => ({
            type: 'image' as const,
            mediaType: attachment.mediaType,
            name: attachment.name,
            size: attachment.size,
            url: attachment.url,
          })),
        ],
        // Keep explicit session values distinct from environment-locked effective
        // values; the server resolves the winner again before launching the run.
        model: (currentSession.model ?? model) || undefined,
        thinking: currentSession.thinking ?? thinking,
        toolPreset: currentSession.toolPreset ?? toolPreset,
        autoCompaction: currentSession.autoCompaction ?? autoCompaction,
        settingOverrides,
      }, controller?.signal);
      if (!ownsStart()) return;
      completedView = interactionAddressRef.current;
      if (!result.success || !result.data) throw new Error(result.error || t('chat.unexpectedError'));
      if (sessionQuotes?.length) setSessionQuotes([]);
      replaceSession(localId, result.data.session);
      clearAttachments(result.data.session.id);
      if (localId !== result.data.session.id) clearAttachments(localId);
      if (result.data.handled) {
        if (localId !== result.data.session.id) navigate(`/chat/${encodeURIComponent(result.data.session.id)}?cwd=${encodeURIComponent(workspace.cwd)}`, {replace:true});
        return;
      }
      const started = result.data.run;
      const live = getStoredRun(useSessionStore.getState().runs, result.data.session.id);
      if (isFreshInteractionSnapshot({ sessionId: result.data.session.id, lastSequence: started.lastSequence, run: started }, live,
          result.data.session.id === id ? interactionWatermark.current.sequence : 0)) {
        setRun(result.data.session.id, reconcileInteractionSnapshot(started, ledgerFor(started.id).closed),
          captureCanonicalRunGuard(beforeStart, result.data.session.id, false));
      }
      if (localId !== result.data.session.id) {
        navigate(`/chat/${encodeURIComponent(result.data.session.id)}?cwd=${encodeURIComponent(workspace.cwd)}`, { replace: true });
      }
    } catch (error) {
      if (!ownsStart()) return;
      if (!stagedEdit) setDraft(localId, sessionQuotes?.length ? input : content);
      setNotice(error instanceof Error ? error.message : t('chat.unexpectedError'));
    } finally {
      if (controller && historyMutation.current === controller) historyMutation.current = undefined;
      // Readiness may admit the run before HTTP settles. Release this view's
      // local busy state even when the reply no longer owns the run epoch.
      if (originMount && interactionMount.current === originMount
        && (interactionAddressRef.current === interactionView || ownsStart() || completedView === interactionAddressRef.current)) setStarting(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await sendMessage();
  };

  const insertFileSuggestion = (suggestion: FileSuggestion) => {
    if (!currentSession || !mentionMatch) return;
    const leading = mentionMatch[1] ?? '';
    const start = (mentionMatch.index ?? 0) + leading.length;
    const escapedPath = suggestion.path.replace(/(["\\])/g, '\\$1');
    const mention = /\s/.test(suggestion.path) ? `@"${escapedPath}" ` : `@${escapedPath} `;
    setDraft(currentSession.id, `${input.slice(0, start)}${mention}`);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const selectSuggestion = () => {
    if (!currentSession) return;
    if (paletteResults.length) {
      const selected = paletteResults[paletteIndex] ?? paletteResults[0];
      if (selected) setDraft(currentSession.id, `/${selected.name} `);
      return;
    }
    const selected = fileResults[paletteIndex] ?? fileResults[0];
    if (selected) insertFileSuggestion(selected);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const enterKey = event.key === 'Enter' && !event.shiftKey;
    const recentlyComposed = performance.now() - lastCompositionEndRef.current < 100;
    const isComposing = composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
    if (enterKey && (isComposing || recentlyComposed)) {
      if (recentlyComposed) event.preventDefault();
      return;
    }
    if (isComposing) return;
    if (suggestionCount && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      setPaletteIndex(index => event.key === 'ArrowDown'
        ? (index + 1) % suggestionCount
        : (index - 1 + suggestionCount) % suggestionCount);
      return;
    }
    if (suggestionCount && (event.key === 'Tab' || enterKey)) {
      event.preventDefault();
      selectSuggestion();
      return;
    }
    if (composerKeySubmits({
      key: event.key,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      isComposing,
      keyCode: event.nativeEvent.keyCode,
    }, preferences.sendMode)) {
      event.preventDefault();
      cancelCompletion();
      void sendMessage();
      return;
    }
    if (event.key === 'Enter' && !isComposing && !recentlyComposed
      && !event.ctrlKey && !event.metaKey && !event.altKey && currentSession) {
      const target = event.currentTarget;
      const edit = getMarkdownListContinuation(input, target.selectionStart, target.selectionEnd);
      if (edit) {
        event.preventDefault();
        const nextDraft = `${input.slice(0, edit.start)}${edit.text}${input.slice(edit.end)}`;
        setDraft(currentSession.id, nextDraft);
        const caret = edit.start + edit.text.length;
        requestAnimationFrame(() => {
          if (target.isConnected && textareaRef.current === target && target.value === nextDraft
            && useSessionStore.getState().activeSessionId === currentSession.id) target.setSelectionRange(caret, caret);
        });
        return;
      }
    }
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !input.includes('\n') && history.length) {
      const next = event.key === 'ArrowUp'
        ? Math.min(history.length - 1, historyIndex + 1)
        : Math.max(-1, historyIndex - 1);
      if (next !== historyIndex) {
        event.preventDefault();
        setHistoryIndex(next);
        setDraft(currentSession!.id, next < 0 ? '' : history[next]);
      }
    }
  };

  async function changeSetting<K extends 'model' | 'thinking' | 'toolPreset' | 'autoCompaction'>(
    key: K,
    value: Pick<Session, K>[K] | undefined,
  ): Promise<void> {
    if (!currentSession) return;
    const sessionId = currentSession.id;
    const previous = currentSession[key];
    const mutationKey = `${sessionId}:${key}`;
    const mutationVersion = (settingMutationVersions.current.get(mutationKey) ?? 0) + 1;
    settingMutationVersions.current.set(mutationKey, mutationVersion);
    updateSessionSettings(sessionId, { [key]: value });
    if (!currentSession.draft) {
      const changes = { [key]: value === undefined ? null : value } as Parameters<typeof updateSession>[1];
      const result = await updateSession(sessionId, changes);
      if (settingMutationVersions.current.get(mutationKey) !== mutationVersion) return;
      if (!result.success || !result.data) {
        updateSessionSettings(sessionId, { [key]: previous });
        setNotice(result.error || t('session.updateFailed'));
        return;
      }
      // Apply only the acknowledged field: concurrent setting responses may contain
      // stale snapshots for the other selectors.
      updateSessionSettings(sessionId, { [key]: result.data[key] });
      const refreshVersion = ++effectiveRefreshVersion.current;
      const refreshedConfiguration = await getEffectiveConfiguration(workspace?.id, sessionId);
      if (refreshVersion === effectiveRefreshVersion.current
        && refreshedConfiguration.success && refreshedConfiguration.data) {
        setEffectiveConfiguration(refreshedConfiguration.data);
      }
      if (key === 'toolPreset' && activeTop === 'context') {
        const refreshed = await getAgentCapabilities(sessionId);
        if (refreshed.success && refreshed.data) setCapabilities(refreshed.data);
        else setNotice(refreshed.error || t('chat.capabilitiesFailed'));
      }
    }
  }

  const draftImages = (message: Pick<Message, 'id' | 'blocks'>) => (message.blocks ?? []).flatMap((block, index) => {
      if (block.type !== 'image') return [];
      const prefix = `data:${block.mediaType};base64,`;
      if (!block.url.startsWith(prefix)) return [];
      const size = (block.url.length - prefix.length) * 3 / 4 - (block.url.endsWith('==') ? 2 : Number(block.url.endsWith('=')));
      return [{ id: `${message.id}:${index}`, url: block.url, mediaType: block.mediaType, name: block.name ?? 'image', size }];
  });

  const recallCompactionPrompt = async (messageId: string) => {
    if (!manualQueue || !workspace || !currentSession || starting || input || attachments.length) return;
    const sessionId = currentSession.id;
    setStarting(true);
    try {
      const { changeCompactionQueue } = await import('../services/compaction-queue');
      const message = await changeCompactionQueue(sessionId, manualQueue.id, workspace.cwd, 'recall', { messageId });
      const state = useSessionStore.getState();
      if (getRunAuthority(state.runAuthorities, sessionId)?.deleted) return;
      setDraft(sessionId, [message.content, getSessionRecord(state.drafts, sessionId)].filter(Boolean).join('\n\n'));
      addAttachments(sessionId, draftImages(message));
      requestAnimationFrame(() => { if (interactionAddressRef.current === interactionView) textareaRef.current?.focus(); });
    } catch (error) {
      if (interactionAddressRef.current === interactionView) setNotice(error instanceof Error ? error.message : t('chat.queueFailed'));
    } finally { if (interactionAddressRef.current === interactionView) setStarting(false); }
  };

  const stageHistoryEdit = (message: Message) => {
    if (!currentSession || currentSession.draft || active || starting || busyCompacting) return;
    setStagedEdit({ sessionId: currentSession.id, messageId: message.id,
      previousDraft: stagedEdit?.previousDraft ?? input, previousAttachments: stagedEdit?.previousAttachments ?? attachments });
    clearAttachments(currentSession.id);
    addAttachments(currentSession.id, draftImages(message));
    setDraft(currentSession.id, message.content);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const cloneFrom = async (messageId: string) => {
    if (!currentSession || currentSession.draft || starting) return;
    const result = await cloneSession(currentSession.id, `${currentSession.title || t('sidebar.untitled')} (copy)`, messageId);
    if (!result.success || !result.data) {
      setNotice(result.error || t('session.cloneFailed'));
      return;
    }
    const loaded = await getSession(result.data.id);
    if (loaded.success && loaded.data) syncSession(loaded.data);
    navigate(`/chat/${encodeURIComponent(result.data.id)}?cwd=${encodeURIComponent(workspace!.cwd)}`);
  };

  const cancelHistoryEdit = () => {
    if (!currentSession || !stagedEdit) return;
    setDraft(currentSession.id, stagedEdit.previousDraft);
    clearAttachments(currentSession.id);
    addAttachments(currentSession.id, stagedEdit.previousAttachments);
    setStagedEdit(undefined);
    textareaRef.current?.focus();
  };

  const selectHistoryEntry = async (entryId: string) => {
    if (!currentSession || historyMutation.current || starting) return;
    const controller = new AbortController();
    historyMutation.current = controller;
    setStarting(true);
    try {
      if (!await moveHistory(entryId, false, controller.signal)) return;
      if (stagedEdit) { cancelHistoryEdit(); closeTop(); }
      else dismissTop();
    } catch (error) {
      if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : t('chat.unexpectedError'));
    } finally {
      if (historyMutation.current === controller) { historyMutation.current = undefined; setStarting(false); }
    }
  };

  const openTop = async (kind: TopPanel, force = false) => {
    if (!currentSession || currentSession.draft) return;
    if (activeTop === kind && !force) { closeTop(); return; }
    const ticket = ++topRequest.current;
    const owns = () => ticket === topRequest.current && interactionAddressRef.current === interactionView;
    topInvoker.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTop({ owner: kind === 'map' ? configurationKey : interactionView, kind,
      familyHost: kind === 'agents' ? sideFamilyHost ?? undefined : undefined });
    if (kind === 'branches') {
      setBranches([]);
      const result = await getSessionTree(currentSession.branchId || currentSession.id);
      if (owns() && result.success && result.data) setBranches(result.data);
    } else if (kind === 'context') {
      setCapabilities(undefined);
      const result = await getAgentCapabilities(currentSession.id);
      if (!owns()) return;
      if (result.success && result.data) setCapabilities(result.data);
      else { closeTop(); setNotice(result.error || t('chat.capabilitiesFailed')); }
    } else if (kind === 'info') {
      setInfo(undefined);
      const result = await getSessionInfo(currentSession.id);
      if (!owns()) return;
      if (result.success && result.data) setInfo(result.data);
      else { closeTop(); setNotice(result.error || t('session.infoFailed')); }
    }
  };

  const stop = async () => {
    if (compacting) {
      if (manualQueue?.phase === 'compacting' && workspace && currentSession) {
        try {
          const { changeCompactionQueue } = await import('../services/compaction-queue');
          await changeCompactionQueue(currentSession.id, manualQueue.id, workspace.cwd, 'stop');
        } catch (error) { if (interactionAddressRef.current === interactionView) setNotice(error instanceof Error ? error.message : t('chat.stopFailed')); }
      }
      return;
    }
    if (!currentRun) return;
    if (!currentSession) return;
    const epoch = interactionEpoch;
    const mount = interactionMount.current;
    const before = useSessionStore.getState();
    const guard = { epoch: before.runEpoch, authority: getRunAuthority(before.runAuthorities, currentSession.id), activeSessionId: before.activeSessionId };
    const result = await stopAgentRun(currentRun.id);
    if (!mount || interactionMount.current !== mount || interactionEpochRef.current !== epoch || getStoredRun(useSessionStore.getState().runs, currentSession.id)?.id !== currentRun.id
      || useSessionStore.getState().runEpoch !== guard.epoch
      || getRunAuthority(useSessionStore.getState().runAuthorities, currentSession.id) !== guard.authority) return;
    if (!result.success) setNotice(result.error || t('chat.stopFailed'));
    else if (result.data?.id === currentRun.id) acceptInteractionSnapshot({ sessionId: currentSession.id, lastSequence: result.data.lastSequence, run: result.data }, guard);
  };

  useEscapeLayer(active || compacting, 'agent', () => { void stop(); });

  const loadHistoryBefore = async (beforeMessageId?: string) => {
    if (!id || id.startsWith('draft:') || loadingHistory || !beforeMessageId) return;
    const container = messagesContainerRef.current;
    const anchor = document.getElementById(beforeMessageId);
    if (container && anchor) {
      pendingScrollAnchor.current = {
        messageId: beforeMessageId,
        offset: anchor.getBoundingClientRect().top - container.getBoundingClientRect().top,
        scrollTop: container.scrollTop,
        scrollHeight: container.scrollHeight,
        messageCount: currentSession?.messages.length ?? 0,
      };
    }
    setLoadingHistory(true);
    const result = await getSessionMessages(id, { before: beforeMessageId, limit: 80 });
    if (interactionAddressRef.current !== interactionView) return;
    if (result.success && result.data) mergeMessagePage(id, result.data);
    else {
      pendingScrollAnchor.current = undefined;
      setNotice(result.error || t('chat.historyLoadFailed'));
    }
    setLoadingHistory(false);
  };

  const scrollToMessage = (messageId: string) => {
    scrollRestoration.current?.();
    lastScrolledTarget.current = undefined;
    navigate(`${location.pathname}${location.search}#${encodeURIComponent(messageId)}`, { replace: true });
    // The target layout effect owns materialization and scrolling in the new view.
  };

  const scrollToBottom = () => {
    scrollRestoration.current?.();
    const container = messagesContainerRef.current;
    if (location.hash) navigate(`${location.pathname}${location.search}`, { replace: true });
    // Reach the current tail before an incoming response can invalidate a smooth target.
    container?.scrollTo({ top: container.scrollHeight, behavior: 'auto' });
    nearBottomRef.current = true;
    readingTail.current = lastMessageId;
    setNearBottom(true);
    setUnseenMessages(0);
  };

  const scheduleScrollSave = (container: HTMLElement) => {
    if (!currentSession?.id || !workspace?.cwd) return;
    if (scrollSaveTimer.current !== undefined) window.clearTimeout(scrollSaveTimer.current);
    const sessionId = currentSession.id;
    const cwd = workspace.cwd;
    const position = captureSessionScroll(container);
    latestSessionScroll.current = { cwd, sessionId, position };
    scrollSaveTimer.current = window.setTimeout(() => {
      const latest = latestSessionScroll.current;
      if (latest && latest.sessionId === sessionId && latest.cwd === cwd) {
        writeSessionScroll(cwd, sessionId, latest.position);
      }
      scrollSaveTimer.current = undefined;
    }, 180);
  };

  const quoteSelection = (newChat: boolean) => {
    if (!selection) return;
    const quoted = `${selection.text.split('\n').map(line => `> ${line}`).join('\n')}\n\n`;
    if (newChat) {
      createLocalSession();
      const draftId = useSessionStore.getState().activeSessionId;
      if (draftId) {
        setDraft(draftId, quoted);
        navigate(`/chat/${encodeURIComponent(draftId)}?cwd=${encodeURIComponent(workspace?.cwd ?? '')}`);
      }
    } else setDraft(currentSession!.id, `${input}${input && !input.endsWith('\n') ? '\n\n' : ''}${quoted}`);
    window.getSelection()?.removeAllRanges();
    setSelection(undefined);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const toolInputs = useMemo(() => new Map((currentSession?.messages ?? []).flatMap(message =>
    (message.toolCalls ?? message.blocks?.flatMap(block => block.type === 'tool_call' ? [block] : []) ?? [])
      .map(call => [call.id, call.input] as const))), [currentSession?.messages]);
  const historyGaps = historyGapMessageIds(currentSession);
  const processGroups = processTurns(currentSession?.messages ?? [], historyGaps);
  const historyPage = currentSession?.messagePage;
  const sessionIndex = sessions.findIndex(session => session.id === currentSession?.id);
  const previousSession = sessionIndex > 0 ? sessions[sessionIndex - 1] : undefined;
  const nextSession = sessionIndex >= 0 && sessionIndex + 1 < sessions.length ? sessions[sessionIndex + 1] : undefined;
  const navigateToSession = (sessionId: string) => navigate(
    `/chat/${encodeURIComponent(sessionId)}?cwd=${encodeURIComponent(workspace?.cwd ?? '')}`,
  );

  if (!currentSession) {
    if (id && sessionUnavailable) {
      const fallback = sessions.find(session => session.id !== id);
      return <div className="chat-empty" role="alert">
        {terminalControl}
        <h2>{t('chat.sessionUnavailable')}</h2>
        <p>{sessionUnavailable}</p>
        <button onClick={() => fallback ? navigateToSession(fallback.id) : navigate(`/?cwd=${encodeURIComponent(workspace?.cwd ?? '')}`)}>
          {fallback ? t('chat.openAvailableSession') : t('chat.returnToConversations')}
        </button>
      </div>;
    }
    if (id) return <div className="chat-empty" role="status">{terminalControl}{t('common.loading')}…</div>;
    return (
      <div className="chat-empty">
        {terminalControl}
        <h2>{t('chat.welcome')}</h2>
        <p>{t('chat.selectOrCreate')}</p>
      </div>
    );
  }

  const messageArticle = (message: Message) => {
    const process = processGroups.get(message.id);
    return <article id={message.id} className={`message ${message.role}`}
    data-process-turn={process?.id}
    aria-label={`${message.role}: ${message.content.slice(0, 80)}`}>
    <div className="message-role">
      {message.role === 'user' ? <><Icon name="user" /> {t('chat.role.user')}</>
        : message.role === 'tool' ? <><Icon name="tool" /> {message.name || t('chat.role.tool')}</>
          : message.role === 'system' ? t('chat.role.system')
            : <><Icon name="bot" /> {t('chat.role.assistant')}</>}
    </div>
    <div className="message-content">{renderMessage(message, preferences.reasoningOpen, t, locale,
      message.toolCallId ? toolInputs.get(message.toolCallId) : undefined, process, currentSession?.id,
       markdownFrames.view===interactionView&&(message.role==='assistant'||message.role==='tool')?markdownFrames.items.get(message.id):undefined,
       message.role === 'assistant' || message.role === 'user' ? interactionView : undefined)}</div>
    {message.role === 'assistant' && message.metadata?.stopReason === 'length' && <aside className="notice warning reply-evidence" role="note">
      <span>{replyMessages(locale).truncated}</span>
      {message.id === lastMessageId && <button type="button" disabled={active || busyCompacting || !workspaceOperationTrusted}
        onClick={() => void executeSlashCommand('/compact')}>{replyMessages(locale).compact}</button>}
    </aside>}
    {message.role === 'assistant' && typeof message.metadata?.outputError === 'string' && <p className="notice error reply-evidence" role="note" tabIndex={0}>{message.metadata.outputError}</p>}
    <footer className="message-meta">
      <Suspense fallback={null}><MessageUsage message={message} /></Suspense>
      <MessageCopy key={`${interactionView}:${message.id}`} text={message.content} label={t('chat.copy')} />
      {!currentSession.draft && message.role === 'user' && (
        <>
          {!active && <button aria-label={t('session.editFromHere')} onClick={() => stageHistoryEdit(message)}><Icon name="edit" /></button>}
          <button aria-label={t('session.newFromHere')} onClick={() => void cloneFrom(message.id)}><Icon name="branch" /></button>
        </>
      )}
    </footer>
    {!!currentSession.cacheNotices?.length && <Suspense fallback={null}>
      <CacheNotices notices={currentSession.cacheNotices!} messageId={message.id} locale={locale} />
    </Suspense>}
  </article>;
  };

  const historyGap = (messageId: string) => historyGaps.has(messageId) && (
    <div className="history-gap" role="separator">
      <span>{t('chat.historyGap')}</span>
      <button disabled={loadingHistory} onClick={() => void loadHistoryBefore(messageId)}>
        {t('chat.loadMissing')}
      </button>
    </div>
  );

  return (<>
    <div className="chat-view" data-mobile-keyboard={mobileKeyboard.keyboardOpen}
      style={mobileKeyboard.keyboardOpen ? {
        '--mobile-keyboard-height': `${mobileKeyboard.viewportHeight}px`,
        '--mobile-keyboard-top': `${mobileKeyboard.viewportOffsetTop}px`,
      } as CSSProperties : undefined}>
      <header ref={toolbar} className="chat-toolbar">
        <div>
          <strong>{currentSession.title || t('sidebar.untitled')}</strong>
          <small>{workspace?.cwd}</small>
          {currentSession.activeNavigationLabel && <small>{currentSession.activeNavigationLabel}</small>}
        </div>
        <div className="chat-toolbar-actions">
          <span className={`agent-phase ${active ? 'active' : ''}`} role="status">{status}</span>
          {!currentSession.draft && <Suspense fallback={null}><SubagentPanel open={activeTop === 'agents'}
            toggle={() => void openTop('agents')} close={dismissTop} parentSessionId={currentSession.metadata?.subagent === true && currentSession.parentId
              ? currentSession.parentId
              : currentSession.id}
            parentLinkId={currentSession.metadata?.subagent === true ? currentSession.parentId : undefined}
            activeSide={activeSideMember} activePreview={childPreview} host={sideFamilyHost}
            openSide={canOpenSide && !childPreview && !sideVisible ? focus => { closeTop(); showSide(true, undefined, undefined, focus); } : undefined}
            preview={canOpenSide ? child => {
              closeTop();
              setPreview({ view: workspaceTabs ?? interactionView, child });
              if (workspaceTabs) selectFamilyTab?.('child');
            } : undefined} /></Suspense>}
          {!currentSession.draft && <Suspense fallback={null}><ConversationActions key={configurationKey} active={activeTop}
            toggle={kind => void openTop(kind)} closeTop={closeTop} navigation={sessions.length > 1}
            previous={previousSession && (() => navigateToSession(previousSession.id))} next={nextSession && (() => navigateToSession(nextSession.id))}
            side={canOpenSide ? () => showSide(!sideVisible) : undefined}
            sideOpen={sideVisible} map={(historyPage?.total ?? currentSession.messages.length) > 8} /></Suspense>}
          {(active || compacting) && <button className="stop-button" aria-label={stopLabel} disabled={compacting && !canPark} onClick={() => void stop()}>
            <span>{stopLabel}</span><span className="stop-compact">{t(busyCompacting ? 'common.cancel' : 'chat.stop')}</span>
          </button>}
        </div>
      </header>

      {retry && (
        <section className="retry-status" role="status">
          <strong>{t('chat.retryScheduled', { attempt: retry.attempt, max: retry.max })}</strong>
          <span tabIndex={0}>{retry.message}</span>
        </section>
      )}

      {widgetFrame?.view===interactionView && widgetFrame.rows.length > 0 && <aside className="extension-widgets" aria-label={t('chat.extensionWidgets')}>
        {widgetFrame.rows.map(widget => <details key={`${widget.extensionId}:${widget.name}`}>
          <summary>{widget.name}</summary><pre>{widget.content}</pre>
        </details>)}
      </aside>}

      {displayedComponent && <ExtensionInteractionBoundary key={`${interactionView}:${displayedComponent.id}`}
        request={{ id: displayedComponent.id, kind: 'custom', title: displayedComponent.title, output: displayedComponent.output, createdAt: displayedComponent.createdAt }}
        waitingCount={Math.max(0, nativeComponents.length + interactions.length - 1)} locale={locale}
        restoreFocusRef={textareaRef} canRestoreFocus={() => Boolean(interactionMount.current) && interactionAddressRef.current === interactionView}
        componentPending={displayedComponent.revision === 0}
        componentInput={keys => componentAction(displayedComponent.id, { keys })}
        onResolve={async (_result, signal) => { try { await componentAction(displayedComponent.id, { cancelled: true }, signal); } catch { setNotice(t('chat.extensionInteractionFailed')); } }} t={t} />}

      {displayedInteraction && currentRun && <ExtensionInteractionBoundary
        key={interactionViewKey}
        request={displayedInteraction}
        waitingCount={Math.max(0, interactions.length - 1)}
        locale={locale}
        restoreFocusRef={textareaRef}
        canRestoreFocus={() => Boolean(interactionMount.current) && interactionViewRef.current === interactionViewKey}
        canFocusInitially={() => Boolean(interactionMount.current) && interactionViewRef.current === interactionViewKey && interactionFocusAdmission.current.allowed}
        onResolve={async (result, signal) => {
          const epoch = interactionEpoch;
          const mount = interactionMount.current;
          const before = useSessionStore.getState();
          const guard = captureInteractionReplyGuard(before, currentSession.id, displayedInteraction.id);
          const response = await respondToExtensionInteraction(currentSession.id, displayedInteraction.id, result, signal);
          const live = getStoredRun(useSessionStore.getState().runs, currentSession.id);
          if (signal.aborted) return;
          if (!mount || interactionMount.current !== mount || interactionEpochRef.current !== epoch || live?.id !== currentRun.id
            || useSessionStore.getState().runEpoch !== guard.epoch
            || getRunAuthority(useSessionStore.getState().runAuthorities, currentSession.id) !== guard.authority) return;
          if (response.success && response.data) {
            if (response.data.id === live.id) acceptInteractionSnapshot({ sessionId: currentSession.id, lastSequence: response.data.lastSequence, run: response.data }, guard);
          } else if (!ledgerFor(live.id).closed.has(displayedInteraction.id)
            && orderedExtensionRequests(live)[0]?.id === displayedInteraction.id) {
            setNotice(response.error || t('chat.extensionInteractionFailed'));
          }
        }} t={t} />}

      {activeTop === 'branches' && (
        <nav className="branch-panel" aria-label={t('session.branches')}>
          {!currentSession.draft && !currentSession.sideChat && currentSession.metadata?.subagent !== true && (
            <Suspense fallback={null}><SessionHistory key={interactionView} id={currentSession.id}
              leaf={currentSession.activeLeafId} disabled={active || starting || busyCompacting || !workspaceOperationTrusted}
              onSelect={selectHistoryEntry} locale={locale} /></Suspense>
          )}
          {branches.map(branch => (
            <button key={branch.id} style={{ paddingLeft: `${.6 + branch.depth * .8}rem` }}
              className={branch.id === currentSession.id ? 'active' : ''}
              onClick={() => navigate(`/chat/${encodeURIComponent(branch.id)}?cwd=${encodeURIComponent(workspace!.cwd)}`)}>
              {branch.title || t('sidebar.untitled')}
            </button>
          ))}
        </nav>
      )}

      {activeTop === 'context' && (!capabilities?.promptInspection || capabilities.promptInspection.sessionId === currentSession.id) && (
        <Suspense fallback={null}><PromptInspection capabilities={capabilities} displayToolName={displayToolName} /></Suspense>
      )}

      {activeTop === 'info' && info && <Suspense fallback={null}><SessionInfoPanel info={info} branch={workspace?.git?.branch}
        close={dismissTop} t={t} /></Suspense>}

      <div className="messages-region">
      {activeTop === 'map' && <Suspense fallback={null}>
        <ConversationMinimap id={currentSession.id} messages={currentSession.messages}
          total={historyPage?.total ?? currentSession.messages.length} gaps={historyGaps}
          close={dismissTop} bottom={scrollToBottom} select={scrollToMessage} displayToolName={displayToolName} />
      </Suspense>}

      <div ref={messagesContainerRef} className="messages-container" role="log" aria-label={t('chat.conversation')}
        aria-live="polite" aria-relevant="additions" aria-busy={active} data-virtualized={virtualized}
        onScroll={event => {
          const element = event.currentTarget;
          const next = element.scrollHeight - element.scrollTop - element.clientHeight < 96;
          const wasNearBottom = nearBottomRef.current;
          nearBottomRef.current = next;
          setNearBottom(next);
          if (next || wasNearBottom) readingTail.current = lastMessageId;
          if (next) setUnseenMessages(0);
          scheduleScrollSave(element);
        }} onMouseUp={() => {
        if (!preferences.selectionActions) return;
        const selected = window.getSelection();
        const text = selected?.toString().trim();
        if (!text || !selected?.rangeCount) {
          setSelection(undefined);
          return;
        }
        setSelection({ text: text.slice(0, 10_000), range: selected.getRangeAt(0).cloneRange(),
          view: interactionView, scope: interactionScopeRef.current });
      }}>
        {customRows?.view===interactionView && customRows.items.map(row=><div key={row.id} className="extension-custom-message">{row.text}</div>)}
        {historyPage?.hasMoreBefore && currentSession.messages[0] && (
          <div className="history-page-control">
            <button disabled={loadingHistory}
              onClick={() => void loadHistoryBefore(currentSession.messages[0]!.id)}>
              {loadingHistory ? `${t('common.loading')}…` : t('chat.loadEarlier')}
            </button>
          </div>
        )}
        {virtualized ? (
          <div className="virtual-message-list" style={{ height: `${messageVirtualizer.getTotalSize()}px` }}>
            {messageVirtualizer.getVirtualItems().map(item => {
              const message = currentSession.messages[item.index]!;
              return <div key={item.key} data-index={item.index} ref={messageVirtualizer.measureElement}
                className="virtual-message-row" style={{ transform: `translateY(${item.start}px)` }}>
                {historyGap(message.id)}
                {messageArticle(message)}
              </div>;
            })}
          </div>
        ) : currentSession.messages.map(message => (
          <Fragment key={message.id}>
            {historyGap(message.id)}
            {messageArticle(message)}
          </Fragment>
        ))}
        {currentSession.commands?.map(command => (
          <article key={command.id} className="message command">
            <div className="message-role"><Icon name="terminal" /> {command.command}</div>
            <div className="message-content">
              <pre>{command.output || `[${commandStatus(command.status)}]`}</pre>
            </div>
            <footer className="message-meta">
              <time dateTime={command.timestamp.toISOString()}>{command.timestamp.toLocaleTimeString()}</time>
              <span>{commandStatus(command.status, command.exitCode)}</span>
              <span>{t(command.excludedFromContext ? 'chat.commandExcluded' : 'chat.commandIncluded')}</span>
            </footer>
          </article>
        ))}
        <div ref={messagesEndRef} />
      </div>
      </div>

      {!currentSession.draft && <Suspense fallback={null}><SessionRead view={interactionView} containerRef={messagesContainerRef}
        session={currentSession} cwd={workspace?.cwd} enabled={!!historyPage?.readEpoch && !active && nearBottom} runId={currentRun?.id} /></Suspense>}

      {selection && <Suspense fallback={null}><SelectionActions capture={selection} view={interactionView}
        setCapture={setSelection} onQuote={quoteSelection} /></Suspense>}

      {commandRun && (
        <section className="command-run" aria-live="polite">
          <header><code>$ {commandRun.command}</code><span>{commandStatus(commandRun.status)}</span>
            {commandRun.status === 'running' && <button onClick={() => void cancelCommand(commandRun.id).then(result => {
              if (result.success && result.data) setCommandRun(result.data);
            })}>{t('chat.stop.command')}</button>}
          </header>
          <pre>{commandRun.output || t('chat.commandWaiting')}</pre>
          <footer>{commandRun.exitCode !== undefined && commandStatus(commandRun.status, commandRun.exitCode)} · {t(commandRun.excludedFromContext ? 'chat.commandExcluded' : 'chat.commandIncluded')}</footer>
        </section>
      )}

      {manualQueue && manualQueue.rows.length > 0 && <div className="agent-queues" role="region" aria-label={t('chat.queues')}>
        <section><strong>{t('chat.steerQueue')}: {manualQueue.rows.length}</strong>
          {manualQueue.rows.map(message => <button key={message.id} title={t('chat.recallQueued')}
            disabled={starting || !!input || !!attachments.length || !workspaceOperationTrusted || manualQueue.phase === 'delivering'}
            onClick={() => void recallCompactionPrompt(message.id)}>{message.content}</button>)}
        </section>
      </div>}
      {active && currentRun && manualQueue?.phase !== 'delivering' && (currentRun.steerQueue.length > 0 || currentRun.followUpQueue.length > 0) && (
        <div className="agent-queues" role="region" aria-label={t('chat.queues')}>
          {([
            [t('chat.steerQueue'), currentRun.steerQueue],
            [t('chat.followUpQueue'), currentRun.followUpQueue],
          ] as const).map(([label, queue]) => (
            <section key={label}>
              <strong>{label}: {queue.length}</strong>
              {queue.map(message => (
                <button key={message.id} title={t('chat.recallQueued')} onClick={() => {
                  setDraft(currentSession.id, message.content);
                  window.setTimeout(() => textareaRef.current?.focus(), 0);
                }}>{message.content}</button>
              ))}
            </section>
          ))}
          <button className="clear-queues" onClick={() => void clearAgentQueue(currentRun.id).then(result => {
            if (result.success && result.data && interactionEpochRef.current === interactionEpoch) acceptInteractionSnapshot({ sessionId: currentSession.id, lastSequence: result.data.lastSequence, run: result.data });
          })}>{t('chat.clearQueues')}</button>
        </div>
      )}

      {currentRun?.phase==='tool' && markdownFrames.view===interactionView && runTools(currentRun).map(tool=>{
        const row=tool.presentationId?markdownFrames.calls.get(tool.presentationId):undefined;
        return row && (row.sequence===undefined||row.sequence===tool.progress?.sequence)
          ? <pre className={row.sequence===undefined?'tool-call-display':'tool-progress-display'} key={tool.presentationId}>{row.text}</pre> : null;
      })}
      {runTools(currentRun).map(tool => tool.name !== 'codemode'
        ? <ToolProgressBoundary key={`${currentRun!.id}:${tool.id}`} value={tool.progress} toolCallId={tool.id} toolName={tool.name} />
        : <Suspense key={`${currentRun!.id}:${tool.id}`} fallback={null}><CodemodeCard running input={tool.input} calls={tool.nestedCalls} /></Suspense>)}
      <form onSubmit={handleSubmit} className="input-container"
        onDragOver={event => { if ([...event.dataTransfer.items].some(item => item.type.startsWith('image/'))) event.preventDefault(); }}
        onDrop={event => {
          const files = [...event.dataTransfer.files].filter(file => file.type.startsWith('image/'));
          if (files.length) {
            event.preventDefault();
            void attachImages(files);
          }
        }}>
        {!nearBottom && (
          <button type="button" className="scroll-bottom" onClick={scrollToBottom} aria-label={t('chat.backToBottom')}>
            <Icon name="arrow-down" /> {t('chat.backToBottom')}{unseenMessages ? ` (${unseenMessages})` : ''}
          </button>
        )}
        {paletteResults.length > 0 && (
          <div className="command-palette" role="listbox" aria-label={t('chat.commandPalette')}>
            {paletteResults.map((item, index) => (
              <button key={`${item.source}:${item.name}`} type="button" role="option"
                aria-selected={index === paletteIndex}
                onMouseDown={event => event.preventDefault()}
                onClick={() => setDraft(currentSession.id, `/${item.name} `)}>
                <strong>/{item.name}</strong><span>{item.description}</span><small>{item.source}</small>
              </button>
            ))}
          </div>
        )}
        {fileResults.length > 0 && (
          <div className="command-palette file-palette" role="listbox" aria-label={t('chat.filePalette')}>
            {fileResults.map((item, index) => (
              <button key={`${item.isDirectory ? 'directory' : 'file'}:${item.path}`} type="button" role="option"
                aria-selected={index === paletteIndex}
                onMouseDown={event => event.preventDefault()}
                onClick={() => insertFileSuggestion(item)}>
                <strong><Icon name={item.isDirectory ? 'folder' : 'file'} /> {item.path}</strong>
                <small>{item.isDirectory ? t('files.directory') : t('files.file')}</small>
              </button>
            ))}
          </div>
        )}
        {attachments.length > 0 && (
          <div className="attachment-previews" aria-label={t('chat.attachments')}>
            {attachments.map(attachment => (
              <figure key={attachment.id}>
                <img src={attachment.url} alt={attachment.name} />
                <figcaption>{attachment.name}</figcaption>
                <button type="button" disabled={starting} onClick={({ currentTarget, detail }) => {
                  if (!detail && currentTarget.matches(':focus')) {
                    const figure = currentTarget.parentElement!;
                    const successor = (figure.nextElementSibling ?? figure.previousElementSibling)?.lastElementChild
                      ?? currentTarget.form!.querySelector('.attach-button');
                    (successor as HTMLButtonElement).focus();
                  }
                  removeAttachment(currentSession.id, attachment.id);
                }} aria-label={t('chat.removeAttachment', { name: attachment.name })}><Icon name="close" /></button>
              </figure>
            ))}
          </div>
        )}
        {stagedEdit?.sessionId === currentSession.id && <div className="staged-history-edit" role="status">
          <span>{t('session.editStaged')}</span>
          <button type="button" disabled={starting} onClick={cancelHistoryEdit}>{t('session.cancelEdit')}</button>
        </div>}
        <div className="composer-layout">
        <textarea
          ref={textareaRef}
          value={input}
          onChange={event => {
            cancelCompletion();
            setDraft(currentSession.id, event.target.value);
            setPaletteIndex(0);
          }}
          onBlur={cancelCompletion}
          onSelect={({currentTarget}) => {
            const pending = completion.current;
            if (pending && (currentTarget.selectionStart !== pending.cursor || currentTarget.selectionEnd !== pending.cursor)) cancelCompletion();
          }}
          onKeyDown={handleKeyDown}
          onPaste={event => {
            cancelCompletion();
            const files = [...event.clipboardData.files].filter(file => file.type.startsWith('image/'));
            if (files.length) {
              event.preventDefault();
              void attachImages(files);
              return;
            }
            const html = event.clipboardData.getData('text/html');
            if (html) {
              const markdown = clipboardTextToMarkdown(event.clipboardData.getData('text/plain'), html);
              if (!markdown) return;
              event.preventDefault();
              pasteDraft(currentSession.id,markdown);
            }
          }}
          onCompositionStart={() => { composingRef.current = true; cancelCompletion(); }}
          onCompositionEnd={() => {
            composingRef.current = false;
            lastCompositionEndRef.current = performance.now();
          }}
          placeholder={t('chat.inputPlaceholder', { provider: activeProviderType })}
          aria-label={t('chat.inputLabel')}
          autoFocus={!displayedInteraction && !displayedComponent && !window.matchMedia?.('(pointer: coarse)').matches}
          rows={1}
          disabled={starting || busyCompacting && !compacting || compacting && !manualQueue}
        />
        {(quoteOpen || !!sessionQuotes?.length) && <Suspense fallback={null}><SessionQuotes key={interactionView}
          open={quoteOpen} items={sessionQuotes ?? []} sessions={sessions} cwd={workspace!.cwd} sessionId={currentSession.id} fr={locale === 'fr'} busy={starting}
          onAdd={quote => {
            setSessionQuotes([...(sessionQuotes ?? []), quote]);
            setDraft(currentSession.id, input.slice(0, -1));
            textareaRef.current?.focus();
          }} onRemove={source => {
            setSessionQuotes((sessionQuotes ?? []).filter(item => item.sessionId !== source));
            textareaRef.current?.focus();
          }} /></Suspense>}
        <div className="composer-controls">
          {completionId && <button className="argument-completion" type="button" aria-disabled={completing} onMouseDown={event => event.preventDefault()}
            onClick={() => void completeArgument()}>{locale === 'fr' ? 'Compléter l’argument' : 'Complete argument'}</button>}
          {terminalControl}
          {!nearBottom && <button type="button" className="scroll-bottom-inline" onClick={scrollToBottom}
            aria-label={t('chat.backToBottom')} title={t('chat.backToBottom')}><Icon name="arrow-down" /></button>}
          <input ref={imageInputRef} className="visually-hidden" type="file" accept="image/*" multiple
            aria-label={t('chat.addImage')}
            onChange={event => {
              const files = [...(event.target.files ?? [])];
              if (files.length) void attachImages(files);
              event.target.value = '';
            }} />
          <button type="button" disabled={starting} className="attach-button" onClick={() => imageInputRef.current?.click()} aria-label={t('chat.addImage')}><Icon name="image" /></button>
          <label className="composer-model">
            <span className="visually-hidden">{t('settings.model')}</span>
            <input
              list="model-suggestions"
              value={modelLocked ? '' : currentSession.model ?? ''}
              placeholder={`${t('chat.setting.auto')} · ${model}`}
              title={t('chat.settingScope', { scope: t(`chat.scope.${modelScope}`) })}
              aria-label={t('settings.selectModel')}
              onFocus={loadModelCatalog}
              disabled={modelLocked}
              onChange={event => void changeSetting('model', event.target.value || undefined)}
            />
            <datalist id="model-suggestions">{models?.filter(item=>item.enabled && item.available).map(item => <option key={item.id} value={item.id} />)}</datalist>
          </label>
          <ComposerOptions key={interactionView} chooseCheckout={currentSession.draft && workspaceOperationTrusted && workspace?.git ? chooseDraftCheckout : undefined}>
          <label className="composer-choice"><span>{t('chat.thinking')}</span><select
            className="composer-setting"
            value={thinkingLocked ? 'auto' : currentSession.thinking ?? 'auto'}
            title={t('chat.settingScope', { scope: t(`chat.scope.${thinkingScope}`) })}
            aria-label={t('chat.thinking')}
            disabled={thinkingLocked}
            onChange={event => void changeSetting('thinking', event.target.value === 'auto'
              ? undefined
              : event.target.value as Session['thinking'])}>
            <option value="auto">{t('chat.setting.auto')} · {thinking}</option>
            {['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(level => <option key={level} value={level}>{level}</option>)}
          </select></label>
          <label className="composer-choice"><span>{t('chat.tools')}</span><select
            className="composer-setting"
            value={toolPresetLocked ? 'auto' : currentSession.toolPreset ?? 'auto'}
            title={t('chat.settingScope', { scope: t(`chat.scope.${toolPresetScope}`) })}
            aria-label={t('chat.toolsPreset')}
            disabled={toolPresetLocked || !modelSupportsTools}
            onChange={event => void changeSetting('toolPreset', event.target.value === 'auto'
              ? undefined
              : event.target.value as Session['toolPreset'])}>
            <option value="auto">{t('chat.setting.auto')} · {toolPreset}</option>
            {['configured', 'chat-only', 'read-only', 'default', 'full'].map(preset => <option key={preset} value={preset}>{preset}</option>)}
          </select></label>
          <label className="composer-choice"><span>{t('chat.autoCompaction')}</span><select
            className="composer-setting"
            value={autoCompactionLocked ? 'auto' : String(currentSession.autoCompaction ?? 'auto')}
            title={t('chat.settingScope', { scope: t(`chat.scope.${autoCompactionScope}`) })}
            aria-label={t('chat.autoCompaction')}
            disabled={autoCompactionLocked}
            onChange={event => void changeSetting('autoCompaction', event.target.value === 'auto'
              ? undefined
              : event.target.value === 'true')}>
            <option value="auto">{t('chat.setting.auto')} · {autoCompaction ? t('common.on') : t('common.off')}</option>
            <option value="true">{t('common.on')}</option>
            <option value="false">{t('common.off')}</option>
          </select></label>
          <div className="composer-setting-scopes" aria-label={t('chat.settingScopes')}>
            <details onToggle={event=>event.currentTarget.open && modelLocked && paletteSession && !modelCatalog && void loadModelCatalog()}>
              <summary>{locale.startsWith('fr') ? 'Sources et valeurs par défaut' : 'Sources and defaults'}</summary>
              <div className="composer-setting-sources">
                <details>
                  <summary aria-label={t('chat.defaults.modelActions')}>{t('settings.model')}: {t(`chat.scope.${modelScope}`)}</summary>
                  {modelLocked && <p>{t('chat.setting.auto')} · {model}</p>}
                  <button type="button" disabled={savingDefault || !model || modelLocked}
                    onClick={event => void saveDefault('model', event.currentTarget)}>{t('chat.defaults.saveModel')}</button>
                </details>
                <details>
                  <summary aria-label={t('chat.defaults.thinkingActions')}>{t('chat.thinking')}: {t(`chat.scope.${thinkingScope}`)}</summary>
                  <button type="button" disabled={savingDefault || thinkingLocked}
                    onClick={event => void saveDefault('thinking', event.currentTarget)}>{t('chat.defaults.saveThinking')}</button>
                </details>
                <span>{t('chat.tools')}: {t(`chat.scope.${toolPresetScope}`)}{!modelSupportsTools && ` — ${t('chat.toolsUnsupported')}`}</span>
                <span>{t('chat.autoCompaction')}: {t(`chat.scope.${autoCompactionScope}`)}</span>
              </div>
            </details>
            {defaultWarning && <p role="status">{t('settings.defaults.overrideWarning')}</p>}
          </div>
          </ComposerOptions>
          {active && (
            <select className="queue-mode" value={queueMode} aria-label={t('chat.queueMode')} onChange={event => setQueueMode(event.target.value as QueueMode)}>
              <option value="steer">{t('chat.steer')}</option>
              <option value="follow-up">{t('chat.followUp')}</option>
            </select>
          )}
        </div>
        <button className="composer-submit" type="submit" disabled={!canSend} aria-label={active || compacting ? t('chat.queue') : t('chat.send')}>
          <Icon name="arrow-right" /><span>{starting ? '…' : active || compacting ? t('chat.queue') : t('chat.send')}</span>
        </button>
        </div>
      </form>
    </div>
    {child && <Suspense fallback={null}><ChildHistoryPanel key={workspaceTabs ? child : `${interactionView}:${child}`}
      childId={child} parentId={currentSession.id} cwd={workspace!.cwd} reasoningOpen={preferences.reasoningOpen}
      workspaceTabs={workspaceTabs} visible={!!childPreview} show={() => selectFamilyTab?.('child')} close={() => {
        setPreview(undefined);
        if (workspaceTabs) returnToFile(true);
        else toolbar.current?.querySelector<HTMLButtonElement>('.subagent-toggle')?.focus();
      }} /></Suspense>}
    {(workspaceTabs || !childPreview) && canOpenSide && sideKey && openedSide?.open && <Suspense fallback={null}><SideChatPanel key={interactionView} viewKey={sideKey} cwd={workspace!.cwd} parentId={currentSession.id}
      workspaceTabs={workspaceTabs} visible={sideVisible} show={() => selectFamilyTab?.('side')}
      onSelection={showSideMember} familyHostRef={setSideFamilyHost} targetId={openedSide.id} targetMessageId={openedSide.id === sideTarget ? sideQuery.get('sideMessage') ?? undefined : undefined}
      seed={sidePanel?.view === interactionView ? sidePanel.seed : undefined}
      focusOnOpen={sidePanel?.view === interactionView && sidePanel.focusOnOpen}
      focusIntent={sideTabFocus} keyboardViewport={mobileKeyboard} reasoningOpen={preferences.reasoningOpen} close={keyboard => {
        sideTabFocus.current = undefined;
        showSide(false);
        if (workspaceTabs) returnToFile(!!keyboard);
        else if (keyboard) textareaRef.current?.focus({ preventScroll: true });
      }} /></Suspense>}
  </>);
}

function runTools(run?: AgentRunSnapshot) {
  return run?.activeTools ?? (run?.activeTool ? [run.activeTool] : []);
}
function toolPatch(tools: NonNullable<AgentRunSnapshot['activeTool']>[]) {
  return { activeTool: tools[0], activeTools: tools };
}

function renderMessage(message: Message, reasoningOpen: boolean, t: TranslationFunction, locale: string, callInput?: unknown, process?: ProcessTurn, sessionId?: string, displayContent?:string, diagramScope?: string): ReactNode {
  const codeDetails = message.name === 'codemode' && message.toolCallId
    ? codemodeDetails(message.metadata?.codemode, message.toolCallId) : undefined;
  const reasoning = message.blocks?.filter(block => block.type === 'reasoning') ?? [];
  const toolBlocks = message.blocks?.filter(block => block.type === 'tool_call' || block.type === 'tool_result' || block.type === 'command') ?? [];
  const hasWrittenFiles = toolBlocks.some(block => (block.type === 'tool_call' || block.type === 'tool_result') && /(?:write|edit|patch|create|save)/i.test(block.name ?? ''));
  const processCount = reasoning.length + toolBlocks.length;
  return (
    <>
      {processCount > 0 && <section key={process?.finalAnswerId ?? 'pending'} className="agent-process" aria-label={t('chat.process')}>
        <header aria-hidden={process?.header === false}>
          <strong>{t('chat.process')}</strong>
          <span>{t('chat.processSteps', { count: process?.steps ?? processCount })}</span>
          {message.model && <code>{message.provider ? `${message.provider}/` : ''}{message.model}</code>}
          {message.durationMs !== undefined && <small>{Math.max(0, message.durationMs / 1_000).toFixed(2)}s</small>}
          {message.usage?.totalTokens !== undefined && <small>{message.usage.totalTokens.toLocaleString(locale)} tokens</small>}
          {message.usage?.costUsd !== undefined && <small>${message.usage.costUsd.toFixed(6)}</small>}
        </header>
        {reasoning.map((block, index) => block.type === 'reasoning' && (
          <ProcessBlock className="reasoning-block" key={`reasoning-${index}`}
            summary={t('chat.reasoning')} content={block.text} defaultOpen={reasoningOpen}
            filename={`reasoning-${message.id}.txt`} t={t} openFile={openWorkspaceFile} />
        ))}
        {toolBlocks.map((block, index) => {
          if (block.type === 'tool_result' && codeDetails) return <Suspense key={`tool-${index}`}
            fallback={<pre className="tool-block-pre">{block.content?.slice(0, 8_000)}</pre>}>
            <CodemodeCard input={callInput} output={block.fullContent ?? block.content} calls={codeDetails.nestedCalls} details={codeDetails} />
          </Suspense>;
          const content = block.type === 'tool_call' ? JSON.stringify(block.input, null, 2)
            : (block.type === 'tool_result' ? block.content : block.output) ?? '';
          const fullContent = block.type === 'tool_result' ? block.fullContent : undefined;
          const summary = block.type === 'tool_call' ? `${t('chat.toolCall')}: ${displayToolName(block.name)}`
            : block.type === 'tool_result' ? `${block.isError ? t('chat.toolError') : t('chat.toolResult')}: ${displayToolName(block.name || '')}`
              : `${t('chat.command')}: ${block.command}`;
          return <ProcessBlock className="tool-block" key={`tool-${index}`} summary={summary}
            content={content} fullContent={fullContent} truncated={block.type === 'tool_result' && block.truncated}
            filename={`${block.type === 'command' ? 'command' : block.type === 'tool_call' ? block.name : block.name || 'tool-result'}-${message.id}.txt`}
            error={block.type === 'tool_result' && block.isError} t={t} openFile={openWorkspaceFile} />;
        })}
      </section>}
      {sessionId && message.role === 'tool' && [...new Set([...message.content.matchAll(/mcp-content:([a-f0-9-]{36})/gu)].map(match => match[1]!))].slice(0, 64).map((id, index) => (
        <a key={id} className="mcp-content-download" download="mcp-content.bin" target="_blank" rel="noopener noreferrer"
          href={`/api/mcp/content/${encodeURIComponent(sessionId)}/${id}`}>{t('common.download')} MCP {index + 1}</a>
      ))}
      {message.role === 'tool' && message.name && message.name !== 'codemode' && message.toolCallId && <ToolProgressBoundary
        key={`${message.id}:${message.toolCallId}`} terminal value={message.metadata?.toolProgress}
        toolCallId={message.toolCallId} toolName={message.name} />}
      <TranscriptOutput message={message} text={displayContent ?? message.content} t={t} diagramScope={diagramScope}
        suppressTextOnly={!!codeDetails && displayContent === undefined} />
      {hasWrittenFiles && <Suspense fallback={null}><WrittenFiles blocks={toolBlocks} t={t} openFile={openWorkspaceFile} /></Suspense>}
    </>
  );
}

function openWorkspaceFile(path: string, line?: number): void {
  window.dispatchEvent(new CustomEvent('aih-show-files'));
  window.setTimeout(() => window.dispatchEvent(new CustomEvent('aih-open-file', { detail: { path, line } })), 0);
}

function playCompletionSound(volume = 0.25, attention = false): void {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = attention ? 420 : 660;
    gain.gain.setValueAtTime(Math.max(0.001, Math.min(1, volume) * .32), context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .18);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + .18);
    oscillator.addEventListener('ended', () => void context.close());
  } catch { /* Audio is best effort and may require a user gesture. */ }
}


export default ChatView;
