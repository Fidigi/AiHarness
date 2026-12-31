import type { Page } from './test-budget';

// This controls browser signals, NOT a native Android/iOS keyboard or Safari UI.
interface ViewportSignals { height: number; width: number; scale: number; offsetTop: number }
interface KeyboardDriver {
  set(values: Partial<ViewportSignals>, event?: string): void;
  listeners: number;
}

declare global {
  interface Window { __mobileKeyboard: KeyboardDriver }
}

export async function installViewportSignals(page: Page): Promise<void> {
  const size = page.viewportSize();
  if (!size) throw new Error('These mobile keyboard tests require a bounded viewport.');
  await page.addInitScript(size => {
    class ControlledViewport extends EventTarget {
      height = size.height;
      width = size.width;
      scale = 1;
      offsetTop = 0;
      offsetLeft = 0;
      pageTop = 0;
      pageLeft = 0;
      listeners = 0;
      override addEventListener(...args: Parameters<EventTarget['addEventListener']>) {
        super.addEventListener(...args); this.listeners++;
      }
      override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>) {
        super.removeEventListener(...args); this.listeners--;
      }
    }
    const viewport = new ControlledViewport();
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    window.__mobileKeyboard = {
      set(values, event = 'resize') { Object.assign(viewport, values); viewport.dispatchEvent(new Event(event)); },
      get listeners() { return viewport.listeners; },
    };
  }, size);
}

export async function signals(page: Page, values: Partial<ViewportSignals>, event = 'resize'): Promise<void> {
  await page.evaluate(({ values, event }) => window.__mobileKeyboard.set(values, event), { values, event });
  // Flush the coalesced measurement and React commit, not a guessed keyboard delay.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}
