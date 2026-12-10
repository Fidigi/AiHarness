// Copy to e2e/ in the frozen test image. Display-only: no real recovery request is admitted here.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile });
  test('review explicit recovery form and cancellation', async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const source = mockSession('saved-review', 'Review notes', [{ role: 'user', content: 'Review the independent checkout.' },
      { role: 'assistant', content: 'The review is complete.' }]);
    const api = await installMockApi(page, { sessions: [] });
    await page.route('**/api/workspaces/validate', route => route.fulfill({ status: 404, json: { code: 'not-found', error: 'Workspace not found.' } }));
    await page.route('**/api/sessions/saved-review/messages?*', route => route.fulfill({ json: {
      source: { id: source.id, title: source.title, cwd: '/checkout/removed', recoveryRoot: true }, messages: source.messages,
    } }));
    await page.goto('/chat/saved-review?cwd=%2Fcheckout%2Fremoved');
    const button = page.getByRole('button', { name: fr ? 'Copier dans un autre répertoire' : 'Copy into another checkout' });
    if (mobile) {
      const heading = await page.getByRole('heading', { name: source.title }).boundingBox(), nav = await page.locator('.mobile-menu').boundingBox();
      expect(heading!.y).toBeGreaterThanOrEqual(nav!.y + nav!.height);
    }
    await button.click(); const field = page.getByLabel(fr ? 'Répertoire de destination' : 'Destination checkout');
    await expect(field).toBeFocused(); await field.fill('/checkout/another-review');
    await expect(page.getByText('The review is complete.')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/recovery-${profile}.png`, animations: 'disabled' });
    await page.keyboard.press('Escape'); await expect(field).toHaveCount(0); await expect(button).toBeFocused();
    expect(api.requests.some(r => r.method === 'POST' && r.path.endsWith('/recover'))).toBe(false);
  });
});
