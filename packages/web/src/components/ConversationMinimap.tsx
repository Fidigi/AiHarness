import { Fragment } from 'react';
import type { Message } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';
import MarkdownContent from './MarkdownContent';
import './conversation-minimap.css';

export default function ConversationMinimap({ id, messages, total, gaps, current, close, bottom, select, displayToolName }: {
  id: string;
  messages: Message[];
  total: number;
  gaps: ReadonlySet<string>;
  current?: string;
  close: () => void;
  bottom: () => void;
  select: (messageId: string) => void;
  displayToolName: (name: string) => string;
}) {
  const { t } = useI18n();
  return <aside className="conversation-minimap" aria-label={t('chat.minimap')}>
    <header>
      <strong>{t('chat.minimap')}</strong>
      <span>{t('chat.historyLoaded', { loaded: messages.length, total })}</span>
      <button onClick={close} aria-label={t('common.close')}><Icon name="close" /></button>
    </header>
    <nav>
      {messages.map(message => {
        const tool = message.blocks?.find(block => block.type === 'tool_call' || block.type === 'tool_result');
        const kind = tool ? 'tool' : message.role;
        const role = t(`chat.role.${kind}`);
        const toolName = tool && (tool.name || message.name);
        const preview = tool
          ? `${t(tool.type === 'tool_call' ? 'chat.toolCall' : 'chat.toolResult')}${toolName ? `: ${displayToolName(toolName)}` : ''}`
          : message.content.replace(/\s+/g, ' ').slice(0, 44) || role;
        return <Fragment key={`minimap:${message.id}`}>
          {gaps.has(message.id) && <span className="minimap-gap" aria-label={t('chat.historyGap')}>⋯</span>}
          <button className={`minimap-entry ${kind}`} onClick={() => select(message.id)}
            aria-current={current === message.id ? 'location' : undefined} title={tool ? preview : undefined}>
            <span aria-hidden="true" />
            {!tool && <span className="sr-only">{role}: </span>}
            <small>{!tool && ['user', 'assistant'].includes(message.role)
              ? <MarkdownContent content={message.content} compact keepLineBreaks={message.role === 'user'} />
              : preview}</small>
          </button>
        </Fragment>;
      })}
    </nav>
    <footer>
      <button onClick={bottom}>{t('chat.latestMessages')}</button>
      <a href={`/api/sessions/${encodeURIComponent(id)}/export?format=json`} download>{t('session.export')}</a>
    </footer>
  </aside>;
}
