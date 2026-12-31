import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useTranscriptCopy } from '../hooks/useTranscriptCopy';
import type { FileUploadProgress, WorkspaceFileContent, WorkspaceFileEntry, WorkspaceFileListing, GitStatusFile } from '../services/api';
import { getFileContent } from '../services/workspace-file-content';
import { searchFiles } from '../services/file-index';
import {
  getFileDiff,
  getGitStatus,
  listFiles,
  streamFileChanges,
  uploadFiles,
} from '../services/api';
import { useI18n } from '../hooks/useI18n';
import './terminal-lifecycle-messages';
import './workspace-reader-messages';
import { getSessionRecord, useSessionStore } from '../store/session-store';
import MarkdownContent from './MarkdownContent';
import { linkedDirectoryMessages } from './linked-directory-messages';
import LinkedDirectoryBoundary from './LinkedDirectoryBoundary';
import { useLocation } from 'react-router-dom';
import DocumentPreview from './DocumentPreview';
import { parseDelimited, DelimitedPreviewError } from './delimited-preview';
import { filePreviewMessages } from './file-preview-messages';
import FileTextEditor, { dropFileDraft, fileEditMessages, getFileDraft, hasFileDraftsBelow,
  relocateFileDrafts, startFileDraft } from './FileTextEditor';
import FileManagementDialog, { FileEntryActions, NewExplorerFolder, parentFilePath, underFilePath, type FileAction } from './FileManagementDialog';
import type { FamilyTab, WorkspaceTabHosts } from './WorkspacePanelBoundary';
import { Icon } from './Icon';
import { canHighlightSource, sourceGrammar, type SourceToken } from './source-language';

type Tab = 'files' | 'changes';
type ViewerTab = 'source' | 'preview' | 'diff';
type OpenFile = { path: string; mode: ViewerTab };
const PagedSource = lazy(() => import('./PagedSource'));
const FILE_SEARCH_ROWS = 100;
const phoneLayout = '(max-width: 640px) and (orientation: portrait) and (pointer: coarse)';

function quoteMention(path: string): string {
  return path.includes(' ') ? `@"${path}"` : `@${path}`;
}

function FileNode({ entry, cwd, depth, onOpen, onMention, onLinkedDirectory, showHidden, activePath, expandedPaths, onToggle, refreshVersion, onReveal, onManage, dragEntry }: {
  entry: WorkspaceFileEntry;
  cwd: string;
  depth: number;
  onOpen: (path: string, linkOrigin?: HTMLButtonElement) => void;
  onMention: (path: string) => void;
  onLinkedDirectory: (path: string) => void;
  showHidden: boolean;
  activePath: string;
  expandedPaths: ReadonlySet<string>;
  onToggle: (path: string) => void;
  refreshVersion: number;
  onReveal: (path: string, element: HTMLButtonElement) => void;
  onManage: (action: FileAction) => void;
  dragEntry: { current: WorkspaceFileEntry | undefined };
}) {
  const { t, locale } = useI18n();
  const copy = filePreviewMessages(locale);
  const open = expandedPaths.has(entry.path);
  const dropFolder = entry.isDirectory ? entry.path : parentFilePath(entry.path);
  const visible = !entry.hidden || showHidden;
  const [children, setChildren] = useState<WorkspaceFileListing>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!entry.isDirectory || !open || !visible) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setError('');
    void listFiles(cwd, entry.path, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setLoading(false);
      if (result.success && result.data) setChildren(result.data);
      else { setChildren(undefined); setError(result.error || t('files.loadFailed')); }
    });
    return () => controller.abort();
  }, [cwd, entry.path, entry.isDirectory, open, visible, refreshVersion]);

  if (!visible) return null;
  const shown = children?.entries.filter(child => showHidden || !child.hidden);
  return (
    <li className="file-node">
      <div style={{ paddingInlineStart: `min(${depth * .625}rem, 18%)` }}>
        <button ref={element => { if (element) onReveal(entry.path, element); }} className="file-name"
          draggable={Boolean(entry.revision)} onDragStart={event => {
            if (!entry.revision) { event.preventDefault(); return; }
            dragEntry.current = entry; event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-aih-explorer-entry', 'move');
          }} onDragEnd={() => { dragEntry.current = undefined; }}
          onDragOver={event => {
            if (entry.revision && dragEntry.current && !underFilePath(dropFolder, dragEntry.current.path)) {
              event.preventDefault(); event.dataTransfer.dropEffect = 'move';
            }
          }} onDrop={event => {
            const source = dragEntry.current;
            if (!entry.revision || !source || underFilePath(dropFolder, source.path) || parentFilePath(source.path) === dropFolder) return;
            event.preventDefault(); dragEntry.current = undefined;
            onManage({ kind: 'move', entry: source, directory: dropFolder });
          }} onClick={event => entry.isDirectory ? onToggle(entry.path)
          : onOpen(entry.path, entry.isSymbolicLink ? event.currentTarget : undefined)} title={entry.path}
          aria-expanded={entry.isDirectory ? open : undefined} aria-busy={entry.isDirectory ? loading : undefined}
          aria-current={!entry.isDirectory && activePath === entry.path ? 'true' : undefined}
          aria-description={entry.gitStatus ? copy.status[entry.gitStatus] : undefined}>
          <Icon name={entry.isDirectory ? open ? 'chevron-down' : 'chevron-right' : 'file'} /> <span className="file-basename">{entry.name}</span>
          {entry.gitStatus && <span className={`git-badge ${entry.gitStatus}`} title={copy.status[entry.gitStatus] ?? entry.gitStatus}>{gitBadge(entry.gitStatus)}</span>}
        </button>
        {!entry.isDirectory && <button className="file-mention" onClick={() => onMention(entry.path)} aria-label={`${t('files.mention')} ${entry.path}`}>@</button>}
        {entry.revision && <FileEntryActions entry={entry} locale={locale} select={onManage} />}
      </div>
      {entry.isSymbolicLink && <small className="file-link-reason"><button type="button"
        onClick={() => onLinkedDirectory(entry.path)}>{linkedDirectoryMessages(locale).review}</button></small>}
      {entry.isDirectory && open && loading && <small className="file-node-status" role="status">{t('files.loadingDirectory', { name: entry.name })}</small>}
      {entry.isDirectory && open && error && <small role="alert">{error}</small>}
      {entry.isDirectory && open && !loading && children && (children.truncated || !shown?.length) &&
        <small className="file-node-status" role="status">
          {children.truncated ? copy.folderLimited : children.entries.length ? copy.hiddenOnly : t('files.empty')}
        </small>}
      {entry.isDirectory && open && shown && <ul>{shown.map(child => (
        <FileNode key={child.path} entry={child} cwd={cwd} depth={depth + 1}
          onOpen={onOpen} onMention={onMention} onLinkedDirectory={onLinkedDirectory} showHidden={showHidden}
          activePath={activePath} expandedPaths={expandedPaths} onToggle={onToggle} refreshVersion={refreshVersion} onReveal={onReveal}
          onManage={onManage} dragEntry={dragEntry} />
      ))}</ul>}
    </li>
  );
}

function WorkspacePanel({ isOpen = true, onRequestClose, explorerHost, tabsRef: publishHosts, familyTab, selectFamilyTab,
  showExplorer = true, extensionPanels = false, terminalInReader = false, drawerMode, onDismissOverlay, onResumeOverlay }: {
  isOpen?: boolean; onRequestClose?: () => void; explorerHost?: HTMLElement | null;
  onDismissOverlay?: () => void; onResumeOverlay?: () => void;
  showExplorer?: boolean; extensionPanels?: boolean; terminalInReader?: boolean; drawerMode?: 'sessions' | 'files';
  tabsRef?: (hosts: WorkspaceTabHosts | undefined) => void;
  familyTab?: FamilyTab; selectFamilyTab?: (tab: FamilyTab) => void;
}) {
  const workspace = useSessionStore(state => state.workspace);
  const activeSessionId = useSessionStore(state => state.activeSessionId);
  const draft = useSessionStore(state => activeSessionId ? getSessionRecord(state.drafts, activeSessionId) ?? '' : '');
  const setDraft = useSessionStore(state => state.setDraft);
  const { t, locale } = useI18n();
  const location = useLocation();
  const linkedDirectoryNavigation = JSON.stringify([location.key, location.pathname, location.search, location.hash]);
  const [linkedDirectoryRequest, setLinkedDirectoryRequest] = useState<{ cwd: string; navigation: string; folder: string }>();
  const linkedDirectoryFolder = linkedDirectoryRequest && workspace?.cwd === linkedDirectoryRequest.cwd
    && linkedDirectoryNavigation === linkedDirectoryRequest.navigation && isOpen ? linkedDirectoryRequest.folder : undefined;
  const openLinkedDirectory = (folder: string) => {
    if (workspace) setLinkedDirectoryRequest({ cwd: workspace.cwd, navigation: linkedDirectoryNavigation, folder });
  };
  useEffect(() => { setLinkedDirectoryRequest(undefined); }, [workspace?.cwd, linkedDirectoryNavigation, isOpen]);
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<Tab>('files');
  const [listing, setListing] = useState<WorkspaceFileListing>();
  const [treeFailed, setTreeFailed] = useState(false);
  const [gitFailed, setGitFailed] = useState(false);
  const [expandedPaths, setExpandedPaths] = useState<ReadonlySet<string>>(new Set());
  // Watch ticks retain their bounded root refresh; only explicit Refresh fans out.
  const [refreshVersion, setRefreshVersion] = useState(0);
  const directoryIntent = useRef(0);
  const revealRequest = useRef<string | undefined>(undefined);
  const revealRow = (path: string, element: HTMLButtonElement) => {
    if (revealRequest.current !== path || !element.getClientRects().length) return;
    revealRequest.current = undefined;
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const toggleDirectory = (path: string) => {
    directoryIntent.current++; revealRequest.current = undefined;
    setExpandedPaths(current => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  };
  const revealFile = (path: string) => {
    revealRequest.current = path;
    setExpandedPaths(current => {
      const next = new Set(current);
      const parts = path.split('/');
      for (let length = 1; length < parts.length; length++) next.add(parts.slice(0, length).join('/'));
      return next;
    });
  };
  const [gitSummary, setGitSummary] = useState<{ repository: boolean; additions: number; deletions: number; files: GitStatusFile[] }>();
  const changes = gitSummary?.files;
  const [showHidden, setShowHidden] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<WorkspaceFileContent>();
  const [openedFiles, setOpenedFiles] = useState<OpenFile[]>([]);
  const tabsRef = useRef<OpenFile[]>([]);
  const publishTabs = (files: OpenFile[]) => { tabsRef.current = files; setOpenedFiles(files); };
  const [activePath, setActivePath] = useState('');
  const dragEntry = useRef<WorkspaceFileEntry | undefined>(undefined);
  const [management, setManagement] = useState<{ scope: string; action: FileAction }>();
  const panelRef = useRef<HTMLDivElement>(null);
  const fileTabList = useRef<HTMLDivElement>(null);
  const viewerContent = useRef<HTMLDivElement>(null);
  const parkedScroll = useRef<number | undefined>(undefined);
  const terminalTabs = useRef<HTMLSpanElement>(null), sideTabs = useRef<HTMLSpanElement>(null);
  const childTab = useRef<HTMLSpanElement>(null), extensionTabs = useRef<HTMLSpanElement>(null);
  const familyPane = useRef<HTMLDivElement>(null);
  const explorerRef = useRef<HTMLElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const focusAfterExpand = useRef(false);
  const readerSurface = useRef<HTMLDivElement>(null);
  const maximizeButton = useRef<HTMLButtonElement>(null);
  const readerBack = useRef<HTMLButtonElement>(null);
  const phoneFocus = useRef(false);
  const returnFocus = useRef(false);
  const controlsRef = useRef<HTMLElement>(null);
  const optionsButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const [popup, setPopup] = useState<'options' | 'upload'>();
  const [reading, setReading] = useState(false);
  const readEpoch = useRef(0);
  const tabId = useId();
  const copy = filePreviewMessages(locale);
  const editCopy = fileEditMessages(locale);
  const editButton = useRef<HTMLButtonElement>(null);
  const [, refreshEditor] = useState(0);
  const currentDraft = workspace && selected?.edit ? getFileDraft(workspace.cwd, selected.path) : undefined;
  const [viewerTab, setViewerTab] = useState<ViewerTab>('source');
  const [diff, setDiff] = useState('');
  const [diffBinary, setDiffBinary] = useState(false);
  const [diffFailed, setDiffFailed] = useState(false);
  const [wrapPreference, setWrapPreference] = useState<boolean>();
  const wrapLines = wrapPreference ?? (viewerTab === 'diff' || selected?.language === 'text' || selected?.language === 'markdown');
  const canWrap = viewerTab === 'diff' ? !diffBinary && !diffFailed && Boolean(diff)
    : viewerTab === 'source' && !selected?.binary && !selected?.tooLarge;
  const [query, setQuery] = useState('');
  const [fileSearchOpen, setFileSearchOpen] = useState(false);
  const [fileSearchFocused, setFileSearchFocused] = useState(false);
  const fileSearchButton = useRef<HTMLButtonElement>(null);
  const fileSearchInput = useRef<HTMLInputElement>(null);
  const showFileSearch = !explorerHost || fileSearchOpen;
  useLayoutEffect(() => {
    if (fileSearchOpen) fileSearchInput.current?.focus({ preventScroll: true });
  }, [fileSearchOpen]);
  const closeFileSearch = () => {
    fileSearchButton.current?.focus({ preventScroll: true });
    setFileSearchOpen(false);
  };
  useEscapeLayer(Boolean(explorerHost && fileSearchOpen && fileSearchFocused), 'menu', closeFileSearch, fileSearchInput);
  const [searchResult, setSearchResult] = useState<{
    scope: string; query: string; revision: number; files: string[]; failed: boolean; limited: boolean;
  }>();
  const [viewerWidth, setViewerWidth] = useState(() => {
    try { return Number(localStorage.getItem('ai-harness-reader-width')) || undefined; }
    catch { return undefined; }
  });
  const [{ defaultWidth, maxWidth: viewerMaxWidth }, setViewerBounds] = useState({ defaultWidth: 360, maxWidth: 360 });
  const visibleViewerWidth = Math.max(300, Math.min(viewerWidth ?? defaultWidth, viewerMaxWidth));
  const [viewerExpanded, setViewerExpanded] = useState(false);
  const [phone, setPhone] = useState(() => window.matchMedia?.(phoneLayout).matches ?? false);
  const [showPhoneReader, setShowPhoneReader] = useState(false);
  const [drawerReader, setDrawerReader] = useState(false);
  useEffect(() => { if (drawerMode !== 'files') setDrawerReader(false); }, [drawerMode]);
  useEffect(() => {
    const media = window.matchMedia?.(phoneLayout);
    const resize = () => setPhone(media?.matches ?? false);
    media?.addEventListener('change', resize);
    return () => media?.removeEventListener('change', resize);
  }, []);
  const [targetLine, setTargetLine] = useState<number>();
  const [uploadProgress, setUploadProgress] = useState<FileUploadProgress>();
  const uploadBusy = !!uploadProgress && uploadProgress.phase !== 'complete';
  const [collision, setCollision] = useState<'reject' | 'rename' | 'overwrite'>('reject');
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadAbortRef = useRef<AbortController | undefined>(undefined);
  const openFileAbortRef = useRef<AbortController | undefined>(undefined);
  const refreshAbortRef = useRef<AbortController | undefined>(undefined);
  const resizeCleanupRef = useRef<(() => void) | undefined>(undefined);
  const workspaceOperationTrusted = Boolean(workspace
    && (workspace.operationTrusted ?? workspace.trusted));

  const workspaceScope = JSON.stringify([workspace?.id, workspace?.cwd, workspaceOperationTrusted]);
  const managementScope = `${workspaceScope}:${linkedDirectoryNavigation}`;
  const chooseManagement = (action: FileAction) => setManagement({ scope: managementScope, action });
  const hasFiles = openedFiles.length > 0 && workspaceOperationTrusted;
  const hasExtensions = extensionPanels && window.innerWidth >= 960 && workspaceOperationTrusted;
  const hasTerminal = terminalInReader && workspaceOperationTrusted;
  // Moving the terminal to the dock must not leave the dock behind a full-screen reader.
  useLayoutEffect(() => { if (!hasTerminal) setViewerExpanded(false); }, [hasTerminal]);
  const terminalSelected = hasTerminal && familyTab === 'terminal';
  const hasReader = hasFiles || hasExtensions || hasTerminal;
  // Folding the docked tree must not unmount the independent reader or its tabs.
  const readerCollapsed = collapsed && (!explorerHost || Boolean(drawerMode));
  const drawerReading = drawerMode === 'files' && drawerReader && hasFiles && !collapsed;
  // Keep the portal destination connected while the extension moves to its compact dock.
  const shared = extensionPanels && workspaceOperationTrusted || hasTerminal || hasFiles && !readerCollapsed;
  const familyVisible = isOpen && shared && Boolean(familyTab) && (familyTab !== 'extension' || hasExtensions)
    && (familyTab !== 'terminal' || hasTerminal);
  const compactExtension = extensionPanels && !hasExtensions && familyTab === 'extension';
  const expanded = isOpen && !compactExtension && viewerExpanded && (familyVisible || hasFiles && !readerCollapsed) && (!drawerMode || drawerReading);
  const paneName = familyVisible ? (locale.startsWith('fr') ? 'Panneau du workspace' : 'Workspace pane') : copy.reader;
  const paneWidthControl = familyVisible ? expanded
    ? (locale.startsWith('fr') ? 'Restaurer le panneau du workspace' : 'Restore workspace pane')
    : (locale.startsWith('fr') ? 'Agrandir le panneau du workspace' : 'Maximize workspace pane')
    : expanded ? t('files.restore') : t('files.maximize');
  const phoneReading = isOpen && (drawerMode ? drawerReading : phone && (familyVisible || showPhoneReader && hasFiles && !collapsed));
  const readerVisible = hasFiles || hasExtensions || familyVisible;
  const panelVisible = isOpen && !compactExtension && (!drawerMode || drawerReading) && (showExplorer || readerVisible);
  const readerReadFailed = panelVisible && (!phone || phoneReading) && !familyVisible
    && Boolean(activePath) && !selected && !reading && error === copy.readFailed;
  const tabletOverlay = panelVisible && hasFiles && !readerCollapsed && !expanded && !familyVisible && Boolean(onDismissOverlay);
  const hideOverlay = () => {
    parkedScroll.current = viewerContent.current?.scrollTop ?? 0;
    onDismissOverlay?.();
  };
  useEscapeLayer(tabletOverlay, 'navigation', hideOverlay, readerSurface);
  useLayoutEffect(() => {
    if (!panelVisible || parkedScroll.current === undefined) return;
    if (viewerContent.current) viewerContent.current.scrollTop = parkedScroll.current;
    if (tabletOverlay) fileTabList.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
    parkedScroll.current = undefined;
  }, [panelVisible, tabletOverlay]);
  const backToFiles = () => {
    if (familyVisible) selectFamilyTab?.(undefined);
    returnFocus.current = true;
    setDrawerReader(false);
    setShowPhoneReader(false);
    setViewerExpanded(false);
  };
  const readerModal = expanded || drawerReading;
  useFocusTrap(readerModal, readerSurface, () => {
    if (terminalSelected && document.activeElement?.closest('.terminal-surface')) return false;
    return expanded ? setViewerExpanded(false) : backToFiles();
  }, maximizeButton, () => !drawerReading || window.innerWidth <= 640);
  useLayoutEffect(() => {
    if (!drawerReading) return;
    const promote = () => {
      if (window.innerWidth <= 640) return;
      if (document.activeElement === readerBack.current) {
        fileTabList.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
      }
      onResumeOverlay?.();
    };
    // Hand off while the drawer reader still owns the file and its Back button.
    window.addEventListener('resize', promote, true);
    return () => window.removeEventListener('resize', promote, true);
  }, [drawerReading, onResumeOverlay]);
  useEscapeLayer(phoneReading && !readerModal && !terminalSelected, 'navigation', () => {
    if (!readerSurface.current?.contains(document.activeElement)) return false;
    backToFiles();
    return true;
  }, readerSurface);
  useLayoutEffect(() => {
    if (phoneReading) {
      if (phoneFocus.current || explorerRef.current?.contains(document.activeElement)) readerBack.current?.focus({ preventScroll: true });
      phoneFocus.current = false;
    } else if (returnFocus.current) {
      returnFocus.current = false;
      const tree = explorerRef.current;
      (tree?.querySelector<HTMLButtonElement>('button[aria-current="true"]')
        ?? tree?.querySelector<HTMLButtonElement>('.panel-tabs button'))?.focus({ preventScroll: true });
    }
  }, [phoneReading]);
  useLayoutEffect(() => {
    if (!shared || !publishHosts) return;
    publishHosts({ terminal: terminalTabs.current!, side: sideTabs.current!, child: childTab.current!,
      extension: extensionTabs.current!, pane: familyPane.current! });
    return () => publishHosts(undefined);
  }, [shared, publishHosts]);
  useLayoutEffect(() => {
    if (collapsed) expandButton.current?.focus({ preventScroll: true });
    else if (focusAfterExpand.current) {
      focusAfterExpand.current = false;
      explorerRef.current?.querySelector<HTMLButtonElement>('.panel-tabs button')?.focus({ preventScroll: true });
    }
  }, [collapsed]);
  useLayoutEffect(() => {
    // Reparenting the tree must not leave the current row outside its new scrollport.
    revealRequest.current = activePath || undefined;
    const row = explorerRef.current?.querySelector<HTMLButtonElement>('.file-name[aria-current="true"]');
    if (row) revealRow(activePath, row);
  }, [explorerHost]);
  useLayoutEffect(() => {
    const list = fileTabList.current;
    if ((!activePath && !shared) || !workspaceOperationTrusted || !list) return;
    let observed: Element | null = null;
    const reveal = () => {
      const focused = document.activeElement;
      // A late resize measurement must not hide a focused terminal tab behind the selected file.
      const tab = shared && focused?.matches('[role="tab"]') && list.contains(focused)
        ? focused : list.querySelector('[aria-selected="true"]') ?? list.querySelector('[tabindex="0"]');
      // A guarded journal can replace the generic tab label after its first reveal.
      if (shared && tab !== observed) {
        if (observed) observer.unobserve(observed);
        if (tab) observer.observe(tab);
        observed = tab;
      }
      if (!tab || !list.clientWidth) return;
      const strip = list.getBoundingClientRect(), selected = tab.getBoundingClientRect();
      const delta = selected.left < strip.left ? Math.floor(selected.left - strip.left)
        : Math.max(0, Math.ceil(selected.right - strip.right));
      if (delta) list.scrollBy({ left: delta, behavior: 'instant' });
    };
    const navigate = (event: KeyboardEvent) => {
      const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      const current = tabs.indexOf(event.target as HTMLButtonElement);
      if (current < 0) return;
      const next = event.key === 'ArrowRight' ? (current + 1) % tabs.length
        : event.key === 'ArrowLeft' ? (current + tabs.length - 1) % tabs.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : undefined;
      if (next === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      const target = tabs[next]!;
      target.focus({ preventScroll: true });
      reveal();
      if (target.getAttribute('aria-selected') !== 'true') target.click();
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    reveal();
    const selection = shared ? new MutationObserver(reveal) : undefined;
    if (shared) {
      selection?.observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] });
      list.addEventListener('keydown', navigate, true);
    }
    return () => {
      observer.disconnect(); selection?.disconnect();
      list.removeEventListener('keydown', navigate, true);
    };
  }, [activePath, shared, workspaceOperationTrusted]);
  useEscapeLayer(Boolean(popup), 'menu', () => {
    (popup === 'upload' ? uploadButton : optionsButton).current?.focus({ preventScroll: true });
    setPopup(undefined);
  }, controlsRef);
  useEffect(() => {
    if (!popup) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !controlsRef.current?.contains(event.target)) setPopup(undefined);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [popup]);
  useEffect(() => {
    if (!expanded) return;
    const restore = () => setViewerExpanded(false);
    window.addEventListener('aih-open-terminal', restore);
    window.addEventListener('aih-toggle-terminal', restore);
    return () => {
      window.removeEventListener('aih-open-terminal', restore);
      window.removeEventListener('aih-toggle-terminal', restore);
    };
  }, [expanded]);
  const normalizedQuery = showFileSearch ? query.trim() : '';
  const currentSearch = searchResult?.scope === workspaceScope && searchResult.query === normalizedQuery
    && searchResult.revision === refreshVersion ? searchResult : undefined;

  const refresh = async () => {
    if (!workspaceOperationTrusted || !workspace) return;
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    setTreeFailed(false);
    setGitFailed(false);
    const [tree, status] = await Promise.all([
      listFiles(workspace.cwd, '.', controller.signal),
      getGitStatus(workspace.cwd, controller.signal),
    ]);
    if (controller.signal.aborted || refreshAbortRef.current !== controller) return;
    refreshAbortRef.current = undefined;
    if (tree.success && tree.data) setListing(tree.data);
    else setTreeFailed(true);
    if (status.success && status.data) setGitSummary(status.data);
    else setGitFailed(true);
  };

  useEffect(() => {
    setExpandedPaths(new Set()); revealRequest.current = undefined;
    setPopup(undefined); setViewerExpanded(false); setShowPhoneReader(false); setManagement(undefined); dragEntry.current = undefined;
    uploadAbortRef.current?.abort();
    openFileAbortRef.current?.abort();
    refreshAbortRef.current?.abort();
    setUploadProgress(undefined);
    setLinkedDirectoryRequest(undefined);
    readEpoch.current++;
    publishTabs([]); setActivePath(''); setReading(false);
    setSelected(undefined);
    setListing(undefined);
    setGitSummary(undefined);
    setTreeFailed(false);
    setGitFailed(false);
    setDiff('');
    setDiffBinary(false);
    setDiffFailed(false);
    setSearchResult(undefined);
    setError('');
    return () => {
      readEpoch.current++;
      resizeCleanupRef.current?.();
      uploadAbortRef.current?.abort();
      openFileAbortRef.current?.abort();
      refreshAbortRef.current?.abort();
    };
  }, [workspaceScope]);
  useEffect(() => {
    if (!showExplorer) return;
    void refresh();
    return () => refreshAbortRef.current?.abort();
  }, [workspaceScope, showExplorer]);

  useEffect(() => {
    setSearchResult(undefined);
    if (!workspace || !workspaceOperationTrusted || !normalizedQuery) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchFiles(workspace.cwd, normalizedQuery, controller.signal).then(result => {
        if (controller.signal.aborted) return;
        const data = result.success ? result.data : undefined;
        setSearchResult({ scope: workspaceScope, query: normalizedQuery, revision: refreshVersion,
          files: data?.files.slice(0, FILE_SEARCH_ROWS) ?? [], failed: !data,
          limited: !!data && (data.truncated || data.files.length > FILE_SEARCH_ROWS) });
      });
    }, 180);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [normalizedQuery, workspaceScope, refreshVersion]);

  const uploadSelectedFiles = async (files: File[]) => {
    if (!workspace || !workspaceOperationTrusted || !files.length) return;
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setError('');
    const result = await uploadFiles(workspace.cwd, '.', files, {
      collision,
      signal: controller.signal,
      onProgress: progress => { if (!controller.signal.aborted && uploadAbortRef.current === controller) setUploadProgress(progress); },
    });
    if (controller.signal.aborted || uploadAbortRef.current !== controller) return;
    if (!result.success) {
      uploadAbortRef.current = undefined;
      setUploadProgress(undefined);
      setError(result.code === 'FILE_EXISTS' ? copy.uploadConflict(files.length === 1 ? files[0]?.name : undefined)
        : result.error || t('files.uploadFailed'));
      return;
    }
    await refresh();
    window.setTimeout(() => {
      if (!controller.signal.aborted && uploadAbortRef.current === controller) {
        uploadAbortRef.current = undefined; setUploadProgress(undefined);
      }
    }, 1_200);
  };

  const openFile = async (rawPath: string, requestedTab?: ViewerTab, requestedLine?: number, linkOrigin?: HTMLButtonElement, revealInExplorer = false) => {
    if (!workspace || !workspaceOperationTrusted || rawPath.length > 4096) return;
    selectFamilyTab?.(undefined);
    if (revealInExplorer) setCollapsed(false);
    // New explicit read admission retires old metadata before any response/import await.
    if (linkOrigin) setLinkedDirectoryRequest(undefined);
    setError('');
    const match = revealInExplorer ? rawPath.match(/^(.*?)(?:#L(\d+))?$/i) : undefined;
    const filePath = match?.[1] || rawPath;
    const line = requestedLine ?? (match?.[2] ? Number(match[2]) : undefined);
    // A phone drawer already owns its reader. Only tablet resume or the
    // resize handoff may promote it to the independent workspace pane.
    if (onResumeOverlay && drawerMode !== 'files') {
      onResumeOverlay();
      if (selected?.path === filePath && !line && (!requestedTab || requestedTab === viewerTab)) return;
      parkedScroll.current = undefined;
    }
    const previous = tabsRef.current.find(file => file.path === filePath);
    if (!previous && tabsRef.current.length >= 8) { setError(copy.limit); return; }
    const revealReader = () => {
      phoneFocus.current = !readerBack.current && (drawerMode === 'files' || (window.matchMedia?.(phoneLayout).matches ?? false));
      if (drawerMode === 'files') setDrawerReader(true);
      setShowPhoneReader(true);
    };
    // A symbolic link may need the still-focused explorer row to open its own dialog.
    if (!linkOrigin) revealReader();
    if (revealInExplorer) { setTab('files'); setQuery(''); }
    const targetTab = requestedTab ?? previous?.mode ?? 'source';
    publishTabs(previous ? tabsRef.current.map(file => file.path === filePath ? { ...file, mode: targetTab } : file)
      : [...tabsRef.current, { path: filePath, mode: targetTab }]);
    const generation = ++readEpoch.current;
    // A delayed read must not undo a newer explicit disclosure action.
    const directoryGeneration = directoryIntent.current;
    revealRequest.current = undefined;
    setActivePath(filePath);
    // Keep the focused Diff control mounted for the same file, not its old contents.
    if (targetTab !== 'diff' || selected?.path !== filePath) setSelected(undefined);
    setDiff(''); setDiffBinary(false); setDiffFailed(false); setReading(true);
    openFileAbortRef.current?.abort();
    const controller = new AbortController();
    openFileAbortRef.current = controller;
    setTargetLine(line);
    setViewerTab(targetTab);
    const [content, diffResult] = await Promise.all([
      getFileContent(workspace.cwd, filePath, controller.signal),
      targetTab === 'diff' ? getFileDiff(workspace.cwd, filePath, controller.signal) : Promise.resolve(undefined),
    ]);
    if (controller.signal.aborted || openFileAbortRef.current !== controller || generation !== readEpoch.current) return;
    openFileAbortRef.current = undefined;
    setReading(false);
    if (diffResult) {
      setDiffFailed(!diffResult.success);
      setDiff(diffResult.success ? diffResult.data?.diff ?? '' : '');
      setDiffBinary(Boolean(diffResult.success && diffResult.data?.binary));
    }
    const existingDraft = getFileDraft(workspace.cwd, filePath);
    if (content.data && (content.success || content.data.tooLarge)) {
      if (linkOrigin) revealReader();
      setSelected(content.data);
      setActivePath(content.data.path);
      if (directoryGeneration === directoryIntent.current) revealFile(content.data.path);
      publishTabs(tabsRef.current.map(file => file.path === filePath ? { ...file, path: content.data!.path } : file)
        .filter((file, index, files) => files.findIndex(other => other.path === file.path) === index));
    } else if (existingDraft && content.code !== 'FILE_READ_FORBIDDEN') {
      if (linkOrigin) revealReader();
      existingDraft.changed = true;
      setSelected(existingDraft.file);
    } else if (targetTab === 'diff' && diffResult?.success) {
      // Deleted and oversized files can still have a useful Git diff even when source content is unavailable.
      if (directoryGeneration === directoryIntent.current) revealFile(filePath);
      setSelected({
        path: filePath,
        name: filePath.split('/').pop() || filePath,
        size: 0,
        modifiedAt: '',
        language: 'text',
        binary: Boolean(diffResult.data?.binary),
      });
    } else {
      // First preserve ordinary in-root reads. A refused symbolic-link read only
      // opens source metadata while this explicit invoker still owns focus/lifetime.
      if (linkOrigin?.isConnected && document.activeElement === linkOrigin) {
        openLinkedDirectory(filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/')) : '.');
        return;
      }
      setSelected(undefined);
      setError(copy.readFailed);
    }
  };

  const closeFile = (filePath: string, closeButton?: HTMLButtonElement) => {
    if (workspace && !dropFileDraft(workspace.cwd, filePath, editCopy.discard)) return;
    const index = tabsRef.current.findIndex(file => file.path === filePath);
    const remaining = tabsRef.current.filter(file => file.path !== filePath);
    publishTabs(remaining);
    if (!remaining.length) {
      setViewerExpanded(false);
      setDrawerReader(false);
      setShowPhoneReader(false);
    }
    if (activePath === filePath) {
      revealRequest.current = undefined;
      readEpoch.current++; openFileAbortRef.current?.abort();
      setSelected(undefined); setReading(false); setActivePath(''); setError('');
      const next = remaining[Math.max(0, index - 1)];
      if (next) void openFile(next.path);
    }
    const generation = readEpoch.current;
    window.requestAnimationFrame(() => {
      if (generation !== readEpoch.current || (document.activeElement !== document.body && document.activeElement !== closeButton)) return;
      const target = fileTabList.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
        ?? explorerRef.current?.querySelector<HTMLButtonElement>('.panel-tabs button');
      target?.focus();
    });
  };
  const applyManagement = (action: FileAction, result: string) => {
    setManagement(undefined);
    if (!workspace) return;
    if (action.kind === 'mkdir') revealFile(result);
    else if (action.entry.path !== result || action.kind === 'delete') {
      const source = action.entry.path, destination = action.kind === 'delete' ? undefined : result;
      const project = workspace.cwd;
      const map = (name: string) => !underFilePath(name, source) ? name : destination ? destination + name.slice(source.length) : undefined;
      relocateFileDrafts(project, source, destination);
      const previous = tabsRef.current;
      publishTabs(previous.flatMap(file => {
        const path = map(file.path);
        return path ? [{ ...file, path }] : [];
      }).filter((file, index, files) => files.findIndex(other => other.path === file.path) === index));
      setExpandedPaths(paths => new Set([...paths].flatMap(name => map(name) ?? [])));
      if (destination) revealFile(destination);
      const current = activePath;
      if (underFilePath(current, source)) {
        readEpoch.current++; openFileAbortRef.current?.abort();
        setSelected(undefined); setReading(false); setActivePath('');
        const newPath = map(current), next = newPath ? tabsRef.current.find(file => file.path === newPath) : tabsRef.current[0];
        if (next) void openFile(next.path, next.mode);
        else setViewerExpanded(false);
      }
    }
    setRefreshVersion(value => value + 1);
    void refresh();
  };
  const selectMode = (mode: ViewerTab) => {
    setViewerTab(mode);
    publishTabs(tabsRef.current.map(file => file.path === activePath ? { ...file, mode } : file));
  };

  useEffect(() => {
    const openLinkedFile = (event: Event) => {
      const detail = (event as CustomEvent).detail as unknown;
      if (typeof detail === 'string') void openFile(detail.replace(/^\/+/, ''), undefined, undefined, undefined, true);
      else if (detail && typeof detail === 'object' && 'path' in detail && typeof detail.path === 'string') {
        void openFile(detail.path.replace(/^\/+/, ''), 'source', 'line' in detail && typeof detail.line === 'number' ? detail.line : undefined, undefined, true);
      }
    };
    window.addEventListener('aih-open-file', openLinkedFile);
    return () => window.removeEventListener('aih-open-file', openLinkedFile);
  }, [workspace?.cwd, workspaceOperationTrusted]); // The handler always targets the active workspace.

  useEffect(() => {
    if (reading || !selected || !workspace || !workspaceOperationTrusted) return;
    const controller = new AbortController();
    let current = true;
    const generation = readEpoch.current;
    void (async () => {
      try {
        for await (const event of streamFileChanges(workspace.cwd, selected.path, controller.signal)) {
          if (!current || generation !== readEpoch.current) return;
          if (event.type === 'connection.ready') continue;
          if (event.type === 'file.unavailable') {
            const editor = getFileDraft(workspace.cwd, selected.path);
            if (editor) { editor.changed = true; refreshEditor(value => value + 1); }
            else setSelected(undefined);
            setError(t('files.watchUnavailable'));
            setRefreshVersion(value => value + 1);
            await refresh();
            break;
          }
          const [content, nextDiff] = await Promise.all([
            getFileContent(workspace.cwd, selected.path, controller.signal),
            getFileDiff(workspace.cwd, selected.path, controller.signal),
          ]);
          if (!current || generation !== readEpoch.current) return;
          if (content.data && (content.success || content.data.tooLarge)) setSelected(content.data);
          else {
            const editor = getFileDraft(workspace.cwd, selected.path);
            if (editor && content.code !== 'FILE_READ_FORBIDDEN') { editor.changed = true; refreshEditor(value => value + 1); }
            else setSelected(undefined);
            setError(copy.readFailed);
          }
          if (nextDiff.success && nextDiff.data) {
            setDiff(nextDiff.data.diff);
            setDiffBinary(nextDiff.data.binary);
            setDiffFailed(false);
          }
          await refresh();
        }
      } catch {
        if (!controller.signal.aborted && generation === readEpoch.current) setError(t('files.watchUnavailable'));
      }
    })();
    return () => {
      current = false;
      controller.abort();
    };
  }, [reading, selected?.path, workspace?.cwd, workspaceOperationTrusted]); // Watch follows only the currently loaded file.

  useEffect(() => {
    if (!selected || !targetLine) return;
    const timer = window.setTimeout(() => document.getElementById(`source-line-${targetLine}`)?.scrollIntoView({ block: 'center' }), 0);
    return () => window.clearTimeout(timer);
  }, [selected, targetLine, viewerTab]);

  const mention = (filePath: string) => {
    if (!activeSessionId) return;
    const separator = draft && !draft.endsWith(' ') ? ' ' : '';
    setDraft(activeSessionId, `${draft}${separator}${quoteMention(filePath)} `);
  };

  const changedGroups = useMemo(() => {
    const groups = new Map<string, GitStatusFile[]>();
    for (const change of changes ?? []) {
      const separator = change.path.lastIndexOf('/');
      const group = separator < 0 ? '.' : change.path.slice(0, separator);
      groups.set(group, [...(groups.get(group) ?? []), change]);
    }
    return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [changes]);

  useLayoutEffect(() => {
    const rail = explorerHost?.closest('.sidebar');
    const resize = () => setViewerBounds({
      defaultWidth: Math.max(360, Math.min(640, Math.round(window.innerWidth * .42))),
      maxWidth: Math.max(300, Math.min(1200, window.innerWidth - Math.ceil(rail?.getBoundingClientRect().width ?? 0) - 420)),
    });
    resize();
    const observer = new ResizeObserver(resize);
    if (rail) observer.observe(rail);
    window.addEventListener('resize', resize);
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); };
  }, [explorerHost]);

  const resizeViewer = (width?: number, current = visibleViewerWidth) => {
    const next = width === undefined ? undefined : Math.max(300, Math.min(viewerMaxWidth, width));
    // An input against a temporary limit must not replace the preferred width.
    if (next === current) return current;
    setViewerWidth(next);
    try {
      if (next === undefined) localStorage.removeItem('ai-harness-reader-width');
      else localStorage.setItem('ai-harness-reader-width', String(next));
    } catch { /* Leave the in-memory preference available. */ }
    return next ?? Math.min(defaultWidth, viewerMaxWidth);
  };
  const beginResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    resizeCleanupRef.current?.();
    const { clientX, pointerId } = event;
    let applied = visibleViewerWidth;
    const move = (pointer: PointerEvent) => {
      if (pointer.pointerId === pointerId) {
        applied = resizeViewer(visibleViewerWidth + clientX - pointer.clientX, applied);
      }
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      resizeCleanupRef.current = undefined;
    };
    resizeCleanupRef.current = finish;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish, { once: true });
    window.addEventListener('pointercancel', finish, { once: true });
  };

  const downloadUrl = useMemo(() => workspace && selected
    ? `/api/files/download?cwd=${encodeURIComponent(workspace.cwd)}&path=${encodeURIComponent(selected.path)}`
    : '', [selected, workspace]);

  if (!workspace) return null;
  const closed = collapsed && <section role="region" aria-label={t('files.explorer')}
    className={explorerHost || hasExtensions ? 'workspace-explorer collapsed' : 'workspace-panel collapsed panel-open'}>
    <button ref={expandButton} onClick={() => { focusAfterExpand.current = true; setCollapsed(false); }} aria-label={t('files.expand')}><Icon name="chevron-down" /> <span className="collapsed-label">{t('files.files')}</span></button>
  </section>;
  if (closed && readerCollapsed && !extensionPanels && !hasTerminal) return !showExplorer ? null : explorerHost ? createPortal(closed, explorerHost) : closed;

  const shownEntries = listing?.entries.filter(entry => showHidden || !entry.hidden);
  const explorer = closed || <section ref={explorerRef} className="workspace-explorer" role="region" aria-label={t('files.explorer')} hidden={expanded || phoneReading}>
      <header ref={controlsRef} onBlurCapture={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setPopup(undefined);
      }}>
        <div className="panel-tabs">
          <button className={tab === 'files' ? 'active' : ''} aria-pressed={tab === 'files'} onClick={() => setTab('files')}>
            <Icon name="folder" /><span>{t('files.files')}</span>
          </button>
          <button className={tab === 'changes' ? 'active' : ''} aria-pressed={tab === 'changes'} onClick={() => setTab('changes')}>
            <Icon name="branch" /><span>{t('files.changes')}{!!changes?.length && <> <span className="change-count">({changes.length})</span></>}</span>
          </button>
        </div>
        <div className="panel-header-actions">
          {explorerHost && <button type="button" ref={fileSearchButton} disabled={!workspaceOperationTrusted}
            aria-label={t('files.search')} title={t('files.search')} aria-expanded={fileSearchOpen} aria-controls={`${tabId}-search`}
            onClick={() => fileSearchOpen ? closeFileSearch() : setFileSearchOpen(true)}><Icon name="search" /></button>}
          {workspaceOperationTrusted && listing?.manage && <NewExplorerFolder locale={locale}
            onClick={() => chooseManagement({ kind: 'mkdir', directory: '.' })} />}
          <button ref={refreshButton} disabled={!workspaceOperationTrusted} onClick={() => { setRefreshVersion(value => value + 1); setError(''); void refresh(); }} aria-label={t('files.refresh')}><Icon name="refresh" /></button>
          <button ref={uploadButton} disabled={!workspaceOperationTrusted} aria-disabled={uploadBusy || undefined}
            aria-label={t('files.upload')} aria-expanded={popup === 'upload'} aria-controls={popup === 'upload' ? `${tabId}-upload` : undefined}
            onClick={() => { if (!uploadBusy) setPopup(popup === 'upload' ? undefined : 'upload'); }}><Icon name="upload" /></button>
          <button ref={optionsButton} aria-label={copy.options} aria-expanded={popup === 'options'} aria-controls={popup === 'options' ? `${tabId}-options` : undefined}
            onClick={() => setPopup(popup === 'options' ? undefined : 'options')}><Icon name="more" /></button>
        </div>
        {popup === 'options' && <div className="file-tools-popup" id={`${tabId}-options`} role="group" aria-label={copy.options}>
          <label className="hidden-toggle"><input type="checkbox" checked={showHidden} disabled={!workspaceOperationTrusted}
            onChange={event => setShowHidden(event.target.checked)} /> {t('files.hidden')}</label>
          <button className="panel-linked-directories" onClick={() => {
            // The stable trigger owns the lazy modal, not this retiring menu item.
            optionsButton.current?.focus({ preventScroll: true }); setPopup(undefined); openLinkedDirectory('.');
          }}>{linkedDirectoryMessages(locale).title}</button>
          <button onClick={() => { setPopup(undefined); window.dispatchEvent(new Event('aih-open-terminal')); }}>{t('terminal.openFromFiles')}</button>
          {workspaceOperationTrusted && <button onClick={() => {
            optionsButton.current?.focus({ preventScroll: true }); setPopup(undefined);
            window.dispatchEvent(new CustomEvent('aih-open-terminal', { detail: { dock: true } }));
          }}>{locale.startsWith('fr') ? 'Ouvrir le terminal dans le dock inférieur' : 'Open terminal in lower dock'}</button>}
          <button onClick={() => { setPopup(undefined); setLinkedDirectoryRequest(undefined); setCollapsed(true); }}>{t('files.collapse')}</button>
          {onRequestClose && <button className="workspace-panel-close" onClick={onRequestClose}>{t('common.close')}</button>}
        </div>}
        {popup === 'upload' && <div className="file-tools-popup upload-options" id={`${tabId}-upload`} role="group" aria-label={t('files.upload')}>
          <p>{copy.destination}<code>{workspace.cwd}</code></p>
          <label>{t('files.collision')}
            <select value={collision} onChange={event => setCollision(event.target.value as typeof collision)}>
              <option value="reject">{t('files.collision.reject')}</option>
              <option value="rename">{t('files.collision.rename')}</option>
              <option value="overwrite">{t('files.collision.overwrite')}</option>
            </select>
          </label>
          <button type="button" onClick={() => uploadInput.current?.click()}>{copy.chooseFiles}</button>
        </div>}
      </header>
      <input ref={uploadInput} hidden type="file" multiple disabled={!workspaceOperationTrusted || uploadBusy} onChange={event => {
        const files = [...(event.target.files ?? [])];
        uploadButton.current?.focus({ preventScroll: true }); setPopup(undefined);
        if (files.length) void uploadSelectedFiles(files);
        event.target.value = '';
      }} />
      {linkedDirectoryFolder !== undefined && <LinkedDirectoryBoundary key={JSON.stringify([workspace.cwd, linkedDirectoryNavigation, linkedDirectoryFolder])}
        cwd={workspace.cwd} initialDirectory={linkedDirectoryFolder} onClose={() => setLinkedDirectoryRequest(undefined)} />}
      {!workspaceOperationTrusted ? <p className="panel-empty">{t('files.trustRequired')}</p> : (
        <>
          <div className="file-toolbar" id={`${tabId}-search`} hidden={!showFileSearch}>
            <input ref={fileSearchInput} type="search" value={query} onChange={event => setQuery(event.target.value)}
              onFocus={() => setFileSearchFocused(true)} onBlur={() => setFileSearchFocused(false)}
              placeholder={t('files.search')} aria-label={t('files.search')} />
            {query && <button onClick={() => {
              fileSearchInput.current?.focus({ preventScroll: true });
              setQuery('');
            }} aria-label={t('files.clearSearch')}><Icon name="close" /></button>}
          </div>
            {uploadProgress && <div className="upload-progress" role="status" aria-live="polite">
              <progress max={Math.max(1, uploadProgress.totalBytes)} value={uploadProgress.loadedBytes}
                aria-label={t('files.uploadProgress')} />
              <span>{t(`files.upload.${uploadProgress.phase}`, {
                percent: Math.min(100, Math.round(uploadProgress.loadedBytes / Math.max(1, uploadProgress.totalBytes) * 100)),
                completed: uploadProgress.completedFiles,
                total: uploadProgress.totalFiles,
              })}</span>
              {uploadProgress.phase !== 'complete' && <button onClick={() => {
                uploadAbortRef.current?.abort();
                uploadAbortRef.current = undefined;
                setUploadProgress(undefined);
                uploadButton.current?.focus();
              }}>{t('common.cancel')}</button>}
            </div>}
          {error && !readerReadFailed && <p className="panel-error" role="alert">{error}</p>}
          <div className="file-tree" onDragOver={event => {
            if (event.target === event.currentTarget && dragEntry.current && parentFilePath(dragEntry.current.path) !== '.') {
              event.preventDefault(); event.dataTransfer.dropEffect = 'move';
            }
          }} onDrop={event => {
            const entry = dragEntry.current;
            if (event.target !== event.currentTarget || !entry || parentFilePath(entry.path) === '.') return;
            event.preventDefault(); dragEntry.current = undefined;
            chooseManagement({ kind: 'move', entry, directory: '.' });
          }}>
            {showFileSearch && query && !normalizedQuery && <p className="panel-empty" role="status">{t('files.searchWhitespace')}</p>}
            {normalizedQuery ? !currentSearch ? <p className="panel-empty" role="status">{t('files.searchLoading')}</p>
              : currentSearch.failed ? <p className="panel-error" role="alert">{t('files.searchFailed')}</p> : <>
                {currentSearch.limited && <p className="panel-empty" role="status">{copy.searchLimited}</p>}
                {currentSearch.files.length ? <ul className="file-search-results">{currentSearch.files.map(file => <li key={file}>
                  <button onClick={() => void openFile(file)} aria-current={activePath === file ? 'true' : undefined}><Icon name="file" /> <span>{file}</span></button>
                  <button onClick={() => mention(file)} aria-label={`${t('files.mention')} ${file}`}>@</button>
                </li>)}</ul> : !currentSearch.limited && <p className="panel-empty" role="status">{t('files.searchEmpty')}</p>}
              </> : tab === 'files' ? <>
                {treeFailed && <p className="panel-error" role="alert">{listing ? copy.treeStale : t('files.loadFailed')}</p>}
                {!listing && !treeFailed && <p className="panel-empty" role="status">{copy.treeLoading}</p>}
                {listing?.truncated && <p className="panel-empty" role="status">{copy.folderLimited}</p>}
                {shownEntries?.length ? <ul>{shownEntries.map(entry => <FileNode key={entry.path} entry={entry} cwd={workspace.cwd}
                  depth={0} onOpen={(path, origin) => void openFile(path, 'source', undefined, origin)} onMention={mention} showHidden={showHidden}
                  activePath={activePath} expandedPaths={expandedPaths} onToggle={toggleDirectory} refreshVersion={refreshVersion} onReveal={revealRow}
                  onManage={chooseManagement} dragEntry={dragEntry} onLinkedDirectory={path => openLinkedDirectory(path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '.')} />)}</ul>
                  : listing && !listing.truncated && !treeFailed && <p className="panel-empty" role="status">
                    {listing.entries.length ? copy.hiddenOnly : t('files.empty')}
                  </p>}
              </> : <>
                {gitFailed && <p className="panel-error" role="alert">{changedGroups.length ? copy.changesStale : copy.changesFailed}</p>}
                {!gitSummary && !gitFailed && <p className="panel-empty" role="status">{copy.changesLoading}</p>}
                {gitSummary?.repository && changedGroups.length > 0 && <div className="git-summary"><span>+{gitSummary.additions}</span><span>−{gitSummary.deletions}</span></div>}
                {changedGroups.map(([group, files]) => <section className="change-group" key={group}>
                  <h3 title={group}>{group === '.' ? copy.root : group}</h3>
                  <ul>{files.map(change => <li key={change.path} className="change-row">
                    <button onClick={() => void openFile(change.path, 'diff')} title={change.path} aria-current={activePath === change.path ? 'true' : undefined}
                      aria-description={copy.status[change.status]}>
                      <b className={`git-badge ${change.status}`} title={copy.status[change.status] ?? change.status}>{gitBadge(change.status)}</b>
                      <span>{change.path.slice(group === '.' ? 0 : group.length + 1)}</span>
                      {(change.additions !== undefined || change.deletions !== undefined) && (
                        <small><i>+{change.additions ?? 0}</i> <em>−{change.deletions ?? 0}</em></small>
                      )}
                    </button>
                    <button onClick={() => mention(change.path)} aria-label={`${t('files.mention')} ${change.path}`}>@</button>
                  </li>)}</ul>
                </section>)}
                {gitSummary && !changedGroups.length && !gitFailed && <p className="panel-empty" role="status">
                  {gitSummary.repository ? copy.unchanged : t('files.notRepository')}
                </p>}
              </>}
          </div>
        </>
      )}

    </section>;

  return <>
    {isOpen && workspaceOperationTrusted && management?.scope === managementScope && <FileManagementDialog
      key={managementScope} cwd={workspace.cwd} locale={locale} action={management.action} restoreFocus={refreshButton}
      canMove={destination => !hasFileDraftsBelow(workspace.cwd, destination)}
      onDone={result => applyManagement(management.action, result)} onClose={() => {
        setManagement(undefined); setRefreshVersion(value => value + 1); void refresh();
      }} />}
    {showExplorer && explorerHost && createPortal(explorer, explorerHost)}
    {tabletOverlay && <div className="tablet-reader-backdrop" aria-hidden="true" onClick={hideOverlay} />}
    <div ref={panelRef} hidden={!panelVisible}
      className={panelVisible ? `workspace-panel panel-open ${readerVisible && (!phone || phoneReading) ? 'viewer-open' : ''} ${phoneReading ? 'phone-reading' : ''} ${drawerReading ? 'drawer-reading' : ''} ${expanded ? 'viewer-expanded' : ''} ${explorerHost ? 'split' : ''} ${explorerHost && !readerVisible ? 'reader-empty' : ''}` : undefined}
      style={readerVisible ? { flexBasis: `${visibleViewerWidth}px`, width: `${visibleViewerWidth}px` } : undefined}>
      {showExplorer && !explorerHost && explorer}
      <aside className="workspace-reader" aria-label={copy.reader} hidden={!readerVisible || (phone && !phoneReading)}>
      <div ref={readerSurface} className="reader-surface" role={readerModal ? 'dialog' : undefined}
        aria-modal={readerModal || undefined} aria-label={readerModal ? paneName : undefined} tabIndex={readerModal ? -1 : undefined}>
      {readerVisible && !expanded && <div className="panel-resizer" role="separator" aria-orientation="vertical"
        tabIndex={0} aria-valuemin={300} aria-valuemax={viewerMaxWidth} aria-valuenow={visibleViewerWidth}
        aria-label={familyVisible ? locale.startsWith('fr') ? 'Redimensionner le panneau du workspace' : 'Resize workspace pane' : t('files.resize')} onPointerDown={beginResize} onDoubleClick={() => resizeViewer()} onKeyDown={event => {
          const step = event.shiftKey ? 32 : 12;
          const width = event.key === 'ArrowLeft' ? visibleViewerWidth + step
            : event.key === 'ArrowRight' ? visibleViewerWidth - step
              : event.key === 'Home' ? 300 : event.key === 'End' ? viewerMaxWidth : undefined;
          if (width === undefined && event.key !== 'Enter') return;
          event.preventDefault(); resizeViewer(width);
        }} />}
      {(expanded || phoneReading) && error && !readerReadFailed && <p className="panel-error" role="alert">{error}</p>}
      {(hasReader || shared) && <div className="open-file-tabs">
        {phoneReading && !terminalSelected && !expanded && showExplorer && <button className="reader-back" ref={readerBack} type="button" onClick={backToFiles}>
          <Icon name="arrow-left" /> {locale.startsWith('fr') ? 'Retour aux fichiers' : 'Back to files'}
        </button>}
        <div ref={fileTabList} role="tablist"
          aria-label={shared ? locale.startsWith('fr') ? 'Onglets du workspace' : 'Workspace tabs' : copy.tabs}>
        {openedFiles.map((file, index) => <button key={file.path} role="tab" id={`${tabId}-${index}`} aria-selected={!familyVisible && activePath === file.path}
            aria-controls={`${tabId}-panel`} data-active-file={activePath === file.path || undefined} tabIndex={!familyVisible && activePath === file.path ? 0 : -1}
            title={file.path} onClick={() => {
              if (familyVisible && activePath === file.path) { setShowPhoneReader(true); selectFamilyTab?.(undefined); }
              else void openFile(file.path);
            }} onKeyDown={event => {
              if (event.key === 'Delete') { event.preventDefault(); closeFile(file.path); return; }
              const next = event.key === 'ArrowRight' ? (index + 1) % openedFiles.length
                : event.key === 'ArrowLeft' ? (index + openedFiles.length - 1) % openedFiles.length
                  : event.key === 'Home' ? 0 : event.key === 'End' ? openedFiles.length - 1 : undefined;
              if (next === undefined) return;
              event.preventDefault(); document.getElementById(`${tabId}-${next}`)?.focus();
              void openFile(openedFiles[next].path);
            }}>{file.path}</button>)}
        {shared && <>
          <span className="workspace-tab-slot" ref={terminalTabs} />
          <span className="workspace-tab-slot" ref={sideTabs} />
          <span className="workspace-tab-slot" ref={childTab} />
          <span className="workspace-tab-slot" ref={extensionTabs} />
        </>}
        </div>
        {(familyVisible || hasFiles) && <button ref={maximizeButton} data-autofocus data-family={familyVisible || undefined}
          className="pane-maximize" onClick={() => setViewerExpanded(value => !value)} aria-pressed={expanded}
          disabled={!familyVisible && !selected && !expanded} aria-label={paneWidthControl}><Icon name={expanded ? 'minimize' : 'maximize'} /></button>}
        {hasFiles && <>
          {tabletOverlay && <button type="button" onClick={hideOverlay} aria-label={copy.hideReader}><Icon name="panels" /></button>}
          <button disabled={familyVisible} aria-label={`${copy.close} ${activePath}`} onClick={event => closeFile(activePath, event.currentTarget)}><Icon name="close" /></button>
        </>}
      </div>}
      {shared && <div ref={familyPane} className="workspace-family-pane" hidden={!familyVisible} />}
      {!selected && activePath && <section hidden={familyVisible} role="tabpanel" id={`${tabId}-panel`}
        aria-labelledby={`${tabId}-${openedFiles.findIndex(file => file.path === activePath)}`}>
        {reading ? <p className="panel-empty" role="status">{copy.loading}</p>
          : readerReadFailed && <p className="panel-error" role="alert">{error}</p>}
      </section>}
      {selected && workspaceOperationTrusted && (
        <section className="file-viewer" hidden={familyVisible} role="tabpanel" id={`${tabId}-panel`}
          aria-labelledby={`${tabId}-${openedFiles.findIndex(file => file.path === activePath)}`}>
          <header>
            <div className="viewer-file-info">
              <code className="viewer-path" tabIndex={0} title={selected.path}>{selected.path}</code>
              <div className="viewer-meta">{selected.language} · {selected.lineCount ?? '—'} {t('files.lines')} · {formatBytes(selected.size)}</div>
            </div>
            {!currentDraft && <nav aria-label={copy.modes}>
              <button disabled={reading} className={viewerTab === 'source' ? 'active' : ''} aria-pressed={viewerTab === 'source'} onClick={() => selectMode('source')}>{t('files.source')}</button>
              <button disabled={reading} className={viewerTab === 'preview' ? 'active' : ''} aria-pressed={viewerTab === 'preview'} onClick={() => selectMode('preview')}>{t('files.preview')}</button>
              <button aria-disabled={reading || undefined} className={viewerTab === 'diff' ? 'active' : ''} aria-pressed={viewerTab === 'diff'}
                onClick={() => { if (!reading) void openFile(selected.path, 'diff'); }}>{t('files.diff')}</button>
            </nav>}
            {!reading && !currentDraft && <FileSourceActions key={selected.path} file={selected} downloadUrl={downloadUrl}>
              {viewerTab === 'source' && selected.edit && <button type="button" ref={editButton} aria-label={editCopy.edit}
                disabled={!('base' in selected.edit)} title={'reason' in selected.edit ? editCopy.reasons[selected.edit.reason] : editCopy.edit}
                onClick={() => {
                  if (startFileDraft(workspace.cwd, selected)) refreshEditor(value => value + 1);
                  else setError(editCopy.limit);
                }}><Icon name="edit" /></button>}
              {canWrap && <button type="button" aria-label={copy.wrap} aria-pressed={wrapLines} title={copy.wrap}
                onClick={() => setWrapPreference(!wrapLines)}>
                <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M4 5h16M4 11h13a3 3 0 0 1 0 6h-4m2-2-2 2 2 2M4 17h5" />
                </svg>
              </button>}
              <button type="button" aria-label={t('files.mention')} title={t('files.mention')} onClick={() => mention(selected.path)}>@</button>
            </FileSourceActions>}
          </header>
          <div ref={viewerContent} className="viewer-content">
            {reading ? <p className="panel-empty" role="status">{copy.loading}</p>
              : currentDraft ? (!familyVisible && <FileTextEditor key={JSON.stringify([workspace.cwd, selected.path])}
                cwd={workspace.cwd} file={selected} draft={currentDraft} locale={locale} onDone={reload => {
                  refreshEditor(value => value + 1);
                  const epoch = readEpoch.current + (reload ? 1 : 0);
                  void (reload ? openFile(selected.path, 'source') : Promise.resolve()).then(() => {
                    window.requestAnimationFrame(() => {
                      if (epoch === readEpoch.current && document.activeElement === document.body) editButton.current?.focus();
                    });
                  });
                }} />)
              : viewerTab === 'diff' ? diffFailed ? <p className="panel-error" role="alert">{copy.diffFailed}</p>
              : diffBinary ? <p className="panel-empty">{t('files.binaryDiff')}</p> : <DiffView diff={diff} emptyLabel={copy.unchanged} wrap={wrapLines} />
              : selected.tooLarge ? viewerTab === 'source' && selected.sourcePageable !== false ? <Suspense fallback={<p role="status">{copy.loading}</p>}>
                <PagedSource key={JSON.stringify([workspace.cwd, selected.path, selected.modifiedAt, selected.size])}
                  cwd={workspace.cwd} path={selected.path} size={selected.size} modifiedAt={selected.modifiedAt}
                  french={locale === 'fr'} reopen={() => void openFile(selected.path, 'source')} />
              </Suspense> : <p className="panel-empty">{t('files.tooLarge')}</p>
                : viewerTab === 'preview' ? <FilePreview key={JSON.stringify([selected.path, selected.modifiedAt, selected.size])} file={selected} cwd={workspace.cwd} downloadUrl={downloadUrl} />
                  : selected.binary ? <p className="panel-empty">{t('files.binary')}</p>
                    : <SourceView key={selected.path} path={selected.path} content={selected.content ?? ''} language={selected.language} targetLine={targetLine} wrap={wrapLines} />}
          </div>
        </section>
      )}
      </div>
      </aside>
    </div>
  </>;
}

function FileSourceActions({ file, downloadUrl, children }: { file: WorkspaceFileContent; downloadUrl: string; children: ReactNode }) {
  const { t, locale } = useI18n();
  const { copy, copyStatus } = useTranscriptCopy();
  const messages = filePreviewMessages(locale);
  return <>
    <div className="viewer-actions">
      {children}
      <button type="button" disabled={file.binary || file.tooLarge} aria-label={t('chat.copy')} title={t('chat.copy')} onClick={() => void copy(file.content ?? '')}>
        <Icon name={copyStatus === 'copied' ? 'check' : 'copy'} />
      </button>
      <a href={downloadUrl} download aria-label={t('files.download')} title={t('files.download')}><Icon name="download" /></a>
    </div>
    <small role="status" className="file-copy-status">{copyStatus === 'copied' ? messages.sourceCopied
      : copyStatus === 'failed' ? messages.sourceCopyFailed : null}</small>
  </>;
}

function SourceView({ path, content, language, targetLine, wrap }: { path: string; content: string; language: string; targetLine?: number; wrap: boolean }) {
  const grammar = sourceGrammar(path);
  const [formatted, setFormatted] = useState<{ source: string; lines: SourceToken[][] }>();
  useEffect(() => {
    if (!grammar || !canHighlightSource(content) || typeof Worker === 'undefined') return;
    let worker: Worker | undefined;
    let deadline: number | undefined;
    const stop = () => {
      window.clearTimeout(start);
      window.clearTimeout(deadline);
      worker?.terminate();
      worker = undefined;
    };
    // Render the literal source first and skip worker creation for a retired effect.
    const start = window.setTimeout(() => {
      try {
        worker = new Worker(new URL('./source-highlight.worker.ts', import.meta.url), { type: 'module' });
        deadline = window.setTimeout(stop, 2_000);
        worker.onmessage = ({ data }: MessageEvent<SourceToken[][] | undefined>) => {
          if (worker && data) setFormatted({ source: content, lines: data });
          stop();
        };
        worker.onerror = event => { event.preventDefault(); stop(); };
        worker.postMessage({ source: content, grammar });
      } catch { stop(); }
    }, 0);
    return stop;
  }, [content, grammar]);
  const highlighted = formatted?.source === content ? formatted.lines : undefined;
  return <pre className={`source-view language-${language}${wrap ? ' wrap-lines' : ''}`}>{content.split('\n').map((line, index) => {
    const lineNumber = index + 1;
    return <span id={`source-line-${lineNumber}`} className={targetLine === lineNumber ? 'target-line' : ''} key={lineNumber}>
      <i>{lineNumber}</i><code>{highlighted && line ? highlighted[index]?.map(([text, tone], part) =>
        tone ? <span className={`syntax-${tone}`} key={part}>{text}</span> : text) : line || ' '}</code>
    </span>;
  })}</pre>;
}

function DiffView({ diff, emptyLabel, wrap }: { diff: string; emptyLabel: string; wrap: boolean }) {
  if (!diff) return <p className="panel-empty">{emptyLabel}</p>;
  return <pre className={`diff-view${wrap ? ' wrap-lines' : ''}`}>{diff.split('\n').map((line, index) => (
    <span className={line.startsWith('+') && !line.startsWith('+++') ? 'added'
      : line.startsWith('-') && !line.startsWith('---') ? 'removed'
        : line.startsWith('@@') ? 'hunk' : ''} key={index}>{line}{'\n'}</span>
  ))}</pre>;
}

function FilePreview({ file, cwd, downloadUrl }: { file: WorkspaceFileContent; cwd: string; downloadUrl: string }) {
  const { t, locale } = useI18n();
  const copy = filePreviewMessages(locale);
  if (/\.(pdf|docx)$/i.test(file.path)) return <DocumentPreview cwd={cwd} path={file.path} />;
  if (/\.html?$/i.test(file.path) && !file.binary) return <DocumentPreview cwd={cwd} path={file.path} htmlSource={file.content ?? ''} />;
  if (/\.(csv|tsv)$/i.test(file.path) && !file.binary) {
    try {
      const rows = parseDelimited(file.content ?? '', /\.tsv$/i.test(file.path) ? '\t' : ',');
      if (!rows.length) return <p className="panel-empty">{copy.empty}</p>;
      const columns = Math.max(...rows.map(row => row.length));
      return <div className="delimited-preview"><table aria-label={copy.table}>
        <thead><tr>{Array.from({ length: columns }, (_, index) => <th scope="col" key={index}>{rows[0][index] || `#${index + 1}`}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((row, index) => <tr key={index}>{Array.from({ length: columns }, (_, column) => <td key={column}>{row[column] ?? ''}</td>)}</tr>)}</tbody>
      </table></div>;
    } catch (error) { return <p className="panel-error" role="alert">{error instanceof DelimitedPreviewError && error.reason === 'limit' ? copy.tableLimit : copy.tableInvalid}</p>; }
  }
  if (/\.(png|jpe?g|gif|webp|svg)$/i.test(file.path)) return <img src={downloadUrl} alt={file.name} />;
  if (/\.(mp3|wav|ogg|m4a)$/i.test(file.path)) return <audio src={downloadUrl} controls />;
  if (/\.(mp4|webm|mov)$/i.test(file.path)) return <video src={downloadUrl} controls />;
  if (file.binary) return <p className="panel-empty">{t('files.binary')}</p>;
  if (/\.(md|mdx|markdown)$/i.test(file.path)) {
    const source = file.content ?? '';
    const frontmatter = source.match(/^---\n([\s\S]*?)\n---\n?/);
    return <article className="markdown-preview">
      {frontmatter && <details className="frontmatter-card"><summary>{copy.frontmatter}</summary><pre>{frontmatter[1]}</pre></details>}
      <MarkdownContent content={frontmatter ? source.slice(frontmatter[0].length) : source} />
    </article>;
  }
  return <div className="text-preview">{(file.content ?? '').split('\n').map((line, index) => <p key={index}>{line || <br />}</p>)}</div>;
}

function gitBadge(status: string): string {
  return ({ modified: 'M', added: 'A', deleted: 'D', conflict: '!', untracked: 'U', renamed: 'R', changed: '•' } as Record<string, string>)[status] ?? status.slice(0, 1).toUpperCase();
}

function formatBytes(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

export default WorkspacePanel;
