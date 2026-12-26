import type { ManualCompactionQueue, QueuedAgentMessage } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import './pending-messages.css';

type Row = ManualCompactionQueue['rows'][number];

export default function PendingMessages({ steer, followUp, onRecall, onClear, disabled }: {
  steer: Row[];
  followUp?: QueuedAgentMessage[];
  onRecall: (row: Row) => void;
  onClear?: () => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const sections = [[t('chat.steerQueue'), steer], ...(followUp ? [[t('chat.followUpQueue'), followUp] as const] : [])] as const;
  return <div className="agent-queues" role="region" aria-label={t('chat.queues')}>
    {sections.map(([label, queue]) => <section key={label}>
      <strong>{label}: {queue.length}</strong>
      {queue.map(message => <button key={message.id} title={t('chat.recallQueued')} disabled={disabled}
        onClick={() => onRecall(message)}>{message.content}</button>)}
    </section>)}
    {onClear && <button className="clear-queues" onClick={onClear}>{t('chat.clearQueues')}</button>}
  </div>;
}
