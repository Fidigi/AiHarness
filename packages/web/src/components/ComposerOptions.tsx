import { useRef, useState, type ReactNode } from 'react';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';

// Same controls on both layouts: inline on desktop, one disclosure in a narrow chat.
export default function ComposerOptions({ children, chooseCheckout }: { children: ReactNode; chooseCheckout?: (kind: 'checkout') => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEscapeLayer(open, 'menu', () => { setOpen(false); button.current?.focus(); }, button);
  return <div className="composer-options" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button className="composer-more" type="button" aria-expanded={open}
      aria-controls="composer-options-panel" ref={button} onClick={() => setOpen(value => !value)}>
      {t('chat.moreControls')}
    </button>
    <div className="composer-options-panel" id="composer-options-panel" data-open={open}>
      {chooseCheckout && <button type="button" className="checkout-fallback" aria-label={t('workspace.worktree')}
        onClick={() => {
          // Return from the drawer to a visible invoker, not the folded menu item.
          if (open) { button.current?.focus(); setOpen(false); }
          chooseCheckout('checkout');
        }}><Icon name="branch" /></button>}
      {children}
    </div>
  </div>;
}
