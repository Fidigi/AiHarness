import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('returns focus from keyboard Close but does not focus the editor on pointer Close', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const api = await installMockApi(page, {
      sessions: [mockSession('parent', 'Worktree review', [{ role: 'assistant', content: '## Worktree review\n\nNo tracked changes.' }])], holdAgentRun: true,
    });
    await page.goto('/chat/parent?cwd=%2Fworkspace');
    const input = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await input.fill('Start work');
    await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    const draft = fr ? 'Garder ce brouillon' : 'Keep this draft';
    await input.fill(draft);
    const familyName = fr ? 'Famille de conversations' : 'Conversation family';
    const name = `/tmp/side-key-close-${locale}-${width}-${theme}`;
    const trigger = page.getByRole('button', { name: new RegExp(`^${familyName} ·`) });
    await trigger.press('Enter');
    const family = page.getByRole('complementary', { name: familyName, exact: true });
    await expect(family.getByText(fr ? 'Aucune.' : 'None.', { exact: true })).toBeVisible();
    const stop = page.locator('.stop-button');
    await stop.click({ trial: true });
    const shortcut = family.getByRole('button', { name: fr ? 'Ouvrir les chats latéraux' : 'Open side chats', exact: true });
    await expect(shortcut).toBeVisible();
    if (mobile) expect((await shortcut.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shortcut.press('Enter');
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const close = pane.getByRole('button', { name: fr ? 'Fermer le panneau latéral' : 'Close side chat panel', exact: true });
    await expect(close).toBeFocused();
    await expect(family).toHaveCount(0);
    await pane.getByRole('button', { name: fr ? 'Nouveau chat latéral' : 'New side chat', exact: true }).click({ trial: true });
    await expect(pane.getByRole('textbox')).toHaveCount(0);
    expect(api.requests.some(request => request.method !== 'GET' && request.path.endsWith('/side-chats'))).toBe(false);
    await expect(page).toHaveURL(/\/chat\/parent\?cwd=%2Fworkspace$/);
    await page.screenshot({ path: `${name}-open.png`, animations: 'disabled' });
    await page.keyboard.press(fr ? 'Space' : 'Enter');
    await expect(pane).toHaveCount(0);
    await expect(input).toHaveValue(draft);
    await page.screenshot({ path: `${name}.png`, animations: 'disabled' });
    await expect(input).toBeFocused();
    await stop.click({ trial: true });
    await trigger.press('Enter'); await shortcut.press('Enter');
    await expect(close).toBeFocused();
    if (mobile) await close.tap(); else await close.click();
    await expect(pane).toHaveCount(0);
    await expect(input).not.toBeFocused(); await expect(input).toHaveValue(draft);
    await stop.click({ trial: true });
    expect(api.requests.some(request => request.path.endsWith('/stop') || (request.method !== 'GET' && request.path.endsWith('/side-chats')))).toBe(false);
  });
});
