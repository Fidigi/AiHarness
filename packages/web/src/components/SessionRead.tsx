import type { ReactElement, RefObject } from 'react';
import type { StoredSession } from '../store/session-store';
import { useVisibleSessionRead } from '../hooks/useVisibleSessionRead';
import SessionLease from './SessionLease';

export default function SessionRead({ view, containerRef, session, cwd, enabled, runId }: {
  view: string;
  containerRef: RefObject<HTMLDivElement | null>;
  session: StoredSession;
  cwd?: string;
  enabled: boolean;
  runId?: string;
}): ReactElement | null {
  const sessionId = session.id;
  const { readEpoch: epoch, tailMessageId } = session.messagePage ?? {};
  const messageId = enabled && !session.draft && session.messages.at(-1)?.id === tailMessageId ? tailMessageId : undefined;
  useVisibleSessionRead({ view, containerRef, sessionId, cwd, messageId, epoch, runId });
  return <SessionLease sessionId={sessionId} />;
}
