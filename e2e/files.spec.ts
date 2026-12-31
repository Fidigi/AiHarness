import { expect, test, type Page } from './fixtures/test-budget';
import { expectContrast as expectReaderContrast, measureContrast } from './fixtures/contrast';
import { installMockApi, mockSession } from './fixtures/mock-api';

const backToFiles = (page: Page, fr: boolean) => page.getByRole('button', {
  name: fr ? 'Retour aux fichiers' : 'Back to files', exact: true,
}).press('Enter');

test.describe('Explorer, Git et viewer', () => {
  test('affiche badges/diffs/aperçus, ouvre les liens file: à la ligne et importe un fichier', async ({ page }) => {
    const session = mockSession('files', 'Files', [{ role: 'assistant', content: '[Open implementation](file:src/app.ts#L2) · [Read project notes](README.md)' }]);
    session.messages[0]!.blocks = [
      { type: 'text', text: session.messages[0]!.content },
      { type: 'tool_call', id: 'write-1', name: 'write', input: { path: 'src/generated.ts', content: 'export {}' } },
    ];
    const api = await installMockApi(page, {
      sessions: [session],
      workspaceFiles: [
        {
          path: 'README.md', language: 'markdown', gitStatus: 'modified', additions: 2, deletions: 1,
          content: '---\ntitle: Fixture\n---\n# Fixture\n\nSafe **Markdown**.',
          diff: '@@ -1 +1 @@\n-old\n+new',
        },
        {
          path: 'src/app.ts', language: 'typescript', gitStatus: 'untracked', additions: 2, deletions: 0,
          content: 'const first = 1;\nexport const second = 2;\n',
          diff: '@@ -0,0 +1,2 @@\n+const first = 1;\n+export const second = 2;',
        },
        {
          path: 'deleted.txt', content: '', sourceUnavailable: true, gitStatus: 'deleted', additions: 0, deletions: 1,
          diff: '@@ -1 +0,0 @@\n-removed content',
        },
        { path: 'large.log', content: '', tooLarge: true, language: 'text' },
        { path: 'src/generated.ts', content: 'export {};\n', language: 'typescript' },
      ],
    });
    await page.goto('/chat/files');
    const panel = page.getByRole('region', { name: 'Workspace explorer' });
    const reader = page.getByRole('complementary', { name: 'File reader' });
    const closeFile = reader.getByRole('button', { name: /^Close file / });
    const readme = panel.locator('.file-name').filter({ hasText: 'README.md' });
    await expect(readme).toContainText('M');

    await page.getByText('Read project notes', { exact: true }).click();
    await expect(reader.locator('.file-viewer > header')).toContainText('README.md');
    await expect(page).toHaveURL(/\/chat\/files(?:\?|$)/);
    await closeFile.click();
    await readme.click();
    await expect(reader.locator('.viewer-meta')).toContainText('markdown');
    await reader.getByRole('button', { name: 'Preview' }).click();
    await expect(reader.locator('.frontmatter-card')).toContainText('title: Fixture');
    await expect(reader.locator('.markdown-preview h1#fixture')).toHaveText('Fixture');
    await closeFile.click();
    await panel.locator('.file-name').filter({ hasText: 'large.log' }).click();
    await reader.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(reader.locator('.viewer-content')).toContainText('too large to preview');
    await expect(reader.locator('.file-viewer').getByRole('link', { name: 'Download' })).toBeVisible();
    await closeFile.click();

    await panel.getByRole('button', { name: /Changes/ }).click();
    await expect(panel.locator('.git-summary')).toContainText('+4');
    await panel.locator('.change-row > button:first-child').filter({ hasText: 'README.md' }).click();
    await expect(reader.locator('.diff-view .added')).toContainText('+new');
    await expect(reader.locator('.diff-view .removed')).toContainText('-old');
    await closeFile.click();
    await panel.locator('.change-row > button:first-child').filter({ hasText: 'deleted.txt' }).click();
    await expect(reader.locator('.diff-view .removed')).toContainText('-removed content');
    await closeFile.click();

    await page.locator('.files-written').getByRole('button', { name: 'src/generated.ts' }).click();
    await expect(reader.locator('.file-viewer > header')).toContainText('generated.ts');
    await expect(panel.getByRole('button', { name: 'Files', exact: true })).toHaveClass(/active/);
    await closeFile.click();

    await page.getByRole('link', { name: 'Open implementation' }).click();
    await expect(reader.locator('.file-viewer > header')).toContainText('app.ts');
    await expect(reader.locator('#source-line-2')).toHaveClass(/target-line/);
    const resizer = reader.getByRole('separator', { name: 'Resize file panel' });
    await reader.getByRole('tab').first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(resizer).toBeFocused();
    const width = Number(await resizer.getAttribute('aria-valuenow'));
    await resizer.press('ArrowLeft');
    await expect(resizer).toHaveAttribute('aria-valuenow', String(width + 12));
    await resizer.press('ArrowRight');
    await expect(resizer).toHaveAttribute('aria-valuenow', String(width));
    await reader.getByRole('button', { name: 'Maximize file viewer' }).click();
    await expect(reader.getByRole('dialog')).toBeVisible();
    await reader.getByRole('button', { name: 'Restore file viewer' }).click();
    await closeFile.click();

    const upload = panel.getByRole('button', { name: 'Upload files', exact: true });
    await panel.getByRole('button', { name: 'Refresh files', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(upload).toBeFocused();
    await upload.press('Enter');
    const choose = panel.getByRole('button', { name: 'Choose files', exact: true });
    const [cancelledChooser] = await Promise.all([page.waitForEvent('filechooser'), choose.press('Enter')]);
    await cancelledChooser.setFiles([]);
    await upload.press('Space');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), choose.press('Space')]);
    await chooser.setFiles({ name: 'uploaded.txt', mimeType: 'text/plain', buffer: Buffer.from('uploaded') });
    await panel.getByRole('button', { name: 'Files', exact: true }).click();
    await expect(panel.locator('.file-name').filter({ hasText: 'uploaded.txt' })).toBeVisible();
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/files/upload')).toBe(true);
    const mention = panel.getByRole('button', { name: 'Mention uploaded.txt', exact: true });
    await page.mouse.move(0, 0);
    await panel.locator('.file-name').filter({ hasText: 'uploaded.txt' }).focus();
    await page.keyboard.press('Tab');
    await expect(mention).toBeFocused();
    await expect(mention).toHaveCSS('opacity', '1');
    await mention.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toHaveValue('@uploaded.txt ');
  });
});

test('retains the right pane width and active review through split and overlay reflow', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await installMockApi(page, {
    sessions: [mockSession('pane-reflow', 'Panel review')],
    workspaceFiles: [{ path: 'README.md', content: '# Synthetic layout review' }],
    stream: [{ type: 'error', content: 'End of synthetic review' }],
  });
  const gate = Promise.withResolvers<void>();
  await page.route('**/api/agent/sessions/pane-reflow/events?*', async route => {
    if (api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')) await gate.promise;
    await route.fallback();
  });
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const editor = page.getByRole('complementary', { name: 'File reader' });
  const source = editor.getByRole('button', { name: 'Source', exact: true });
  const handle = editor.getByRole('separator', { name: 'Resize file panel' });
  const openFile = () => page.locator('.workspace-explorer .file-name').getByText('README.md', { exact: true }).click();
  try {
    await page.goto('/chat/pane-reflow');
    await draft.fill('Start synthetic review');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const log = page.getByRole('log');
    await expect(log).toHaveAttribute('aria-busy', 'true');
    await draft.fill('Keep this draft');
    await openFile();
    await expect(editor.locator('.file-viewer > header')).toContainText('README.md');
    await expect(handle).toHaveAttribute('aria-valuenow', '605');
    await handle.press('Home');
    await expect(handle).toHaveAttribute('aria-valuenow', '300');
    await handle.press('End');
    await expect(handle).toHaveAttribute('aria-valuenow', '760');
    await handle.press('Enter');
    await expect(handle).toHaveAttribute('aria-valuenow', '605');
    await handle.press('Shift+ArrowLeft');
    await expect(handle).toHaveAttribute('aria-valuenow', '637');
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 37, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(handle).toHaveAttribute('aria-valuenow', '600');
    const rail = page.getByRole('separator', { name: 'Resize navigation', exact: true });
    const stack = page.getByRole('separator', { name: 'Resize Files section', exact: true });
    const initialHeight = Number(await stack.getAttribute('aria-valuenow'));
    await rail.press('End');
    await expect(rail).toHaveAttribute('aria-valuenow', '480');
    await expect(handle).toHaveAttribute('aria-valuemax', '540');
    await expect(handle).toHaveAttribute('aria-valuenow', '540');
    await expect(page.locator('main.main-content')).toHaveCSS('width', '420px');
    await stack.press('Shift+ArrowUp');
    await expect(stack).toHaveAttribute('aria-valuenow', String(initialHeight + 32));
    await expect(handle).toHaveAttribute('aria-valuenow', '540');
    await rail.press('Enter');
    await expect(handle).toHaveAttribute('aria-valuenow', '600');
    await expect(stack).toHaveAttribute('aria-valuenow', String(initialHeight + 32));
    await stack.dblclick();
    await expect(stack).toHaveAttribute('aria-valuenow', String(initialHeight));
    const maximize = editor.getByRole('button', { name: 'Maximize file viewer', exact: true });
    const restore = editor.getByRole('button', { name: 'Restore file viewer', exact: true });
    await maximize.press('Enter');
    await expect(editor.getByRole('dialog', { name: 'File reader', exact: true })).toBeVisible();
    await expect(page.locator('.workspace-panel.viewer-expanded')).toHaveCSS('width', '1440px');
    await expect(handle).toBeHidden();
    await expect(editor.locator('.viewer-path')).toHaveText('README.md');
    await expect(restore).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(maximize).toBeFocused();
    await expect(handle).toHaveAttribute('aria-valuenow', '600');
    await source.focus();
    for (const width of [960, 820, 390, 1920, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(editor.locator('.file-viewer > header')).toContainText('README.md');
      await expect(source).toBeFocused();
      await expect(draft).toHaveValue('Keep this draft');
      await expect(log).toHaveAttribute('aria-busy', 'true');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (width === 960) {
        await expect(handle).toHaveAttribute('aria-valuemin', '300');
        await expect(handle).toHaveAttribute('aria-valuemax', '300');
        await expect(handle).toHaveAttribute('aria-valuenow', '300');
        await expect(page.locator('main.main-content')).toHaveCSS('width', '420px');
        await handle.press('ArrowLeft');
        const limit = (await handle.boundingBox())!;
        await page.mouse.move(limit.x + limit.width / 2, limit.y + limit.height / 2);
        await page.mouse.down();
        await page.mouse.move(limit.x + limit.width / 2 - 24, limit.y + limit.height / 2, { steps: 4 });
        await page.mouse.up();
        await expect(handle).toHaveAttribute('aria-valuenow', '300');
        await source.focus();
      }
      if (width < 960) await expect(handle).toBeHidden();
      if (width === 1920) await expect(handle).toHaveAttribute('aria-valuemax', '1200');
    }
    await expect(handle).toHaveAttribute('aria-valuenow', '600');
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
    gate.resolve();
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
    expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
    await page.reload();
    await openFile();
    await expect(handle).toHaveAttribute('aria-valuenow', '600');
    await handle.dblclick();
    await expect(handle).toHaveAttribute('aria-valuenow', '605');
  } finally { gate.resolve(); }
});

test.describe('reader opened from the phone drawer', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('promotes its selected file and focus when the rail docks', async ({ page }) => {
    const api = await installMockApi(page, { sessions: [mockSession('drawer-reflow', 'Drawer reflow')],
      workspaceFiles: [{ path: 'notes.txt', content: 'Keep this exact file open.' }] });
    await page.goto('/chat/drawer-reflow?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await draft.fill('Keep this draft');
    await page.getByRole('button', { name: 'Toggle navigation', exact: true }).tap();
    const drawer = page.getByRole('dialog', { name: 'Main navigation', exact: true });
    await drawer.getByRole('button', { name: 'Files navigation', exact: true }).tap();
    await drawer.getByRole('button', { name: 'notes.txt', exact: true }).tap();
    const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
    await expect(reader).toContainText('Keep this exact file open.');
    await reader.getByRole('button', { name: 'Back to files', exact: true }).focus();
    await page.setViewportSize({ width: 820, height: 760 });
    await expect(drawer).toHaveCount(0);
    await expect(reader.getByRole('tab', { name: 'notes.txt', exact: true, selected: true })).toBeFocused();
    await expect(reader).toContainText('Keep this exact file open.');
    await expect(draft).toHaveValue('Keep this draft');
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
  });
});

test('explorer distinguishes pending, empty and stale reads without replacing the selected file', async ({ page }) => {
  const api = await installMockApi(page, { sessions: [mockSession('explorer-states', 'Explorer states')], workspaceFiles: [
    { path: 'selected.md', content: 'Keep this file selected.', gitStatus: 'modified', diff: '+Keep this file selected.' },
    { path: '.hidden-only', content: 'Hidden fixture' },
  ] });
  const first = Promise.withResolvers<void>();
  let onlyHidden = true;
  let rejectStatus = false;
  await page.route('**/api/files?**', async route => {
    if (!onlyHidden || new URL(route.request().url()).searchParams.get('path') !== '.') return route.fallback();
    await first.promise;
    await route.fulfill({ json: { entries: [{ path: '.hidden-only', name: '.hidden-only', hidden: true, isDirectory: false }] } });
  });
  await page.route('**/api/files/git/status?**', route => rejectStatus
    ? route.fulfill({ status: 503, json: { error: 'Synthetic Git refusal' } }) : route.fallback());
  const searchGate = Promise.withResolvers<void>();
  await page.route('**/api/files/index?**', async route => {
    const query = new URL(route.request().url()).searchParams.get('q');
    if (query === 'waiting') { await searchGate.promise; return route.fulfill({ json: { files: [], total: 0, truncated: false } }); }
    if (query === 'refused') return route.fulfill({ status: 503, json: { error: 'Synthetic index refusal' } });
    return route.fallback();
  });
  await page.goto('/chat/explorer-states');
  const panel = page.getByRole('region', { name: 'Workspace explorer' });
  const reader = page.getByRole('complementary', { name: 'File reader' });
  try { await expect(panel.getByRole('status')).toHaveText('Loading files…'); }
  finally { first.resolve(); }
  await expect(panel.getByRole('status')).toHaveText('Only hidden files are in this directory.');
  await expect(panel.getByRole('button', { name: '.hidden-only', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'File options', exact: true }).click();
  await panel.getByLabel('Show hidden files').check();
  await expect(panel.getByRole('button', { name: '.hidden-only', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  onlyHidden = false;
  const refresh = panel.getByRole('button', { name: 'Refresh files', exact: true });
  await refresh.click();
  const selected = panel.locator('button.file-name[title="selected.md"]');
  await selected.click();
  await expect(reader.locator('.source-view code')).toHaveText('Keep this file selected.');
  const reads = api.requests.filter(request => request.path === '/api/files/content').length;
  const search = panel.getByRole('searchbox');
  await panel.getByRole('button', { name: 'Search files', exact: true }).press('Enter');
  try {
    await search.fill('waiting');
    await expect(panel.getByRole('status')).toHaveText('Searching files…');
    await search.fill('refused');
    await expect(panel.getByRole('alert')).toHaveText('File search failed.');
  } finally { searchGate.resolve(); }
  await search.fill('unmatchable-xyz');
  await expect(panel.getByRole('status')).toHaveText('No matching files.');
  await expect(search).toBeFocused();
  await search.fill('');
  await panel.getByRole('button', { name: 'Changes (1)', exact: true }).click();
  const row = panel.locator('.change-row > button').first();
  await expect(row).toHaveAttribute('aria-current', 'true');
  const diffBox = (await row.boundingBox())!;
  const mentionBox = (await panel.getByRole('button', { name: 'Mention selected.md', exact: true }).boundingBox())!;
  expect(diffBox.height).toBe(28);
  expect(diffBox.y).toBe(mentionBox.y);
  expect(diffBox.x + diffBox.width).toBeLessThanOrEqual(mentionBox.x);
  rejectStatus = true;
  await refresh.click();
  await expect(panel.getByRole('alert')).toHaveText('Could not refresh Git changes. Showing the last loaded changes.');
  await expect(row).toHaveAttribute('aria-current', 'true');
  await expect(refresh).toBeFocused();
  rejectStatus = false;
  delete api.workspaceFiles[0]!.gitStatus;
  await refresh.press('Enter');
  await expect(panel.getByRole('status')).toHaveText('No changes');
  await expect(refresh).toBeFocused();
  await expect(reader.locator('.viewer-path')).toHaveText('selected.md');
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(reads);
});

test('cancelled upload returns to the opener and allows a new selection', async ({ page }) => {
  const api = await installMockApi(page, { sessions: [mockSession('cancel-file-upload', 'Cancel upload')] });
  const held = Promise.withResolvers<void>();
  await page.route('**/api/files/upload?**', async route => {
    if (new URL(route.request().url()).searchParams.get('collision') !== 'reject') return route.fallback();
    await held.promise;
    // The browser has cancelled this request; do not deliver it to the mock file store.
    await route.abort().catch(() => undefined);
  });
  await page.goto('/chat/cancel-file-upload');
  const panel = page.getByRole('region', { name: 'Workspace explorer' });
  const upload = panel.getByRole('button', { name: 'Upload files', exact: true });
  const input = panel.locator('input[type="file"]');
  try {
    await upload.click();
    const request = page.waitForRequest('**/api/files/upload?**');
    await input.setInputFiles({ name: 'cancelled.txt', mimeType: 'text/plain', buffer: Buffer.from('cancelled') });
    await request;
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(panel.locator('.upload-progress')).toHaveCount(0);
    await expect(upload).toBeFocused();
    await expect(upload).toBeEnabled();
    await upload.press('Enter');
    await panel.getByLabel('On conflict').selectOption('rename');
    await input.setInputFiles({ name: 'new-upload.txt', mimeType: 'text/plain', buffer: Buffer.from('replacement') });
    await expect(panel.getByRole('button', { name: 'new-upload.txt U', exact: true })).toBeVisible();
    expect(api.workspaceFiles.map(file => file.path)).toEqual(['new-upload.txt']);
  } finally { held.resolve(); }
});

test('nested disclosures refresh canonical rows and retire older expansion responses', async ({ page }) => {
  const folder = 'src/deep/nested';
  const api = await installMockApi(page, {
    sessions: [mockSession('nested-files', 'Nested files', [{ role: 'assistant', content: `[Locate selected file](file:${folder}/keep.ts)` }])],
    workspaceFiles: [
      { path: `${folder}/keep.ts`, content: 'keep', language: 'typescript' },
      { path: `${folder}/removed.ts`, content: 'remove', language: 'typescript' },
    ],
  });
  let limitedListing = true;
  let holdNext = false;
  let oldAdmitted = false;
  let releaseOld!: () => void;
  let deliveredOld!: () => void;
  const oldGate = new Promise<void>(resolve => { releaseOld = resolve; });
  const delivered = new Promise<void>(resolve => { deliveredOld = resolve; });
  await page.route('**/api/files?**', async route => {
    const path = new URL(route.request().url()).searchParams.get('path');
    if (path === '.' && limitedListing) {
      await route.fulfill({ json: { cwd: '/workspace', path, truncated: true,
        entries: [{ path: 'src', name: 'src', isDirectory: true, isSymbolicLink: false, hidden: false }] } });
      return;
    }
    if (path !== folder || (!holdNext && !limitedListing)) { await route.fallback(); return; }
    const entries = api.workspaceFiles.filter(file => file.path.startsWith(`${folder}/`)).map(file => ({
      path: file.path, name: file.path.split('/').at(-1), isDirectory: false, isSymbolicLink: false, hidden: false,
    }));
    if (limitedListing) {
      await route.fulfill({ json: { cwd: '/workspace', path, entries, truncated: true } });
      return;
    }
    holdNext = false;
    oldAdmitted = true;
    await oldGate;
    await route.fulfill({ json: { cwd: '/workspace', path: folder, entries } });
    deliveredOld();
  });
  await page.goto('/chat/nested-files');
  const panel = page.locator('.sidebar-files-slot').getByRole('region', { name: 'Workspace explorer' });
  const reader = page.getByRole('complementary', { name: 'File reader' });
  const root = panel.getByRole('button', { name: 'src', exact: true });
  await root.focus();
  for (const name of ['src', 'deep', 'nested']) {
    const disclosure = panel.getByRole('button', { name, exact: true });
    await expect(disclosure).toBeFocused();
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    await disclosure.press('Enter');
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    if (name !== 'nested') {
      await expect(panel.getByRole('button', { name: name === 'src' ? 'deep' : 'nested', exact: true })).toBeVisible();
      await page.keyboard.press('Tab');
    }
  }
  const keep = panel.getByRole('button', { name: 'keep.ts', exact: true });
  await expect(keep).toBeVisible();
  const limited = panel.getByRole('status').filter({ hasText: 'Folder listing is limited. Use file search.' });
  await expect(limited).toHaveCount(2);
  let parentBox = await root.boundingBox();
  for (const name of ['deep', 'nested', 'keep.ts']) {
    const childBox = await panel.getByRole('button', { name, exact: true }).boundingBox();
    expect(childBox!.y).toBeGreaterThanOrEqual(parentBox!.y + parentBox!.height);
    expect(childBox!.x).toBeGreaterThan(parentBox!.x);
    parentBox = childBox;
  }
  await keep.click();
  await expect(reader.locator('.source-view')).toContainText('keep');
  const reads = api.requests.filter(request => request.path === '/api/files/content').length;
  await keep.focus(); await page.keyboard.press('Tab');
  const mention = panel.getByRole('button', { name: `Mention ${folder}/keep.ts`, exact: true });
  await expect(mention).toBeFocused(); await mention.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toHaveValue(`@${folder}/keep.ts `);
  limitedListing = false; holdNext = true;
  await panel.getByRole('button', { name: 'Refresh files', exact: true }).click();
  await expect.poll(() => oldAdmitted).toBe(true);
  await expect(panel.getByRole('button', { name: 'nested', exact: true })).toHaveAttribute('aria-busy', 'true');
  await expect(panel.getByRole('status').filter({ hasText: 'Loading nested…' })).toBeVisible();
  api.workspaceFiles.splice(1, 1, { path: `${folder}/added.ts`, content: 'added', language: 'typescript' });
  await panel.getByRole('button', { name: 'Refresh files', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'added.ts', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'removed.ts', exact: true })).toHaveCount(0);
  await expect(limited).toHaveCount(0);
  await expect(keep).toHaveAttribute('aria-current', 'true');
  await expect(reader.locator('.viewer-path')).toHaveText(`${folder}/keep.ts`);
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(reads);
  releaseOld(); await delivered;
  await expect(panel.getByRole('button', { name: 'added.ts', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'removed.ts', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  let releaseRead!: () => void, enterRead!: () => void;
  const readGate = new Promise<void>(resolve => { releaseRead = resolve; });
  const readAdmitted = new Promise<void>(resolve => { enterRead = resolve; });
  await page.route('**/api/files/content?**', async route => {
    if (new URL(route.request().url()).searchParams.get('path') !== `${folder}/keep.ts`) return route.fallback();
    enterRead(); await readGate; await route.fallback();
  });
  try {
    await keep.click(); await readAdmitted;
    await expect(reader.locator('.source-view')).toHaveCount(0);
    await root.click(); releaseRead();
    await expect(reader.locator('.source-view')).toContainText('keep');
    await expect(root).toHaveAttribute('aria-expanded', 'false');
    await expect(keep).toBeHidden();
  } finally { releaseRead(); }
  const navigationHeight = (await page.locator('.sidebar-nav').boundingBox())!.height;
  await panel.getByRole('button', { name: 'File options', exact: true }).click();
  await panel.getByRole('button', { name: 'Collapse workspace explorer', exact: true }).click();
  const expand = page.getByRole('button', { name: 'Expand workspace explorer', exact: true });
  await expect(expand).toBeFocused();
  expect((await page.locator('.sidebar-nav').boundingBox())!.height).toBeGreaterThan(navigationHeight);
  await expand.press('Space');
  await expect(panel.getByRole('button', { name: 'Files', exact: true })).toBeFocused();
  await panel.getByRole('button', { name: 'File options', exact: true }).click();
  await panel.getByRole('button', { name: 'Collapse workspace explorer', exact: true }).click();
  await page.getByRole('link', { name: 'Locate selected file', exact: true }).click();
  await expect(keep).toBeVisible();
  await expect(keep).toHaveAttribute('aria-current', 'true');
  await root.click();
  await panel.getByRole('button', { name: 'Search files', exact: true }).press('Enter');
  await panel.getByRole('searchbox', { name: 'Search files', exact: true }).fill('keep.ts');
  await panel.locator('.file-tree').getByRole('button', { name: `${folder}/keep.ts`, exact: true }).click();
  await panel.getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(keep).toBeVisible();
  await expect(keep).toHaveAttribute('aria-current', 'true');
  await expect(reader.locator('.viewer-path')).toHaveText(`${folder}/keep.ts`);
});

for (const locale of ['en', 'fr']) test(`file search feedback and stale-result retirement: ${locale}`, async ({ page }) => {
  const fr = locale === 'fr';
  await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
  const api = await installMockApi(page, { sessions: [mockSession('file-search', 'File search')], workspaceFiles: [
    { path: 'stale.txt', content: 'stale' }, { path: 'fresh.txt', content: 'fresh' },
  ] });
  let releaseOld!: () => void;
  let admittedOld!: () => void;
  let deliveredOld!: () => void;
  const oldGate = new Promise<void>(resolve => { releaseOld = resolve; });
  const admitted = new Promise<void>(resolve => { admittedOld = resolve; });
  const delivered = new Promise<void>(resolve => { deliveredOld = resolve; });
  const queries: string[] = [];
  await page.route('**/api/files/index?**', async route => {
    const query = new URL(route.request().url()).searchParams.get('q')!;
    queries.push(query);
    if (query === 'old') { admittedOld(); await oldGate; }
    if (query === 'fail') { await route.fulfill({ status: 500, json: { error: 'Synthetic search failure' } }); return; }
    const files = query === 'new' ? ['fresh.txt'] : query === 'missing' ? [] : ['stale.txt'];
    await route.fulfill({ json: { files, directories: [], total: files.length, directoryTotal: 0, truncated: false } });
    if (query === 'old') deliveredOld();
  });
  await page.goto('/chat/file-search');
  const panel = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer' });
  const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader' });
  const search = panel.locator('input[type="search"]');
  const disclosure = panel.getByRole('button', { name: fr ? 'Rechercher des fichiers' : 'Search files', exact: true });
  await disclosure.press('Enter');
  await search.fill('ready');
  await expect(panel.locator('.file-tree').getByRole('button', { name: 'stale.txt', exact: true })).toBeVisible();
  await search.fill('old');
  await admitted;
  await expect(panel.getByRole('status')).toHaveText(fr ? 'Recherche de fichiers…' : 'Searching files…');
  await expect(panel.locator('.file-tree button')).toHaveCount(0);
  await search.fill(' new ');
  const fresh = panel.locator('.file-tree').getByRole('button', { name: 'fresh.txt', exact: true });
  await expect(fresh).toBeVisible();
  expect(queries.at(-1)).toBe('new');
  releaseOld(); await delivered;
  await expect(panel.locator('.file-tree').getByRole('button', { name: 'stale.txt', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: `${fr ? 'Mentionner' : 'Mention'} fresh.txt`, exact: true }).click();
  await expect(page.locator('.input-container textarea')).toHaveValue('@fresh.txt ');
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(0);
  await fresh.click();
  await expect(fresh).toHaveAttribute('aria-current', 'true');
  await expect(reader.locator('.viewer-path')).toHaveText('fresh.txt');
  await search.fill('missing');
  await expect(panel.getByRole('status')).toHaveText(fr ? 'Aucun fichier correspondant.' : 'No matching files.');
  await search.fill('fail');
  await expect(panel.getByRole('alert')).toHaveText(fr ? 'La recherche de fichiers a échoué.' : 'File search failed.');
  await expect(panel.locator('.file-tree button')).toHaveCount(0);
  const count = queries.length;
  await page.clock.install();
  await search.fill('   ');
  await expect(panel.getByRole('status')).toHaveText(fr ? 'Indiquez un nom de fichier à rechercher.' : 'Enter a file name to search.');
  await page.clock.fastForward(1000);
  expect(queries).toHaveLength(count);
  await panel.getByRole('button', { name: fr ? 'Effacer la recherche' : 'Clear search', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(panel.locator('.file-name')).toHaveCount(2);
  await expect(panel.getByRole('alert')).toHaveCount(0);
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`written file controls ${locale} ${width}`, () => {
  const touch = width <= 390;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('opens the exact listed source without dispatching', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const path = `src/${'generatedModule'.repeat(5)}Summary.ts`;
    const reply = fr ? 'Le module est prêt.' : 'The module is ready.';
    const session = mockSession('files-written-touch', fr ? 'Fichiers du projet' : 'Project files', [{ role: 'assistant', content: reply }]);
    session.messages[0]!.blocks = [
      { type: 'text', text: reply },
      { type: 'tool_call', id: 'write-index', name: 'write', input: { path: 'index.ts' } },
      { type: 'tool_call', id: 'write-path', name: 'write', input: { path } },
    ];
    const api = await installMockApi(page, { sessions: [session], workspaceFiles: [
      { path, language: 'typescript', content: 'export const summary = "exact source";' },
    ] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/files-written-touch?cwd=%2Fworkspace');
    const address = page.url();
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await composer.fill('Draft — à conserver');
    const written = page.locator('.files-written');
    const file = written.getByRole('button', { name: path, exact: true });
    const index = written.getByRole('button', { name: 'index.ts', exact: true });
    await expect(file).toBeVisible();
    await expect(index).toBeVisible();
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('written-file.png'), animations: 'disabled', caret: 'hide' });
    const box = (await file.boundingBox())!;
    if (touch) {
      for (const action of [index, file]) {
        const target = (await action.boundingBox())!;
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
        await expect(action).toBeInViewport({ ratio: 1 });
      }
      expect(await file.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const row = (await written.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width);
      await page.touchscreen.tap(box.x + 2, box.y + box.height / 2);
    } else await file.press('Enter');
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    await expect(reader.locator('.viewer-content')).toContainText('export const summary = "exact source";');
    if (touch) await backToFiles(page, fr);
    await expect(page).toHaveURL(address);
    await expect(composer).toHaveValue('Draft — à conserver');
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`tool output path target ${locale} ${width}`, () => {
  const touch = width <= 390;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('opens the exact source line while Copy keeps the literal output', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const path = `src/${'generatedModule'.repeat(5)}Summary.ts`;
    const output = `Review result:\na.ts:1\n${path}:2\nEnd of output.  `;
    const session = mockSession('output-path', 'Review', [{ role: 'assistant', content: 'Review complete.' }]);
    session.messages[0]!.blocks = [
      { type: 'text', text: 'Review complete.' },
      { type: 'tool_call', id: 'list-result', name: 'read', input: {} },
      { type: 'tool_result', toolCallId: 'list-result', name: 'read', content: output },
    ];
    const api = await installMockApi(page, { sessions: [session], workspaceFiles: [
      { path, language: 'typescript', content: '// heading\nexport const line = 2;' },
    ] });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
      let text = '';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => text, writeText: async (value: string) => { text = value; },
      } });
    }, { locale, theme });
    await page.goto('/chat/output-path?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    const result = page.locator('details.tool-block').filter({ hasText: fr ? 'Résultat d’outil:' : 'Tool result:' });
    await result.locator('summary').click();
    const pre = result.locator('.tool-output');
    const file = pre.getByRole('button', { name: `${path}:2`, exact: true });
    await expect(file).toBeVisible();
    expect(await pre.textContent()).toBe(output);
    await result.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true }).press('Enter');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(output);
    await file.scrollIntoViewIfNeeded();
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('output-path.png'), animations: 'disabled', caret: 'hide' });
    if (touch) {
      const box = (await file.boundingBox())!;
      const short = (await pre.getByRole('button', { name: 'a.ts:1', exact: true }).boundingBox())!;
      for (const target of [short, box]) {
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }
      expect(short.y + short.height).toBeLessThanOrEqual(box.y);
      expect(await file.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      expect(await pre.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.touchscreen.tap(box.x + 4, box.y + box.height - 2);
    } else await file.press('Enter');
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    await expect(reader.getByRole('tab', { name: path, exact: true, selected: true })).toBeVisible();
    await expect(reader.locator('#source-line-2.target-line')).toContainText('export const line = 2;');
    if (touch) await backToFiles(page, fr);
    expect(api.requests.filter(r => r.method === 'GET' && r.path === '/api/files/content')).toHaveLength(1);
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['fr', 844, 390, 'light'], ['en', 896, 320, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`reader frontmatter target ${locale} ${width}`, () => {
  const touch = width < 960, landscape = width > height && touch;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('opens the current Markdown metadata without rereading the file', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const marker = 'finÉté';
    const yaml = `title: "Été"\nsection: ${'référence'.repeat(landscape ? 58 : 12)}${marker}`;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const api = await installMockApi(page, { sessions: [mockSession('frontmatter-target', 'Markdown notes', [
      { role: 'assistant', content: '[Read notes](README.md)' },
    ])], workspaceFiles: [
      { path: 'README.md', language: 'markdown', content: `---\n${yaml}\n---\n# Notes\n\nRead only.` },
    ] });
    await page.goto('/chat/frontmatter-target?cwd=%2Fworkspace');
    const address = page.url();
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await composer.fill('Draft — à conserver');
    await page.getByRole('link', { name: 'Read notes', exact: true }).click();
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    await reader.getByRole('button', { name: fr ? 'Aperçu' : 'Preview', exact: true }).click();
    const card = reader.locator('.frontmatter-card');
    const summary = card.locator('summary');
    const label = fr ? 'Métadonnées YAML' : 'Frontmatter';
    await expect(reader.getByRole('heading', { name: 'Notes', exact: true })).toBeVisible();
    await expect(card).not.toHaveAttribute('open');
    await expect(summary).toBeInViewport({ ratio: 1 });
    await expect(summary).toHaveAccessibleName(label);
    const reads = () => api.requests.filter(r => r.method === 'GET' && r.path === '/api/files/content');
    const loaded = reads().length;
    expect(loaded).toBeGreaterThan(0);
    if (touch) {
      const box = (await summary.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await page.touchscreen.tap(box.x + 3, box.y + box.height - 2);
    } else await summary.press('Enter');
    await expect(card).toHaveAttribute('open', '');
    const metadata = card.locator('pre');
    await expect(metadata).toBeVisible();
    expect(await metadata.textContent()).toBe(yaml);
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('frontmatter.png'), animations: 'disabled', caret: 'hide' });
    expect(await metadata.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    const markerFits = () => metadata.evaluate((element, length) => {
      const text = element.firstChild!;
      const range = document.createRange();
      range.setStart(text, text.textContent!.length - length);
      range.setEnd(text, text.textContent!.length);
      const bounds = range.getBoundingClientRect();
      const visible = element.closest('.viewer-content')!.getBoundingClientRect();
      return bounds.left >= visible.left && bounds.right <= visible.right && bounds.top >= visible.top && bounds.bottom <= visible.bottom;
    }, marker.length);
    if (landscape) {
      const explorer = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
      const scroller = reader.locator('.viewer-content');
      const region = (await scroller.boundingBox())!;
      const tree = (await explorer.boundingBox())!;
      expect(tree.x + tree.width).toBeLessThanOrEqual((await reader.boundingBox())!.x);
      const scrollTop = () => scroller.evaluate(element => element.scrollTop);
      expect(await markerFits()).toBe(false);
      await page.mouse.move(region.x + region.width / 2, region.y + region.height / 2);
      for (let step = 0; step < 16 && !await markerFits(); step++) {
        const before = await scrollTop();
        await page.mouse.wheel(0, 32);
        await expect.poll(scrollTop).toBeGreaterThan(before);
      }
      expect(await markerFits()).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('frontmatter-tail.png'), animations: 'disabled', caret: 'hide' });
      await expect(summary).toBeFocused();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(summary).toBeFocused();
      await expect(card).toHaveAttribute('open', '');
      await expect(reader.getByRole('tab', { name: 'README.md', selected: true, exact: true })).toBeVisible();
      expect(await metadata.textContent()).toBe(yaml);
      expect(reads()).toHaveLength(1);
    } else expect(await markerFits()).toBe(true);
    if (touch) await backToFiles(page, fr);
    await expect(page).toHaveURL(address);
    await expect(composer).toHaveValue('Draft — à conserver');
    expect(reads()).toHaveLength(loaded);
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 844, 390, 'light'], ['en', 896, 320, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`short landscape reader ${locale} ${width}`, () => {
  const touch = width < 960;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('keeps source readable with its explorer and preserves the exact file and draft', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const source = Array.from({ length: 18 }, (_, i) => `Line ${i + 1} — exact source`).join('\n');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const api = await installMockApi(page, { sessions: [mockSession('short-reader', 'Reading workspace', [
      { role: 'assistant', content: '[Read notes](notes.txt)' },
    ])], workspaceFiles: [{ path: 'notes.txt', language: 'text', content: source }] });
    await page.goto('/chat/short-reader?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    await page.getByRole('link', { name: 'Read notes', exact: true }).click();
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    const currentTab = reader.getByRole('tab', { name: 'notes.txt', selected: true, exact: true });
    await expect(currentTab).toBeVisible();
    await expect(reader.locator('#source-line-1 code')).toHaveText('Line 1 — exact source');
    const visibleLines = () => reader.locator('.viewer-content').evaluate(element => {
      const area = element.getBoundingClientRect();
      return [...element.querySelectorAll('.source-view > span')].filter(line => {
        const box = line.getBoundingClientRect();
        return box.top >= area.top && box.bottom <= area.bottom;
      }).length;
    });
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('short-reader.png'), animations: 'disabled', caret: 'hide' });
    expect(await visibleLines()).toBeGreaterThanOrEqual(touch ? 4 : 18);
    const reads = () => api.requests.filter(r => r.method === 'GET' && r.path === '/api/files/content');
    expect(reads()).toHaveLength(1);
    if (touch) {
      for (const action of [reader.getByRole('button', { name: fr ? 'Mentionner' : 'Mention', exact: true }),
        reader.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true }),
        reader.getByRole('link', { name: fr ? 'Télécharger' : 'Download', exact: true })]) {
        expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await expect(action).toBeInViewport({ ratio: 1 });
      }
      const explorer = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
      await expect(explorer.locator('.file-name[aria-current="true"]')).toBeInViewport({ ratio: 1 });
      const treeBox = (await explorer.boundingBox())!, readerBox = (await reader.boundingBox())!;
      expect(treeBox.x + treeBox.width).toBeLessThanOrEqual(readerBox.x);
      const last = reader.locator('#source-line-18');
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      await currentTab.focus();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(currentTab).toBeFocused();
      await expect(currentTab).toHaveAttribute('aria-selected', 'true');
      expect(reads()).toHaveLength(1);
      await page.keyboard.press('Escape');
      await expect(reader).toBeHidden();
      await expect(explorer.locator('.file-name[aria-current="true"]')).toBeFocused();
      const files = page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
      await expect(files).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(files).toBeFocused();
      await expect(files).toHaveAttribute('aria-expanded', 'false');
    }
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 844, 390, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`explorer search target ${locale} ${width}`, () => {
  const touch = width < 960;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  test('focuses and searches without replacing the open file or draft', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const api = await installMockApi(page, { sessions: [mockSession('explorer-search-target', 'Search project', [
      { role: 'assistant', content: '[Read notes](notes.txt)' },
    ])], workspaceFiles: [
      { path: 'notes.txt', language: 'text', content: 'Keep this file open.' },
      { path: 'other.txt', language: 'text', content: 'Do not open this file.' },
    ] });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/explorer-search-target?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    await page.getByRole('link', { name: 'Read notes', exact: true }).click();
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    const tab = reader.getByRole('tab', { name: 'notes.txt', exact: true, selected: true });
    await expect(tab).toBeVisible();
    if (width === 390) await backToFiles(page, fr);
    const explorer = page.getByRole('region', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    const search = explorer.getByRole('searchbox', { name: fr ? 'Rechercher des fichiers' : 'Search files', exact: true });
    const disclosure = explorer.getByRole('button', { name: fr ? 'Rechercher des fichiers' : 'Search files', exact: true });
    const docked = width > 640;
    if (docked) {
      await expect(search).toBeHidden();
      // The tablet reader has a backdrop over the rail, which is not a real
      // pointer target until that reader is parked. Exercise the keyboard path.
      await disclosure.press('Enter');
      await expect(search).toBeFocused();
    }
    await expect(search).toBeInViewport({ ratio: 1 });
    await page.mouse.move(0, height - 1);
    await page.screenshot({ path: testInfo.outputPath('explorer-search.png'), animations: 'disabled', caret: 'hide' });
    if (touch) {
      const box = (await search.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      if (!docked) await page.touchscreen.tap(box.x + 8, box.y + box.height - 2);
    } else await search.focus();
    await expect(search).toBeFocused();
    await search.pressSequentially('other');
    const result = explorer.getByRole('button', { name: 'other.txt', exact: true });
    await expect(result).toBeInViewport({ ratio: 1 });
    await expect(explorer.getByRole('button', { name: 'notes.txt', exact: true })).toHaveCount(0);
    await expect(search).toHaveValue('other');
    await expect(search).toBeFocused();
    if (docked) {
      await search.press('Escape');
      await expect(search).toBeHidden();
      await expect(disclosure).toBeFocused();
      await disclosure.press('Enter');
      await expect(search).toHaveValue('other');
      await expect(search).toBeFocused();
    }
    const clear = explorer.getByRole('button', { name: fr ? 'Effacer la recherche' : 'Clear search', exact: true });
    await page.keyboard.press('Tab');
    await expect(clear).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(search).toHaveValue('');
    await expect(clear).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('explorer-search-cleared.png'), animations: 'disabled', caret: 'hide' });
    await expect(search).toBeFocused();
    await page.keyboard.type('notes');
    await expect(search).toHaveValue('notes');
    await expect(explorer.getByRole('button', { name: 'notes.txt', exact: true })).toHaveAttribute('aria-current', 'true');
    await expect(result).toHaveCount(0);
    if (width === 390) {
      await expect(reader).toBeHidden();
      await expect(page.locator('.workspace-reader [role="tab"][aria-selected="true"]')).toHaveText('notes.txt');
      await expect(page.locator('.workspace-reader .viewer-content')).toContainText('Keep this file open.');
    } else {
      await expect(tab).toBeVisible();
      await expect(reader.locator('.viewer-content')).toContainText('Keep this file open.');
    }
    expect(api.requests.filter(r => r.method === 'GET' && r.path === '/api/files/content')).toHaveLength(1);
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, height, theme] of [
  ['fr', 320, 844, 'light'], ['en', 390, 844, 'dark'],
  ['en', 1440, 900, 'light'], ['fr', 1440, 900, 'dark'],
] as const) test.describe(`unchanged file diff ${locale} ${width}`, () => {
  const touch = width < 960;
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  for (const fails of [false, true]) test(fails ? 'reports and explicitly retries a failed diff' : 'names an empty diff without losing the source or draft', async ({ page }, testInfo) => {
    const fr = locale === 'fr';
    const api = await installMockApi(page, { sessions: [mockSession('unchanged-diff', 'Review', [
      { role: 'assistant', content: '[Read notes](notes.txt)' },
    ])], workspaceFiles: [{ path: 'notes.txt', language: 'text', content: 'Exact source.' }] });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    if (fails) await page.route('**/api/files/git/diff?*', async route => {
      await pending;
      await route.fulfill({ status: 503, json: { error: 'SYNTHETIC_DIFF_UNAVAILABLE' } });
    }, { times: 1 });
    await page.goto('/chat/unchanged-diff?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    await page.getByRole('link', { name: 'Read notes', exact: true }).click();
    const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
    const source = reader.getByRole('button', { name: 'Source', exact: true });
    await expect(reader.locator('.viewer-content')).toContainText('Exact source.');
    const diff = page.waitForRequest(request => new URL(request.url()).pathname === '/api/files/git/diff');
    const diffButton = reader.getByRole('button', { name: 'Diff', exact: true });
    await (fails ? diffButton.press('Enter') : diffButton.click());
    const params = new URL((await diff).url()).searchParams;
    expect(params.get('path')).toBe('notes.txt');
    expect(params.get('cwd')).toBe('/workspace');
    const content = reader.locator('.viewer-content');
    if (fails) {
      try {
        await expect(reader.getByRole('status')).toHaveText(fr ? 'Chargement du fichier…' : 'Loading file…');
        await expect(diffButton).toBeFocused();
        await expect(diffButton).toHaveAttribute('aria-disabled', 'true');
        await expect(content).not.toContainText('Exact source.');
      } finally { release(); }
      await expect(content.locator('.panel-error, .diff-view')).toBeVisible();
      await page.mouse.move(0, height - 1);
      await page.screenshot({ path: testInfo.outputPath('failed-diff.png'), animations: 'disabled', caret: 'hide' });
      await expect(content.getByRole('alert')).toHaveText(fr
        ? 'Impossible de charger le diff. Sélectionnez à nouveau Diff pour réessayer.'
        : 'Could not load the diff. Select Diff again to retry.');
      await expect(diffButton).toBeFocused();
      await expect(diffButton).not.toHaveAttribute('aria-disabled');
      await expect(content).not.toContainText('SYNTHETIC_DIFF_UNAVAILABLE');
      await expect(content.locator('.diff-view, .panel-empty')).toHaveCount(0);
      expect(api.requests.filter(r => r.method === 'GET' && r.path === '/api/files/git/diff')).toHaveLength(0);
      await source.press('Enter');
      await expect(content).toContainText('Exact source.');
      await diffButton.press('Enter');
    }
    await expect(content.locator('.panel-empty')).toHaveText(fr ? 'Aucune modification.' : 'No changes');
    await expect(reader.getByRole('tab', { name: 'notes.txt', selected: true, exact: true })).toBeVisible();
    await source.press('Enter');
    await expect(reader.locator('.viewer-content')).toContainText('Exact source.');
    if (touch) await backToFiles(page, fr);
    expect(api.requests.filter(r => r.method === 'GET' && r.path === '/api/files/git/diff')).toHaveLength(1);
    await expect(page).toHaveURL(address);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const [locale, width, theme] of [['en', 390, 'dark'], ['fr', 320, 'light']] as const) {
  test.describe(`Changes touch targets ${locale}/${width}`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });
    test('keeps exact diff and mention separately reachable', async ({ page }, testInfo) => {
      const fr = locale === 'fr', file = 'docs/notes.txt';
      await page.addInitScript(({ locale, theme }) => {
        localStorage.setItem('ai-harness-locale', locale);
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
      }, { locale, theme });
      const api = await installMockApi(page, { sessions: [mockSession('touch-changes', 'Touch changes')], workspaceFiles: [
        { path: file, content: 'New notes', gitStatus: 'modified', diff: '@@ -1 +1 @@\n-Old notes\n+New notes', additions: 1, deletions: 1 },
      ] });
      await page.goto('/chat/touch-changes?cwd=%2Fworkspace');
      const address = page.url();
      const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      await draft.fill('Draft — été');
      const explorerName = fr ? 'Explorateur du workspace' : 'Workspace explorer';
      await page.getByRole('button', { name: explorerName, exact: true }).tap();
      const explorer = page.getByRole('region', { name: explorerName, exact: true });
      await explorer.getByRole('button', { name: fr ? 'Modifications (1)' : 'Changes (1)', exact: true }).tap();
      const diff = explorer.locator('.change-row > button:first-child');
      const mention = explorer.getByRole('button', { name: `${fr ? 'Mentionner' : 'Mention'} ${file}`, exact: true });
      await expect(diff).toBeVisible();
      await expect(mention).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('change-targets.png'), animations: 'disabled', caret: 'hide' });
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      for (const control of [diff, mention]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      const diffBox = (await diff.boundingBox())!, mentionBox = (await mention.boundingBox())!;
      expect(diffBox.y).toBe(mentionBox.y);
      expect(diffBox.x + diffBox.width).toBeLessThanOrEqual(mentionBox.x);
      const reader = page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', exact: true });
      await diff.tap({ position: { x: diffBox.width - 3, y: diffBox.height / 2 } });
      await expect(reader.locator('.diff-view .added')).toHaveText('+New notes');
      await backToFiles(page, fr);
      await expect(draft).toHaveValue('Draft — été');
      await mention.tap({ position: { x: 3, y: mentionBox.height / 2 } });
      await expect(draft).toHaveValue('Draft — été @docs/notes.txt ');
      await expect(page.locator('.workspace-reader .diff-view .added')).toHaveText('+New notes');
      await expect(page).toHaveURL(address);
      expect(api.requests.filter(r => r.path === '/api/files/git/diff')).toHaveLength(1);
      expect(api.requests.filter(r => r.path === '/api/agent/runs' || (r.path.startsWith('/api/files') && r.method !== 'GET'))).toEqual([]);
    });
  });
}

test.describe('touch file controls', () => {
  test.use({ viewport: { width: 390, height: 600 }, hasTouch: true });
  for (const theme of ['light', 'dark']) {
    test(`visible mention and reachable upload/viewer controls: ${theme}`, async ({ page }) => {
      await page.addInitScript(theme => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({
        version: 4, theme, filesOpen: true,
      })), theme);
      await installMockApi(page, { sessions: [mockSession('touch-files', 'Touch files')], workspaceFiles: [
        { path: 'example.ts', language: 'typescript', content: 'const label = "hello"; // readable\nconst count = 42;' },
      ] });
      await page.goto('/chat/touch-files');
      await page.getByRole('button', { name: 'Workspace explorer', exact: true }).tap();
      const panel = page.getByRole('region', { name: 'Workspace explorer' });
      const reader = page.getByRole('complementary', { name: 'File reader' });
      const mention = panel.getByRole('button', { name: 'Mention example.ts', exact: true });
      await expect(mention).toHaveCSS('opacity', '1');
      for (const control of [mention, panel.getByRole('button', { name: 'Upload files', exact: true }), panel.locator('.file-name')]) {
        const bounds = await control.boundingBox();
        expect(bounds!.width).toBeGreaterThanOrEqual(44);
        expect(bounds!.height).toBeGreaterThanOrEqual(44);
      }
      await mention.tap();
      await panel.getByRole('button', { name: 'File options', exact: true }).tap();
      await panel.getByRole('button', { name: 'Close', exact: true }).tap();
      await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toHaveValue('@example.ts ');
      await page.getByRole('button', { name: 'Workspace explorer', exact: true }).tap();
      await panel.locator('.file-name').tap();
      await reader.getByRole('button', { name: 'Maximize file viewer' }).tap();
      await expect(reader.getByRole('dialog')).toBeVisible();
      for (const control of [reader.getByRole('button', { name: 'Wrap long lines' }),
        reader.getByRole('button', { name: 'Mention', exact: true }), reader.getByRole('button', { name: 'Copy', exact: true }),
        reader.getByRole('link', { name: 'Download', exact: true })]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        const bounds = await control.boundingBox();
        expect(Math.min(bounds!.width, bounds!.height)).toBeGreaterThanOrEqual(44);
      }
      await expect(reader.locator('.syntax-string')).toBeVisible();
      await expect(reader).toHaveScreenshot(`reader-touch-${theme}.png`);
      await reader.getByRole('button', { name: 'Restore file viewer' }).tap();
      await backToFiles(page, false);
      await expect(panel.getByRole('button', { name: 'Upload files', exact: true })).toBeVisible();
    });
  }
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`compact file layout preserves reader, options and upload policy: ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const longPath = `docs/${'long-segment-'.repeat(4)}/README.md`;
    const api = await installMockApi(page, { sessions: [mockSession('file-layout', 'File layout', [
      { role: 'assistant', content: `[Open long path](file:${longPath})` },
    ])], workspaceFiles: [
      ...Array.from({ length: 40 }, (_, index) => ({ path: `file-${index}.ts`, content: 'fixture' })),
      { path: '.layout-hidden.txt', content: 'fixture' },
      { path: longPath, content: '# Long path reader', language: 'markdown', gitStatus: 'modified', diff: '+current' },
    ] });
    await page.goto('/chat/file-layout');
    await page.getByRole('link', { name: 'Open long path', exact: true }).click();
    const explorer = page.getByRole('region', { name: 'Workspace explorer', exact: true });
    const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
    await expect(reader.locator('.viewer-path')).toHaveText(longPath);
    if (viewport.width > 959) {
      const resize = page.getByRole('separator', { name: 'Resize Files section', exact: true });
      const initial = (await explorer.locator('.file-tree').boundingBox())!.height;
      await resize.press('End');
      await expect.poll(async () => (await explorer.locator('.file-tree').boundingBox())!.height).toBeGreaterThan(initial);
      const navigation = await page.locator('.sidebar-nav').boundingBox();
      const tree = await explorer.boundingBox();
      const main = await page.locator('.main-content').boundingBox();
      expect(tree!.y).toBeGreaterThanOrEqual(navigation!.y + navigation!.height);
      expect(tree!.x).toBeLessThan(main!.x);
      expect((await explorer.locator('.file-tree').boundingBox())!.height).toBeGreaterThan(navigation!.height);
      expect((await reader.boundingBox())!.x).toBeGreaterThanOrEqual(main!.x + main!.width);
      expect(main!.width).toBeGreaterThanOrEqual(240);
    }
    await expect(explorer.locator('.file-name[aria-current="true"]')).toBeInViewport({ ratio: 1 });
    await expect(explorer.getByRole('button', { name: 'file-39.ts', exact: true })).toBeVisible();
    expect(await explorer.locator('.file-tree').evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
    const options = explorer.getByRole('button', { name: 'File options', exact: true });
    for (const control of [options, explorer.getByRole('button', { name: 'Refresh files', exact: true }), explorer.getByRole('button', { name: 'Upload files', exact: true })]) {
      expect(await control.evaluate(element => {
        const box = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
    }
    await expect(explorer.getByLabel('Show hidden files')).toBeHidden();
    await options.focus(); await options.press('Enter');
    await expect(explorer.getByLabel('Show hidden files')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(explorer.getByLabel('Show hidden files')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(explorer.getByRole('button', { name: '.layout-hidden.txt', exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(explorer.getByRole('button', { name: '.layout-hidden.txt', exact: true })).toHaveCount(0);
    await expect(explorer.getByRole('button', { name: 'Linked directories', exact: true })).toBeVisible();
    await test.info().attach('file-options', { body: await page.screenshot(), contentType: 'image/png' });
    await page.keyboard.press('Escape'); await expect(options).toBeFocused();
    await explorer.getByRole('button', { name: 'Upload files', exact: true }).press('Space');
    const upload = explorer.getByRole('group', { name: 'Upload files', exact: true });
    await expect(upload).toContainText('/workspace');
    await upload.getByLabel('On conflict').selectOption('rename');
    await test.info().attach('file-upload-policy', { body: await page.screenshot(), contentType: 'image/png' });
    let releaseUpload!: () => void;
    const uploadGate = new Promise<void>(resolve => { releaseUpload = resolve; });
    await page.route(/\/api\/files\/upload(?:\?|$)/, async route => { await uploadGate; await route.fallback(); });
    const posting = page.waitForRequest(request => new URL(request.url()).pathname === '/api/files/upload');
    try {
      const choosing = page.waitForEvent('filechooser');
      await upload.getByRole('button', { name: 'Choose files', exact: true }).press('Space');
      await (await choosing).setFiles({ name: 'uploaded.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') });
      await posting;
      const progress = explorer.locator('.upload-progress');
      await expect(progress.getByRole('progressbar')).toBeVisible();
      await expect(progress).toHaveCSS('flex-grow', '0');
      const cancel = progress.getByRole('button', { name: 'Cancel', exact: true });
      await expect(cancel).toBeEnabled();
      expect((await cancel.boundingBox())!.height).toBeGreaterThanOrEqual(32);
      await expect(explorer.getByRole('button', { name: 'Upload files', exact: true })).toBeDisabled();
    } finally { releaseUpload(); }
    await expect.poll(() => api.requests.find(request => request.path === '/api/files/upload')?.body)
      .toMatchObject({ cwd: '/workspace', path: '.', collision: 'rename' });
    await expect(explorer.getByRole('button', { name: 'uploaded.txt U', exact: true })).toBeVisible();
    await reader.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(reader.locator('.markdown-preview h1')).toHaveText('Long path reader');
    await reader.getByRole('button', { name: 'Maximize file viewer', exact: true }).click();
    const fullscreen = reader.getByRole('dialog', { name: 'File reader', exact: true });
    await expect(fullscreen).toBeVisible();
    await page.keyboard.press('Control+l');
    expect(await fullscreen.evaluate(element => element.contains(document.activeElement))).toBe(true);
    for (let index = 0; index < 16; index++) {
      await page.keyboard.press('Tab');
      expect(await fullscreen.evaluate(element => element.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(reader.getByRole('button', { name: 'Maximize file viewer', exact: true })).toBeFocused();
    if (viewport.width > 959) {
      const reads = api.requests.filter(request => request.path === '/api/files/content').length;
      await page.keyboard.press('Control+Shift+s');
      await expect(page.locator('.sidebar')).toHaveCount(0);
      expect((await explorer.boundingBox())!.x).toBe((await reader.boundingBox())!.x);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.locator('.sidebar')).toHaveAttribute('aria-hidden', 'true');
      await expect(reader.locator('.viewer-path')).toHaveText(longPath);
      await page.setViewportSize(viewport);
      await expect(page.locator('.sidebar')).toHaveCount(0);
      await page.keyboard.press('Control+Shift+s');
      await expect(page.locator('.sidebar').getByRole('region', { name: 'Workspace explorer' })).toBeVisible();
      await expect(reader.locator('.markdown-preview h1')).toHaveText('Long path reader');
      await expect(explorer.locator('.file-name[aria-current="true"]')).toBeInViewport({ ratio: 1 });
      expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(reads);
    }
    await options.click();
    await explorer.getByRole('button', { name: 'Open terminal from file explorer', exact: true }).click();
    await expect(page.locator('.terminal-panel')).toBeVisible();
    if (viewport.width > 959) await expect(reader.locator('.viewer-path')).toHaveText(longPath);
    else await expect(explorer).toHaveCount(0); // Existing narrow-screen terminal handoff must stay unobscured.
    const loadedReads = api.requests.filter(request => request.path === '/api/files/content').length;
    await page.getByRole('button', { name: 'Hide terminal', exact: true }).click();
    await expect(reader.getByRole('tab', { name: longPath, exact: true, selected: true })).toBeVisible();
    await expect(reader.locator('.viewer-path')).toHaveText(longPath);
    expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(loadedReads);
    await reader.getByRole('button', { name: 'Diff', exact: true }).click();
    await expect(reader.locator('.diff-view')).toContainText('+current');
    await reader.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(reader.locator('.source-view')).toContainText('# Long path reader');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  });
}

test('contrast sampling reselects an element replaced during style measurement', async ({ page }) => {
  await page.setContent('<main style="background: white"><button id="contrast-sample" style="color: black; background: white">Readable</button></main>');
  await page.evaluate(() => {
    const computedStyle = window.getComputedStyle.bind(window);
    let replaced = false;
    window.getComputedStyle = (element, pseudo) => {
      if (!replaced && element.id === 'contrast-sample') {
        replaced = true;
        element.replaceWith(element.cloneNode(true));
      }
      return computedStyle(element, pseudo);
    };
  });
  await expectReaderContrast(page.locator('#contrast-sample'));
});

test('contrast sampling composites foreground, surface tint and ancestor opacity', async ({ page }) => {
  await page.setContent(`<main style="background:white">
    <div style="background:rgb(0 0 0 / 20%)"><span id="tint" style="color:rgb(0 0 0 / 50%)">Tint</span></div>
    <div style="opacity:.5"><span id="group" style="color:black;background:white">Group</span></div>
  </main>`);
  const [tint, group] = await page.locator('#tint, #group').evaluateAll(measureContrast, 'color');
  expect(tint?.ratio).toBeCloseTo(3.57, 1);
  expect(group?.ratio).toBeCloseTo(3.98, 1);
});

for (const sample of ['missing', 'low-contrast'] as const) {
  test(`contrast sampling still rejects ${sample} targets`, async ({ page }) => {
    await page.setContent('<main style="background: white"><button id="contrast-sample" style="color: white; background: white">Unreadable</button></main>');
    await expect(expectReaderContrast(page.locator(sample === 'missing' ? '#missing' : '#contrast-sample'))).rejects.toThrow();
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`high contrast reader keeps Diff and editor cues: ${scheme}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const path = 'review.ts';
    const api = await installMockApi(page, { holdAgentRun: true, sessions: [mockSession('contrast-reader', 'Review', [
      { role: 'assistant', content: '[Target line](file:review.ts#L2)' },
    ])], workspaceFiles: [{ path, language: 'typescript', gitStatus: 'modified',
      content: '// Retained review\nconst note = "new";\n', diff: '@@ -1,2 +1,2 @@\n // Retained review\n-const note = "old";\n+const note = "new";',
      additions: 1, deletions: 1, edit: { base: 'contrast-fixture' },
    }] });
    await page.route('**/api/files/content?*', route => route.request().method() === 'PUT'
      ? route.fulfill({ status: 409, json: { code: 'FILE_EDIT_CONFLICT' } }) : route.fallback());
    await page.addInitScript(scheme => {
      localStorage.setItem('ai-harness-locale', 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: true, theme: `reference-contrast-${scheme}` }));
    }, scheme);
    await page.goto('/chat/contrast-reader?cwd=%2Fworkspace');
    await expect(page.locator('html')).toHaveAttribute('data-theme', `reference-contrast-${scheme}`);
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('Hold this synthetic run');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('log')).toHaveAttribute('aria-busy', 'true');
    await composer.fill('Unsent chat — exact');
    await page.getByRole('link', { name: 'Target line', exact: true }).click();
    const reader = page.getByRole('complementary', { name: 'File reader' });
    const changes = page.getByRole('button', { name: /^Changes \(/ });
    await changes.click();
    const changed = page.locator('.change-row').filter({ hasText: path });
    await expect(changed.locator('.git-badge')).toHaveText('M');
    await expectReaderContrast(changed.locator('.git-badge, small i, small em'), 'color', 7);
    const target = reader.locator('.target-line');
    await expect(target).toContainText('const note');
    await expectReaderContrast(target.locator('i, .syntax-string, .syntax-keyword'), 'color', 7);
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(target).toHaveCSS('outline-style', 'solid');
    await expectReaderContrast(target, 'outlineColor', 3);
    await page.emulateMedia({ forcedColors: 'none' });
    const diff = reader.getByRole('button', { name: 'Diff', exact: true });
    await diff.press('Enter');
    const added = reader.locator('.diff-view .added'), removed = reader.locator('.diff-view .removed');
    await expect(added).toHaveText('+const note = "new";');
    await expect(removed).toHaveText('-const note = "old";');
    await expectReaderContrast(reader.locator('.diff-view span'), 'color', 7);
    await expectReaderContrast(diff, 'boxShadow', 3);
    await page.screenshot({ path: testInfo.outputPath('contrast-diff.png'), animations: 'disabled', caret: 'hide' });
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(diff).toHaveCSS('border-bottom-width', '2px');
    await expect(added).toHaveText('+const note = "new";');
    await expect(removed).toHaveText('-const note = "old";');
    await expectReaderContrast(reader.locator('.diff-view span'));
    await reader.getByRole('button', { name: 'Source', exact: true }).press('Enter');
    await reader.getByRole('button', { name: 'Edit', exact: true }).press('Enter');
    const editor = reader.getByRole('textbox', { name: `File text: ${path}` });
    await expect(editor).toBeFocused();
    await editor.fill('Keep this file draft — exact');
    await expectReaderContrast(editor);
    await expect(editor).toHaveCSS('outline-style', 'solid');
    await expectReaderContrast(editor, 'outlineColor', 3);
    await reader.getByRole('button', { name: 'Save', exact: true }).press('Enter');
    const conflict = reader.getByRole('alert');
    await expect(conflict).toContainText('The file changed on disk.');
    await expectReaderContrast(conflict);
    await expect(reader.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await expect(reader.getByRole('button', { name: 'Copy draft' })).toBeEnabled();
    await page.emulateMedia({ forcedColors: 'none' });
    await expectReaderContrast(conflict, 'color', 7);
    await expectReaderContrast(editor, 'color', 7);
    await expectReaderContrast(editor, 'borderTopColor', 3);
    await expect(editor).toHaveValue('Keep this file draft — exact');
    await expect(composer).toHaveValue('Unsent chat — exact');
    await expect(page.getByRole('log')).toHaveAttribute('aria-busy', 'true');
    // Opening Source and explicitly selecting Diff each admits one read; changing rendering preferences admits none.
    expect(api.requests.filter(request => request.path === '/api/files/content' && request.method === 'GET')).toHaveLength(2);
    expect(api.requests.filter(request => request.path === '/api/agent/runs' && request.method === 'POST')).toHaveLength(1);
    expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
    await page.screenshot({ path: testInfo.outputPath('contrast-editor-conflict.png'), animations: 'disabled', caret: 'hide' });
  });
}

for (const theme of ['light', 'dark', 'mist', 'rose', 'pine', 'system-light', 'system-dark']) {
  test(`reader semantic colors and text contrast: ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme.endsWith('dark') ? 'dark' : 'light' });
    await page.addInitScript(theme => {
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({
        version: 4, theme: theme.startsWith('system-') ? 'system' : theme, filesOpen: true,
      }));
      // Compare palette snapshots at a fixed width, independently of the default split.
      localStorage.setItem('ai-harness-reader-width', '520');
    }, theme);
    await installMockApi(page, { sessions: [mockSession('reader-colors', 'Reader colors', [
      { role: 'assistant', content: '[Selected source](file:example.ts#L1)' },
    ])], workspaceFiles: [
      { path: 'example.ts', language: 'typescript', gitStatus: 'untracked', content: 'const label = "hello"; // readable comment\nconst count = 42;',
        diff: '@@ -1 +1 @@\n-old\n+new' },
      { path: 'README.md', language: 'markdown', gitStatus: 'modified', content: '---\ntitle: Reader\n---\n# Reader' },
    ] });
    await page.goto('/chat/reader-colors');
    const panel = page.getByRole('complementary', { name: 'Main navigation', exact: true })
      .getByRole('region', { name: 'Workspace explorer' });
    const reader = page.getByRole('complementary', { name: 'File reader' });
    await panel.locator('.file-name').filter({ hasText: 'example.ts' }).click();
    await expect(reader.locator('.syntax-string')).toBeVisible();
    for (const selector of ['.syntax-string', '.syntax-number', '.syntax-keyword', '.syntax-comment', '.source-view i', '.viewer-meta', '.viewer-path']) {
      await expectReaderContrast(reader.locator(selector));
    }
    await expectReaderContrast(panel.locator('.git-badge'));
    await page.getByRole('link', { name: 'Selected source' }).click();
    await expect(reader.locator('.target-line .syntax-string')).toBeVisible();
    await expectReaderContrast(reader.locator('.target-line .syntax-string, .target-line .syntax-keyword, .target-line .syntax-comment'));
    const search = panel.locator('input[type=search]');
    const disclosure = panel.locator('button[aria-controls$="-search"]');
    if (await disclosure.isVisible()) await disclosure.press('Enter');
    await search.focus();
    await expect(search).toBeFocused();
    await expectReaderContrast(search, 'borderTopColor', 3);
    await expectReaderContrast(search, 'outlineColor', 3);
    for (const path of ['example.ts', 'README.md']) {
      const name = panel.locator('.file-name').filter({ hasText: path });
      const mention = panel.getByRole('button', { name: `Mention ${path}`, exact: true });
      await name.hover();
      await expect(mention).toHaveCSS('opacity', '1');
      await expectReaderContrast(name);
      await expectReaderContrast(mention);
    }
    await page.mouse.move(0, 0);
    const selectedRow = panel.locator('.file-name[aria-current="true"]');
    await expectReaderContrast(selectedRow);
    await expectReaderContrast(selectedRow, 'boxShadow', 3);
    const token = await page.locator('html').evaluate(element => getComputedStyle(element).getPropertyValue('--surface-panel').trim());
    expect(token).not.toBe('');
    expect(await reader.locator('.file-viewer').evaluate((element, token) => {
      const probe = document.createElement('span'); probe.style.color = token; element.append(probe);
      const expected = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(element).backgroundColor === expected;
    }, token)).toBe(true);
    await expect(reader).toHaveScreenshot(`reader-source-${theme}.png`);
    await reader.locator('.file-viewer nav').getByRole('button', { name: 'Diff', exact: true }).click();
    await expect(reader.locator('.diff-view .added')).toBeVisible();
    await expectReaderContrast(reader.locator('.diff-view .added, .diff-view .removed, .diff-view .hunk'));
    await panel.locator('.file-name').filter({ hasText: 'README.md' }).click();
    await reader.locator('.file-viewer nav').getByRole('button', { name: 'Preview', exact: true }).click();
    await expectReaderContrast(reader.locator('.frontmatter-card summary'));
    await expectReaderContrast(panel.locator('.git-badge'));
    await expect(reader.locator('.markdown-preview h1')).toHaveText('Reader');
    await expect(reader).toHaveScreenshot(`reader-colors-${theme}.png`);
  });
}
