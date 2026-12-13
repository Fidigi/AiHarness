import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
import { closeSettings } from './fixtures/settings-navigation';
import { installViewportSignals, signals } from './fixtures/viewport-signals';
import { expectComposerScopeClearance } from './fixtures/composer-sources';

for (const viewport of [{ name: 'desktop', width: 1280, height: 800 }, { name: 'mobile', width: 390, height: 844 }]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${viewport.name}-${theme} saves independent composer defaults and warns about project precedence`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(theme => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme, locale: 'en' })), theme);
      const source = { ...mockSession('defaults-source', 'Running source'), thinking: 'high', model: 'mock-model' };
      const api = await installMockApi(page, { sessions: [source], holdAgentRun: true,
        configurationScopes: { global: { provider: 'mock', model: 'old-default', thinking: 'low', toolPreset: 'read-only' },
          project: { model: 'project-model', thinking: 'minimal' } } });
      await page.goto('/chat/defaults-source');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('textbox', { name: 'Message composer' }).fill('Keep this run active');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Queue', exact: true })).toBeVisible();
      const mutationsBefore = api.requests.filter(request => request.method === 'PATCH' && request.path.startsWith('/api/sessions/')).length;
      if (viewport.name === 'mobile') await page.getByRole('button', { name: 'More controls', exact: true }).click();
      const sources = page.getByText('Sources and defaults', { exact: true });
      const reasoningDefaults = page.getByLabel('New-session reasoning defaults');
      await expect(sources).toBeVisible();
      await expect(reasoningDefaults).toBeHidden();
      await sources.press('Enter');
      await expect(reasoningDefaults).toBeVisible();
      expect(api.requests.some(request => request.path === '/api/configuration/defaults' && request.method !== 'GET')).toBe(false);
      await reasoningDefaults.click();
      await page.getByRole('button', { name: 'Save current reasoning as global default' }).click();
      await expect.poll(() => api.requests.filter(request => request.path === '/api/configuration/defaults').at(-1)?.body)
        .toEqual({ kind: 'thinking', thinking: 'high', projectId: 'workspace-e2e' });
      const global = () => page.evaluate(async () => fetch('/api/configuration/scope?scope=global').then(response => response.json()));
      await expect.poll(global).toMatchObject({ values: { model: 'old-default', thinking: 'high', toolPreset: 'read-only' } });
      await expect(page.getByLabel('New-session reasoning defaults')).toBeFocused();
      await page.getByLabel('New-session model defaults').click();
      await page.getByRole('button', { name: 'Save current model as global default' }).click();
      await expect.poll(global).toMatchObject({ values: { provider: 'mock', model: 'mock-model', thinking: 'high', toolPreset: 'read-only' } });
      await expect(page.getByLabel('New-session model defaults')).toBeFocused();
      const stop = page.getByRole('button', { name: 'Stop model', exact: true });
      expect(await stop.evaluate(button => {
        const r = button.getBoundingClientRect(); return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      })).toBe(true);
      const warning = page.locator('.composer-setting-scopes').getByRole('status');
      await expect(warning).toContainText('project or environment settings still override'); await expect(warning).toBeVisible();
      expect(api.requests.filter(request => request.method === 'PATCH' && request.path.startsWith('/api/sessions/'))).toHaveLength(mutationsBefore);
      expect(api.requests.filter(request => request.method === 'POST' && (request.path.endsWith('/stop') || request.path.endsWith('/messages')))).toHaveLength(0);
      expect(api.requests.filter(request => request.path === '/api/agent/runs' && request.method === 'POST')).toHaveLength(1);
      await page.evaluate(() => document.fonts.ready);
      await sources.press('Enter');
      await expect(reasoningDefaults).toBeHidden();
      await expect(warning).toBeVisible();
      if (viewport.name === 'mobile') {
        // Dismiss actual global notices; the inline precedence warning must remain readable.
        const closeNotice = page.locator('.status-center').getByRole('button', { name: 'Close', exact: true });
        for (let count = await closeNotice.count(); count > 0; count--) await closeNotice.first().click();
        const more = page.getByRole('button', { name: 'More controls', exact: true });
        if (await more.getAttribute('aria-expanded') !== 'true') await more.click();
        await expect(warning).toBeVisible();
        await sources.press('Enter');
        await expect(reasoningDefaults).toBeVisible(); await page.mouse.move(0, 0);
        // The narrow disclosure is outside the form's screenshot box, above the controls.
        await expect(page.locator('.composer-options-panel')).toHaveScreenshot(`composer-defaults-panel-${viewport.name}-${theme}.png`);
        await page.keyboard.press('Escape'); await expect(more).toBeFocused();
        await page.getByRole('textbox', { name: 'Message composer' }).focus();
      }
      await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
      await expect(page.locator('.input-container')).toHaveScreenshot(`composer-defaults-${viewport.name}-${theme}.png`);
      expect((await new AxeBuilder({ page }).include('.input-container').analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      await page.goto('/settings#defaults');
      const defaults = page.getByRole('heading', { name: 'Provider and model defaults' }).locator('..');
      await defaults.getByRole('combobox', { name: 'Scope', exact: true }).selectOption('global');
      await expect(defaults.getByLabel('Model', { exact: true })).toHaveValue('mock-model');
      await defaults.getByRole('combobox', { name: 'Thinking level', exact: true }).selectOption('xhigh');
      expect((await new AxeBuilder({ page }).include('#defaults').analyze()).violations).toEqual([]);
      await defaults.getByRole('button', { name: 'Save', exact: true }).click();
      await expect.poll(() => api.requests.filter(request => request.path === '/api/configuration/scope' && request.method === 'PATCH').at(-1)?.body)
        .toEqual({ scope: 'global', values: { thinking: 'xhigh' } });
      await expect(defaults.getByRole('status')).toContainText('project or environment');
      await expect.poll(global).toMatchObject({ values: { model: 'mock-model', thinking: 'xhigh', toolPreset: 'read-only' } });
      const notices = page.locator('.settings-dialog .status-center');
      await expect(notices).toContainText('project or environment settings still override');
      const dismiss = notices.getByRole('button', { name: 'Close', exact: true });
      for (let remaining = await dismiss.count(); remaining > 0; remaining -= 1) await dismiss.first().click();
      await expect(defaults).toHaveScreenshot(`settings-defaults-${viewport.name}-${theme}.png`);
      await test.info().attach('settings-defaults', {
        body: await defaults.screenshot({ path: test.info().outputPath(`settings-defaults-${viewport.name}-${theme}.png`),
          animations: 'disabled', caret: 'hide' }), contentType: 'image/png',
      });
      expect((await new AxeBuilder({ page }).include('#defaults').analyze()).violations).toEqual([]);
    });
  }
}

for (const [locale, theme, width, height, modelLocked] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
  ['fr', 'light', 320, 640, true], ['en', 'dark', 390, 844, true],
  ['en', 'light', 1440, 900, true], ['fr', 'dark', 1440, 900, true],
] as const) test.describe(`composer capability and scope ${locale}/${width}${modelLocked ? ' locked model' : ''}`, () => {
  const phone = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  test('inspects effective and unavailable settings without writing or hiding the draft', async ({ page }, testInfo) => {
    const id = 'composer-scope';
    const modelId = modelLocked ? 'synthetic-no-tools-with-a-long-unbroken-model-identifier' : 'synthetic-no-tools';
    const session = { ...mockSession(id, 'Composer scope', [{ role: 'assistant', content: '[Read notes](file:notes.md)' }]),
      model: undefined, thinking: undefined, toolPreset: undefined };
    const api = await installMockApi(page, { sessions: [session], workspaceFiles: [{ path: 'notes.md', content: 'Keep source ownership.' }],
      effectiveConfiguration: { values: { model: modelId, thinking: 'low', toolPreset: 'read-only' }, provenance: {
        model: { value: modelId, scope: modelLocked ? 'environment' : 'global', source: 'synthetic model default' },
        thinking: { value: 'low', scope: 'environment', source: 'synthetic environment' },
        toolPreset: { value: 'read-only', scope: 'project', source: 'synthetic workspace defaults' },
      } },
      modelCatalog: { updatedAt: '2025-01-01T12:00:00Z', enabledScope: 'default', enabledSource: 'built-in', providers: [
        { provider: 'mock', configured: true, models: [{ key: `mock:${modelId}`, provider: 'mock', id: modelId,
          name: 'Synthetic no-tools model', source: 'published', available: true, enabled: true,
          capabilities: { toolCalls: false, imageInput: false, reasoning: false } }] },
      ] },
    });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    if (phone) await installViewportSignals(page);
    const catalogReads: Record<string, string>[] = [];
    if (modelLocked) page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/api/models') catalogReads.push(Object.fromEntries(url.searchParams));
    });
    await page.goto(`/chat/${id}?cwd=%2Fworkspace`);
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const draftText = 'Unsent composer draft — été';
    await draft.fill(draftText);
    const model = page.getByRole('combobox', { name: fr ? 'Sélectionner le modèle' : 'Select the model', exact: true });
    if (modelLocked) await expect(model).toBeDisabled();
    else {
      await expect(model).toBeEnabled();
      await model.focus();
    }
    await expect(model).toHaveAttribute('placeholder', `Auto · ${modelId}`);
    if (!phone) {
      await page.getByRole('link', { name: 'Read notes', exact: true }).click();
      await expect(page.getByRole('tab', { name: 'notes.md', selected: true })).toBeVisible();
    }
    const more = page.getByRole('button', { name: fr ? 'Plus de réglages' : 'More controls', exact: true });
    if (await more.isVisible()) await more.click();
    const options = page.locator('.composer-options-panel');
    const thinking = options.getByRole('combobox', { name: fr ? 'Niveau de réflexion' : 'Thinking level', exact: true });
    const tools = options.getByRole('combobox', { name: fr ? 'Préréglage des outils' : 'Tool preset', exact: true });
    await expect(thinking).toBeDisabled();
    await expect(thinking).toHaveValue('auto');
    await expect(thinking.locator('option:checked')).toHaveText('Auto · low');
    if (modelLocked) expect(catalogReads).toEqual([{ projectId: 'workspace-e2e' }]);
    else await expect(tools).toBeDisabled();
    await expect(tools.locator('option:checked')).toHaveText('Auto · read-only');
    const disclosure = options.getByText(fr ? 'Sources et valeurs par défaut' : 'Sources and defaults', { exact: true });
    await disclosure.press('Enter');
    await expect(tools).toBeDisabled();
    const sources = options.locator('.composer-setting-sources');
    const modelDefaults = sources.getByLabel(fr ? 'Modèle par défaut des nouvelles sessions' : 'New-session model defaults');
    if (modelLocked) await expect(modelDefaults).toHaveText(fr ? 'Modèle: environnement serveur (verrouillé)' : 'Model: server environment (locked)');
    await expect(sources).toContainText(fr ? 'environnement serveur (verrouillé)' : 'server environment (locked)');
    await expect(sources).toContainText('workspace');
    const explanation = sources.getByText(fr ? /^Outils: workspace — Le modèle sélectionné ne prend pas en charge les appels d’outils\.$/
      : /^Tools: workspace — The selected model does not support tool calls\.$/);
    await expect(explanation).toBeVisible();
    // The narrowest Sources panel is scrollable; DOM visibility does not prove the full reason is readable.
    if (width === 320) {
      await options.hover();
      await page.mouse.wheel(0, 170);
    }
    await expect(explanation).toBeInViewport({ ratio: 1 });
    if (!phone) {
      await expectComposerScopeClearance(disclosure);
      if (modelLocked) await page.screenshot({ path: testInfo.outputPath('composer-outer-focus.png'), animations: 'disabled', caret: 'hide' });
    }
    if (modelLocked) {
      await modelDefaults.press('Enter');
      const modelDetail = modelDefaults.locator('..');
      const effectiveModel = modelDetail.getByText(`Auto · ${modelId}`, { exact: true });
      await expect(effectiveModel).toBeVisible();
      await effectiveModel.scrollIntoViewIfNeeded();
      await expect(effectiveModel).toBeInViewport({ ratio: 1 });
      await expect(modelDefaults).toBeFocused();
      expect(await effectiveModel.evaluate(node => {
        const summary = node.previousElementSibling!;
        const outline = getComputedStyle(summary);
        const text = document.createRange();
        text.selectNodeContents(node);
        const outlineBottom = summary.getBoundingClientRect().bottom + parseFloat(outline.outlineWidth) + parseFloat(outline.outlineOffset);
        return node.scrollWidth <= node.clientWidth && text.getBoundingClientRect().top >= outlineBottom;
      })).toBe(true);
      await expect(modelDetail.getByRole('button', { name: fr ? 'Enregistrer ce modèle comme valeur globale'
        : 'Save current model as global default', exact: true })).toBeDisabled();
    }
    await page.screenshot({ path: testInfo.outputPath('composer-scope.png'), animations: 'disabled', caret: 'hide' });
    const reasoningDefaults = sources.getByLabel(fr ? 'Raisonnement par défaut des nouvelles sessions' : 'New-session reasoning defaults');
    await reasoningDefaults.press('Enter');
    await expect(sources.getByRole('button', { name: fr ? 'Enregistrer ce raisonnement comme valeur globale'
      : 'Save current reasoning as global default', exact: true })).toBeDisabled();
    if (phone) {
      await page.keyboard.press('Escape');
      await expect(more).toBeFocused();
      await draft.focus();
      await signals(page, { height: fr ? 370 : 505, offsetTop: 16 });
      await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'true');
    }
    const send = page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
    for (const control of [draft, send]) {
      await expect(control).toBeInViewport({ ratio: 1 });
      expect(await control.evaluate(element => {
        const box = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
    }
    await expect(draft).toHaveValue(draftText);
    if (phone) {
      await expect(draft).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('composer-reduced.png'), animations: 'disabled', caret: 'hide' });
    }
    await expect(page).toHaveURL(address);
    if (modelLocked) expect(catalogReads).toEqual([{ projectId: 'workspace-e2e' }, { projectId: 'workspace-e2e', sessionId: id }]);
    expect(api.requests.some(request => request.method !== 'GET'
      && /^\/api\/(configuration|sessions\/[^/]+$|agent\/(runs|commands))/.test(request.path))).toBe(false);
  });
});

test('blocks unreadable defaults and gives a new draft fresh inherited values without mutating its history', async ({ page }) => {
  const api = await installMockApi(page, { configurationScopes: { global: { provider: 'mock', model: 'inherited-model', thinking: 'minimal' }, project: {} } });
  await page.goto('/');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Message composer' });
  await expect(input).toBeVisible();
  await input.fill('Use the new defaults');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => api.requests.find(request => request.path === '/api/agent/runs' && request.method === 'POST')?.body)
    .toMatchObject({ model: 'inherited-model', thinking: 'minimal', settingOverrides: [] });
  await page.route('**/api/configuration/scope?**', route => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Configuration cannot be read safely.' }) }));
  await page.goto('/settings#defaults');
  const defaults = page.getByRole('heading', { name: 'Provider and model defaults' }).locator('..');
  await expect(defaults.getByRole('alert')).toBeVisible();
  await expect(defaults.getByLabel('Model', { exact: true })).toBeDisabled();
  await expect(defaults.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  expect(api.requests.filter(request => request.path === '/api/configuration/scope' && request.method === 'PATCH')).toHaveLength(0);
  await page.route('**/api/configuration/effective?**', route => route.fulfill({ status: 409, contentType: 'application/json',
    body: JSON.stringify({ error: 'Configuration cannot be read safely.' }) }));
  await closeSettings(page);
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await page.getByRole('textbox', { name: 'Message composer' }).fill('Retain this unsent draft');
  await expect(page.locator('.status-center')).toContainText('Configuration cannot be read safely.');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'Message composer' })).toHaveValue('Retain this unsent draft');
  expect(api.requests.filter(request => request.path === '/api/agent/runs' && request.method === 'POST')).toHaveLength(1);
});
