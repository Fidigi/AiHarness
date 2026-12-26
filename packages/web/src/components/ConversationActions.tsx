import { useRef, useState } from 'react';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';
import { registerFeatureLocaleMessages } from '../i18n/registry';
import './conversation-actions.css';

registerFeatureLocaleMessages({
  en: { 'chat.moreActions': 'More conversation actions', 'chat.openActionPanel': 'Open panel: {panel}' },
  fr: { 'chat.moreActions': 'Autres actions de conversation', 'chat.openActionPanel': 'Panneau ouvert : {panel}' },
});

export type TopPanel = 'branches' | 'context' | 'info' | 'map' | 'agents';

export default function ConversationActions({ active, toggle, closeTop, previous, next, navigation, side, sideOpen, map }: {
  active?: TopPanel; closeTop: () => void; toggle: (panel: TopPanel) => void; previous?: () => void; next?: () => void;
  navigation: boolean; side?: () => void; sideOpen: boolean; map: boolean;
}) {
  const { t } = useI18n();
  const [more, setMore] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = active === 'branches' ? t('session.branches') : active === 'context' ? t('chat.context')
    : active === 'info' ? t('session.info') : active === 'map' ? t('chat.minimap') : undefined;
  const close = () => { setMore(false); trigger.current?.focus(); };
  useEscapeLayer(more, 'menu', close, trigger);
  const action = (label: string, icon: Parameters<typeof Icon>[0]['name'], run?: () => void, expanded?: boolean) =>
    <button type="button" className="toolbar-button" disabled={!run} aria-label={label} aria-expanded={expanded}
      onClick={() => { if (more) close(); run?.(); }}><Icon name={icon} />
      {more && <span className="conversation-action-label" aria-hidden="true">{label}</span>}
    </button>;
  return <div className="conversation-actions" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setMore(false);
  }}>
    <button type="button" className="conversation-more" aria-label={t('chat.moreActions')} aria-controls="conversation-actions-list"
      aria-expanded={more} aria-description={panel ? t('chat.openActionPanel', { panel }) : undefined}
      ref={trigger} onClick={() => { if (!more) closeTop(); setMore(!more); }}>
      <Icon name="more" />{panel && <span className="conversation-panel-mark" aria-hidden="true" />}
    </button>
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
