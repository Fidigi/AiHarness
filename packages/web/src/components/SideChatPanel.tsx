import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { WorkspaceTabHosts } from './WorkspacePanelBoundary';
import { useLocation, useNavigate } from 'react-router-dom';
import type { ActiveToolSnapshot, AgentRunSnapshot } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import PaneMessageCopy from './PaneMessageCopy';
import PaneReasoning from './PaneReasoning';
import type { MobileKeyboardState } from '../hooks/useMobileKeyboard';
import { registerFeatureLocaleMessages } from '../i18n/registry';
import { getAgentState, getSessionMessages, startAgentRun, stopAgentRun, streamAgentEvents, type ApiSession, type SessionMessagePage } from '../services/api';
import { deleteSession } from '../services/session-deletion';
import { createSideChat, listSideChats, publishSideChatRead, type SideChatRow } from '../services/side-chat';
import { useVisibleSessionRead } from '../hooks/useVisibleSessionRead';
import MarkdownContent from './MarkdownContent';
import TranscriptOutput from './TranscriptOutput';
import ProcessBlock from './ProcessBlockBoundary';
import { paneToolResult } from './pane-tool-result';
import { replyMessages } from './reply-messages';
import { Icon } from './Icon';
import ToolProgressBoundary from './ToolProgressBoundary';
import { applyToolProgress } from './tool-progress-state';
import { readSidePreference, writeSidePreference } from './side-view';
import { sessionLinkTo } from './session-address';
import './side-chat-entry-locale';
import './side-chat.css';

registerFeatureLocaleMessages({
  en: { 'side.empty': 'No side chats yet.', 'side.boundary': 'Side chat starts here',
    'side.closeTab': 'Close this side tab', 'side.closedTabs': 'No open side tabs. Select a side chat in Conversation family.',
    'side.missing': 'This side conversation is no longer available.', 'side.prompt': 'Side chat message', 'side.stop': 'Stop side chat', 'side.close': 'Close side chat panel',
    'side.remove': 'Delete side chat', 'side.confirm': 'Delete this side conversation?',
    'side.disconnected': 'Side chat disconnected. Reconnecting…', 'side.running': 'Side chat running' },
  fr: { 'side.empty': 'Aucun chat latéral.', 'side.boundary': 'Le chat latéral commence ici',
    'side.closeTab': 'Fermer cet onglet latéral', 'side.closedTabs': 'Aucun onglet latéral ouvert. Choisissez un chat dans Famille de conversations.',
    'side.missing': 'Cette conversation latérale n’est plus disponible.', 'side.prompt': 'Message du chat latéral', 'side.stop': 'Arrêter le chat latéral', 'side.close': 'Fermer le panneau latéral',
    'side.remove': 'Supprimer le chat latéral', 'side.confirm': 'Supprimer cette conversation latérale ?',
    'side.disconnected': 'Chat latéral déconnecté. Reconnexion…', 'side.running': 'Chat latéral en cours' },
});

const running = (run?: AgentRunSnapshot) => Boolean(run && !['completed', 'failed', 'stopped'].includes(run.phase));

function queueCounts(steer: unknown, followUp: unknown) {
  if (!Array.isArray(steer) || !Array.isArray(followUp) || steer.length + followUp.length > 100) return undefined;
  return steer.length || followUp.length ? { steer: steer.length, followUp: followUp.length } : undefined;
}

function reconnectDelay(signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, 1_000);
    if (signal.aborted) done(); else signal.addEventListener('abort', done, { once: true });
  });
}

function readClosedTabs(viewKey: string): string[] {
  try {
    const raw = sessionStorage.getItem(`${viewKey}:closed`);
    const ids: unknown = raw && raw.length <= 32_768 ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? ids.slice(0, 100).filter(id => typeof id === 'string' && id.length <= 256) : [];
  } catch { return []; }
}

/** Removing the selected tab may restore focus in the exact replacement of its source route. */
export type SideTabFocus = { from: string; to: string };

export default function SideChatPanel({ cwd, viewKey, parentId, targetId, targetMessageId, seed, close, focusIntent, focusOnOpen, onSelection, familyHostRef, keyboardViewport, reasoningOpen, workspaceTabs, visible = true, show }: {
  cwd: string; viewKey: string; parentId: string; targetId?: string; targetMessageId?: string; seed?: string; close: (keyboard?: boolean) => void;
  focusIntent: RefObject<SideTabFocus | undefined>; focusOnOpen?: boolean; onSelection: (id?: string) => void;
  familyHostRef: (host: HTMLDivElement | null) => void; keyboardViewport: MobileKeyboardState; reasoningOpen: boolean;
  workspaceTabs?: WorkspaceTabHosts; visible?: boolean; show?: () => void;
}) {
  const paneId = useId();
  const { t } = useI18n(), location = useLocation(), navigate = useNavigate();
  const pane = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [coversMain, setCoversMain] = useState(() => matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const media = matchMedia('(max-width: 760px)');
    const sync = () => setCoversMain(media.matches);
    media.addEventListener('change', sync); sync();
    return () => media.removeEventListener('change', sync);
  }, []);
  useLayoutEffect(() => {
    if (visible && focusOnOpen && document.activeElement === document.body) closeButton.current?.focus({ preventScroll: true });
  }, [focusOnOpen, visible]);
  useEscapeLayer(visible, 'navigation', () => {
    if (!pane.current?.contains(document.activeElement)) return false;
    close(true); return true;
  }, pane);
  const [rows, setRows] = useState<SideChatRow[]>([]), [selected, setSelected] = useState<string>();
  const [error, setError] = useState<string>(), [creating, setCreating] = useState(false);
  const lifetime = useRef<AbortController | undefined>(undefined);
  const consumedSeed = useRef<string | undefined>(undefined);
  const newTab = useRef<HTMLButtonElement>(null);
  const tabStrip = useRef<HTMLDivElement>(null);
  const tabButtons = useRef(new Map<string, HTMLButtonElement>());
  useLayoutEffect(() => {
    const strip = tabStrip.current, tab = selected ? tabButtons.current.get(selected) : undefined;
    if (!strip || !tab) return;
    const reveal = () => {
      const rail = strip.getBoundingClientRect(), item = tab.getBoundingClientRect();
      const delta = item.left < rail.left ? Math.floor(item.left - rail.left) : Math.max(0, Math.ceil(item.right - rail.right));
      if (delta) strip.scrollBy({ left: delta, behavior: 'instant' });
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip); observer.observe(tab);
    return () => observer.disconnect();
  }, [selected]);
  const [listed, setListed] = useState(false);
  const [closed, setClosed] = useState(() => readClosedTabs(viewKey));
  const closedRef = useRef(closed);
  const [missing, setMissing] = useState(false);
  const rememberClosed = (ids: string[]) => { closedRef.current = ids; setClosed(ids); writeSidePreference(`${viewKey}:closed`, ids.length ? JSON.stringify(ids) : undefined); };
  const refresh = async (signal: AbortSignal, followTarget = false) => {
    const list = await listSideChats(parentId, signal);
    if (!signal.aborted) {
      const saved = readSidePreference(`${viewKey}:selected`);
      const members = new Set(list.map(row => row.id));
      const hiddenBefore = closedRef.current;
      for (const id of [...hiddenBefore, saved]) if (id && !members.has(id)) {
        try { sessionStorage.removeItem(sideDraftKey(cwd, parentId, id)); } catch { /* Optional cache. */ }
      }
      const hidden = hiddenBefore.filter(id => members.has(id) && !(followTarget && id === targetId));
      rememberClosed(hidden);
      const available = list.filter(row => !hidden.includes(row.id));
      const unavailable = !!(followTarget && targetId && !members.has(targetId));
      setMissing(unavailable);
      writeSidePreference(viewKey, 'open');
      setListed(true);
      setRows(list);
      setSelected(previous => unavailable ? undefined : [followTarget ? targetId : undefined, previous, saved].find(id => id && available.some(row => row.id === id)) ?? available[0]?.id);
    }
  };
  useEffect(() => {
    const controller = new AbortController(); lifetime.current = controller;
    void refresh(controller.signal, true).catch(error => { if (!controller.signal.aborted) setError(String(error.message)); });
    return () => controller.abort();
  }, [parentId, targetId]);
  useEffect(() => {
    if (listed && !missing) writeSidePreference(`${viewKey}:selected`, selected);
  }, [selected, listed, missing, viewKey]);
  const focusedCreated = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!visible || !focusOnOpen || !targetId || selected !== targetId || focusedCreated.current === targetId) return;
    focusedCreated.current = targetId;
    const focus = document.activeElement;
    if (focus === document.body || focus === closeButton.current || focus?.matches('.subagent-toggle')) {
      pane.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
    }
  }, [visible, focusOnOpen, targetId, selected]);
  useEffect(() => {
    onSelection(selected);
    return () => onSelection(undefined);
  }, [selected, onSelection]);
  const create = async () => {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || creating) return;
    setCreating(true); setError(undefined);
    try {
      const side = await createSideChat(parentId, signal);
      if (signal.aborted) return;
      await refresh(signal);
      if (!signal.aborted) { setSelected(side.id); changeAddress(side.id); }
    } catch (error) { if (!signal.aborted) setError((error as Error).message); }
    finally { if (!signal.aborted) setCreating(false); }
  };
  const tabs = rows.filter(row => !closed.includes(row.id));
  useEffect(() => {
    const intent = focusIntent.current;
    if (!listed || !intent || location.key === intent.from || location.state?.sideTabFocusFrom !== intent.from
      || `${location.pathname}${location.search}${location.hash}` !== intent.to) return;
    focusIntent.current = undefined;
    if (!missing && selected === targetId && document.activeElement === document.body) {
      (selected ? tabButtons.current.get(selected) : newTab.current)?.focus({ preventScroll: true });
    }
  }, [listed, missing, selected, targetId, focusIntent, location]);
  const changeAddress = (next?: string, restoreFocus?: boolean) => {
    const sideTarget = new URLSearchParams(location.search).get('side');
    if (!sideTarget || next === sideTarget) return;
    const to = sessionLinkTo(parentId, cwd, undefined, next);
    focusIntent.current = restoreFocus ? { from: location.key, to } : undefined;
    navigate(to, { replace: true, state: {
      sideTabFocusFrom: focusIntent.current?.from,
      workspaceTabsFrom: workspaceTabs ? location.key : undefined,
    } });
  };
  const select = (id?: string, restoreFocus?: boolean) => { setError(undefined); setMissing(false); setSelected(id); changeAddress(id, restoreFocus); };
  const selectAfterTabRemoval = (removed: string, restoreFocus: boolean) => {
    const next = tabs.find(row => row.id !== removed)?.id;
    if (restoreFocus) (next ? tabButtons.current.get(next) : newTab.current)?.focus();
    select(next, restoreFocus);
  };
  const hostFamily = visible && coversMain && listed && !missing && rows.length > 0;
  const tabActions = <>
    {selected && <button type="button" aria-label={t('side.closeTab')} onClick={() => {
      rememberClosed([...closed, selected]); selectAfterTabRemoval(selected, true);
    }}><Icon name="close" /></button>}
    <button ref={newTab} type="button" disabled={creating} aria-label={t('side.new')} onClick={() => void create()}>
      {tabs.length ? <Icon name="plus" /> : t('side.new')}
    </button>
  </>;
  const content = <aside ref={pane} id={paneId} className="side-chat-panel" aria-label={t('side.title')}
    hidden={!visible} inert={!visible || undefined} data-mobile-keyboard={keyboardViewport.keyboardOpen}
    style={keyboardViewport.keyboardOpen ? {
      '--mobile-keyboard-height': `${keyboardViewport.viewportHeight}px`, '--mobile-keyboard-top': `${keyboardViewport.viewportOffsetTop}px`,
    } as CSSProperties : undefined}>
    <header><strong>{t('side.title')}</strong>
      {hostFamily && selected && <div className="side-family-host" ref={familyHostRef} />}
      {workspaceTabs && <div className="side-chat-tabs">{tabActions}</div>}
      <button ref={closeButton} className="side-chat-close" type="button"
      onClick={event => close(event.detail === 0 && document.activeElement === event.currentTarget)}
      aria-label={t('side.close')} title={t('side.close')}><Icon name="close" /></button></header>
    {!workspaceTabs && <div className="side-chat-tabs">
      {!!tabs.length && <div ref={tabStrip} className="side-tab-strip" role="group" aria-label={t('side.title')}>
        {tabs.map(row => <button type="button" key={row.id} aria-pressed={row.id === selected} title={row.title || t('side.title')}
          ref={button => { if (button) tabButtons.current.set(row.id, button); else tabButtons.current.delete(row.id); }}
          onClick={() => select(row.id)}>{row.title || t('side.title')}</button>)}
      </div>}
      {tabActions}
    </div>}
    {error && <p role="alert" tabIndex={0}>{error}</p>}
    {selected ? <SideConversation key={selected} id={selected} parentId={parentId} cwd={cwd} reasoningOpen={reasoningOpen}
      seed={selected === targetId && consumedSeed.current !== selected ? seed : undefined}
      consumeSeed={() => { consumedSeed.current = selected; }} anchor={selected === targetId ? targetMessageId : undefined}
      onTitle={(id, title) => setRows(rows => rows.map(row => row.id === id ? { ...row, title } : row))}
      onDelete={(id, restoreFocus) => { setRows(rows => rows.filter(row => row.id !== id)); selectAfterTabRemoval(id, restoreFocus); }} />
      : (listed || !error) && <p role="status">{t(missing ? 'side.missing' : !listed ? 'common.loading' : rows.length ? 'side.closedTabs' : 'side.empty')}</p>}
    {hostFamily && !selected && <div className="side-family-host" ref={familyHostRef} />}
  </aside>;
  if (!workspaceTabs) return content;
  return <>
    {createPortal(tabs.length ? tabs.map(row => <button key={row.id} type="button" role="tab" tabIndex={visible && row.id === selected ? 0 : -1}
      aria-controls={paneId} aria-selected={visible && row.id === selected} title={row.title || t('side.title')}
      ref={button => { if (button) tabButtons.current.set(row.id, button); else tabButtons.current.delete(row.id); }}
      onClick={event => { show?.(); select(row.id, event.detail === 0); }}>
      <Icon name="conversation" /> {row.title || t('side.title')}
    </button>) : <button type="button" role="tab" tabIndex={visible ? 0 : -1} aria-controls={paneId} aria-selected={visible} onClick={show}>
      {t('side.title')}
    </button>, workspaceTabs.side)}
    {createPortal(content, workspaceTabs.pane)}
  </>;
}

const sideDraftKey = (cwd: string, parent: string, id: string) => `aih-side-draft:${JSON.stringify([cwd, parent, id])}`;

function SideConversation({ cwd, id, parentId, seed, consumeSeed, anchor, onDelete, onTitle, reasoningOpen }: {
  cwd: string; id: string; parentId: string; seed?: string; consumeSeed: () => void; anchor?: string; reasoningOpen: boolean;
  onDelete: (id: string, restoreFocus: boolean) => void; onTitle: (id: string, title?: string) => void;
}) {
  const { t, locale } = useI18n();
  const storageKey = sideDraftKey(cwd, parentId, id);
  const [draft, setDraft] = useState(() => {
    try { return sessionStorage.getItem(storageKey)?.slice(0, 100_000) ?? seed ?? ''; }
    catch { return seed ?? ''; }
  });
  const [session, setSession] = useState<ApiSession>();
  useEffect(() => {
    if (seed !== undefined) consumeSeed();
  }, [seed, consumeSeed]);
  useEffect(() => {
    try {
      if (draft) sessionStorage.setItem(storageKey, draft);
      else sessionStorage.removeItem(storageKey);
    } catch { /* The mounted editor remains usable if tab storage is unavailable. */ }
  }, [draft, storageKey]);
  const [navigation, setNavigation] = useState<{ anchor?: string; before?: string }>();
  const [history, setHistory] = useState<{ key: string; page?: SessionMessagePage }>();
  const [run, setRun] = useState<AgentRunSnapshot>();
  const [pendingQueue, setPendingQueue] = useState<ReturnType<typeof queueCounts>>();
  const [activeTools, setActiveTools] = useState<ActiveToolSnapshot[]>([]);
  const [partial, setPartial] = useState<{ content?: string; reasoning?: string }>();
  const [pending, setPending] = useState(false), [error, setError] = useState<string>(), [offline, setOffline] = useState(false);
  const lifetime = useRef<AbortController | undefined>(undefined), end = useRef<HTMLDivElement>(null), hit = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null), latest = useRef<HTMLButtonElement>(null);
  const titles = useRef(onTitle); titles.current = onTitle;
  useEffect(() => {
    const controller = new AbortController(); lifetime.current = controller;
    const { signal } = controller;
    let connection: AbortController | undefined;
    const renew = () => connection?.abort();
    window.addEventListener('online', renew);
    const observe = async () => {
      let cursor = 0, observed: AgentRunSnapshot | undefined;
      const refresh = async (transport: AbortSignal) => {
        const result = await getAgentState(id, 80, false, transport);
        if (transport.aborted) return;
        if (!result.success || result.data?.session.id !== id || result.data.session.cwd !== cwd || result.data.session.sideChat?.parentSessionId !== parentId) {
          throw new Error(result.error || 'Side chat is unavailable.');
        }
        const state = result.data;
        cursor = state.lastSequence;
        observed = state.run?.sessionId === id && state.run.cwd === cwd ? state.run : undefined;
        setSession(state.session); titles.current(id, state.session.title);
        setRun(observed); setPartial(observed?.partialMessage); setPending(false);
        setPendingQueue(observed && running(observed) ? queueCounts(observed.steerQueue, observed.followUpQueue) : undefined);
        setActiveTools(running(observed) ? observed?.activeTools ?? (observed?.activeTool ? [observed.activeTool] : []) : []);
      };
      while (!signal.aborted) {
        connection = new AbortController();
        const transport = AbortSignal.any([signal, connection.signal]);
        try {
          await refresh(transport);
          if (transport.aborted) continue;
          for await (const frame of streamAgentEvents(id, cursor, transport)) {
            if (transport.aborted) break;
            setOffline(false);
            if (frame.type === 'connection.ready') {
              if (frame.snapshot.sessionId !== id) throw new Error('Side chat stream changed.');
              if (frame.reset || frame.snapshot.lastSequence > cursor) await refresh(transport);
              continue;
            }
            const event = frame.event;
            if (event.sessionId !== id || event.sequence <= cursor) continue;
            cursor = event.sequence;
            if (event.type === 'run.queued' || event.type === 'message.start' || event.type === 'run.completed'
              || event.type === 'run.stopped' || event.type === 'run.failed') {
              await refresh(transport); continue;
            }
            if (!observed || event.runId !== observed.id) continue;
            if (event.type === 'queue.updated' && running(observed)) {
              const queues = event.data as { steer?: unknown; followUp?: unknown } | undefined;
              setPendingQueue(queueCounts(queues?.steer, queues?.followUp));
            }
            if (event.type === 'tool.started') {
              const { id, name, parentId } = event.data as { id?: unknown; name?: unknown; parentId?: unknown };
              if (parentId === undefined && typeof id === 'string' && typeof name === 'string') {
                setActiveTools(tools => tools.some(tool => tool.id === id) || tools.length >= 4
                  ? tools : [...tools, { id, name, input: undefined, startedAt: event.timestamp }]);
              }
            }
            if (event.type === 'tool.progress' && running(observed)) {
              setActiveTools(tools => tools.map(tool => applyToolProgress(tool, event.data)!));
            }
            if (event.type === 'tool.completed' || event.type === 'tool.failed') {
              const data = event.data as { call?: { id?: unknown }; id?: unknown; parentId?: unknown };
              if (data.parentId === undefined) setActiveTools(tools => tools.filter(tool => tool.id !== (data.call?.id ?? data.id)));
            }
            if (event.type === 'retry.scheduled') {
              const retry = event.data as AgentRunSnapshot['retry'];
              if (retry && typeof retry.attempt === 'number' && typeof retry.max === 'number'
                && typeof retry.delayMs === 'number' && typeof retry.message === 'string') {
                observed = { ...observed, retry };
                setRun(observed); setPartial(undefined);
              }
            }
            if (event.type === 'message.delta' || event.type === 'reasoning.delta') {
              const content = (event.data as { content?: unknown }).content;
              const field = event.type === 'reasoning.delta' ? 'reasoning' : 'content';
              if (typeof content === 'string') setPartial(value => ({ ...value, [field]: (value?.[field] ?? '') + content }));
            }
          }
        } catch { if (!transport.aborted) setOffline(true); }
        if (!transport.aborted) await reconnectDelay(transport);
      }
    };
    void observe();
    return () => { window.removeEventListener('online', renew); controller.abort(); };
  }, [id, cwd, parentId]);
  const reading = navigation && navigation.anchor === anchor ? navigation : undefined;
  const before = reading?.before;
  const selectedAnchor = reading ? undefined : anchor;
  const around = selectedAnchor && session && !session.messages.some(message => message.id === selectedAnchor) ? selectedAnchor : undefined;
  const historyKey = before ? `before:${before}` : around ? `around:${around}` : undefined;
  useEffect(() => {
    if (!historyKey) return;
    const controller = new AbortController();
    setHistory(undefined);
    void getSessionMessages(id, { before, around, expectedCwd: cwd, expectedSideParentId: parentId, signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setHistory({ key: historyKey, page: data?.source?.id === id && data.source.cwd === cwd
        && (!around || data.messages.some(message => message.id === around)) ? data : undefined });
    });
    return () => controller.abort();
  }, [id, cwd, parentId, historyKey, before, around]);
  const frame = historyKey && historyKey === history?.key ? history : undefined;
  const messages = historyKey ? frame?.page?.messages : selectedAnchor && !session ? undefined : session?.messages;
  const nextBefore = historyKey ? frame?.page?.nextBefore : session?.messagePage?.nextBefore;
  useEffect(() => {
    if (before) log.current?.scrollTo({ top: 0 });
    else (selectedAnchor && hit.current ? hit.current : end.current)?.scrollIntoView({ block: 'nearest' });
  }, [messages, before, selectedAnchor]);
  const busy = pending || running(run);
  const { readEpoch, tailMessageId } = session?.messagePage ?? {};
  const tail = run && !busy && !historyKey && !selectedAnchor && messages?.at(-1)?.id === tailMessageId ? tailMessageId : undefined;
  const tailElementId = `side-read-tail-${id}`;
  useVisibleSessionRead({ containerRef: log, sessionId: id, cwd, messageId: tail, elementId: tailElementId,
    epoch: readEpoch, runId: run?.id, onRead: publishSideChatRead });
  const send = async () => {
    const signal = lifetime.current?.signal, text = draft.trim();
    if (!signal || signal.aborted || !text || busy || !session || offline) return;
    setPending(true); setError(undefined);
    const result = await startAgentRun({ sessionId: id, input: text }, signal);
    if (signal.aborted) return;
    if (result.success) {
      setDraft(value => value.trim() === text ? '' : value);
      if (result.data?.handled) setPending(false);
    } else { setError(result.error); setPending(false); }
  };
  const stop = async () => {
    if (!run || !running(run)) return;
    const signal = lifetime.current?.signal;
    const result = await stopAgentRun(run.id);
    if (!signal?.aborted && !result.success) setError(result.error);
  };
  const remove = async (trigger: HTMLButtonElement) => {
    if (busy || !window.confirm(t('side.confirm'))) return;
    const signal = lifetime.current?.signal;
    const result = await deleteSession(id);
    if (signal?.aborted) return;
    if (result.success) {
      try { sessionStorage.removeItem(storageKey); } catch { /* Tab storage is optional. */ }
      onDelete(id, document.activeElement === trigger);
    } else setError(result.error);
  };
  const boundary = session?.sideChat?.boundaryEntryId;
  const failure = run?.phase === 'failed' ? run.error : undefined;
  const lastReply = historyKey ? undefined : messages?.at(-1);
  const failureInTranscript = lastReply?.role === 'assistant' && lastReply.metadata?.outputError === failure;
  const divider = <p className="side-chat-boundary">{t('side.boundary')}</p>;
  return <>
    {(nextBefore || before || anchor) && <div className="side-history-controls">
      <button type="button" disabled={!nextBefore} onClick={() => {
        setNavigation({ anchor, before: nextBefore });
        latest.current?.focus();
      }}>{t('chat.loadEarlier')}</button>
      <button ref={latest} type="button" aria-disabled={!before && !selectedAnchor} onClick={() => {
        if (before || selectedAnchor) setNavigation({ anchor });
      }}>{t('chat.latestMessages')}</button>
    </div>}
    <div ref={log} className="side-chat-history" role="log" aria-label={t('side.title')}>
      {historyKey && !frame && <p role="status">{t('common.loading')}…</p>}
      {frame && !frame.page && <p role="alert">{t('chat.historyLoadFailed')}</p>}
      {messages?.map(message => {
        const output = paneToolResult(message, t);
        return <div key={message.id}>
          {message.parentMessageId === boundary && divider}
          {(message.role === 'user' || message.role === 'assistant' || message.role === 'tool') && <article data-message-role={message.role}
            id={message.id === tail ? tailElementId : undefined}
            ref={message.id === selectedAnchor ? hit : undefined} aria-current={message.id === selectedAnchor ? 'location' : undefined}>
            <strong>{message.role === 'tool' ? message.name || t('chat.role.tool') : t(`chat.role.${message.role}`)}</strong>
            {message.role === 'tool' && message.name && message.name !== 'codemode' && message.toolCallId && <ToolProgressBoundary
              terminal value={message.metadata?.toolProgress} toolCallId={message.toolCallId} toolName={message.name} />}
            <PaneReasoning message={message} open={reasoningOpen} t={t} />
            {output && <ProcessBlock {...output} />}
            <TranscriptOutput message={message} text={output ? undefined : message.content} t={t} />
            {message.role === 'assistant' && message.metadata?.stopReason === 'length' && <p role="note" className="side-reply-note">
              {replyMessages(locale).truncated}
            </p>}
            {message.role === 'assistant' && typeof message.metadata?.outputError === 'string' && <p role="note" className="side-reply-note error">
              {message.metadata.outputError}
            </p>}
            {!output && message.content && <PaneMessageCopy text={message.content} />}
          </article>}
        </div>;
      })}
      {!historyKey && session?.activeLeafId === boundary && session && divider}
      {!historyKey && partial && <div className="side-chat-partial">
        {partial.reasoning?.trim() && <details className="reasoning-block" open={reasoningOpen}>
          <summary>{t('chat.reasoning')}</summary><pre>{partial.reasoning}</pre>
        </details>}
        {partial.content && <MarkdownContent content={partial.content} transcript />}
      </div>}
      {!historyKey && !selectedAnchor && running(run) && activeTools.map(tool => <ToolProgressBoundary
        key={`${run!.id}:${tool.id}`} value={tool.progress} toolCallId={tool.id} toolName={tool.name} />)}
      <div ref={end} />
    </div>
    {error && <p role="alert" tabIndex={0}>{error}</p>}
    {offline && <p role="status">{t('side.disconnected')}</p>}
    {failure && !failureInTranscript && <p role="alert" tabIndex={0}>{failure}</p>}
    <form className="side-chat-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      <textarea aria-label={t('side.prompt')} value={draft} maxLength={100_000} onChange={event => setDraft(event.currentTarget.value)} />
      <div>
        <button type="submit" disabled={busy || !session || offline || !draft.trim()}>{t('chat.send')}</button>
        {running(run) && <button type="button" onClick={() => void stop()}>{t('side.stop')}</button>}
        <button type="button" className="side-chat-delete" aria-label={t('side.remove')} disabled={busy}
          onClick={event => void remove(event.currentTarget)}><Icon name="trash" /><span>{t('side.remove')}</span></button>
      </div>
      {busy && <span role="status" className={run?.retry || activeTools.length ? 'side-retry-status' : undefined}>{run?.retry ? t('chat.status.retrying', {
        attempt: run.retry.attempt, max: run.retry.max, message: run.retry.message,
      }) : activeTools.length ? t('chat.status.toolNamed', { tool: activeTools.map(tool => tool.name).join(', ') }) : t('side.running')}</span>}
      {running(run) && pendingQueue && <div role="status" aria-label={t('chat.queues')} className="side-queue-status">
        <span>{t('chat.steerQueue')}: {pendingQueue.steer}</span>
        <span>{t('chat.followUpQueue')}: {pendingQueue.followUp}</span>
      </div>}
    </form>
  </>;
}
