import { useLayoutEffect, useRef, type ReactElement, type RefObject } from 'react';
import { acknowledgeSidebarRead } from '../services/sidebar-state';
import { useSessionStore, type StoredSession } from '../store/session-store';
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

export function useVisibleSessionRead({ view, containerRef, sessionId, cwd, messageId, elementId = messageId, epoch, runId, onRead }: {
  view?: string; containerRef: RefObject<HTMLDivElement | null>; sessionId: string; cwd?: string;
  messageId?: string; elementId?: string; epoch?: string; runId?: string; onRead?: () => void;
}): void {
  const acknowledged = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!sessionId || !cwd || !messageId || !elementId || !epoch) return;
    const container = containerRef.current;
    const message = document.getElementById(elementId);
    if (!container || !message || !container.contains(message)) return;
    const key = JSON.stringify([sessionId, cwd, messageId, epoch, runId]);
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;
    const acknowledge = () => {
      if (document.hidden || signal.aborted || pending || acknowledged.current === key
        || !message.isConnected || !container.contains(message) || container.closest('[inert]')) return;
      const rect = message.getBoundingClientRect(), bounds = container.getBoundingClientRect();
      if (rect.top >= Math.min(bounds.bottom, window.innerHeight) || rect.bottom <= Math.max(bounds.top, 0)) return;
      pending = true;
      void acknowledgeSidebarRead({ sessionId, cwd, messageId, epoch }, signal).then(receipt => {
        pending = false;
        if (signal.aborted || !receipt || receipt.sessionId !== sessionId || receipt.messageId !== messageId || receipt.epoch !== epoch) return;
        acknowledged.current = key;
        useSessionStore.getState().acceptSidebarReads(new Map([[sessionId, receipt]]));
        onRead?.();
      });
    };
    const observer = new IntersectionObserver(acknowledge, { root: container });
    observer.observe(message);
    document.addEventListener('visibilitychange', acknowledge);
    return () => {
      controller.abort();
      observer.disconnect();
      document.removeEventListener('visibilitychange', acknowledge);
    };
  }, [view, containerRef, sessionId, cwd, messageId, elementId, epoch, runId, onRead]);
}
