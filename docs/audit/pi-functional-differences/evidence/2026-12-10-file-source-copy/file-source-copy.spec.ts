import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
import { expectContrast } from './fixtures/contrast';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('reports source copy without moving focus or leaking feedback to another file', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: true, theme }));
      let held = false;
      window.addEventListener('hold-next-copy', () => { held = true; });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.copyAttempt = text;
          if (!held) throw new DOMException('Denied', 'NotAllowedError');
          await new Promise<void>(resolve => window.addEventListener('release-copy', () => resolve(), { once: true }));
        },
      } });
    }, { locale, theme });
    const source = '# Worktree review\n\nSynthetic project for the Pi Web comparison.\n\n- Review the implementation\n- Keep worktrees isolated\n- Compare parallel conversations\n';
    const api = await installMockApi(page, {
      sessions: [mockSession('reader-copy', 'Worktree review', [{ role: 'assistant', content: '## Worktree review\n\nSee [README.md](file:README.md) for the review checklist.' }])],
      workspaceFiles: [{ path: 'README.md', content: source, language: 'markdown' }, { path: 'notes.txt', content: 'Another file' }],
    });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/chat/reader-copy?cwd=%2Fworkspace');
    await page.getByRole('link', { name: 'README.md', exact: true }).press('Enter');
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    await reader.getByRole('button', { name: fr ? 'Aperçu' : 'Preview', exact: true }).click();
    await expect(reader.locator('.viewer-content')).toContainText('Synthetic project for the Pi Web comparison.');
    const button = reader.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    const status = reader.locator('.file-viewer footer [role="status"]');
    await button.press('Enter');
    const name = `/tmp/file-source-copy-${locale}-${width}-${theme}`;
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.copyAttempt)).toBe(source);
    await page.screenshot({ path: `${name}.png`, animations: 'disabled' });
    await expect(status).toHaveText(fr ? 'Impossible de copier la source du fichier.' : 'Could not copy the file source.');
    await expect(button).toBeFocused();
    await expectContrast(status);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const download = reader.getByRole('link', { name: fr ? 'Télécharger' : 'Download', exact: true });
    await download.click({ trial: true });
    if (mobile) expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => {
      delete document.documentElement.dataset.copyAttempt;
      window.dispatchEvent(new Event('hold-next-copy'));
    });
    await button.press('Enter');
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.copyAttempt)).toBe(source);
    const explorer = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    await explorer.getByRole('button', { name: 'notes.txt', exact: true }).press('Enter');
    await expect(reader.locator('.viewer-path')).toHaveText('notes.txt');
    await page.evaluate(async () => { window.dispatchEvent(new Event('release-copy')); await new Promise(requestAnimationFrame); });
    await expect(status).toBeEmpty();
    expect(errors).toEqual([]);
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(2);
  });
});
