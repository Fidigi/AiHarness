import type { RefObject } from 'react';
import { useI18n } from '../hooks/useI18n';
import { useSessionStore } from '../store/session-store';
import { completeExtensionArgument } from '../services/argument-completion';
import './composer-argument.css';

export type ArgumentFeedback = 'busy' | 'empty' | 'failed';

export default function ComposerArgument({ sessionId, cwd, prefix, completionId, input, editor, pending, busy, isCurrent, onStatus, onInsert }: {
  sessionId: string;
  cwd: string;
  prefix: string;
  completionId: string;
  input: string;
  editor: RefObject<HTMLTextAreaElement | null>;
  pending: RefObject<{ controller: AbortController; cursor: number } | undefined>;
  busy: boolean;
  isCurrent: () => boolean;
  onStatus: (status: ArgumentFeedback | undefined, cursor: number) => void;
  onInsert: (text: string) => void;
}) {
  const { t } = useI18n();
  const complete = async () => {
    const target = editor.current;
    if (!target || !isCurrent() || pending.current || target.value !== input) return;
    const cursor = target.selectionStart;
    if (cursor !== target.selectionEnd || cursor < prefix.length) return;
    target.focus({ preventScroll: true });
    const { drafts } = useSessionStore.getState();
    const controller = new AbortController();
    pending.current = { controller, cursor };
    onStatus('busy', cursor);
    try {
      const result = await completeExtensionArgument(sessionId, prefix.slice(1, -1), {
        cwd, completionId, text: input.slice(prefix.length), cursor: cursor - prefix.length,
      }, controller.signal);
      if (!controller.signal.aborted && editor.current === target && document.activeElement === target
        && isCurrent() && useSessionStore.getState().drafts === drafts
        && target.selectionStart === cursor && target.selectionEnd === cursor) {
        if (result.success && result.data) onInsert(result.data);
        else onStatus(result.success ? 'empty' : 'failed', cursor);
      }
    } finally {
      pending.current = undefined;
      onStatus(undefined, cursor);
    }
  };
  return <button className="argument-completion" type="button" aria-disabled={busy} onMouseDown={event => event.preventDefault()}
    onClick={() => void complete()}>{t('chat.completeArgument')}</button>;
}
