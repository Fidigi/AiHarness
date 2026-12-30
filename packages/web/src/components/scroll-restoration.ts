import type { Virtualizer } from '@tanstack/react-virtual';

// Pagination, navigation and reflow must never settle the same log independently.
export const activeRestoration = new WeakMap<EventTarget, () => void>();

/** A short layout-settling lease, not authority to override later scrolling.
 * Virtual measurement/viewport changes may adjust offsets without user intent.
 * Input, unrelated offsets, detachment and disposal permanently retire it. */
export function restoreWhileOwned(
  container: EventTarget & Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight' | 'isConnected'>,
  restore: () => unknown,
  list?: Pick<Virtualizer<HTMLDivElement, Element>, 'shouldAdjustScrollPositionOnItemSizeChange'>,
): () => void {
  // While restoring a prepend, the measured DOM anchor already includes size deltas.
  // A second correction by the virtualizer can arrive after the height has settled.
  activeRestoration.get(container)?.();
  const skipAdjustment = () => false;
  if (list) list.shouldAdjustScrollPositionOnItemSizeChange = skipAdjustment;
  let frames = 10;
  let live = true;
  let top = container.scrollTop;
  let height = container.scrollHeight;
  let viewport = container.clientHeight;
  let frame: number | undefined;
  const timers = new Set<number>();
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  const dispose = (): void => {
    if (!live) return;
    live = false;
    activeRestoration.delete(container);
    if (list?.shouldAdjustScrollPositionOnItemSizeChange === skipAdjustment) list.shouldAdjustScrollPositionOnItemSizeChange = undefined;
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
    timers.forEach(timer => window.clearTimeout(timer));
    timers.clear();
    inputs.forEach(type => container.removeEventListener(type, dispose, true));
  };
  const apply = (): void => {
    if (!live) return;
    const layoutChanged = container.scrollHeight !== height || container.clientHeight !== viewport;
    const viewportShift = viewport - container.clientHeight;
    const scrollShift = container.scrollTop - top;
    // A viewport-only resize may shift/clamp the offset by its height delta,
    // not by an unrelated scroll. Allow one CSS pixel for rounded dimensions.
    const unrelatedResizeScroll = container.scrollHeight === height && viewportShift !== 0
      && (scrollShift < Math.min(0, viewportShift) - 1 || scrollShift > Math.max(0, viewportShift) + 1);
    if (!container.isConnected || container.scrollTop !== top && (!layoutChanged || unrelatedResizeScroll)) { dispose(); return; }
    restore();
    top = container.scrollTop;
    height = container.scrollHeight;
    viewport = container.clientHeight;
  };
  const finish = (): void => { if (frames <= 0 && !timers.size) dispose(); };
  const tick = (): void => {
    frame = undefined;
    apply();
    if (live && --frames > 0) frame = window.requestAnimationFrame(tick);
    finish();
  };
  activeRestoration.set(container, dispose);
  inputs.forEach(type => container.addEventListener(type, dispose, { capture: true, passive: true }));
  frame = window.requestAnimationFrame(tick);
  [120, 300, 600].forEach(delay => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      apply();
      finish();
    }, delay);
    timers.add(timer);
  });
  return dispose;
}
