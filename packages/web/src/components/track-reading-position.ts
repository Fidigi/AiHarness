import { normalizeSessionScroll, scrollStorageKey, type SessionScrollPosition } from './history-reading';
import { activeRestoration, restoreWhileOwned } from './scroll-restoration';

function capture(container: HTMLElement): SessionScrollPosition {
  const top = container.getBoundingClientRect().top;
  const anchor = Array.from(container.querySelectorAll<HTMLElement>('article.message[id]'))
    .find(element => element.getBoundingClientRect().bottom >= top);
  return {
    top: Math.max(0, container.scrollTop),
    fromBottom: Math.max(0, container.scrollHeight - container.scrollTop - container.clientHeight),
    anchorId: anchor?.id,
    anchorOffset: anchor ? anchor.getBoundingClientRect().top - top : undefined,
    updatedAt: Date.now(),
  };
}

function write(cwd: string, sessionId: string, position: SessionScrollPosition): void {
  try {
    const key = scrollStorageKey(cwd);
    const parsed = JSON.parse(sessionStorage.getItem(key) ?? '{}') as unknown;
    const previous = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? Object.entries(parsed as Record<string, unknown>) : [];
    const entries: Array<[string, SessionScrollPosition]> = [[sessionId, position]];
    for (const [id, value] of previous) {
      const normalized = normalizeSessionScroll(value);
      if (id !== sessionId && id.length <= 500 && normalized) entries.push([id, normalized]);
    }
    sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(entries
      .sort(([, left], [, right]) => right.updatedAt - left.updatedAt).slice(0, 24))));
  } catch {
    // Scroll restoration is a best-effort view preference.
  }
}

/** Width and type changes are reflow, not navigation. Keep the first visible
 * row relative to this log, without stealing newer input. */
export function trackReadingPosition(log: HTMLElement, cwd: string, sessionId: string, followTool: { current: boolean }, signal: AbortSignal): void {
  let width = log.clientWidth;
  let latest = capture(log);
  let scrolled = false;
  let timer: number | undefined;
  let settle: (() => void) | undefined;
  // scrollTop is rounded by the browser. Do not feed that rounding back into
  // the next font or width change when the same row is still at its target.
  const measure = () => {
    const position = capture(log);
    if (position.anchorId === latest.anchorId && position.anchorOffset !== undefined && latest.anchorOffset !== undefined
      && Math.abs(position.anchorOffset - latest.anchorOffset) < 1) position.anchorOffset = latest.anchorOffset;
    return position;
  };
  const save = () => write(cwd, sessionId, latest);
  const savePosition = () => {
    // A pending save can run after text wraps but before ResizeObserver restores the row.
    if (log.clientWidth === width) latest = measure();
    save();
  };
  const onScroll = () => {
    if (log.clientWidth !== width) return; // A clamp must not replace the pre-reflow anchor.
    const position = measure();
    // A growing log during smooth follow is not a request to read older text.
    if (position.fromBottom < 1) followTool.current = true;
    // Markdown can clamp the offset and then a whole card can mount before
    // the scroll event. The old offset's reachability, not the card size, matters.
    else if (position.top < latest.top && latest.top <= position.top + position.fromBottom) {
      followTool.current = false;
    }
    latest = position;
    scrolled = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(savePosition, 180);
  };
  const reflow = () => {
    if (!log.clientWidth) return;
    width = log.clientWidth;
    const { anchorId, anchorOffset, fromBottom } = latest;
    settle?.();
    // An explicit restoration already tracks its own row through width changes.
    if (activeRestoration.has(log)) return;
    const restore = () => {
      if (fromBottom < 1) log.scrollTop = log.scrollHeight;
      else {
        const anchor = anchorId && document.getElementById(anchorId);
        if (anchor && log.contains(anchor)) {
          const delta = anchor.getBoundingClientRect().top - log.getBoundingClientRect().top - (anchorOffset ?? 0);
          if (Math.abs(delta) > 0.5) log.scrollTop += delta;
        }
      }
    };
    restore();
    settle = restoreWhileOwned(log, restore);
  };
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
    if (log.clientWidth !== width) reflow();
  });
  observer?.observe(log);
  const unsubscribeTypography = window.aihTypography?.subscribe(reflow);
  log.addEventListener('scroll', onScroll);
  window.addEventListener('pagehide', savePosition);
  signal.addEventListener('abort', () => {
    settle?.();
    observer?.disconnect();
    unsubscribeTypography?.();
    log.removeEventListener('scroll', onScroll);
    window.removeEventListener('pagehide', savePosition);
    window.clearTimeout(timer);
    if (scrolled) save();
  }, { once: true });
}
