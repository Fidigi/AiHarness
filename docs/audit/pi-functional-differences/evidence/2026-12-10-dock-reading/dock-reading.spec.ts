import { test, expect } from './fixtures/test-budget';
import { installTerminalControls } from './fixtures/terminal-controls';

for (const [locale, width, theme] of [
  ['en', 959, 'light'], ['fr', 959, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const touch = width < 640, fr = locale === 'fr';
  test.use({ viewport: { width, height: touch ? 844 : 900 }, hasTouch: touch, isMobile: touch, colorScheme: theme });
  test('keeps the normal reader and terminal usable without dismissing either', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const fixture = await installTerminalControls(page);
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const path = 'README.md';
    const title = fr ? 'Vérification du checkout' : 'Checkout review';
    const content = `# ${title}\n\n- Review the focused tests.\n- Keep unrelated work intact.\n`;
    await page.route('**/api/files?*', route => route.fulfill({ json: { cwd: '/workspace', path: '.', entries: [
      { name: path, path, isDirectory: false, isSymbolicLink: false, hidden: false },
    ] } }));
    await page.route('**/api/files/content?*', route => route.fulfill({ json: {
      path, name: path, size: Buffer.byteLength(content), modifiedAt: '2026-10-01T12:00:00Z', language: 'markdown', binary: false, lineCount: 5, content,
    } }));
    await page.goto('/');
    const launcher = page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true });
    await launcher.press('Enter');
    const terminal = page.getByRole('region', { name: 'Terminal', exact: true });
    await expect(terminal.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    const initialHeight = (await terminal.boundingBox())!.height;
    await terminal.locator('.xterm').evaluate(element => element.setAttribute('data-resize-witness', 'original'));
    const explorer = page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    await explorer.click();
    const files = page.locator('.workspace-panel.panel-open');
    await files.getByRole('button', { name: path, exact: true }).click();
    await expect(files.getByText(title, { exact: false }).first()).toBeVisible();
    const name = `/tmp/file-dock-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${name}.png`, animations: 'disabled' });
    const geometry = async () => ({ files: (await files.boundingBox())!, terminal: (await terminal.boundingBox())! });
    const g = await geometry();
    expect(g.files.y + g.files.height).toBeLessThanOrEqual(g.terminal.y);
    await expect(files.getByText('- Keep unrelated work intact.', { exact: true })).toBeInViewport({ ratio: 1 });
    if (touch) expect(g.terminal.height).toBeLessThan(initialHeight);
    else expect(g.terminal.height).toBe(initialHeight);
    expect((await terminal.locator('.terminal-surface').boundingBox())!.height).toBeGreaterThanOrEqual(100);
    await expect(terminal.locator('.xterm[data-resize-witness="original"]')).toHaveCount(1);
    await expect(terminal.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    const hide = terminal.getByRole('button', { name: fr ? 'Masquer le terminal' : 'Hide terminal', exact: true });
    await hide.click({ trial: true });
    await files.getByRole('button', { name: fr ? 'Agrandir le viewer' : 'Maximize file viewer', exact: true }).click();
    await expect(files.getByRole('dialog')).toBeVisible();
    expect((await files.boundingBox())!.height).toBe(touch ? 844 : 900);
    await files.getByRole('button', { name: fr ? 'Restaurer le viewer' : 'Restore file viewer', exact: true }).click();
    await expect.poll(async () => (await terminal.boundingBox())!.height).toBe(g.terminal.height);
    await expect(terminal.locator('.xterm[data-resize-witness="original"]')).toHaveCount(1);
    await hide.press('Enter');
    await expect(explorer).toBeFocused();
    await expect(terminal).toHaveCount(0);
    expect((await files.boundingBox())!.height).toBeGreaterThan(g.files.height);
    await expect(files.getByRole('tab', { name: path, selected: true })).toBeVisible();
    await page.screenshot({ path: `${name}-hidden.png`, animations: 'disabled' });
    expect(fixture.counts()).toMatchObject({ created: 1, deleted: 0 });
  });
});
