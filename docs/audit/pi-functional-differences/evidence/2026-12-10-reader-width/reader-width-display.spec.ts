// Intercepted layout and lifecycle presentation, not a live reader or provider claim.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const fr of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${fr ? 'fr' : 'en'}-${theme}`, () => {
  test.use({ viewport: { width: 1060, height: 720 } });
  test('keeps Stop and the draft reachable beside the expanded file reader', async ({ page }) => {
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
    await page.getByRole('link', { name: title, exact: true }).click();
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    const width = reader.getByRole('separator', { name: fr ? 'Redimensionner le panneau fichier' : 'Resize file panel' });
    await width.focus(); await width.press('End'); await expect(width).toBeFocused();
    expect((await page.locator('.chat-view').boundingBox())!.width).toBeLessThanOrEqual(360);
    await input.fill(title); await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    const stop = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
    const draft = fr ? 'Brouillon séparé, jamais envoyé.' : 'Separate draft, never sent.';
    await expect(stop).toBeVisible(); await input.fill(draft);
    await stop.focus(); await expect(stop).toBeFocused(); await stop.click({ trial: true });
    await expect(input).toHaveValue(draft); await expect(reader).toContainText(title);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/reader-width-${fr ? 'fr' : 'en'}-${theme}.png`, animations: 'disabled' });
  });
});
