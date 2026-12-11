import { expect, test } from './fixtures/test-budget';
import { installTerminalControls } from './fixtures/terminal-controls';

test.use({ hasTouch: true, isMobile: true });

for (const [locale, theme, width, height] of [['fr', 'light', 320, 640], ['en', 'dark', 390, 844]] as const) {
  test(`phone composer dock ${locale} ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const fixture = await installTerminalControls(page);
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const fr = locale === 'fr';
    await page.goto('/');
    await page.locator('.mobile-menu').tap();
    await page.getByRole('button', { name: fr ? 'Nouvelle conversation' : 'New chat', exact: true }).tap();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const text = fr ? 'Brouillon — garder le terminal actif' : 'Draft — keep the terminal running';
    await draft.fill(text);
    const address = page.url();
    await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).click();
    const dock = page.getByRole('region', { name: 'Terminal', exact: true });
    await expect(dock.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    await page.mouse.move(0, 0);
    await page.screenshot({ path: testInfo.outputPath(`${locale}-${theme}-${width}.png`), animations: 'disabled', caret: 'hide' });
    const dockTop = (await dock.boundingBox())!.y;
    for (const control of [draft, page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true })]) {
      const box = (await control.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(dockTop);
      await control.click({ trial: true });
    }
    await draft.tap();
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue(text);
    await expect(page).toHaveURL(address);
    expect(fixture.counts()).toMatchObject({ created: 1, deleted: 0 });
    expect(fixture.input).toEqual([]);
  });
}
