import { useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { TerminalComponentInput, TerminalComponentSnapshot } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { useFocusTrap } from '../hooks/useFocusTrap';
import ExtensionInteractionBoundary from './ExtensionInteractionBoundary';
import { ComponentKeyboard } from './ExtensionInteractionDialog';
import WebComponentFrame from './WebComponentFrame';
import './terminal-component-surface.css';

type Action = (id: string, input: Partial<TerminalComponentInput>, signal?: AbortSignal) => Promise<void>;
type Props = { sessionId: string; frames: TerminalComponentSnapshot[]; blocking?: TerminalComponentSnapshot; interactionCount: number;
  restoreFocusRef: RefObject<HTMLTextAreaElement | null>; inlineHost: RefObject<HTMLDivElement | null>;
  canRestoreFocus(): boolean; onAction: Action; onFailure(): void };

function ComponentSurface({ request, sessionId, restoreFocusRef, inlineHost, canRestoreFocus, onAction, onFailure, waitingCount = 0 }: Omit<Props, 'frames' | 'blocking' | 'interactionCount'> & { waitingCount?: number;
  request: TerminalComponentSnapshot;
}) {
  const { t, locale } = useI18n();
  const [fallback, setFallback] = useState(false), [error, setError] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const placement = request.web?.placement;
  const panel = placement === 'panel';
  const isolated = !!placement && !fallback && !request.web?.unavailable;
  const close = async (signal?: AbortSignal) => {
    try { await onAction(request.id, { cancelled: true }, signal); } catch { setError(true); onFailure(); }
  };
  useFocusTrap(isolated && placement === 'float', dialog, () => { void close(); }, restoreFocusRef);

  if (!isolated && !panel) return <ExtensionInteractionBoundary
    request={{ id: request.id, kind: 'custom', title: request.title, output: request.output, createdAt: request.createdAt }}
    waitingCount={waitingCount} locale={locale} restoreFocusRef={restoreFocusRef} canRestoreFocus={canRestoreFocus} componentPending={request.revision === 0}
    componentInput={keys => onAction(request.id, { keys })} onResolve={async (_result, signal) => close(signal)} t={t} />;

  const content = <>
    {!panel && <h3 id={`web-component-${request.id}`}>{request.title}</h3>}
    {isolated ? request.revision > 0 && <WebComponentFrame sessionId={sessionId} request={request}
      onFallback={() => setFallback(true)} onEscape={placement === 'float' ? () => { void close(); } : undefined}
      onIntent={(webMessage, revision, signal) => onAction(request.id, { webMessage, revision }, signal)} /> : <>
      <pre className="extension-output">{request.output}</pre>
      <ComponentKeyboard title={request.title} send={keys => onAction(request.id, { keys })}
        cancel={() => void close()} errorText={t('chat.extensionInteractionFailed')} disabled={request.revision === 0} />
    </>}
    {error && <p role="alert">{t('chat.extensionInteractionFailed')}</p>}
    <footer>
      {isolated && <button type="button" onClick={() => setFallback(true)}>{locale.startsWith('fr') ? 'Utiliser le rendu natif' : 'Use native fallback'}</button>}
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

export default function TerminalComponentSurface({ frames, blocking, interactionCount, ...props }: Props) {
  const { locale } = useI18n();
  const [active, setActive] = useState<string>();
  const panels = frames.filter(frame => frame.web?.placement === 'panel');
  const shown = panels.find(item => item.id === active) ?? panels.at(-1);
  return <>
    {blocking && <ComponentSurface key={blocking.id} request={blocking} {...props}
      waitingCount={Math.max(0, frames.length - panels.length + interactionCount - 1)} />}
    {shown && <aside className="extension-web-dock">
      <div role="tablist" aria-label={locale.startsWith('fr') ? 'Panneaux des extensions' : 'Extension panels'}>
        {panels.map(item => <button key={item.id} id={`web-tab-${item.id}`} type="button" role="tab" aria-selected={item === shown}
          aria-controls={item === shown ? `web-pane-${item.id}` : undefined} tabIndex={item === shown ? 0 : -1} onClick={() => setActive(item.id)}
          onKeyDown={event => {
            const index = panels.indexOf(item);
            const next = event.key === 'ArrowLeft' ? (index - 1 + panels.length) % panels.length
              : event.key === 'ArrowRight' ? (index + 1) % panels.length : undefined;
            if (next === undefined) return;
            event.preventDefault(); const target = panels[next]!;
            setActive(target.id); document.getElementById(`web-tab-${target.id}`)?.focus();
          }}>{item.title}</button>)}
      </div>
      <ComponentSurface key={shown.id} request={shown} {...props} />
    </aside>}
  </>;
}
