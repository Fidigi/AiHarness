import { useI18n } from '../hooks/useI18n';

export default function SessionRowStatus({ state }: { state: 'running' | 'attention' | 'unread' }) {
  const { t } = useI18n();
  const label = t(`session.${state}`);
  return <svg className="session-row-status" data-state={state} viewBox="0 0 16 16" role="img" aria-label={label} focusable="false">
    <title>{label}</title>
    {state === 'unread' ? <circle cx="8" cy="8" r="3" fill="currentColor" /> : <path
      d={state === 'running' ? 'M1 8h3l2-5 4 10 2-5h3' : 'M8 3v6m0 3v.2'}
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />}
  </svg>;
}
