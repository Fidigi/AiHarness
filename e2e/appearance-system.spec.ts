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

test('validates local typography before the entry without reinterpreting a saved size', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ai-harness-preferences-v1', JSON.stringify({ theme: 'mist', fontSize: 19, contentWidth: 1220 }));
    localStorage.setItem('ai-harness-typography-v1', JSON.stringify({
      ui: 'Liberation Serif', mono: 'monospace; color: red', uiWeight: 300, monoWeight: 900, chatSize: 12,
    }));
  });
  await page.route(/\/(?:src\/index\.tsx|assets\/index-[^/]+\.js)(?:\?.*)?$/, route => route.abort());
  await page.goto('/');
  await expect(page.locator('#root')).toBeEmpty();
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'mist');
  const values = await root.evaluate(node => ['--base-font-size', '--content-width', '--font-ui', '--font-mono',
    '--ui-weight', '--font-mono-weight', '--chat-size'].map(name => (node as HTMLElement).style.getPropertyValue(name)));
  expect(values).toEqual(['19px', '1220px', '"Liberation Serif",', '', '300', '', '12px']);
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

test('changes and resets typography locally without losing reading intent', async ({ context, page }, testInfo) => {
  const text = 'Read this local review without leaving the selected message. '.repeat(5);
  const session = mockSession('typography', 'Typography review', Array.from({ length: 28 }, (_, index) => ({
    role: index % 2 ? 'assistant' as const : 'user' as const,
    content: `Review paragraph ${index + 1}. ${text}${index === 11 ? '\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n```ts\nconst line = "review";\n```\n\n[Review file](file:notes.ts#L2)' : ''}`,
  })));
  const fixture = { sessions: [session], workspaceFiles: [{ path: 'notes.ts', language: 'typescript', content: '// Review\nconst line = "same file";' }] };
  const api = await installMockApi(page, fixture);
  await page.addInitScript(() => {
    const key = 'ai-harness-preferences-v4';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 4, theme: 'reference-light', fontSize: 18, contentWidth: 1220, filesOpen: false }));
  });
  await page.setViewportSize({ width: 2440, height: 900 });
  await page.goto('/chat/typography?cwd=%2Fworkspace');
  const body = page.locator('body'), log = page.getByRole('log');
  // The saved toolbar spans the workspace; the transcript owns the reading width.
  const readingWidth = () => log.evaluate(element => element.getBoundingClientRect().width);
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await composer.fill('Draft before changing fonts — été');
  await expect(body).toHaveCSS('font-size', '18px');
  await expect.poll(readingWidth).toBe(1220);
  const table = log.getByRole('table');
  await expect(table).toHaveCSS('font-size', '17px');
  const anchor = log.locator('article').filter({ hasText: 'Review paragraph 12.' });
  await anchor.evaluate(node => {
    const container = node.closest('[role="log"]')!;
    container.scrollTop += node.getBoundingClientRect().top - container.getBoundingClientRect().top - 4;
  });
  const offset = () => anchor.evaluate(node => node.getBoundingClientRect().top - node.closest('[role="log"]')!.getBoundingClientRect().top);
  await expect.poll(async () => Math.abs(await offset() - 4)).toBeLessThan(1);
  const initialOffset = await offset();
  const retainsAnchor = () => expect.poll(async () => Math.abs(await offset() - initialOffset)).toBeLessThan(1);
  const widthOfText = () => body.evaluate(node => {
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.font = `400 20px ${getComputedStyle(node).fontFamily}`;
    return canvas.measureText('WMWiI Typography: 19329').width;
  });
  const systemWidth = await widthOfText();

  const settings = await context.newPage();
  const settingsApi = await installMockApi(settings, fixture);
  await settings.goto('/settings#appearance');
  const appearance = settings.locator('#appearance');
  const width = appearance.getByRole('slider', { name: /^Content width:/ });
  const base = appearance.getByRole('slider', { name: /^Font size:/ });
  const chatSize = appearance.getByRole('slider', { name: /^Conversation text size:/ });
  const ui = appearance.getByRole('textbox', { name: 'Interface font', exact: true });
  const mono = appearance.getByRole('textbox', { name: 'Monospace font', exact: true });
  await chatSize.press('Home');
  await expect(composer).toHaveCSS('font-size', '12px');
  await expect(table).toHaveCSS('font-size', '11px');
  await retainsAnchor();
  await chatSize.press('End');
  await expect(composer).toHaveCSS('font-size', '24px');
  await expect(table).toHaveCSS('font-size', '23px');
  await expect(body).toHaveCSS('font-size', '18px');
  await retainsAnchor();
  await width.press('End');
  await expect.poll(readingWidth).toBe(2000);
  await width.press('Home');
  await expect.poll(readingWidth).toBe(820);
  await width.press('ArrowRight');
  await expect.poll(readingWidth).toBe(830);
  await ui.fill('Audit Unavailable Font 4831'); await ui.press('Enter');
  await expect(body).toHaveCSS('font-family', /Audit Unavailable Font 4831/);
  expect(await widthOfText()).toBeCloseTo(systemWidth, 2);
  await ui.fill('monospace; color: red'); await ui.press('Enter');
  await expect(ui).toHaveAttribute('aria-invalid', 'true');
  await expect(body).toHaveCSS('font-family', /Audit Unavailable Font 4831/);
  await ui.fill('Liberation Serif'); await ui.press('Enter');
  await expect(ui).toBeFocused();
  await expect(body).toHaveCSS('font-family', /^"Liberation Serif"/);
  expect(await widthOfText()).not.toBeCloseTo(systemWidth, 1);
  await appearance.getByRole('slider', { name: /^Interface font weight:/ }).press('End');
  await expect(body).toHaveCSS('font-weight', '600');
  await mono.fill('Liberation Mono'); await mono.press('Enter');
  await appearance.getByRole('slider', { name: /^Monospace font weight:/ }).press('Home');
  await expect(anchor.locator('pre code')).toHaveCSS('font-family', /^"Liberation Mono"/);
  await expect(anchor.locator('.syntax-keyword')).toHaveCSS('font-weight', '600');
  await expect(anchor.locator('pre code')).toHaveCSS('font-weight', '100');
  await retainsAnchor();
  await settings.reload();
  await expect(ui).toHaveValue('Liberation Serif');
  await expect(mono).toHaveValue('Liberation Mono');
  await expect(chatSize).toHaveValue('24');
  await expect(width).toHaveValue('830');
  await expect(base).toHaveValue('18');
  await settings.screenshot({ path: testInfo.outputPath('typography-settings.png'), animations: 'disabled', caret: 'hide' });
  await anchor.getByRole('link', { name: 'Review file' }).click();
  const source = page.getByRole('complementary', { name: 'File reader' }).locator('.source-view');
  await expect(source.locator('code').first()).toHaveCSS('font-family', /^"Liberation Mono"/);
  await expect(source).toHaveCSS('font-weight', '100');
  const reset = (label: string) => appearance.getByRole('button', { name: label, exact: true });
  const resetInterface = reset('Reset interface font');
  await resetInterface.press('Enter');
  await expect(resetInterface).toBeFocused();
  await expect(body).toHaveCSS('font-weight', '400');
  await expect(source).toHaveCSS('font-family', /^"Liberation Mono"/);
  await expect(chatSize).toHaveValue('24');
  await reset('Reset monospace font').press('Enter');
  await expect(source).toHaveCSS('font-weight', '400');
  await expect(source).not.toHaveCSS('font-family', /^"Liberation Mono"/);
  await reset('Reset conversation text size').press('Enter');
  await expect(composer).toHaveCSS('font-size', '18px');
  await expect(base).toHaveValue('18');
  await reset('Reset interface text size').press('Enter');
  await expect(composer).toHaveCSS('font-size', '14px');
  await reset('Reset content width').press('Enter');
  await expect(width).toHaveValue('820');
  await expect(composer).toHaveValue('Draft before changing fonts — été');
  expect(api.requests.filter(request => request.path === '/api/files/content')).toHaveLength(1);
  expect([...api.requests, ...settingsApi.requests].filter(request => request.method === 'PATCH' || request.method === 'PUT'
    || request.path === '/api/agent/runs' || request.path.endsWith('/stop'))).toEqual([]);
});
