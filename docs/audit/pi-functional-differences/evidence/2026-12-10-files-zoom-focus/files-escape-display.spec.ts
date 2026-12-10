import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [['fr', 320, 'light'], ['en', 390, 'dark']] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const fr = locale === 'fr';
  test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme });
  test('Escape restores the focused narrow file layer without retiring the held run', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const api = await installMockApi(page, {
      holdAgentRun: true,
      sessions: [mockSession('focus', fr ? 'Vérification du checkout' : 'Checkout review', [
        { role: 'assistant', content: '[README](file:README.md)' },
      ])],
      workspaceFiles: [{ path: 'README.md', content: '# Checkout notes\n\nDisposable review fixture.', language: 'markdown' }],
    });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/focus?cwd=%2Fworkspace');
    const input = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await input.fill('Hold reply');
    await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    const stop = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
    await expect(stop).toBeVisible(); await input.fill(fr ? 'Brouillon de vérification.' : 'Unsent review draft.');
    const value = await input.inputValue();
    await page.getByRole('link', { name: 'README', exact: true }).click();
    const files = page.locator('.workspace-panel.panel-open');
    const maximize = files.getByRole('button', { name: fr ? 'Agrandir le viewer' : 'Maximize file viewer', exact: true });
    await maximize.press('Enter');
    await expect(files.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(files.getByRole('dialog')).toHaveCount(0);
    await expect(maximize).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(files).toHaveCount(0);
    await page.screenshot({ path: `/tmp/files-escape-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    await expect(page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true })).toBeFocused();
    await stop.click({ trial: true });
    await expect(input).toHaveValue(value);
    expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
  });
});
