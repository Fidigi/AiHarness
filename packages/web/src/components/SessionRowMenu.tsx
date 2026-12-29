import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { keyboardComposing, registerEscapeLayer } from '../services/escape-stack';
import { Icon } from './Icon';
import './session-row-copy.css';

/** Presentation only. Painting outside the list must not escape the Sidebar focus boundary. */
export default function SessionRowMenu({ inactive, resetKey, title, label: customLabel, children, onDismiss, onOpen, project }: {
  inactive: boolean; resetKey: string | boolean; title: string; label?: string; project?: boolean; onDismiss?: () => void; onOpen?: () => void; children: (dismiss: () => void) => ReactNode;
}) {
  const { t, locale } = useI18n(), location = useLocation(), id = useId();
  const label = customLabel ?? (locale.startsWith('fr') ? 'Actions de conversation' : 'Conversation actions');
  const [open, setOpen] = useState(false), [owner, setOwner] = useState<HTMLElement | null>(null);
  const popover = useRef<HTMLDivElement>(null), invoker = useRef<HTMLButtonElement>(null);
  const dismiss = () => {
    const layer = popover.current;
    if (!layer?.matches(':popover-open')) return;
    const restore = layer.contains(document.activeElement) || document.activeElement === document.body;
    layer.hidePopover();
    if (restore && !inactive) requestAnimationFrame(() => {
      const target = invoker.current;
      if (target?.isConnected && !target.disabled && !target.closest('[inert], [hidden]')
        && !layer.matches(':popover-open') && document.activeElement === document.body) target.focus({ preventScroll: true });
    });
  };
  const latestDismiss = useRef(dismiss), dismissCallback = useRef(onDismiss), openCallback = useRef(onOpen);
  latestDismiss.current = dismiss; dismissCallback.current = onDismiss; openCallback.current = onOpen;
  useEffect(() => { setOwner(invoker.current?.closest<HTMLElement>('.sidebar') ?? null); }, []);
  useEffect(() => {
    const element = popover.current;
    if (!element) return;
    // A visible popover owns Escape even before its queued toggle event.
    let release: (() => void) | undefined;
    const beforeToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === 'open') {
        release ??= registerEscapeLayer({ document, kind: 'menu', element: () => element, close: () => latestDismiss.current() });
      } else {
        release?.();
        release = undefined;
        dismissCallback.current?.();
      }
    };
    const toggled = (event: Event) => {
      const opened = (event as ToggleEvent).newState === 'open'; setOpen(opened);
      if (opened && invoker.current) {
        const rowTitle = invoker.current.closest('.session-row')?.querySelector('.session-title-text');
        element.toggleAttribute('data-truncated', Boolean(rowTitle && rowTitle.scrollWidth > rowTitle.clientWidth));
        const rect = invoker.current.getBoundingClientRect();
        element.style.setProperty('--menu-left', `${Math.round(Math.max(8, Math.min(rect.right - element.offsetWidth, innerWidth - element.offsetWidth - 8)))}px`);
        element.style.setProperty('--menu-top', `${Math.round(Math.max(8, Math.min(rect.bottom + 4, innerHeight - element.offsetHeight - 8)))}px`);
        (element.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? element).focus();
        openCallback.current?.();
      }
    };
    element.addEventListener('beforetoggle', beforeToggle);
    element.addEventListener('toggle', toggled);
    return () => {
      release?.();
      element.removeEventListener('beforetoggle', beforeToggle);
      element.removeEventListener('toggle', toggled);
    };
  }, [owner]);
  useEffect(dismiss, [inactive, resetKey, location.key, location.pathname, location.search, location.hash]);
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', dismiss);
    return () => window.removeEventListener('resize', dismiss);
  }, [open]);
  const menu = <div id={id} ref={popover} popover="auto" className="session-row-menu-layer"
    onPointerDown={event => { if (event.target === event.currentTarget) event.preventDefault(); }}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
  <div id={`${id}-menu`} tabIndex={-1} className="session-row-copy-menu" data-project={project || undefined} role="menu" aria-label={label} onKeyDown={event => {
      if (keyboardComposing(event.nativeEvent, document)) return;
      if (event.key === 'Tab') { event.preventDefault(); dismiss(); return; }
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'))
        .filter(item => item.getClientRects().length > 0);
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
        const shortcut = items.find(item => item.getAttribute('aria-keyshortcuts') === event.key.toUpperCase());
        if (shortcut) { event.preventDefault(); event.stopPropagation(); shortcut.click(); }
        return;
      }
      if (!items.length) return;
      const index = items.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    }}>
    <p className="session-row-menu-title">{title}</p>
    {children(dismiss)}
    <button type="button" className="session-row-menu-dismiss" role="menuitem" onClick={dismiss}>{t('common.cancel')}</button>
  </div></div>;
  return <div className="session-row-copy">
    <button type="button" ref={invoker} disabled={!owner || inactive} aria-label={label} title={label}
      aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`} popoverTarget={id}><Icon name="more" /></button>
    {owner ? createPortal(menu, owner) : menu}
  </div>;
}
