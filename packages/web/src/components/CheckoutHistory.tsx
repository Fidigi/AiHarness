import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { getSession, type ApiSession } from '../services/api';

import { registerFeatureLocaleMessages } from '../i18n/registry';

registerFeatureLocaleMessages({
  en: { 'chat.missingCheckout': 'Checkout not found. Recent conversation history is read-only:' },
  fr: { 'chat.missingCheckout': 'Répertoire de travail introuvable. L’historique récent est en lecture seule :' },
});

// A journal read is not workspace admission. Do not mount chat, file actions or a run stream.
export default function CheckoutHistory({ cwd }: { cwd: string }) {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const [session, setSession] = useState<ApiSession | null>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void getSession(id, 80, controller.signal).then(result => {
      if (!controller.signal.aborted) setSession(result.success && result.data?.id === id && result.data.cwd === cwd ? result.data : null);
    });
    return () => controller.abort();
  }, [id, cwd]);
  if (session === undefined) return <p role="status">{t('common.loading')}…</p>;
  if (!session) return <p role="alert">{t('chat.sessionUnavailable')}</p>;
  return <section className="chat-view">
    <header><h2>{session.title || t('sidebar.untitled')}</h2>
      <p role="status">{t('chat.missingCheckout')} <code>{cwd}</code></p></header>
    <div className="messages-container">{session.messages.filter(message => message.role === 'user' || message.role === 'assistant').map(message =>
      <article className={`message ${message.role}`} key={message.id}>
        <strong>{t(message.role === 'user' ? 'chat.role.user' : 'chat.role.assistant')}</strong>
        <div className="message-content" style={{ whiteSpace: 'pre-wrap' }}>{message.content}</div>
      </article>)}</div>
  </section>;
}
