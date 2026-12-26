// Intercepted presentation only; real HTTP/journal navigation is covered separately.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('shows a private current position and the active branch without exposing private data', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const session = mockSession('branch-review', fr ? 'Révision des branches' : 'Branch review', [{ role: 'user', content: fr ? 'Conserver la question commune.' : 'Keep the shared question.' }]);
    session.activeLeafId = 'inert-position';
    await installMockApi(page, { sessions: [session] });
    await page.route('**/api/agent/sessions/branch-review/history?*', route => route.fulfill({ json: {
      leaf: session.activeLeafId, position: 'other', rows: new URL(route.request().url()).searchParams.get('q') ? [] : [
        { id: 'alternate-reply', role: 'assistant', text: fr ? 'Réponse de la branche précédente.' : 'Answer on the previous branch.', active: false },
        { id: session.messages[0]!.id, role: 'user', text: session.messages[0]!.content, active: true },
      ],
    } }));
    await page.goto('/chat/branch-review?cwd=%2Fworkspace');
    if (mobile) await page.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions' }).click();
    const branches = page.getByRole('button', { name: 'Branches', exact: true });
    await branches.click();
    const history = page.locator('.session-history');
    const summary = history.locator('summary'); await summary.focus(); await page.keyboard.press('Enter');
    await expect(history.getByText(fr ? 'La position actuelle n’est pas un message.' : 'Current position is not a message.', { exact: true })).toBeVisible();
    await expect(history.getByText(fr ? 'Branche active' : 'Active branch', { exact: true })).toBeVisible();
    await expect(history.getByText(fr ? 'Autre branche' : 'Other branch', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await history.boundingBox())!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    if (mobile) expect((await history.getByRole('button').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: `/tmp/history-${profile}.png`, animations: 'disabled' });
    const search = history.getByRole('searchbox'); await search.fill('no matching branch');
    await expect(history.getByRole('status')).toHaveText(fr ? 'Aucun message correspondant.' : 'No matching messages.');
    await page.keyboard.press('Escape'); await expect(history).toHaveCount(0);
  });
});
