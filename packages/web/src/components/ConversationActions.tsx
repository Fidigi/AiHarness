import { useRef, useState } from 'react';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';
import { registerFeatureLocaleMessages } from '../i18n/registry';
import './conversation-actions.css';

registerFeatureLocaleMessages({ en: { 'chat.moreActions': 'More conversation actions' }, fr: { 'chat.moreActions': 'Autres actions de conversation' } });

export type TopPanel = 'branches' | 'context' | 'info' | 'map' | 'agents';

export default function ConversationActions({ active, toggle, closeTop, previous, next, navigation, side, sideOpen, map }: {
  active?: TopPanel; closeTop: () => void; toggle: (panel: TopPanel) => void; previous?: () => void; next?: () => void;
  navigation: boolean; side?: () => void; sideOpen: boolean; map: boolean;
}) {
  const { t } = useI18n();
  const [more, setMore] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setMore(false); trigger.current?.focus(); };
  useEscapeLayer(more, 'menu', close, trigger);
  const action = (label: string, icon: Parameters<typeof Icon>[0]['name'], run?: () => void, expanded?: boolean) =>
    <button type="button" className="toolbar-button" disabled={!run} aria-label={label} aria-expanded={expanded}
      onClick={() => { if (more) close(); run?.(); }}><Icon name={icon} /></button>;
  return <div className="conversation-actions" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setMore(false);
  }}>
    <button type="button" className="conversation-more" aria-label={t('chat.moreActions')} aria-controls="conversation-actions-list"
      aria-expanded={more} ref={trigger} onClick={() => { if (!more) closeTop(); setMore(!more); }}><Icon name="more" /></button>
    <nav id="conversation-actions-list" className="conversation-actions-list" aria-label={t('chat.mobileActions')} data-open={more}>
      {navigation && <div role="group" aria-label={t('session.navigation')} className="session-navigation">
        {action(t('session.previous'), 'arrow-left', previous)}{action(t('session.next'), 'arrow-right', next)}
      </div>}
      {side && action(t('side.title'), 'conversation', side, sideOpen)}
      {action(t('session.branches'), 'branch', () => toggle('branches'), active === 'branches')}
      {action(t('chat.context'), 'file', () => toggle('context'), active === 'context')}
      {action(t('session.info'), 'info', () => toggle('info'), active === 'info')}
      {map && action(t('chat.minimap'), 'map', () => toggle('map'), active === 'map')}
    </nav>
  </div>;
}
