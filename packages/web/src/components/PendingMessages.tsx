import type { ManualCompactionQueue, QueuedAgentMessage } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import './pending-messages.css';

type Row = ManualCompactionQueue['rows'][number];

export default function PendingMessages({ steer, followUp, onRecall, onClear, disabled }: {
  steer: Row[];
  followUp?: QueuedAgentMessage[];
  onRecall: (row: Row) => void;
  onClear?: (source: HTMLButtonElement) => void;
  disabled?: boolean;
}) {
  const { t, locale } = useI18n();
  const label = followUp ? t('chat.queues') : locale === 'fr' ? 'Messages en attente de compaction' : 'Messages parked during compaction';
  const sections = followUp ? [[t('chat.steerQueue'), steer], [t('chat.followUpQueue'), followUp]] as const : [];
  const recall = (message: Row, kind?: string) => <button key={message.id} type="button" title={t('chat.recallQueued')} disabled={disabled}
    onClick={() => onRecall(message)}>{kind && <small className="queued-kind" aria-hidden="true">{kind}</small>}{message.content}</button>;
  return <div className="agent-queues" role="region" aria-label={t('chat.queues')}>
    <header><span>{label} · {steer.length + (followUp?.length ?? 0)}</span>
      {onClear && <button className="clear-queues" type="button" onClick={event => onClear(event.currentTarget)}>{t('chat.clearQueues')}</button>}
    </header>
    <div className="agent-queue-rows">
      {followUp ? sections.map(([title, queue]) => <section key={title}>
        <strong>{title}: {queue.length}</strong>
        {queue.map((message, index) => recall(message, index === 0 ? `${title}: ${queue.length}` : undefined))}
      </section>) : <section>{steer.map(message => recall(message))}</section>}
    </div>
  </div>;
}
