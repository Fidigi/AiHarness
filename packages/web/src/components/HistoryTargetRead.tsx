import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../hooks/useI18n';
import { getSessionMessages, type SessionMessagePage } from '../services/api';
import './transcript-recovery.css';

/** A linked history window is a read, not a new conversation or turn. */
export default function HistoryTargetRead({ id, target, view, owner, onPage, setLoading, latest }: {
  id: string; target: string; view: string; owner: { current: string };
  onPage: (id: string, page: SessionMessagePage) => void; setLoading: (loading: boolean) => void; latest: () => void;
}) {
  const { t, locale } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string>();
  const panel = useRef<HTMLDivElement>(null);
  const releaseFocus = () => {
    if (panel.current?.contains(document.activeElement)) panel.current.closest('main')?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    queueMicrotask(() => {
      if (controller.signal.aborted || owner.current !== view) return;
      void getSessionMessages(id, { around: target, limit: 80, signal: controller.signal }).then(({ success, data, error }) => {
        if (controller.signal.aborted || owner.current !== view) return;
        if (success && Array.isArray(data?.messages) && data.messages.some(message => message.id === target)) {
          releaseFocus();
          onPage(id, data);
        } else setError(error ?? '');
        setLoading(false);
      });
    });
    return () => controller.abort();
  }, [attempt, id, onPage, owner, setLoading, target, view]);

  const pending = error === undefined;
  const fr = locale === 'fr';
  return <div ref={panel} className="history-target-read">
    {pending ? <p role="status">{fr ? 'Chargement du message lié…' : 'Loading linked message…'}</p>
      : <p role="alert">{error || t('chat.historyLoadFailed')}</p>}
    {(!pending || attempt > 0) && <div className="transcript-recovery-actions">
      <button type="button" aria-disabled={pending} onClick={() => {
        if (pending) return;
        setError(undefined);
        setAttempt(value => value + 1);
      }}>{fr ? 'Réessayer' : 'Retry'}</button>
      <button type="button" onClick={() => { releaseFocus(); latest(); }}>{t('chat.latestMessages')}</button>
    </div>}
  </div>;
}
