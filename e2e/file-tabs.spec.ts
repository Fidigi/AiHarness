import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

// Frontend-only admission/lifetime controls; real parsing/storage is covered in
// file-previews-live.spec.ts and the owning HTTP/parser tests.
test.describe('phone reader', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('drawer Sessions and Files share one reader without losing an active conversation', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('drawer-files', 'Drawer review')], holdAgentRun: true,
      workspaceFiles: [{ path: 'review.md', content: '# Synthetic drawer notes', language: 'markdown' }],
    });
    await page.goto('/chat/drawer-files?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await draft.fill('Hold this review');
    await page.getByRole('button', { name: 'Send', exact: true }).tap();
    const stop = page.getByRole('button', { name: 'Stop model', exact: true });
    await expect(stop).toBeVisible();
    await draft.fill('Keep the unsent note');
    const navigation = page.getByRole('button', { name: 'Toggle navigation', exact: true });
    const drawer = page.getByRole('dialog', { name: 'Main navigation' });
    const sessions = drawer.getByRole('button', { name: 'Conversation navigation' });
    const files = drawer.getByRole('button', { name: 'Files navigation' });
    const tree = drawer.getByRole('region', { name: 'Workspace explorer', exact: true });
    const search = tree.getByRole('searchbox');
    const row = tree.getByRole('button', { name: 'review.md', exact: true });
    const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
    const back = reader.getByRole('button', { name: 'Back to files', exact: true });
    await navigation.press('Enter');
    await expect(sessions).toHaveAttribute('aria-pressed', 'true');
    await files.press('Enter');
    await expect(files).toBeFocused();
    await expect(drawer.getByRole('navigation', { name: 'Conversations' })).toBeHidden();
    await expect(search).toBeHidden();
    await tree.getByRole('button', { name: 'Search files', exact: true }).tap();
    await expect(search).toBeFocused();
    await search.fill('review');
    await row.press('Enter');
    await expect(back).toBeFocused();
    await expect(drawer).toBeHidden();
    await expect(reader.locator('.viewer-path')).toHaveText('review.md');
    expect(await reader.boundingBox()).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
    await back.press('Escape');
    await expect(reader).toBeHidden();
    await expect(row).toBeFocused();
    await expect(row).toHaveAttribute('aria-current', 'true');
    await sessions.press('Enter');
    await expect(tree).toBeHidden();
    await expect(drawer.getByRole('link', { name: /Drawer review/ })).toBeVisible();
    await files.press('Enter');
    await expect(search).toHaveValue('review');
    await expect(row).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Escape');
    await expect(navigation).toBeFocused();
    await expect(page.getByRole('region', { name: 'Workspace explorer' })).toBeHidden();
    await expect(draft).toHaveValue('Keep the unsent note');
    await expect(stop).toBeVisible();
    await navigation.press('Enter');
    await expect(row).toHaveAttribute('aria-current', 'true');
    await expect(search).toHaveValue('review');
    await expect(page.locator('.workspace-explorer')).toHaveCount(1);
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
    await row.press('Enter');
    const source = reader.getByRole('button', { name: 'Source', exact: true });
    await expect(reader.locator('.viewer-path')).toHaveText('review.md');
    await source.focus();
    for (const width of [820, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(reader.locator('.viewer-path')).toHaveText('review.md');
      await expect(source).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (width === 820) {
        await expect(draft).toHaveValue('Keep the unsent note');
        await expect(stop).toBeVisible();
      }
    }
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(2);
    await back.press('Enter');
    await navigation.press('Enter');
    await row.press('Enter');
    await expect(back).toBeFocused();
    await page.setViewportSize({ width: 820, height: 844 });
    await expect(reader.getByRole('tab', { name: 'review.md', exact: true })).toBeFocused();
    await expect(draft).toHaveValue('Keep the unsent note');
    expect(api.requests.filter(request => request.path === '/api/agent/runs' && request.method === 'POST')).toHaveLength(1);
    expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
  });

  test('uses the viewport and returns to the exact explorer row without another read', async ({ page }, testInfo) => {
    const api = await installMockApi(page, { sessions: [mockSession('phone-reader', 'Phone reader')], workspaceFiles: [
      { path: 'review.md', content: '# Review notes', language: 'markdown' },
    ] });
    await page.goto('/chat/phone-reader?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await draft.fill('Keep this draft');
    await page.getByRole('button', { name: 'Workspace explorer', exact: true }).tap();
    const tree = page.getByRole('region', { name: 'Workspace explorer', exact: true });
    const row = tree.getByRole('button', { name: 'review.md', exact: true });
    await row.tap();
    const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
    const back = reader.getByRole('button', { name: 'Back to files', exact: true });
    await expect(reader).toBeVisible();
    await expect(tree).toBeHidden();
    await expect(back).toBeFocused();
    expect(await reader.boundingBox()).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
    await expect(reader.getByText('Review notes', { exact: false }).last()).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('phone-reader.png'), animations: 'disabled', caret: 'hide' });
    await back.press('Escape');
    await expect(reader).toBeHidden();
    await expect(row).toBeFocused();
    await expect(draft).toHaveValue('Keep this draft');
    await expect(page).toHaveURL(/\/chat\/phone-reader\?cwd=%2Fworkspace$/);
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
  });
});

test.describe('compact reader toolbar', () => {
  test.use({ viewport: { width: 320, height: 844 }, hasTouch: true, isMobile: true });

  test('wraps long lines without changing the source and recovers a failed read', async ({ page, context }) => {
    const folder = `docs/${'long-name-'.repeat(10)}`;
    const path = `${folder}/notes été.ts`, binary = 'sample.bin';
    const line = `const note = "${'synthetic '.repeat(24)}";`;
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
    await installMockApi(page, { sessions: [mockSession('reader-tools', 'Reader tools')], workspaceFiles: [
      { path, language: 'typescript', content: `${line}\nexport {};`, gitStatus: 'modified', diff: `@@ -1 +1 @@\n-old\n+${line}` },
      { path: binary, binary: true, content: '\u0000' },
    ] });
    await page.goto('/chat/reader-tools?cwd=%2Fworkspace');
    await page.getByRole('button', { name: 'Explorateur du workspace', exact: true }).tap();
    const tree = page.getByRole('region', { name: 'Explorateur du workspace', exact: true });
    await tree.locator('button.file-name[title="docs"]').tap();
    await tree.locator(`button.file-name[title="${folder}"]`).tap();
    const row = tree.locator(`button.file-name[title="${path}"]`);
    await row.tap();
    const reader = page.getByRole('complementary', { name: 'Lecteur de fichiers', exact: true });
    const source = reader.locator('.viewer-content');
    const wrap = reader.getByRole('button', { name: 'Retour à la ligne automatique', exact: true });
    const fullPath = reader.locator('.viewer-path');
    await expect(fullPath).toHaveText(path);
    await expect(fullPath).toHaveCSS('text-overflow', 'ellipsis');
    await fullPath.focus();
    await expect(fullPath).toHaveCSS('white-space', 'pre-wrap');
    await expect(reader.locator('.viewer-meta')).toContainText('2 lignes');
    const overflow = () => source.evaluate(el => el.scrollWidth - el.clientWidth);
    await expect(wrap).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(overflow).toBeGreaterThan(100);
    await wrap.press('Enter');
    await expect(wrap).toBeFocused();
    await expect(wrap).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(overflow).toBe(0);
    expect(await source.locator('#source-line-1 code').textContent()).toBe(line);
    const download = reader.getByRole('link', { name: 'Télécharger', exact: true });
    expect(new URL((await download.getAttribute('href'))!, page.url()).searchParams.get('path')).toBe(path);
    await reader.getByRole('button', { name: 'Diff', exact: true }).tap();
    await expect(reader.locator('.diff-view .added')).toContainText(line.trim());
    await expect(wrap).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(overflow).toBe(0);
    await wrap.tap();
    await expect.poll(overflow).toBeGreaterThan(100);
    await wrap.tap();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const back = reader.getByRole('button', { name: 'Retour aux fichiers', exact: true });
    await back.tap();
    await expect(row).toBeFocused();

    const binaryRead = (url: URL) => url.pathname === '/api/files/content' && url.searchParams.get('path') === binary;
    await page.route(binaryRead, route => route.abort('internetdisconnected'));
    await context.setOffline(true);
    try {
      await tree.locator(`button.file-name[title="${binary}"]`).tap();
      await expect(reader.getByRole('alert')).toHaveText('Le fichier n’a pas pu être lu. Sélectionnez-le à nouveau pour réessayer.');
      await expect(reader.getByRole('tab', { name: binary, selected: true })).toBeVisible();
    } finally { await context.setOffline(false); await page.unroute(binaryRead); }
    await reader.getByRole('tab', { name: binary, exact: true }).tap();
    await reader.getByRole('button', { name: 'Aperçu', exact: true }).tap();
    await expect(reader.getByText('Aperçu binaire indisponible.', { exact: true })).toBeVisible();
    await expect(reader.getByRole('button', { name: 'Copier', exact: true })).toBeDisabled();
    await expect(download).toBeVisible();
    await reader.getByRole('button', { name: `Fermer le fichier ${binary}`, exact: true }).tap();
    await expect(reader.getByRole('tab', { name: path, selected: true })).toBeFocused();
    await expect(reader.locator('.diff-view .added')).toContainText(line.trim());
  });
});

test('file tabs are bounded, keyboard navigable and distinguish identical basenames', async ({ page }) => {
  const api = await installMockApi(page, { sessions: [mockSession('file-tabs', 'File tabs')], workspaceFiles: [
    ...Array.from({ length: 9 }, (_, index) => ({ path: `file-${index + 1}.csv`, content: index ? 'name,value\ncurrent,data' : Array(501).fill('too many rows').join('\n') })),
    { path: 'left/same.csv', content: 'name,value\nleft,one' }, { path: 'right/same.csv', content: 'name,value\nright,two' },
  ] });
  await page.goto('/chat/file-tabs');
  await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toBeVisible();
  const explorer = page.getByRole('region', { name: 'Workspace explorer' });
  const panel = page.getByRole('complementary', { name: 'File reader' });
  if (!await explorer.isVisible()) await page.keyboard.press('Control+Shift+F');
  await explorer.locator('.file-name').filter({ hasText: 'file-1.csv' }).click();
  await panel.locator('.file-viewer nav').getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('Table preview limit exceeded');
  await expect(panel.getByRole('link', { name: 'Download', exact: true })).toBeVisible();
  await panel.locator('.file-viewer nav').getByRole('button', { name: 'Source', exact: true }).click();
  await expect(panel.locator('.source-view')).toContainText('too many rows');
  for (let index = 2; index <= 8; index++) {
    await explorer.locator('.file-name').filter({ hasText: `file-${index}.csv` }).click();
    await expect(panel.locator('.file-viewer > header')).toContainText(`file-${index}.csv`);
  }
  const reads = api.requests.filter(request => request.path === '/api/files/content').length;
  await explorer.locator('.file-name').filter({ hasText: 'file-9.csv' }).click();
  await expect(explorer.getByRole('alert')).toContainText('At most 8 files');
  await expect(panel.getByRole('tab')).toHaveCount(8);
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(reads);
  await panel.getByRole('tab', { name: 'file-1.csv', exact: true }).focus(); await page.keyboard.press('ArrowRight');
  await expect(panel.getByRole('tab', { name: 'file-2.csv', exact: true })).toBeFocused();
  await expect(panel.locator('.file-viewer > header')).toContainText('file-2.csv');
  await panel.getByRole('tab', { name: 'file-7.csv', exact: true }).focus(); await page.keyboard.press('Delete');
  await panel.getByRole('tab', { name: 'file-8.csv', exact: true }).focus(); await page.keyboard.press('Delete');
  await expect(panel.getByRole('tab', { name: 'file-2.csv', exact: true })).toBeFocused();
  for (const folder of ['left', 'right']) {
    await explorer.locator('.file-name').filter({ hasText: folder }).click();
    await explorer.locator(`button[title="${folder}/same.csv"]`).click();
    await expect(panel.locator('.file-viewer > header')).toContainText('same.csv');
  }
  await expect(panel.getByRole('tab', { name: 'left/same.csv', exact: true })).toBeVisible();
  await expect(panel.getByRole('tab', { name: 'right/same.csv', exact: true })).toBeVisible();
  await expect(explorer.locator('button.file-name[title="right/same.csv"]')).toHaveAttribute('aria-current', 'true');
  await expect(panel.locator('.viewer-path')).toHaveText('right/same.csv');
  const active = panel.getByRole('tab', { name: 'right/same.csv', selected: true, exact: true });
  await expect(active).toBeInViewport({ ratio: 1 });
  await expect(explorer.locator('button.file-name[title="right/same.csv"]')).toBeFocused();
  const stillReads = api.requests.filter(request => request.path === '/api/files/content').length;
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(active).toBeInViewport({ ratio: 1 });
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(stillReads);
  await panel.getByRole('tab', { name: 'left/same.csv', exact: true }).click();
  await expect(explorer.locator('button.file-name[title="left/same.csv"]')).toHaveAttribute('aria-current', 'true');
  await expect(explorer.locator('button.file-name[title="right/same.csv"]')).not.toHaveAttribute('aria-current', 'true');
  await expect(panel.locator('.viewer-path')).toHaveText('left/same.csv');
});

for (const [locale, theme, width] of [
  ['en', 'dark', 1440], ['fr', 'light', 390], ['fr', 'light', 1440], ['en', 'dark', 320],
] as const) test(
  `forced colors distinguish file selection from keyboard focus (${locale}/${width})`, async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, forcedColors: 'active' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: true, theme }));
    }, { locale, theme });
    const api = await installMockApi(page, { sessions: [mockSession('forced-file-tabs', 'File tabs')], workspaceFiles: [
      { path: 'first.txt', content: 'First source — été', gitStatus: 'modified', diff: '@@ -1 +1 @@\n-old\n+First change' },
      { path: 'second.txt', content: 'Second source — été', gitStatus: 'modified', diff: '@@ -1 +1 @@\n-old\n+Second change' },
    ] });
    await page.goto('/chat/forced-file-tabs?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — été');
    const explorer = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    if (!await explorer.isVisible()) await page.keyboard.press('Control+Shift+F');
    const panel = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    for (const file of ['first.txt', 'second.txt']) {
      await explorer.locator(`button.file-name[title="${file}"]`).click();
      await expect(panel.locator('.viewer-path')).toHaveText(file);
    }
    const first = panel.getByRole('tab', { name: 'first.txt', exact: true });
    const second = panel.getByRole('tab', { name: 'second.txt', exact: true });
    const close = panel.getByRole('button', { name: `${fr ? 'Fermer le fichier' : 'Close file'} second.txt`, exact: true });
    await second.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style', 'solid');
    await expect(second).toHaveAttribute('aria-selected', 'true');
    await page.screenshot({ path: testInfo.outputPath('selection-and-focus.png'), animations: 'disabled', caret: 'hide' });
    await expect(second).toHaveCSS('border-bottom-width', '3px');
    await expect(first).toHaveCSS('border-bottom-width', '0px');
    const firstRow = explorer.locator('button.file-name[title="first.txt"]');
    const secondRow = explorer.locator('button.file-name[title="second.txt"]');
    const reads = api.requests.filter(request => request.path === '/api/files/content').length;
    await firstRow.focus();
    await expect(firstRow).toBeFocused();
    await expect(firstRow).toHaveCSS('outline-style', 'solid');
    await expect(firstRow).not.toHaveAttribute('aria-current');
    await expect(secondRow).toHaveAttribute('aria-current', 'true');
    await expect(panel.locator('.viewer-path')).toHaveText('second.txt');
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(reads);
    await page.screenshot({ path: testInfo.outputPath('current-file-row.png'), animations: 'disabled', caret: 'hide' });
    await expect(secondRow).toHaveCSS('border-inline-start-width', '3px');
    await expect(firstRow).toHaveCSS('border-inline-start-width', '0px');
    await close.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(second).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await expect(first).toHaveCSS('border-bottom-width', '3px');
    await expect(second).toHaveCSS('border-bottom-width', '0px');
    await expect(panel.getByRole('tabpanel', { name: 'first.txt', exact: true })).toContainText('First source — été');
    await expect(firstRow).toHaveAttribute('aria-current', 'true');
    await expect(firstRow).toHaveCSS('border-inline-start-width', '3px');
    await expect(secondRow).toHaveCSS('border-inline-start-width', '0px');
    await page.keyboard.press('Delete');
    await expect(first).toHaveCount(0);
    await expect(second).toBeFocused();
    await expect(second).toHaveCSS('border-bottom-width', '3px');
    await expect(panel.getByRole('tabpanel', { name: 'second.txt', exact: true })).toContainText('Second source — été');
    const source = panel.getByRole('button', { name: 'Source', exact: true });
    const preview = panel.getByRole('button', { name: fr ? 'Aperçu' : 'Preview', exact: true });
    const files = explorer.getByRole('button', { name: fr ? 'Fichiers' : 'Files', exact: true });
    const changes = explorer.getByRole('button', { name: fr ? 'Modifications (2)' : 'Changes (2)', exact: true });
    for (const [active, next] of [[source, preview], [files, changes]]) {
      await active.focus();
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
      await expect(active).toHaveAttribute('aria-pressed', 'true');
      await page.screenshot({ path: testInfo.outputPath(active === source ? 'reader-mode.png' : 'explorer-mode.png'), animations: 'disabled', caret: 'hide' });
      await expect(active).toHaveCSS('border-bottom-width', '2px');
      await expect(next).toHaveCSS('border-bottom-width', '0px');
      await page.keyboard.press('Space');
      await expect(next).toBeFocused();
      await expect(next).toHaveAttribute('aria-pressed', 'true');
      await expect(next).toHaveCSS('border-bottom-width', '2px');
      await expect(active).toHaveCSS('border-bottom-width', '0px');
    }
    const firstChange = explorer.locator('.change-row > button:first-child').filter({ hasText: 'first.txt' });
    const secondChange = explorer.locator('.change-row > button:first-child').filter({ hasText: 'second.txt' });
    const diffs: string[] = [];
    await page.route('**/api/files/git/diff?*', route => {
      diffs.push(new URL(route.request().url()).searchParams.get('path') ?? '');
      return route.fallback();
    });
    await secondChange.press('Enter');
    await expect(panel.locator('.diff-view .added')).toHaveText('+Second change');
    await expect(secondChange).toHaveAttribute('aria-current', 'true');
    await expect(secondChange).toHaveCSS('border-inline-start-width', '3px');
    await firstChange.focus();
    await expect(firstChange).toBeFocused();
    await expect(firstChange).not.toHaveAttribute('aria-current');
    await expect(firstChange).toHaveCSS('outline-style', 'solid');
    await expect(secondChange).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('current-change-row.png'), animations: 'disabled', caret: 'hide' });
    await page.keyboard.press('Tab');
    const mention = explorer.getByRole('button', { name: `${fr ? 'Mentionner' : 'Mention'} first.txt`, exact: true });
    await expect(mention).toBeFocused();
    await expect(secondChange).toHaveAttribute('aria-current', 'true');
    await expect(panel.locator('.diff-view .added')).toHaveText('+Second change');
    expect(diffs).toEqual(['second.txt']);
    await source.press('Enter');
    await expect(panel.locator('.source-view')).toContainText('Second source — été');
    await expect(draft).toHaveValue('Draft — été');
    await expect(page).toHaveURL(/\/chat\/forced-file-tabs\?cwd=%2Fworkspace$/);
    expect(api.requests.filter(request => request.path === '/api/agent/runs'
      || (request.path.startsWith('/api/files') && request.method !== 'GET'))).toEqual([]);
  });

for (const scene of [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
  { name: 'short-mobile', width: 390, height: 480 },
]) for (const theme of ['light', 'dark']) test(`maximized file viewer restores reading space ${scene.name}-${theme}`, async ({ page }) => {
  await page.setViewportSize({ width: scene.width, height: scene.height });
  await page.addInitScript(theme => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({
    version: 4, theme, filesOpen: true,
  })), theme);
  const api = await installMockApi(page, { sessions: [mockSession('file-reading', 'File reading')], workspaceFiles: [
    { path: 'first.md', content: '# First\n\nRead without the explorer taking up the screen.' },
    { path: 'second.md', content: '# Second\n\nKeep file tabs available while reading.' },
  ] });
  await page.goto('/chat/file-reading');
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await composer.fill('Keep my draft');
  const explorer = scene.width > 959
    ? page.locator('.sidebar-files-slot').getByRole('region', { name: 'Workspace explorer' })
    : page.getByRole('region', { name: 'Workspace explorer' });
  const panel = page.getByRole('complementary', { name: 'File reader' });
  if (!await page.getByRole('region', { name: 'Workspace explorer' }).isVisible()) await page.keyboard.press('Control+Shift+F');
  for (const file of ['second.md', 'first.md']) {
    await explorer.locator('.file-name').filter({ hasText: file }).click();
    await expect(panel.locator('.file-viewer > header')).toContainText(file);
  }
  const tree = explorer.locator('.file-tree');
  await expect(tree).toBeVisible();
  if (scene.width > 959) await explorer.getByRole('button', { name: 'Search files', exact: true }).click();
  await expect(explorer.locator('.file-toolbar')).toBeVisible();
  const normalHeight = await panel.locator('.viewer-content').evaluate(element => element.clientHeight);
  const normalWidth = await panel.locator('.viewer-content').evaluate(element => element.clientWidth);
  const reads = api.requests.filter(request => request.path === '/api/files/content').length;
  await panel.getByRole('button', { name: 'Maximize file viewer', exact: true }).click();
  await expect(tree).toBeHidden();
  await expect(explorer.getByRole('button', { name: 'File options', exact: true })).toBeHidden();
  await expect(explorer.locator('.file-toolbar')).toBeHidden();
  await expect(panel.getByRole('tab')).toHaveCount(2);
  await expect(panel.getByRole('link', { name: 'Download', exact: true })).toBeVisible();
  const readingHeight = await panel.locator('.viewer-content').evaluate(element => element.clientHeight);
  if (scene.width > 959) {
    // The desktop reader already uses full height; maximize frees horizontal space.
    expect(readingHeight).toBeGreaterThanOrEqual(normalHeight);
    expect(await panel.locator('.viewer-content').evaluate(element => element.clientWidth)).toBeGreaterThan(normalWidth + 100);
  } else expect(readingHeight).toBeGreaterThan(normalHeight + 100);
  expect(readingHeight).toBeGreaterThan(scene.height / 2);
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(reads);
  for (const file of ['second.md', 'first.md']) {
    await panel.getByRole('tab', { name: file, exact: true }).click();
    await expect(panel.locator('.file-viewer > header')).toContainText(file);
  }
  await test.info().attach('maximized-file-viewer', { body: await page.screenshot({ caret: 'hide' }), contentType: 'image/png' });
  await panel.getByRole('tab', { name: 'first.md', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByRole('tab', { name: 'second.md', exact: true })).toBeFocused();
  await expect(panel.locator('.file-viewer > header')).toContainText('second.md');
  await panel.getByRole('button', { name: 'Restore file viewer', exact: true }).click();
  await expect(tree).toBeVisible();
  await expect(explorer.locator('.file-toolbar')).toBeVisible();
  await expect(explorer.getByRole('button', { name: 'File options', exact: true })).toBeVisible();
  expect(await panel.locator('.viewer-content').evaluate(element => element.clientHeight)).toBe(normalHeight);
  await expect(composer).toHaveValue('Keep my draft');
  await panel.getByRole('button', { name: 'Maximize file viewer', exact: true }).click();
  for (const file of ['second.md', 'first.md']) {
    await expect(panel.locator('.file-viewer > header')).toContainText(file);
    await panel.getByRole('button', { name: `Close file ${file}`, exact: true }).press('Enter');
  }
  await expect(panel.getByRole('tab')).toHaveCount(0);
  await expect(tree).toBeVisible();
  await expect(explorer.locator('.file-toolbar')).toBeVisible();
  await expect(explorer.getByRole('button', { name: 'Files', exact: true })).toBeFocused();
  await explorer.getByRole('button', { name: 'first.md', exact: true }).press('Enter');
  await expect(panel.getByRole('dialog')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Maximize file viewer', exact: true })).toBeVisible();
  await expect(explorer.locator('.file-toolbar')).toBeVisible();
});

for (const kind of ['content', 'preview'] as const) test(`retired ${kind} read cannot recreate tabs or replace a newer file`, async ({ page }) => {
  await installMockApi(page, { sessions: [mockSession('file-tabs', 'File tabs')], workspaceFiles: [
    { path: kind === 'content' ? 'held.csv' : 'held.docx', content: 'metadata', binary: kind === 'preview' },
    { path: 'new.csv', content: 'name,value\ncurrent,canonical' },
  ] });
  let release!: () => void, entered!: () => void, resumed!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const pending = new Promise<void>(resolve => { entered = resolve; });
  const completed = new Promise<void>(resolve => { resumed = resolve; });
  await page.route(`**/api/files/${kind}?**`, async route => {
    if (!new URL(route.request().url()).searchParams.get('path')?.startsWith('held.')) return route.fallback();
    entered(); await held;
    try {
      await route.fulfill({ json: kind === 'preview' ? { kind: 'docx', text: 'OLD-CONTENT' }
        : { path: 'held.csv', name: 'held.csv', size: 11, modifiedAt: '', language: 'text', binary: false, content: 'OLD-CONTENT' } });
    } finally { resumed(); }
  });
  try {
    await page.goto('/chat/file-tabs');
    await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toBeVisible();
    const explorer = page.getByRole('region', { name: 'Workspace explorer' });
    const panel = page.getByRole('complementary', { name: 'File reader' });
    if (!await explorer.isVisible()) await page.keyboard.press('Control+Shift+F');
    await explorer.locator('.file-name').filter({ hasText: 'held.' }).click();
    if (kind === 'preview') await panel.locator('.file-viewer nav').getByRole('button', { name: 'Preview', exact: true }).click();
    await pending;
    await page.keyboard.press('Control+Shift+F'); await expect(panel).toHaveCount(0);
    await page.keyboard.press('Control+Shift+F');
    await explorer.locator('.file-name').filter({ hasText: 'new.csv' }).click();
    await expect(panel.locator('.source-view')).toContainText('current,canonical');
    release(); await completed;
    await page.evaluate(async () => { await fetch('/api/auth/status'); await new Promise(requestAnimationFrame); });
    await expect(panel.getByRole('tab')).toHaveCount(1);
    await expect(panel.getByRole('tab', { name: 'new.csv', exact: true })).toBeVisible();
    await expect(panel.locator('.source-view')).toContainText('current,canonical');
    await expect(panel).not.toContainText('OLD-CONTENT');
  } finally { release(); }
});
