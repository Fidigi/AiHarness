import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';
import './settings-row-actions.css';

// A responsive disclosure only. The existing controls retain their action and focus ownership.
export function SettingsRowActions({ target, className, presented, children }: {
  target: string; className: string; presented: boolean; children: ReactNode;
}) {
  const { locale } = useI18n();
  const id = useId(), trigger = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false), [focused, setFocused] = useState(false);
  const open = presented && expanded;
  useEffect(() => { if (!presented) setExpanded(false); }, [presented]);
  useEscapeLayer(open && focused, 'menu', () => {
    setExpanded(false); trigger.current?.focus({ preventScroll: true });
  }, trigger);
  const label = locale.startsWith('fr') ? `Plus d’actions pour ${target}` : `More actions for ${target}`;
  return <div className={`${className} settings-row-actions`} role="group" aria-label={target}
    data-open={open || undefined} onFocusCapture={() => setFocused(true)}
    onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
    }}>
    <button ref={trigger} type="button" className="settings-row-more" aria-label={label}
      aria-controls={id} aria-expanded={open} onClick={() => setExpanded(!open)}><Icon name="more" /></button>
    <div id={id} className="settings-row-commands">{children}</div>
  </div>;
}
