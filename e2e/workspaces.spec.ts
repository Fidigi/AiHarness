import { expect, test } from './fixtures/test-budget';
import { installMockApi } from './fixtures/mock-api';
import { closeSettings, selectPluginPackage, selectSettingsCategory } from './fixtures/settings-navigation';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`Checkout touch row ${locale} ${width} ${theme}`, () => {
  const touch = width < 400, fr = locale === 'fr';
  test.use({ viewport: { width, height: 844 }, isMobile: touch, hasTouch: touch, colorScheme: theme });
  test('keeps selection separate from opening the create form', async ({ page }, testInfo) => {
    const api = await installMockApi(page, { worktrees: [
      { path: '/workspace', main: true, branch: 'main', bare: false, detached: false },
      { path: '/review', main: false, branch: 'review/docs', bare: false, detached: false },
    ] });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/?cwd=%2Fworkspace');
    if (touch) await page.getByRole('button', { name: fr ? 'Afficher ou masquer la navigation' : 'Toggle navigation', exact: true }).tap();
    const picker = page.getByRole('combobox', { name: fr ? 'Worktree Git' : 'Git worktree', exact: true });
    const create = page.getByRole('button', { name: fr ? 'Créer un worktree' : 'Create a worktree', exact: true });
    if (!touch) await page.getByRole('button', { name: fr ? 'Navigation par onglets' : 'Tabbed navigation', exact: true }).press('Enter');
    await expect(picker).toBeHidden();
    const files = page.getByRole('button', { name: fr ? 'Navigation des fichiers' : 'Files navigation', exact: true });
    if (touch) await files.tap(); else await files.press('Enter');
    await expect(page.locator('#sidebar-files').getByRole('combobox', { name: fr ? 'Worktree Git' : 'Git worktree', exact: true })).toBeVisible();
    await expect(picker.locator('option')).toHaveText(fr ? ['main · Principal', 'review/docs · Lié'] : ['main · Main checkout', 'review/docs · Linked']);
    await expect(picker).toHaveValue('/workspace');
    await page.screenshot({ path: testInfo.outputPath('checkout.png'), animations: 'disabled', caret: 'hide' });
    for (const control of [picker, create]) await expect(control).toBeInViewport({ ratio: 1 });
    const selectBox = (await picker.boundingBox())!, createBox = (await create.boundingBox())!;
    expect(selectBox.x + selectBox.width).toBeLessThanOrEqual(createBox.x);
    expect(selectBox.y).toBe(createBox.y);
    if (touch) for (const box of [selectBox, createBox]) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    if (touch) await create.tap(); else await create.press('Enter');
    await expect(page.locator('.worktree-form')).toBeVisible();
    await expect(create).toHaveAttribute('aria-expanded', 'true');
    await expect(picker).toHaveValue('/workspace');
    await create.press('Enter');
    await expect(create).toBeFocused();
    await expect(page.locator('.worktree-form')).toHaveCount(0);
    expect(api.requests.filter(request => request.path === '/api/workspaces/worktrees' && request.method !== 'GET')).toEqual([]);
    await expect(page).toHaveURL(/\?cwd=%2Fworkspace$/);
  });
});

test.describe('Workspaces et worktrees', () => {
  test('parcourt, annule et restaure un workspace partageable sans créer de session', async ({ page }) => {
    const api = await installMockApi(page, {
      fileManagerAvailable: true,
      workspaceBrowse: {
        '/workspace/project': {
          cwd: '/workspace/project',
          parent: '/workspace',
          entries: [{ name: 'src', path: '/workspace/project/src', isDirectory: true, isSymbolicLink: false }],
          truncated: true,
        },
      },
    });
    await page.goto('/');
    await expect(page.locator('.workspace-button small')).not.toBeEmpty();

    await page.locator('.workspace-button').click();
    const picker = page.locator('.directory-picker');
    await expect(picker).toBeVisible();
    await expect(picker).toHaveAttribute('aria-labelledby', 'workspace-picker-title');
    const path = picker.getByLabel('Workspace path');
    await expect(path).toBeFocused();

    await path.fill('~/project');
    await picker.getByRole('button', { name: 'Browse' }).click();
    await expect(path).toHaveValue('/workspace/project');
    await expect(picker.getByRole('button', { name: 'src', exact: true })).toBeVisible();
    await expect(picker.getByText('Only the first 500 entries are shown. Enter a path to continue.')).toBeVisible();

    await picker.getByRole('button', { name: 'New folder' }).click();
    const createDialog = page.getByRole('dialog', { name: 'Create a folder' });
    await expect(createDialog.getByLabel('Folder name')).toBeFocused();
    await createDialog.getByLabel('Folder name').fill('created-here');
    await createDialog.getByRole('button', { name: 'Create folder' }).click();
    await expect(createDialog).toBeHidden();
    await expect(path).toHaveValue('/workspace/project/created-here');
    expect(api.requests.find(request => request.method === 'POST' && request.path === '/api/workspaces/browse')?.body)
      .toEqual({ parent: '/workspace/project', name: 'created-here' });

    await picker.getByRole('button', { name: 'Parent directory' }).click();
    await expect(path).toHaveValue('/workspace/project');
    await picker.getByRole('button', { name: 'Parent directory' }).click();
    await expect(path).toHaveValue('/workspace');

    await path.fill('/workspace/project');
    await picker.getByRole('button', { name: 'Browse' }).click();
    await picker.getByRole('button', { name: 'Use this workspace' }).click();
    await expect(page).toHaveURL(/\?cwd=%2Fworkspace%2Fproject$/);
    await expect(page.locator('.workspace-button')).toContainText('project');
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/sessions')).toBe(false);

    const manager = page.getByRole('button', { name: 'Open workspace in file manager' });
    const actions = page.getByRole('button', { name: 'Workspace actions', exact: true });
    await expect(manager).toBeHidden(); await actions.press('Enter');
    await expect(manager).toBeVisible(); await page.keyboard.press('Escape');
    await expect(actions).toBeFocused(); await expect(manager).toBeHidden();
    expect(api.requests.some(r => r.method === 'POST' && r.path === '/api/workspaces/file-manager')).toBe(false);
    await actions.click(); await manager.click();
    expect(api.requests.find(request => request.method === 'POST' && request.path === '/api/workspaces/file-manager')?.body)
      .toEqual({ cwd: '/workspace/project' });

    await page.locator('.workspace-button').click();
    await expect(page.getByLabel('Recent workspaces')).toContainText('/workspace/project');
    await expect(page.getByLabel('Recent workspaces')).toContainText('/workspace');
    await picker.getByRole('button', { name: 'Cancel' }).click();
    await expect(picker).toBeHidden();
    await expect(page).toHaveURL(/\?cwd=%2Fworkspace%2Fproject$/);
  });

  test('isole les brouillons et le modèle actif entre workspaces puis les restaure', async ({ page }) => {
    await installMockApi(page, {
      workspaceBrowse: {
        '/workspace': { cwd: '/workspace', entries: [{ name: 'project', path: '/workspace/project', isDirectory: true, isSymbolicLink: false }] },
        '/workspace/project': { cwd: '/workspace/project', parent: '/workspace', entries: [{ name: 'project-marker', path: '/workspace/project/project-marker', isDirectory: true, isSymbolicLink: false }] },
      },
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'New chat' }).click();
    await page.getByPlaceholder(/Type your message/).fill('Draft from the root workspace');
    await page.getByLabel('Select the model').fill('root-workspace-model');

    const chooseWorkspace = async (cwd: string) => {
      await page.locator('.workspace-button').click();
      const picker = page.locator('.directory-picker');
      if (cwd.endsWith('/project')) {
        await expect(picker.getByRole('button', { name: 'project', exact: true })).toBeVisible();
        await picker.getByRole('button', { name: 'project', exact: true }).click();
        await expect(picker.getByRole('button', { name: 'project-marker', exact: true })).toBeVisible();
      } else {
        await expect(picker.getByRole('button', { name: 'project-marker', exact: true })).toBeVisible();
        await picker.getByRole('button', { name: 'Parent directory' }).click();
        await expect(picker.getByRole('button', { name: 'project', exact: true })).toBeVisible();
      }
      await expect(picker.getByLabel('Workspace path')).toHaveValue(cwd);
      await picker.getByRole('button', { name: 'Use this workspace' }).click();
    };
    await chooseWorkspace('/workspace/project');
    await expect(page).toHaveURL(/cwd=%2Fworkspace%2Fproject/);
    await expect(page.getByText('Draft from the root workspace')).toHaveCount(0);

    await page.getByRole('button', { name: 'New chat' }).click();
    await expect(page.getByLabel('Select the model')).toHaveValue('');
    await expect(page.getByLabel('Select the model')).toHaveAttribute('placeholder', /mock-model/);
    await page.getByPlaceholder(/Type your message/).fill('Draft from the project workspace');
    await page.getByLabel('Select the model').fill('project-workspace-model');

    await chooseWorkspace('/workspace');
    await expect(page).toHaveURL(/cwd=%2Fworkspace/);
    await expect(page.getByPlaceholder(/Type your message/)).toHaveValue('Draft from the root workspace');
    await expect(page.getByLabel('Select the model')).toHaveValue('root-workspace-model');

    await chooseWorkspace('/workspace/project');
    await expect(page.getByPlaceholder(/Type your message/)).toHaveValue('Draft from the project workspace');
    await expect(page.getByLabel('Select the model')).toHaveValue('project-workspace-model');
  });

  test('recharge le catalogue de plugins par workspace sans conserver les packages projet précédents', async ({ page }) => {
    const api = await installMockApi(page, {
      workspaceBrowse: {
        '/workspace': { cwd: '/workspace', entries: [{ name: 'project', path: '/workspace/project', isDirectory: true, isSymbolicLink: false }] },
        '/workspace/project': { cwd: '/workspace/project', parent: '/workspace', entries: [] },
      },
    });
    await page.goto('/settings#plugins');
    const plugins = page.locator('#plugins');
    await expect(plugins.locator('.plugin-card').filter({ hasText: 'workspace-kit' })).toBeVisible();
    await selectPluginPackage(page, 'global', '@aiharness/review-kit');
    await expect(plugins.locator('.plugin-card').filter({ hasText: '@aiharness/review-kit' })).toBeVisible();
    await selectPluginPackage(page, 'project', 'workspace-kit');
    await closeSettings(page);

    await page.locator('.workspace-button').click();
    const picker = page.locator('.directory-picker');
    await picker.getByRole('button', { name: 'project', exact: true }).click();
    await picker.getByRole('button', { name: 'Use this workspace' }).click();
    await expect(page).toHaveURL(/cwd=%2Fworkspace%2Fproject/);
    await page.getByRole('button', { name: /Settings/ }).click();
    await expect(plugins.locator('.plugin-card').filter({ hasText: 'workspace-kit' })).toHaveCount(0);
    await selectSettingsCategory(page, 'plugins');
    await expect(plugins.locator('.plugin-card').filter({ hasText: '@aiharness/review-kit' })).toBeVisible();
    await expect(plugins.locator('fieldset[data-scope="standalone"]')).not.toContainText('workspace-banner');
    await selectPluginPackage(page, 'global', '@aiharness/review-kit');
    await closeSettings(page);

    await page.locator('.workspace-button').click();
    await picker.getByRole('button', { name: 'Parent directory' }).click();
    await picker.getByRole('button', { name: 'Use this workspace' }).click();
    await page.getByRole('button', { name: /Settings/ }).click();
    await expect(plugins.locator('.plugin-card').filter({ hasText: 'workspace-kit' })).toBeVisible();
    await expect(plugins.getByRole('navigation').getByRole('button', { name: 'workspace-kit', exact: true }))
      .toHaveAttribute('aria-current', 'true');
    expect(api.requests.filter(request => request.method !== 'GET' && request.path.startsWith('/api/plugins'))).toEqual([]);
  });

  test('manual worktree destination and newer navigation survive prior pending requests', async ({ page }) => {
    const api = await installMockApi(page);
    const read = Promise.withResolvers<void>(), finishRead = Promise.withResolvers<void>();
    const write = Promise.withResolvers<void>(), finishWrite = Promise.withResolvers<void>();
    await page.route('**/api/workspaces/browse?*', async route => {
      if (new URL(route.request().url()).searchParams.get('parent') !== '1') return route.fallback();
      read.resolve(); await finishRead.promise;
      await route.fulfill({ json: { cwd: '/', entries: [{ path: '/workspace', name: 'workspace', isDirectory: true, isSymbolicLink: false }], truncated: false } });
    });
    await page.route('**/api/workspaces/worktrees', async route => {
      if (route.request().method() === 'POST') { write.resolve(); await finishWrite.promise; }
      await route.fallback();
    });
    await page.goto('/');
    const toggle = page.getByRole('button', { name: 'Create a worktree' }); await toggle.click();
    const destination = page.getByPlaceholder('Destination path');
    await page.getByPlaceholder('Branch name').fill('review/manual');
    try {
      await page.getByRole('button', { name: 'Suggest a destination' }).click(); await read.promise;
      await destination.fill('/chosen-location');
    } finally { finishRead.resolve(); }
    await expect(destination).toHaveValue('/chosen-location');
    const address = page.url();
    const admitted = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/workspaces/worktrees');
    try {
      await page.getByRole('button', { name: 'Create worktree', exact: true }).click(); await write.promise;
      await toggle.click(); await expect(page.locator('.worktree-form')).toHaveCount(0);
    } finally { finishWrite.resolve(); }
    expect((await admitted).status()).toBe(201);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(api.worktrees.some(tree => tree.path === '/chosen-location')).toBe(true); // No rollback claim.
    await expect(page).toHaveURL(address); await expect(page.locator('.workspace-button')).toContainText('workspace');
  });

  test('closing a worktree form retires a delayed force prompt without a second deletion request', async ({ page }) => {
    const api = await installMockApi(page, { worktrees: [
      { path: '/workspace', branch: 'main', main: true, bare: false, detached: false },
      { path: '/linked', branch: 'review', main: false, bare: false, detached: false },
      { path: '/detached', main: false, bare: false, detached: true },
      { path: '/missing', branch: 'old', main: false, bare: false, detached: false, prunable: 'Not found' },
    ], worktreeForceRequired: ['/linked'] });
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    await page.route('**/api/workspaces/worktrees', async route => {
      if (route.request().method() === 'DELETE' && !route.request().postDataJSON().force) { entered.resolve(); await release.promise; }
      await route.fallback();
    });
    const prompts: string[] = [];
    page.on('dialog', async dialog => { prompts.push(dialog.message()); await dialog.accept(); });
    await page.goto('/');
    const picker = page.getByRole('combobox', { name: 'Git worktree', exact: true });
    await expect(picker).toHaveValue('/workspace');
    await expect(picker.locator('option')).toHaveText(['main · Main checkout', 'review · Linked', 'Detached HEAD · Linked', 'old · Linked · Unavailable']);
    const toggle = page.getByRole('button', { name: 'Create a worktree' }); await toggle.click();
    const refused = page.waitForResponse(r => r.request().method() === 'DELETE' && r.status() === 409);
    try {
      await page.getByRole('button', { name: 'Delete: review' }).click(); await entered.promise;
      await toggle.click(); await expect(page.locator('.worktree-form')).toHaveCount(0);
    } finally { release.resolve(); }
    await (await refused).finished();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(prompts).toEqual([expect.stringContaining('Remove worktree')]);
    expect(api.requests.filter(r => r.method === 'DELETE' && r.path === '/api/workspaces/worktrees')).toHaveLength(1);
    expect(api.worktrees.some(tree => tree.path === '/linked')).toBe(true);
  });

  test('bascule, crée et retire des worktrees avec confirmation', async ({ page }) => {
    const api = await installMockApi(page, {
      worktrees: [
        { path: '/workspace', branch: 'main', main: true, bare: false, detached: false },
        { path: '/workspace-existing', branch: 'feature/existing', bare: false, detached: false },
        { path: '/workspace-locked', branch: 'feature/locked', locked: '', bare: false, detached: false },
      ],
      worktreeForceRequired: ['/workspace-existing'],
    });
    await page.goto('/');

    const worktree = page.getByRole('combobox', { name: 'Git worktree' });
    await expect(worktree.locator('option')).toHaveCount(3);
    await expect(worktree.locator('option[value="/workspace-locked"]')).toHaveText('feature/locked · Locked');
    await page.getByRole('button', { name: 'New chat' }).click();
    const composer = page.getByPlaceholder(/Type your message/);
    const intro = page.locator('.draft-intro');
    const introHeading = intro.getByRole('heading', { name: 'AiHarness', exact: true });
    await expect(introHeading).toBeVisible();
    await expect(intro).toContainText('main');
    await composer.fill('Draft for the linked checkout');
    await page.locator('input[type=file][accept="image/*"]').setInputFiles({
      name: 'checkout.svg', mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>'),
    });
    const preview = page.getByRole('img', { name: 'checkout.svg' });
    await expect(preview).toBeVisible();
    const image = await preview.getAttribute('src');
    const projectControl = intro.getByRole('button', { name: /^Choose a workspace:/ });
    const checkoutControl = intro.getByRole('button', { name: /^Choose checkout for this draft:/ });
    const directories = page.getByRole('dialog', { name: 'Choose a workspace', exact: true });
    await expect(projectControl).toBeVisible();
    await projectControl.press('Enter');
    await expect(directories.getByRole('combobox', { name: 'Workspace path' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(directories).toBeHidden(); await expect(projectControl).toBeFocused();
    await composer.press('Control+Shift+S'); await expect(worktree).toHaveCount(0);
    await checkoutControl.click();
    await expect(worktree).toBeFocused();
    await worktree.selectOption('/workspace-existing');
    await expect(page).toHaveURL(/\?cwd=%2Fworkspace-existing$/);
    await expect(intro).toContainText('feature/existing');
    await expect(composer).toHaveValue('Draft for the linked checkout');
    await expect(preview).toHaveAttribute('src', image!);
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/sessions')).toBe(false);

    const createTree = page.getByRole('button', { name: 'Create a worktree', exact: true });
    await createTree.press('Enter');
    const form = page.locator('.worktree-form');
    await expect(form.getByRole('heading', { name: 'Create a worktree' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden(); await expect(createTree).toBeFocused();
    await createTree.click();
    await expect(form.locator('button.danger')).toHaveCount(0);
    await page.getByPlaceholder('Destination path').fill('/workspace-new');
    await page.getByPlaceholder('Branch name').fill('feature/new');
    await page.getByRole('button', { name: 'Create worktree' }).click();
    await expect(page).toHaveURL(/\?cwd=%2Fworkspace-new$/);
    await expect(composer).toHaveValue('Draft for the linked checkout');
    await expect(preview).toHaveAttribute('src', image!);
    expect(api.requests.some(r => r.method === 'POST' && ['/api/sessions', '/api/agent/runs'].includes(r.path))).toBe(false);
    expect(api.requests.find(request => request.method === 'POST' && request.path === '/api/workspaces/worktrees')?.body)
      .toMatchObject({ cwd: '/workspace-existing', path: '/workspace-new', branch: 'feature/new', createBranch: true });

    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(introHeading).toBeHidden();
    await expect(composer).toHaveValue('Draft for the linked checkout');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(introHeading).toBeVisible();
    await expect(intro).toContainText('feature/new');
    const files = page.locator('.mobile-files');
    if (await files.getAttribute('aria-expanded') === 'true') await files.click();
    await expect(files).toHaveAttribute('aria-expanded', 'false');
    await projectControl.press('Enter');
    await expect(directories).toBeVisible();
    const sheet = (await directories.boundingBox())!;
    expect([sheet.x, sheet.width, sheet.y + sheet.height]).toEqual([0, 390, 844]);
    await directories.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(directories).toBeHidden(); await expect(projectControl).toBeFocused();
    await checkoutControl.press('Enter');
    await expect(worktree).toBeFocused(); await page.keyboard.press('Escape');
    await expect(checkoutControl).toBeFocused();
    await page.setViewportSize({ width: 390, height: 515 });
    await expect(introHeading).toBeHidden();
    const more = page.getByRole('button', { name: 'More controls', exact: true });
    await more.click();
    await page.getByRole('button', { name: 'Git worktree', exact: true }).press('Enter');
    await expect(worktree).toBeFocused(); await page.keyboard.press('Escape');
    await expect(more).toBeFocused(); await expect(composer).toHaveValue('Draft for the linked checkout');
    await page.setViewportSize(desktop);
    await expect(files).toHaveAttribute('aria-expanded', 'false');
    await files.click();
    await page.getByRole('button', { name: 'Create a worktree' }).click();
    const confirmations: string[] = [];
    let force = false;
    page.on('dialog', async dialog => {
      confirmations.push(dialog.message());
      if (!force && dialog.message().includes('Force removal')) await dialog.dismiss(); else await dialog.accept();
    });
    const remove = page.getByRole('button', { name: /feature\/existing/ });
    await remove.click(); await expect.poll(() => confirmations.length).toBe(2);
    expect(api.requests.filter(r => r.method === 'DELETE' && r.path === '/api/workspaces/worktrees')).toHaveLength(1);
    expect(api.worktrees.some(tree => tree.path === '/workspace-existing')).toBe(true);
    force = true; await remove.click();
    await expect.poll(() => api.worktrees.some(item => item.path === '/workspace-existing')).toBe(false);
    const removals = api.requests.filter(request => request.method === 'DELETE' && request.path === '/api/workspaces/worktrees');
    expect(removals).toHaveLength(3);
    expect(removals[1]?.body).toEqual(removals[0]?.body);
    expect(removals[0]?.body).toMatchObject({
      cwd: '/workspace-new', path: '/workspace-existing', confirm: true, force: false,
    });
    expect(removals[2]?.body).toMatchObject({
      cwd: '/workspace-new', path: '/workspace-existing', confirm: true, force: true,
    });
    expect(confirmations).toEqual([
      expect.stringContaining('Remove worktree'), expect.stringContaining('Force removal'),
      expect.stringContaining('Remove worktree'),
      expect.stringContaining('Force removal'),
    ]);
  });
});
