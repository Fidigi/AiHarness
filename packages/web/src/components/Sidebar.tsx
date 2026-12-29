import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type Ref } from 'react';
import type { GitWorktree, SidebarChange, WorkspaceDescriptor } from '@ai-harness/core';
import { useSidebarOrganisation } from '../hooks/useSidebarOrganisation';
import { organisedSessions, organisationMessages, sidebarFamilyId } from './sidebar-organisation';
import SidebarProjects from './SidebarProjects';
import '../workspace-picker.css';
import './modal-backdrop.css';
import '../sidebar.css';
import type { SessionSearchResult } from '../services/api';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  autoNameSession,
  browseWorkspace,
  createWorkspaceDirectory,
  createWorktree,
  listWorktrees,
  removeWorktree,
  searchSessions,
  setWorkspaceTrust,
  updateSession,
  validateWorkspace,
} from '../services/api';
import { useI18n } from '../hooks/useI18n';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { sidebarReadCovers, useSessionStore } from '../store/session-store';
import { Icon, IconGlyph } from './Icon';
import { railGlyphs } from './rail-glyphs';
import { linkedDirectoryMessages } from './linked-directory-messages';
import { workspaceFeedback } from './workspace-feedback';
import LinkedDirectoryBoundary from './LinkedDirectoryBoundary';
import { isPlainLinkActivation, projectLinkTo, SessionLink, sessionLinkTo, type SessionContextMenuHook } from './session-links';
import { sessionLinkMessages } from './session-link-messages';
import { followCheckoutLink } from './checkout-navigation';
import { deleteSession } from '../services/session-deletion';
import { getFileManagerAvailability, openWorkspaceInFileManager } from '../services/workspace-file-manager';

import SessionRowCopyMenu from './SessionRowCopyMenu';
import SessionRowStatus from './SessionRowStatus';
import ProjectLibrary, { type LibraryView } from './ProjectLibrary';
import WorktreeForm from './WorktreeForm';
import { SidebarSeparator, useSidebarSize } from './SidebarSizeControls';

interface SidebarProps {
  isOpen: boolean;
  modal?: boolean;
  inactive?: boolean;
  draftContext?: 'project' | 'checkout';
  consumeDraftContext?: (value: undefined) => void;
  onRequestClose?: () => void;
  explorerHostRef?: Ref<HTMLDivElement>;
  drawerMode?: 'sessions' | 'files';
  initialFiles?: boolean;
  onDrawerTab?: (tab: 'sessions' | 'files') => void;
  /** Host presentation hook only; default native context menus remain intact. */
  onSessionContextMenu?: SessionContextMenuHook;
}

function relativeDate(value: Date, locale: string, compact = false): string {
  const seconds = Math.round((value.getTime() - Date.now()) / 1_000);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: compact ? 'narrow' : 'long' });
  if (Math.abs(seconds) < 60) return formatter.format(compact ? 0 : seconds, 'second');
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return formatter.format(hours, 'hour');
  return formatter.format(Math.round(hours / 24), 'day');
}

function highlightExcerpt(result: SessionSearchResult, query: string) {
  const excerpt = result.excerpt || '';
  const start = result.matchStart ?? excerpt.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (start < 0) return excerpt;
  const length = result.matchLength ?? query.length;
  return <>{excerpt.slice(0, start)}<mark>{excerpt.slice(start, start + length)}</mark>{excerpt.slice(start + length)}</>;
}

function sessionIdFromPathname(pathname: string): string | undefined {
  const encoded = /^\/chat\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (!encoded) return undefined;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

function operationTrusted(workspace: WorkspaceDescriptor): boolean {
  return workspace.operationTrusted ?? workspace.trusted;
}

const unreadStorage = 'ai-harness-sidebar-unread-v1';
function loadUnreadMarks(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(unreadStorage) ?? '[]');
    return Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string').slice(-500) : [];
  } catch { return []; }
}
const unreadKey = (cwd: string | undefined, id: string | null | undefined) => JSON.stringify([cwd, id]);

function Sidebar({ isOpen, modal = false, inactive = false, draftContext, consumeDraftContext, onRequestClose, onSessionContextMenu, explorerHostRef,
  drawerMode, onDrawerTab, initialFiles }: SidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const linkedDirectoryNavigation = JSON.stringify([location.key, location.pathname, location.search, location.hash]);
  const sessions = useSessionStore(state => state.sessions);
  const workspace = useSessionStore(state => state.workspace);
  const workspaceUnavailable = useSessionStore(state => state.workspaceUnavailable);
  const recentWorkspaces = useSessionStore(state => state.recentWorkspaces);
  const runs = useSessionStore(state => state.runs);
  const providers = useSessionStore(state => state.providers);
  const createSession = useSessionStore(state => state.createSession);
  const hydrateSessions = useSessionStore(state => state.hydrateSessions);
  const setWorkspace = useSessionStore(state => state.setWorkspace);
  const removeSession = useSessionStore(state => state.removeSession);
  const renameLocal = useSessionStore(state => state.renameSession);
  const activeSessionId = useSessionStore(state => state.activeSessionId);
  const { t, locale } = useI18n();
  const fr = locale.startsWith('fr');
  const [navigationMode, setNavigationMode] = useState<'stacked' | 'sessions' | 'files'>(initialFiles ? 'files' : 'stacked');
  const mode = drawerMode ?? (inactive ? 'stacked' : navigationMode);
  const selectView = (tab: 'sessions' | 'files') => {
    if (drawerMode) onDrawerTab?.(tab);
    else {
      if (tab === 'files') window.dispatchEvent(new Event('aih-show-files'));
      setNavigationMode(tab);
    }
  };
  const feedback = workspaceFeedback(locale);
  const linkMessages = sessionLinkMessages(locale);
  const actionsLabel = locale.startsWith('fr') ? 'Actions de l’espace de travail' : 'Workspace actions';
  const [utilities, setUtilities] = useState(false);
  const utilityTrigger = useRef<HTMLButtonElement>(null);
  const closeUtilities = () => { setUtilities(false); utilityTrigger.current?.focus(); };
  useEscapeLayer(utilities && !inactive, 'menu', closeUtilities, utilityTrigger);
  useEffect(() => { setUtilities(false); }, [workspace?.cwd, linkedDirectoryNavigation, inactive]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [linkedDirectoryRequest, setLinkedDirectoryRequest] = useState<{ cwd: string; navigation: string }>();
  const linkedDirectoryOpen = Boolean(linkedDirectoryRequest && workspace?.cwd === linkedDirectoryRequest.cwd
    && linkedDirectoryNavigation === linkedDirectoryRequest.navigation && (isOpen || !modal) && !inactive);
  useEffect(() => { setLinkedDirectoryRequest(undefined); }, [workspace?.cwd, linkedDirectoryNavigation, isOpen, inactive]);
  const [pathInput, setPathInput] = useState('');
  const [directories, setDirectories] = useState<Array<{ name: string; path: string }>>([]);
  const [parent, setParent] = useState<string>();
  const [browseTruncated, setBrowseTruncated] = useState(false);
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderCreating, setFolderCreating] = useState(false);
  const [folderError, setFolderError] = useState('');
  const [fileManagerAvailable, setFileManagerAvailable] = useState(false);
  const [fileManagerOpening, setFileManagerOpening] = useState(false);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<string>();
  const [renameValue, setRenameValue] = useState('');
  const [autoNaming, setAutoNaming] = useState<string>();
  const [worktrees, setWorktrees] = useState<GitWorktree[]>([]);
  const [worktreeOpen, setWorktreeOpen] = useState(false);
  const [pendingWorkspace, setPendingWorkspace] = useState<WorkspaceDescriptor>();
  const [trustBusy, setTrustBusy] = useState(false);
  const trustRequest = useRef<WorkspaceDescriptor | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchPanel = useRef<HTMLDivElement>(null);
  const sessionPane = useRef<HTMLDivElement>(null);
  const listScroll = useRef<{ entry: string; top: number } | undefined>(undefined);
  useLayoutEffect(() => {
    if (searchOpen) searchPanel.current?.querySelector('input')?.focus();
    else if (sessionPane.current && listScroll.current?.entry === location.key) {
      sessionPane.current.scrollTop = listScroll.current.top;
      listScroll.current = undefined;
    }
  }, [searchOpen]);
  useEscapeLayer(searchOpen && searchFocused && !inactive && mode !== 'files', 'menu', () => setSearch(''), searchPanel);
  const [scope, setScope] = useState<'project' | 'all'>('all');
  const searching = searchOpen && search.trim().length >= 2;
  const searchScope = workspace ? scope : 'all';
  const dirty = useSessionStore(s => Object.values(s.drafts).some(Boolean) || Object.values(s.attachments).some(items => items.length > 0));
  const [searchResults, setSearchResults] = useState<SessionSearchResult[]>([]);
  const [searchStatus, setSearchStatus] = useState<'idle' | 'loading' | 'failed' | 'truncated'>('idle');
  const searchHint = locale.startsWith('fr') ? 'Séparez les termes par des espaces ; utilisez des guillemets pour une expression exacte.'
    : 'Separate terms with spaces; use double quotes for an exact phrase.';
  const sidebarRef = useRef<HTMLElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const [railWidth, saveRailWidth] = useSidebarSize('ai-harness-sidebar-width');
  const [filesHeight, saveFilesHeight] = useSidebarSize('ai-harness-sidebar-files-height');
  const [railMax, setRailMax] = useState(480);
  const [columnHeight, setColumnHeight] = useState(0);
  const width = Math.max(180, Math.min(railWidth ?? 260, railMax));
  // Protect an entire coarse file row under the two-line toolbar on short rails.
  const sessionsReserve = Math.min(120, Math.max(56, columnHeight - 180));
  const filesMax = Math.max(44, columnHeight - sessionsReserve);
  const filesMin = Math.min(220, filesMax);
  const height = Math.max(filesMin, Math.min(filesHeight ?? Math.round(columnHeight * .45), filesMax));
  useLayoutEffect(() => {
    const app = sidebarRef.current?.parentElement;
    if (!app || !column.current) return;
    const resize = () => {
      const split = app.querySelector(':scope > .workspace-panel.viewer-open:not(.viewer-expanded)') && window.innerWidth >= 960;
      setRailMax(Math.max(180, Math.min(480, window.innerWidth - (split ? 720 : 360))));
      setColumnHeight(column.current?.clientHeight ?? 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(column.current);
    const main = app.querySelector('main.main-content');
    if (main) observer.observe(main);
    resize();
    window.addEventListener('resize', resize);
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); };
  }, []);
  useLayoutEffect(() => {
    const app = sidebarRef.current?.parentElement;
    app?.style.setProperty('--sidebar-width', `${width}px`);
    return () => { app?.style.removeProperty('--sidebar-width'); };
  }, [width]);
  const checkoutSelect = useRef<HTMLSelectElement>(null);
  const worktreeToggle = useRef<HTMLButtonElement>(null);
  const trustDialogRef = useRef<HTMLElement>(null);
  const workspaceButtonRef = useRef<HTMLButtonElement>(null);
  const pickerDialogRef = useRef<HTMLElement>(null);
  const createFolderDialogRef = useRef<HTMLElement>(null);
  const browseSequence = useRef(0);
  const pickerFromDraft = useRef(false);
  const closePicker = () => {
    ++browseSequence.current;
    setPickerOpen(false);
    if (pickerFromDraft.current) onRequestClose?.();
  };
  const autoNameAbortRef = useRef<AbortController | undefined>(undefined);

  const query = useMemo(() => workspace ? `?cwd=${encodeURIComponent(workspace.cwd)}` : '', [workspace]);
  const settingsOpener = useRef<HTMLButtonElement>(null);
  const openSettings = (opener: HTMLButtonElement, section?: string) => {
    // The Settings home uses the app's normal modal focus return; direct shortcuts own theirs.
    settingsOpener.current = section ? opener : null;
    navigate(`/settings${query}${section ? `#${section}` : ''}`, { state: section ? undefined : 'home' });
  };
  useLayoutEffect(() => {
    if (location.pathname.startsWith('/settings') || !settingsOpener.current) return;
    const opener = settingsOpener.current;
    settingsOpener.current = null;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== document.body && !document.activeElement?.matches('.input-container textarea, main.main-content')) return;
      const target = opener.isConnected && !opener.closest('[inert], [hidden]') && opener.getClientRects().length
        ? opener : document.querySelector<HTMLElement>('.mobile-menu');
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);
  const selectedSessionId = sessionIdFromPathname(location.pathname) ?? activeSessionId;
  const [unreadMarks, setUnreadMarks] = useState(loadUnreadMarks);
  const markUnread = (key: string, marked: boolean) => {
    const marks = loadUnreadMarks().filter(item => item !== key);
    if (marked) marks.push(key);
    const next = marks.slice(-500);
    setUnreadMarks(next);
    try { localStorage.setItem(unreadStorage, JSON.stringify(next)); } catch { /* Optional storage. */ }
  };
  useEffect(() => {
    const key = unreadKey(workspace?.cwd, selectedSessionId);
    if (loadUnreadMarks().includes(key)) markUnread(key, false);
  }, [workspace?.cwd, selectedSessionId]);
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (!event.key || event.key === unreadStorage) setUnreadMarks(loadUnreadMarks()); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const organisation = useSidebarOrganisation(!inactive && (!modal || isOpen));
  const reads = useMemo(() => new Map(organisation.state?.reads?.map(receipt => [receipt.sessionId, receipt])), [organisation.state?.reads]);
  useEffect(() => { if (reads.size) useSessionStore.getState().acceptSidebarReads(reads); }, [reads, sessions]);
  const organisationCopy = organisationMessages(locale);
  const organisationPanel = useRef<HTMLDetailsElement>(null);
  const openOrganisation = (projects = false) => {
    const panel = organisationPanel.current;
    if (!panel) return;
    panel.open = true;
    const detail = projects ? panel.querySelector<HTMLDetailsElement>('.sidebar-projects') : panel;
    if (detail) { detail.open = true; detail.querySelector('summary')?.focus(); }
  };
  const [manageFamilies, setManageFamilies] = useState(false);
  const [libraryView, setLibraryView] = useState<LibraryView>('project');
  const [archiveProject, setArchiveProject] = useState<string>();
  const chooseLibraryView = (view: LibraryView, project?: string) => {
    setLibraryView(view); setArchiveProject(project); setSelectedFamilies([]); setRenaming(undefined);
  };
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [selectedFamilies, setSelectedFamilies] = useState<string[]>([]);
  useEffect(() => { setSelectedFamilies([]); }, [workspace?.cwd, organisation.state?.revision]);
  const singleFamily = selectedFamilies.length === 1 && (sessions.find(row => row.id === selectedFamilies[0])
    ?? sessions.find(row => sidebarFamilyId(row) === selectedFamilies[0]));
  const runningLocal = useMemo(() => new Set(Object.keys(runs).filter(id => !['completed','failed','stopped'].includes(runs[id]!.phase))), [runs]);
  const protectedFamilies = new Set(sessions.filter(session => runningLocal.has(session.id) || session.attention).map(sidebarFamilyId));
  const selectedRunning = selectedFamilies.some(id => protectedFamilies.has(id));
  // The grouped library filters visible rows; keep its local archive inventory too.
  const localRows = organisedSessions(sessions, runs, organisation.state, !!workspace || libraryView === 'archive', selectedSessionId ?? undefined);
  const familyState = new Map(organisation.state?.families.map(item => [item.id, item]));
  const canOrganise = organisation.state && !organisation.error && !organisation.busy;
  const changeRow = (id: string, change: SidebarChange) => {
    const row = () => sidebarRef.current?.querySelector(`li[data-sidebar-session="${CSS.escape(id)}"]`);
    const current = row();
    const next = current?.nextElementSibling ?? current?.previousElementSibling;
    void organisation.mutate(change).then(() => requestAnimationFrame(() => {
      if (document.activeElement !== document.body || sidebarRef.current?.closest('[inert], [hidden]')) return;
      const target = row()?.querySelector<HTMLElement>('.session-row-copy > button')
        ?? (next?.isConnected ? next.querySelector<HTMLElement>('.session-main') : null)
        ?? sidebarRef.current?.querySelector<HTMLElement>('.sidebar-nav .session-main, .sidebar-organisation > summary');
      if (target?.getClientRects().length && !target.closest('[inert], [hidden]')) target.focus({ preventScroll: true });
    }));
  };
  const projects = [...new Set([
    ...(organisation.state?.projects.map(item => item.cwd) ?? []),
    ...(workspace ? [workspace.cwd] : []), ...recentWorkspaces.map(item => item.cwd),
  ])].slice(0, 256).map(cwd => ({ cwd, name: organisation.state?.projects.find(item => item.cwd === cwd)?.name
    ?? [workspace, ...recentWorkspaces].find(item => item?.cwd === cwd)?.name ?? cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd }));
  useEscapeLayer(Boolean(renaming), 'menu', () => { setRenaming(undefined); }, sidebarRef);
  useFocusTrap(modal && !pendingWorkspace && !pickerOpen && !linkedDirectoryOpen, sidebarRef, () => onRequestClose?.());
  useFocusTrap(Boolean(pendingWorkspace), trustDialogRef, dismissTrust, workspaceButtonRef);
  useFocusTrap(pickerOpen && !createFolderOpen && !linkedDirectoryOpen, pickerDialogRef, closePicker);
  useFocusTrap(createFolderOpen, createFolderDialogRef, () => setCreateFolderOpen(false));

  useEffect(() => {
    autoNameAbortRef.current?.abort();
    autoNameAbortRef.current = undefined;
    setAutoNaming(undefined);
    return () => autoNameAbortRef.current?.abort();
  }, [workspace?.id]);

  useEffect(() => {
    const controller = new AbortController();
    void getFileManagerAvailability(controller.signal).then(result => {
      if (!controller.signal.aborted) setFileManagerAvailable(Boolean(result.success && result.data?.available));
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!searchOpen || mode === 'files') return;
    if (search.trim().length < 2) {
      setSearchResults([]);
      setSearchStatus('idle');
      return;
    }
    setSearchResults([]);
    setSearchStatus('loading');
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchSessions(search.trim(), workspace?.cwd, controller.signal, searchScope).then(result => {
        if (controller.signal.aborted) return;
        setSearchResults(result.success && result.data ? result.data.results : []);
        setSearchStatus(!result.success || !result.data ? 'failed' : result.data.truncated ? 'truncated' : 'idle');
      });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [search, searchOpen, mode, workspace?.cwd, searchScope]);

  useEffect(() => {
    if (!workspace?.git || !operationTrusted(workspace)) {
      setWorktrees([]);
      return;
    }
    setWorktrees([]);
    const controller = new AbortController();
    void listWorktrees(workspace.cwd, controller.signal).then(result => {
      if (!controller.signal.aborted && result.success && result.data) setWorktrees(result.data);
    });
    return () => controller.abort();
  }, [workspace]);

  const handleCreate = () => {
    createSession();
    const id = useSessionStore.getState().activeSessionId;
    if (id) navigate(`/chat/${encodeURIComponent(id)}${query}`);
  };

  const insertQuote = (id: string, cwd?: string) => {
    window.dispatchEvent(new CustomEvent('aih-focus-prompt', { detail: { id, cwd } }));
    onRequestClose?.();
  };
  const closeOnPlainLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (isPlainLinkActivation(event)) onRequestClose?.();
  };

  const browse = async (target?: string) => {
    const sequence = ++browseSequence.current;
    setError('');
    const result = await browseWorkspace(target || pathInput || workspace?.cwd);
    if (sequence !== browseSequence.current) return;
    if (!result.success || !result.data) {
      setError(result.error || t('workspace.invalid'));
      return;
    }
    setPathInput(result.data.cwd);
    setParent(result.data.parent);
    setBrowseTruncated(Boolean(result.data.truncated));
    setDirectories(result.data.entries.filter(entry => entry.isDirectory).map(entry => ({
      name: entry.name,
      path: entry.path,
    })));
  };

  const openPicker = (fromDraft = false) => {
    pickerFromDraft.current = fromDraft;
    setPathInput(workspace?.cwd ?? '');
    setPickerOpen(true);
    void browse(workspace?.cwd);
  };
  useEffect(() => {
    if (inactive || !draftContext) return;
    if (draftContext === 'checkout' && mode !== 'files') { selectView('files'); return; }
    if (draftContext === 'project') openPicker(true);
    else checkoutSelect.current?.focus();
    consumeDraftContext?.(undefined);
  }, [inactive, mode, draftContext, consumeDraftContext]);

  const pendingHandoff = useRef<{ target: WorkspaceDescriptor; address: string; draftId?: string } | undefined>(undefined);
  const activateWorkspace = async (selected: WorkspaceDescriptor, moveDraftId?: string) => {
    await setWorkspace(selected, moveDraftId);
    if (useSessionStore.getState().workspace?.id !== selected.id) return;
    setPickerOpen(false);
    setPendingWorkspace(undefined);
    navigate(`/?cwd=${encodeURIComponent(selected.cwd)}`);
  };

  const chooseWorkspace = async () => {
    setError('');
    const result = await validateWorkspace(pathInput);
    if (!result.success || !result.data) {
      setError(result.error || t('workspace.invalid'));
      return;
    }
    if (!operationTrusted(result.data)) {
      setPickerOpen(false);
      setPendingWorkspace(result.data);
      return;
    }
    await activateWorkspace(result.data);
  };

  function dismissTrust() {
    if (trustRequest.current) return;
    pendingHandoff.current = undefined;
    setError('');
    setPendingWorkspace(undefined);
  }
  useEffect(() => () => { trustRequest.current = undefined; }, []);
  const trustPendingWorkspace = async () => {
    if (!pendingWorkspace || trustRequest.current) return;
    trustRequest.current = pendingWorkspace;
    const address = window.location.href;
    const current = () => trustRequest.current === pendingWorkspace && window.location.href === address;
    setTrustBusy(true);
    setError('');
    try {
      const trust = await setWorkspaceTrust(pendingWorkspace.cwd, true);
      if (!current()) return;
      if (!trust.success || !(trust.data?.operationTrusted ?? trust.data?.trusted)) {
        setError(trust.error || t('workspace.trustFailed'));
        return;
      }
      // A fresh descriptor supplies Git metadata that was withheld before consent.
      const refreshed = await validateWorkspace(pendingWorkspace.cwd);
      if (!current()) return;
      if (!refreshed.success || !refreshed.data || !operationTrusted(refreshed.data)) {
        setError(refreshed.error || t('workspace.trustFailed'));
        return;
      }
      const handoff = pendingHandoff.current;
      await activateWorkspace(refreshed.data, handoff?.target === pendingWorkspace
        && handoff.address === address ? handoff.draftId : undefined);
    } finally {
      if (trustRequest.current === pendingWorkspace) {
        trustRequest.current = undefined;
        setTrustBusy(false);
        if (window.location.href !== address) dismissTrust();
      }
    }
  };

  const checkoutRequest = useRef(0);
  const [checkoutError, setCheckoutError] = useState('');
  useEffect(() => { setCheckoutError(''); return () => { ++checkoutRequest.current; }; }, [workspace?.id, linkedDirectoryNavigation, inactive]);
  const ownCheckoutRequest = () => {
    setCheckoutError('');
    const request = ++checkoutRequest.current, address = window.location.href;
    return () => request === checkoutRequest.current && address === window.location.href && useSessionStore.getState().workspace?.id === workspace?.id;
  };
  const selectCheckout = async (resolve: () => ReturnType<typeof validateWorkspace>, failure: string) => {
    const current = ownCheckoutRequest(), address = window.location.href, draftId = sessionIdFromPathname(location.pathname);
    const result = await resolve();
    if (!current()) return;
    if (!result.success || !result.data) {
      setCheckoutError(result.error || failure);
      return;
    }
    setWorktreeOpen(false);
    if (!operationTrusted(result.data)) {
      pendingHandoff.current = { target: result.data, address, draftId };
      setPendingWorkspace(result.data);
      return;
    }
    await activateWorkspace(result.data, draftId);
  };

  const switchWorktree = (cwd: string) => selectCheckout(() => validateWorkspace(cwd), t('workspace.invalid'));
  const closeWorktree = () => {
    ++checkoutRequest.current;
    setCheckoutError('');
    setWorktreeOpen(false);
    worktreeToggle.current?.focus();
  };

  const removeTree = async (tree: GitWorktree) => {
    if (!workspace || !window.confirm(t('workspace.worktreeDeleteConfirmation', { path: tree.path }))) return;
    const current = ownCheckoutRequest();
    let result = await removeWorktree(workspace.cwd, tree.path);
    if (!current()) return;
    if (!result.success && result.code === 'force-required') {
      if (!window.confirm(t('workspace.worktreeForceConfirmation', { path: tree.path }))) return;
      result = await removeWorktree(workspace.cwd, tree.path, true);
      if (!current()) return;
    }
    if (!result.success) setCheckoutError(result.code === 'locked-worktree'
      ? (locale.startsWith('fr') ? 'Ce worktree est verrouillé.' : 'The worktree is locked.') : result.code === 'worktree-occupied'
        ? (locale.startsWith('fr') ? 'Arrêtez le travail actif dans ce répertoire avant de le retirer.' : 'Stop the active work in this checkout before removing it.')
        : result.error || t('workspace.worktreeDeleteFailed'));
    else setWorktrees(items => items.filter(item => item.path !== tree.path));
  };

  const createFolder = async () => {
    const name = folderName.trim();
    if (!name || folderCreating) return;
    setFolderCreating(true);
    setFolderError('');
    const result = await createWorkspaceDirectory(pathInput, name);
    setFolderCreating(false);
    if (!result.success || !result.data) {
      setFolderError(t('workspace.folderCreateFailed'));
      return;
    }
    setCreateFolderOpen(false);
    setFolderName('');
    await browse(result.data.path);
  };

  const openFileManager = async (cwd = workspace?.cwd) => {
    if (!cwd || fileManagerOpening) return;
    setFileManagerOpening(true);
    setError('');
    const result = await openWorkspaceInFileManager(cwd);
    setFileManagerOpening(false);
    if (!result.success) setError(t('workspace.fileManagerFailed'));
  };

  const commitRename = async (id: string, expectedCwd?: string) => {
    const title = renameValue.trim();
    if (!title) return;
    if (id.startsWith('draft:')) {
      renameLocal(id, title);
      setRenaming(undefined);
      return;
    }
    const result = await updateSession(id, { title, expectedCwd });
    if (result.success) {
      if (expectedCwd) setLibraryRefresh(value => value + 1);
      else renameLocal(id, title);
      setRenaming(current => current === id ? undefined : current);
    } else setError(result.error || t('session.renameFailed'));
  };
  const renameForm = (id: string, cwd?: string) => renaming === id && <form className="session-rename" onSubmit={event => {
    event.preventDefault(); void commitRename(id, cwd);
  }}>
    <input autoFocus value={renameValue} aria-label={t('session.rename')} onChange={event => setRenameValue(event.target.value)} />
    <button type="submit" aria-label={t('common.save')}><Icon name="check" /></button>
  </form>;

  const generateTitle = async (id: string) => {
    if (autoNaming) return;
    setError('');
    setAutoNaming(id);
    autoNameAbortRef.current?.abort();
    const controller = new AbortController();
    autoNameAbortRef.current = controller;
    const active = providers.active;
    const result = await autoNameSession(id, active, providers.available[active]?.model, controller.signal);
    if (controller.signal.aborted) return;
    if (result.success && result.data?.title) renameLocal(id, result.data.title);
    else setError(result.error || t('session.autoNameFailed'));
    if (autoNameAbortRef.current === controller) {
      autoNameAbortRef.current = undefined;
      setAutoNaming(undefined);
    }
  };

  const remove = async (id: string, title: string, expectedCwd?: string) => {
    if (!window.confirm(t('session.deleteConfirmation', { title }))) return;
    let cascade = false;
    let descendantIds: string[] = [];
    if (!id.startsWith('draft:')) {
      let result = await deleteSession(id, false, expectedCwd);
      if (!result.success && result.data?.requiresCascade) {
        descendantIds = result.data.descendants?.map(descendant => descendant.id) ?? [];
        if (!window.confirm(t('session.deleteBranchesConfirmation', { title, count: descendantIds.length }))) return;
        cascade = true;
        result = await deleteSession(id, true, expectedCwd);
      }
      if (!result.success) {
        setError(result.error || t('session.deleteFailed'));
        return;
      }
    }
    if (expectedCwd) { setLibraryRefresh(value => value + 1); return; }
    const activeDeleted = activeSessionId === id || descendantIds.includes(activeSessionId ?? '');
    removeSession(id);
    descendantIds.forEach(removeSession);
    if (cascade) await hydrateSessions();
    if (activeDeleted || location.pathname.includes(encodeURIComponent(id)) || location.pathname.includes(id)) navigate(`/${query}`);
  };

  const projectControls = <section className="workspace-selector">
        <span className="workspace-label">{t('workspace.label')}</span>
        <div className="workspace-control">
          <button ref={workspaceButtonRef} className="workspace-button" onClick={() => openPicker()} aria-haspopup="dialog" title={workspace?.cwd}>
            <span>{projects.find(item => item.cwd === workspace?.cwd)?.name ?? workspace?.name ?? t(workspaceUnavailable ? 'workspace.choose' : 'workspace.loading')}</span>
            <small>{workspace?.git?.branch ?? workspace?.displayPath ?? workspace?.cwd ?? ''}</small>
          </button>
          {workspace && <div className="workspace-utilities" onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setUtilities(false);
          }}>
            <button type="button" className="workspace-options-toggle" ref={utilityTrigger} aria-label={actionsLabel}
              aria-expanded={utilities} aria-controls="workspace-utilities" onClick={() => setUtilities(!utilities)}><Icon name="more" /></button>
            <div className="workspace-options-list" id="workspace-utilities" role="group" aria-label={actionsLabel} hidden={!utilities}>
              <Link className="workspace-new-tab" to={projectLinkTo(workspace.cwd)} target="_blank" rel="noopener noreferrer"
                aria-label={linkMessages.projectTab} onClick={closeUtilities}><Icon name="external-link" />{linkMessages.projectTab}</Link>
              {fileManagerAvailable && <button type="button" className="workspace-file-manager" disabled={fileManagerOpening}
                onClick={() => { closeUtilities(); void openFileManager(); }}><Icon name="folder" />{t('workspace.fileManager')}</button>}
              <button type="button" className="workspace-linked-directories" onClick={() => {
                closeUtilities(); setLinkedDirectoryRequest({ cwd: workspace.cwd, navigation: linkedDirectoryNavigation });
              }}><Icon name="folder" />{linkedDirectoryMessages(locale).title}</button>
            </div>
          </div>}
        </div>
        {workspaceUnavailable && <p role="alert">{feedback.unavailable}</p>}
        {workspace && !operationTrusted(workspace) && (
          <button className="trust-warning" onClick={() => {
            setError('');
            setPendingWorkspace(workspace);
          }}>
            ⚠ {t('workspace.untrusted')}
          </button>
        )}
        {workspace?.git && operationTrusted(workspace) && (
          <div className="worktree-switcher">
            <select ref={checkoutSelect} value={workspace.cwd} aria-label={t('workspace.worktree')}
              onChange={event => void switchWorktree(event.target.value)}>
              {worktrees.length === 0 && <option value={workspace.cwd}>{workspace.git.branch || t('workspace.detached')}</option>}
              {worktrees.map(tree => <option key={tree.path} value={tree.path} title={tree.path}>
                {[tree.bare ? (locale.startsWith('fr') ? 'Dépôt nu' : 'Bare repository') : tree.branch || t('workspace.detached'),
                  tree.main === true ? (locale.startsWith('fr') ? 'Principal' : 'Main checkout')
                    : tree.main === false && (locale.startsWith('fr') ? 'Lié' : 'Linked'),
                  tree.locked !== undefined && (fr ? 'Verrouillé' : 'Locked'),
                  tree.prunable !== undefined && (fr ? 'Indisponible' : 'Unavailable')].filter(Boolean).join(' · ')}
              </option>)}
            </select>
            <button ref={worktreeToggle} onClick={() => {
              if (worktreeOpen) closeWorktree();
              else { ++checkoutRequest.current; setCheckoutError(''); setWorktreeOpen(true); }
            }}
              aria-label={t('workspace.worktreeAdd')} aria-expanded={worktreeOpen}><Icon name="plus" /></button>
          </div>
        )}
        {checkoutError && <p role="alert">{checkoutError}</p>}
        {worktreeOpen && workspace?.git && operationTrusted(workspace) && (
          <WorktreeForm key={JSON.stringify([workspace.cwd, location.key])} cwd={workspace.cwd} close={closeWorktree} active={!inactive && mode !== 'sessions'}
            topLevel={workspace.git.root === workspace.cwd}
            create={form => selectCheckout(() => createWorktree({ cwd: workspace.cwd, ...form }), t('workspace.worktreeCreateFailed'))}>
            {worktrees.filter(tree => !tree.main && tree.locked === undefined && tree.path !== workspace.cwd).map(tree => (
              <button className="danger" key={tree.path} onClick={() => void removeTree(tree)}
                aria-label={`${t('common.delete')}: ${tree.branch || tree.path}`}><Icon name="trash" /> {tree.branch || tree.path}</button>
            ))}
          </WorktreeForm>
        )}
      </section>;

  return (
    <aside ref={sidebarRef} className={`sidebar ${isOpen ? 'open' : ''}`} aria-label={t('sidebar.label')}
      {...(modal ? { role: 'dialog', 'aria-modal': true, tabIndex: -1 } : {})}
      aria-hidden={inactive || undefined} inert={inactive || undefined}>
      <div className="sidebar-header">
        {mode === 'stacked' ? <h1>AiHarness</h1> : <div className="sidebar-views" role="group" aria-label={t('sidebar.label')}>
          <button type="button" aria-pressed={mode === 'sessions'} aria-label={fr ? 'Navigation des conversations' : 'Conversation navigation'}
            aria-controls="sidebar-sessions" onClick={() => selectView('sessions')}><Icon name="conversation" />
            <span className="sidebar-view-label">{t('sidebar.sessions')}</span>
          </button>
          <button type="button" aria-pressed={mode === 'files'} disabled={!workspace} aria-label={fr ? 'Navigation des fichiers' : 'Files navigation'}
            aria-controls="sidebar-files" onClick={() => selectView('files')}><Icon name="folder" />
            <span className="sidebar-view-label">{t('files.files')}</span>
          </button>
        </div>}
        <div className="sidebar-header-actions">
          <button type="button" onClick={handleCreate} title={t('sidebar.newChat')} aria-label={t('sidebar.newChat')}><Icon name="plus" />
            <span className="sidebar-new-label">{fr ? 'Nouveau' : 'New'}</span>
          </button>
          {mode !== 'files' && <>
            <button type="button" aria-expanded={searchOpen} aria-controls="session-search-panel"
              aria-label={t('session.search')} onClick={event => {
                if (searchOpen) event.currentTarget.focus();
                else if (sessionPane.current) listScroll.current = { entry: location.key, top: sessionPane.current.scrollTop };
                setSearchOpen(!searchOpen);
              }}><Icon name="search" /></button>
            <button type="button" aria-pressed={libraryView === 'recent'} aria-label={fr ? 'Conversations récentes' : 'Recent conversations'}
              onClick={() => chooseLibraryView(libraryView === 'recent' ? 'project' : 'recent')}><Icon name="clock" /></button>
          </>}
          {!modal && !inactive && <button type="button" aria-label={fr ? 'Navigation par onglets' : 'Tabbed navigation'} aria-pressed={mode !== 'stacked'}
            onClick={() => setNavigationMode(mode === 'stacked' ? 'sessions' : 'stacked')}><Icon name="panels" /></button>}
        </div>
      </div>

      {error && !pendingWorkspace && <div className="sidebar-error" role="alert">{error}</div>}
      <div className="sidebar-column" data-mode={mode} ref={column}>
      <div id="sidebar-sessions" className="sidebar-sessions" ref={sessionPane} hidden={mode === 'files'}>
      {!workspace && projectControls}

      <div id="session-search-panel" className="session-search" ref={searchPanel} hidden={!searchOpen}>
        <input type="search" value={search} onChange={event => setSearch(event.target.value)}
          onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
          placeholder={t('session.search')} aria-label={t('session.search')} title={searchHint} />
        <button onClick={() => { void hydrateSessions(); void organisation.refresh(); setLibraryRefresh(n => n + 1); }} aria-label={locale.startsWith('fr') ? 'Actualiser les conversations' : 'Refresh conversations'}><Icon name="refresh" /></button>
      </div>
      {searching && (
        <div className="search-results" aria-live="polite">
          <div className="search-result-summary">
            <select aria-label={fr ? 'Périmètre de recherche' : 'Search scope'} value={searchScope}
              onChange={event => setScope(event.target.value === 'all' ? 'all' : 'project')}>
              <option value="project" disabled={!workspace}>{fr ? 'Ce projet' : 'This project'}</option>
              <option value="all">{fr ? 'Tous les projets' : 'All projects'}</option>
            </select>
            <small>{searchStatus === 'loading' ? `${t('common.loading')}…` : searchStatus === 'failed'
              ? (fr ? 'La recherche a échoué.' : 'Search failed.') : t('session.searchCount', { count: searchResults.length })}</small>
            {searchStatus === 'truncated' && <small>{fr ? 'Recherche partielle.' : 'Partial search results.'}</small>}
          </div>
          <ul>
            {searchResults.map((result, index) => (
              <li key={`${result.sessionId}:${result.messageId ?? 'title'}:${index}`}>
                <SessionLink className="session-search-link" sessionId={result.parentSessionId ?? result.sessionId} cwd={result.cwd || workspace?.cwd}
                  messageId={result.messageId} sideChatId={result.parentSessionId ? result.sessionId : undefined}
                  reloadDocument={!!result.cwd && result.cwd !== workspace?.cwd}
                  onClick={result.cwd && result.cwd !== workspace?.cwd ? event => followCheckoutLink(event, onRequestClose) : closeOnPlainLink}
                  onSessionContextMenu={result.parentSessionId ? undefined : onSessionContextMenu}>
                  <strong>{result.field === 'title' ? highlightExcerpt(result, search.trim()) : result.title || t('sidebar.untitled')}</strong>
                  {result.field === 'content' && <span className="search-result-excerpt">{highlightExcerpt(result, search.trim())}</span>}
                  <small className="search-result-meta">
                    <span title={result.cwd}>{result.cwd?.split(/[\\/]/).filter(Boolean).at(-1) ?? result.cwd}</span>
                    <time dateTime={result.updatedAt} aria-label={relativeDate(new Date(result.updatedAt), locale)}>
                      {relativeDate(new Date(result.updatedAt), locale, true)}
                    </time>
                  </small>
                </SessionLink>
              </li>
            ))}
          </ul>
        </div>
      )}

      <nav className="sidebar-nav" aria-label={t('sidebar.sessions')} hidden={searching}>
        <ProjectLibrary key={JSON.stringify([workspace?.id, workspace?.cwd, workspace?.operationTrusted])} workspace={workspace} selected={selectedSessionId}
          inactive={inactive || (!workspace && !workspaceUnavailable)} refresh={libraryRefresh} organisation={organisation.state}
          view={libraryView} local={localRows} runningLocal={runningLocal} dirty={dirty} create={handleCreate} onRequestClose={onRequestClose}
          foreign={{ renameForm, change: canOrganise ? changeRow : undefined,
            isUnread: (cwd, id) => unreadMarks.includes(unreadKey(cwd, id)),
            toggleUnread: (cwd, id) => markUnread(unreadKey(cwd, id), !unreadMarks.includes(unreadKey(cwd, id))),
            edit: (id, title) => { setRenaming(id); setRenameValue(title); },
            remove: (id, title, cwd) => void remove(id, title, cwd),
            insert: workspace && operationTrusted(workspace) && selectedSessionId && !runningLocal.has(selectedSessionId) ? insertQuote : undefined }}
          changeProject={canOrganise ? change => void organisation.mutate(change) : undefined}
          openFileManager={fileManagerAvailable ? cwd => void openFileManager(cwd) : undefined}
          onDeleteProjectSessions={ids => {
            const active = useSessionStore.getState().activeSessionId;
            ids.forEach(removeSession); setLibraryRefresh(value => value + 1);
            if (active && ids.includes(active)) navigate(`/${query}`);
          }}
          archiveProject={archiveProject} openArchive={project => {
            chooseLibraryView('archive', project);
            requestAnimationFrame(() => sidebarRef.current?.querySelector<HTMLElement>('.library-section > summary, .sidebar-organisation > summary')?.focus());
          }}
          openFiles={() => {
            selectView('files');
            requestAnimationFrame(() => sidebarRef.current?.querySelector<HTMLElement>('#sidebar-files .workspace-button')?.focus());
          }} organiseProjects={() => openOrganisation(true)} renderLocal={session => {
            const run = runs[session.id];
            const active = session.id === selectedSessionId;
            const familyId = sidebarFamilyId(session);
            const family = familyState.get(familyId);
            const key = unreadKey(session.cwd || workspace?.cwd, session.id);
            const unreadMarked = unreadMarks.includes(key);
            const title = session.title || t('sidebar.untitled');
            const metadata = `${session.messagePage?.total ?? session.messages.length} · ${relativeDate(session.updatedAt, locale, true)}`;
            const running = run && !['completed', 'failed', 'stopped'].includes(run.phase);
            const unread = unreadMarked || session.unread && !sidebarReadCovers(session.unreadCheckpoint, reads.get(session.id));
            const contents = <>
              <span className="session-title-text">{title}</span>
              <span className="session-meta">
                {family?.pinned && <span aria-label={organisationCopy.pinned}>★</span>}
                {family?.archived && <span aria-label={organisationCopy.archived}>▤</span>}
                {session.attention && <SessionRowStatus state="attention" />}
                {running && <SessionRowStatus state="running" />}
                {unread && <SessionRowStatus state="unread" />}
                <small className={running || unread || session.attention ? 'visually-hidden' : undefined}>
                  {libraryView === 'recent' ? workspace?.git?.projectName || workspace?.name || metadata : metadata}</small>
              </span>
            </>;
            return (
              <li key={session.id} data-sidebar-session={session.id} className={active ? 'active' : ''}>
                {renameForm(session.id) || (
                  <div className="session-row">
                    {manageFamilies && !session.draft && <input type="checkbox" className="family-selector"
                      aria-label={`${organisationCopy.select}: ${session.title || t('sidebar.untitled')}`}
                      checked={selectedFamilies.includes(sidebarFamilyId(session))}
                      disabled={organisation.busy || (!selectedFamilies.includes(sidebarFamilyId(session)) && selectedFamilies.length >= 100)}
                      onChange={event => {
                        const id = sidebarFamilyId(session);
                        setSelectedFamilies(current => event.target.checked ? [...current, id] : current.filter(item => item !== id));
                      }} />}
                    {session.draft ? <button className="session-main" title={`${title} · ${metadata}`} onClick={() => {
                      onRequestClose?.(); navigate(sessionLinkTo(session.id, session.cwd || workspace?.cwd));
                    }}>{contents}</button> : <SessionLink className="session-main" title={`${title} · ${metadata}`} sessionId={session.id} cwd={session.cwd || workspace?.cwd}
                      aria-current={active ? 'page' : undefined} onClick={closeOnPlainLink} onSessionContextMenu={onSessionContextMenu}>
                      {contents}
                    </SessionLink>}
                    <div className="session-actions">
                      <SessionRowCopyMenu session={session} inactive={inactive} onRequestClose={onRequestClose}
                        rename={() => { setRenaming(session.id); setRenameValue(session.title || ''); }}
                        pinned={family?.pinned} archived={family?.archived} unreadMarked={unreadMarked}
                        toggleUnread={() => markUnread(key, !unreadMarked)}
                        togglePin={canOrganise ? () => changeRow(session.id, { kind: 'families', ids: [familyId], pinned: !family?.pinned }) : undefined}
                        toggleArchive={canOrganise && (family?.archived || !protectedFamilies.has(familyId))
                          ? () => changeRow(session.id, { kind: 'families', ids: [familyId], archived: !family?.archived }) : undefined}
                        organiseFamily={canOrganise ? () => {
                          setSelectedFamilies([familyId]); setManageFamilies(true);
                          openOrganisation();
                        } : undefined}
                        canFork={Boolean(workspace && operationTrusted(workspace) && !session.attention && !running
                          && !session.sideChat && session.metadata?.subagent !== true)}
                        insert={session.id !== selectedSessionId && workspace && operationTrusted(workspace) && !session.sideChat
                          && session.cwd === workspace.cwd && !runningLocal.has(selectedSessionId ?? '') ? () => insertQuote(session.id) : undefined}
                        generating={Boolean(autoNaming)} autoName={() => void generateTitle(session.id)}
                        remove={() => void remove(session.id, session.title || t('sidebar.untitled'))} />
                    </div>
                  </div>
                )}
              </li>
            );
          }} />
        {workspace && <button type="button" className="sidebar-open-project" aria-haspopup="dialog" onClick={() => openPicker()}>
          <Icon name="folder" />{fr ? 'Ouvrir un autre projet…' : 'Open another project…'}
        </button>}
      </nav>
      <details className="sidebar-organisation" ref={organisationPanel} hidden={searching}>
        <summary>{organisationCopy.title}</summary>
        <div className="session-library-views">
          {(['project','recent','archive'] as const).map((view,index) => <button type="button" key={view}
            aria-pressed={libraryView===view} onClick={() => chooseLibraryView(view)}>
            {[organisationCopy.projectsView, organisationCopy.recentView, organisationCopy.archiveView][index]}
          </button>)}
        </div>
        <label><input type="checkbox" checked={manageFamilies} onChange={event => { setManageFamilies(event.target.checked); setSelectedFamilies([]); }} />{organisationCopy.manage}</label>
        <div className="organisation-actions">
          {(['pin', 'unpin', 'archive', 'restore'] as const).map(action => <button key={action}
            disabled={!organisation.state || organisation.busy || !selectedFamilies.length || !!organisation.error || action === 'archive' && selectedRunning}
            onClick={() => void organisation.mutate({ kind: 'families', ids: selectedFamilies,
              ...(['pin', 'unpin'].includes(action) ? { pinned: action === 'pin' } : { archived: action === 'archive' }) })}>
            {organisationCopy[action]}</button>)}
        </div>
        <small aria-live="polite">{singleFamily ? `${organisationCopy.selectedFamily}: ${singleFamily.title || t('sidebar.untitled')}`
          : `${selectedFamilies.length} ${organisationCopy.selected}`}</small>
        <button disabled={organisation.busy} onClick={() => void organisation.refresh()}>{organisationCopy.reload}</button>
        <SidebarProjects projects={projects} cwd={workspace?.cwd} dirty={dirty} locale={locale} disabled={!organisation.state || organisation.busy || !!organisation.error}
          onChange={change => void organisation.mutate(change)} onRequestClose={onRequestClose} />
      </details>
      <div className="sidebar-organisation-feedback" hidden={searching || !organisation.undoToken && !organisation.error}>
        {organisation.undoToken && <button disabled={organisation.busy} onClick={() => void organisation.mutate()}>{organisationCopy.undo}</button>}
        {organisation.error && <p role="alert">{organisationCopy[organisation.error]}</p>}
      </div>
      </div>
      <div id="sidebar-files" className="sidebar-files-section" hidden={mode === 'sessions'} style={{ height }}>
        <SidebarSeparator axis="y" label={locale.startsWith('fr') ? 'Redimensionner la section Fichiers' : 'Resize Files section'}
          min={filesMin} max={filesMax} size={height} change={saveFilesHeight} />
        {workspace && projectControls}
        <div className="sidebar-files-slot" ref={explorerHostRef} />
      </div>
      </div>
      <SidebarSeparator axis="x" label={locale.startsWith('fr') ? 'Redimensionner la navigation' : 'Resize navigation'}
        min={180} max={railMax} size={width} change={saveRailWidth} />
      <div className="sidebar-footer">
        <button type="button" onClick={event => openSettings(event.currentTarget, 'providers')}>
          <Icon name="bot" /> {fr ? 'Modèles' : 'Models'}</button>
        <button type="button" onClick={event => openSettings(event.currentTarget, 'skills')}>
          <Icon name="file" /> {fr ? 'Compétences' : 'Skills'}</button>
        <button type="button" onClick={event => openSettings(event.currentTarget)}>
          <IconGlyph d={railGlyphs.settings} /> {t('common.settings')}</button>
      </div>

      {linkedDirectoryOpen && workspace && <LinkedDirectoryBoundary key={JSON.stringify([workspace.cwd, linkedDirectoryNavigation])} cwd={workspace.cwd}
        onClose={() => setLinkedDirectoryRequest(undefined)} />}

      {pendingWorkspace && (
        <div className="modal-backdrop trust-dialog-backdrop" role="presentation">
          <section ref={trustDialogRef} className="trust-dialog" role="alertdialog" aria-modal="true" tabIndex={-1}
            aria-labelledby="workspace-trust-title" aria-describedby="workspace-trust-description" aria-busy={trustBusy}>
            <header><h2 id="workspace-trust-title" data-autofocus tabIndex={-1}>{t('workspace.trustTitle')}</h2></header>
            <div className="trust-dialog-body">
              <p id="workspace-trust-description">{t('workspace.trustConfirmation', { path: pendingWorkspace.cwd })}</p>
              {error && <p role="alert">{error}</p>}
            </div>
            <footer>
              <button type="button" aria-disabled={trustBusy} onClick={dismissTrust}>{t('common.cancel')}</button>
              <button type="button" aria-disabled={trustBusy} onClick={() => {
                if (!trustRequest.current) void activateWorkspace(pendingWorkspace);
              }}>{t('workspace.trustWithout')}</button>
              <button type="button" className="primary" aria-disabled={trustBusy} onClick={() => void trustPendingWorkspace()}>
                {t(trustBusy ? 'common.loading' : 'workspace.trustAction')}
              </button>
            </footer>
          </section>
        </div>
      )}

      {pickerOpen && (
        <div className="modal-backdrop directory-picker-backdrop" role="presentation" aria-hidden={createFolderOpen || undefined}
          inert={createFolderOpen || undefined} onMouseDown={event => {
            if (event.target === event.currentTarget) closePicker();
          }}>
          <section ref={pickerDialogRef} className="directory-picker" role="dialog" aria-modal="true" tabIndex={-1} aria-labelledby="workspace-picker-title">
            <header>
              <h2 id="workspace-picker-title">{t('workspace.choose')}</h2>
              <button onClick={closePicker} aria-label={t('common.close')}><Icon name="close" /></button>
            </header>
            <form onSubmit={event => { event.preventDefault(); void browse(); }}>
              <input data-autofocus value={pathInput} onChange={event => setPathInput(event.target.value)}
                aria-label={t('workspace.path')} placeholder="~/project" list="recent-workspaces" />
              <datalist id="recent-workspaces">
                {projects.map(item => <option key={item.cwd} value={item.cwd}>{item.name}</option>)}
              </datalist>
              <button type="submit">{t('workspace.browse')}</button>
            </form>
            {projects.length > 0 && (
              <div className="recent-workspaces" aria-label={t('workspace.recent')}>
                {projects.map(item => (
                  <button key={item.cwd} onClick={() => void browse(item.cwd)}>{item.name}<small>{item.cwd}</small></button>
                ))}
              </div>
            )}
            {parent && <button className="directory-parent" onClick={() => void browse(parent)}><Icon name="arrow-up" /> {t('workspace.parent')}</button>}
            <ul className="directory-list">
              {directories.map(directory => (
                <li key={directory.path}>
                  <button onClick={() => void browse(directory.path)}><Icon name="folder" /> {directory.name}</button>
                </li>
              ))}
            </ul>
            {browseTruncated && <p className="directory-truncated" role="status">{t('workspace.browseTruncated')}</p>}
            {error && <p role="alert">{error}</p>}
            <footer>
              <button onClick={() => {
                setFolderName('');
                setFolderError('');
                setCreateFolderOpen(true);
              }}>{t('workspace.folderCreate')}</button>
              <span className="directory-footer-spacer" />
              <button onClick={closePicker}>{t('common.cancel')}</button>
              <button className="primary" onClick={() => void chooseWorkspace()}>{t('workspace.use')}</button>
            </footer>
          </section>
        </div>
      )}

      {createFolderOpen && (
        <div className="modal-backdrop directory-create-backdrop" role="presentation" onMouseDown={event => {
          if (event.target === event.currentTarget && !folderCreating) setCreateFolderOpen(false);
        }}>
          <section ref={createFolderDialogRef} className="trust-dialog directory-create-dialog" role="dialog"
            aria-modal="true" tabIndex={-1} aria-labelledby="workspace-folder-create-title">
            <h2 id="workspace-folder-create-title">{t('workspace.folderCreateTitle')}</h2>
            <p>{t('workspace.folderCreateHelp')}</p>
            <code>{pathInput}</code>
            <form onSubmit={event => {
              event.preventDefault();
              void createFolder();
            }}>
              <label>{t('workspace.folderName')}
                <input data-autofocus value={folderName} maxLength={255} disabled={folderCreating}
                  onChange={event => setFolderName(event.target.value)} />
              </label>
              {folderError && <p role="alert">{folderError}</p>}
              <footer>
                <button type="button" disabled={folderCreating} onClick={() => setCreateFolderOpen(false)}>
                  {t('common.cancel')}
                </button>
                <button className="primary" type="submit" disabled={folderCreating || !folderName.trim()}>
                  {folderCreating ? t('workspace.folderCreating') : t('workspace.folderCreateAction')}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </aside>
  );
}

export default Sidebar;
