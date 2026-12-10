import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps the active child checkout and independent Stop visible', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
    const parent = mockSession('phone-parent', 'Worktree review');
    const child = { ...mockSession('phone-child', fr ? 'Agent de revue' : 'Review agent'), parentId: parent.id, metadata: { subagent: true } };
    await installMockApi(page, { sessions: [parent, child], holdAgentRun: true });
    await page.goto('/chat/phone-child?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill(fr ? 'Vérifier cette copie de travail' : 'Review this checkout');
    await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    await draft.fill(fr ? 'Brouillon de l’enfant' : 'Child draft');
    const toolbar = page.locator('.chat-toolbar');
    const stop = toolbar.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
    const back = toolbar.getByRole('button', { name: fr ? 'Revenir à l’agent parent' : 'Back to parent agent', exact: true });
    await expect(toolbar.locator('small').first()).toHaveText('/workspace');
    await expect(back).toHaveText(mobile ? 'Parent' : fr ? 'Revenir à l’agent parent' : 'Back to parent agent', { useInnerText: true });
    await stop.click({ trial: true }); await back.click({ trial: true });
    if (mobile) {
      const stopBox = (await stop.boundingBox())!, backBox = (await back.boundingBox())!;
      expect(stopBox.height).toBeGreaterThanOrEqual(44);
      expect(backBox.y).toBeGreaterThanOrEqual(await page.locator('.mobile-menu').evaluate(menu => menu.getBoundingClientRect().bottom));
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.mouse.move(1, 150);
    await page.screenshot({ path: `/tmp/child-toolbar-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    if (mobile) {
      await toolbar.locator('.conversation-more').press('Enter');
      await expect(toolbar.locator('.conversation-actions-list')).toBeVisible();
      await stop.click({ trial: true });
      await page.screenshot({ path: `/tmp/child-toolbar-${locale}-${width}-${theme}-more.png`, animations: 'disabled' });
    }
  });
});
