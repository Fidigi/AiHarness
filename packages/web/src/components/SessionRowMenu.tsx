import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { Icon } from './Icon';
import './session-row-copy.css';

/** Presentation only. Painting outside the list must not escape the Sidebar focus boundary. */
export default function SessionRowMenu({ inactive, resetKey, title, children }: {
  inactive: boolean; resetKey: string | boolean; title: string; children: (dismiss: () => void) => ReactNode;
}) {
  const { locale } = useI18n(), location = useLocation(), id = useId();
  const label = locale.startsWith('fr') ? 'Actions de conversation' : 'Conversation actions';
  const [open, setOpen] = useState(false), [owner, setOwner] = useState<HTMLElement | null>(null);
  const popover = useRef<HTMLDivElement>(null), invoker = useRef<HTMLButtonElement>(null), heading = useRef<HTMLParagraphElement>(null);
  const dismiss = () => { if (popover.current?.matches(':popover-open')) popover.current.hidePopover(); };
  useEffect(() => { setOwner(invoker.current?.closest<HTMLElement>('.sidebar') ?? null); }, []);
  useEffect(() => {
    const element = popover.current;
    const toggled = (event: Event) => {
      const opened = (event as ToggleEvent).newState === 'open'; setOpen(opened);
      if (opened && element && invoker.current) {
        const rowTitle = invoker.current.closest('.session-row')?.querySelector('.session-title-text');
        if (heading.current) heading.current.hidden = !rowTitle || rowTitle.scrollWidth <= rowTitle.clientWidth;
        const rect = invoker.current.getBoundingClientRect();
        element.style.left = `${Math.round(Math.max(8, Math.min(rect.right - element.offsetWidth, innerWidth - element.offsetWidth - 8)))}px`;
        element.style.top = `${Math.round(Math.max(8, Math.min(rect.bottom + 4, innerHeight - element.offsetHeight - 8)))}px`;
        (element.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? element).focus();
      }
    };
    element?.addEventListener('toggle', toggled);
    return () => { element?.removeEventListener('toggle', toggled); };
  }, [owner]);
  useEffect(dismiss, [inactive, resetKey, location.key, location.pathname, location.search, location.hash]);
  useEscapeLayer(open, 'menu', dismiss, popover);
  const menu = <div id={id} ref={popover} popover="auto" tabIndex={-1} className="session-row-copy-menu" role="menu" aria-label={label}
    onKeyDown={event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'));
      const index = items.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    }}>
    <p ref={heading} hidden>{title}</p>
    {children(dismiss)}
  </div>;
  return <div className="session-row-copy">
    <button type="button" ref={invoker} disabled={!owner || inactive} aria-label={label} title={label}
      aria-haspopup="menu" aria-expanded={open} aria-controls={id} popoverTarget={id}><Icon name="more" /></button>
    {owner ? createPortal(menu, owner) : menu}
  </div>;
}
