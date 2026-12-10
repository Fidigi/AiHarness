import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps current values visible while sources are explicitly disclosed', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
    const session = mockSession('sources', 'Worktree review', [{ role: 'assistant', content: '## Worktree review\n\nNo tracked changes.' }]);
    delete session.model;
    const api = await installMockApi(page, { sessions: [session], holdAgentRun: true,
      configurationScopes: { global: { provider: 'mock', model: 'mock-model', thinking: 'low' }, project: { model: 'workspace-model' } } });
    await page.goto('/chat/sources?cwd=%2Fworkspace');
    const form = page.locator('.input-container');
    const input = form.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await input.fill('Start work');
    await form.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    await input.fill(fr ? 'Garder ce brouillon' : 'Keep this draft');
    const stop = page.locator('.stop-button');
    await expect(stop).toBeVisible();
    await expect(form.locator('input[list="model-suggestions"]')).toHaveAttribute('placeholder', /workspace-model/);
    const sources = form.getByText(fr ? 'Sources et valeurs par défaut' : 'Sources and defaults', { exact: true });
    const reason = form.locator('.composer-setting-sources > details').nth(1).locator('summary');
    await expect(reason).toBeHidden();
    const name = `/tmp/composer-sources-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${name}.png`, animations: 'disabled' });
    const more = form.getByRole('button', { name: fr ? 'Plus de réglages' : 'More controls', exact: true });
    if (mobile) await more.click();
    await expect(sources).toBeVisible();
    if (mobile) {
      expect((await sources.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: `${name}-more.png`, animations: 'disabled' });
    }
    await sources.press('Enter');
    await expect(reason).toBeVisible();
    await expect(form.locator('.composer-setting-sources')).toContainText('workspace');
    await reason.press('Enter');
    await stop.click({ trial: true });
    await expect(input).toHaveValue(fr ? 'Garder ce brouillon' : 'Keep this draft');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(request => request.method !== 'GET' && request.path === '/api/configuration/defaults')).toBe(false);
    await page.screenshot({ path: `${name}-open.png`, animations: 'disabled' });
    if (mobile) { await page.keyboard.press('Escape'); await expect(more).toBeFocused(); }
  });
});
