// Intercepted presentation scenes only. The real Git/HTTP/browser owners verify authority separately.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile });
  test('inspect creation and removal choices', async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: true, theme }));
    }, { theme, fr });
    await installMockApi(page, { sessions: [mockSession('review', 'Worktree review')], worktrees: [
      { path: '/workspace', main: true, branch: 'main', bare: false, detached: false },
      { path: '/other', main: false, branch: 'review/docs', bare: false, detached: false },
      { path: '/locked', main: false, branch: 'reserved', locked: '', bare: false, detached: false },
    ] });
    await page.route('**/api/workspaces/browse?*', route => route.fulfill({ json: { cwd: '/', truncated: false, entries: [
      { name: 'workspace', path: '/workspace', isDirectory: true, isSymbolicLink: false },
    ] } }));
    await page.goto('/chat/review?cwd=%2Fworkspace');
    if (mobile) await page.locator('.mobile-menu').click();
    await page.locator('.worktree-switcher button').click();
    const form = page.locator('.worktree-form'); await form.getByRole('textbox').first().fill('audit/reader');
    await form.getByRole('button', { name: fr ? 'Suggérer une destination' : 'Suggest a destination' }).click();
    await expect(form.getByRole('textbox').last()).toHaveValue('/workspace-audit-reader');
    await expect(form.locator('button.danger')).toHaveText(['review/docs']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/worktree-${mobile ? 'mobile' : 'desktop'}-${theme}.png`, animations: 'disabled' });
  });
});
