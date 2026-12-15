// Copy to e2e/ in the candidate image; synthetic display profiles, not server timings.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, locale = (mobile === (theme === 'light')) ? 'fr' : 'en';
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile });
  test('review a large checkout window', async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, locale }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: true, theme }));
    }, { theme, locale });
    const rows = Array.from({ length: 241 }, (_, i) => mockSession(`checkout-${i}`, `${locale === 'fr' ? 'Revue' : 'Review'} ${String(i + 1).padStart(3, '0')}`));
    await installMockApi(page, { sessions: rows });
    await page.goto('/chat/checkout-164?cwd=%2Fworkspace');
    if (mobile) await page.locator('.mobile-menu').click();
    const nav = page.locator('.sidebar-nav'), selected = nav.locator('[aria-current="page"]');
    await expect(nav.locator('a.session-main')).toHaveCount(40); await expect(selected).toBeInViewport();
    const controls = nav.getByRole('group', { name: /\/workspace$/ });
    await controls.getByRole('button', { name: locale === 'fr' ? 'Conversations précédentes' : 'Previous conversations' }).click();
    const reveal = controls.getByRole('button', { name: locale === 'fr' ? 'Afficher la conversation sélectionnée' : 'Show selected conversation' });
    await expect(reveal).toBeVisible();
    if (mobile) for (const action of await controls.getByRole('button').all()) { const r = await action.boundingBox(); expect(r?.height).toBeGreaterThanOrEqual(44); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/window-${profile}.png`, animations: 'disabled' });
    await reveal.focus(); await page.keyboard.press('Enter'); await expect(selected).toBeFocused(); await expect(selected).toBeInViewport();
  });
});
