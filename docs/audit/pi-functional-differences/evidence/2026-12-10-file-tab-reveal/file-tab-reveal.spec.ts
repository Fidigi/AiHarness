import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('shows the selected tab without moving focus out of the explorer', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: true, theme }));
    }, { locale, theme });
    const path = 'README-worktree-review-checklist-with-a-very-long-name.md';
    const paths = ['first-notes.md', 'second-notes.md', 'third-notes.md', 'fourth-notes.md', 'fifth-notes.md', path];
    const api = await installMockApi(page, {
      sessions: [mockSession('file-tabs', 'Worktree review', [{ role: 'assistant', content: '## Worktree review\n\nNo tracked changes.' }])],
      workspaceFiles: paths.map(path => ({ path, content: '# Worktree review\n\nReview the implementation.', language: 'markdown' })),
    });
    await page.goto('/chat/file-tabs?cwd=%2Fworkspace');
    if (mobile) await page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true }).click();
    const explorer = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    const panel = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    for (const file of paths) {
      await explorer.getByRole('button', { name: file, exact: true }).press('Enter');
      await expect(panel.locator('.viewer-path')).toHaveText(file);
    }
    const opener = explorer.getByRole('button', { name: path, exact: true });
    await expect(opener).toBeFocused();
    const strip = panel.getByRole('tablist');
    expect(await strip.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/file-tab-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    const current = strip.getByRole('tab', { name: path, selected: true, exact: true });
    await expect(current).toBeInViewport({ ratio: 1 });
    const close = panel.getByRole('button', { name: `${fr ? 'Fermer le fichier' : 'Close file'} ${path}`, exact: true });
    await close.click({ trial: true });
    await expect(opener).toBeFocused();
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(paths.length);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
