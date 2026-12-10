import { useEffect, useRef, useState } from 'react';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { getSessionMessages, type SessionMessagePage } from '../services/api';
import { SessionLink } from './session-links';
import { Icon } from './Icon';
import TranscriptOutput from './TranscriptOutput';
import './side-chat.css';

// Snapshot only: selecting a family member must never mount a second run owner.
export default function ChildHistoryPanel({ childId, parentId, cwd, close }: {
  childId: string; parentId: string; cwd: string; close: () => void;
}) {
  const { t, locale } = useI18n();
  const title = locale.startsWith('fr') ? 'Historique de l’agent enfant' : 'Child agent history';
  const pane = useRef<HTMLElement>(null), dismiss = useRef<HTMLButtonElement>(null);
  const [before, setBefore] = useState<string>(), [frame, setFrame] = useState<{ before?: string; page?: SessionMessagePage }>();
  useEscapeLayer(true, 'navigation', close, pane);
  useEffect(() => { dismiss.current?.focus(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    void getSessionMessages(childId, { before, expectedCwd: cwd, expectedParentId: parentId, signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setFrame({ before, page: data?.source?.id === childId && data.source.cwd === cwd ? data : undefined });
    });
    return () => controller.abort();
  }, [childId, parentId, cwd, before]);
  const page = frame?.before === before ? frame?.page : undefined;
  const childTitle = page?.source?.title;
  return <aside ref={pane} className="side-chat-panel child-history-panel" aria-label={title}>
    <header>
      <div>{childTitle ? <><small>{title}</small><h2 title={childTitle}>{childTitle}</h2></> : <strong>{title}</strong>}</div>
      {page && <SessionLink sessionId={childId} cwd={cwd}>{t('subagents.open')}</SessionLink>}
      <button ref={dismiss} onClick={close} aria-label={t('common.close')} title={t('common.close')}><Icon name="close" /></button>
    </header>
    {!frame || frame.before !== before ? <p role="status">{t('common.loading')}…</p> : !page ? <p role="alert">{t('chat.sessionUnavailable')}</p> : <>
      {page.nextBefore && <button onClick={() => setBefore(page.nextBefore)}>{t('chat.loadEarlier')}</button>}
      {before && <button onClick={() => setBefore(undefined)}>{t('chat.latestMessages')}</button>}
      <div role="log" aria-label={title} aria-live="off" className="side-chat-history">{page.messages.map(message => <article key={message.id}>
        <strong>{message.role === 'tool' && message.name || t(`chat.role.${message.role}`)}</strong>
        <TranscriptOutput message={message} text={message.content} t={t} diagramScope={childId} />
      </article>)}</div></>}
  </aside>;
}
