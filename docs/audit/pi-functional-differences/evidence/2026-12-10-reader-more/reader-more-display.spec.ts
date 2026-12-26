// Intercepted layout and lifecycle presentation, not a live reader or provider claim.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [fr, theme, mobile] of [
  [false, 'light', false], [false, 'dark', false], [true, 'light', false], [true, 'dark', false],
  [true, 'light', true], [false, 'dark', true],
] as const) test.describe(`${mobile ? 'mobile-' : ''}${fr ? 'fr' : 'en'}-${theme}`, () => {
  test.use({ viewport: { width: mobile ? 390 : 1060, height: 720 }, isMobile: mobile, hasTouch: mobile });
  test('fits the conversation overflow inside the narrow chat column below Stop', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ fr, theme }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: true, sidebarVisible: true, theme }));
    }, { fr, theme });
    const path = 'notes.md';
    const title = fr ? 'Notes de lecture' : 'Reading notes';
    await installMockApi(page, { holdAgentRun: true, sessions: [mockSession('reader-narrow', fr ? 'Conversation de travail' : 'Working conversation', [
      { role: 'assistant', content: `[${title}](file:${path})` },
    ])], workspaceFiles: [{ path, content: `# ${title}\n\n${fr ? 'Fichier du projet.' : 'Project file.'}`, language: 'markdown' }] });
    await page.goto('/chat/reader-narrow?cwd=%2Fworkspace');
    const input = page.locator('.chat-view textarea').first();
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    if (!mobile) {
      await page.getByRole('link', { name: title, exact: true }).click();
      const width = reader.getByRole('separator', { name: fr ? 'Redimensionner le panneau fichier' : 'Resize file panel' });
      await width.focus(); await width.press('End'); await expect(width).toBeFocused();
      expect((await page.locator('.chat-view').boundingBox())!.width).toBeLessThanOrEqual(360);
    }
    await input.fill(title); await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    const stop = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
    const draft = fr ? 'Brouillon séparé, jamais envoyé.' : 'Separate draft, never sent.';
    await expect(stop).toBeVisible(); await input.fill(draft);
    const more = page.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions', exact: true });
    await more.focus(); await page.keyboard.press('Enter');
    const panel = page.getByRole('navigation', { name: fr ? 'Actions de conversation' : 'Conversation actions', exact: true });
    await expect(panel).toBeInViewport({ ratio: 1 }); await expect(more).toHaveAttribute('aria-expanded', 'true');
    const context = panel.getByRole('button', { name: fr ? 'Contexte' : 'Context', exact: true });
    await page.keyboard.press('Tab');
    await expect(panel.locator('button').first()).toBeFocused();
    await expect(context).toBeVisible();
    await expect(page.locator('.icon-control-hint')).toHaveCount(0);
    const menuBox = (await panel.boundingBox())!, stopBox = (await stop.boundingBox())!;
    expect(menuBox.y).toBeGreaterThanOrEqual(stopBox.y + stopBox.height);
    if (!mobile) {
      expect(menuBox.x + menuBox.width).toBeLessThanOrEqual((await reader.boundingBox())!.x);
      await expect(reader).toContainText(title);
    }
    await stop.click({ trial: true });
    await expect(input).toHaveValue(draft);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/reader-more-${mobile ? 'mobile-' : ''}${fr ? 'fr' : 'en'}-${theme}.png`, animations: 'disabled' });
    await page.keyboard.press('Escape'); await expect(panel).toBeHidden(); await expect(more).toBeFocused();
    if (!mobile) {
      await reader.getByRole('button', { name: fr ? 'Fermer le fichier notes.md' : 'Close file notes.md', exact: true }).press('Enter');
      const info = page.locator('.chat-toolbar').getByRole('button', { name: fr ? 'Informations' : 'Information', exact: true });
      await info.focus(); await expect(page.locator('.icon-control-hint')).toHaveText(fr ? 'Informations' : 'Information');
    }
  });
});
