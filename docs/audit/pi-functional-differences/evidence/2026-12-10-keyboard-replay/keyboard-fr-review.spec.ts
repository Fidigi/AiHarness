import { expect, test, type Page } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

// This controls browser signals, NOT a native Android/iOS keyboard or Safari UI.
// Every assertion below exercises actual ChatView/Settings, never a test component.
interface ViewportSignals { height: number; width: number; scale: number; offsetTop: number }
interface KeyboardDriver {
  set(values: Partial<ViewportSignals>, event?: string): void;
  listeners: number;
}

declare global {
  interface Window { __mobileKeyboard: KeyboardDriver }
}

async function installViewportSignals(page: Page): Promise<void> {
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

async function signals(page: Page, values: Partial<ViewportSignals>, event = 'resize'): Promise<void> {
  await page.evaluate(({ values, event }) => window.__mobileKeyboard.set(values, event), { values, event });
  // Flush the coalesced measurement and React commit, not a guessed keyboard delay.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => { await document.fonts.ready; });
}



// Evidence overlay only: the golden fixtures retain their original English identity.
for (const [width, theme] of [[1440, 'dark'], [320, 'light']] as const) test.describe(`French keyboard review ${width}`, () => {
  const mobile = width === 320;
  test.use({ viewport: { width, height: 844 }, isMobile: mobile, hasTouch: mobile });
  test('retains the composer and exact French draft during and after reflow', async ({ page }, testInfo) => {
    await page.addInitScript(theme => {
      sessionStorage.setItem('ai-harness-locale', 'fr');
      localStorage.setItem('ai-harness-locale', 'fr');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, theme);
    await installViewportSignals(page);
    const api = await installMockApi(page, { sessions: [mockSession('clavier', 'Revue du clavier', [
      { role: 'user', content: 'Lire les notes de vérification.' },
      { role: 'assistant', content: 'Le brouillon reste dans la conversation.' },
    ])] });
    await page.goto('/chat/clavier?cwd=%2Fworkspace');
    const draft = 'Réponse non envoyée';
    const composer = page.getByRole('textbox', { name: 'Zone de rédaction', exact: true });
    const send = page.getByRole('button', { name: 'Envoyer', exact: true });
    const chat = page.locator('.chat-view');
    await composer.fill(draft);
    await expect(chat.getByText('Le brouillon reste dans la conversation.', { exact: true })).toBeInViewport({ ratio: 1 });
    await settle(page);
    await page.screenshot({ path: testInfo.outputPath('fr-expanded.png'), animations: 'disabled', caret: 'hide' });
    await signals(page, { height: 480, offsetTop: 12 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', String(mobile));
    await expect(composer).toHaveValue(draft);
    await expect(composer).toBeFocused();
    await expect(send).toBeInViewport({ ratio: 1 });
    if (mobile) {
      const target = (await send.boundingBox())!;
      expect(target.y + target.height).toBeLessThanOrEqual(492);
      await send.click({ trial: true });
    }
    await page.screenshot({ path: testInfo.outputPath('fr-reduced.png'), animations: 'disabled', caret: 'hide' });
    await signals(page, { height: 844, offsetTop: 0 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
    await expect(composer).toHaveValue(draft);
    expect(api.requests.some(request => request.path === '/api/agent/runs' && request.method === 'POST')).toBe(false);
  });
});
