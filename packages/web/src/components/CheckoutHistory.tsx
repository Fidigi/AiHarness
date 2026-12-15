import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { getSessionMessages, type SessionMessagePage } from '../services/api';
import CheckoutRecovery from './CheckoutRecovery';
import { registerFeatureLocaleMessages } from '../i18n/registry';

registerFeatureLocaleMessages({
  en: { 'chat.missingCheckout': 'Checkout not found. Conversation history is read-only:' },
  fr: { 'chat.missingCheckout': 'Répertoire de travail introuvable. L’historique est en lecture seule :' },
});

type Cursor = { before?: string; around?: string };

// A journal read is not workspace admission. Never mount file actions, a composer or a run stream.
export default function CheckoutHistory({ cwd }: { cwd: string }) {
  const { id } = useParams<{ id: string }>(), location = useLocation(), navigate = useNavigate();
  const { t } = useI18n();
  const [cursor, setCursor] = useState<Cursor>(() => {
    let around = location.hash.slice(1);
    try { around = decodeURIComponent(around); } catch { /* An invalid anchor must not select the tail instead. */ }
    return around ? { around } : {};
  });
  const [frame, setFrame] = useState<{ cursor: Cursor; page?: SessionMessagePage }>();
  const anchor = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void getSessionMessages(id, { ...cursor, limit: 80, expectedCwd: cwd, signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setFrame({ cursor, page: data?.source?.id === id && data.source.cwd === cwd
        && (!cursor.around || data.messages.some(message => message.id === cursor.around)) ? data : undefined });
    });
    return () => controller.abort();
  }, [id, cwd, cursor]);
  useEffect(() => { anchor.current?.scrollIntoView({ block: 'center' }); }, [frame]);
  const latest = () => location.hash ? navigate({ pathname: location.pathname, search: location.search, hash: '' }, { replace: true }) : setCursor({});
  if (frame?.cursor !== cursor) return <p role="status">{t('common.loading')}…</p>;
  const page = frame.page;
  if (!page) return <section><p role="alert">{t('chat.sessionUnavailable')}</p>
    {(cursor.before || cursor.around) && <button type="button" onClick={latest}>{t('chat.latestMessages')}</button>}</section>;
  return <section className="chat-view checkout-history">
    <header><h2>{page.source?.title || t('sidebar.untitled')}</h2>
      <p role="status">{t('chat.missingCheckout')} <code>{cwd}</code></p>
      {page.source?.recoveryRoot && id && <CheckoutRecovery key={JSON.stringify([id, cwd])} id={id} cwd={cwd} />}
      {page.nextBefore && <button type="button" onClick={() => setCursor({ before: page.nextBefore })}>{t('chat.loadEarlier')}</button>}
      {(cursor.before || cursor.around) && <button type="button" onClick={latest}>{t('chat.latestMessages')}</button>}</header>
    <div className="messages-container">{page.messages.map(message =>
      <article className={`message ${message.role}`} key={message.id} ref={message.id === cursor.around ? anchor : undefined}
        aria-current={message.id === cursor.around ? 'location' : undefined}>
        <strong>{message.role === 'tool' && message.name || t(`chat.role.${message.role}`)}</strong>
        <div className="message-content" style={{ whiteSpace: 'pre-wrap' }}>{message.content}</div>
      </article>)}</div>
  </section>;
}
