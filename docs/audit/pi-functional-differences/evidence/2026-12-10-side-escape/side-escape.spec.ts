// Intercepted focus and display fixture; actual run/draft lifetime is covered by conversation-live.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('Escape retires only the focused side view and returns to the intact composer', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const api = await installMockApi(page, { sessions: [mockSession('side-escape-review', fr ? 'Reprendre le brouillon' : 'Return to the draft')] });
    await page.goto('/chat/side-escape-review?cwd=%2Fworkspace');
    const input = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const draft = fr ? 'Ne pas envoyer ce brouillon.' : 'Keep this unsent draft.';
    await input.fill(draft);
    if (mobile) await page.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions' }).tap();
    await page.getByRole('button', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true }).click();
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    await expect(pane).toBeVisible();
    const close = pane.getByRole('button', { name: fr ? 'Fermer le panneau latéral' : 'Close side chat panel', exact: true });
    if (!mobile) { await input.focus(); await page.keyboard.press('Escape'); await expect(pane).toBeVisible(); }
    await close.focus(); await page.keyboard.press('Escape');
    await expect(pane).toHaveCount(0); await expect(input).toBeFocused(); await expect(input).toHaveValue(draft);
    expect(api.requests.some(request => request.method !== 'GET' && /\/(runs|stop|side-chats)$/.test(request.path))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/side-${profile}.png`, animations: 'disabled' });
  });
});
