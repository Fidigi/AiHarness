import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures/test-budget.js';
import { installMockApi } from './fixtures/mock-api.js';
import { mcpStateInventory } from './fixtures/mcp.js';
import { selectMcpServer, switchMcpWorkspace } from './fixtures/mcp-navigation.js';
import { expectContrast, expectThemeRoles } from './fixtures/contrast';

const key = 'ai-harness-mcp-selection-v1';
const scopeLabels = { global: 'Global configuration', project: 'Project configuration' };
const button = (page: Page, scope: keyof typeof scopeLabels, name: string) => page.locator('#mcp')
  .getByRole('button', { name: `Show details for ${scopeLabels[scope]} / ${name}`, exact: true });
const detail = (page: Page, scope: keyof typeof scopeLabels, name: string) => page.locator('#mcp')
  .getByRole('region', { name: `Server details: ${scopeLabels[scope]} / ${name}`, exact: true });

for (const locale of ['en', 'fr'] as const) test.describe(`compact MCP actions ${locale}`, () => {
  const fr = locale === 'fr';
  test.use({ viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true });
  test('keeps Remove consent and focus bound to the selected scope', async ({ page }, testInfo) => {
    await page.addInitScript(locale => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme: locale === 'fr' ? 'dark' : 'light' }));
    }, locale);
    const api = await installMockApi(page, { mcpConfig: mcpStateInventory() });
    await page.goto('/settings#mcp');
    await selectMcpServer(page, 'project', 'shared');
    const identity = `${fr ? 'Configuration du projet' : 'Project configuration'} / shared`;
    const section = page.locator('#mcp');
    const tray = section.getByRole('group', { name: identity, exact: true });
    const more = tray.getByRole('button', { name: fr ? `Plus d’actions pour ${identity}` : `More actions for ${identity}`, exact: true });
    const remove = tray.getByRole('button', { name: fr ? 'Supprimer shared' : 'Remove shared', exact: true });
    const url = page.url();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(tray.getByRole('button', { name: fr ? 'Modifier shared' : 'Edit shared', exact: true })).toBeVisible();
    await expect(remove).toHaveCount(0);
    await more.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await remove.press('Enter');
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation.locator('code')).toHaveText('shared');
    await expect(confirmation).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(confirmation.getByRole('button', { name: fr ? 'Annuler' : 'Cancel', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirmation).toHaveCount(0);
    await expect(remove).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(page).toHaveURL(url);
    await page.screenshot({ path: testInfo.outputPath('compact-mcp-actions.png'), animations: 'disabled', caret: 'hide' });
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await expect(remove).toHaveCount(0);
    await more.press('Enter');
    await selectMcpServer(page, 'global', 'shared');
    await selectMcpServer(page, 'project', 'shared');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(api.requests.filter(request => request.method !== 'GET' && request.path.startsWith('/api/mcp/') &&
      request.path !== '/api/mcp/oauth/status')).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test('MCP keeps one selected server detail across reload and restores the Settings section', async ({ page }) => {
  const api = await installMockApi(page, { mcpConfig: mcpStateInventory() });
  await page.goto('/settings#mcp');
  const section = page.locator('#mcp');
  await expect(button(page, 'global', 'local-tools')).toBeVisible();
  await button(page, 'global', 'local-tools').click();
  const selected = detail(page, 'global', 'local-tools');
  await expect(selected).toBeVisible();
  await expect(selected).toContainText('env.CACHE_DIR reads host variables: CACHE_DIR');
  await expect(detail(page, 'global', 'remote-docs')).toHaveCount(0);
  await page.reload();
  await expect(selected).toBeVisible();
  await expect(button(page, 'global', 'local-tools')).toHaveAttribute('aria-expanded', 'true');
  await page.goto('/settings');
  await expect(selected).toBeVisible();
  await expect(section.getByRole('heading', { name: 'MCP servers', exact: true })).toBeInViewport();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toEqual({ version: 1, entries: [
    { cwd: '/workspace', scope: 'global', name: 'local-tools' },
  ] });
  expect(api.requests.filter(request => request.path === '/api/mcp/test' || request.path.startsWith('/api/mcp/oauth/flows'))).toEqual([]);
});

test('MCP distinguishes same-name scopes and invalidates a removed selected detail without falling into the other scope', async ({ page }) => {
  await installMockApi(page, { mcpConfig: mcpStateInventory() });
  await page.goto('/settings#mcp');
  const section = page.locator('#mcp');
  await button(page, 'project', 'shared').click();
  await expect(detail(page, 'project', 'shared')).toBeVisible();
  const next = mcpStateInventory();
  next.servers = next.servers.filter(server => server.scope !== 'project');
  await page.route(/\/api\/mcp(?:\?|$)/, route => route.fulfill({ json: next }));
  await section.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(section.getByRole('status').filter({ hasText: 'The selected server is no longer available. Select another server.' })).toBeVisible();
  await expect(section.getByRole('region', { name: /^Server details:/ })).toHaveCount(0);
  await expect(button(page, 'global', 'shared')).toHaveAttribute('aria-expanded', 'false');
});

test('MCP opens explicit fresh rows with colliding escaped labels but never restores an ambiguous descriptor', async ({ page }) => {
  const inventory = mcpStateInventory();
  const invalid = inventory.servers.find(server => !server.valid)!;
  const valid = inventory.servers.find(server => server.name === 'remote-docs')!;
  inventory.servers = [
    { ...invalid, configKey: '3'.repeat(64) },
    { ...valid, name: invalid.name, configKey: '4'.repeat(64) },
  ];
  await installMockApi(page, { mcpConfig: inventory });
  await page.goto('/settings#mcp');
  const choices = button(page, 'global', invalid.name);
  await expect(choices).toHaveCount(2);
  await choices.nth(1).click();
  await expect(detail(page, 'global', invalid.name)).toContainText('https://docs.example.test/');
  expect(await page.evaluate(key => localStorage.getItem(key), key)).not.toContain('configKey');
  await page.reload();
  await expect(page.locator('#mcp')).toContainText('The selected server is no longer available. Select another server.');
  await expect(page.locator('#mcp').getByRole('region', { name: /^Server details:/ })).toHaveCount(0);
  await choices.nth(0).click();
  await expect(detail(page, 'global', invalid.name)).toContainText('The server name is empty, too long, or contains hidden characters.');
  await choices.nth(1).click();
  await expect(detail(page, 'global', invalid.name)).toContainText('https://docs.example.test/');
});

test('MCP works and restores a global selection without a project or implicit execution', async ({ page }) => {
  const inventory = mcpStateInventory();
  delete inventory.project;
  inventory.files = inventory.files.filter(file => file.scope === 'global');
  inventory.servers = inventory.servers.filter(server => server.scope === 'global');
  const api = await installMockApi(page, { mcpConfig: inventory });
  await page.route('**/api/workspaces/default', route => route.fulfill({ status: 404, json: { error: 'No default workspace.' } }));
  const reads: string[] = [];
  await page.route(/\/api\/mcp(?:\?|$)/, route => {
    reads.push(route.request().url());
    return route.fulfill({ json: inventory });
  });
  await page.goto('/settings#mcp');
  const section = page.locator('#mcp');
  await button(page, 'global', 'local-tools').click();
  await expect(section.locator('fieldset[data-scope="project"]')).toHaveCount(0);
  await page.reload();
  await expect(detail(page, 'global', 'local-tools')).toBeVisible();
  expect(reads.length).toBeGreaterThanOrEqual(2);
  expect(reads.every(url => !new URL(url).searchParams.has('cwd'))).toBe(true);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toEqual({ version: 1, entries: [
    { cwd: null, scope: 'global', name: 'local-tools' },
  ] });
  expect(api.requests.filter(request => request.method === 'POST' && (request.path.startsWith('/api/mcp/') || request.path === '/api/agent/runs'))).toEqual([]);
});

test('MCP restores independent project selections through workspace navigation and a trust-locked inventory', async ({ page }) => {
  await installMockApi(page, { mcpConfig: mcpStateInventory() });
  await page.route(/\/api\/mcp(?:\?|$)/, route => {
    const inventory = mcpStateInventory();
    const cwd = new URL(route.request().url()).searchParams.get('cwd');
    if (cwd) {
      inventory.project!.cwd = cwd;
      for (const file of inventory.files) if (file.scope === 'project') file.path = `${cwd}/.ai-harness/mcp.json`;
      for (const server of inventory.servers) if (server.scope === 'project') server.sourcePath = `${cwd}/.ai-harness/mcp.json`;
    } else {
      delete inventory.project;
      inventory.files = inventory.files.filter(file => file.scope === 'global');
      inventory.servers = inventory.servers.filter(server => server.scope === 'global');
    }
    return route.fulfill({ json: inventory });
  });
  await page.goto('/settings?cwd=%2Fworkspace#mcp');
  const section = page.locator('#mcp');
  await button(page, 'project', 'shared').click();
  await switchMcpWorkspace(page, '/workspace/other');
  await button(page, 'global', 'local-tools').click();
  await switchMcpWorkspace(page, '/workspace');
  await expect(detail(page, 'project', 'shared')).toBeVisible();
  await switchMcpWorkspace(page, '/workspace/other');
  await expect(detail(page, 'global', 'local-tools')).toBeVisible();
  await button(page, 'project', 'shared').click();
  const locked = mcpStateInventory();
  locked.project = { cwd: '/workspace/other', contentTrusted: false, requiresTrust: true,
    decision: false, inherited: false, trustError: false };
  locked.servers = locked.servers.filter(server => server.scope !== 'project');
  const file = locked.files.find(file => file.scope === 'project')!;
  file.contentRead = false;
  file.problems = [{ reason: 'trust-required', message: 'Project trust required.' }];
  await page.route(/\/api\/mcp(?:\?|$)/, route => route.fulfill({ json: locked }));
  await section.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(section).toContainText('Project server names and values are not read before trust.');
  await expect(section.getByRole('region', { name: /^Server details:/ })).toHaveCount(0);
  await expect(button(page, 'project', 'shared')).toHaveCount(0);
});

test('MCP Test selects its report and excludes add and selection intent while the request is pending', async ({ page }) => {
  await installMockApi(page, { mcpConfig: mcpStateInventory() });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/mcp/test', async route => { await gate; await route.fallback(); });
  try {
    await page.goto('/settings#mcp');
    const section = page.locator('#mcp');
    await section.locator('.mcp-import-panel > summary').click();
    await section.locator('#mcp-import-text').fill('https://new.example.test');
    const preview = section.getByRole('button', { name: 'Preview', exact: true, includeHidden: true });
    await expect(preview).toBeEnabled();
    await selectMcpServer(page, 'global', 'local-tools');
    await section.getByRole('button', { name: 'Test local-tools', exact: true }).click();
    await expect(detail(page, 'global', 'local-tools')).toBeVisible();
    await expect(preview).toBeHidden();
    await expect(preview).toBeDisabled();
    await expect(button(page, 'project', 'shared')).toBeDisabled();
    await expect(button(page, 'project', 'shared')).toHaveCSS('opacity', '0.5');
    await expect(button(page, 'project', 'shared')).toHaveCSS('cursor', 'not-allowed');
    await expect(section.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0);
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    const back = page.locator('.settings-resource-header').getByRole('button', { name: 'Back to MCP servers', exact: true });
    await back.focus();
    await back.press('Enter');
    await expect(section.getByRole('navigation')).toBeFocused();
    await page.setViewportSize(viewport);
    release();
    await expect(section.getByRole('region', { name: 'Last connection test for local-tools', exact: true })).toBeVisible();
    await expect(preview).toBeEnabled();
    await section.locator('.mcp-import-panel > summary').click();
    await expect(preview).toBeVisible();
    await expect(section.locator('#mcp-import-text')).toHaveValue('https://new.example.test');
  } finally { release(); }
});

for (const scenario of [
  { width: 1440, theme: 'light', locale: 'en', button: 'Show details for Project configuration / shared', region: 'Server details: Project configuration / shared' },
  { width: 390, theme: 'dark', locale: 'fr', button: 'Afficher les détails de Configuration du projet / shared', region: 'Détails du serveur : Configuration du projet / shared' },
] as const) {
  test(`MCP selected detail is keyboard-accessible and bounded at ${scenario.width}px/${scenario.locale}`, async ({ page }) => {
    await page.setViewportSize({ width: scenario.width, height: 900 });
    await page.addInitScript(({ theme, locale }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme, lastSettingsSection: 'mcp' }));
    }, scenario);
    const api = await installMockApi(page, { mcpConfig: mcpStateInventory() });
    await page.goto('/settings#mcp');
    // Hidden metadata remains inspectable after mobile navigation; interactions
    // below still require the list to be visible and never force a click.
    const navigation = page.getByRole('navigation', { name: scenario.locale === 'fr' ? 'Serveurs MCP' : 'MCP servers', exact: true, includeHidden: true });
    await expect(navigation).toBeVisible();
    const selectedButton = navigation.getByRole('button', { name: scenario.button, exact: true, includeHidden: true });
    await expect(selectedButton).toHaveAccessibleDescription(/Configured|Configuré/u);
    await selectedButton.focus();
    await expect(selectedButton).toHaveCSS('outline-style', 'solid');
    await expectContrast(selectedButton, 'outlineColor', 3);
    await selectedButton.press('Enter');
    if (scenario.width >= 960) {
      await expect(selectedButton).toBeFocused();
      await expectThemeRoles(selectedButton, '--surface-selected');
      await expectContrast(selectedButton, 'borderLeftColor', 3);
    }
    else {
      const back = page.getByRole('button', { name: 'Retour aux serveurs MCP', exact: true });
      await expect(back).toBeFocused();
      await expect(navigation).toBeHidden();
      await back.press('Enter');
      await expect(navigation).toBeVisible();
      await expect(selectedButton).toBeFocused();
      await expect(selectedButton).toHaveAttribute('aria-expanded', 'false');
      await expect(selectedButton).toHaveAttribute('aria-current', 'true');
      await expectThemeRoles(selectedButton, '--surface-selected');
      await expectContrast(selectedButton, 'borderLeftColor', 3);
      await expect(page.getByRole('region', { name: scenario.region, exact: true })).toBeHidden();
      await selectedButton.press('Enter');
      await expect(back).toBeFocused();
    }
    await expect(selectedButton).toHaveAttribute('aria-expanded', 'true');
    const selectedDetail = page.getByRole('region', { name: scenario.region, exact: true });
    await expect(selectedDetail).toBeVisible();
    await expect(selectedDetail).toHaveCSS('display', 'grid');
    await expect(selectedDetail).toHaveAttribute('id', (await selectedButton.getAttribute('aria-controls'))!);
    if (scenario.width >= 960) {
      const listBounds = await navigation.boundingBox(), detailBounds = await selectedDetail.boundingBox();
      expect(listBounds).not.toBeNull(); expect(detailBounds).not.toBeNull();
      expect(detailBounds!.x).toBeGreaterThanOrEqual(listBounds!.x + listBounds!.width);
      expect(Math.min(listBounds!.y + listBounds!.height, detailBounds!.y + detailBounds!.height)
        - Math.max(listBounds!.y, detailBounds!.y)).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(scenario.width);
    expect((await new AxeBuilder({ page }).include('#mcp').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
    expect(api.requests.filter(request => request.method === 'POST' && (
      request.path.startsWith('/api/mcp/') && request.path !== '/api/mcp/oauth/status'
      || request.path === '/api/agent/runs'))).toEqual([]);
    await test.info().attach(`mcp-context-${scenario.width}-${scenario.locale}`, {
      body: await page.locator('.settings-dialog').screenshot({ path: test.info().outputPath(`mcp-context-${scenario.width}-${scenario.locale}.png`),
        animations: 'disabled', caret: 'hide' }), contentType: 'image/png',
    });
  });
}
