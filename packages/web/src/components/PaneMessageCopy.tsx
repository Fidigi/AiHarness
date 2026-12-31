import { useI18n } from '../hooks/useI18n';
import { useTranscriptCopy } from '../hooks/useTranscriptCopy';
import { Icon } from './Icon';

export default function PaneMessageCopy({ text }: { text: string }) {
  return <footer className="side-message-copy"><MessageCopy text={text} /></footer>;
}

export function MessageCopy({ text, label: name }: { text: string; label?: string }) {
  const { t, locale } = useI18n(), { copy, copyStatus } = useTranscriptCopy();
  const fr = locale.startsWith('fr');
  const label = name ?? (fr ? 'Copier le message' : 'Copy message');
  return <>
    <button type="button" title={label} aria-label={label} onClick={() => void copy(text)}>
      <Icon name={copyStatus === 'copied' ? 'check' : 'copy'} />
    </button>
    <small className="message-copy-status" role="status">{copyStatus === 'copied' ? (fr ? 'Message copié.' : 'Message copied.')
      : copyStatus === 'failed' ? t('chat.copyFailed') : null}</small>
  </>;
}
