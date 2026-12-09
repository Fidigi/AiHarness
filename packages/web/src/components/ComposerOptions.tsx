import { useRef, useState, type ReactNode } from 'react';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';

// Same controls on both layouts: inline on desktop, one disclosure in a narrow chat.
export default function ComposerOptions({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEscapeLayer(open, 'menu', () => { setOpen(false); button.current?.focus(); }, button);
  return <div className="composer-options" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button className="composer-more" type="button" aria-label={t('chat.moreControls')} aria-expanded={open}
      aria-controls="composer-options-panel" ref={button} onClick={() => setOpen(value => !value)}>
      <Icon name="more" />
    </button>
    <div className="composer-options-panel" id="composer-options-panel" data-open={open}>{children}</div>
  </div>;
}
