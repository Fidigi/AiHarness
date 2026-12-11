import { expect, test, type Route } from './fixtures/test-budget';
import { installTerminalControls } from './fixtures/terminal-controls';

for (const [locale, theme, width] of [['fr', 'light', 1060], ['en', 'dark', 1440]] as const) {
  test(`desktop files dock ${locale} ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const terminal = await installTerminalControls(page);
    const content = 'Read this exact file beside Chat and Terminal.';
    await page.route(/\/api\/files(?:\/content)?\?/, async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/files') return route.fulfill({ json: { cwd: '/workspace', path: '.', entries: [
        { path: 'review.txt', name: 'review.txt', isDirectory: false, isSymbolicLink: false, hidden: false },
      ] } });
      if (url.searchParams.get('path') !== 'review.txt') return route.fallback();
      await route.fulfill({ json: { path: 'review.txt', name: 'review.txt', size: content.length, language: 'text', lineCount: 1, binary: false, content } });
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const fr = locale === 'fr';
    await page.goto('/');
    await page.getByRole('button', { name: fr ? 'Nouvelle conversation' : 'New chat', exact: true }).click();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const text = fr ? 'Brouillon — garder le terminal actif' : 'Draft — keep the terminal running';
    await draft.fill(text);
    const address = page.url();
    await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).click();
    const dock = page.getByRole('region', { name: 'Terminal', exact: true });
    await expect(dock.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    const panelCss = /\/assets\/workspace-panel-[^/]+\.css$/;
    let held: Route | undefined;
    await page.route(panelCss, route => { held = route; });
    await page.keyboard.press('Control+Shift+F');
    const explorer = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    await expect(explorer.getByRole('status')).toBeVisible();
    await expect.poll(() => Boolean(held)).toBe(true);
    const placeholder = page.locator('.workspace-panel-loading');
    await expect(placeholder).toHaveAttribute('aria-busy', 'true');
    await page.mouse.move(0, 0);
    await page.screenshot({ path: testInfo.outputPath(`${locale}-${theme}-${width}-pending.png`), animations: 'disabled', caret: 'hide' });
    const dockTop = (await dock.boundingBox())!.y;
    for (const control of [draft, explorer.getByRole('button', { name: fr ? 'Annuler' : 'Cancel', exact: true })]) {
      const box = (await control.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(dockTop);
      await control.click({ trial: true });
    }
    await held!.continue();
    await explorer.getByRole('button', { name: 'review.txt', exact: true }).click();
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    await expect(reader.getByText(content, { exact: true })).toBeVisible();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: testInfo.outputPath(`${locale}-${theme}-${width}.png`), animations: 'disabled', caret: 'hide' });
    const openedDockTop = (await dock.boundingBox())!.y;
    for (const control of [draft, page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }),
      reader.getByRole('link', { name: fr ? 'Télécharger' : 'Download', exact: true })]) {
      const box = (await control.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(openedDockTop);
      await control.click({ trial: true });
    }
    await expect(draft).toHaveValue(text);
    await expect(page).toHaveURL(address);
    expect(terminal.counts()).toMatchObject({ created: 1, deleted: 0 });
    expect(terminal.input).toEqual([]);
  });
}
