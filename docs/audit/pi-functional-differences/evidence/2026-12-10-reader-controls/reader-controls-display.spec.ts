import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps content, the exact path and explicit controls visible in a shorter reader', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: true, theme }));
    }, { locale, theme });
    const path = 'README.md';
    const title = 'Worktree review';
    const content = '# Worktree review\n\nSynthetic project for the Pi Web comparison.\n\n- Review the implementation\n- Keep worktrees isolated\n- Compare parallel conversations\n';
    const api = await installMockApi(page, {
      sessions: [mockSession('file-reader', title, [{ role: 'assistant', content: `# ${title}\n\nSee [README.md](file:${path}) for the review checklist.` }])],
      workspaceFiles: [{ path, content, language: 'markdown' }],
    });
    await page.goto('/chat/file-reader?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await composer.fill(fr ? 'Garder ce brouillon' : 'Keep this draft');
    await page.getByRole('link', { name: 'README.md', exact: true }).press('Enter');
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    const preview = reader.getByRole('button', { name: fr ? 'Aperçu' : 'Preview', exact: true });
    await preview.press('Enter');
    const heading = reader.locator('.viewer-content').getByRole('heading', { name: title, exact: true });
    await expect(heading).toBeVisible();
    const maximize = reader.getByRole('button', { name: fr ? 'Agrandir le viewer' : 'Maximize file viewer', exact: true });
    const close = reader.getByRole('button', { name: `${fr ? 'Fermer le fichier' : 'Close file'} ${path}`, exact: true });
    const name = `/tmp/reader-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${name}.png`, animations: 'disabled' });
    const readTop = (await reader.boundingBox())!.y;
    const contentTop = (await reader.locator('.viewer-content').boundingBox())!.y;
    await maximize.press('Enter');
    await expect(reader.getByRole('dialog')).toBeVisible();
    await page.screenshot({ path: `${name}-maximized.png`, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(reader.getByRole('dialog')).toHaveCount(0);
    await expect(maximize).toBeFocused();
    await expect(reader.locator('.viewer-path')).toHaveText(path);
    await expect(reader.locator('.viewer-meta')).toContainText('markdown');
    await expect(close).toBeVisible();
    await expect(reader.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true })).toHaveCount(0);
    expect(contentTop - readTop).toBeLessThanOrEqual(mobile ? 125 : 90);
    if (mobile) for (const action of [maximize, close, preview]) {
      const target = await action.boundingBox();
      expect(target!.height).toBeGreaterThanOrEqual(44);
      expect(target!.width).toBeGreaterThanOrEqual(44);
    }
    await expect(heading).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
    await expect(composer).toHaveValue(fr ? 'Garder ce brouillon' : 'Keep this draft');
  });
});
