import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { restoreWhileOwned } from './scroll-restoration';
import { trackReadingPosition } from './track-reading-position';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', {
    requestAnimationFrame: (callback: () => void) => setTimeout(callback, 16),
    cancelAnimationFrame: clearTimeout,
    setTimeout, clearTimeout,
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

class ScrollRoot extends EventTarget {
  scrollTop = 10;
  scrollHeight = 1_000;
  clientHeight = 400;
  isConnected = true;
}

describe('layout restoration ownership', () => {
  it('settles through bounded frames/deadlines while retaining its own offset changes', () => {
    const root = new ScrollRoot();
    const restore = vi.fn(() => { root.scrollTop++; });
    restoreWhileOwned(root, restore);
    vi.runAllTimers();
    expect(restore).toHaveBeenCalledTimes(13);
    expect(root.scrollTop).toBe(23);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('follows virtual measurement and viewport adjustments instead of mistaking them for user scrolling', () => {
    const root = new ScrollRoot();
    const restore = vi.fn(() => { root.scrollTop = 10; });
    const remove = vi.spyOn(root, 'removeEventListener');
    restoreWhileOwned(root, restore);
    root.scrollHeight += 449;
    root.scrollTop += 449;
    vi.advanceTimersByTime(16);
    expect(root.scrollTop).toBe(10);
    root.clientHeight -= 100;
    root.scrollTop += 100;
    vi.runAllTimers();
    expect(restore).toHaveBeenCalledTimes(13);
    expect(root.scrollTop).toBe(10);
    expect(remove).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each([[1360, 41], [1039, 225]])('keeps following a tool through a clamp to %i but retires on a reader scroll', (top, growth) => {
    Object.assign(window, { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const root = Object.assign(new ScrollRoot(), {
      getBoundingClientRect: () => ({ top: 0 }), querySelectorAll: () => [],
      scrollTop: 1968, scrollHeight: 2368,
    });
    const controller = new AbortController(), follow = { current: true };
    trackReadingPosition(root as unknown as HTMLElement, '/workspace', 'tool', follow, controller.signal);
    // Markdown shrinks the old range and the card grows before the coalesced scroll event.
    root.scrollHeight = top + root.clientHeight + growth;
    root.scrollTop = top;
    root.dispatchEvent(new Event('scroll'));
    expect(follow.current).toBe(true);
    root.scrollTop -= 20;
    root.dispatchEvent(new Event('scroll'));
    expect(follow.current).toBe(false);
    controller.abort();
  });
  it('does not accumulate fractional row offsets across successive typography changes', () => {
    let reflow!: () => void;
    Object.assign(window, { addEventListener: vi.fn(), removeEventListener: vi.fn(),
      aihTypography: { subscribe(callback: () => void) { reflow = callback; } } });
    let top = 100, rowTop = 104;
    const row = { id: 'reading', getBoundingClientRect: () => ({ top: rowTop - top, bottom: rowTop + 100 - top }) };
    const log = Object.assign(new ScrollRoot(), {
      clientWidth: 830, getBoundingClientRect: () => ({ top: 0 }), contains: () => true, querySelectorAll: () => [row],
    });
    Object.defineProperty(log, 'scrollTop', { get: () => top, set: (value: number) => { top = Math.round(value); } });
    vi.stubGlobal('document', { getElementById: () => row });
    const controller = new AbortController();
    trackReadingPosition(log as unknown as HTMLElement, '/workspace', 'chat', { current: false }, controller.signal);
    for (const shift of [20.375, 20.375, 20.265625]) {
      rowTop += shift;
      reflow();
      log.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(180);
    }
    expect(Math.abs(rowTop - top - 4)).toBeLessThan(1);
    controller.abort();
  });
  it('retains the last measured row when a delayed save runs before resize observation', () => {
    Object.assign(window, { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const setItem = vi.fn();
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem });
    const root = Object.assign(new ScrollRoot(), { clientWidth: 800 });
    const log = Object.assign(root, {
      getBoundingClientRect: () => ({ top: 0 }),
      querySelectorAll: () => [
        { id: 'previous', getBoundingClientRect: () => ({ top: -175, bottom: root.clientWidth === 800 ? -12 : 97 }) },
        { id: 'reading', getBoundingClientRect: () => ({ top: 4, bottom: 164 }) },
      ],
    });
    const controller = new AbortController();
    trackReadingPosition(log as unknown as HTMLElement, '/workspace', 'chat', { current: false }, controller.signal);
    root.dispatchEvent(new Event('scroll'));
    root.clientWidth = 420;
    vi.advanceTimersByTime(180);
    expect(JSON.parse(setItem.mock.calls[0]![1]).chat).toMatchObject({ anchorId: 'reading', anchorOffset: 4 });
    controller.abort();
  });
  it('gives pagination priority over both pending and incoming width restorations', () => {
    Object.assign(window, { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    let resize!: () => void;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect() {}
    });
    const root = Object.assign(new ScrollRoot(), {
      clientWidth: 860, scrollTop: 11_840, scrollHeight: 23_122,
      getBoundingClientRect: () => ({ top: 0 }), contains: () => true,
      querySelectorAll: (): typeof row[] => [row],
    });
    let rowTop = 11_840;
    const row = { id: 'temporary', getBoundingClientRect: (): { top: number; bottom: number } => ({
      top: rowTop - root.scrollTop, bottom: rowTop + 120 - root.scrollTop,
    }) };
    vi.stubGlobal('document', { getElementById: () => row });
    const controller = new AbortController();
    trackReadingPosition(root as unknown as HTMLElement, '/workspace', 'paged', { current: false }, controller.signal);
    root.clientWidth = 1000;
    resize();
    root.scrollTop = 11_020;
    restoreWhileOwned(root, () => { root.scrollTop = 10_846; });
    root.scrollHeight = 21_780;
    vi.advanceTimersByTime(16);
    expect(root.scrollTop).toBe(10_846);
    root.clientWidth = 770;
    resize();
    expect(root.scrollTop).toBe(10_846);
    root.dispatchEvent(new Event('wheel'));
    root.scrollTop = 11_860;
    root.dispatchEvent(new Event('scroll'));
    root.clientWidth = 860;
    rowTop += 30;
    resize();
    expect(root.scrollTop).toBe(11_890);
    controller.abort();
  });
  it('lets the prepend anchor correct late measurements without a second virtualizer adjustment', () => {
    const root = new ScrollRoot();
    const list = { shouldAdjustScrollPositionOnItemSizeChange: undefined as (() => boolean) | undefined };
    const restore = vi.fn(() => { root.scrollTop = 10_846; });
    restoreWhileOwned(root, restore, list);
    vi.advanceTimersByTime(16);
    // The total height is already committed when the delayed correction arrives.
    if (list.shouldAdjustScrollPositionOnItemSizeChange?.() ?? true) root.scrollTop += 522;
    vi.advanceTimersByTime(16);
    expect(root.scrollTop).toBe(10_846);
    root.dispatchEvent(new Event('wheel'));
    expect(list.shouldAdjustScrollPositionOnItemSizeChange).toBeUndefined();
    root.scrollTop = 500;
    vi.runAllTimers();
    expect(root.scrollTop).toBe(500);
  });
  it.each(['wheel', 'touchstart', 'pointerdown', 'keydown'])('retires on %s even when layout changes concurrently', type => {
    const root = new ScrollRoot();
    const restore = vi.fn();
    restoreWhileOwned(root, restore);
    vi.advanceTimersByTime(16);
    root.dispatchEvent(new Event(type));
    root.scrollHeight += 100;
    root.scrollTop += 100;
    vi.runAllTimers();
    expect(restore).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('never overrides a later scroll, including returning to the formerly owned offset', () => {
    const root = new ScrollRoot();
    const restore = vi.fn();
    restoreWhileOwned(root, restore);
    vi.advanceTimersByTime(32); expect(restore).toHaveBeenCalledTimes(2);
    root.scrollTop = 64;
    vi.advanceTimersByTime(120);
    root.scrollTop = 10;
    vi.runAllTimers();
    expect(restore).toHaveBeenCalledTimes(2);
  });
  it('does not reclaim a later bottom scroll when the viewport grows at the same time', () => {
    const root = new ScrollRoot();
    root.scrollTop = 0;
    root.scrollHeight = 2_259;
    root.clientHeight = 634;
    const restore = vi.fn(() => { root.scrollTop = 0; });
    restoreWhileOwned(root, restore);
    // Reaching the bottom hides the jump-to-latest control and grows the viewport.
    root.scrollTop = root.scrollHeight - root.clientHeight;
    root.clientHeight += 49;
    root.scrollTop = root.scrollHeight - root.clientHeight;
    vi.runAllTimers();
    expect(restore).not.toHaveBeenCalled();
    expect(root.scrollTop).toBe(1_576);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('retires an upward scroll during a viewport shrink', () => {
    const root = new ScrollRoot();
    const restore = vi.fn();
    restoreWhileOwned(root, restore);
    root.clientHeight -= 100;
    root.scrollTop = 0;
    vi.runAllTimers();
    expect(restore).not.toHaveBeenCalled();
    expect(root.scrollTop).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('keeps ownership through viewport clamping and subsequent growth of the scroll range', () => {
    const root = new ScrollRoot();
    root.scrollTop = 800;
    root.clientHeight = 100;
    const restore = vi.fn(() => { root.scrollTop = Math.min(800, root.scrollHeight - root.clientHeight); });
    restoreWhileOwned(root, restore);
    root.clientHeight = 400;
    root.scrollTop = 600;
    vi.advanceTimersByTime(16);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(root.scrollTop).toBe(600);
    root.clientHeight = 100;
    vi.runAllTimers();
    expect(restore).toHaveBeenCalledTimes(13);
    expect(root.scrollTop).toBe(800);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('retires detached history roots permanently', () => {
    const root = new ScrollRoot();
    const restore = vi.fn();
    restoreWhileOwned(root, restore);
    root.isConnected = false; vi.advanceTimersByTime(120);
    root.isConnected = true; vi.runAllTimers();
    expect(restore).not.toHaveBeenCalled();
  });
  it('disposes all pending frames/timers before a replacement view can reuse the container', () => {
    const root = new ScrollRoot();
    const restore = vi.fn();
    const dispose = restoreWhileOwned(root, restore);
    vi.advanceTimersByTime(16);
    dispose(); dispose();
    expect(vi.getTimerCount()).toBe(0);
    vi.runAllTimers(); expect(restore).toHaveBeenCalledTimes(1);
  });
});
