import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
import { mcpStateInventory } from './fixtures/mcp';
import { expectContrast } from './fixtures/contrast';
import { installTerminalControls } from './fixtures/terminal-controls';
import { installViewportSignals, signals } from './fixtures/viewport-signals';

// Settings is an overlay. A /new address without a workspace genuinely unmounts ChatView.
async function unmountChat(page: Page) {
  await page.evaluate(() => { history.pushState(null, '', '/new'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.locator('.chat-view')).toHaveCount(0);
}

// Match both Vite's dev filename and its exact fingerprinted production asset.
// Keep JS URL-module requests separate by resource type at each interception.
const MOBILE_STYLESHEET_URL = /\/mobile-keyboard(?:-[\w-]+)?\.css(?:[?#]|$)/u;

test('mobile stylesheet matching covers dev and production without unrelated assets', () => {
  for (const url of ['http://localhost:3080/src/hooks/mobile-keyboard.css', 'http://localhost:3080/assets/mobile-keyboard-Biz3w2xO.css', 'http://localhost:3080/assets/mobile-keyboard-AB_cd-01.css?v=1']) expect(MOBILE_STYLESHEET_URL.test(url)).toBe(true);
  for (const url of ['http://localhost:3080/assets/index.css', 'http://localhost:3080/assets/mobile-keyboard.js', 'http://localhost:3080/assets/mobile-keyboard.css.map', 'http://localhost:3080/assets/not-mobile-keyboard.css']) expect(MOBILE_STYLESHEET_URL.test(url)).toBe(false);
});

async function openNewChatFromRoot(page: Page): Promise<void> {
  const listing = page.waitForResponse(response => {
    const url = new URL(response.url());
    return response.request().method() === 'GET' && url.pathname === '/api/sessions' && url.searchParams.get('messageLimit') === '0';
  });
  await page.goto('/');
  const sessions: unknown = await (await listing).json();
  expect(Array.isArray(sessions)).toBe(true);
  if (Array.isArray(sessions) && sessions.length) await expect(page).toHaveURL(/\/chat\/[^/?]+/);
  const navigation = page.getByRole('button', { name: 'Toggle navigation', exact: true });
  await navigation.click();
  await page.getByRole('button', { name: 'Files navigation', exact: true }).click();
  await expect(page.locator('.workspace-button')).toBeVisible();
  await expect(page.locator('.workspace-button small')).not.toBeEmpty();
  const warning = page.getByRole('button', { name: /Project not trusted/i });
  if (await warning.isVisible()) {
    await warning.click();
    const dialog = page.getByRole('alertdialog', { name: 'Trust this project?' });
    await dialog.getByRole('button', { name: 'Trust project', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    // Confirmation can return to chat; New remains an action of the open drawer.
    if (await navigation.getAttribute('aria-expanded') === 'false') await navigation.click();
  }
  await page.getByRole('button', { name: 'Conversation navigation', exact: true }).click();
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => { await document.fonts.ready; });
}

async function capture(page: Page, name: string, selector = '.chat-view'): Promise<void> {
  await settle(page);
  await expect(page.locator(selector)).toHaveScreenshot(name, {
    animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.02,
  });
  // Retain the current run's actual pixels for individual read-only inspection.
  await page.locator(selector).screenshot({ path: test.info().outputPath(name), animations: 'disabled', caret: 'hide' });
}

async function captureMcp(page: Page, name: string): Promise<void> {
  const preview = page.getByRole('button', { name: 'Preview', exact: true });
  await preview.evaluate(element => {
    element.scrollIntoView({ block: 'end' });
    // Leave real scroll clearance for fractional layout rounding at the clip edge.
    element.closest('.settings-view')!.scrollBy(0, 8);
  });
  await expect(preview).toBeInViewport({ ratio: 1 });
  const paste = page.getByRole('textbox', { name: 'MCP server text', exact: true });
  await expect(paste).toBeFocused();
  await expect(paste).toBeInViewport({ ratio: 1 });
  // A tall form cannot fit the reduced modal body. Capture its native viewport,
  // not a locator crop containing occluded controls or pixels outside the scroller.
  await capture(page, name, '.settings-dialog');
}

for (const scenario of [
  { name: 'desktop-light', width: 1440, mobile: false, theme: 'light' },
  { name: 'desktop-dark', width: 1440, mobile: false, theme: 'dark' },
  { name: 'mobile-light', width: 390, mobile: true, theme: 'light' },
  { name: 'mobile-dark', width: 390, mobile: true, theme: 'dark' },
] as const) {
  test.describe(scenario.name, () => {
    test.use({ viewport: { width: scenario.width, height: 844 }, isMobile: scenario.mobile, hasTouch: scenario.mobile });
    test('keyboard signals preserve chat controls and MCP settings', async ({ page }) => {
      await page.addInitScript(theme => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({
        version: 4, theme, lastSettingsSection: 'mcp',
      })), scenario.theme);
      await installViewportSignals(page);
      const api = await installMockApi(page, {
        sessions: [mockSession('mobile-keyboard', 'Mobile keyboard', [
          { role: 'user', content: 'Keep the mobile composer usable.' },
          { role: 'assistant', content: 'Send, attachments and MCP navigation remain available.' },
        ])],
        mcpConfig: mcpStateInventory(), holdAgentRun: true,
      });
      await page.goto('/chat/mobile-keyboard?cwd=%2Fworkspace');
      if (!scenario.mobile) await expect(page.locator('.sidebar-files-slot').getByRole('region', { name: 'Workspace explorer' })).toBeVisible();
      const chat = page.locator('.chat-view');
      const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
      await composer.fill('Keyboard layout check');
      await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
      await expect(page.getByRole('combobox', { name: 'Select the model', exact: true })).toBeVisible();
      await expect(chat.getByText('Keep the mobile composer usable.', { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(chat.getByText('Send, attachments and MCP navigation remain available.', { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(composer).toBeFocused();
      await capture(page, `keyboard-expanded-${scenario.name}.png`);

      // Toolbar movement and scroll-only panning are not keyboard detection.
      await signals(page, { height: 720, offsetTop: 64 });
      await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
      await signals(page, { offsetTop: 80 }, 'scroll');
      await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
      await signals(page, { scale: 2, width: scenario.width / 2, height: 422 });
      await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
      // Zoom plus extra height loss is distinguishable from pinch alone.
      await signals(page, { scale: 1.3, width: scenario.width / 1.3, height: 350, offsetTop: 0 });
      await expect(chat).toHaveAttribute('data-mobile-keyboard', String(scenario.mobile));
      await signals(page, { scale: 1, width: scenario.width, height: 844, offsetTop: 0 });
      await signals(page, { height: 480, offsetTop: 12 });
      await expect(chat).toHaveAttribute('data-mobile-keyboard', String(scenario.mobile));
      if (scenario.mobile) {
        await expect(composer).toBeFocused();
        await expect(page.getByRole('combobox', { name: 'Select the model', exact: true })).toBeHidden();
        await expect(chat.locator('.composer-setting-scopes')).toBeHidden();
        await expect(chat.getByRole('button', { name: 'More conversation actions' })).toBeHidden();
        const send = page.getByRole('button', { name: 'Send', exact: true });
        await expect(send).toBeVisible();
        const actionRoles = await send.evaluate(button => {
          const style = getComputedStyle(button), probe = document.createElement('span');
          probe.style.backgroundColor = style.getPropertyValue('--accent');
          probe.style.color = style.getPropertyValue('--on-accent');
          document.body.append(probe);
          const expected = getComputedStyle(probe);
          const matches = { background: style.backgroundColor === expected.backgroundColor, foreground: style.color === expected.color };
          probe.remove(); return matches;
        });
        expect(actionRoles).toEqual({ background: true, foreground: true });
        await expectContrast(send);
        await expect(page.locator('button').and(page.getByRole('button', { name: 'Add images', exact: true }))).toBeVisible();
        const form = await chat.locator('.input-container').boundingBox();
        expect(form).not.toBeNull();
        expect(form!.y + form!.height).toBeLessThanOrEqual(493);
        const terminal = page.getByRole('button', { name: 'Open workspace terminal', exact: true });
        await expect(terminal).toBeVisible();
        const utility = await terminal.boundingBox();
        expect(utility!.width).toBeGreaterThanOrEqual(44); expect(utility!.height).toBeGreaterThanOrEqual(44);
        expect(utility!.x).toBeGreaterThanOrEqual(form!.x); expect(utility!.y).toBeGreaterThanOrEqual(form!.y);
        expect(utility!.x + utility!.width).toBeLessThanOrEqual(form!.x + form!.width);
        expect(utility!.y + utility!.height).toBeLessThanOrEqual(form!.y + form!.height);
        expect(await composer.evaluate(element => Number.parseFloat(getComputedStyle(element.closest('form')!).paddingBottom))).toBeGreaterThanOrEqual(12);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(scenario.width);
        await capture(page, `keyboard-collapsed-${scenario.name}.png`);
        const accessibility = await new AxeBuilder({ page }).include('.input-container')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        expect(accessibility.violations).toEqual([]);

        // The focused model field must never be hidden by chrome collapse.
        await signals(page, { height: 844, offsetTop: 0 });
        const model = page.getByRole('combobox', { name: 'Select the model', exact: true });
        await model.focus(); await signals(page, { height: 480 });
        await expect(model).toBeVisible(); await expect(model).toBeFocused();
        await composer.focus();
      }
      // Reflow preserves the exact draft; only the explicit Enter starts a run.
      await expect(composer).toHaveValue('Keyboard layout check');
      expect(api.requests.some(request => request.path === '/api/agent/runs' && request.method === 'POST')).toBe(false);
      await composer.press('Enter');
      await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
      await composer.fill('Queued keyboard check');
      await expect(page.getByRole('button', { name: 'Queue', exact: true })).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Queue mode', exact: true })).toBeVisible();
      await composer.fill('/mcp'); await page.getByRole('button', { name: 'Queue', exact: true }).click();
      await expect(page).toHaveURL(/\/settings#mcp$/);
      await expect(page.locator('.app[inert] .chat-view')).toHaveAttribute('data-mobile-keyboard', 'false');
      await expect.poll(() => page.evaluate(() => window.__mobileKeyboard.listeners)).toBe(0);
      expect(api.requests.filter(request => request.path === '/api/agent/runs' && request.method === 'POST')).toHaveLength(1);
      expect(api.requests.some(request => request.path.endsWith('/stop') || request.path.endsWith('/queue'))).toBe(false);
      // CSS is chat-local; MCP paste and administration stay focusable/scrollable.
      if (scenario.mobile) await page.setViewportSize({ width: scenario.width, height: 480 });
      await page.locator('.mcp-import-panel > summary').click();
      const paste = page.getByRole('textbox', { name: 'MCP server text', exact: true });
      await paste.fill('https://docs.example.test/mcp');
      await expect(paste).toBeFocused();
      await expect(page.getByRole('button', { name: 'Preview', exact: true })).toBeVisible();
      await captureMcp(page, `keyboard-mcp-${scenario.name}.png`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(scenario.width);
      await page.goto('/chat/mobile-keyboard?cwd=%2Fworkspace');
      await expect.poll(() => page.evaluate(() => window.__mobileKeyboard.listeners)).toBe(2);
    });
  });
}

test.describe('lazy stylesheet lifecycle in real ChatView', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  for (const outcome of ['ready', 'blur', 'unmount', 'failed'] as const) {
    test(`delayed mobile styles ${outcome} never publish stale compact layout`, async ({ page }) => {
      await installViewportSignals(page);
      await installMockApi(page, { sessions: [mockSession('styles', 'Lazy styles')] });
      let requested = 0;
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      await page.route(MOBILE_STYLESHEET_URL, async route => {
        // Vite's URL module is JS; only hold the actual stylesheet request.
        if (route.request().resourceType() !== 'stylesheet') { await route.continue(); return; }
        requested++;
        await held;
        if (outcome === 'failed') await route.abort('failed');
        else await route.continue();
      });
      await page.goto('/chat/styles?cwd=%2Fworkspace');
      const chat = page.locator('.chat-view');
      const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
      await composer.fill('Keep focus and geometry current while styles load.');
      await signals(page, { height: 710 }); expect(requested).toBe(0);
      await signals(page, { height: 480 });
      await expect.poll(() => requested).toBe(1);
      await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
      await expect(page.getByRole('combobox', { name: 'Select the model', exact: true })).toBeVisible();
      await expect(composer).toBeFocused();
      await signals(page, { height: 430, offsetTop: 17 });
      // Removing a link cancels ownership, not necessarily Chromium's network
      // fetch. Wait for either terminal event, then check DOM/state/focus below.
      const complete = new Promise<void>(resolve => {
        const done = (request: Request) => {
          if (request.resourceType() !== 'stylesheet' || !MOBILE_STYLESHEET_URL.test(request.url())) return;
          page.off('requestfailed', done); page.off('requestfinished', done); resolve();
        };
        page.on('requestfailed', done); page.on('requestfinished', done);
      });
      if (outcome === 'blur') {
        await composer.evaluate(element => element.blur());
        // Flush the observer's coalesced focusout measurement before releasing
        // the held stylesheet. A late network finish must not reinstall it.
        await signals(page, {}, 'scroll');
        await expect(page.locator('link[rel="stylesheet"][href*="/mobile-keyboard"]')).toHaveCount(0);
      }
      if (outcome === 'unmount') {
        await composer.fill('/mcp'); await page.getByRole('button', { name: 'Send', exact: true }).click();
        await expect(page).toHaveURL(/\/settings#mcp$/);
        await expect(page.locator('.app[inert] .chat-view')).toHaveCount(1);
        await unmountChat(page);
      }
      release(); await complete;
      if (outcome === 'ready') {
        await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
        const loadedUrl = await page.locator('link[rel="stylesheet"][href*="/mobile-keyboard"]').getAttribute('href');
        expect(loadedUrl).not.toBeNull(); expect(MOBILE_STYLESHEET_URL.test(loadedUrl!)).toBe(true);
        await expect(chat).toHaveCSS('height', '430px'); await expect(chat).toHaveCSS('top', '17px');
        await expect(composer).toBeFocused();
        await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
      } else if (outcome !== 'unmount') {
        await signals(page, { height: 420 });
        await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
        await expect(page.getByRole('combobox', { name: 'Select the model', exact: true })).toBeVisible();
        if (outcome === 'failed') {
          await expect(composer).toBeFocused(); expect(requested).toBe(1);
          await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
        } else await expect(composer).not.toBeFocused();
      }
      if (outcome !== 'ready') {
        await expect(page.locator('link[rel="stylesheet"][href*="/mobile-keyboard"]')).toHaveCount(0);
      }
      if (outcome === 'unmount') {
        await expect.poll(() => page.evaluate(() => window.__mobileKeyboard.listeners)).toBe(0);
        await page.goBack();
        await expect(page).toHaveURL(/\/settings#mcp$/);
        await page.locator('.mcp-import-panel > summary').click();
        const paste = page.getByRole('textbox', { name: 'MCP server text', exact: true });
        await paste.fill('https://docs.example.test/mcp'); await expect(paste).toBeFocused();
      }
    });
  }
});

for (const [locale, theme, width] of [['fr', 'light', 320], ['en', 'dark', 390]] as const) test.describe(`side keyboard ${locale}-${theme}`, () => {
  test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
  test('keeps the active side draft and Stop inside the reduced visual viewport', async ({ page }) => {
    await installViewportSignals(page);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { locale, theme });
    const fr = locale === 'fr', parent = mockSession('keyboard-parent', 'Keyboard parent');
    const side = mockSession('keyboard-side', fr ? 'Lecture latérale' : 'Side reading', [
      { role: 'assistant', content: fr ? 'Réponse enregistrée.' : 'Saved answer.' },
    ]);
    const api = await installMockApi(page, { sessions: [parent] });
    const member = { id: side.id, title: side.title, updatedAt: side.updatedAt };
    await page.route('**/api/sessions/keyboard-parent/side-chats', route => route.fulfill({ json: [
      ...Array.from({ length: 5 }, (_, i) => ({ ...member, id: `other-${i}`, title: `Another long review title ${i + 1}` })), member,
    ] }));
    await page.route('**/api/agent/sessions/keyboard-side/state?*', route => route.fulfill({ json: {
      sessionId: side.id, lastSequence: 0, session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
      run: { id: 'held-side-run', sessionId: side.id, cwd: parent.cwd, provider: 'mock', phase: 'streaming', steerQueue: [], followUpQueue: [], lastSequence: 0 },
    } }));
    await page.route('**/api/agent/sessions/keyboard-side/events?*', route => route.fulfill({ contentType: 'text/event-stream',
      body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`,
    }));
    await page.goto('/chat/keyboard-parent?cwd=%2Fworkspace&side=keyboard-side');
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message' });
    const stop = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
    const value = (fr ? 'Brouillon latéral non envoyé.\n' : 'Unsent side draft.\n').repeat(5);
    await draft.fill(value); await expect(stop).toBeVisible();
    const selected = pane.getByRole('button', { name: side.title, pressed: true, exact: true });
    const closeTab = pane.getByRole('button', { name: fr ? 'Fermer cet onglet latéral' : 'Close this side tab', exact: true });
    const newTab = pane.getByRole('button', { name: fr ? 'Nouveau chat latéral' : 'New side chat', exact: true });
    for (const action of [selected, closeTab, newTab]) await expect(action).toBeInViewport({ ratio: 1 });
    expect((await selected.boundingBox())!.y).toBe((await newTab.boundingBox())!.y);
    await signals(page, { height: 370, offsetTop: 16 });
    await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'true');
    const inside = (control: typeof draft) => control.evaluate(element => {
      const box = element.getBoundingClientRect(), viewport = window.visualViewport!;
      return box.top >= viewport.offsetTop && box.bottom <= viewport.offsetTop + viewport.height
        && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    await expect.poll(() => inside(draft)).toBe(true); await expect.poll(() => inside(stop)).toBe(true);
    for (const action of [selected, closeTab, newTab]) await expect.poll(() => inside(action)).toBe(true);
    await expect(draft).toBeFocused(); await expect(draft).toHaveValue(value);
    const log = pane.getByRole('log');
    const [reading, reply] = await Promise.all([log.boundingBox(), log.getByText(side.messages[0]!.content, { exact: true }).boundingBox()]);
    expect(reading!.height).toBeGreaterThanOrEqual(24);
    expect(reply!.y + reply!.height).toBeLessThanOrEqual(reading!.y + reading!.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`side-keyboard-${locale}-${theme}.png`), animations: 'disabled', caret: 'hide' });
    await signals(page, { height: 844, offsetTop: 0 });
    await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'false');
    await expect.poll(async () => (await pane.boundingBox())!.height).toBeGreaterThan(700);
    await expect(draft).toHaveValue(value);
    expect(api.requests.some(request => /\/api\/agent\/runs(?:\/.*)?$/.test(request.path) && request.method === 'POST')).toBe(false);
  });
});

for (const [locale, theme, width] of [['fr', 'light', 320], ['en', 'dark', 390]] as const) test.describe(`retry keyboard ${locale}`, () => {
  test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
  test('keeps the transcript, draft and targeted Stop inside the reduced viewport during retry', async ({ context, page }, testInfo) => {
    await installViewportSignals(page);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { locale, theme });
    const fr = locale === 'fr';
    const session = mockSession('keyboard-retry', fr ? 'Revue' : 'Review');
    const api = await installMockApi(page, { sessions: [session], holdAgentRun: true });
    await page.goto('/chat/keyboard-retry?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const stop = page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true });
    await draft.fill(fr ? 'Vérifier le projet' : 'Review the project');
    await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).tap();
    await expect(stop).toBeVisible();
    const value = (fr ? 'Brouillon non envoyé.\n' : 'Unsent draft.\n').repeat(8);
    await draft.fill(value);
    const marker = fr ? 'Fin du diagnostic.' : 'End of diagnostic.';
    const diagnostic = `${'temporary-provider-overload '.repeat(60)}${marker}`;
    api.setRunPhase(session.id, 'streaming', { retry: { attempt: 2, max: 3, delayMs: 1_000,
      message: diagnostic, scheduledAt: '2026-10-01T12:00:00.000Z' } });
    const detail = page.locator('.retry-status span');
    await expect(detail).toHaveText(diagnostic);
    const expanded = (await detail.boundingBox())!.height;
    await signals(page, { height: 370, offsetTop: 16 });
    const chat = page.locator('.chat-view');
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
    await expect(chat).toHaveCSS('height', '370px');
    await page.screenshot({ path: testInfo.outputPath('retry-keyboard.png'), animations: 'disabled', caret: 'hide' });
    const log = page.getByRole('log');
    expect((await log.boundingBox())!.height).toBeGreaterThanOrEqual(64);
    for (const control of [draft, stop]) expect(await control.evaluate(element => {
      const box = element.getBoundingClientRect(), viewport = visualViewport!;
      return box.top >= viewport.offsetTop && box.bottom <= viewport.offsetTop + viewport.height
        && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue(value);
    const notice = page.locator('.pwa-status');
    const address = page.url();
    await context.setOffline(true);
    try {
      await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
      await expect(draft).toHaveValue(value);
      await expect(draft).toBeFocused();
      await expect(detail).toHaveText(diagnostic);
      await signals(page, { height: 844, offsetTop: 0 });
      await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
      await expect(notice).toBeInViewport({ ratio: 1 });
      const input = (await page.locator('.input-container').boundingBox())!;
      expect(input.y + input.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
      await expect(draft).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('retry-restored-offline.png'), animations: 'disabled', caret: 'hide' });
    } finally { await context.setOffline(false); }
    await expect(notice).toHaveCount(0);
    await expect(page).toHaveURL(address);
    await expect(draft).toBeFocused();
    expect((await detail.boundingBox())!.height).toBe(expanded);
    await stop.focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: fr ? 'Ajouter' : 'Queue', exact: true })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(stop).toBeFocused();
    const files = page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    await files.focus();
    await expect(files).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(detail).toBeFocused();
    await page.keyboard.press('End');
    await expect.poll(() => detail.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(1);
    await expect(detail).toHaveText(diagnostic);
    await expect(draft).toHaveValue(value);
    expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
    expect(api.requests.some(request => request.method === 'POST' && request.path.endsWith('/stop'))).toBe(false);
  });
});

for (const [locale, theme, width, height, reduced] of [
  ['fr', 'light', 320, 640, 400], ['en', 'dark', 390, 844, 505],
] as const) test.describe(`dock keyboard ${locale}`, () => {
  test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });
  test('keeps the editor above the terminal when the visual viewport shrinks', async ({ page }, testInfo) => {
    await installViewportSignals(page);
    const terminal = await installTerminalControls(page);
    const executions: string[] = [];
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(pathname)) executions.push(pathname);
    });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const fr = locale === 'fr';
    await page.goto('/');
    await page.locator('.mobile-menu').tap();
    await page.getByRole('button', { name: fr ? 'Nouvelle conversation' : 'New chat', exact: true }).tap();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const send = page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
    const value = fr ? 'Brouillon — été' : 'Unsent draft — summer';
    await draft.fill(value);
    const address = page.url();
    await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).tap();
    const dock = page.getByRole('region', { name: 'Terminal', exact: true });
    await expect(dock.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    const xterm = await dock.locator('.xterm').elementHandle();
    await dock.getByRole('button', { name: fr ? 'Déplacer le terminal dans le dock inférieur' : 'Move terminal to lower dock' }).tap();
    const dockTop = (await dock.boundingBox())!.y;
    await draft.tap();
    await signals(page, { height: reduced, offsetTop: 16 });
    const chat = page.locator('.chat-view');
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
    await expect(chat).toHaveCSS('height', `${reduced}px`);
    await page.screenshot({ path: testInfo.outputPath('dock-keyboard.png'), animations: 'disabled', caret: 'hide' });
    const attach = page.locator('.attach-button');
    for (const control of [draft, send, attach]) expect(await control.evaluate(element => {
      const box = element.getBoundingClientRect(), viewport = visualViewport!;
      return box.top >= viewport.offsetTop && box.bottom <= viewport.offsetTop + viewport.height
        && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue(value);
    await signals(page, { height, offsetTop: 0 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
    expect((await dock.boundingBox())!.y).toBe(dockTop);
    expect(await xterm?.evaluate(element => element.isConnected)).toBe(true);
    await expect(dock.locator('.xterm-rows')).toContainText('TERMINAL_CONTROLS_READY');
    await expect(draft).toHaveValue(value);
    await expect(page).toHaveURL(address);
    expect(terminal.counts()).toMatchObject({ created: 1, deleted: 0 });
    expect(terminal.input).toEqual([]);
    expect(executions).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('dock-keyboard-restored.png'), animations: 'disabled', caret: 'hide' });
  });
});

test.describe('real product and disposable server', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('rotation, focus and closing signals use an orientation-specific baseline', async ({ page }) => {
    await installViewportSignals(page);
    await openNewChatFromRoot(page);
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    const chat = page.locator('.chat-view');
    await composer.fill('Rotation check');
    await signals(page, { height: 480 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => window.dispatchEvent(new Event('orientationchange')));
    await signals(page, { width: 844, height: 220 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
    await signals(page, { height: 200 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
    await composer.evaluate(element => element.blur());
    await signals(page, { height: 390 });
    await composer.focus(); await signals(page, { height: 210 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
    await composer.evaluate(element => { (element as HTMLTextAreaElement).readOnly = true; });
    await signals(page, { height: 210 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
    await composer.evaluate(element => { (element as HTMLTextAreaElement).readOnly = false; element.setAttribute('inputmode', 'none'); });
    await signals(page, { height: 210 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
  });
  test('integrated keyboard response does not require intercepted API fixtures', async ({ page }) => {
    const workspaceResponse = await page.request.get('/api/workspaces/default');
    expect(workspaceResponse.status()).toBe(200);
    const workspace = await workspaceResponse.json();
    const restored = await page.request.post('/api/sessions', { data: { cwd: workspace.cwd, title: 'Keyboard root restoration fixture' } });
    expect(restored.status()).toBe(201);
    await page.addInitScript(() => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({
      version: 4, theme: 'light',
    })));
    await installViewportSignals(page);
    const messagesPosted: string[] = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (request.method() === 'POST' && (path === '/api/sessions' || path === '/api/agent/runs')) messagesPosted.push(path);
    });
    await openNewChatFromRoot(page);
    const draftAddress = new URL(page.url());
    expect(decodeURIComponent(draftAddress.pathname)).toMatch(/^\/chat\/draft:/);
    expect(draftAddress.searchParams.get('cwd')).toBe(workspace.cwd);
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('Native keyboard signals are simulated, not an OS keyboard.');
    await signals(page, { height: 470 });
    await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'true');
    await expect(composer).toBeFocused();
    const send = page.getByRole('button', { name: 'Send', exact: true });
    await expect(send).toBeInViewport({ ratio: 1 });
    await send.click({ trial: true });
    await expect(page.locator('button').and(page.getByRole('button', { name: 'Add images', exact: true }))).toBeVisible();
    const form = await page.locator('.input-container').boundingBox();
    expect(form).not.toBeNull();
    expect(form!.y + form!.height).toBeLessThanOrEqual(470);
    await capture(page, 'keyboard-live-root-mobile-light.png');
    await signals(page, { height: 844 });
    await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'false');
    await expect(composer).toHaveValue('Native keyboard signals are simulated, not an OS keyboard.');
    await composer.fill('/mcp'); await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page).toHaveURL(/\/settings#mcp$/);
    await expect.poll(() => page.evaluate(() => window.__mobileKeyboard.listeners)).toBe(0);
    await page.setViewportSize({ width: 390, height: 480 });
    await page.locator('.mcp-import-panel > summary').click();
    const paste = page.getByRole('textbox', { name: 'MCP server text', exact: true });
    await expect(paste).toBeVisible();
    await paste.fill('https://docs.example.test/mcp');
    await expect(paste).toBeFocused();
    await captureMcp(page, 'keyboard-live-mcp-mobile-light.png');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(messagesPosted).toEqual([]);
  });
});

// Additional reviewer guards use the accepted singular extensionRequest wire.
// Original six journeys / twelve captures and four asset cases remain intact.
test.describe('exact accepted eager interaction fields', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  for (const kind of ['input', 'editor', 'custom-input', 'custom-textarea'] as const) {
    test(`keyboard focus includes original eager ${kind} field`, async ({ page }) => {
      await installViewportSignals(page);
      await installMockApi(page, {
        sessions: [mockSession('plain-field', 'Plain field')], holdAgentRun: true,
        extensionInteraction: {
          id: 'plain-field-request', kind: kind.startsWith('custom') ? 'custom' : kind as 'input' | 'editor',
          title: 'Plain DOM approval', createdAt: '2025-01-01T12:00:00.000Z',
          ...(kind.startsWith('custom') ? { fields: [{ name: 'plain', label: 'Plain editable field', type: kind === 'custom-input' ? 'text' as const : 'textarea' as const }] } : {}),
        },
      });
      await page.goto('/chat/plain-field?cwd=%2Fworkspace');
      const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
      await composer.fill('Open accepted eager approval');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Plain DOM approval' });
      const editable = dialog.getByRole('textbox');
      await editable.fill('Original plain DOM field remains editable');
      await signals(page, { height: 480 });
      await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'true');
      await expect(editable).toBeFocused(); await expect(editable).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
      await signals(page, { height: 844 });
      await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'false');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toHaveCount(0); await expect(composer).toBeFocused();
    });
  }
});

test.describe('exact mobile session lifetime', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('pending real stylesheet ownership retires on same-component new chat navigation', async ({ page }) => {
    await installViewportSignals(page);
    await installMockApi(page, { sessions: [mockSession('retire', 'Retire styles')] });
    const releases: Array<() => void> = [];
    await page.route(MOBILE_STYLESHEET_URL, async route => {
      if (route.request().resourceType() !== 'stylesheet') { await route.continue(); return; }
      await new Promise<void>(resolve => releases.push(resolve)); await route.continue();
    });
    await page.goto('/chat/retire?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('Pending old session styles'); await signals(page, { height: 480 });
    await expect.poll(() => releases.length).toBe(1);
    await page.evaluate(() => { (window as unknown as { oldMobileLink: Element | null }).oldMobileLink = document.querySelector('link[rel="stylesheet"][href*="/mobile-keyboard"]'); });
    await page.keyboard.press('Control+Shift+O');
    await expect(page).toHaveURL(/\/chat\/draft/);
    await expect.poll(() => page.evaluate(() => (window as unknown as { oldMobileLink: Element }).oldMobileLink.isConnected)).toBe(false);
    releases[0]!(); await signals(page, { height: 430, offsetTop: 19 });
    await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'false');
    for (const release of releases) release();
  });
});

test.describe('exact compact composer and retry guards', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('failed asset retries only after a closed sample and fresh eligible focus, then cleans document styles', async ({ page }) => {
    await installViewportSignals(page);
    await installMockApi(page, { sessions: [mockSession('retry-styles', 'Retry styles')] });
    let requested = 0;
    await page.route(MOBILE_STYLESHEET_URL, async route => {
      if (route.request().resourceType() !== 'stylesheet') { await route.continue(); return; }
      requested++; if (requested === 1) await route.abort('failed'); else await route.continue();
    });
    await page.goto('/chat/retry-styles?cwd=%2Fworkspace');
    const before = await page.evaluate(() => [document.documentElement.className, document.documentElement.getAttribute('style'), document.body.className, document.body.getAttribute('style')]);
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    const chat = page.locator('.chat-view');
    await composer.fill('Explicit retry intent'); await signals(page, { height: 480 });
    await expect.poll(() => requested).toBe(1);
    await expect(page.locator('link[rel="stylesheet"][href*="/mobile-keyboard"]')).toHaveCount(0);
    for (const height of [440, 450, 460, 470]) await signals(page, { height });
    expect(requested).toBe(1); await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
    await composer.evaluate(element => element.blur()); await signals(page, { height: 844 });
    await composer.focus(); await signals(page, { height: 480 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true'); expect(requested).toBe(2);
    await composer.evaluate(element => element.blur()); await signals(page, { height: 844 });
    await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false'); await expect(chat).not.toHaveAttribute('style', /--mobile-keyboard/);
    await composer.fill('/mcp'); await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page).toHaveURL(/\/settings#mcp$/);
    await expect(page.locator('.app[inert] .chat-view')).toHaveCount(1);
    await expect(page.locator('link[rel="stylesheet"][href*="/mobile-keyboard"]')).toHaveCount(0);
    expect(await page.evaluate(() => [document.documentElement.className, document.documentElement.getAttribute('style'), document.body.className, document.body.getAttribute('style')])).toEqual(before);
  });
  test('compact Mod+Enter keeps newline and IME, attachment submission and actual Stop available', async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, sendMode: 'mod-enter' })));
    await installViewportSignals(page);
    const api = await installMockApi(page, { sessions: [mockSession('compact-send', 'Compact send')], holdAgentRun: true });
    await page.goto('/chat/compact-send?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('Line one'); await signals(page, { height: 480 });
    await expect(page.locator('.chat-view')).toHaveAttribute('data-mobile-keyboard', 'true');
    await composer.press('Enter'); await expect(composer).toHaveValue('Line one\n');
    await composer.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, bubbles: true });
    await expect(composer).toHaveValue('Line one\n');
    expect(api.requests.filter(request => request.path === '/api/agent/runs' && request.method === 'POST')).toHaveLength(0);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=', 'base64');
    await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'compact.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('img', { name: 'compact.png' })).toBeVisible();
    await expect(page.locator('button').and(page.getByRole('button', { name: 'Add images', exact: true }))).toBeVisible();
    await composer.press('Control+Enter');
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
    expect(api.requests.find(request => request.path === '/api/agent/runs' && request.method === 'POST')?.body).toMatchObject({ blocks: expect.arrayContaining([expect.objectContaining({ type: 'image', name: 'compact.png' })]) });
    const parked = 'Keep this multiline draft.\n'.repeat(14);
    await composer.fill(parked);
    await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'parked.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('img', { name: 'parked.png' })).toBeVisible();
    await composer.focus();
    await signals(page, { height: 350, offsetTop: 16 });
    for (const control of [composer, page.locator('.composer-submit'), page.getByRole('button', { name: 'Stop model', exact: true }),
      page.getByRole('button', { name: 'Remove parked.png', exact: true })]) {
      expect(await control.evaluate(element => {
        const box = element.getBoundingClientRect(), view = visualViewport!;
        return box.top >= view.offsetTop && box.bottom <= view.offsetTop + view.height
          && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
    }
    await expect(composer).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('compact-attached-draft.png'), animations: 'disabled', caret: 'hide' });
    await page.getByRole('button', { name: 'Stop model', exact: true }).click();
    await expect(composer).toHaveValue(parked);
    await expect(page.getByRole('img', { name: 'parked.png' })).toBeVisible();
    await expect.poll(() => api.requests.filter(request => request.path.endsWith('/stop') && request.method === 'POST').length).toBe(1);
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeHidden();
  });
});
