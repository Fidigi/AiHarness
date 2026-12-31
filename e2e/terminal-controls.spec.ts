import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures/test-budget';
import { installTerminalControls } from './fixtures/terminal-controls';
import { expectContrast } from './fixtures/contrast';
import { installMockApi } from './fixtures/mock-api';

async function open(page: Page, locale = 'en') {
  await page.goto('/');
  await page.getByRole('button', { name: locale === 'fr' ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Terminal', exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

test.describe('native terminal touch controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('sends actual touch modifiers and application cursors through the native HTTP owner to a real PTY', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    const workspaceResponse = await page.request.get('/api/workspaces/default'); expect(workspaceResponse.status()).toBe(200);
    const workspace = await workspaceResponse.json() as { cwd: string };
    // Explicit fixture consent through the unchanged administrator/trust route, not a browser permission grant.
    const trust = await page.request.post('/api/workspaces/trust', { data: { cwd: workspace.cwd, confirm: true } });
    expect(trust.status()).toBe(200);
    await page.goto('/'); await expect(page.locator('.workspace-button small')).not.toBeEmpty();
    await page.evaluate(() => window.dispatchEvent(new Event('aih-show-files')));
    const explorer = page.getByRole('region', { name: 'Workspace explorer', exact: true });
    await expect(explorer).toBeVisible();
    const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
    await explorer.getByRole('button', { name: 'File options', exact: true }).click();
    await explorer.getByRole('button', { name: 'Open terminal from file explorer', exact: true }).click();
    const response = await created; expect(response.status()).toBe(201);
    const snapshot = await response.json() as { id: string }; expect(typeof snapshot.id).toBe('string');
    try {
      // The narrow explorer overlays the terminal: opening a PTY must reveal it,
      // not merely produce xterm output in an obscured DOM subtree.
      await expect(explorer).toHaveCount(0);
      const panel = page.getByRole('region', { name: 'Terminal', exact: true });
      const code = 'process.stdin.setRawMode(true);process.stdin.resume();process.stdout.write("\\x1b[?1hKEY_"+"PROBE_READY\\r\\n");process.stdin.on("data",b=>{console.log("KEY_HEX="+b.toString("hex"));if(b.equals(Buffer.from([4])))process.exit(0)})';
      // Explicit fixture setup through the unchanged public, trust-gated input route.
      const setup = await page.request.post(`/api/terminals/${encodeURIComponent(snapshot.id)}/input`, { data: { data: `node -e '${code}'\r` } });
      expect(setup.status()).toBe(200);
      await expect(panel.locator('.xterm-rows')).toContainText('KEY_PROBE_READY');
      const keys = panel.getByRole('group', { name: 'Terminal extra keys' });
      const targets = keys.getByRole('button');
      await expect(targets).toHaveCount(14);
      for (const target of await targets.all()) {
        await expect(target).toBeInViewport({ ratio: 1 });
        const box = (await target.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      await panel.locator('.xterm-helper-textarea').focus();
      await keys.getByRole('button', { name: 'CTRL', exact: true }).tap(); await page.keyboard.type('c');
      await expect(panel.locator('.xterm-rows')).toContainText('KEY_HEX=03');
      await page.keyboard.type('c'); await expect(panel.locator('.xterm-rows')).toContainText('KEY_HEX=63');
      await keys.getByRole('button', { name: 'Up', exact: true }).tap();
      await expect(panel.locator('.xterm-rows')).toContainText('KEY_HEX=1b4f41');
      await panel.getByLabel('Terminal theme', { exact: true }).selectOption('light');
      await expect(panel.locator('.xterm-rows')).toContainText('KEY_HEX=1b4f41');
      await panel.locator('.xterm-helper-textarea').focus();
      await keys.getByRole('button', { name: 'ALT', exact: true }).tap(); await page.keyboard.type('x');
      await expect(panel.locator('.xterm-rows')).toContainText('KEY_HEX=1b78');
      await page.keyboard.type('x'); await expect(panel.locator('.xterm-rows')).toContainText('KEY_HEX=78');
      await panel.locator('.xterm-helper-textarea').focus(); await keys.getByRole('button', { name: 'CTRL', exact: true }).tap(); await page.keyboard.type('d');
      await expect(panel.locator('.xterm-rows')).toContainText('KEY_HEX=04');
    } finally {
      const removed = await page.request.delete(`/api/terminals/${encodeURIComponent(snapshot.id)}`);
      expect(removed.status()).toBe(200);
    }
  });
  for (const [locale, theme, width] of [['fr', 'light', 320], ['en', 'dark', 390]] as const) test(
    `owns one-shot modifiers and cursor modes without blurring the terminal (${locale})`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
    await page.emulateMedia({ colorScheme: theme, forcedColors: 'active' });
    const f = await installTerminalControls(page);
    const panel = await open(page, locale);
    await expect(panel.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    const fr = locale === 'fr';
    const keys = panel.getByRole('group', { name: fr ? 'Touches supplémentaires du terminal' : 'Terminal extra keys' });
    const textarea = panel.locator('.xterm-helper-textarea');
    const ctrl = keys.getByRole('button', { name: 'CTRL', exact: true });
    const alt = keys.getByRole('button', { name: 'ALT', exact: true });
    await textarea.focus(); await expect(textarea).toBeFocused();
    await ctrl.tap();
    await expect(ctrl).toHaveAttribute('aria-pressed', 'true');
    await expect(textarea).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('modifier-armed.png'), animations: 'disabled', caret: 'hide' });
    await expect(ctrl).toHaveCSS('border-bottom-width', '3px');
    await expect(alt).toHaveCSS('border-bottom-width', '1px');
    await page.keyboard.type('c');
    await expect.poll(() => [...f.input]).toEqual(['\x03']);
    await expect(ctrl).toHaveAttribute('aria-pressed', 'false');
    await expect(ctrl).toHaveCSS('border-bottom-width', '1px');
    await page.screenshot({ path: testInfo.outputPath('modifier-consumed.png'), animations: 'disabled', caret: 'hide' });
    await page.keyboard.type('c');
    await alt.tap();
    await expect(alt).toHaveCSS('border-bottom-width', '3px');
    await page.keyboard.type('x'); await page.keyboard.type('x');
    await expect(alt).toHaveCSS('border-bottom-width', '1px');
    await keys.getByRole('button', { name: fr ? 'Haut' : 'Up', exact: true }).tap();
    await expect.poll(() => [...f.input]).toEqual(['\x03', 'c', '\x1bx', 'x', '\x1b[A']);
    f.applicationCursor(true); await expect(panel.locator('.xterm-rows')).toContainText('APP_CURSOR_ON');
    await keys.getByRole('button', { name: fr ? 'Haut' : 'Up', exact: true }).tap();
    await ctrl.tap(); await alt.tap();
    await keys.getByRole('button', { name: fr ? 'Gauche' : 'Left', exact: true }).tap();
    await keys.getByRole('button', { name: 'TAB', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect.poll(() => f.input.slice(-3)).toEqual(['\x1bOA', '\x1b[1;7D', '\t']);
    await expect(keys.getByRole('button', { name: 'CTRL', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(keys.getByRole('button', { name: 'ALT', exact: true })).toHaveAttribute('aria-pressed', 'false');
    expect(f.counts().created).toBe(1); expect(f.counts().deleted).toBe(0);
  });

  test('disables pending/disconnected/exited input and clears stale one-shot intent on recovery', async ({ page }) => {
    const f = await installTerminalControls(page, true);
    const panel = await open(page), keys = panel.getByRole('group', { name: 'Terminal extra keys' });
    await expect(keys.getByRole('button', { name: 'CTRL', exact: true })).toBeDisabled();
    await expect(panel.getByRole('status')).toHaveText('Connecting to terminal…');
    f.release(); await expect(keys.getByRole('button', { name: 'CTRL', exact: true })).toBeEnabled();
    await expect(panel.getByRole('status')).toHaveCount(0);
    await keys.getByRole('button', { name: 'CTRL', exact: true }).tap(); f.disconnect(true);
    await expect(panel.getByRole('alert')).toContainText('Terminal connection unavailable');
    await expect(keys.getByRole('button', { name: 'CTRL', exact: true })).toBeDisabled();
    await expect(keys.getByRole('button', { name: 'CTRL', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await panel.locator('.xterm-helper-textarea').focus(); await page.keyboard.type('x'); expect(f.input).toEqual([]);
    f.disconnect(false); await expect(keys.getByRole('button', { name: 'CTRL', exact: true })).toBeEnabled();
    await panel.locator('.xterm-helper-textarea').focus(); await page.keyboard.type('x');
    await expect.poll(() => [...f.input]).toEqual(['x']);
    f.exit(); await expect(keys.getByRole('button', { name: 'Up', exact: true })).toBeDisabled();
    await expect(panel.getByRole('status')).toHaveText('Exited · exit 0');
    await page.keyboard.type('z'); expect(f.input).toEqual(['x']);
    expect(f.counts().created).toBe(1);
  });

  test('keeps the same live xterm through terminal-only theme changes and viewport/keyboard geometry', async ({ page }) => {
    const f = await installTerminalControls(page); const panel = await open(page);
    await expect(panel.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    await panel.locator('.xterm').evaluate(node => node.setAttribute('data-owned-terminal', 'original'));
    const appTheme = await page.locator('html').getAttribute('data-theme');
    await panel.getByLabel('Terminal theme', { exact: true }).selectOption('light');
    await expect(panel.locator('.terminal-surface')).toHaveAttribute('data-terminal-theme', 'light');
    await expect(panel.locator('.xterm-scrollable-element')).toHaveCSS('background-color', 'rgb(248, 250, 252)');
    await expect(panel.locator('.xterm-viewport')).toHaveCSS('background-color', 'rgb(248, 250, 252)');
    await expect(panel.locator('.xterm')).toHaveCSS('background-color', 'rgb(248, 250, 252)');
    await expect(page.locator('html')).toHaveAttribute('data-theme', appTheme!);
    await expect(panel.locator('.xterm[data-owned-terminal="original"]')).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 570 });
    await expect(panel.locator('.xterm[data-owned-terminal="original"]')).toHaveCount(1);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(panel.getByRole('group', { name: 'Terminal extra keys' })).toHaveCount(0);
    await expect(panel.locator('.xterm[data-owned-terminal="original"]')).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel.getByRole('group', { name: 'Terminal extra keys' })).toBeVisible();
    await panel.getByLabel('Terminal theme', { exact: true }).selectOption('dark');
    await expect(panel.locator('.xterm-scrollable-element')).toHaveCSS('background-color', 'rgb(17, 24, 39)');
    await expect(panel.locator('.xterm-viewport')).toHaveCSS('background-color', 'rgb(17, 24, 39)');
    await expect(panel.locator('.xterm')).toHaveCSS('background-color', 'rgb(17, 24, 39)');
    await expect(panel.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    expect(f.counts().created).toBe(1); expect(f.counts().deleted).toBe(0);
  });
});

test('optional denied storage and genuine peer storage events do not restart a terminal', async ({ page, context }) => {
  const f = await installTerminalControls(page);
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key: string, value: string) {
      if (key === 'ai-harness-terminal-theme-v1') throw new DOMException('Optional storage denied', 'QuotaExceededError');
      original.call(this, key, value);
    };
  });
  const panel = await open(page);
  await expect(panel.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
  await panel.getByLabel('Terminal theme', { exact: true }).selectOption('light');
  await expect(panel.locator('.terminal-surface')).toHaveAttribute('data-terminal-theme', 'light');
  await panel.getByRole('button', { name: 'Hide terminal', exact: true }).press('Enter');
  const launcher = page.getByRole('button', { name: 'Open workspace terminal', exact: true });
  await expect(launcher).toBeFocused();
  await launcher.press('Enter');
  await expect(panel.getByLabel('Terminal theme', { exact: true })).toHaveValue('light');
  await panel.locator('.xterm').evaluate(node => node.setAttribute('data-owned-terminal', 'peer-witness'));
  const peer = await context.newPage();
  try {
    await peer.route('**/terminal-theme-peer', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Storage peer fixture</title>' }));
    await peer.goto(new URL('/terminal-theme-peer', page.url()).href);
    await peer.evaluate(() => localStorage.setItem('ai-harness-terminal-theme-v1', 'dark'));
    await expect(panel.getByLabel('Terminal theme', { exact: true })).toHaveValue('dark');
    await expect(panel.locator('.xterm[data-owned-terminal="peer-witness"]')).toHaveCount(1);
    expect(f.counts().created).toBe(1); expect(f.counts().deleted).toBe(0);
  } finally { await peer.close(); }
});

test('aligns the open terminal with chat on both sides of the sidebar breakpoint', async ({ page }) => {
  await installTerminalControls(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const panel = await open(page);
  await panel.getByRole('button', { name: 'Move terminal to lower dock' }).press('Enter');
  for (const width of [1440, 960, 959, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const chat = page.locator('.main-content');
    await expect.poll(async () => (await panel.boundingBox())!.x - (await chat.boundingBox())!.x).toBe(0);
  }
});

for (const [locale, theme, width, height] of [
  ['fr', 'light', 320, 844], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
] as const) test.describe(`current terminal strip ${locale} ${width}`, () => {
  const touch = width < 960;
  test.use({ viewport: { width: 1440, height }, hasTouch: touch, isMobile: touch });
  test('reveals only the current terminal strip after narrowing', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const name = `${fr ? 'Vérification' : 'Review'} — ${'Module'.repeat(12)}`.slice(0, 80);
    const api = await installMockApi(page);
    await page.route('**/api/terminals', route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const body = route.request().postDataJSON();
      return route.fallback(body.name === 'Terminal 4' ? { postData: { ...body, name } } : {});
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const panel = await open(page, locale);
    await panel.getByRole('button', { name: fr ? 'Déplacer le terminal dans le dock inférieur' : 'Move terminal to lower dock' }).press('Enter');
    const add = panel.locator('.terminal-add');
    const strip = panel.locator('header nav');
    for (let index = 2; index <= 4; index++) {
      await add.press('Enter');
      await expect(strip.getByRole('button', { name: index === 4 ? name : `Terminal ${index}`, exact: true })).toHaveAttribute('aria-current', 'true');
    }
    const current = strip.getByRole('button', { name, exact: true });
    const close = strip.getByRole('button', { name: `${fr ? 'Fermer' : 'Close'} ${name}`, exact: true });
    const input = panel.locator('.xterm-helper-textarea');
    await expect(input).toBeFocused();
    await panel.locator('.xterm').evaluate(element => element.setAttribute('data-resize-witness', 'current-terminal'));
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: testInfo.outputPath('current-terminal-strip.png'), animations: 'disabled', caret: 'hide' });
    await expect(current).toBeInViewport({ ratio: 1 });
    await expect(close).toBeInViewport({ ratio: 1 });
    await expect(add).toBeInViewport({ ratio: 1 });
    await add.click({ trial: true });
    if (touch) {
      expect(await strip.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
      for (const action of [current, close, add]) {
        const box = (await action.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
    }
    await expect(input).toBeFocused();
    await expect(panel.locator('.xterm[data-resize-witness="current-terminal"]')).toHaveCount(1);
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    await page.emulateMedia({ colorScheme: theme, forcedColors: 'active' });
    await current.focus();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await expect(current).toHaveAttribute('aria-current', 'true');
    await page.screenshot({ path: testInfo.outputPath('current-terminal-forced.png'), animations: 'disabled', caret: 'hide' });
    await expect(strip.locator('div.active')).toHaveCSS('border-bottom-width', '2px');
    await expect(strip.locator('div:not(.active)').first()).toHaveCSS('border-bottom-width', '0px');
    await expect(panel.locator('.xterm[data-resize-witness="current-terminal"]')).toHaveCount(1);
    const requests = api.requests.filter(request => request.path.startsWith('/api/terminals'));
    expect(requests.filter(request => request.path === '/api/terminals' && request.method === 'POST')).toHaveLength(4);
    expect(requests.some(request => request.method === 'DELETE' || request.path.endsWith('/input'))).toBe(false);
  });
});

for (const scene of [
  { locale: 'en', app: 'light', terminal: 'dark', width: 390, height: 844, touch: true },
  { locale: 'fr', app: 'dark', terminal: 'light', width: 390, height: 844, touch: true },
  { locale: 'en', app: 'dark', terminal: 'light', width: 1440, height: 1000, touch: false },
  { locale: 'fr', app: 'light', terminal: 'dark', width: 1440, height: 1000, touch: false },
] as const) {
  test.describe(`${scene.locale} terminal ${scene.terminal} ${scene.width}`, () => {
    test.use({ viewport: { width: scene.width, height: scene.height }, hasTouch: scene.touch, isMobile: scene.touch });
    test('independent native terminal presentation, persistence, contrast and focus', async ({ page }, testInfo) => {
      const f = await installTerminalControls(page);
      await page.addInitScript(({ locale, app }) => {
        localStorage.setItem('ai-harness-locale', locale);
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme: app, filesOpen: false }));
      }, scene);
      const panel = await open(page, scene.locale);
      await panel.getByRole('button', { name: scene.locale === 'fr' ? 'Déplacer le terminal dans le dock inférieur' : 'Move terminal to lower dock' }).press('Enter');
      await expect(panel.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
      const label = scene.locale === 'fr' ? 'Thème du terminal' : 'Terminal theme';
      await panel.getByLabel(label, { exact: true }).selectOption(scene.terminal);
      await expect(panel.locator('.terminal-surface')).toHaveAttribute('data-terminal-theme', scene.terminal);
      const background = scene.terminal === 'light' ? 'rgb(248, 250, 252)' : 'rgb(17, 24, 39)';
      for (const selector of ['.xterm-viewport', '.xterm', '.xterm-scrollable-element']) {
        await expect(panel.locator(selector)).toHaveCSS('background-color', background);
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', scene.app);
      await expect(panel.locator('.terminal-extra-keys')).toHaveCount(scene.touch ? 1 : 0);
      if (scene.touch) {
        const controls = panel.locator('header').locator('button, select');
        await expect(controls).toHaveCount(6);
        for (const control of await controls.all()) {
          const box = (await control.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          await control.click({ trial: true });
        }
      }
      expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      const result = await new AxeBuilder({ page }).include('.terminal-panel').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(result.violations).toEqual([]);
      await panel.locator('.xterm-helper-textarea').focus();
      await expect(panel).toHaveScreenshot(`terminal-controls-${scene.locale}-${scene.terminal}-${scene.width}.png`);
      await page.reload();
      const restored = page.getByRole('region', { name: 'Terminal', exact: true });
      await expect(restored.getByLabel(label, { exact: true })).toHaveValue(scene.terminal);
      await expect(restored.locator('.terminal-surface')).toHaveAttribute('data-terminal-theme', scene.terminal);
      expect(f.counts().created).toBe(1); expect(f.counts().deleted).toBe(0);
      const selector = restored.locator('header nav').getByRole('button', { name: 'Terminal 1', exact: true });
      const marker = selector.locator('.terminal-status');
      await expect(marker).toHaveClass('terminal-status running');
      await expect.soft(selector).toHaveAttribute('aria-current', 'true');
      await expect.soft(selector).toHaveAccessibleDescription(scene.locale === 'fr' ? 'En cours' : 'Running');
      await page.emulateMedia({ forcedColors: 'active' });
      await expect(marker).toHaveCSS('border-top-width', '4px');
      await expectContrast(marker, 'borderTopColor', 3);
      await expect(selector).toHaveAccessibleDescription(scene.locale === 'fr' ? 'En cours' : 'Running');
      await page.screenshot({ path: testInfo.outputPath('terminal-running-forced.png'), animations: 'disabled', caret: 'hide' });
      await page.emulateMedia({ forcedColors: 'none' });
      f.exit();
      await expect(marker).toHaveClass('terminal-status exited');
      await restored.getByLabel(label, { exact: true }).focus();
      await page.mouse.move(0, 0);
      await page.screenshot({ path: testInfo.outputPath('terminal-exited.png'), animations: 'disabled', caret: 'hide' });
      await expect(selector).toHaveAccessibleDescription(scene.locale === 'fr' ? 'Terminé · Code de sortie : 0' : 'Exited · exit 0');
      const metadata = restored.locator('header small');
      if (scene.touch) await expect(metadata).toBeHidden();
      else {
        await expect(metadata).toBeVisible();
        await expect(metadata).toContainText(scene.locale === 'fr' ? 'Code de sortie : 0' : 'exit 0');
      }
      await expect(selector).toHaveAttribute('aria-current', 'true');
      await expect(restored.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
      expect(f.input).toEqual([]);
      expect(f.counts().created).toBe(1); expect(f.counts().deleted).toBe(0);
      await page.emulateMedia({ forcedColors: 'active' });
      await expect(marker).toHaveCSS('border-top-style', 'solid');
      await expect(marker).toHaveCSS('border-top-width', '1px');
      await expect(marker).toHaveCSS('background-color', /^rgba\(\d+, \d+, \d+, 0\)$/);
      await expectContrast(marker, 'borderTopColor', 3);
      await page.emulateMedia({ forcedColors: 'none' });
      await restored.getByRole('button', { name: scene.locale === 'fr' ? 'Fermer Terminal 1' : 'Close Terminal 1', exact: true }).press('Enter');
      await expect(selector).toHaveCount(0);
      const add = restored.locator('header').getByRole('button', { name: scene.locale === 'fr' ? 'Nouveau terminal' : 'New terminal', exact: true });
      await page.screenshot({ path: testInfo.outputPath('terminal-closed.png'), animations: 'disabled', caret: 'hide' });
      await expect(add).toBeFocused();
      expect(f.counts()).toMatchObject({ created: 1, deleted: 1 });
      expect(f.input).toEqual([]);
    });
  });
}
