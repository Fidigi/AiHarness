// ============================================================
// Web App - Main Component
// ============================================================

import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import ChatView from './components/ChatView';
import { Icon } from './components/Icon';
import WorkspacePanelBoundary, { type FamilyTab, type TerminalPlacement, type WorkspaceTabHosts } from './components/WorkspacePanelBoundary';
import PwaStatus from './components/PwaStatus';
import CommandPaletteBoundary from './components/CommandPaletteBoundary';
import StatusCenter from './components/StatusCenter';
import { useI18n } from './hooks/useI18n';
import { getAgentRun, getWebAuthStatus, listRunningAgentRuns } from './services/api';
import { captureCanonicalRunGuard, useSessionStore } from './store/session-store';
import { readPreferences, usePreferences } from './store/preferences';
import { matchesShortcut } from './services/keyboard';
import { currentEscapeModal, keyboardComposing } from './services/escape-stack';
import { useEscapeLayer } from './hooks/useEscapeLayer';
import { InteractionViewLifetime } from './services/interaction-scope';

const CheckoutHistory = lazy(() => import('./components/CheckoutHistory'));
const LoginView = lazy(() => import('./components/LoginView'));
const SettingsView = lazy(() => import('./components/SettingsView'));
const Sidebar = lazy(() => import('./components/Sidebar'));
const TerminalPanel = lazy(() => import('./components/TerminalPanel'));
const IconControlHints = lazy(() => import('./components/IconControlHints'));
const SubagentMonitor = lazy(() => import('./components/SubagentMonitor').catch(() => ({ default: () => null })));

function App() {
  const [width, setWidth] = useState(() => window.innerWidth);
  const isNarrow = width < 960, isPhone = width <= 640;
  const isTablet = isNarrow && !isPhone;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [drawerFilesView, setDrawerFilesView] = useState<string>();
  const [drawerTab, setDrawerTab] = useState<'sessions' | 'files'>('sessions');
  const drawerMode = isPhone && sidebarOpen ? drawerTab : undefined;
  const [draftContext, setDraftContext] = useState<[string, 'project' | 'checkout']>();
  const [explorerHost, setExplorerHost] = useState<HTMLDivElement | null>(null);
  const [sidebarVisible, setSidebarVisible] = useState(() => readPreferences().sidebarVisible);
  const [files, setFilesOpen] = useState<boolean | { view: string; parked?: true }>(() => !isNarrow && readPreferences().filesOpen);
  const filesOpen = files === true;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteModal, setPaletteModal] = useState(false);
  const [settingsModal, setSettingsModal] = useState<HTMLElement | null>(null);
  const [noticeSlot, setNoticeSlot] = useState<HTMLDivElement | null>(null);
  const [terminal, setTerminal] = useState<{ workspaceId: string; placement?: TerminalPlacement }>();
  const [terminalLauncherHost, setTerminalLauncherHost] = useState<HTMLSpanElement | null>(null);
  const [workspaceTabs, setWorkspaceTabs] = useState<WorkspaceTabHosts>();
  const [familyTab, selectFamilyTab] = useState<FamilyTab>();
  const mobileFiles = useRef<HTMLButtonElement>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [basicAuthAvailable, setBasicAuthAvailable] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const hydrateWorkspace = useSessionStore(state => state.hydrateWorkspace);
  const hydrateSessions = useSessionStore(state => state.hydrateSessions);
  const hydrateProviders = useSessionStore(state => state.hydrateProviders);
  const hydrateModelCatalog = useSessionStore(state => state.hydrateModelCatalog);
  const hydrateSkillCatalog = useSessionStore(state => state.hydrateSkillCatalog);
  const activeSessionId = useSessionStore(state => state.activeSessionId);
  const workspace = useSessionStore(state => state.workspace);
  const workspaceUnavailable = useSessionStore(state => state.workspaceUnavailable);
  const missingCheckout = useSessionStore(state => state.missingCheckout);
  const filesScope = JSON.stringify([workspace?.id, workspace?.cwd, activeSessionId, location.pathname]);
  const filesView = JSON.stringify([filesScope, location.key, location.search, location.hash]);
  const previousFiles = useRef({ view: filesView, mount: filesView, scope: filesScope, entry: location.key });
  const before = previousFiles.current;
  // Only an owned side-tab replacement in this exact parent may keep the Files mount.
  const filesMount = before.view === filesView || (workspaceTabs && before.scope === filesScope
    && location.state?.workspaceTabsFrom === before.entry) ? before.mount : filesView;
  useLayoutEffect(() => {
    if (filesMount !== previousFiles.current.mount) {
      selectFamilyTab(tab => new URLSearchParams(location.search).has('side') ? 'side' : tab === 'terminal' ? tab : undefined);
    }
    previousFiles.current = { view: filesView, mount: filesMount, scope: filesScope, entry: location.key };
  }, [filesView, filesMount, filesScope, location.key, location.search]);
  const ownedFiles = typeof files === 'object' && files.view === filesView;
  const parkedFiles = ownedFiles && files.parked;
  const closingFiles = isNarrow && ownedFiles && !files.parked;
  const filesMounted = filesOpen || closingFiles;
  // The drawer can park this same explorer after returning to Sessions or chat.
  const drawerOwnsFiles = drawerFilesView === filesView;
  const filesInRail = isPhone ? drawerMode === 'files' || Boolean(drawerMode && drawerOwnsFiles) : sidebarVisible;
  const showFilesPane = filesMounted || drawerMode === 'files';
  const [extensionView, setExtensionView] = useState<string>();
  const extensionPanels = !isNarrow && extensionView === filesView;
  const terminalPlacement = terminal?.workspaceId === workspace?.id ? terminal?.placement : undefined;
  const terminalInReader = terminalPlacement === 'reader';
  const placeTerminal = (placement?: TerminalPlacement) => {
    if (!workspace) return;
    setTerminal({ workspaceId: workspace.id, placement });
    selectFamilyTab(current => placement === 'reader' ? 'terminal' : current === 'terminal' ? undefined : current);
  };
  const setRun = useSessionStore(state => state.setRun);
  const { t } = useI18n();
  const [preferences, setPreferences] = usePreferences();
  const lastChatAddress = useRef('/');
  const settingsInvoker = useRef<HTMLElement | null>(null);
  const settingsDiscard = useRef<((discard?: () => void) => true) | null>(null);
  const previousSettings = useRef(false);
  useLayoutEffect(() => {
    const settings = location.pathname.startsWith('/settings');
    if (settings && !previousSettings.current) {
      settingsInvoker.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    const leaving = previousSettings.current && !settings;
    previousSettings.current = settings;
    if (!settings) lastChatAddress.current = `${location.pathname}${location.search}${location.hash}`;
    if (!leaving) return;
    const invoker = settingsInvoker.current;
    let newer = false;
    const retire = () => { newer = true; };
    document.addEventListener('focusin', retire, true);
    const frame = requestAnimationFrame(() => {
      document.removeEventListener('focusin', retire, true);
      if (newer || document.activeElement !== document.body
        || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const coarse = window.matchMedia?.('(pointer: coarse)').matches;
      const available = invoker !== document.body && invoker?.isConnected && invoker.getClientRects().length > 0
        && !invoker.closest('[inert], [aria-hidden="true"]') && !invoker.matches(':disabled')
        && !(coarse && invoker.matches('input, textarea, [contenteditable="true"]'));
      const target = available ? invoker : document.querySelector<HTMLElement>('main.main-content');
      target?.focus({ preventScroll: true });
    });
    return () => { cancelAnimationFrame(frame); document.removeEventListener('focusin', retire, true); };
  }, [location.pathname, location.search, location.hash]);

  useEffect(() => {
    const update = () => {
      setWidth(window.innerWidth);
      if (window.innerWidth > 640) {
        // If the drawer owns a visible reader, keep it in the layout when the drawer retires.
        const reader = document.querySelector('.workspace-panel.drawer-reading');
        if (reader) {
          if (document.activeElement?.matches('.reader-back')) {
            reader.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
          }
          setFilesOpen(true);
        }
        setSidebarOpen(false);
      }
    };
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    const check = async () => {
      const result = await getWebAuthStatus();
      setBasicAuthAvailable(result.data?.basicAuthAvailable === true);
      // Keep the offline shell usable when the status endpoint itself is unreachable.
      setAuthenticated(result.success ? Boolean(result.data?.authenticated) : true);
    };
    const requireLogin = () => setAuthenticated(false);
    window.addEventListener('aih-auth-required', requireLogin);
    void check();
    return () => window.removeEventListener('aih-auth-required', requireLogin);
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    void (async () => {
      const requestedCwd = new URLSearchParams(window.location.search).get('cwd') || undefined;
      const explicitChat = Boolean(requestedCwd && (location.pathname.startsWith('/chat/') || location.pathname === '/new'));
      await hydrateWorkspace(requestedCwd, explicitChat);
      if (explicitChat && !useSessionStore.getState().workspace) return;
      await Promise.all([hydrateSessions(), hydrateProviders(), hydrateModelCatalog(), hydrateSkillCatalog()]);
    })();
  }, [authenticated, hydrateWorkspace, hydrateSessions, hydrateProviders, hydrateModelCatalog, hydrateSkillCatalog]);

  useEffect(() => {
    document.title = t('app.documentTitle');
  }, [t]);

  const draftAddress = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!workspace) return;
    let target = activeSessionId;
    if (location.pathname === '/new') {
      if (new URLSearchParams(location.search).get('cwd') !== workspace.cwd || draftAddress.current === location.key) return;
      draftAddress.current = location.key;
      target = useSessionStore.getState().createSession();
    } else if (location.pathname !== '/') return;
    if (target) navigate(`/chat/${encodeURIComponent(target)}?cwd=${encodeURIComponent(workspace.cwd)}`, { replace: true });
  }, [activeSessionId, location.pathname, location.search, location.key, navigate, workspace]);

  const runPollLifetime = useRef(new InteractionViewLifetime());
  const runPollView = runPollLifetime.current.enter(JSON.stringify([workspace?.id, workspace?.cwd, activeSessionId, location.key, location.pathname, location.search, location.hash, authenticated]));
  const runPollViewRef = useRef(runPollView);
  runPollViewRef.current = runPollView;
  useEffect(() => {
    if (!workspace || !authenticated) return;
    let disposed = false;
    let request: AbortController | undefined;
    const refreshRuns = async () => {
      request?.abort();
      request = new AbortController();
      const signal = request.signal;
      // The unversioned list is only a discovery hint. It cannot overwrite work
      // admitted/updated while this request was pending (including an empty list).
      const captured = useSessionStore.getState();
      const guardFor = (sessionId: string) => captureCanonicalRunGuard(captured, sessionId);
      const result = await listRunningAgentRuns(signal);
      if (disposed || signal.aborted || runPollViewRef.current !== runPollView || !result.success || !result.data) return;
      const running = result.data.filter(run => run.workspaceId ? run.workspaceId === workspace.id : run.cwd === workspace.cwd);
      const runningIds = new Set(running.map(run => run.id));
      for (const run of running) setRun(run.sessionId, run, guardFor(run.sessionId));
      const stale = Object.values(captured.runs).filter(run => (
        (run.workspaceId ? run.workspaceId === workspace.id : run.cwd === workspace.cwd)
        && !['completed', 'failed', 'stopped'].includes(run.phase)
        && !runningIds.has(run.id)
      ));
      await Promise.all(stale.map(async run => {
        const terminal = await getAgentRun(run.id, signal);
        if (!disposed && !signal.aborted && runPollViewRef.current === runPollView && terminal.success && terminal.data && terminal.data.id === run.id) {
          setRun(run.sessionId, terminal.data, { ...guardFor(run.sessionId), canonical: false });
        }
      }));
    };
    const onVisibility = () => { if (!document.hidden) void refreshRuns(); };
    void refreshRuns();
    const timer = window.setInterval(() => void refreshRuns(), 2_000);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [setRun, workspace?.cwd, workspace?.id, activeSessionId, location.pathname, location.search, location.hash, location.key, authenticated, runPollView]);

  useEffect(() => {
    const requestTerminal = (event: Event) => {
      if (!workspace) return;
      setSidebarOpen(false);
      const visible = terminalPlacement === 'dock' || terminalInReader && familyTab === 'terminal';
      placeTerminal(event.type === 'aih-toggle-terminal' && visible ? undefined
        : (event as CustomEvent).detail?.dock ? 'dock' : 'reader');
    };
    window.addEventListener('aih-toggle-terminal', requestTerminal);
    window.addEventListener('aih-open-terminal', requestTerminal);
    return () => {
      window.removeEventListener('aih-toggle-terminal', requestTerminal);
      window.removeEventListener('aih-open-terminal', requestTerminal);
    };
  }, [workspace?.id, terminalPlacement, familyTab]);
  useEffect(() => {
    if (!workspace) return;
    try {
      const raw = sessionStorage.getItem(`ai-harness-terminals-v1:${workspace.id}`);
      const stored = JSON.parse(raw && raw.length <= 32_768 ? raw : 'null');
      if (stored?.version === 1 && stored.open === true && Array.isArray(stored.ids)) {
        placeTerminal(stored.placement === 'dock' ? 'dock' : 'reader');
      }
    } catch { /* Optional storage. */ }
  }, [workspace?.id]);

  const toggleSidebar = () => {
    if (isPhone) setSidebarOpen(value => !value);
    else {
      setSidebarVisible(!sidebarVisible);
      setPreferences({ sidebarVisible: !sidebarVisible });
    }
  };
  const toggleFiles = () => {
    setFilesOpen(!filesOpen);
    setPreferences({ filesOpen: !filesOpen });
  };

  // Register before the bootstrap DOM is observable, not in a later passive task.
  useLayoutEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || keyboardComposing(event, document)
        || event.target instanceof Element && event.target.closest('[data-shortcut-capture]')) return;
      const binding = preferences.keybindings;
      let handled = true;
      if (matchesShortcut(event, binding.newSession)) {
        if (!settingsDiscard.current?.()) {
          const id = useSessionStore.getState().createSession();
          navigate(`/chat/${encodeURIComponent(id)}?cwd=${encodeURIComponent(workspace?.cwd ?? '')}`);
        }
      } else if (matchesShortcut(event, binding.focusPrompt)) {
        if (!currentEscapeModal(document)) window.dispatchEvent(new CustomEvent('aih-focus-prompt'));
      } else if (matchesShortcut(event, binding.toggleSidebar)) toggleSidebar();
      else if (matchesShortcut(event, binding.toggleFiles)) toggleFiles();
      else if (matchesShortcut(event, binding.toggleTerminal)) window.dispatchEvent(new CustomEvent('aih-toggle-terminal'));
      else if (matchesShortcut(event, binding.openSettings)) navigate('/settings');
      else if (matchesShortcut(event, binding.commandPalette)) setPaletteOpen(value => !value);
      else handled = false;
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('keydown', shortcuts, { capture: true });
    const showFiles = () => setFilesOpen(true);
    window.addEventListener('aih-files-toggle', toggleFiles);
    window.addEventListener('aih-show-files', showFiles);
    return () => {
      window.removeEventListener('keydown', shortcuts, { capture: true });
      window.removeEventListener('aih-files-toggle', toggleFiles);
      window.removeEventListener('aih-show-files', showFiles);
    };
  }, [filesOpen, isPhone, navigate, preferences.keybindings, setPreferences, sidebarVisible, workspace?.cwd]);

  useEffect(() => {
    setSidebarOpen(false);
    setDrawerTab('sessions');
    setDrawerFilesView(undefined);
    setPaletteOpen(false);
  }, [location.pathname]);

  const dismissTabletReader = () => {
    flushSync(() => setFilesOpen({ view: filesView, parked: true }));
    mobileFiles.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (typeof files !== 'object' || parkedFiles) return;
    const retire = () => setFilesOpen(current => current === files ? false : current);
    if (!closingFiles || document.hidden) { retire(); return; }
    // Let the browser publish focus in a frame before removing its old AX subtree.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(retire); });
    document.addEventListener('visibilitychange', retire);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', retire); };
  }, [files, closingFiles, parkedFiles]);

  useEscapeLayer(true, 'navigation', () => {
    // The real modal owns Escape once loaded; pending imports still cancel here.
    if (paletteOpen) setPaletteOpen(false);
    else if (sidebarOpen) setSidebarOpen(false);
    else if (terminalInReader && familyTab === 'terminal' && document.activeElement?.closest('.reader-surface')) {
      if (document.activeElement.closest('.terminal-surface')) return false;
      flushSync(() => placeTerminal());
      terminalLauncherHost?.querySelector('button')?.focus();
    }
    else if (closingFiles) return true;
    else if (filesOpen && isNarrow) {
      const owner = document.activeElement?.closest('.workspace-panel, .workspace-panel-loading');
      if (owner) {
        // Reflect collapse and return focus now; retire only this mounted reader after paint.
        flushSync(() => setFilesOpen(owner.matches('.workspace-panel') ? { view: filesView } : false));
        mobileFiles.current?.focus();
      } else setFilesOpen(false);
    }
    else if (location.pathname.startsWith('/settings')) navigate(lastChatAddress.current);
    else return false;
    return true;
  });

  if (authenticated === null) return <div className="app-loading" role="status">{t('common.loading')}…</div>;
  if (!authenticated) return <Suspense fallback={<div className="app-loading" role="status">{t('common.loading')}…</div>}>
    <LoginView basicAuthAvailable={basicAuthAvailable} onLogin={() => setAuthenticated(true)} />
  </Suspense>;

  const chooseDraftContext = (kind: 'project' | 'checkout') => {
    setDraftContext([location.key, kind]);
    if (isPhone) { setDrawerTab('sessions'); setSidebarOpen(true); }
    else setSidebarVisible(true);
  };
  const terminalControl = !workspace ? null : terminal?.workspaceId === workspace.id
    ? <span ref={setTerminalLauncherHost} style={{ display: 'contents' }} />
    : <button type="button" className="terminal-launcher" onClick={() => window.dispatchEvent(new Event('aih-open-terminal'))}
      aria-label={t('terminal.open')}><Icon name="terminal" /></button>;

  const navigationControl = <button type="button" className="mobile-menu" onClick={toggleSidebar}
    aria-expanded={isPhone ? sidebarOpen : sidebarVisible} aria-label={t('sidebar.toggle')}><Icon name="menu" /></button>;
  const filesControl = <button type="button" ref={mobileFiles} className="mobile-files" onClick={toggleFiles}
    aria-expanded={filesOpen} aria-label={t('files.explorer')}><Icon name="folder" /></button>;
  const unavailable = workspaceUnavailable && !workspace;
  const chat = <ChatView navigationControl={!isPhone && navigationControl} filesControl={filesControl}
    terminalControl={terminalControl} chooseDraftContext={chooseDraftContext} noticeSlot={setNoticeSlot}
    workspaceTabs={(filesMounted || extensionPanels || terminalInReader) && filesMount === before.mount ? workspaceTabs : undefined}
    familyTab={familyTab} selectFamilyTab={selectFamilyTab}
    extensionScope={isNarrow ? undefined : filesView} setExtensionView={setExtensionView} />;
  return (
    <div className={`app ${sidebarVisible ? '' : 'sidebar-hidden'}`} inert={!!settingsModal || undefined}>
      {isPhone && !location.pathname.startsWith('/settings') && navigationControl}
      {sidebarOpen && <button className="mobile-backdrop" aria-label={t('common.close')} onClick={() => setSidebarOpen(false)} />}
      {(isPhone || sidebarVisible) && <Suspense fallback={<p className={`sidebar ${sidebarOpen ? 'open' : ''}`} role="status">{t('common.loading')}…</p>}>
        <Sidebar isOpen={sidebarOpen} modal={isPhone && sidebarOpen}
          draftContext={draftContext?.[0] === location.key ? draftContext[1] : undefined}
          consumeDraftContext={setDraftContext}
          inactive={isPhone && !sidebarOpen} onRequestClose={() => setSidebarOpen(false)} explorerHostRef={setExplorerHost}
          drawerMode={drawerMode} onDrawerTab={tab => {
            setDrawerTab(tab);
            if (tab === 'files') setDrawerFilesView(filesView);
          }} />
      </Suspense>}
      <main className="main-content" tabIndex={-1}>
        {(location.pathname === '/new' || unavailable && location.pathname.startsWith('/chat/'))
          && <header className="chat-toolbar">{!isPhone && navigationControl}{filesControl}</header>}
        <Routes>
          <Route path="/" element={chat} />
          <Route path="/new" element={<p role="status">{t(workspaceUnavailable || !new URLSearchParams(location.search).get('cwd') ||
            (workspace && new URLSearchParams(location.search).get('cwd') !== workspace.cwd) ? 'chat.sessionUnavailable' : 'common.loading')}</p>} />
          <Route path="/chat/:id" element={unavailable
            ? missingCheckout && missingCheckout === new URLSearchParams(location.search).get('cwd')
              ? <Suspense fallback={<p role="status">{t('common.loading')}…</p>}><CheckoutHistory key={JSON.stringify([location.key, location.hash])} cwd={missingCheckout} /></Suspense>
              : <p role="alert">{t('chat.sessionUnavailable')}</p>
            : chat} />
          <Route path="/settings" element={<Suspense fallback={
            <div className="app-loading" role="status">{t('common.loading')}…</div>
          }><SettingsView leaveRef={settingsDiscard} onClose={() => navigate(lastChatAddress.current)} onEscape={close => paletteOpen ? setPaletteOpen(false) : close()} onModalChange={setSettingsModal} suspended={paletteModal} /></Suspense>} />
        </Routes>
      </main>
      {/* Keep intent capture live; mount the interactive pane only in its final destination. */}
      {!location.pathname.startsWith('/settings') && workspace && (showFilesPane || drawerOwnsFiles || extensionPanels || parkedFiles || terminalInReader) && <WorkspacePanelBoundary key={filesMount}
        isOpen={showFilesPane || extensionPanels || terminalInReader} terminalInReader={terminalInReader} drawerMode={drawerMode} placementReady={!showFilesPane || !filesInRail || explorerHost !== null}
        explorerHost={filesInRail ? explorerHost : null} tabsRef={setWorkspaceTabs} familyTab={familyTab} selectFamilyTab={selectFamilyTab}
        showExplorer={showFilesPane || Boolean(drawerMode && drawerOwnsFiles) || Boolean(parkedFiles && isTablet && filesInRail)}
        onDismissOverlay={isTablet && filesOpen && terminalPlacement !== 'dock' ? dismissTabletReader : undefined}
        onResumeOverlay={parkedFiles && isTablet ? () => setFilesOpen(true) : undefined}
        extensionPanels={extensionPanels} onRequestClose={() => {
          if (drawerMode === 'files') {
            explorerHost?.closest('.sidebar')?.querySelector<HTMLButtonElement>('.sidebar-views button')?.focus();
            setDrawerTab('sessions');
          } else { setFilesOpen(false); setPreferences({ filesOpen: false }); if (terminalInReader) placeTerminal(); }
        }} />}
      {!location.pathname.startsWith('/settings') && workspace && terminal?.workspaceId === workspace.id
        && <Suspense fallback={null}><TerminalPanel key={workspace.id} placement={terminalPlacement} place={placeTerminal}
          launcherHost={terminalLauncherHost} workspaceTabs={workspaceTabs} selected={familyTab === 'terminal'}
          hideFocusTarget={isNarrow && filesMounted ? mobileFiles : undefined} /></Suspense>}
      {paletteOpen && <CommandPaletteBoundary onClose={() => setPaletteOpen(false)} onModalChange={setPaletteModal}
        leaveRef={settingsDiscard} />}
      <StatusCenter container={settingsModal ?? noticeSlot} />
      <PwaStatus />
      <Suspense fallback={null}><SubagentMonitor /><IconControlHints /></Suspense>
    </div>
  );
}

export default App;
