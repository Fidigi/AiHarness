import type { MouseEvent } from 'react';
import { parkSessionView, useSessionStore } from '../store/session-store';
import { isPlainLinkActivation } from './session-links';

/** Do not trade a same-tab transition for loss of an unparkable composer. */
export function canLeaveCheckout(): boolean {
  if (!window.dispatchEvent(new Event('aih-before-checkout-navigation', { cancelable: true }))) return false;
  const { drafts, attachments } = useSessionStore.getState();
  const text = Object.entries(drafts).filter(([, value]) => value);
  const images = Object.entries(attachments).filter(([, items]) => items.length);
  if (!text.length && !images.length) return true;
  const cached = parkSessionView();
  return !!cached && text.every(([id, value]) => cached.drafts[id] === value)
    && images.every(([id, items]) => JSON.stringify(cached.attachments[id]) === JSON.stringify(items));
}

export function followCheckoutLink(event: MouseEvent<HTMLAnchorElement>, onClose?: () => void): void {
  if (!isPlainLinkActivation(event)) return;
  if (canLeaveCheckout()) onClose?.();
  else {
    event.preventDefault();
    window.open(event.currentTarget.href, '_blank', 'noopener,noreferrer');
  }
}
