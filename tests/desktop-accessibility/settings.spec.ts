import { expect, test, type Desktop } from './desktop';
import { installMockApi, mockSession, type RecordedApiRequest } from '../../e2e/fixtures/mock-api';

// The mock returns renewAfterMs:null, so each visible chat mount acquires one
// bodyless lease. Settings may validate scope or inspect OAuth, never renew a lease.
function expectChatLeasesOnly(requests: RecordedApiRequest[], sessionId: string, chatQueries: string[]) {
  const writes = requests.filter(r => r.method !== 'GET' && !(r.method === 'POST'
    && ['/api/workspaces/validate', '/api/mcp/oauth/status'].includes(r.path)));
  expect(writes.map(r => [r.method, r.path, r.body, r.headers.referer])).toEqual(chatQueries.map(query =>
    ['POST', `/api/agent/sessions/${sessionId}/lease`, undefined, `http://127.0.0.1:3080/chat/${sessionId}${query}`]));
}

test('environment: native 200% zoom and real Orca synthesis', async ({ desktop }) => {
  const { page } = desktop;
  await page.route('**/at-control', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html lang="en"><title>Desktop AT control</title><h1>Desktop AT control</h1><button>Synthetic accessibility check</button><label>Disposable draft<input></label></html>' }));
  await page.goto('/at-control');
  await desktop.clickContent(page.getByRole('button', { name: 'Synthetic accessibility check' }));
  let mark = desktop.mark();
  await desktop.key('Tab');
  await expect(page.getByLabel('Disposable draft')).toBeFocused();
  await desktop.spoken(mark, 'Disposable draft entry');
  mark = desktop.mark();
  await desktop.key('shift+Tab');
  await desktop.spoken(mark, 'Synthetic accessibility check push button');
  await desktop.zoom200();
});

async function focusAppearanceClose(desktop: Desktop): Promise<void> {
  const { page } = desktop;
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(dialog.getByRole('group', { name: 'Theme', exact: true }).getByRole('radio', { checked: true })).toBeVisible();
  await desktop.clickContent(dialog.getByRole('heading', { name: 'Settings', exact: true }));
  await desktop.key('Tab');
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await desktop.queryButton('Close');
}

test('Settings desktop: native reader navigation, history, reload and clean dismissal', async ({ desktop }) => {
  const { page } = desktop;
  const api = await installMockApi(page, { sessions: [mockSession('desktop-navigation', 'Desktop navigation')] });
  await page.addInitScript(() => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({
    version: 4, theme: 'dark', lastSettingsSection: 'appearance',
  })));
  await page.goto('/chat/desktop-navigation');
  await desktop.clickContent(page.getByPlaceholder(/Type your message/));
  await desktop.key('ctrl+comma');
  await focusAppearanceClose(desktop);
  const headingMark = desktop.mark();
  await desktop.key('ctrl+Home', 'h'); // Orca structural navigation to the dialog heading.
  await desktop.spoken(headingMark, 'Settings heading level 2');
  await focusAppearanceClose(desktop);
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  const categories = dialog.getByRole('navigation', { name: 'Settings categories', exact: true });
  await expect(categories.getByRole('link')).toHaveText(['General', 'Models', 'Skills', 'Tools', 'Plugins', 'Child agents', 'MCP']);
  let mark = desktop.mark();
  await desktop.key('Tab');
  const general = categories.getByRole('link', { name: 'General', exact: true });
  await expect(general).toBeFocused(); await expect(general).toHaveAttribute('aria-current', 'page');
  await desktop.spoken(mark, 'General');
  mark = desktop.mark(); await desktop.key('Tab');
  const models = categories.getByRole('link', { name: 'Models', exact: true });
  await expect(models).toBeFocused(); await desktop.spoken(mark, 'Models');
  await desktop.key('Return');
  await expect(page).toHaveURL(/\/settings#models$/u);
  await expect(page.locator('.provider-model-catalog')).toBeVisible();
  await expect(models).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#providers')).toBeVisible(); await expect(page.locator('#appearance')).toBeHidden();
  await desktop.capture('desktop-categories-current');
  await desktop.key('alt+Left'); await expect(page).toHaveURL(/\/settings$/u);
  await expect(general).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#appearance')).toBeVisible();
  await desktop.key('alt+Right'); await expect(page).toHaveURL(/#models$/u);
  await expect(models).toHaveAttribute('aria-current', 'page');
  await desktop.key('alt+Left'); await expect(page).toHaveURL(/\/settings$/u);
  await expect(page.locator('#appearance')).toBeVisible();
  await desktop.key('ctrl+r');
  await focusAppearanceClose(desktop);
  await expect(general).toHaveAttribute('aria-current', 'page');
  await desktop.key('Return'); await expect(dialog).toHaveCount(0);
  // A full-document Settings entry has no retained chat address: '/' resolves
  // the selected session, whose newer desktop autofocus must not be stolen.
  await expect(page).toHaveURL('http://127.0.0.1:3080/chat/desktop-navigation?cwd=%2Fworkspace');
  await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toBeFocused();
  await desktop.key('ctrl+comma'); await focusAppearanceClose(desktop);
  await desktop.key('Escape'); await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toBeFocused();
  expectChatLeasesOnly(api.requests, 'desktop-navigation', ['', '?cwd=%2Fworkspace']);
});

test('Settings: native-zoom category/context navigation, Keep/Discard and focus return', async ({ desktop }) => {
  const { page } = desktop;
  const api = await installMockApi(page, {
    sessions: [mockSession('desktop-at', 'Desktop accessibility session')],
    configurationScopes: { global: {}, project: { model: 'saved-model' } },
  });
  await page.addInitScript(() => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({
    version: 4, theme: 'light', lastSettingsSection: 'appearance',
  })));
  await page.goto('/chat/desktop-at');
  const composer = page.getByPlaceholder(/Type your message/);
  await desktop.clickContent(composer);
  const invoker = await composer.elementHandle();
  await desktop.key('ctrl+comma');
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  await focusAppearanceClose(desktop);
  await desktop.zoom200();
  const home = dialog.getByRole('navigation', { name: 'Settings categories', exact: true });
  const generalCategory = home.getByRole('link', { name: 'General', exact: true });
  const modelsCategory = home.getByRole('link', { name: 'Models', exact: true });
  const backHome = dialog.getByRole('button', { name: 'Back to Settings', exact: true });
  const general = page.getByRole('navigation', { name: 'General settings', exact: true });
  await close.focus();
  let mark = desktop.mark();
  for (const name of ['Appearance', 'Behavior', 'Notifications', 'Access', 'About']) {
    await desktop.key('Tab');
    await expect(general.getByRole('link', { name, exact: true })).toBeFocused();
  }
  const language = dialog.getByRole('combobox', { name: 'Language', exact: true });
  await desktop.key('Tab');
  await expect(language).toBeFocused();
  await desktop.spoken(mark, 'Language');
  mark = desktop.mark();
  await desktop.key('Tab');
  await expect(dialog.getByRole('radio', { name: 'Light (AiHarness)', checked: true, exact: true })).toBeFocused();
  await desktop.spoken(mark, 'Light');
  await desktop.capture('theme-options-200');
  const interfaceFont = dialog.getByRole('textbox', { name: 'Interface font', exact: true });
  await interfaceFont.scrollIntoViewIfNeeded();
  mark = desktop.mark();
  await desktop.clickContent(interfaceFont);
  await expect(interfaceFont).toBeFocused();
  await desktop.spoken(mark, 'Interface font');
  await desktop.type('Liberation Serif');
  await desktop.key('Return');
  await expect(page.locator('body')).toHaveCSS('font-family', /^"Liberation Serif"/);
  await expect(interfaceFont).toBeFocused();
  const conversationSize = dialog.getByRole('slider', { name: /^Conversation text size:/ });
  await conversationSize.scrollIntoViewIfNeeded();
  await desktop.clickContent(conversationSize);
  await desktop.key('End');
  await expect(conversationSize).toHaveValue('24');
  await expect(page.locator('body')).toHaveCSS('font-size', '16px');
  const resetSize = dialog.getByRole('button', { name: 'Reset conversation text size', exact: true });
  await expect(resetSize).toBeInViewport({ ratio: 1 });
  await desktop.capture('typography-controls-200');
  await desktop.clickContent(resetSize);
  await expect(resetSize).toBeFocused();
  await expect(conversationSize).toHaveValue('16');
  const resetFont = dialog.getByRole('button', { name: 'Reset interface font', exact: true });
  await resetFont.scrollIntoViewIfNeeded();
  await desktop.clickContent(resetFont);
  await expect(resetFont).toBeFocused();
  await expect(interfaceFont).toHaveValue('');
  await dialog.getByRole('radio', { name: 'Light (AiHarness)', checked: true, exact: true }).focus();
  await desktop.key('shift+Tab');
  await expect(language).toBeFocused();
  for (const name of ['About', 'Access', 'Notifications', 'Behavior', 'Appearance']) {
    await desktop.key('shift+Tab');
    await expect(general.getByRole('link', { name, exact: true })).toBeFocused();
  }
  await desktop.key('shift+Tab', 'shift+Tab');
  await expect(backHome).toBeFocused();
  await desktop.key('Return');
  await expect(home).toBeVisible();
  await close.focus();
  mark = desktop.mark();
  await desktop.key('Tab');
  await expect(generalCategory).toBeFocused();
  await desktop.spoken(mark, 'General');
  await desktop.key('Tab');
  await expect(modelsCategory).toBeFocused();
  await desktop.key('Return');
  await expect(backHome).toBeFocused();
  await expect(page).toHaveURL(/#models$/u);
  const models = page.getByRole('navigation', { name: 'Model settings', exact: true });
  const providerLink = models.getByRole('link', { name: 'AI Provider', exact: true });
  await expect(page.locator('.credential-context nav')).toBeVisible();
  await desktop.key('Tab');
  await expect(close).toBeFocused();
  for (const item of await page.locator('.credential-context nav button').all()) {
    await desktop.key('Tab');
    await expect(item).toBeFocused();
  }
  await desktop.key('Tab');
  await expect(providerLink).toBeFocused();
  for (const name of ['Provider connections and custom providers', 'Model', 'Custom models']) {
    mark = desktop.mark();
    await desktop.key('Tab');
    await expect(models.getByRole('link', { name, exact: true })).toBeFocused();
    await desktop.spoken(mark, name);
  }
  await desktop.key('Return');
  const modelBack = page.getByRole('button', { name: 'Back to Model settings', exact: true });
  await expect(modelBack).toBeFocused();
  await expect(page.locator('#custom-models')).toBeVisible();
  await desktop.capture('models-context-200');

  await desktop.key('Return');
  await expect(models.getByRole('link', { name: 'Custom models', exact: true })).toBeFocused();
  await desktop.clickContent(backHome);
  await expect(home).toBeVisible();
  await expect(modelsCategory).toHaveAttribute('aria-current', 'page');
  await close.focus();
  await desktop.key('Tab');
  await expect(generalCategory).toBeFocused();
  await desktop.key('Return');
  await expect(backHome).toBeFocused();
  await desktop.key('Tab', 'Tab');
  await expect(general.getByRole('link', { name: 'Appearance', exact: true })).toBeFocused();
  mark = desktop.mark();
  await desktop.key('Tab');
  await expect(general.getByRole('link', { name: 'Behavior', exact: true })).toBeFocused();
  await desktop.spoken(mark, 'Behavior');
  await desktop.key('Return');
  const model = page.locator('#defaults').getByLabel('Model', { exact: true });
  await expect(model).toHaveValue('saved-model');
  // Assisted positioning in the long form; the actual click lets Orca enter
  // focus mode instead of interpreting typing as browse-mode navigation.
  await model.scrollIntoViewIfNeeded();
  await desktop.clickContent(model);
  await expect(model).toBeFocused();
  await desktop.key('ctrl+a');
  await desktop.type('DESKTOP_AT_UNSAVED_MODEL');
  await expect(model).toHaveValue('DESKTOP_AT_UNSAVED_MODEL');
  mark = desktop.mark();
  await desktop.key('Escape');
  const prompt = page.getByRole('alertdialog', { name: 'Discard unsaved Settings edits?', exact: true });
  const keep = prompt.getByRole('button', { name: 'Keep editing', exact: true });
  const discard = prompt.getByRole('button', { name: 'Discard edits', exact: true });
  await expect(keep).toBeFocused();
  await desktop.spoken(mark, 'Discard unsaved Settings edits?');
  await desktop.queryButton('Keep editing');
  await desktop.key('Tab');
  await expect(discard).toBeFocused();
  for (const button of [keep, discard]) {
    expect(await button.evaluate(element => {
      const r = element.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    })).toBe(true);
  }
  await desktop.capture('discard-confirmation-200');
  await desktop.key('shift+Tab', 'Return');
  await expect(prompt).toHaveCount(0);
  await expect(model).toBeFocused();
  await expect(model).toHaveValue('DESKTOP_AT_UNSAVED_MODEL');
  await desktop.key('Escape');
  await expect(keep).toBeFocused();
  await desktop.key('Tab');
  await expect(discard).toBeFocused();
  await desktop.queryButton('Discard edits');
  await desktop.key('Return');
  await expect(dialog).toHaveCount(0);
  // Settings overlays the chat; return to its original composer without remounting.
  expect(await invoker!.evaluate(element => element.isConnected && element === document.activeElement)).toBe(true);
  await expect(composer).toBeFocused();
  await desktop.info.attach('post-discard-focus', { contentType: 'application/json', body: JSON.stringify(await page.evaluate(() => ({
    tag: document.activeElement?.tagName, role: document.activeElement?.getAttribute('role'),
    composerFocused: document.activeElement === document.querySelector('.composer-layout textarea'),
    pathname: location.pathname,
  }))) });
  expectChatLeasesOnly(api.requests, 'desktop-at', ['']);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('DESKTOP_AT_UNSAVED_MODEL');
  await desktop.key('ctrl+comma');
  await expect(model).toHaveValue('saved-model');
  await desktop.clickContent(close); await expect(dialog).toHaveCount(0);
  await expect(prompt).toHaveCount(0);
  await expect(composer).toBeFocused();
});
