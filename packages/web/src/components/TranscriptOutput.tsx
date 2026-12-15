import type { Message } from '@ai-harness/core';
import type { TranslationFunction } from '../i18n/types';
import MarkdownContent from './MarkdownContent';

/** Render the supplied display text and canonical attachments, never dispatch a turn. */
export default function TranscriptOutput({ message, text, t, diagramScope, suppressTextOnly }: {
  message: Pick<Message, 'role' | 'blocks'>; text?: string; t: TranslationFunction; diagramScope?: string; suppressTextOnly?: boolean;
}) {
  const images = message.blocks?.filter(block => block.type === 'image') ?? [];
  if ((!text || suppressTextOnly) && !images.length) return null;
  return <section className="message-output" aria-label={message.role === 'assistant' ? t('chat.response') : undefined}>
    {text && <MarkdownContent content={text} transcript keepLineBreaks={message.role === 'user'} diagramScope={diagramScope} />}
    {images.map((block, index) => <a className="message-image" href={block.url} target="_blank" rel="noopener noreferrer" key={`image-${index}`}>
      <img src={block.url} alt={block.name || t('chat.attachments')} loading="lazy" />
    </a>)}
  </section>;
}
