import { useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { TerminalComponentInput, TerminalComponentSnapshot } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import type { ExtensionWidget } from '../services/api';
import { useFocusTrap } from '../hooks/useFocusTrap';
import ExtensionInteractionBoundary from './ExtensionInteractionBoundary';
import { ComponentKeyboard } from './ExtensionInteractionDialog';
import WebComponentFrame from './WebComponentFrame';
import { loadPanel, type FamilyTab, type WorkspaceTabHosts } from './WorkspacePanelBoundary';
import './terminal-component-surface.css';

type Action = (id: string, input: Partial<TerminalComponentInput>, signal?: AbortSignal) => Promise<void>;
type Props = { sessionId: string; frames: TerminalComponentSnapshot[]; blocking?: TerminalComponentSnapshot; interactionCount: number;
  restoreFocusRef: RefObject<HTMLTextAreaElement | null>; inlineHost: RefObject<HTMLDivElement | null>; followTool?: RefObject<boolean>;
  canRestoreFocus(): boolean; onAction: Action; onFailure(): void };

function ComponentSurface({ request, sessionId, restoreFocusRef, inlineHost, followTool, canRestoreFocus, onAction, onFailure, waitingCount = 0 }: Omit<Props, 'frames' | 'blocking' | 'interactionCount'> & { waitingCount?: number;
  request: TerminalComponentSnapshot;
}) {
  const { t, locale } = useI18n();
  const [fallback, setFallback] = useState<'manual' | 'failed'>(), [error, setError] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const placement = request.web?.placement;
  const panel = placement === 'panel';
  const isolated = !!placement && !fallback && !request.web?.unavailable;
  const fr = locale.startsWith('fr');
  const fallbackMessage = fallback === 'manual' ? (fr ? 'Rendu natif actif.' : 'Native fallback active.')
    : fallback === 'failed' || request.web?.unavailable ? (fr ? 'Carte Web indisponible. Le rendu natif reste utilisable.' : 'Web card unavailable. The native fallback is still available.') : undefined;
  const close = async (signal?: AbortSignal) => {
    try { await onAction(request.id, { cancelled: true }, signal); } catch { setError(true); onFailure(); }
  };
  useFocusTrap(isolated && placement === 'float', dialog, () => { void close(); }, restoreFocusRef);

  useLayoutEffect(() => {
    const host = inlineHost.current, log = host?.parentElement;
    if (!followTool?.current || !isolated || placement !== 'tool' || !host || !log) return;
    // The portal mounts after the message update. Its sandbox reports its size later.
    const follow = () => { if (followTool.current) log.scrollTop = log.scrollHeight; };
    const observer = new ResizeObserver(follow);
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const stop = () => {
      observer.disconnect();
      for (const type of inputs) log.removeEventListener(type, stop, true);
    };
    for (const type of inputs) log.addEventListener(type, stop, { capture: true, passive: true });
    follow();
    observer.observe(host);
    // Composer and toolbar reflow can shrink the log without resizing the card.
    observer.observe(log);
    return stop;
  }, [followTool, inlineHost, isolated, placement]);

  if (!isolated && !panel) return <ExtensionInteractionBoundary
    request={{ id: request.id, kind: 'custom', title: request.title, message: fallbackMessage, output: request.output, createdAt: request.createdAt }}
    waitingCount={waitingCount} locale={locale} restoreFocusRef={restoreFocusRef} canRestoreFocus={canRestoreFocus} componentPending={request.revision === 0}
    componentInput={keys => onAction(request.id, { keys })} onResolve={async (_result, signal) => close(signal)} t={t} />;

  const content = <>
    {!panel && <header><h3 id={`web-component-${request.id}`}>{request.title}</h3>
      {waitingCount > 0 && <p className="extension-waiting" role="status">{t('chat.extensionInteraction.waiting', { count: waitingCount })}</p>}
    </header>}
    <div className="extension-web-body">
      {isolated ? request.revision > 0 ? <WebComponentFrame sessionId={sessionId} request={request} loadingLabel={t('common.loading')}
        onFallback={() => setFallback('failed')} onEscape={placement === 'float' ? () => { void close(); } : undefined}
        onIntent={(webMessage, revision, signal) => onAction(request.id, { webMessage, revision }, signal)} />
        : <p className="extension-web-status" role="status">{t('common.loading')}…</p> : <>
        {fallbackMessage && <p className="extension-web-status" role="status">{fallbackMessage}</p>}
        <pre className="extension-output">{request.output}</pre>
        <ComponentKeyboard title={request.title} send={keys => onAction(request.id, { keys })}
          cancel={() => void close()} errorText={t('chat.extensionInteractionFailed')} disabled={request.revision === 0} />
      </>}
      {error && <p className="extension-web-status" role="alert">{t('chat.extensionInteractionFailed')}</p>}
    </div>
    <footer>
      {isolated && <button type="button" onClick={() => setFallback('manual')}>{fr ? 'Utiliser le rendu natif' : 'Use native fallback'}</button>}
      <button type="button" data-autofocus onClick={() => void close()}>{t(panel ? 'common.close' : 'common.cancel')}</button>
    </footer>
  </>;
  if (placement === 'float') return createPortal(<div className="extension-web-scrim">
    <div className="extension-web-surface" ref={dialog} role="dialog" aria-modal="true" tabIndex={-1}
      aria-labelledby={`web-component-${request.id}`}>{content}</div>
  </div>, document.body);
  const section = <section className="extension-web-surface" id={panel ? `web-pane-${request.id}` : undefined}
    data-tool-call={request.web?.toolCallId} role={panel ? 'tabpanel' : 'region'} aria-label={request.title}>{content}</section>;
  return placement === 'tool' && inlineHost.current ? createPortal(section, inlineHost.current) : section;
}

export function ExtensionWidgets({ rows }: { rows: ExtensionWidget[] }) {
  const { t } = useI18n();
  return <aside className="extension-widgets" aria-label={t('chat.extensionWidgets')}>
    {rows.map(widget => <details key={`${widget.extensionId}:${widget.name}`}>
      <summary>{widget.name}</summary><pre>{widget.content}</pre>
    </details>)}
  </aside>;
}

export default function TerminalComponentSurface({ frames, blocking, interactionCount, workspaceTabs, familyTab,
  selectFamilyTab, extensionScope, setExtensionView, ...props }: Props & {
  workspaceTabs?: WorkspaceTabHosts; familyTab?: FamilyTab; selectFamilyTab?: (tab: FamilyTab) => void;
  extensionScope?: string; setExtensionView?: Dispatch<SetStateAction<string | undefined>>;
}) {
  const { locale } = useI18n();
  const [active, setActive] = useState<string>();
  const panels = frames.filter(frame => frame.web?.placement === 'panel');
  const shown = panels.find(item => item.id === active) ?? panels.at(-1);
  const [unavailable, setUnavailable] = useState(false);
  const [wide, setWide] = useState(() => matchMedia('(min-width: 960px)').matches);
  const [surface] = useState(() => document.createElement('div'));
  const dock = useRef<HTMLElement>(null);
  const moveBefore = (surface as HTMLElement & { moveBefore?(node: Element, before: Element | null): void }).moveBefore;
  const desktop = wide && !!extensionScope && !unavailable;
  const hasPanels = panels.length > 0;
  const seen = useRef<string[]>([]);
  useLayoutEffect(() => {
    const media = matchMedia('(min-width: 960px)');
    const resize = () => setWide(media.matches);
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  useLayoutEffect(() => () => {
    setExtensionView?.(view => view === extensionScope ? undefined : view);
  }, [extensionScope, hasPanels, setExtensionView]);
  useLayoutEffect(() => {
    if (!desktop || !hasPanels || !setExtensionView) return;
    let live = true;
    // Reuse the Files asset gate; if loading fails, keep the existing inline surface.
    void loadPanel().then(() => { if (live) setExtensionView(extensionScope); }, () => { if (live) setUnavailable(true); });
    return () => { live = false; };
  }, [desktop, extensionScope, hasPanels, setExtensionView]);
  useLayoutEffect(() => {
    const newest = panels.at(-1)?.id;
    const fresh = newest && !seen.current.includes(newest);
    if (fresh) setActive(newest);
    if (desktop && newest && (fresh || !familyTab && workspaceTabs
      && !workspaceTabs.extension.parentElement?.querySelector('[data-active-file]'))) selectFamilyTab?.('extension');
    seen.current = panels.map(item => item.id);
  });

  const visible = !desktop || familyTab === 'extension';
  useLayoutEffect(() => () => surface.remove(), [surface]);
  useLayoutEffect(() => {
    if (!moveBefore || !hasPanels) return;
    const parent = (desktop && workspaceTabs?.pane) || dock.current;
    if (!parent?.isConnected) return;
    surface.className = desktop ? 'workspace-extension' : 'extension-inline-host';
    surface.hidden = !visible;
    if (surface.parentElement === parent) return;
    // Unlike appendChild, a connected move preserves the sandbox browsing context.
    if (surface.isConnected) moveBefore.call(parent, surface, null);
    else parent.append(surface);
  }, [desktop, hasPanels, moveBefore, surface, visible, workspaceTabs]);
  const select = (id: string) => {
    setActive(id);
    if (desktop) selectFamilyTab?.('extension');
  };
  const tabs = panels.map(item => <button key={item.id} id={`web-tab-${item.id}`} type="button" role="tab"
    aria-selected={visible && item === shown} aria-controls={item === shown ? `web-pane-${item.id}` : undefined}
    tabIndex={visible && item === shown ? 0 : -1} onClick={() => select(item.id)} onKeyDown={desktop ? undefined : event => {
      const index = panels.indexOf(item);
      const next = event.key === 'ArrowLeft' ? (index - 1 + panels.length) % panels.length
        : event.key === 'ArrowRight' ? (index + 1) % panels.length
          : event.key === 'Home' ? 0 : event.key === 'End' ? panels.length - 1 : undefined;
      if (next === undefined) return;
      event.preventDefault(); const target = panels[next]!;
      select(target.id); document.getElementById(`web-tab-${target.id}`)?.focus();
    }}>{item.title}</button>);
  const content = shown && <ComponentSurface key={shown.id} request={shown} {...props} />;
  return <>
    {blocking && <ComponentSurface key={blocking.id} request={blocking} {...props}
      waitingCount={Math.max(0, frames.length - panels.length + interactionCount - 1)} />}
    {shown && <>
      {(!desktop || moveBefore) && <aside ref={dock} className="extension-web-dock" hidden={desktop}>
        {!desktop && <div role="tablist" aria-label={locale.startsWith('fr') ? 'Panneaux des extensions' : 'Extension panels'}>{tabs}</div>}
        {!moveBefore && content}
      </aside>}
      {desktop && workspaceTabs && createPortal(tabs, workspaceTabs.extension)}
      {moveBefore ? createPortal(content, surface) : desktop && workspaceTabs && createPortal(
        <div className="workspace-extension" hidden={!visible}>{content}</div>, workspaceTabs.pane)}
    </>}
  </>;
}
