import { expect, test } from './fixtures/test-budget';
import { expectContrast, expectThemeRoles } from './fixtures/contrast';
import { installMockApi, mockSession } from './fixtures/mock-api';

const paletteIds = ['system', 'light', 'mist', 'lilac', 'sand', 'rose', 'dark', 'pine', 'dusk', 'ember', 'slate', 'contrast-light', 'contrast-dark', 'zenburn'];
const key = 'ai-harness-preferences-v4';

for (const state of [
  { name: 'fresh light', source: null, stored: null, theme: 'reference-light', width: '820px', font: '14px' },
  { name: 'saved dark Mist', source: 'ai-harness-preferences-v1', stored: { theme: 'mist', contentWidth: 1220, fontSize: 19 }, theme: 'mist', width: '1220px', font: '19px' },
  { name: 'saved high contrast', source: key, stored: { theme: 'reference-contrast-dark', contentWidth: 1040, fontSize: 16 }, theme: 'reference-contrast-dark', width: '1040px', font: '16px' },
] as const) test(`first paint appearance: ${state.name}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(({ source, stored }) => { if (source) localStorage.setItem(source, JSON.stringify(stored)); }, state);
  // The head bootstrap must not depend on React or the app's network requests.
  await page.route(/\/(?:src\/index\.tsx|assets\/index-[^/]+\.js)(?:\?.*)?$/, route => route.abort());
  await page.goto('/');
  const root = page.locator('html');
  await expect(page.locator('#root')).toBeEmpty();
  await expect(root).toHaveAttribute('data-theme', state.theme);
  const extended = page.locator('#aih-appearance-palettes');
  await expect(extended).toHaveCount(state.stored ? 1 : 0);
  if (state.stored) await expect.poll(() => extended.evaluate(node => Boolean((node as HTMLLinkElement).sheet))).toBe(true);
  expect(await root.evaluate(node => ['--content-width', '--base-font-size'].map(name => (node as HTMLElement).style.getPropertyValue(name))))
    .toEqual([state.width, state.font]);
});

test('changes the full appearance palette locally without reopening a live file or conversation', async ({ context, page }) => {
  test.setTimeout(60_000);
  const session = mockSession('appearance', 'Appearance fixture', [
    { role: 'user', content: 'Inspect the workspace' },
    { role: 'assistant', content: '[Read fixture](file:notes.ts)' },
  ]);
  const fixture = { holdAgentRun: true, sessions: [session], workspaceFiles: [
    { path: 'notes.ts', language: 'typescript', content: 'const note = "readable"; // source sample\nconst count = 42;' },
  ] };
  const requests = await installMockApi(page, fixture);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/chat/appearance');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'reference-light');
  await expect(page.locator('body')).toHaveCSS('font-size', '14px');
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const log = page.getByRole('log');
  await draft.fill('Hold synthetic run');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(log).toHaveAttribute('aria-busy', 'true');
  await draft.fill('Unsent next message');
  await page.getByRole('link', { name: 'Read fixture' }).click();
  const reader = page.getByRole('complementary', { name: 'File reader' });
  const selectedFile = reader.getByRole('tab', { name: 'notes.ts', selected: true });
  await expect(reader.locator('.syntax-string')).toBeVisible();
  await selectedFile.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(selectedFile).toBeFocused();
  await expect(page.locator('.sidebar-header-actions .ui-icon').first()).toHaveCSS('width', '16px');
  await expect(page.locator('.sidebar-header-actions .ui-icon').first()).toHaveCSS('stroke-width', '2px');
  await expect(page.locator('.sidebar-header')).toHaveCSS('height', '36px');

  const settings = await context.newPage();
  await settings.emulateMedia({ colorScheme: 'light' });
  const settingsApi = await installMockApi(settings, fixture);
  await settings.goto('/settings#appearance');
  const chooser = settings.locator('#appearance .theme-options');
  await expect(chooser).toBeVisible();
  const inputs = chooser.getByRole('radio');
  expect(await inputs.evaluateAll(nodes => nodes.map(node => (node as HTMLInputElement).value))).toEqual([
    ...paletteIds.map(id => `reference-${id}`), 'system', 'light', 'dark', 'mist', 'rose', 'pine',
  ]);
  await expect(chooser.getByRole('radio', { name: 'Mist (AiHarness)', exact: true })).toBeVisible();
  for (const id of paletteIds.slice(1)) {
    await chooser.locator(`input[value="reference-${id}"]`).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', `reference-${id}`);
    await expect(chooser.locator('input:checked + span .ui-icon')).toBeVisible();
    await expectThemeRoles(page.locator('.sidebar, .chat-toolbar'), '--surface-navigation');
    await expectThemeRoles(page.locator('.main-content'), '--surface-panel');
    const minimum = id.startsWith('contrast-') ? 7 : 4.5;
    await expectContrast(page.locator('.sidebar-header h1, .chat-toolbar small, .message-content, .message-content a, .input-container textarea'), 'color', minimum);
    await expectContrast(reader.locator('.viewer-path, .viewer-meta, .syntax-string, .syntax-comment, .syntax-number, .syntax-keyword'), 'color', minimum);
    await expectContrast(settings.locator('#appearance h3, #appearance .settings-help'), 'color', minimum);
    await expectContrast(page.locator('.composer-frame'), 'borderTopColor', 3);
    await expectContrast(selectedFile, 'outlineColor', 3);
    await expect(selectedFile).toBeFocused();
  }
  await settings.reload();
  await expect(chooser.locator('input[value="reference-zenburn"]')).toBeChecked();
  const originalMist = chooser.getByRole('radio', { name: 'Mist (AiHarness)', exact: true });
  await originalMist.check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'mist');
  await settings.reload();
  await expect(originalMist).toBeChecked();
  for (const [id, color] of [['mist', '32, 49, 59'], ['rose', '57, 36, 57'], ['pine', '29, 52, 43']]) {
    await expect(chooser.locator(`[data-swatch="${id}"]`)).toHaveCSS('background-color', `rgb(${color})`);
  }
  await chooser.getByRole('radio', { name: 'System', exact: true }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'reference-light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'reference-dark');
  await expect(draft).toHaveValue('Unsent next message');
  await expect(log).toHaveAttribute('aria-busy', 'true');
  await expect(selectedFile).toBeFocused();
  expect(await settings.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toMatchObject({ theme: 'reference-system', fontSize: 14, contentWidth: 820 });
  const [width, size] = await settings.locator('#appearance input[type="range"]').all();
  await width!.fill('1200');
  await size!.fill('18');
  await expect(page.locator('body')).toHaveCSS('font-size', '18px');
  await expect.poll(() => page.locator('html').evaluate(node => (node as HTMLElement).style.getPropertyValue('--content-width'))).toBe('1200px');
  await settings.reload();
  await expect(width!).toHaveValue('1200');
  await expect(size!).toHaveValue('18');
  await expect(draft).toHaveValue('Unsent next message');
  await expect(selectedFile).toBeFocused();
  await expect(log).toHaveAttribute('aria-busy', 'true');
  expect(requests.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
  expect(requests.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
  expect(requests.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
  expect(settingsApi.requests.filter(request => request.method === 'PATCH' || request.method === 'PUT')).toEqual([]);
});
