import { expect, test } from '@playwright/test';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [profile, mobile, fr, theme] of [
  ['desktop-light', false, false, 'light'], ['desktop-dark', false, true, 'dark'],
  ['mobile-light', true, true, 'light'], ['mobile-dark', true, false, 'dark'],
] as const) test.describe(profile, () => {
  test.use({ viewport: mobile ? { width: 320, height: 640 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile });
  test('keeps new chat and language within the sidebar header', async ({ page }) => {
    await page.addInitScript(({ fr, theme }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: true, theme }));
    }, { fr, theme });
    await installMockApi(page, { sessions: [mockSession('responsive', fr ? 'Conversation de travail' : 'Working conversation')] });
    await page.goto('/chat/responsive');
    if (mobile) await page.locator('.mobile-menu').tap();
    const header = page.locator('.sidebar-header');
    const language = header.getByRole('combobox', { name: fr ? 'Langue' : 'Language' });
    const add = header.getByRole('button');
    await expect(language).toBeInViewport({ ratio: 1 }); await expect(add).toBeInViewport({ ratio: 1 });
    await expect.poll(() => header.evaluate(el => {
      const box = el.getBoundingClientRect();
      return [...el.querySelectorAll('h1,select,button')].every(item => {
        const rect = item.getBoundingClientRect(); return rect.left >= box.left && rect.right <= box.right;
      });
    })).toBe(true);
    if (mobile) for (const control of [language, add]) {
      const box = await control.boundingBox(); expect(box!.width).toBeGreaterThanOrEqual(44); expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    await language.focus(); await page.keyboard.press('Tab'); await expect(add).toBeFocused();
    const [target, boundary] = await Promise.all([add.boundingBox(), header.boundingBox()]);
    expect(target!.x + target!.width + 4).toBeLessThan(boundary!.x + boundary!.width);
    if (!mobile) {
      const title = await header.getByRole('heading', { name: 'AiHarness' }).boundingBox();
      expect(target!.y + target!.height).toBeGreaterThan(title!.y);
      expect(title!.y + title!.height).toBeGreaterThan(target!.y);
    }
    await page.screenshot({ path: `/tmp/sidebar-header-${profile}.png`, animations: 'disabled' });
  });
});
