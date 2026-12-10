import type { Message } from '@ai-harness/core';
import type { TranslationFunction } from '../i18n/types';
import ProcessBlock from './ProcessBlockBoundary';

export default function PaneReasoning({ message, open, t }: {
  message: Pick<Message, 'id' | 'role' | 'blocks'>; open: boolean; t: TranslationFunction;
}) {
  if (message.role !== 'assistant') return null;
  return message.blocks?.map((block, index) => block.type === 'reasoning' && !block.redacted && block.text.trim()
    ? <ProcessBlock className="reasoning-block" key={index} summary={t('chat.reasoning')}
      content={block.text} defaultOpen={open} filename={`reasoning-${message.id}.txt`} t={t} /> : null);
}
