import { useI18n } from '../hooks/useI18n';
import type { CommandSnapshot } from '../services/api';
import './command-run-card.css';

export default function CommandRunCard({ run, stop }: { run: CommandSnapshot; stop: () => void }) {
  const { t } = useI18n();
  return <section className="command-run" aria-live="polite">
    <header><code>$ {run.command}</code><span>{run.status}</span>
      {run.status === 'running' && <button onClick={stop}>{t('chat.stop.command')}</button>}
    </header>
    <pre>{run.output || t('chat.commandWaiting')}</pre>
    <footer>{run.exitCode === undefined ? '' : `exit ${run.exitCode}`}{run.excludedFromContext ? ` · ${t('chat.commandExcluded')}` : ` · ${t('chat.commandIncluded')}`}</footer>
  </section>;
}
