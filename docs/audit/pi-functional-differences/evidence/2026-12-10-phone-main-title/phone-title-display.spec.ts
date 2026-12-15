import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const fr = locale === 'fr', phone = width < 400;
  test.use({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme });
  test('keeps main chat identity readable with the exact running controls', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const title = fr ? 'Vérification du checkout' : 'Checkout review';
    const draft = fr ? 'Brouillon de vérification.' : 'Unsent review draft.';
    const api = await installMockApi(page, {
      holdAgentRun: true,
      sessions: [mockSession('review', title, [{ role: 'assistant', content: '## Worktree review\n\nNo tracked changes.' }])],
    });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/review?cwd=%2Fworkspace');
    const input = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await input.fill('Hold reply');
    await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    const toolbar = page.locator('.chat-toolbar');
    const stop = toolbar.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
    await expect(stop).toBeVisible(); await input.fill(draft);
    const shot = `/tmp/phone-title-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${shot}.png`, animations: 'disabled' });
    for (const text of [title, '/workspace']) {
      expect(await toolbar.getByText(text, { exact: true }).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    if (phone) {
      const files = page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
      const more = toolbar.locator('.conversation-more');
      for (const control of [toolbar.locator('.subagent-toggle'), more, stop, files]) {
        await expect(control).toBeInViewport({ ratio: 1 }); await control.click({ trial: true });
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      await more.press('Enter');
      await expect(toolbar.locator('.conversation-actions-list')).toBeVisible();
      await stop.click({ trial: true });
      await page.screenshot({ path: `${shot}-more.png`, animations: 'disabled' });
      await page.keyboard.press('Escape'); await expect(more).toBeFocused();
      await files.click();
      await expect(page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true })).toBeVisible();
      await stop.click({ trial: true });
      await files.click();
    }
    await expect(input).toHaveValue(draft);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
  });
});
