import { test, expect } from './fixtures/test-budget';
import { installTerminalControls } from './fixtures/terminal-controls';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('captures dock geometry and the keyboard Hide handoff', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(locale => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false }));
    }, locale);
    const f = await installTerminalControls(page);
    await page.goto('/');
    const launcher = page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true });
    await launcher.press('Enter');
    const panel = page.getByRole('region', { name: 'Terminal', exact: true });
    await expect(panel.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    const hide = panel.getByRole('button', { name: fr ? 'Masquer le terminal' : 'Hide terminal', exact: true });
    await hide.focus();
    const name = `/tmp/dock-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${name}-open.png`, animations: 'disabled' });
    if (!mobile) {
      await page.setViewportSize({ width: 959, height: 900 });
      await expect(hide).toBeFocused();
      await page.screenshot({ path: `${name}-959.png`, animations: 'disabled' });
      await page.setViewportSize({ width, height: 900 });
    }
    await hide.press('Enter');
    await expect(panel).toHaveCount(0);
    await expect(launcher).toBeVisible();
    await page.screenshot({ path: `${name}-hidden.png`, animations: 'disabled' });
    console.info('Focus after Hide:', await page.evaluate(() => document.activeElement?.outerHTML.split('>')[0]));
    expect(f.counts()).toMatchObject({ created: 1, deleted: 0 });
  });
});
