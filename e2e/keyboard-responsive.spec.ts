import { expect, test, type Page } from './fixtures/test-budget';
import { closeSettings, openLanguageSettings } from './fixtures/settings-navigation';
import { installMockApi, mockSession } from './fixtures/mock-api';

async function holdMarkdownRenderer(page: Page): Promise<() => void> {
  let release = () => {};
  const ready = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/(?:src\/components\/MarkdownContentRenderer\.tsx|assets\/MarkdownContentRenderer-[^/]+\.js)(?:\?.*)?$/u, async route => {
    await ready;
    await route.continue();
  });
  return release;
}

test.describe('Palette globale et raccourcis', () => {
  test('ouvre la palette au clavier et pilote les panneaux sans intercepter le texte', async ({ page }) => {
    await installMockApi(page, { sessions: [mockSession('keyboard', 'Keyboard session')] });
    await page.goto('/chat/keyboard');
    await expect(page.getByPlaceholder(/Type your message/)).toBeVisible();

    await page.keyboard.press('Control+K');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette).toBeVisible();
    await expect(palette.getByRole('option')).not.toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);

    const explorer = page.getByRole('region', { name: 'Workspace explorer' });
    await expect(explorer).toBeVisible();
    await page.keyboard.press('Control+Shift+F');
    await expect(explorer).toHaveCount(0);
    await page.keyboard.press('Control+Shift+F');
    await expect(explorer).toBeVisible();

    await page.keyboard.press('Control+L');
    const composer = page.getByPlaceholder(/Type your message/);
    await expect(composer).toBeFocused();
    await composer.evaluate(element => {
      const transfer = new DataTransfer();
      // Clipboard plaintext is authoritative; HTML supplies only inert link metadata.
      transfer.setData('text/plain', '## Safe title\n\n**Bold**');
      transfer.setData('text/html', '<h2>Safe title</h2><p><strong>Bold</strong> <script>bad()</script></p>');
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
    });
    await expect(composer).toHaveValue('## Safe title\n\n**Bold**');
  });

  test('persiste un raccourci reconfiguré et signale les conflits', async ({ page }) => {
    await installMockApi(page);
    await page.goto('/settings#shortcuts');
    const field = page.getByLabel('Shortcut for Open command palette');
    await field.press('Control+Shift+F');
    await expect(field).toHaveAccessibleDescription('This shortcut is assigned more than once.');
    await field.press('Tab');
    await expect(page.locator('#shortcuts').getByRole('button')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Ctrl+Shift+F');
    await field.press('Backspace');
    await expect(field).toHaveValue('Ctrl+K');
    await field.press('Control+Shift+P');
    await expect(field).toHaveValue('Ctrl+Shift+P');
    await page.reload();
    await expect(page.getByLabel('Shortcut for Open command palette')).toHaveValue('Ctrl+Shift+P');
    await page.keyboard.press('Control+Shift+P');
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
  });
});

for (const [locale, theme, width] of [
  ['en', 'light', 1440], ['fr', 'dark', 1440], ['fr', 'light', 320], ['en', 'dark', 390],
] as const) test(`palette forced-colors selection ${locale}/${width}`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme }));
  }, { locale, theme });
  const api = await installMockApi(page, { sessions: [
    mockSession('palette-a', 'Palette review A'), mockSession('palette-b', 'Palette review B'),
  ] });
  await page.goto('/chat/palette-a?cwd=%2Fworkspace');
  const address = page.url();
  const composer = page.getByPlaceholder(locale === 'fr' ? /Saisissez votre message/ : /Type your message/);
  await composer.fill('Draft — été');
  await page.keyboard.press('Control+K');
  const palette = page.locator('.global-command-palette');
  const search = palette.getByRole('textbox');
  await expect(search).toBeFocused();
  await search.fill('Palette review');
  const options = palette.getByRole('option');
  await expect(options).toHaveCount(2);
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'false');
  await expect(search).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('palette-selection.png') });
  await expect(options.nth(1)).toHaveCSS('border-inline-start-width', '3px');
  await expect(options.nth(0)).toHaveCSS('border-inline-start-width', '0px');
  await expect(search).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue('Draft — été');
  await expect(page).toHaveURL(address);
  expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')).toBe(false);
});

test('frames the composer without overlapping Send or disturbing a draft across layouts', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await installMockApi(page, { sessions: [mockSession('composer-frame', 'Layout review', [
    { role: 'assistant', content: '[Read fixture](file:notes.md)' },
  ])], workspaceFiles: [{ path: 'notes.md', content: '# Synthetic notes' }], holdAgentRun: true });
  await page.goto('/chat/composer-frame');
  const form = page.locator('.input-container');
  const input = form.getByRole('textbox', { name: 'Message composer', exact: true });
  const send = form.getByRole('button', { name: 'Send', exact: true });
  const more = form.getByRole('button', { name: 'More controls', exact: true });
  const model = form.getByRole('combobox', { name: 'Select the model', exact: true });
  const frame = form.locator('.composer-frame');
  const verifyRow = async () => {
    const [editor, action] = await Promise.all([input.boundingBox(), send.boundingBox()]);
    expect(editor!.x + editor!.width).toBeLessThan(action!.x);
    const shared = (await frame.boundingBox())!;
    for (const box of [editor!, action!]) {
      expect(box.x).toBeGreaterThan(shared.x);
      expect(box.x + box.width).toBeLessThan(shared.x + shared.width);
      expect(box.y + box.height).toBeLessThan(shared.y + shared.height);
    }
    await expect(frame).toHaveCSS('border-radius', '14px');
    await expect(send).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  };
  await expect(send).toBeDisabled();
  await expect(input).toHaveAttribute('placeholder', /Type your message/);
  await verifyRow();
  const initial = (await frame.boundingBox())!.height;
  await expect(form.getByRole('combobox', { name: 'Thinking level', exact: true })).toBeVisible();
  await expect(more).toBeHidden();
  await expect(model).toHaveValue('mock-model');
  await input.fill('An unsent note');
  await expect(send).toBeEnabled();
  const longDraft = Array.from({ length: 36 }, (_, i) => `Line ${i + 1} — keep this exact`).join('\n');
  await input.fill(longDraft);
  await expect.poll(() => input.evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
  await expect.poll(async () => (await frame.boundingBox())!.height).toBeGreaterThan(initial + 60);
  await verifyRow();
  const attach = form.locator('button').and(form.getByRole('button', { name: 'Add images', exact: true }));
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), attach.press('Enter')]);
  await picker.setFiles({ name: 'fixture.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>') });
  const preview = form.getByRole('img', { name: 'fixture.svg' });
  await expect(preview).toBeVisible();
  await page.setViewportSize({ width: 1060, height: 720 });
  await page.getByRole('link', { name: 'Read fixture' }).click();
  const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
  await expect(reader.getByRole('tab', { name: 'notes.md', selected: true })).toBeVisible();
  await verifyRow();
  await expect(more).toBeVisible();
  await expect(input).toHaveValue(longDraft);
  await expect(preview).toBeVisible();
  await reader.getByRole('button', { name: 'Close file notes.md', exact: true }).click();
  await page.getByRole('button', { name: 'Workspace explorer', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await verifyRow();
  await expect(input).toHaveCSS('font-size', '16px');
  await expect(send).toHaveCSS('min-width', '44px');
  await more.press('Enter');
  const thinking = form.getByRole('combobox', { name: 'Thinking level', exact: true });
  await expect(thinking).toBeInViewport({ ratio: 1 });
  await thinking.press('Escape');
  await expect(more).toBeFocused();
  await expect(thinking).toBeHidden();
  await form.getByRole('button', { name: 'Remove fixture.svg', exact: true }).press('Enter');
  await expect(preview).toHaveCount(0);
  await expect(attach).toBeFocused();
  await expect(input).toHaveValue(longDraft);
  await expect(model).toHaveValue('mock-model');
  expect(api.requests.some(r => r.method !== 'GET' && /\/api\/(agent\/runs|configuration\/defaults)/.test(r.path))).toBe(false);
  await send.click();
  await expect.poll(() => api.requests.filter(r => r.method === 'POST' && r.path === '/api/agent/runs')).toHaveLength(1);
  expect(api.requests.find(r => r.method === 'POST' && r.path === '/api/agent/runs')?.body)
    .toMatchObject({ model: 'mock-model', input: longDraft, blocks: [{ type: 'text', text: longDraft }] });
});

test('reflows the French composer placeholder and an unchanged draft at the actual column width', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ai-harness-locale', 'fr');
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false }));
  });
  await page.setViewportSize({ width: 1100, height: 800 });
  await installMockApi(page, { sessions: [mockSession('reflow', 'Test de largeur')] });
  await page.goto('/chat/reflow');
  const input = page.getByPlaceholder(/Saisissez votre message/);
  await expect(input).toBeVisible(); await page.setViewportSize({ width: 320, height: 640 });
  const clipped = () => input.evaluate(el => el.scrollHeight - el.clientHeight);
  await expect.poll(clipped).toBeLessThanOrEqual(2);
  await expect.poll(async () => (await page.locator('.input-container').boundingBox())!.height).toBeLessThanOrEqual(136);
  await page.setViewportSize({ width: 1100, height: 800 });
  const text = 'Une note conservée pendant le changement de largeur. '.repeat(3);
  await input.fill(text); await page.setViewportSize({ width: 320, height: 640 });
  await expect(input).toHaveValue(text); await expect.poll(clipped).toBeLessThanOrEqual(2);
});

test('sizes the stacked navigation and keeps its search and selection across tablet reflow', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await installMockApi(page, {
    holdAgentRun: true,
    sessions: [mockSession('rail-split', 'Navigation review')],
    workspaceFiles: [{ path: 'README.md', content: '# Synthetic layout review' }],
  });
  await page.goto('/chat/rail-split');
  const rail = page.getByRole('complementary', { name: 'Main navigation' });
  const width = rail.getByRole('separator', { name: 'Resize navigation' });
  const height = rail.getByRole('separator', { name: 'Resize Files section' });
  const explorer = rail.getByRole('region', { name: 'Workspace explorer' });
  const search = explorer.getByRole('searchbox');
  const row = explorer.getByRole('button', { name: 'README.md', exact: true });
  const editor = page.getByRole('complementary', { name: 'File reader' });
  await expect(width).toHaveAttribute('aria-valuenow', '260');
  await width.press('Home');
  await expect(width).toHaveAttribute('aria-valuenow', '180');
  await width.press('End');
  await expect(width).toHaveAttribute('aria-valuenow', '480');
  await width.press('Enter');
  await expect(width).toHaveAttribute('aria-valuenow', '260');
  await width.press('Shift+ArrowRight');
  await expect(width).toHaveAttribute('aria-valuenow', '292');
  const drag = async (target: typeof width, x: number, y: number) => {
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + x, box.y + box.height / 2 + y, { steps: 4 });
    await page.mouse.up();
  };
  await drag(width, 28, 0);
  await expect(width).toHaveAttribute('aria-valuenow', '320');
  await expect(rail).toHaveCSS('width', '320px');
  const initialHeight = Number(await height.getAttribute('aria-valuenow'));
  const maxHeight = Number(await height.getAttribute('aria-valuemax'));
  await height.press('End');
  await expect(height).toHaveAttribute('aria-valuenow', String(maxHeight));
  await height.press('Home');
  await expect(height).toHaveAttribute('aria-valuenow', '220');
  await height.press('Enter');
  await expect(height).toHaveAttribute('aria-valuenow', String(initialHeight));
  await height.press('ArrowUp');
  await drag(height, 0, -40);
  const preferred = String(initialHeight + 52);
  await expect(height).toHaveAttribute('aria-valuenow', preferred);
  await explorer.getByRole('button', { name: 'Search files', exact: true }).press('Enter');
  await search.fill('README');
  await row.click();
  await expect(editor.locator('.file-viewer > header')).toContainText('README.md');
  const source = editor.getByRole('button', { name: 'Source', exact: true });
  await source.focus();
  for (const [w, h] of [[960, 900], [820, 390], [641, 900], [1440, 900]]) {
    await page.setViewportSize({ width: w!, height: h! });
    await expect(rail).toHaveCSS('position', 'relative');
    await expect(source).toBeFocused();
    await expect(search).toHaveValue('README');
    await expect(editor.locator('.file-viewer > header')).toContainText('README.md');
    if (w === 960) await expect(width).toHaveAttribute('aria-valuenow', '240');
    if (w === 820) await expect.poll(async () => Number(await height.getAttribute('aria-valuenow'))).toBeLessThan(Number(preferred));
  }
  await expect(width).toHaveAttribute('aria-valuenow', '320');
  await expect(height).toHaveAttribute('aria-valuenow', preferred);
  const searchTrigger = rail.getByRole('button', { name: 'Search conversations', exact: true });
  const sessionSearch = rail.getByRole('searchbox', { name: 'Search conversations', exact: true });
  await expect(sessionSearch).toBeHidden();
  await searchTrigger.press('Enter');
  await expect(sessionSearch).toBeFocused();
  await sessionSearch.fill('Navigation');
  await page.keyboard.press('Escape');
  await expect(sessionSearch).toHaveValue('');
  await expect(sessionSearch).toBeFocused();
  await sessionSearch.fill('Navigation');
  await searchTrigger.press('Enter');
  await expect(searchTrigger).toBeFocused();
  await expect(sessionSearch).toBeHidden();
  const recent = rail.getByRole('button', { name: 'Recent conversations', exact: true });
  await recent.press('Enter');
  await expect(recent).toHaveAttribute('aria-pressed', 'true');
  await recent.press('Enter');
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await draft.fill('Review the three navigation modes');
  await page.getByRole('button', { name: 'Send', exact: true }).press('Enter');
  const stop = page.getByRole('button', { name: 'Stop model', exact: true });
  await expect(stop).toBeVisible();
  await draft.fill('Keep this unsent note');
  const mode = rail.getByRole('button', { name: 'Tabbed navigation', exact: true });
  await mode.press('Enter');
  await expect(mode).toBeFocused();
  await expect(explorer).toBeHidden();
  await rail.getByRole('button', { name: 'Files navigation', exact: true }).press('Enter');
  await expect(height).toBeHidden();
  await expect(search).toHaveValue('README');
  await expect(editor.locator('.file-viewer > header')).toContainText('README.md');
  await rail.getByRole('button', { name: 'Conversation navigation', exact: true }).press('Enter');
  await searchTrigger.press('Enter');
  await expect(sessionSearch).toHaveValue('Navigation');
  await mode.press('Enter');
  await expect(height).toHaveAttribute('aria-valuenow', preferred);
  await expect(draft).toHaveValue('Keep this unsent note');
  await expect(page.getByRole('log')).toHaveAttribute('aria-busy', 'true');
  expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
  expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
  await stop.press('Enter');
  await expect(stop).toBeHidden();
  await page.reload();
  await expect(width).toHaveAttribute('aria-valuenow', '320');
  await expect(height).toHaveAttribute('aria-valuenow', preferred);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Toggle navigation' }).click();
  await expect(page.getByRole('dialog', { name: 'Main navigation' })).toHaveCSS('width', '280px');
  await expect(width).toBeHidden();
});

test('preserves the rail width preference through a constrained split and the phone drawer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await installMockApi(page, {
    holdAgentRun: true,
    sessions: [mockSession('rail-width', 'Rail width review')],
    workspaceFiles: [{ path: 'README.md', content: '# Synthetic rail review' }],
  });
  await page.goto('/chat/rail-width?cwd=%2Fworkspace');
  const rail = page.getByRole('complementary', { name: 'Main navigation' });
  const width = rail.getByRole('separator', { name: 'Resize navigation' });
  const nav = page.getByRole('button', { name: 'Toggle navigation', exact: true });
  const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
  const path = reader.locator('.viewer-path');
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await expect(width).toHaveAttribute('aria-valuenow', '260');
  await width.press('End');
  await expect(width).toHaveAttribute('aria-valuenow', '480');
  await width.dblclick();
  await expect(width).toHaveAttribute('aria-valuenow', '260');
  await expect(width).toBeFocused();
  await width.press('End');
  await expect(width).toHaveAttribute('aria-valuenow', '480');

  await draft.fill('Hold this review');
  await page.getByRole('button', { name: 'Send', exact: true }).press('Enter');
  const stop = page.getByRole('button', { name: 'Stop model', exact: true });
  await expect(stop).toBeVisible();
  await draft.fill('Keep this draft');
  await rail.getByRole('button', { name: 'README.md', exact: true }).press('Enter');
  await expect(path).toHaveText('README.md');
  await page.setViewportSize({ width: 960, height: 900 });
  await expect(width).toHaveAttribute('aria-valuemin', '180');
  await expect(width).toHaveAttribute('aria-valuemax', '240');
  await expect(width).toHaveAttribute('aria-valuenow', '240');
  await expect(page.locator('main.main-content')).toHaveCSS('width', '420px');
  await width.press('ArrowRight');
  await expect(width).toHaveAttribute('aria-valuenow', '240');
  const box = (await width.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y, { steps: 4 });
  await page.mouse.up();
  await expect(width).toHaveAttribute('aria-valuenow', '240');
  await nav.press('Enter');
  await expect(rail).toBeHidden();
  await expect(nav).toBeFocused();
  await expect(path).toHaveText('README.md');
  await nav.press('Enter');
  await expect(nav).toBeFocused();
  await expect(width).toHaveAttribute('aria-valuenow', '240');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(width).toHaveAttribute('aria-valuenow', '480');
  await expect(path).toHaveText('README.md');

  await nav.press('Enter');
  await expect(rail).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  const drawerToggle = page.locator('.app > button.mobile-menu');
  await drawerToggle.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Main navigation', exact: true });
  await expect(drawer).toHaveCSS('width', '280px');
  await expect(drawer.getByRole('separator', { name: 'Resize navigation' })).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(drawerToggle).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(drawerToggle).toHaveCount(0);
  await expect(rail).toBeHidden();
  await nav.press('Enter');
  await expect(width).toHaveAttribute('aria-valuenow', '480');
  await expect(path).toHaveText('README.md');
  await expect(draft).toHaveValue('Keep this draft');
  await expect(stop).toBeVisible();
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
  expect(api.requests.filter(request => request.path === '/api/agent/runs' && request.method === 'POST')).toHaveLength(1);
  expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
});

test('resets and folds the stacked Files section without disturbing the reader', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await installMockApi(page, {
    holdAgentRun: true,
    sessions: [mockSession('stacked-files', 'Review the Files section')],
    workspaceFiles: [
      { path: 'docs/review.md', content: Array.from({ length: 120 }, (_, i) => `Synthetic review line ${i + 1}`).join('\n') },
    ],
  });
  await page.goto('/chat/stacked-files?cwd=%2Fworkspace');
  const rail = page.getByRole('complementary', { name: 'Main navigation' });
  const splitter = rail.getByRole('separator', { name: 'Resize Files section' });
  const explorer = rail.getByRole('region', { name: 'Workspace explorer' });
  const folder = explorer.getByRole('button', { name: 'docs', exact: true });
  const search = explorer.getByRole('searchbox');
  const file = explorer.getByRole('button', { name: 'review.md', exact: true });
  const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
  const source = reader.locator('.viewer-content');
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await expect(splitter).toBeVisible();
  const defaultHeight = Number(await splitter.getAttribute('aria-valuenow'));
  const preferredHeight = String(defaultHeight + 32);
  await splitter.press('Shift+ArrowUp');
  await expect(splitter).toHaveAttribute('aria-valuenow', preferredHeight);
  await splitter.dblclick();
  await expect(splitter).toHaveAttribute('aria-valuenow', String(defaultHeight));
  await expect(splitter).toBeFocused();
  await splitter.press('Shift+ArrowUp');
  await expect(splitter).toHaveAttribute('aria-valuenow', preferredHeight);

  await draft.fill('Hold this review');
  await page.getByRole('button', { name: 'Send', exact: true }).press('Enter');
  const stop = page.getByRole('button', { name: 'Stop model', exact: true });
  await expect(stop).toBeVisible();
  await draft.fill('Keep this draft');
  await folder.press('Enter');
  await file.press('Enter');
  await expect(source).toContainText('Synthetic review line 120');
  await source.evaluate(node => { node.scrollTop = 500; });
  const readPosition = await source.evaluate(node => node.scrollTop);
  expect(readPosition).toBeGreaterThan(0);
  await explorer.getByRole('button', { name: 'Search files', exact: true }).press('Enter');
  await search.fill('review');
  const result = explorer.locator('.file-search-results button[aria-current="true"]');
  await expect(result).toHaveCount(1);
  await explorer.getByRole('button', { name: 'File options', exact: true }).press('Enter');
  await explorer.getByRole('button', { name: 'Collapse workspace explorer', exact: true }).press('Enter');
  const reopen = explorer.getByRole('button', { name: 'Expand workspace explorer', exact: true });
  await expect(reopen).toBeFocused();
  await expect(splitter).toBeHidden();
  await expect(reader.locator('.viewer-path')).toHaveText('docs/review.md');
  expect(await source.evaluate(node => node.scrollTop)).toBe(readPosition);
  await reopen.press('Enter');
  await expect(explorer.getByRole('button', { name: 'Files', exact: true })).toBeFocused();
  await expect(splitter).toHaveAttribute('aria-valuenow', preferredHeight);
  await expect(search).toHaveValue('review');
  await expect(result).toHaveCount(1);

  const mode = rail.getByRole('button', { name: 'Tabbed navigation', exact: true });
  await mode.press('Enter');
  await expect(mode).toBeFocused();
  await expect(splitter).toBeHidden();
  const files = rail.getByRole('button', { name: 'Files navigation', exact: true });
  await files.press('Enter');
  await expect(files).toBeFocused();
  await expect(splitter).toBeHidden();
  await expect(search).toHaveValue('review');
  await mode.press('Enter');
  await expect(mode).toBeFocused();
  await expect(splitter).toHaveAttribute('aria-valuenow', preferredHeight);
  await expect(search).toHaveValue('review');
  await search.clear();
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  await expect(file).toHaveAttribute('aria-current', 'true');
  expect(await source.evaluate(node => node.scrollTop)).toBe(readPosition);
  await expect(draft).toHaveValue('Keep this draft');
  await expect(stop).toBeVisible();
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
  expect(api.requests.filter(request => request.path === '/api/agent/runs' && request.method === 'POST')).toHaveLength(1);
  expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
});

test.describe('coarse navigation rail', () => {
  test.use({ viewport: { width: 960, height: 900 }, hasTouch: true, isMobile: true });

  test('keeps every rail control inside a 180px rail in all three views', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ai-harness-sidebar-width', '180'));
    await installMockApi(page, { sessions: [mockSession('coarse-rail', 'Coarse navigation')],
      workspaceFiles: [{ path: 'README.md', content: '# Synthetic rail' }] });
    await page.goto('/chat/coarse-rail?cwd=%2Fworkspace');
    const rail = page.getByRole('complementary', { name: 'Main navigation' });
    await expect(rail).toHaveCSS('width', '180px');
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const cells = rail.locator('.sidebar-header button');
    const check = async (count: number) => {
      await expect(cells).toHaveCount(count);
      for (const cell of await cells.all()) {
        await expect(cell).toBeInViewport({ ratio: 1 });
        expect(await cell.evaluate(element => {
          const box = element.getBoundingClientRect();
          const bounds = element.closest('.sidebar')!.getBoundingClientRect();
          return box.width >= 44 && box.height >= 44 && box.left >= bounds.left && box.right <= bounds.right;
        })).toBe(true);
      }
    };
    await check(4);
    const mode = rail.getByRole('button', { name: 'Tabbed navigation', exact: true });
    await mode.press('Enter');
    await check(6);
    await expect(mode).toBeFocused();
    const files = rail.getByRole('button', { name: 'Files navigation', exact: true });
    await files.tap();
    await check(4);
    await expect(files).toHaveAttribute('aria-pressed', 'true');
    await expect(rail.getByRole('region', { name: 'Workspace explorer' }).getByRole('button', { name: 'README.md', exact: true })).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Settings', exact: true })).toBeInViewport({ ratio: 1 });
    await mode.press('Enter');
    await expect(mode).toBeFocused();
    await check(4);
  });

  test('320px drawer keeps locale and New reachable and restores its opener', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const api = await installMockApi(page, { sessions: [mockSession('short-rail', 'Original conversation')] });
    await page.goto('/chat/short-rail?cwd=%2Fworkspace');
    const opener = page.getByRole('button', { name: 'Toggle navigation', exact: true });
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('Draft in the original conversation');
    await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
    await opener.press('Enter');
    const drawer = page.getByRole('dialog', { name: 'Main navigation' });
    await expect(drawer).toHaveCSS('width', '272px');
    await expect(drawer.getByRole('link', { name: /Original conversation/ })).toBeInViewport({ ratio: 1 });
    await page.locator('.mobile-backdrop').tap({ position: { x: 310, y: 180 } });
    await expect(opener).toBeFocused();
    await expect(drawer).toHaveCount(0);
    await opener.press('Enter');
    const language = await openLanguageSettings(page);
    await expect(language).toBeInViewport({ ratio: 1 });
    await language.selectOption('fr');
    await closeSettings(page);
    await page.getByRole('button', { name: 'Afficher ou masquer la navigation', exact: true }).press('Enter');
    const frenchDrawer = page.getByRole('dialog', { name: 'Navigation principale' });
    const settings = frenchDrawer.getByRole('button', { name: 'Réglages', exact: true });
    const newChat = frenchDrawer.getByRole('button', { name: 'Nouvelle conversation', exact: true });
    for (const control of [settings, newChat]) {
      await expect(control).toBeInViewport({ ratio: 1 });
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await newChat.tap();
    await expect(page).toHaveURL(/\/chat\/draft/);
    await expect(frenchDrawer).toHaveCount(0);
    const frenchOpener = page.getByRole('button', { name: 'Afficher ou masquer la navigation', exact: true });
    await frenchOpener.press('Enter');
    await frenchDrawer.getByRole('link', { name: /Original conversation/ }).tap();
    await expect(page.getByRole('textbox', { name: 'Zone de rédaction', exact: true })).toHaveValue('Draft in the original conversation');
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')).toBe(false);
  });
});

test('uses a compact shell strip with reachable navigation, Files and overflow', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installMockApi(page, {
    sessions: [mockSession('shell-strip', 'Compact toolbar')],
    workspaceFiles: [{ path: 'README.md', content: '# Synthetic layout review' }],
  });
  await page.goto('/chat/shell-strip');
  const toolbar = page.locator('.chat-toolbar');
  const nav = page.getByRole('button', { name: 'Toggle navigation', exact: true });
  const files = toolbar.getByRole('button', { name: 'Workspace explorer', exact: true });
  const drawer = page.locator('.sidebar');
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const more = toolbar.getByRole('button', { name: 'More conversation actions', exact: true });
  await expect(nav).toHaveAttribute('aria-expanded', 'true');
  await expect(toolbar).toHaveCSS('min-height', '36px');
  await draft.fill('Keep this draft');
  await nav.press('Enter');
  await expect(drawer).toHaveCount(0);
  await expect(nav).toBeFocused();
  await nav.press('Enter');
  await expect(drawer).toBeVisible();
  await expect(files).toHaveAttribute('aria-expanded', 'true');
  await files.press('Enter');
  await expect(page.getByRole('region', { name: 'Workspace explorer' })).toHaveCount(0);
  await files.press('Enter');
  await expect(page.getByRole('region', { name: 'Workspace explorer' })).toBeVisible();
  await draft.focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(draft).toBeFocused();
  await expect(toolbar).toHaveCSS('min-height', '44px');
  await more.press('Enter');
  await expect(toolbar.getByRole('button', { name: 'Information', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(files).toBeInViewport({ ratio: 1 });
  await expect(draft).toHaveValue('Keep this draft');
});

test('aligns the desktop composer with the reading column without stretching the model selector', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await installMockApi(page, { sessions: [mockSession('aligned-composer', 'Review', [
    { role: 'assistant', content: 'A response to review.' },
  ])] });
  await page.goto('/chat/aligned-composer?cwd=%2Fworkspace');
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const response = page.locator('.message.assistant .message-content');
  const model = page.locator('input[list="model-suggestions"]');
  await expect(draft).toBeVisible(); await expect(response).toBeVisible();
  const [composer, answer, modelBox] = await Promise.all([page.locator('.composer-frame').boundingBox(), response.boundingBox(), model.boundingBox()]);
  expect(Math.abs(composer!.x - answer!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(composer!.width - answer!.width)).toBeLessThanOrEqual(1);
  expect(modelBox!.width).toBeLessThanOrEqual(288);
  await draft.fill('Unsent review'); await model.focus(); await expect(model).toBeFocused();
  await expect(draft).toHaveValue('Unsent review');
  expect(api.requests.some(request => request.method === 'PATCH' || request.path === '/api/agent/runs' && request.method === 'POST')).toBe(false);
});

for (const [locale, theme, width, height] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
] as const) test.describe(`compact shell states ${locale}/${width}`, () => {
  const phone = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  test('keeps shell actions contextual across empty, held and refused turns', async ({ page }, testInfo) => {
    const id = 'compact-shell', title = fr ? 'Revue du projet' : 'Project review';
    const diagnostic = 'Synthetic provider refused this turn — été.';
    const api = await installMockApi(page, { sessions: [mockSession(id, title)],
      fileManagerAvailable: true, stream: [{ type: 'error', content: diagnostic }] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: true,
        theme, contentWidth: 1200, fontSize: 18 }));
    }, { locale, theme });
    const gate = Promise.withResolvers<void>();
    await page.route(`**/api/agent/sessions/${id}/events?*`, async route => {
      if (api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')) await gate.promise;
      await route.fallback();
    });
    const capture = (name: string) => page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled', caret: 'hide' });
    try {
      await page.goto(`/chat/${id}?cwd=%2Fworkspace`);
      const address = page.url();
      const nav = page.locator('.sidebar');
      const navigation = page.getByRole('button', { name: fr ? 'Afficher ou masquer la navigation' : 'Toggle navigation', exact: true });
      const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      const send = page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
      const stop = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
      const log = page.getByRole('log');
      const workspaceActions = nav.getByRole('button', { name: fr ? 'Actions de l’espace de travail' : 'Workspace actions', exact: true });
      const organization = nav.locator('.sidebar-organisation');
      const utilities = nav.locator('#workspace-utilities');
      const chrome = async () => {
        await expect(page.locator('.chat-toolbar')).toContainText(title);
        await expect(page.locator('.chat-toolbar')).toContainText('/workspace');
        expect(await page.locator('html').evaluate(node => {
          const styles = getComputedStyle(node);
          return { width: styles.getPropertyValue('--content-width'), font: styles.getPropertyValue('--base-font-size'),
            overflow: node.scrollWidth > innerWidth };
        })).toEqual({ width: '1200px', font: '18px', overflow: false });
        await expect(organization).not.toHaveAttribute('open', '');
        await expect(utilities).toBeHidden();
        await expect(page).toHaveURL(address);
      };
      await expect(log.getByRole('article')).toHaveCount(0);
      await expect(send).toBeDisabled();
      await expect(stop).toHaveCount(0);
      await chrome();
      await capture('shell-empty');
      const explorer = page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
      if (phone) {
        await navigation.tap();
        await nav.getByRole('button', { name: fr ? 'Navigation des fichiers' : 'Files navigation', exact: true }).tap();
      } else await explorer.click();
      await expect(workspaceActions).toBeVisible();
      await workspaceActions.press('Enter');
      await expect(workspaceActions).toHaveAttribute('aria-expanded', 'true');
      await expect(utilities.locator('.workspace-new-tab')).toHaveAttribute('target', '_blank');
      await expect(utilities.locator('.workspace-file-manager')).toBeVisible();
      await expect(utilities.locator('.workspace-linked-directories')).toBeVisible();
      await capture('shell-context');
      await page.keyboard.press('Escape');
      await expect(workspaceActions).toBeFocused();
      await expect(workspaceActions).toHaveAttribute('aria-expanded', 'false');
      if (phone) await page.keyboard.press('Escape'); else await explorer.click();
      const sent = 'Run the disposable review';
      await draft.fill(sent);
      if (phone) await send.tap(); else await send.press('Enter');
      await expect(stop).toBeInViewport({ ratio: 1 });
      await expect(log).toHaveAttribute('aria-busy', 'true');
      await expect(log).toContainText(sent);
      const parked = 'Unsent after admission — été';
      await draft.fill(parked);
      await chrome();
      await capture('shell-busy');
      gate.resolve();
      const notices = page.locator('.status-center');
      await expect(notices).toContainText(diagnostic);
      await expect(stop).toHaveCount(0);
      await expect(send).toBeEnabled();
      for (const control of [draft, send]) expect(await control.evaluate(element => {
        const box = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
      await expect(draft).toHaveValue(parked);
      await chrome();
      await capture('shell-error');
      const dismiss = notices.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
      if (phone) await dismiss.tap(); else await dismiss.press('Enter');
      await expect(notices).not.toContainText(diagnostic);
      await expect(log.getByText(sent, { exact: true })).toBeVisible();
      await expect(draft).toHaveValue(parked);
      expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
      expect(api.requests.some(request => request.path.endsWith('/stop') || request.method === 'PATCH')).toBe(false);
    } finally { gate.resolve(); }
  });
});

for (const [locale, theme, width, height] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
] as const) test.describe(`complete conversation toolbar ${locale}/${width}`, () => {
  const phone = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  test('traverses named commands and replaces the owned top panel without dispatch', async ({ page }, testInfo) => {
    const id = 'toolbar-current';
    const previous = mockSession('toolbar-before', 'Before');
    const current = mockSession(id, 'Toolbar review', Array.from({ length: 10 }, (_, index) => ({
      role: index % 2 ? 'assistant' as const : 'user' as const, content: `Toolbar entry ${index + 1}`,
    })));
    const next = mockSession('toolbar-after', 'After');
    const api = await installMockApi(page, { sessions: [previous, current, next],
      capabilities: { systemPrompt: 'Read only', tools: [] } });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const route = (sessionId: string) => `/chat/${sessionId}?cwd=%2Fworkspace`;
    await page.goto(route(id));
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    const toolbar = page.locator('.chat-toolbar');
    const familyName = fr ? 'Famille de conversations' : 'Conversation family';
    const family = toolbar.getByRole('button', { name: new RegExp(`^${familyName} · `) });
    const more = toolbar.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions', exact: true });
    const actions = toolbar.getByRole('navigation', { name: fr ? 'Actions de conversation' : 'Conversation actions', includeHidden: true });
    const labels = fr ? ['Branches', 'Générer le titre', 'Contexte', 'Outils', 'Conversation précédente', 'Conversation suivante', 'Chats latéraux', 'Carte de la conversation', 'Informations']
      : ['Branches', 'Generate title', 'Context', 'Tools', 'Previous conversation', 'Next conversation', 'Side chats', 'Conversation map', 'Information'];
    const panelIndexes = [0, 2, 3, 8, 7];
    const commands = labels.map(name => actions.getByRole('button', { name, exact: true, includeHidden: true }));
    const historyLabel = fr ? 'Historique complet' : 'Full history';
    const history = actions.getByRole('link', { name: historyLabel, exact: true, includeHidden: true });
    const diagnostics = actions.getByRole('button', { name: 'Diagnostics', exact: true, includeHidden: true });
    if (!phone) for (const index of [4, 5, 7]) await expect(commands[index]!).toBeHidden();
    await family.focus();
    await page.keyboard.press('Tab');
    await expect(more).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(actions.getByRole('button')).toHaveCount(10);
    const ordered = [[history, historyLabel], ...[1, 2, 3].map(i => [commands[i]!, labels[i]!] as const), [diagnostics, 'Diagnostics'],
      ...[0, 6, 4, 5, 7, 8].map(i => [commands[i]!, labels[i]!] as const)] as const;
    for (const [control, label] of ordered) {
      await page.keyboard.press('Tab');
      await expect(control, label).toBeFocused();
      await expect(control).toBeEnabled();
      if (phone) {
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        await expect(control.locator(':scope > .ui-icon')).toBeVisible();
        expect(await control.innerText()).toBe('');
      }
      await expect(control).toHaveAccessibleName(label);
      const visibleLabel = control.locator('.toolbar-label:visible');
      if (await visibleLabel.count()) await expect(visibleLabel).toHaveText(label);
      else await expect(page.locator('.icon-control-hint')).toHaveText(label);
    }
    await page.screenshot({ path: testInfo.outputPath('toolbar-names.png'), animations: 'disabled', caret: 'hide' });
    await page.keyboard.press('Escape');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(more).toBeFocused();
    const activate = async (control: typeof family, exitsStrip = false) => {
      if (phone) {
        if (await more.getAttribute('aria-expanded') === 'false') await more.tap();
        await control.scrollIntoViewIfNeeded();
        expect(await control.evaluate(element => {
          const box = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        })).toBe(true);
        await control.tap();
        await expect(more).toHaveAttribute('aria-expanded', String(!exitsStrip));
      } else {
        if (!(await control.isVisible())) await more.press('Enter');
        await control.press('Enter');
      }
    };
    const branches = page.getByRole('navigation', { name: labels[0], exact: true });
    const context = page.getByRole('region', { name: labels[2], exact: true });
    const tools = page.getByRole('region', { name: labels[3], exact: true });
    const info = page.getByRole('complementary', { name: labels[8], exact: true });
    const map = page.getByRole('complementary', { name: labels[7], exact: true });
    const familyPanel = page.getByRole('complementary', { name: familyName, exact: true });
    const panels = [branches, context, tools, info, map, familyPanel];
    for (const [index, panel] of panels.entries()) {
      if (panel === familyPanel) {
        if (phone) { await more.tap(); await family.tap(); } else await family.press('Enter');
        await expect(family).toHaveAttribute('aria-expanded', 'true');
      } else {
        const command = panelIndexes[index]!;
        await activate(commands[command]!);
        const label = labels[command]!;
        if (phone) await expect(more).toHaveAccessibleDescription(`${fr ? 'Panneau ouvert :' : 'Open panel:'} ${label}`);
      }
      if (!phone) {
        for (const [peer, command] of panelIndexes.entries()) {
          await expect(commands[command]!).toHaveAttribute('aria-expanded', String(peer === index));
        }
      }
      await expect(panel).toBeVisible();
      for (const peer of panels) if (peer !== panel) await expect(peer).toHaveCount(0);
      await expect(page).toHaveURL(address);
    }
    await page.keyboard.press('Escape');
    await expect(familyPanel).toHaveCount(0);
    await activate(commands[6]!, true);
    const side = page.getByRole('complementary', { name: labels[6], exact: true });
    await expect(side).toBeVisible();
    await expect(commands[6]!).toHaveAttribute('aria-expanded', 'true');
    const closeSide = side.getByRole('button', { name: fr ? 'Fermer le panneau latéral' : 'Close side chat panel', exact: true });
    if (phone) await closeSide.tap(); else await closeSide.press('Enter');
    await expect(side).toHaveCount(0);
    await expect(commands[6]!).toHaveAttribute('aria-expanded', 'false');
    await expect(draft).toHaveValue('Draft — à conserver');
    await activate(commands[4]!, true);
    await expect(page).toHaveURL(new URL(route(previous.id), address).href);
    await activate(commands[5]!, true);
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(request => request.method !== 'GET' && /^\/api\/(agent\/(runs|commands)|sessions\/[^/]+\/side-chats)(\/|$)/.test(request.path))).toBe(false);
  });
});

for (const [locale, theme, width, height, touch] of [
  ['fr', 'light', 1024, 768, true], ['en', 'dark', 1180, 820, true],
  ['en', 'light', 1440, 900, false], ['fr', 'dark', 1440, 900, false],
] as const) test.describe(`wide conversation toolbar ${locale} ${width}`, () => {
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('keeps direct actions reachable without a second header row', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const session = mockSession('wide-toolbar', 'Review', Array.from({ length: 10 }, (_, index) => ({
      role: 'assistant' as const, content: `Review note ${index + 1}`,
    })));
    const api = await installMockApi(page, { sessions: [session, mockSession('other-toolbar', 'Other conversation')] });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: true, theme }));
    }, { locale, theme });
    await page.goto('/chat/wide-toolbar?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    await draft.blur();
    const toolbar = page.locator('.chat-toolbar');
    const actions = toolbar.getByRole('navigation', { name: fr ? 'Actions de conversation' : 'Conversation actions' });
    const infoName = fr ? 'Informations' : 'Information';
    const button = actions.getByRole('button', { name: infoName, exact: true });
    await expect(button).toBeVisible();
    await expect(actions.getByRole('button', { name: fr ? 'Générer le titre' : 'Generate title', exact: true })).toBeVisible();
    await expect(actions.getByRole('button')).toHaveCount(7);
    await expect(actions.getByRole('link', { name: fr ? 'Historique complet' : 'Full history' })).toBeVisible();
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('wide-toolbar.png'), animations: 'disabled', caret: 'hide' });
    const targets = await actions.getByRole('button').evaluateAll(elements => elements.map(element => {
      const { width, height, top, bottom } = element.getBoundingClientRect();
      return { width, height, top, bottom };
    }));
    expect(Math.max(...targets.map(target => target.bottom)) - Math.min(...targets.map(target => target.top))).toBeLessThanOrEqual(44);
    expect((await toolbar.boundingBox())!.height).toBeLessThanOrEqual(54);
    if (touch) {
      expect(targets.every(target => target.width >= 44 && target.height >= 44)).toBe(true);
      const { x, y, width, height } = (await button.boundingBox())!;
      await page.touchscreen.tap(x + width - 2, y + height - 2);
    } else await button.press('Enter');
    const info = page.getByRole('complementary', { name: infoName, exact: true });
    await expect(info).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(info).toBeHidden();
    await expect(button).toBeFocused();
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(request => request.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(request.path))).toBe(false);
  });
});

for (const [locale, theme, width, height] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
] as const) test.describe(`information close target ${locale} ${width}`, () => {
  const touch = width < 960;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('closes the named session panel without disturbing the conversation', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      let text = '', refused = true;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => text,
        writeText: async (value: string) => {
          if (refused) { refused = false; throw new DOMException('Denied', 'NotAllowedError'); }
          text = value;
        },
      } });
    });
    const api = await installMockApi(page, { sessions: [mockSession('info-close', 'Review', [
      { role: 'assistant', content: 'Review note' },
    ])] });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/info-close?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    const name = fr ? 'Informations' : 'Information';
    const toolbar = page.locator('.chat-toolbar');
    const action = toolbar.getByRole('button', { name, exact: true });
    const more = toolbar.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions', exact: true });
    if (touch) { await more.tap(); await action.tap(); }
    else await action.press('Enter');
    const info = page.getByRole('complementary', { name, exact: true });
    const close = info.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
    await expect(close).toBeInViewport({ ratio: 1 });
    const id = info.locator('dd').first();
    await expect(id).toContainText('info-close');
    if (!touch) await close.focus();
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('information-close.png'), animations: 'disabled', caret: 'hide' });
    if (touch) {
      const target = (await close.boundingBox())!;
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      const firstValue = (await id.boundingBox())!;
      expect(firstValue.x + firstValue.width).toBeLessThanOrEqual(target.x);
      expect(await id.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element.firstChild!);
        return range.getClientRects().length;
      })).toBe(1);
      await page.touchscreen.tap(target.x + target.width - 2, target.y + target.height - 2);
    } else await close.press('Enter');
    await expect(info).toBeHidden();
    await expect(action).toBeFocused();
    if (touch) await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.filter(request => request.method === 'GET' && request.path === '/api/sessions/info-close/info')).toHaveLength(1);

    if (touch) await action.tap();
    else await action.press('Enter');
    const copyId = id.getByRole('button');
    const activateCopy = async (button: typeof copyId) => {
      if (!touch) { await button.press('Enter'); return; }
      await expect(button).toBeInViewport({ ratio: 1 });
      const target = (await button.boundingBox())!;
      expect(Math.min(target.width, target.height), 'Information Copy touch target').toBeGreaterThanOrEqual(44);
      const point = { x: target.x + target.width / 2, y: target.y + target.height - 2 };
      expect(await button.evaluate((element, { x, y }) => element.contains(document.elementFromPoint(x, y)), point)).toBe(true);
      await page.touchscreen.tap(point.x, point.y);
    };
    await activateCopy(copyId);
    const status = id.getByRole('status');
    await expect(status).toHaveText(fr ? 'Copie impossible.' : 'Could not copy.');
    await expect(copyId).toBeFocused();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('');
    await page.screenshot({ path: testInfo.outputPath('information-copy-refused.png'), animations: 'disabled', caret: 'hide' });
    const fields = fr ? ['ID', 'Fichier de session', 'Espace de travail'] : ['ID', 'Session file', 'Workspace'];
    const values = ['info-close', 'info-close.jsonl', '/workspace'];
    for (const [index, field] of fields.entries()) {
      const button = info.getByRole('button', { name: `${fr ? 'Copier :' : 'Copy:'} ${field}`, exact: true });
      await activateCopy(button);
      await expect(button.locator('..').getByRole('status')).toHaveText(fr ? 'Copié.' : 'Copied.');
      await expect(button).toBeFocused();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(values[index]);
    }
    await page.screenshot({ path: testInfo.outputPath('information-copy-complete.png'), animations: 'disabled', caret: 'hide' });
    await expect(info.getByRole('link')).toHaveAttribute('href', '/api/sessions/info-close/export?format=json');
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(errors).toEqual([]);
    expect(api.requests.some(request => request.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(request.path))).toBe(false);
  });
});

for (const [locale, theme, width, height] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
] as const) test.describe(`context disclosure target ${locale} ${width}`, () => {
  const touch = width < 960;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('reads tool details without refetching and recovers after explicit reopen', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const promptTail = 'finPromptÉté';
    const prompt = `Keep the synthetic review read-only.\n${'projectInstruction'.repeat(10)}${promptTail}`;
    const marker = 'finÉté';
    const parameters = { type: 'object', required: ['path'], properties: { path: { const: `${'reviewFixture'.repeat(12)}${marker}` } } };
    const api = await installMockApi(page, {
      sessions: [mockSession('context-target', 'Review', [{ role: 'assistant', content: 'Review note' }])],
      capabilities: { systemPrompt: prompt, tools: [
        { name: 'read', description: 'Read one source file.', parameters },
      ] },
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    let releaseRead!: () => void;
    const pendingRead = new Promise<void>(resolve => { releaseRead = resolve; });
    const capabilitiesUrl = '**/api/agent/sessions/context-target/capabilities';
    await page.route(capabilitiesUrl, async route => { await pendingRead; await route.fallback(); });
    await page.goto('/chat/context-target?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    const toolbar = page.locator('.chat-toolbar');
    const more = toolbar.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions', exact: true });
    const context = toolbar.getByRole('button', { name: fr ? 'Contexte' : 'Context', exact: true });
    const openPanel = async (control: typeof context) => {
      if (touch) {
        if (await more.getAttribute('aria-expanded') === 'false') await more.tap();
        await control.tap();
      }
      else await control.press('Enter');
    };
    const openContext = () => openPanel(context);
    const read = page.waitForRequest(capabilitiesUrl);
    await openContext();
    await read;
    const loading = page.getByRole('main').getByRole('status').filter({ hasText: fr ? /^Chargement…$/ : /^Loading…$/ });
    try {
      await expect(loading).toBeVisible();
      await expect(draft).toHaveValue('Draft — à conserver');
      await page.mouse.move(0, height - 1);
      await page.screenshot({ path: testInfo.outputPath('context-pending.png'), animations: 'disabled', caret: 'hide' });
    } finally { releaseRead(); }
    const panel = page.locator('.capabilities-panel');
    await expect(loading).toBeHidden();
    const promptText = panel.locator(':scope > details:first-of-type pre');
    await expect(promptText).toBeVisible();
    expect(await promptText.textContent()).toBe(prompt);
    const promptOverflow = await promptText.evaluate(element => element.scrollWidth - element.clientWidth);
    await page.screenshot({ path: testInfo.outputPath('context-prompt.png'), animations: 'disabled', caret: 'hide' });
    expect(promptOverflow).toBe(0);
    await panel.locator(':scope > details:first-of-type > summary').click();
    const definition = panel.locator('.tool-definition');
    const summary = definition.locator('summary');
    await expect(summary).toHaveText('read');
    await expect(definition).not.toHaveAttribute('open');
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('context-disclosure.png'), animations: 'disabled', caret: 'hide' });
    if (touch) {
      for (const control of await panel.locator('summary').all()) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      const target = (await summary.boundingBox())!;
      expect(target.width).toBeGreaterThanOrEqual(44);
      await page.touchscreen.tap(target.x + 5, target.y + target.height - 2);
    } else await summary.press('Enter');
    await expect(definition).toHaveAttribute('open', '');
    await expect(definition.getByText('Read one source file.', { exact: true })).toBeVisible();
    const schema = definition.locator('pre');
    expect(await schema.textContent()).toBe(JSON.stringify(parameters, null, 2));
    if (!touch) {
      await expect(summary).toBeFocused();
      for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+Tab');
      await page.screenshot({ path: testInfo.outputPath('context-keyboard.png'), animations: 'disabled', caret: 'hide' });
      await expect(panel).toBeFocused();
      await expect(panel).toHaveAccessibleName(fr ? 'Contexte' : 'Context');
      const top = await panel.evaluate(element => element.scrollTop);
      await page.keyboard.press('End');
      await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBeGreaterThan(top);
      await expect.poll(() => panel.evaluate(element => Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop))).toBeLessThanOrEqual(1);
    }
    const geometry = await schema.evaluate((element, { marker, touch }) => {
      const text = element.firstChild!;
      const start = text.textContent!.indexOf(marker);
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, start + marker.length);
      const bounds = range.getBoundingClientRect();
      const panel = element.closest('.capabilities-panel')!;
      if (touch) panel.scrollTop += bounds.bottom - panel.getBoundingClientRect().bottom + 8;
      const tail = range.getBoundingClientRect();
      const frame = panel.getBoundingClientRect(), column = element.getBoundingClientRect();
      return { overflow: element.scrollWidth - element.clientWidth,
        visible: tail.left >= column.left && tail.right <= column.right && tail.top >= frame.top && tail.bottom <= frame.bottom };
    }, { marker, touch });
    await page.screenshot({ path: testInfo.outputPath('context-schema.png'), animations: 'disabled', caret: 'hide' });
    expect(geometry).toEqual({ overflow: 0, visible: true });
    if (touch) {
      await page.keyboard.press('Escape');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await expect(panel).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(touch ? more : context).toBeFocused();
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.filter(request => request.method === 'GET' && request.path === '/api/agent/sessions/context-target/capabilities')).toHaveLength(1);
    const refusal = fr ? 'Contexte temporairement indisponible.' : 'Context temporarily unavailable.';
    let releaseRefusal!: () => void;
    const refusedRead = new Promise<void>(resolve => { releaseRefusal = resolve; });
    const attempts: string[] = [];
    await page.route(capabilitiesUrl, async route => {
      attempts.push(route.request().method());
      if (attempts.length === 1) {
        await refusedRead;
        await route.fulfill({ status: 503, json: { error: refusal } });
      } else {
        await route.fulfill({ json: { systemPrompt: 'Fresh context after explicit reopen.', tools: [] } });
      }
    });
    try {
      await openContext();
      await expect(loading).toBeVisible();
      await expect(promptText).toHaveCount(0);
      await draft.focus();
      await expect(draft).toBeFocused();
    } finally { releaseRefusal(); }
    const notice = page.getByRole('alert').filter({ hasText: refusal });
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(panel).toHaveCount(0);
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(attempts).toEqual(['GET']);
    await page.screenshot({ path: testInfo.outputPath('context-refused.png'), animations: 'disabled', caret: 'hide' });
    await openContext();
    await expect(promptText).toHaveText('Fresh context after explicit reopen.');
    await expect(definition).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('context-reopened.png'), animations: 'disabled', caret: 'hide' });
    const dismiss = notice.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
    if (touch) await dismiss.tap();
    else await dismiss.press('Enter');
    await expect(notice).toHaveCount(0);
    expect(await promptText.evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const lines = Array.from(range.getClientRects());
      return lines.length > 0 && lines.every(rect =>
        element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)));
    })).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('context-recovered.png'), animations: 'disabled', caret: 'hide' });
    expect(attempts).toEqual(['GET', 'GET']);
    if (touch) {
      await panel.press('Escape');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await expect(panel).toBeVisible();
    }
    await panel.press('Escape');
    await expect(panel).toHaveCount(0);
    const staleDiagnostic = 'Retired Context read must stay silent.';
    let releaseStale!: () => void;
    const staleRead = new Promise<void>(resolve => { releaseStale = resolve; });
    await page.route(capabilitiesUrl, async route => {
      attempts.push(route.request().method());
      await staleRead;
      await route.fulfill({ status: 503, json: { error: staleDiagnostic } });
    }, { times: 1 });
    const lateResponse = page.waitForResponse(response => response.url().endsWith('/context-target/capabilities') && response.status() === 503);
    const infoName = fr ? 'Informations' : 'Information';
    const info = page.getByRole('complementary', { name: infoName, exact: true });
    const exportLink = info.getByRole('link');
    const exportHref = '/api/sessions/context-target/export?format=json';
    try {
      await openContext();
      await expect(loading).toBeVisible();
      await openPanel(toolbar.getByRole('button', { name: infoName, exact: true }));
      await expect(exportLink).toHaveAttribute('href', exportHref);
      await expect(panel).toHaveCount(0);
    } finally { releaseStale(); }
    expect(await (await lateResponse).finished()).toBeNull();
    await page.screenshot({ path: testInfo.outputPath('context-replaced-by-information.png'), animations: 'disabled', caret: 'hide' });
    await expect(exportLink).toHaveAttribute('href', exportHref);
    await expect(page.getByText(staleDiagnostic, { exact: true })).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    expect(attempts).toEqual(['GET', 'GET', 'GET']);
    expect(api.requests.filter(request => request.method === 'GET' && request.path === '/api/sessions/context-target/info')).toHaveLength(1);
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(request => request.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(request.path))).toBe(false);
  });
});

test('narrow Files Escape hands off focus before retirement and preserves an immediate reopen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await installMockApi(page, { holdAgentRun: true, sessions: [mockSession('files-handoff', 'Reader focus', [
    { role: 'assistant', content: '[Read fixture](file:notes.md)' },
  ])], workspaceFiles: [{ path: 'notes.md', content: '# Reader fixture', language: 'markdown' }] });
  await page.goto('/chat/files-handoff?cwd=%2Fworkspace');
  const address = page.url();
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await draft.fill('Hold this run');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const stop = page.getByRole('button', { name: 'Stop model', exact: true });
  await expect(stop).toBeVisible();
  await draft.fill('Park this draft — été');
  await page.getByRole('link', { name: 'Read fixture', exact: true }).click();
  const files = page.locator('.workspace-panel.panel-open');
  const tab = files.getByRole('tab', { name: 'notes.md', selected: true, exact: true });
  await expect(tab).toBeVisible();
  const trigger = page.getByRole('button', { name: 'Workspace explorer', exact: true });
  await trigger.evaluate(button => button.addEventListener('focus', () => {
    button.dataset.handoff = `${button.getAttribute('aria-expanded')}:${!!document.querySelector('.workspace-panel.panel-open')}`;
    (button as HTMLButtonElement).click(); // A newer explicit reopen before the close frame.
  }, { once: true }));
  await tab.press('Escape');
  await expect(trigger).toHaveAttribute('data-handoff', 'false:true');
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(tab).toBeVisible();
  await tab.press('Escape');
  await expect(files).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(stop).toBeVisible();
  await expect(draft).toHaveValue('Park this draft — été');
  await expect(page).toHaveURL(address);
  expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
});

test('dismisses the tablet file overlay without closing the selected file or run', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 900 });
  const api = await installMockApi(page, { holdAgentRun: true, sessions: [mockSession('tablet-reader', 'Tablet reader', [
    { role: 'assistant', content: '[Read fixture](file:notes.md)' },
  ])], workspaceFiles: [{ path: 'notes.md', content: Array.from({ length: 140 }, (_, i) => `Line ${i + 1}`).join('\n') }] });
  await page.goto('/chat/tablet-reader?cwd=%2Fworkspace');
  const address = page.url();
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await draft.fill('Hold this run');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('log')).toHaveAttribute('aria-busy', 'true');
  await draft.fill('Keep this draft');
  await page.getByRole('link', { name: 'Read fixture', exact: true }).click();
  const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
  const tab = reader.getByRole('tab', { name: 'notes.md', selected: true, exact: true });
  const trigger = page.getByRole('button', { name: 'Workspace explorer', exact: true });
  const row = page.locator('.sidebar .file-name[aria-current="true"]').filter({ hasText: 'notes.md' });
  const backdrop = page.locator('.tablet-reader-backdrop');
  const content = reader.locator('.viewer-content');
  await expect(reader.locator('#source-line-140')).toBeAttached();
  await content.evaluate(element => { element.scrollTop = 320; });
  expect(await content.evaluate(element => element.scrollTop)).toBe(320);
  for (const width of [820, 641, 959]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(tab).toBeVisible();
    await expect(backdrop).toBeVisible();
    await expect(backdrop).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.24)');
    await expect(reader.getByRole('separator')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 820) await backdrop.click({ position: { x: 30, y: 80 } });
    else if (width === 641) await tab.press('Escape');
    else await reader.getByRole('button', { name: 'Hide file reader', exact: true }).press('Enter');
    await expect(reader).toBeHidden();
    await expect(backdrop).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(row).toBeVisible();
    await expect(draft).toHaveValue('Keep this draft');
    await expect(page.getByRole('log')).toHaveAttribute('aria-busy', 'true');
    if (width === 820) await row.press('Enter');
    else await trigger.press('Enter');
    await expect(tab).toBeFocused();
    await expect.poll(() => content.evaluate(element => element.scrollTop)).toBe(320);
  }
  await page.setViewportSize({ width: 960, height: 900 });
  await expect(reader.getByRole('separator', { name: 'Resize file panel' })).toBeVisible();
  await expect(backdrop).toHaveCount(0);
  await page.setViewportSize({ width: 640, height: 900 });
  await expect(tab).toBeVisible();
  await expect(backdrop).toHaveCount(0);
  await expect(page).toHaveURL(address);
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
  expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
  expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
});

test('keeps chat controls reachable when the desktop file reader narrows the conversation', async ({ page }) => {
  await page.setViewportSize({ width: 1060, height: 720 });
  const api = await installMockApi(page, { holdAgentRun: true, sessions: [mockSession('reader-narrow', 'Reader width', [
    { role: 'assistant', content: '[Read fixture](file:notes.md)' },
  ]), mockSession('reader-other', 'Another conversation')], workspaceFiles: [{ path: 'notes.md', content: '# Reader fixture', language: 'markdown' }] });
  await page.goto('/chat/reader-narrow?cwd=%2Fworkspace');
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const family = page.getByRole('button', { name: /^Conversation family/ });
  await expect(family.locator('.subagent-toggle-label')).toBeVisible();
  await page.getByRole('link', { name: 'Read fixture', exact: true }).click();
  const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
  const width = reader.getByRole('separator', { name: 'Resize file panel' });
  await width.focus(); await width.press('End');
  await expect(width).toBeFocused();
  expect(Number(await width.getAttribute('aria-valuenow'))).toBe(Number(await width.getAttribute('aria-valuemax')));
  // The reader's temporary clamp now preserves a 420 px conversation column.
  expect((await page.locator('.chat-view').boundingBox())!.width).toBeCloseTo(420, 0);
  await expect(family.locator('.subagent-toggle-label')).toBeHidden();
  await expect(family.locator('.subagent-toggle-mobile')).toBeVisible();
  await expect(family.locator('.subagent-toggle-count')).toBeVisible();
  await family.focus(); await page.keyboard.press('Enter');
  await expect(family).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('complementary', { name: 'Conversation family', exact: true })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape'); await expect(family).toBeFocused();
  await expect(family).toHaveAttribute('aria-expanded', 'false');
  await composer.fill('Keep this response running'); await page.getByRole('button', { name: 'Send', exact: true }).click();
  const stop = page.getByRole('button', { name: 'Stop model', exact: true });
  await expect(stop).toBeVisible(); await composer.fill('Unsent beside the reader');
  const toolbar = page.locator('.chat-toolbar');
  const more = toolbar.getByRole('button', { name: 'More conversation actions', exact: true });
  await expect(more).toBeVisible();
  await more.focus(); await page.keyboard.press('Enter');
  const menu = toolbar.getByRole('navigation', { name: 'Conversation actions' });
  const [menuBox, chatBox] = await Promise.all([menu.boundingBox(), page.locator('.chat-view').boundingBox()]);
  expect(menuBox!.x).toBeGreaterThanOrEqual(chatBox!.x);
  expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(chatBox!.x + chatBox!.width);
  await stop.click({ trial: true });
  await menu.getByRole('button', { name: 'Information', exact: true }).press('Enter');
  await expect(more).toHaveAccessibleDescription('Open panel: Information');
  const info = page.getByRole('complementary', { name: 'Information', exact: true });
  await expect(info).toBeInViewport({ ratio: 1 });
  const infoBox = (await info.boundingBox())!;
  expect(infoBox.x).toBeGreaterThanOrEqual(chatBox!.x);
  expect(infoBox.x + infoBox.width).toBeLessThanOrEqual(chatBox!.x + chatBox!.width);
  await page.keyboard.press('Escape'); await expect(more).toBeFocused();
  await expect(more).not.toHaveAttribute('aria-description');
  await family.press('Enter');
  await expect(page.getByRole('complementary', { name: 'Conversation family', exact: true })).toBeInViewport({ ratio: 1 });
  await stop.click({ trial: true });
  await page.keyboard.press('Escape'); await expect(family).toBeFocused();
  const terminal = page.getByRole('button', { name: 'Open workspace terminal', exact: true });
  for (const control of [stop, composer, terminal, page.locator('.composer-submit')]) {
    await expect(control).toBeInViewport({ ratio: 1 }); await control.click({ trial: true });
  }
  await expect(page.locator('.chat-toolbar small')).toHaveText('/workspace');
  await expect(reader).toContainText('Reader fixture');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
  expect(api.requests.some(request => /\/(queue|stop)$/.test(request.path))).toBe(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await width.dblclick();
  await expect.poll(async () => Math.round((await toolbar.boundingBox())!.width)).toBe(575);
  const information = toolbar.getByRole('button', { name: 'Information', exact: true });
  await expect(information).toBeInViewport({ ratio: 1 });
  await expect(toolbar.getByRole('button', { name: 'Stop model', exact: true })).toHaveCount(0);
  await expect(page.locator('.composer-controls').getByRole('button', { name: 'Stop model', exact: true })).toBeInViewport({ ratio: 1 });
  await information.click({ trial: true });
  await stop.click({ trial: true });
  await expect(reader).toContainText('Reader fixture');
  await stop.focus(); await page.keyboard.press('Enter');
  await expect.poll(() => api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/stop')).length).toBe(1);
  await expect(stop).toBeHidden(); await expect(composer).toHaveValue('Unsent beside the reader');
  await reader.getByRole('button', { name: 'Close file notes.md', exact: true }).press('Enter');
  await expect(reader).toBeHidden(); await expect(composer).toHaveValue('Unsent beside the reader');
  await expect(family.locator('.subagent-toggle-label')).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(toolbar.getByRole('button', { name: 'Previous conversation', exact: true })).toHaveCount(0);
  await expect(toolbar.getByRole('button', { name: 'Information', exact: true })).toBeVisible();
});

for (const [locale, width, colorScheme] of [['en', 390, 'light'], ['fr', 320, 'dark']] as const) {
  test(`composer options leave the queue button clickable: ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(value => localStorage.setItem('ai-harness-locale', value), locale);
    const api = await installMockApi(page, { sessions: [mockSession('queue-hint', 'Worktree review')], holdAgentRun: true });
    await page.goto('/chat/queue-hint');
    const fr = locale === 'fr';
    const form = page.locator('.input-container');
    const draft = form.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const more = form.getByRole('button', { name: fr ? 'Plus de réglages' : 'More controls', exact: true });
    const queue = form.getByRole('button', { name: fr ? 'Ajouter' : 'Queue', exact: true });
    await draft.fill('Start the review');
    await form.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    await draft.fill('Keep the review focused');
    await more.hover();
    await expect(queue).toBeEnabled();
    expect(await queue.evaluate(button => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })).toBe(true);
    await expect(more).toHaveText(fr ? 'Plus de réglages' : 'More controls');
    await expect(more).toBeInViewport({ ratio: 1 });
    const target = await more.boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(44); expect(target!.height).toBeGreaterThanOrEqual(44);
    await test.info().attach(`queue-more-${locale}`, { body: await page.screenshot(), contentType: 'image/png' });
    await queue.click();
    await expect.poll(() => api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/queue'))
      .map(request => request.body)).toEqual([expect.objectContaining({ kind: 'steer', content: 'Keep the review focused' })]);
    const preset = form.getByRole('combobox', { name: fr ? 'Préréglage des outils' : 'Tool preset', exact: true });
    await more.focus(); await more.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true'); await expect(preset).toBeInViewport({ ratio: 1 });
    await preset.press('Escape');
    await expect(more).toBeFocused(); await expect(preset).toBeHidden();
    expect(api.requests.filter(request => request.method === 'PATCH')).toHaveLength(0);
  });
}

for (const [locale, width, colorScheme] of [['fr', 320, 'light'], ['en', 390, 'dark']] as const) test.describe(`pending queue touch ${locale}`, () => {
  test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, colorScheme });
  test('recalls exact text and clears only the pending queue', async ({ page }, testInfo) => {
    const fr = locale === 'fr', text = fr ? 'Relire la réponse complète — résumé' : 'Review the complete answer — summary';
    const api = await installMockApi(page, { sessions: [mockSession('queue-touch', 'Worktree review')], holdAgentRun: true });
    await page.addInitScript(({ locale, colorScheme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme: colorScheme }));
    }, { locale, colorScheme });
    await page.goto('/chat/queue-touch?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await composer.fill('Start the review');
    await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).tap();
    await composer.fill(text);
    await page.getByRole('button', { name: fr ? 'Ajouter' : 'Queue', exact: true }).tap();
    const pending = page.getByRole('region', { name: fr ? 'Messages en attente' : 'Pending agent messages', exact: true });
    const recall = pending.getByRole('button', { name: text, exact: true });
    const clear = pending.getByRole('button', { name: fr ? 'Vider les files' : 'Clear queues', exact: true });
    await expect(recall).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('pending-queue.png'), animations: 'disabled', caret: 'hide' });
    for (const action of [recall, clear]) {
      const target = (await action.boundingBox())!;
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      await expect(action).toBeInViewport({ ratio: 1 });
    }
    const queued = api.requests.filter(r => r.method === 'POST' && r.path.endsWith('/queue'));
    expect(queued).toHaveLength(1);
    await recall.tap();
    await expect(composer).toHaveValue(text);
    await expect(composer).toBeFocused();
    await expect(recall).toBeVisible();
    const clearRequest = page.waitForRequest(r => r.method() === 'DELETE' && new URL(r.url()).pathname === queued[0]!.path);
    await clear.tap();
    await clearRequest;
    await expect(pending).toBeHidden();
    await expect(composer).toHaveValue(text);
    await expect(page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true })).toBeVisible();
    expect(api.requests.filter(r => r.method === 'POST' && r.path.endsWith('/queue'))).toHaveLength(1);
    expect(api.requests.some(r => r.method === 'POST' && r.path.endsWith('/stop'))).toBe(false);
  });
});

test.describe('A long queue on a coarse viewport', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  test('scrolls only the rows and keeps Clear, the draft and the targeted Stop reachable', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
    const api = await installMockApi(page, { sessions: [mockSession('local-queue', 'File en attente')], holdAgentRun: true });
    await page.goto('/chat/local-queue');
    const draft = page.getByRole('textbox', { name: 'Zone de rédaction', exact: true });
    const pending = page.getByRole('region', { name: 'Messages en attente', exact: true });
    const queue = page.getByRole('button', { name: 'Ajouter', exact: true });
    const clear = pending.getByRole('button', { name: 'Vider les files', exact: true });
    const stop = page.getByRole('button', { name: 'Arrêter le modèle', exact: true });
    await draft.fill('Lancer la revue');
    await page.getByRole('button', { name: 'Envoyer', exact: true }).tap();
    for (let index = 1; index <= 8; index++) {
      await draft.fill(`Consigne ${index} — ${'conserver les détails '.repeat(5)}.`);
      await queue.tap();
      await expect(draft).toHaveValue('');
    }
    const rows = pending.locator('.agent-queue-rows');
    const clearTop = (await clear.boundingBox())!.y;
    await rows.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await expect.poll(() => rows.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    expect((await clear.boundingBox())!.y).toBeCloseTo(clearTop, 0);
    await pending.getByRole('button', { name: /^Consigne 8/ }).tap();
    await expect(draft).toHaveValue(`Consigne 8 — ${'conserver les détails '.repeat(5)}.`);
    await expect(draft).toBeFocused();
    await draft.fill('Brouillon indépendant à conserver');
    await page.setViewportSize({ width: 844, height: 390 });
    for (const action of [clear, queue, stop]) {
      await expect(action).toBeInViewport({ ratio: 1 });
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await clear.focus();
    await clear.press('Enter');
    await expect(pending).toBeHidden();
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue('Brouillon indépendant à conserver');
    await expect(stop).toBeVisible();
    const queued = api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/queue'));
    expect(queued).toHaveLength(8);
    expect(api.requests.filter(request => request.method === 'DELETE' && request.path.endsWith('/queue')).map(request => request.path)).toEqual([queued[0]!.path]);
    expect(api.requests.some(request => request.method === 'POST' && request.path.endsWith('/stop'))).toBe(false);
  });
});

for (const [locale, width, height, colorScheme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`notice dismissal ${locale} ${width}`, () => {
  const touch = width <= 390;
  test.use({ viewport: { width, height }, isMobile: touch, hasTouch: touch, colorScheme });
  test('dismisses the attachment warning without removing the draft or attachment', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const api = await installMockApi(page, { sessions: [mockSession('notice-touch', fr ? 'Revue du projet' : 'Project review', [
      { role: 'assistant', content: fr ? 'Réponse enregistrée.' : 'Saved answer.' },
    ])] });
    await page.addInitScript(({ locale, colorScheme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme: colorScheme }));
    }, { locale, colorScheme });
    await page.goto('/chat/notice-touch?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await composer.fill('Draft — à conserver');
    await page.locator('input[type=file][accept="image/*"]').setInputFiles({
      name: 'warning.svg', mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>'),
    });
    const warning = page.getByRole('alert').filter({ hasText: fr ? 'peut ne pas accepter les images' : 'may not support images' });
    const close = warning.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
    await expect(close).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('attachment-warning.png'), animations: 'disabled', caret: 'hide' });
    const target = (await close.boundingBox())!;
    if (touch) {
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      await page.touchscreen.tap(target.x + 2, target.y + target.height / 2);
    } else {
      expect(target.width).toBe(28);
      expect(target.height).toBe(28);
      await close.press('Enter');
    }
    await expect(warning).toHaveCount(0);
    await expect(composer).toHaveValue('Draft — à conserver');
    await expect(page.getByText('warning.svg', { exact: true })).toBeVisible();
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, colorScheme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`attachment removal ${locale} ${width}`, () => {
  const touch = width <= 390;
  test.use({ viewport: { width, height }, isMobile: touch, hasTouch: touch, colorScheme });
  test('removes only the selected attachment from the draft', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const api = await installMockApi(page, { sessions: [mockSession('attachment-touch', fr ? 'Revue du projet' : 'Project review')] });
    await page.addInitScript(({ locale, colorScheme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme: colorScheme }));
    }, { locale, colorScheme });
    await page.goto('/chat/attachment-touch?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await composer.fill('Draft — à conserver');
    const names = ['chart.svg', 'plan.svg', 'map.svg', 'notes.svg', 'résumé.svg'];
    await page.locator('input[type=file][accept="image/*"]').setInputFiles(names.map((name, i) => ({
      name, mimeType: 'image/svg+xml',
      buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="82" height="62"><rect width="82" height="62" fill="#dde7f5"/><circle cx="${20 + 10 * i}" cy="30" r="10" fill="#31568d"/></svg>`),
    })));
    const warning = page.getByRole('alert').filter({ hasText: fr ? 'peut ne pas accepter les images' : 'may not support images' });
    await warning.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true }).click();
    const previews = page.locator('.attachment-previews');
    const remove = previews.getByRole('button', { name: fr ? 'Retirer résumé.svg' : 'Remove résumé.svg', exact: true });
    await remove.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('attachment-removal.png'), animations: 'disabled', caret: 'hide' });
    const target = (await remove.boundingBox())!;
    if (touch) {
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      await expect(remove).toBeInViewport({ ratio: 1 });
      await page.touchscreen.tap(target.x + 2, target.y + target.height / 2);
    } else await remove.press('Enter');
    await expect(previews.locator('figcaption')).toHaveText(names.slice(0, -1));
    const add = page.locator('.attach-button');
    if (touch) await expect(add).not.toBeFocused();
    else {
      const button = (name: string) => previews.getByRole('button', { name: `${fr ? 'Retirer' : 'Remove'} ${name}`, exact: true });
      await page.screenshot({ path: testInfo.outputPath('attachment-focus.png'), animations: 'disabled', caret: 'hide' });
      await expect(button('notes.svg')).toBeFocused();
      let choosers = 0;
      page.on('filechooser', () => { choosers++; });
      await button('chart.svg').press('Space');
      for (const name of names.slice(1, -1)) {
        await expect(button(name)).toBeFocused();
        await page.keyboard.press('Enter');
      }
      await expect(previews).toHaveCount(0);
      await expect(add).toBeFocused();
      expect(choosers).toBe(0);
      await page.screenshot({ path: testInfo.outputPath('attachment-last-focus.png'), animations: 'disabled', caret: 'hide' });
    }
    await expect(composer).toHaveValue('Draft — à conserver');
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`composer model target ${locale} ${width}`, () => {
  const touch = width <= 390;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('focuses the existing model field without editing the session or sending the draft', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const session = { ...mockSession('model-target', 'Review'), model: 'mock-model' };
    const api = await installMockApi(page, { sessions: [session] });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/model-target?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const model = page.getByRole('combobox', { name: fr ? 'Sélectionner le modèle' : 'Select the model', exact: true });
    await draft.fill('Draft — à conserver');
    await expect(model).toHaveValue('mock-model');
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('model-target.png'), animations: 'disabled', caret: 'hide' });
    if (touch) {
      const target = (await model.boundingBox())!;
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
      await expect(model).toBeInViewport({ ratio: 1 });
      await page.touchscreen.tap(target.x + 8, target.y + target.height - 2);
    } else await model.focus();
    await expect(model).toBeFocused();
    await expect(model).toHaveValue('mock-model');
    await expect(draft).toHaveValue('Draft — à conserver');
    await expect(page).toHaveURL(address);
    expect(api.requests.some(request => request.method === 'PATCH' || (request.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(request.path)))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`selection edge ${locale} ${width}`, () => {
  const touch = width <= 390;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('keeps both quote actions inside the reading column', async ({ page }, testInfo) => {
    const fr = locale === 'fr', word = fr ? 'Été' : 'Now';
    const answer = `${word} — ${fr ? 'la réponse est prête.' : 'the answer is ready.'}`;
    const history = Array.from({ length: 60 }, (_, index) => index === 12 ? answer :
      `${fr ? 'Paragraphe du journal' : 'Journal paragraph'} ${index + 1}.`).join('\n\n');
    const api = await installMockApi(page, { sessions: [mockSession('selection-edge', fr ? 'Revue' : 'Review', [
      { role: 'user', content: fr ? 'Résumé du projet' : 'Project summary' },
      { role: 'assistant', content: history },
    ])] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme, filesOpen: false, selectionActions: true }));
    }, { locale, theme });
    const selectionUrl = '/chat/selection-edge?cwd=%2Fworkspace';
    if (fr && width === 320) {
      const release = await holdMarkdownRenderer(page);
      try {
        await page.goto(selectionUrl, { waitUntil: 'domcontentloaded' });
        const log = page.getByRole('log');
        await expect(log.locator('.message.assistant .markdown-loading')).toBeVisible();
        await expect.poll(() => log.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(1);
      } finally { release(); }
    } else await page.goto(selectionUrl);
    const address = page.url();
    const log = page.getByRole('log');
    const paragraph = log.locator('.message.assistant p').filter({ hasText: answer });
    await expect(paragraph).toBeVisible();
    await expect.poll(() => log.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(1);
    await log.hover();
    await page.mouse.wheel(0, -600);
    await expect.poll(() => log.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeGreaterThan(100);
    await paragraph.evaluate(element => element.scrollIntoView({ block: 'center' }));
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    const select = () => paragraph.evaluate((element, length) => {
      const range = document.createRange();
      range.setStart(element.firstChild!, 0);
      range.setEnd(element.firstChild!, length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      element.closest('.messages-container')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    }, word.length);
    const actions = page.getByRole('toolbar', { name: fr ? 'Actions sur le texte sélectionné' : 'Selected text actions' });
    const ask = actions.getByRole('button', { name: fr ? 'Demander ici' : 'Ask here', exact: true });
    const geometry = () => log.evaluate(element => {
      const range = getSelection()!.getRangeAt(0).getBoundingClientRect();
      const column = element.getBoundingClientRect();
      const bar = document.querySelector('.selection-actions')!.getBoundingClientRect();
      return { above: range.top - bar.bottom, below: bar.top - range.bottom, headerGap: bar.top - column.top };
    });
    await select();
    await expect(actions).toBeVisible();
    await expect(draft).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(actions).toBeVisible();
    await expect(draft).toBeFocused();
    await ask.focus();
    await expect.poll(async () => (await geometry()).above).toBeCloseTo(8);
    await log.evaluate(element => {
      const top = getSelection()!.getRangeAt(0).getBoundingClientRect().top;
      element.scrollTop += top - element.getBoundingClientRect().top - 12;
    });
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('selection-top.png'), animations: 'disabled', caret: 'hide' });
    await expect.poll(async () => (await geometry()).below).toBeCloseTo(8);
    expect((await geometry()).headerGap).toBeGreaterThanOrEqual(0);
    await expect(ask).toBeFocused();
    const [bar, column] = await Promise.all([actions.boundingBox(), log.boundingBox()]);
    expect(bar!.x).toBeGreaterThanOrEqual(column!.x);
    expect(bar!.x + bar!.width).toBeLessThanOrEqual(column!.x + column!.width);
    await expect(actions).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(word);
    await log.evaluate(element => {
      const top = getSelection()!.getRangeAt(0).getBoundingClientRect().top;
      element.scrollTop += top - element.getBoundingClientRect().top + 4;
    });
    await expect.poll(() => log.evaluate(element => {
      const selection = getSelection()!.getRangeAt(0).getBoundingClientRect();
      const top = element.getBoundingClientRect().top;
      return selection.top < top && selection.bottom > top;
    })).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('selection-partial-top.png'), animations: 'disabled', caret: 'hide' });
    await expect.poll(async () => (await geometry()).below).toBeCloseTo(8);
    expect((await geometry()).headerGap).toBeGreaterThanOrEqual(0);
    await expect(ask).toBeFocused();
    expect(await ask.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
    await page.keyboard.press('Escape');
    await expect(actions).toHaveCount(0);
    await expect(page.getByRole('main')).toBeFocused();
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(word);
    await page.screenshot({ path: testInfo.outputPath('selection-dismissed.png'), animations: 'disabled', caret: 'hide' });
    await select();
    await ask.focus();
    if (touch) {
      for (const action of [ask, actions.getByRole('button', { name: fr ? 'Nouveau chat' : 'New chat', exact: true })]) {
        const target = (await action.boundingBox())!;
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }
      const target = (await ask.boundingBox())!;
      await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height - 2);
    } else await ask.press('Enter');
    await expect(draft).toHaveValue(`Draft — à conserver\n\n> ${word}\n\n`);
    await expect(draft).toBeFocused();
    await expect(actions).toHaveCount(0);
    await expect(page).toHaveURL(address);
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`history paging target ${locale} ${width}`, () => {
  const touch = width <= 390;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('loads one earlier window without disturbing the draft', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const session = mockSession('page-touch', fr ? 'Historique du projet' : 'Project history', Array.from({ length: 82 }, (_, index) => ({
      role: index % 2 ? 'assistant' as const : 'user' as const,
      content: `${fr ? 'Entrée du journal' : 'Journal entry'} ${index + 1}`,
    })));
    const api = await installMockApi(page, { sessions: [session] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const reads: string[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (request.method() === 'GET' && url.pathname === `/api/sessions/${session.id}/messages` && url.searchParams.has('before')) reads.push(url.searchParams.get('before')!);
    });
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const log = page.getByRole('log');
    const distance = () => log.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight);
    const release = touch ? await holdMarkdownRenderer(page) : undefined;
    let plainHeight: number | undefined;
    try {
      await page.goto('/chat/page-touch?cwd=%2Fworkspace', release ? { waitUntil: 'domcontentloaded' } : undefined);
      await draft.fill('Draft — à conserver');
      if (release) {
        await expect(log.locator('.message.assistant .markdown-loading').last()).toBeVisible();
        await expect.poll(distance).toBeLessThan(1);
        plainHeight = await log.evaluate(element => element.scrollHeight);
      }
    } finally { release?.(); }
    const address = page.url();
    const tail = `${fr ? 'Entrée du journal' : 'Journal entry'} 82`;
    await expect(log.locator('.message.assistant p').last()).toHaveText(tail);
    // Plain-text fallback and rendered paragraphs must reserve the same history height.
    if (plainHeight !== undefined) expect(await log.evaluate(element => element.scrollHeight)).toBe(plainHeight);
    await expect.poll(distance).toBeLessThan(1);
    await log.hover();
    await page.mouse.wheel(0, -(await log.evaluate(element => element.scrollHeight)));
    const earlier = log.getByRole('button', { name: fr ? 'Charger les messages précédents' : 'Load earlier messages', exact: true });
    await expect(earlier).toBeInViewport({ ratio: 1 });
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('history-paging.png'), animations: 'disabled', caret: 'hide' });
    const target = (await earlier.boundingBox())!;
    expect(target.height).toBe(touch ? 44 : 36);
    if (touch) {
      expect(target.width).toBeGreaterThanOrEqual(44);
      await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height - 2);
    } else await earlier.press('Enter');
    await expect(earlier).toHaveCount(0);
    const latest = page.getByRole('button', { name: fr ? 'Revenir en bas' : 'Back to bottom', exact: true });
    await expect(latest).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('return-to-tail.png'), animations: 'disabled', caret: 'hide' });
    const tailTarget = (await latest.boundingBox())!;
    if (touch) {
      expect(tailTarget.width).toBeGreaterThanOrEqual(44);
      expect(tailTarget.height).toBeGreaterThanOrEqual(44);
      await latest.tap({ position: { x: tailTarget.width / 2, y: tailTarget.height - 2 } });
    } else await latest.press('Enter');
    await expect(latest).toHaveCount(0);
    await expect(log.getByText(tail, { exact: true })).toBeInViewport();
    expect(reads).toEqual([session.messages[2]!.id]);
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test(`retry diagnostic stays readable and bounded ${locale} ${width}`, async ({ page }, testInfo) => {
  const fr = locale === 'fr';
  await page.setViewportSize({ width, height });
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
  }, { locale, theme });
  const session = mockSession('retry-reading', fr ? 'Revue' : 'Review');
  const api = await installMockApi(page, { sessions: [session], holdAgentRun: true });
  await page.goto('/chat/retry-reading?cwd=%2Fworkspace');
  const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
  await draft.fill('Start the review');
  await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
  await draft.fill('Draft — à conserver');
  const stop = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
  await expect(stop).toBeVisible();
  const toolbar = page.locator('.chat-toolbar');
  const phase = page.locator('.input-container .agent-phase');
  const idleHeight = (await toolbar.boundingBox())!.height;
  const marker = 'Diagnostic final — fin du message.';
  const message = `${fr ? 'Service temporairement indisponible.' : 'Service temporarily unavailable.'} ${'temporary-overload '.repeat(60)}${marker}`;
  api.setRunPhase(session.id, 'streaming', { retry: { attempt: 2, max: 3, delayMs: 1_000,
    message, scheduledAt: '2026-10-01T12:00:00.000Z' } });
  const status = page.locator('.retry-status');
  const detail = status.locator('span');
  await expect(detail).toHaveText(message);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: testInfo.outputPath('retry.png'), animations: 'disabled', caret: 'hide' });
  await expect(phase).not.toContainText(marker);
  expect((await toolbar.boundingBox())!.height).toBeLessThanOrEqual(idleHeight);
  const box = (await status.boundingBox())!;
  expect(box.height).toBeLessThan(96);
  const attempt = status.locator('strong');
  await expect(attempt).toHaveText(fr ? 'Tentative 2 sur 3' : 'Retry 2 of 3');
  expect(await attempt.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length;
  })).toBe(1);
  expect(await detail.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  // Stop now belongs to the composer. Files is the last toolbar control before the diagnostic.
  const files = toolbar.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
  await files.focus();
  await expect(files).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(detail).toBeFocused();
  await page.keyboard.press('End');
  await expect.poll(() => detail.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(1);
  expect(await detail.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  expect(await detail.evaluate((element, length) => {
    const text = element.firstChild!;
    const range = document.createRange();
    range.setStart(text, text.textContent!.length - length);
    range.setEndAfter(text);
    const box = element.getBoundingClientRect();
    return [...range.getClientRects()].every(rect => rect.top >= box.top && rect.bottom <= box.bottom);
  }, marker.length)).toBe(true);
  await expect(draft).toHaveValue('Draft — à conserver');
  await expect(draft).toBeInViewport({ ratio: 1 });
  await stop.click({ trial: true });
  api.setRunPhase(session.id, 'streaming');
  await expect(status).toHaveCount(0);
  await expect(phase).toHaveText(fr ? 'Réponse du modèle' : 'Model is responding');
  await expect(phase).toBeVisible();
  await expect(draft).toHaveValue('Draft — à conserver');
  expect(api.requests.filter(r => r.method === 'POST' && r.path === '/api/agent/runs')).toHaveLength(1);
  expect(api.requests.some(r => r.method === 'POST' && r.path.endsWith('/stop'))).toBe(false);
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test(`saved diagnostic stays readable and bounded ${locale} ${width}`, async ({ page }, testInfo) => {
  const fr = locale === 'fr';
  await page.setViewportSize({ width, height });
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
  }, { locale, theme });
  const reply = fr ? 'Voici la réponse partielle.' : 'This is the partial reply.';
  const marker = fr ? 'Fin du diagnostic — échec.' : 'End of the diagnostic — failed.';
  const diagnostic = `${fr ? 'Réponse interrompue.' : 'Reply interrupted.'} ${'provider-read-failure '.repeat(130)}${marker}`;
  const session = mockSession('saved-error', fr ? 'Revue' : 'Review', [{ role: 'assistant', content: reply }]);
  session.messages[0]!.metadata = { outputError: diagnostic };
  const api = await installMockApi(page, { sessions: [session] });
  await page.goto('/chat/saved-error?cwd=%2Fworkspace');
  const address = page.url();
  const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
  await draft.fill('Draft — à conserver');
  const log = page.getByRole('log');
  const detail = log.getByRole('note');
  await expect(detail).toHaveText(diagnostic);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: testInfo.outputPath('saved-diagnostic.png'), animations: 'disabled', caret: 'hide' });
  expect((await detail.boundingBox())!.height).toBeLessThan(160);
  await expect(log.getByText(reply, { exact: true })).toBeInViewport({ ratio: 1 });
  await detail.focus();
  await expect(detail).toBeFocused();
  await page.keyboard.press('End');
  await expect.poll(() => detail.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(1);
  expect(await detail.evaluate((element, length) => {
    const text = element.firstChild!;
    const range = document.createRange();
    range.setStart(text, text.textContent!.length - length);
    range.setEndAfter(text);
    const box = element.getBoundingClientRect();
    return element.scrollTop > 0 && [...range.getClientRects()].every(rect => rect.top >= box.top && rect.bottom <= box.bottom);
  }, marker.length)).toBe(true);
  await expect(draft).toHaveValue('Draft — à conserver');
  await expect(draft).toBeInViewport({ ratio: 1 });
  await expect(page).toHaveURL(address);
  expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
});

test('keeps the complete Stop target clear of the explorer at 320px in French', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
  const api = await installMockApi(page, { sessions: [mockSession('phone-stop', 'Revue du projet')], holdAgentRun: true });
  await page.goto('/chat/phone-stop');
  const draft = page.getByRole('textbox', { name: 'Zone de rédaction', exact: true });
  await draft.fill('Démarrer la revue');
  await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await draft.fill('Garder ce brouillon');
  const explorer = page.locator('.mobile-files');
  const stop = page.getByRole('button', { name: 'Arrêter le modèle', exact: true });
  await expect(stop).toBeInViewport({ ratio: 1 });
  const toolbar = page.locator('.chat-toolbar');
  const title = toolbar.getByText('Revue du projet', { exact: true });
  const checkout = toolbar.getByText('/workspace', { exact: true });
  for (const identity of [title, checkout]) expect(await identity.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const [trigger, popup] of [['.conversation-more', '.conversation-actions-list'], ['.subagent-toggle', '.subagent-panel']]) {
    const control = toolbar.locator(trigger);
    await control.press('Enter');
    const menu = toolbar.locator(popup);
    await expect(menu).toBeVisible();
    const panel = (await menu.boundingBox())!, strip = (await toolbar.boundingBox())!;
    if (trigger === '.conversation-more') {
      expect(panel.y).toBe(strip.y);
      expect(panel.y + panel.height).toBeLessThanOrEqual(strip.y + strip.height);
      await expect(stop).toBeInViewport({ ratio: 1 });
      await stop.click({ trial: true });
      await expect(explorer).toBeHidden();
    } else {
      expect(panel.y).toBeGreaterThanOrEqual(strip.y + strip.height);
      await stop.click({ trial: true });
    }
    await page.keyboard.press('Escape');
    await expect(control).toBeFocused();
    await stop.click({ trial: true });
  }
  await explorer.click();
  await expect(page.getByRole('region', { name: 'Explorateur du workspace', exact: true })).toBeVisible();
  await stop.click({ trial: true });
  await explorer.click();
  const [stopBox, explorerBox] = await Promise.all([stop.boundingBox(), explorer.boundingBox()]);
  expect(stopBox!.y).toBeGreaterThanOrEqual(explorerBox!.y + explorerBox!.height);
  expect(stopBox!.width).toBeGreaterThanOrEqual(44); expect(stopBox!.height).toBeGreaterThanOrEqual(44);
  await stop.click({ trial: true });
  await explorer.click({ trial: true });
  await expect(stop).toHaveText('Arrêter', { useInnerText: true });
  await page.setViewportSize({ width: 420, height: 844 });
  await expect(stop).toHaveText('Arrêter', { useInnerText: true });
  await expect(stop).toHaveAccessibleName('Arrêter le modèle');
  await page.setViewportSize({ width: 320, height: 844 });
  await stop.click();
  await expect.poll(() => api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/stop')).length).toBe(1);
  await expect(stop).toBeHidden(); await expect(draft).toHaveValue('Garder ce brouillon');
});

test.describe('Narrow child toolbar', () => {
  test.use({ viewport: { width: 320, height: 844 }, hasTouch: true, isMobile: true });
  test('keeps the active child title, Stop and parent return reachable', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
    const parent = mockSession('phone-parent', 'Conversation principale');
    const child = { ...mockSession('phone-child', 'Agent de revue'), parentId: parent.id, metadata: { subagent: true } };
    const api = await installMockApi(page, { sessions: [parent, child], holdAgentRun: true });
    await page.goto('/chat/phone-child?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: 'Zone de rédaction', exact: true });
    await draft.fill('Démarrer la revue');
    await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
    await draft.fill('Brouillon de l’enfant');
    const toolbar = page.locator('.chat-toolbar');
    const stop = page.locator('.composer-controls').getByRole('button', { name: 'Arrêter le modèle', exact: true });
    const back = toolbar.getByRole('button', { name: 'Revenir à l’agent parent', exact: true });
    const family = toolbar.locator('.subagent-toggle');
    const more = toolbar.locator('.conversation-more');
    const explorer = page.locator('.mobile-files');
    await expect(stop).toBeVisible(); await expect(back).toBeVisible();
    const [exit, file] = await Promise.all([stop.boundingBox(), explorer.boundingBox()]);
    expect(exit!.x + exit!.width <= file!.x || exit!.y >= file!.y + file!.height).toBe(true);
    expect(await toolbar.locator('div > strong').first().evaluate(title => title.scrollWidth <= title.clientWidth)).toBe(true);
    for (const control of [back, family, more, stop, explorer]) {
      await expect(control).toBeInViewport({ ratio: 1 }); await control.click({ trial: true });
      const target = await control.boundingBox();
      expect(target!.width).toBeGreaterThanOrEqual(44); expect(target!.height).toBeGreaterThanOrEqual(44);
    }
    await more.press('Enter');
    await expect(toolbar.locator('.conversation-actions-list')).toBeVisible();
    await stop.click({ trial: true });
    await page.keyboard.press('Escape'); await expect(more).toBeFocused();
    await family.press('Enter'); await expect(toolbar.locator('.subagent-panel')).toBeVisible();
    await stop.click({ trial: true });
    await page.keyboard.press('Escape'); await expect(family).toBeFocused();
    await stop.tap();
    await expect.poll(() => api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/stop')).length).toBe(1);
    await expect(draft).toHaveValue('Brouillon de l’enfant');
    await back.press('Enter');
    await expect(page).toHaveURL(/\/chat\/phone-parent\?cwd=%2Fworkspace$/);
  });
});

for (const viewport of [{ width: 667, height: 320 }, { width: 844, height: 390 }]) test.describe(`Short landscape workspace ${viewport.width}`, () => {
  test.use({ viewport, hasTouch: true, isMobile: true });
  test('keeps Stop, reading and the attached multiline draft usable in a short landscape run', async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false })));
    const api = await installMockApi(page, { holdAgentRun: true, sessions: [mockSession('landscape', 'Landscape review', [
      { role: 'user', content: 'Keep checkout context visible.' }, { role: 'assistant', content: 'Ready to review.' },
    ])] });
    await page.goto('/chat/landscape?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('Hold this review'); await page.getByRole('button', { name: 'Send', exact: true }).tap();
    const stop = page.getByRole('button', { name: 'Stop model', exact: true }); await expect(stop).toBeVisible();
    const text = 'Keep this second draft, without sending it.\n'.repeat(14);
    await composer.fill(text);
    await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'landscape.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=', 'base64') });
    await expect(page.locator('.attachment-previews img')).toBeVisible();
    const hit = async (control: typeof composer) => {
      await expect(control).toBeInViewport({ ratio: 1 });
      expect(await control.evaluate(el => {
        const box = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
    };
    await page.screenshot({ path: testInfo.outputPath('attached-draft-landscape.png'), animations: 'disabled', caret: 'hide' });
    await hit(stop); expect((await stop.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await hit(composer); await hit(page.locator('.composer-submit'));
    await hit(page.getByRole('button', { name: 'Open workspace terminal', exact: true }));
    expect((await page.getByRole('log').boundingBox())!.height).toBeGreaterThanOrEqual(24);
    await page.locator('.messages-container').evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
    await hit(page.locator('.composer-controls').getByRole('button', { name: 'Back to bottom', exact: true }));
    await hit(stop);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(composer).toHaveValue(text);
    expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
    expect(api.requests.some(request => /\/(queue|stop)$/.test(request.path))).toBe(false);
  });
});

for (const viewport of [
  { name: 'mobile-narrow', width: 320, height: 640 },
  { name: 'mobile', width: 360, height: 740 },
  { name: 'tablet', width: 768, height: 900 },
  { name: 'desktop', width: 1024, height: 768 },
]) {
  test(`layout ${viewport.name} sans débordement`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const api = await installMockApi(page, { sessions: [mockSession('responsive', 'Responsive session')] });
    await page.goto('/chat/responsive');
    await expect(page.getByPlaceholder(/Type your message/)).toBeVisible();
    const terminal = page.getByRole('button', { name: 'Open workspace terminal', exact: true });
    await expect(terminal).toBeInViewport({ ratio: 1 });
    const target = await terminal.boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(44); expect(target!.height).toBeGreaterThanOrEqual(44);
    await expect.poll(() => page.evaluate(() => {
      const launcher = document.querySelector<HTMLElement>('.terminal-launcher')!;
      const box = launcher.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>('.input-container input:not([type="file"]), .input-container textarea, .input-container select, .input-container button')]
        .filter(control => {
          if (control === launcher) return false;
          const other = control.getBoundingClientRect();
          return other.width > 0 && other.height > 0 && Math.min(box.right, other.right) > Math.max(box.left, other.left)
            && Math.min(box.bottom, other.bottom) > Math.max(box.top, other.top);
        }).map(control => control.getAttribute('aria-label') || control.getAttribute('placeholder') || control.textContent?.trim() || control.tagName);
    })).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);

    if (viewport.width <= 360) {
      const nav = page.getByRole('button', { name: 'Toggle navigation', exact: true });
      await nav.click();
      const header = page.locator('.sidebar-header');
      const add = header.getByRole('button', { name: 'New chat', exact: true });
      const models = page.locator('.sidebar-footer').getByRole('button', { name: 'Models', exact: true });
      await expect(add).toBeInViewport({ ratio: 1 }); await expect(models).toBeInViewport({ ratio: 1 });
      await expect.poll(() => header.evaluate(el => {
        const box = el.getBoundingClientRect();
        return [...el.querySelectorAll('h1,select,button')].every(item => {
          const rect = item.getBoundingClientRect(); return rect.left >= box.left && rect.right <= box.right;
        });
      })).toBe(true);
      await models.focus(); await page.keyboard.press('Escape'); await expect(nav).toBeFocused();
      const form = page.locator('.input-container');
      await expect.poll(async () => (await form.boundingBox())!.height).toBeLessThanOrEqual(136);
      const more = form.getByRole('button', { name: 'More controls' });
      const preset = form.getByRole('combobox', { name: 'Tool preset' });
      await expect(preset).toBeHidden();
      const writes = api.requests.filter(request => request.method === 'PATCH').length;
      await more.focus(); await more.press('Enter');
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      await expect(preset).toBeInViewport({ ratio: 1 });
      await preset.focus(); await preset.press('Escape');
      await expect(more).toBeFocused(); await expect(preset).toBeHidden();
      expect(api.requests.filter(request => request.method === 'PATCH')).toHaveLength(writes);
      const toolbar = page.locator('.chat-toolbar');
      const actions = toolbar.getByRole('button', { name: 'More conversation actions' });
      await expect(toolbar.getByRole('button', { name: 'Context', exact: true })).toBeHidden();
      await actions.focus(); await actions.press('Enter');
      await toolbar.getByRole('button', { name: 'Information' }).click();
      await expect(page.getByRole('complementary', { name: 'Information' })).toBeVisible();
      await expect(actions).toHaveAttribute('aria-expanded', 'true');
      await expect(actions).toHaveAccessibleDescription('Open panel: Information');
      await expect(actions.locator('.conversation-panel-mark')).toBeVisible();
      await page.getByRole('complementary', { name: 'Information' }).getByRole('button', { name: 'Close', exact: true }).focus();
      await page.keyboard.press('Escape');
      await expect(actions).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('complementary', { name: 'Information' })).toBeHidden();
      await expect(actions).toBeFocused();
      await expect(actions).not.toHaveAttribute('aria-description');
      await expect(actions.locator('.conversation-panel-mark')).toHaveCount(0);
    }

    if (viewport.name === 'desktop') {
      const header = page.locator('.sidebar-header');
      // The lazy explorer can temporarily narrow the toolbar before moving into the sidebar.
      await expect(page.locator('.sidebar-files-slot .workspace-explorer')).toBeVisible();
      const [sidebar, chat] = await Promise.all([header.boundingBox(), page.locator('.chat-toolbar').boundingBox()]);
      expect(Math.abs(sidebar!.y + sidebar!.height - chat!.y - chat!.height)).toBeLessThanOrEqual(1);
      const footer = page.locator('.sidebar-footer');
      const skills = footer.getByRole('button', { name: 'Skills', exact: true });
      const add = header.getByRole('button', { name: 'New chat', exact: true });
      await expect(skills).toBeInViewport({ ratio: 1 });
      await skills.focus(); await page.keyboard.press('Tab');
      await expect(footer.getByRole('button', { name: 'Settings', exact: true })).toBeFocused();
      await add.click({ trial: true });
    }

    const explorer = page.getByRole('region', { name: 'Workspace explorer' });
    if (viewport.width <= 959) {
      await page.getByRole('button', { name: 'Workspace explorer' }).click();
      await expect(explorer).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await explorer.getByRole('button', { name: 'File options', exact: true }).click();
      await explorer.getByRole('button', { name: 'Close' }).click();
    } else {
      await expect(explorer).toBeVisible();
      await expect(page.locator('.sidebar')).toBeVisible();
    }
    const composer = page.getByPlaceholder(/Type your message/);
    await composer.fill('Keep this draft');
    await composer.press('Tab');
    await expect(terminal).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Terminal', exact: true })).toBeVisible();
    await expect(composer).toHaveValue('Keep this draft');
    expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(0);
  });
}
