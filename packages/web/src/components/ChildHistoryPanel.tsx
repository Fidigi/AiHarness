import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { WorkspaceTabHosts } from './WorkspacePanelBoundary';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { getSessionMessages, type SessionMessagePage } from '../services/api';
import { SessionLink } from './session-links';
import { Icon } from './Icon';
import TranscriptOutput from './TranscriptOutput';
import PaneMessageCopy from './PaneMessageCopy';
import PaneReasoning from './PaneReasoning';
import ProcessBlock from './ProcessBlockBoundary';
import ToolProgressBoundary from './ToolProgressBoundary';
import { paneToolResult } from './pane-tool-result';
import './side-chat.css';

// Snapshot only: selecting a family member must never mount a second run owner.
export default function ChildHistoryPanel({ childId, parentId, cwd, reasoningOpen, close, workspaceTabs, visible = true, show }: {
  childId: string; parentId: string; cwd: string; reasoningOpen: boolean; close: () => void;
  workspaceTabs?: WorkspaceTabHosts; visible?: boolean; show?: () => void;
}) {
  const paneId = useId();
  const { t, locale } = useI18n();
  const title = locale.startsWith('fr') ? 'Historique de l’agent enfant' : 'Child agent history';
  const pane = useRef<HTMLElement>(null), dismiss = useRef<HTMLButtonElement>(null), latest = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ before?: string }>({});
  const [frame, setFrame] = useState<{ position: typeof position; page?: SessionMessagePage }>();
  const { before } = position;
  useEscapeLayer(visible, 'navigation', () => {
    if (workspaceTabs && !pane.current?.contains(document.activeElement)
      && !workspaceTabs.child.contains(document.activeElement)) return false;
    close(); return true;
  }, pane);
  useEffect(() => { dismiss.current?.focus(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    // StrictMode can retire this effect immediately. Don't dispatch a read for that abandoned mount.
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      const { data } = await getSessionMessages(childId, { before, expectedCwd: cwd, expectedParentId: parentId, signal: controller.signal });
      if (!controller.signal.aborted) setFrame({ position, page: data?.source?.id === childId && data.source.cwd === cwd ? data : undefined });
    });
    return () => controller.abort();
  }, [childId, parentId, cwd, position, before]);
  const page = frame?.position === position ? frame.page : undefined;
  const childTitle = page?.source?.title;
  const content = <aside ref={pane} id={paneId} className="side-chat-panel child-history-panel" aria-label={title}
    hidden={!visible} inert={!visible || undefined}>
    <header>
      <div>{childTitle ? <><small>{title}</small><h2 title={childTitle}>{childTitle}</h2></> : <strong>{title}</strong>}</div>
      {page && <SessionLink sessionId={childId} cwd={cwd} aria-label={t('subagents.open')}>
        <span>{t('subagents.open')}</span>
        <span className="child-details-compact">{locale.startsWith('fr') ? 'Détail' : 'Details'}</span>
      </SessionLink>}
      <button ref={dismiss} onClick={close} aria-label={t('common.close')} title={t('common.close')}><Icon name="close" /></button>
    </header>
    {(before || frame?.position.before || frame?.page?.nextBefore) && <div className="side-history-controls">
      <button type="button" disabled={!page?.nextBefore} onClick={() => {
        setPosition({ before: page?.nextBefore }); latest.current?.focus();
      }}>{t('chat.loadEarlier')}</button>
      <button ref={latest} type="button" aria-disabled={!before} onClick={() => {
        if (before) setPosition({});
      }}>{t('chat.latestMessages')}</button>
    </div>}
    {frame?.position !== position ? <p role="status">{t('common.loading')}…</p>
      : !page ? <p role="alert">{t(before ? 'chat.historyLoadFailed' : 'chat.sessionUnavailable')}</p>
      : <div role="log" aria-label={title} aria-live="off" className="side-chat-history">{page.messages.map(message => {
        const output = paneToolResult(message, t);
        return <article key={message.id} data-message-role={message.role}>
          <strong>{message.role === 'tool' && message.name || t(`chat.role.${message.role}`)}</strong>
          {message.role === 'tool' && message.name && message.name !== 'codemode' && message.toolCallId && <ToolProgressBoundary
            terminal value={message.metadata?.toolProgress} toolCallId={message.toolCallId} toolName={message.name} />}
          <PaneReasoning message={message} open={reasoningOpen} t={t} />
          {output && <ProcessBlock {...output} />}
          <TranscriptOutput message={message} text={output ? undefined : message.content} t={t} diagramScope={childId} />
          {(message.role === 'user' || message.role === 'assistant') && message.content && <PaneMessageCopy text={message.content} />}
        </article>;
      })}</div>}
  </aside>;
  if (!workspaceTabs) return content;
  return <>
    {createPortal(<button type="button" role="tab" tabIndex={visible ? 0 : -1} aria-controls={paneId}
      aria-selected={visible} title={childTitle ?? title} onClick={show}><Icon name="bot" /> {childTitle ?? title}</button>, workspaceTabs.child)}
    {createPortal(content, workspaceTabs.pane)}
  </>;
}
