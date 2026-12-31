import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
import { closeSettings, openLanguageSettings } from './fixtures/settings-navigation';

for (const [locale, width] of [['en', 1440], ['fr', 320]] as const) test.describe(`Conversation row menu ${locale}/${width}`, () => {
  const phone = width === 320;
  test.use({ viewport: { width, height: phone ? 640 : 900 }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });

  test('anchors on desktop or opens a phone sheet without leaking dismissal', async ({ page }) => {
    const title = 'Conversation with a deliberately long title — dossier Orchid and repeated workspace details';
    const names = phone ? { rail: 'Navigation principale', nav: 'Afficher ou masquer la navigation', composer: 'Zone de rédaction',
      menu: 'Actions de conversation', send: 'Envoyer', stop: 'Arrêter le modèle', cancel: 'Annuler' }
      : { rail: 'Main navigation', nav: 'Toggle navigation', composer: 'Message composer', menu: 'Conversation actions',
        send: 'Send', stop: 'Stop model', cancel: 'Cancel' };
    await page.addInitScript(locale => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false }));
    }, locale);
    const api = await installMockApi(page, { sessions: [mockSession('long-menu-title', title)], holdAgentRun: true });
    await page.goto('/chat/long-menu-title?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: names.composer, exact: true });
    await composer.fill('Hold this conversation');
    await page.getByRole('button', { name: names.send, exact: true }).press('Enter');
    const stop = page.getByRole('button', { name: names.stop, exact: true });
    await expect(stop).toBeVisible();
    await composer.fill('Keep this unsent draft');
    const nav = page.getByRole('button', { name: names.nav, exact: true });
    if (phone) await nav.tap();
    const rail = page.getByRole(phone ? 'dialog' : 'complementary', { name: names.rail, exact: true });
    const row = rail.locator('.sidebar-nav li.active');
    await expect(row.locator('.session-title-text')).toHaveText(title);
    const trigger = row.getByRole('button', { name: names.menu, exact: true });
    const menu = rail.getByRole('menu', { name: names.menu, exact: true });
    await row.getByRole('link').focus();
    await page.keyboard.press('Tab');
    await expect(trigger).toBeFocused();
    await trigger.press('Enter');
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    if (phone) {
      expect(box.x).toBe(0);
      expect(box.width).toBe(width);
      expect(box.y + box.height).toBe(640);
      await expect(menu.getByText(title, { exact: true })).toBeVisible();
      const cancel = menu.getByRole('menuitem', { name: names.cancel, exact: true });
      await page.keyboard.press('End'); await expect(cancel).toBeFocused();
      for (const item of await menu.getByRole('menuitem').all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.touchscreen.tap(309, 70); // Over the outer drawer backdrop, not the sheet.
      await expect(menu).toBeHidden(); await expect(rail).toBeVisible(); await expect(trigger).toBeFocused();
      await trigger.tap(); await expect(menu).toBeVisible();
      await cancel.tap(); await expect(menu).toBeHidden(); await expect(trigger).toBeFocused();
      await trigger.press('Enter');
      await expect(menu.locator('[role="menuitem"]:not(:disabled)').first()).toBeFocused();
      await page.keyboard.press('End'); await expect(cancel).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(menu).toBeHidden(); await expect(trigger).toBeFocused();
      await expect(rail).toBeVisible();
      await trigger.tap(); await expect(menu).toBeVisible();
    } else {
      const anchor = (await trigger.boundingBox())!;
      expect(Math.abs(box.x + box.width - anchor.x - anchor.width)).toBeLessThan(2);
      expect(box.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
      await expect(menu.getByRole('menuitem', { name: names.cancel, exact: true })).toBeHidden();
    }
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden(); await expect(trigger).toBeFocused();
    if (phone) {
      await expect(rail).toBeVisible();
      // Exercise Escape before the queued popover toggle event, not only after focus has moved.
      const early = await trigger.evaluate(button => {
        button.click();
        const layer = document.getElementById(button.getAttribute('popovertarget')!)!;
        const opened = layer.matches(':popover-open');
        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        return { opened, closed: !layer.matches(':popover-open') };
      });
      expect(early).toEqual({ opened: true, closed: true });
      await expect(trigger).toBeFocused();
      await page.keyboard.press('Escape'); await expect(nav).toBeFocused();
    }
    await expect(composer).toHaveValue('Keep this unsent draft');
    await expect(stop).toBeVisible();
    await expect(page).toHaveURL(/\/chat\/long-menu-title\?cwd=%2Fworkspace$/);
    expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
    expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);
  });
});

test('rail letter actions mark unread and fork the exact saved source without sending', async ({ page }) => {
  const source = mockSession('rail-source', 'Rail source', [{ role: 'user', content: 'Persisted source turn' }]);
  const api = await installMockApi(page, { sessions: [source, mockSession('rail-destination', 'Destination')] });
  await page.goto('/chat/rail-destination?cwd=%2Fworkspace');
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  const row = page.locator('.sidebar-nav li[data-sidebar-session="rail-source"]');
  const open = async () => {
    await row.hover();
    await row.getByRole('button', { name: 'Conversation actions', exact: true }).press('Enter');
  };
  await open();
  const unread = page.getByRole('menuitem', { name: 'Mark as unread', exact: true });
  await expect(unread).toHaveAttribute('aria-keyshortcuts', 'U');
  await unread.press('u');
  const status = row.getByRole('img', { name: 'Unread activity', exact: true });
  await expect(status).toBeVisible();
  await page.reload();
  await expect(status).toBeVisible();
  await composer.fill('Draft untouched by rail actions');
  await open();
  await page.getByRole('menuitem', { name: 'Fork', exact: true }).press('f');
  await expect(page).toHaveURL(/\/chat\/e2e-session-\d+\?cwd=%2Fworkspace$/);
  await expect(page.getByText('Persisted source turn', { exact: true })).toBeVisible();
  expect(api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/fork')).map(request => request.path))
    .toEqual(['/api/sessions/rail-source/fork']);
  expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')).toBe(false);
  await row.getByRole('link').click();
  await expect(status).toHaveCount(0);
  await page.getByRole('link', { name: /Destination/ }).click();
  await expect(composer).toHaveValue('Draft untouched by rail actions');
});

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`Sidebar search targets ${locale} ${width} ${theme}`, () => {
  const touch = width < 400, fr = locale === 'fr';
  test.use({ viewport: { width, height: 844 }, isMobile: touch, hasTouch: touch, colorScheme: theme });
  test('keeps search and refresh separate without leaving the conversation', async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime(new Date('2026-10-01T12:00:00.000Z'));
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const title = fr ? 'Revue du checkout' : 'Checkout review';
    const hitTitle = fr ? 'Orchid en revue' : 'Orchid review notes';
    const excerpt = fr ? 'Contexte Orchid — été' : 'Orchid details — été';
    const api = await installMockApi(page, { sessions: [mockSession('search-targets', title), mockSession('search-neighbor', hitTitle)] });
    await page.route('**/api/sessions/search?*', route => {
      if (new URL(route.request().url()).searchParams.get('q') !== 'Orchid') return route.fallback();
      const common = { sessionId: 'search-neighbor', title: hitTitle, cwd: '/workspace', updatedAt: '2026-10-01T10:00:00.000Z' };
      return route.fulfill({ json: { query: 'Orchid', count: 2, results: [
        { ...common, field: 'title', excerpt: hitTitle, matchStart: 0, matchLength: 6 },
        { ...common, field: 'content', messageId: 'exact-entry', excerpt, matchStart: excerpt.indexOf('Orchid'), matchLength: 6 },
      ] } });
    });
    await page.goto('/chat/search-targets?cwd=%2Fworkspace');
    if (touch) await page.getByRole('button', { name: fr ? 'Afficher ou masquer la navigation' : 'Toggle navigation', exact: true }).tap();
    await page.getByRole('button', { name: fr ? 'Rechercher dans les conversations' : 'Search conversations', exact: true }).press('Enter');
    const row = page.locator('.session-search');
    const search = row.getByRole('searchbox');
    const refresh = row.getByRole('button', { name: fr ? 'Actualiser les conversations' : 'Refresh conversations', exact: true });
    const selected = page.locator('.sidebar-nav li.active');
    await expect(selected).toContainText(title);
    for (const control of [search, refresh]) await expect(control).toBeInViewport({ ratio: 1 });
    const input = (await search.boundingBox())!, button = (await refresh.boundingBox())!;
    expect(input.x + input.width).toBeLessThanOrEqual(button.x);
    await page.screenshot({ path: testInfo.outputPath('sidebar.png'), animations: 'disabled', caret: 'hide' });
    if (touch) for (const box of [input, button]) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/sessions'
      && response.request().method() === 'GET' && response.ok());
    if (touch) await refresh.tap(); else await refresh.press('Enter');
    await refreshed;
    await expect(selected).toContainText(title);
    await expect(page).toHaveURL(/\/chat\/search-targets\?cwd=%2Fworkspace$/);
    const global = page.waitForRequest(request => {
      const url = new URL(request.url());
      return url.pathname === '/api/sessions/search' && url.searchParams.get('scope') === 'all';
    });
    await search.fill('Orchid');
    await global;
    await expect(selected).toBeHidden();
    const hits = page.locator('.search-results').getByRole('link');
    await expect(hits).toHaveCount(2);
    const titleHit = hits.nth(0), contentHit = hits.nth(1);
    await expect(titleHit).toHaveAttribute('href', '/chat/search-neighbor?cwd=%2Fworkspace');
    await expect(contentHit).toHaveAttribute('href', '/chat/search-neighbor?cwd=%2Fworkspace#exact-entry');
    await page.screenshot({ path: testInfo.outputPath('sidebar-search-results.png'), animations: 'disabled', caret: 'hide' });
    await expect(titleHit.locator('strong')).toHaveText(hitTitle);
    await expect(titleHit.locator('strong mark')).toHaveText('Orchid');
    await expect(titleHit.locator(':scope > span')).toHaveCount(0);
    await expect(contentHit.locator('strong')).toHaveText(hitTitle);
    await expect(contentHit.locator(':scope > span')).toHaveText(excerpt);
    await expect(contentHit.locator(':scope > span mark')).toHaveText('Orchid');
    for (const hit of [titleHit, contentHit]) {
      const project = hit.locator('small > span');
      await expect(project).toHaveText('workspace'); await expect(project).toHaveAttribute('title', '/workspace');
      const date = hit.locator('small time');
      await expect(date).toHaveAttribute('datetime', '2026-10-01T10:00:00.000Z');
      await expect(date).toHaveAttribute('aria-label', fr ? 'il y a 2 heures' : '2 hours ago');
      await expect(date).toHaveText(fr ? '-2 h' : '2h ago');
      await expect(date).toHaveCSS('display', 'block');
      await expect(hit.locator('small span')).toHaveCount(1); // The only span is the checkout label, never a repeated excerpt.
    }
    await expect(search).toBeFocused();
    await expect(page).toHaveURL(/\/chat\/search-targets\?cwd=%2Fworkspace$/);
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(hits).toHaveCount(0);
    await expect(selected).toBeVisible();
    await page.emulateMedia({ forcedColors: 'active' });
    const link = selected.getByRole('link');
    await expect(link).toHaveAttribute('aria-current', 'page');
    await link.focus();
    await page.keyboard.press('Tab');
    const actions = selected.getByRole('button', { name: fr ? 'Actions de conversation' : 'Conversation actions', exact: true });
    await expect(actions).toBeFocused();
    await expect(actions).toHaveCSS('outline-style', 'solid');
    await page.screenshot({ path: testInfo.outputPath('sidebar-current.png'), animations: 'disabled', caret: 'hide' });
    await expect(selected).toHaveCSS('border-inline-start-width', '3px');
    await expect(page.locator('.sidebar-nav li').filter({ hasText: hitTitle })).toHaveCSS('border-inline-start-width', '0px');
    await expect(page).toHaveURL(/\/chat\/search-targets\?cwd=%2Fworkspace$/);
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')).toBe(false);
  });
});

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test(`removed-checkout anchor marker ${locale}/${width}`, async ({ page }, testInfo) => {
  const fr = locale === 'fr', cwd = '/checkout/removed';
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
  }, { locale, theme });
  const source = mockSession('removed-anchor', fr ? 'Revue enregistrée' : 'Saved review', [
    { role: 'user', content: fr ? 'Entrée voisine' : 'Neighbor entry' },
    { role: 'assistant', content: fr ? 'Entrée ciblée — été' : 'Target entry — été' },
  ]);
  const api = await installMockApi(page, { sessions: [] });
  const reads: string[] = [];
  await page.route('**/api/workspaces/validate', route => route.fulfill({ status: 404, json: { code: 'not-found' } }));
  await page.route('**/api/sessions/removed-anchor/messages?*', route => {
    reads.push(new URL(route.request().url()).search);
    return route.fulfill({ json: { source: { id: source.id, title: source.title, cwd }, messages: source.messages } });
  });
  const anchorId = source.messages[1]!.id;
  const address = '/chat/removed-anchor?cwd=%2Fcheckout%2Fremoved';
  await page.goto(`${address}#${anchorId}`);
  const history = page.locator('.checkout-history');
  const current = history.locator('article[aria-current="location"]');
  const neighbor = history.locator('article:not([aria-current])');
  const latest = history.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages', exact: true });
  await expect(current).toContainText(source.messages[1]!.content);
  await expect(neighbor).toContainText(source.messages[0]!.content);
  // Development mounts can repeat an identical read. Check scopes and
  // transitions, not the number of cancelled/replayed requests.
  const scopes = () => [...new Set(reads)].map(search => {
    const query = new URLSearchParams(search);
    expect([query.get('expectedCwd'), query.get('limit'), query.get('before')]).toEqual([cwd, '80', null]);
    return query.get('around');
  });
  expect(scopes()).toEqual([anchorId]);
  for (const forcedColors of ['active', 'none'] as const) {
    await page.emulateMedia({ forcedColors });
    await latest.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(latest).toBeFocused();
    await expect(latest).toHaveCSS('outline-style', 'solid');
    await expect(current).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`anchor-${forcedColors}.png`), animations: 'disabled', caret: 'hide' });
    await expect(current).toHaveCSS('border-inline-start-width', '3px');
    await expect(neighbor).toHaveCSS('border-inline-start-width', '0px');
  }
  await latest.press('Enter');
  await expect(page).toHaveURL(address);
  await expect(current).toHaveCount(0);
  await expect(neighbor).toHaveCount(2);
  expect(scopes()).toEqual([anchorId, null]);
  await expect(page.locator('form.input-container')).toHaveCount(0);
  expect(api.requests.some(request => request.method === 'POST' && /(?:\/agent\/runs|\/recover)$/.test(request.path))).toBe(false);
});

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test(`branch position in forced colors ${locale}/${width}`, async ({ page }, testInfo) => {
  const fr = locale === 'fr', phone = width < 400;
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ colorScheme: theme, forcedColors: 'active', reducedMotion: 'reduce' });
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
  }, { locale, theme });
  const session = mockSession('branch-marker', fr ? 'Revue' : 'Review', [
    { role: 'user', content: fr ? 'Question partagée' : 'Shared question' },
    { role: 'assistant', content: fr ? 'Réponse actuelle' : 'Current answer' },
  ]);
  session.activeLeafId = session.messages[1]!.id;
  const api = await installMockApi(page, { sessions: [session] });
  await page.route('**/api/agent/sessions/branch-marker/history?*', route => route.fulfill({ json: {
    leaf: session.activeLeafId, position: 'message', rows: session.messages.map(message => ({
      id: message.id, role: message.role, text: message.content, active: true,
    })),
  } }));
  await page.goto('/chat/branch-marker?cwd=%2Fworkspace');
  const address = page.url();
  const composer = page.getByPlaceholder(fr ? /Saisissez votre message/ : /Type your message/);
  await composer.fill('Draft — été');
  if (phone) await page.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions' }).click();
  const branches = page.getByRole('button', { name: 'Branches', exact: true });
  await branches.press('Enter');
  const history = page.locator('.session-history');
  await history.locator('summary').press('Enter');
  const current = history.getByRole('button', { name: fr ? /Réponse actuelle/ : /Current answer/ });
  const neighbor = history.getByRole('button', { name: fr ? /Question partagée/ : /Shared question/ });
  await expect(current).toHaveAttribute('aria-current', 'true');
  await expect(current).toContainText(fr ? 'Position actuelle' : 'Current position');
  await expect(current).toBeDisabled();
  await expect(neighbor).toBeEnabled();
  await history.getByRole('searchbox').focus();
  await page.keyboard.press('Tab');
  await expect(neighbor).toBeFocused();
  await expect(neighbor).toHaveCSS('outline-style', 'solid');
  for (const row of [current, neighbor]) await expect(row).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('branch-position.png'), animations: 'disabled', caret: 'hide' });
  await expect(current).toHaveCSS('border-inline-start-width', '3px');
  await expect(neighbor).toHaveCSS('border-inline-start-width', '0px');
  if (phone) {
    await page.keyboard.press('Escape');
    await expect(page.locator('.conversation-more')).toHaveAttribute('aria-expanded', 'false');
    await expect(history).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(composer).toHaveValue('Draft — été');
  await expect(page).toHaveURL(address);
  expect(api.requests.some(request => request.method === 'POST' && /(?:\/history|\/agent\/runs)$/.test(request.path))).toBe(false);
});

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
  ['en', 820, 'dark'], ['fr', 820, 'light'],
] as const) test.describe(`Conversation map targets ${locale} ${width} ${theme}`, () => {
  const phone = width < 400, touch = width <= 820, fr = locale === 'fr';
  test.use({ viewport: { width, height: 844 }, isMobile: touch, hasTouch: touch, colorScheme: theme });
  test('keeps exact history navigation and footer actions independently reachable', async ({ page }, testInfo) => {
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const session = mockSession('map-targets', fr ? 'Revue du checkout' : 'Checkout review',
      Array.from({ length: 16 }, (_, index) => ({ role: index % 2 ? 'assistant' as const : 'user' as const,
        content: `${fr ? 'Note de vérification' : 'Review note'} ${index + 1}` })));
    session.messages[3]!.blocks = [{ type: 'tool_call', id: 'map-read', name: 'review_notes', input: {} }];
    session.messages[4]!.role = 'tool';
    session.messages[4]!.blocks = [{ type: 'tool_result', toolCallId: 'map-read', name: 'review_notes', content: 'Notes — été' }];
    const api = await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/map-targets?cwd=%2Fworkspace');
    const name = fr ? 'Carte de la conversation' : 'Conversation map';
    const trigger = page.getByRole('button', { name, exact: true });
    const more = page.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions' });
    if (touch) await more.tap(); else await more.press('Enter');
    await trigger.press('Enter');
    const map = page.getByRole('complementary', { name, exact: true });
    const close = map.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
    const latest = map.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages', exact: true });
    const download = map.getByRole('link', { name: fr ? 'Télécharger l’historique complet' : 'Download full history', exact: true });
    const entry = map.locator('.minimap-entry').nth(2);
    await expect(download).toHaveAttribute('href', '/api/sessions/map-targets/export?format=json');
    await expect(download).toHaveAttribute('download', '');
    await page.screenshot({ path: testInfo.outputPath('map.png'), animations: 'disabled', caret: 'hide' });
    await expect(entry).toHaveAccessibleName(fr ? 'Vous: Note de vérification 3' : 'You: Review note 3');
    await expect(map.locator('.minimap-entry').nth(1)).toHaveAccessibleName(fr ? 'Assistant: Note de vérification 2' : 'Assistant: Review note 2');
    for (const [index, label] of [[3, fr ? 'Appel d’outil: review_notes' : 'Tool call: review_notes'],
      [4, fr ? 'Résultat d’outil: review_notes' : 'Tool result: review_notes']] as const) {
      const tool = map.locator('.minimap-entry').nth(index);
      await expect(tool).toHaveAccessibleName(label);
      await expect(tool.locator('small')).toHaveText(label);
    }
    const log = page.getByRole('log', { name: fr ? 'Messages de la conversation' : 'Conversation messages', exact: true });
    // A scroll-to-bottom control can resize both regions between separate browser calls.
    const { readingTop, readingRight, readingWidth, panelBottom, panelLeft } = await log.evaluate(element => {
      const reading = element.getBoundingClientRect();
      const panel = element.parentElement!.querySelector('.conversation-minimap')!.getBoundingClientRect();
      return { readingTop: reading.top, readingRight: reading.right, readingWidth: reading.width, panelBottom: panel.bottom, panelLeft: panel.left };
    });
    if (touch) {
      expect(panelBottom).toBeLessThanOrEqual(readingTop);
      if (!phone) expect(readingWidth).toBeGreaterThanOrEqual(480);
      // Settle the initial tail reveal before testing independent map scrolling.
      await latest.tap();
      const scrollTop = await log.evaluate(element => element.scrollTop);
      await entry.evaluate(element => {
        const list = element.closest('nav')!;
        const item = element.getBoundingClientRect(), viewport = list.getBoundingClientRect();
        list.scrollTop += item.top - viewport.top - (viewport.height - item.height) / 2;
      });
      expect(await log.evaluate(element => element.scrollTop)).toBe(scrollTop);
    } else {
      expect(readingRight).toBeLessThanOrEqual(panelLeft);
      expect(readingWidth).toBeGreaterThanOrEqual(480);
    }
    for (const action of [close, latest, download, entry]) {
      await expect(action).toBeInViewport({ ratio: 1 });
      if (touch) {
        const box = (await action.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }
    if (touch) await entry.tap(); else await entry.press('Enter');
    await expect(page).toHaveURL(/#map-targets-message-3$/);
    await expect(entry).toHaveAttribute('aria-current', 'location');
    const anchor = page.locator('#map-targets-message-3');
    await expect(anchor).toBeInViewport();
    const text = anchor.getByText(fr ? 'Note de vérification 3' : 'Review note 3', { exact: true });
    await expect.poll(() => text.evaluate(element => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
    if (touch) {
      await page.screenshot({ path: testInfo.outputPath('map-anchor.png'), animations: 'disabled', caret: 'hide' });
      await latest.tap();
    } else await latest.press('Enter');
    await expect(page).toHaveURL(/\/chat\/map-targets\?cwd=%2Fworkspace$/);
    await expect(entry).not.toHaveAttribute('aria-current', 'location');
    if (touch) {
      await close.focus();
      if (phone) {
        await page.setViewportSize({ width, height: 640 });
        // At this height the composer can leave enough space for a stacked map.
        const region = page.locator('.messages-region');
        const stacked = await region.evaluate(element => element.getBoundingClientRect().height >= 470);
        await expect(map).toHaveCSS('position', stacked ? 'relative' : 'absolute');
        await expect(close).toBeFocused();
        await expect(download).toBeInViewport({ ratio: 1 });
      }
      await page.setViewportSize({ width, height: 600 });
      await expect(map).toHaveCSS('position', 'absolute');
      await expect(close).toBeFocused();
      await expect(download).toBeInViewport({ ratio: 1 });
    }
    await close.press('Enter');
    await expect(map).toHaveCount(0);
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')).toBe(false);
  });
});

for (const paged of [false, true]) test(`keeps the same reading anchor while opening, narrowing and closing the file reader (${paged ? 'paged' : 'loaded'})`, async ({ page }) => {
  await page.setViewportSize({ width: 1060, height: 900 });
  await page.addInitScript(() => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false })));
  const target = paged ? 65 : 28;
  const session = mockSession('reader-anchor', 'Reading history', Array.from({ length: paged ? 180 : 66 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' as const : 'assistant' as const,
    content: `Review entry ${i + 1}. ` + (i + 1 === target ? '[Open review notes](file:notes.md)\n\n' : '')
      + 'Width-dependent review text with different line breaks beside the file reader. '.repeat(2 + i % 5),
  })));
  const api = await installMockApi(page, { sessions: [session], workspaceFiles: [
    { path: 'notes.md', content: '# Exact review notes', language: 'markdown' },
  ] });
  const id = session.messages[target - 1]!.id;
  await page.goto(`/chat/${session.id}?cwd=%2Fworkspace#${id}`);
  const log = page.getByRole('log');
  const link = page.locator(`#${id}`).getByRole('link', { name: 'Open review notes' });
  await expect(log).toHaveAttribute('data-virtualized', String(paged));
  await expect(link).toBeInViewport({ ratio: 1 });
  const editor = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await editor.fill('Keep this exact draft — été');
  // User input retires deep-link settling. Put the reading row first before reflow.
  await log.hover({ position: { x: 8, y: 8 } });
  const scrollTop = () => log.evaluate(element => element.scrollTop);
  const initialTop = await scrollTop();
  await page.mouse.wheel(0, 40);
  await expect.poll(scrollTop).toBeGreaterThan(initialTop);
  await log.evaluate((element, id) => {
    element.scrollTop += document.getElementById(id)!.getBoundingClientRect().top - element.getBoundingClientRect().top - 4;
  }, id);
  const offset = () => log.evaluate((element, id) => {
    const item = document.getElementById(id);
    return item ? item.getBoundingClientRect().top - element.getBoundingClientRect().top : 10_000;
  }, id);
  await expect.poll(async () => Math.abs(await offset() - 4)).toBeLessThan(1);
  await expect(link).toBeInViewport({ ratio: 1 });
  const before = await offset();
  const address = page.url();
  await link.click();
  const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
  await expect(reader).toContainText('Exact review notes');
  await expect.poll(async () => Math.abs(await offset() - before)).toBeLessThan(3);
  const handle = reader.getByRole('separator', { name: 'Resize file panel' });
  await handle.press('End');
  expect((await log.boundingBox())!.width).toBeLessThanOrEqual(420);
  await expect(handle).toBeFocused();
  await expect(reader).toContainText('Exact review notes');
  await expect.poll(async () => Math.abs(await offset() - before)).toBeLessThan(3);
  await reader.getByRole('button', { name: 'Close file notes.md', exact: true }).press('Enter');
  await expect(reader).toBeHidden();
  await expect.poll(async () => Math.abs(await offset() - before)).toBeLessThan(3);
  await expect(link).toBeInViewport({ ratio: 1 });
  await expect(editor).toHaveValue('Keep this exact draft — été');
  await expect(page).toHaveURL(address);
  expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
});

for (const [locale, width, theme] of [
  ['fr', 320, 'light'], ['en', 390, 'dark'], ['en', 1440, 'light'], ['fr', 1440, 'dark'],
] as const) test.describe(`omitted history target ${locale} ${width}`, () => {
  const touch = width <= 390, fr = locale === 'fr';
  test.use({ viewport: { width, height: touch ? 844 : 900 }, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce' });
  test('fills one gap from its exact anchor without sending the draft', async ({ page }, testInfo) => {
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const title = fr ? 'Historique du projet' : 'Project history';
    const prefix = fr ? 'Entrée du journal' : 'Journal entry';
    const session = mockSession('gap-touch', title, Array.from({ length: 400 }, (_, index) => ({
      role: index % 2 ? 'assistant' as const : 'user' as const, content: `${prefix} ${index + 1}`,
    })));
    const api = await installMockApi(page, { sessions: [session] });
    const reads: string[] = [];
    await page.route('**/api/sessions/gap-touch/messages?*', route => {
      const before = new URL(route.request().url()).searchParams.get('before');
      if (before) reads.push(before);
      return route.fallback();
    });
    await page.goto('/chat/gap-touch?cwd=%2Fworkspace#gap-touch-message-21');
    await expect(page.locator('#gap-touch-message-21')).toContainText(`${prefix} 21`);
    const more = page.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions' });
    if (touch) await more.tap(); else await more.press('Enter');
    const mapName = fr ? 'Carte de la conversation' : 'Conversation map';
    await page.getByRole('button', { name: mapName, exact: true }).click();
    const map = page.getByRole('complementary', { name: mapName, exact: true });
    await map.locator('.minimap-entry').filter({ hasText: `${prefix} 321` }).click();
    await expect(page).toHaveURL(/#gap-touch-message-321$/);
    await map.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true }).click();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Draft — à conserver');
    const anchor = page.locator('#gap-touch-message-321');
    const gap = page.locator('.history-gap');
    const action = gap.getByRole('button', { name: fr ? 'Charger les messages omis' : 'Load omitted messages', exact: true });
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeInViewport({ ratio: 1 });
    await page.mouse.move(0, 0);
    await page.screenshot({ path: testInfo.outputPath('omitted-history.png'), animations: 'disabled', caret: 'hide' });
    const target = (await action.boundingBox())!;
    if (touch) expect(target.height).toBeGreaterThanOrEqual(44);
    else expect(target.height).toBe(36);
    expect(await gap.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    const position = () => anchor.evaluate(element => element.getBoundingClientRect().top);
    if (touch) expect(target.width).toBeGreaterThanOrEqual(44);
    // A tap can scroll the gap into view again during hit testing. Measure at
    // activation, before React handles the click and admits the older messages.
    const activation = await action.evaluateHandle(button => {
      const sample = { top: NaN };
      button.addEventListener('click', () => {
        sample.top = document.getElementById('gap-touch-message-321')!.getBoundingClientRect().top;
      }, { capture: true, once: true });
      return sample;
    });
    if (touch) await action.tap({ position: { x: target.width / 2, y: target.height - 2 } });
    else await action.press('Enter');
    await expect(page.locator('#gap-touch-message-320')).toContainText(`${prefix} 320`);
    const { top: before } = await activation.jsonValue();
    await activation.dispose();
    expect(Number.isFinite(before)).toBe(true);
    expect(reads).toEqual(['gap-touch-message-321']);
    await expect.poll(async () => Math.abs(await position() - before)).toBeLessThan(3);
    await expect(page).toHaveURL(/#gap-touch-message-321$/);
    await expect(draft).toHaveValue('Draft — à conserver');
    expect(api.requests.some(r => r.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(r.path))).toBe(false);
  });
});

for (const scenario of [
  { name: 'desktop-dark', width: 1440, theme: 'dark' },
  { name: 'desktop-light', width: 1440, theme: 'light' },
  { name: 'mobile-dark', width: 390, theme: 'dark' },
  { name: 'mobile-light', width: 390, theme: 'light' },
] as const) {
  test(`${scenario.name} stages history edits without side effects and restores composer focus on cancel`, async ({ page }) => {
    await page.setViewportSize({ width: scenario.width, height: 1000 });
    await page.addInitScript(theme => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme })), scenario.theme);
    const api = await installMockApi(page, { holdAgentRun: true, sessions: [mockSession('history-edit', 'Historical edit', [
      { role: 'user', content: 'Original saved question' }, { role: 'assistant', content: 'Original saved answer' },
    ])] });
    await page.goto('/chat/history-edit');
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('My unsent draft');
    await page.getByRole('button', { name: 'Edit from here', exact: true }).click();
    await expect(composer).toHaveValue('Original saved question');
    await expect(composer).toBeFocused();
    await expect(page.locator('.staged-history-edit')).toBeVisible();
    expect(api.requests.some(request => request.path.endsWith('/fork'))).toBe(false);
    const axe = await new AxeBuilder({ page }).include('.staged-history-edit')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(scenario.width);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.input-container')).toHaveScreenshot(`history-edit-${scenario.name}.png`, {
      animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.02,
    });
    await page.getByRole('button', { name: 'Cancel history edit' }).click();
    await expect(composer).toHaveValue('My unsent draft');
    await expect(composer).toBeFocused();
    expect(api.sessions).toHaveLength(1);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
    if (scenario.width <= 390) await page.getByRole('button', { name: 'More controls' }).click();
    await page.getByLabel('Thinking level').selectOption('high');
    await expect.poll(() => api.sessions[0]?.thinking).toBe('high');
    expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
    expect(api.requests.some(request => /\/(stop|queue)$/.test(request.path))).toBe(false);
  });
}

for (const [locale, nextLocale, width, theme, refused] of [
  ['en', 'fr', 1440, 'dark', false], ['fr', 'en', 320, 'light', false],
  ['fr', 'en', 1440, 'light', true], ['en', 'fr', 390, 'dark', true],
] as const) test.describe(`pending anchored history while changing language ${locale}/${width}`, () => {
  const phone = width < 960;
  test.use({ viewport: { width, height: phone ? 640 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme });
  test('settles the original bounded read through the language change', async ({ page }, testInfo) => {
    await page.addInitScript(value => localStorage.setItem('ai-harness-locale', value), locale);
    const id = 'anchored-locale', target = `${id}-message-12`;
    await installMockApi(page, { sessions: [mockSession(id, 'Language-independent history', Array.from({ length: 166 }, (_, index) => ({
      role: index % 2 ? 'assistant' as const : 'user' as const,
      content: `Saved history ${index + 1} — été`,
    })))] });
    const address = `/chat/${id}?cwd=%2Fworkspace#${target}`;
    const hit = page.locator(`article[id="${target}"]`);
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const reads: string[] = [], failures: string[] = [];
    await page.route(`**/api/sessions/${id}/messages?*`, async route => {
      reads.push(new URL(route.request().url()).search);
      started.resolve();
      await gate.promise;
      if (refused && reads.length === 1) await route.fulfill({ status: 503, json: { error: 'History refused — été' } });
      else await route.fallback();
    });
    page.on('requestfailed', request => {
      if (new URL(request.url()).pathname === `/api/sessions/${id}/messages`) failures.push(request.failure()?.errorText ?? 'failed');
    });
    try {
      await page.goto(address);
      await started.promise;
      const recovery = page.locator('.history-target-read');
      await expect(recovery.getByRole('status')).toHaveText(locale === 'fr' ? 'Chargement du message lié…' : 'Loading linked message…');
      await (await openLanguageSettings(page)).selectOption(nextLocale);
      await closeSettings(page);
      await expect(page.locator('html')).toHaveAttribute('lang', nextLocale);
      const draft = page.getByRole('textbox', { name: nextLocale === 'fr' ? 'Zone de rédaction' : 'Message composer', exact: true });
      await draft.fill('Unsent while reading — été');
      await expect(hit).toHaveCount(0);
      gate.resolve();
      if (refused) {
        await expect(page.getByText('History refused — été', { exact: true })).toBeVisible();
        await expect(hit).toHaveCount(0);
      } else {
        await expect(hit).toContainText('Saved history 12 — été');
        await expect(hit).toBeInViewport();
      }
      await expect(draft).toHaveValue('Unsent while reading — été');
      await expect(draft).toBeFocused();
      await expect(page).toHaveURL(new URL(address, page.url()).href);
      expect(reads.map(query => Object.fromEntries(new URLSearchParams(query)))).toEqual([{ limit: '80', around: target }]);
      expect(failures).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath('anchored-history-language.png'), animations: 'disabled', caret: 'hide' });
      if (refused) {
        const retry = recovery.getByRole('button', { name: nextLocale === 'fr' ? 'Réessayer' : 'Retry', exact: true });
        await expect(retry).toBeInViewport({ ratio: 1 });
        if (phone) expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await retry.press('Enter');
        await expect(hit).toBeInViewport();
        await expect(recovery).toHaveCount(0);
        await expect(page.getByRole('main')).toBeFocused();
        await expect(draft).toHaveValue('Unsent while reading — été');
        expect(reads).toEqual([reads[0], reads[0]]);
      }
    } finally { gate.resolve(); }
  });
});

for (const storageBlocked of [false, true]) test(`foreign checkout navigation ${storageBlocked ? 'keeps unparkable drafts in the original tab' : 'opens search matches in place and restores the parked draft'}`, async ({ page }) => {
  const source = mockSession('foreign-origin', 'Origin conversation');
  const target = { ...mockSession('foreign-hit', 'Foreign conversation', [{ role: 'user', content: 'Orchid foreign result' }]),
    cwd: '/other', workspaceId: 'workspace-e2e-other' };
  const fixture = await installMockApi(page.context(), { sessions: [source, target] });
  await page.route('**/api/workspaces/session-library?*', route => route.fulfill({ json: { checkouts: [{
    cwd: target.cwd, projectId: 'other', projectName: 'Another project', missing: false,
    sessions: fixture.sessions.filter(row => row.cwd === target.cwd)
      .map(row => ({ id: row.id, familyId: row.id, title: row.title, running: false })),
  }] } }));
  if (storageBlocked) await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage) throw new DOMException('Storage unavailable', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  await page.goto(`/chat/${source.id}?cwd=%2Fworkspace`);
  const address = page.url(), draft = 'Never send this draft — été';
  const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await composer.fill(draft);
  const foreignAddress = new RegExp(`/chat/${target.id}\\?cwd=%2Fother`);
  if (storageBlocked) {
    await page.getByRole('button', { name: 'Another project', exact: true }).click();
    const popup = page.context().waitForEvent('page');
    await page.locator('.sidebar-nav').getByRole('link', { name: target.title }).click();
    const opened = await popup;
    await expect(opened).toHaveURL(foreignAddress);
    await expect(opened.getByRole('log')).toContainText('Orchid foreign result');
    expect(page.url()).toBe(address);
    await opened.close();
  } else {
    await page.getByRole('button', { name: 'Search conversations', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search conversations' }).fill('Orchid');
    await page.locator('.search-results').getByRole('link').click();
    await expect(page).toHaveURL(foreignAddress);
    await expect(page.getByRole('log')).toContainText('Orchid foreign result');
    expect(page.context().pages()).toEqual([page]);
    await page.goBack();
    await expect(page).toHaveURL(address);
    await expect(composer).toHaveValue(draft);
    const group = page.getByRole('button', { name: 'Another project', exact: true });
    const expandGroup = async () => { if (await group.getAttribute('aria-expanded') === 'false') await group.click(); };
    await expandGroup();
    const row = page.locator(`li[data-sidebar-session="${target.id}"]`);
    const openMenu = async () => {
      await row.hover();
      await row.getByRole('button', { name: 'Conversation actions' }).click();
      await expect(page.getByRole('menuitem', { name: 'Pin', exact: true })).toBeFocused();
    };
    await openMenu(); await page.keyboard.press('u');
    await expect(row.getByRole('img', { name: 'Unread activity', exact: true })).toBeVisible();
    await openMenu(); await page.keyboard.press('r');
    await page.getByRole('textbox', { name: 'Rename conversation', exact: true }).fill('Renamed foreign conversation');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(row.getByRole('link')).toContainText('Renamed foreign conversation');
    expect(fixture.requests.find(request => request.method === 'PATCH' && request.path === `/api/sessions/${target.id}`)?.body)
      .toEqual({ title: 'Renamed foreign conversation', expectedCwd: '/other' });
    await openMenu(); page.once('dialog', dialog => dialog.dismiss()); await page.keyboard.press('d');
    await expect(row).toBeVisible();
    expect(fixture.requests.filter(request => request.method === 'DELETE' && request.path === `/api/sessions/${target.id}`)).toEqual([]);
    await openMenu(); await page.keyboard.press('f');
    await expect(page).toHaveURL(/\/chat\/e2e-session-\d+\?cwd=%2Fother/);
    expect(fixture.requests.find(request => request.method === 'POST' && request.path === `/api/sessions/${target.id}/fork`)?.body)
      .toEqual({ expectedCwd: '/other' });
    await expect(page.getByRole('log')).toContainText('Orchid foreign result');
    await page.goBack(); await expect(composer).toHaveValue(draft); await expandGroup();
    await openMenu();
    const confirmations: string[] = [];
    const confirmDeletion = async (dialog: import('@playwright/test').Dialog) => { confirmations.push(dialog.message()); await dialog.accept(); };
    page.on('dialog', confirmDeletion);
    try { await page.keyboard.press('d'); await expect(row).toHaveCount(0); }
    finally { page.off('dialog', confirmDeletion); }
    expect(confirmations).toHaveLength(2);
    await expect(page).toHaveURL(address);
  }
  await expect(composer).toHaveValue(draft);
  expect(fixture.requests.filter(request => request.method !== 'GET' && request.path === '/api/agent/runs')).toEqual([]);
});

test.describe('Sessions', () => {
  test('bounds checkout rows and reveals a deep-linked selection without opening neighboring transcripts', async ({ page }) => {
    const rows = Array.from({ length: 243 }, (_, index) => mockSession(`library-${index}`, `Conversation ${index}`,
      index === 70 ? [{ role: 'user', content: 'Conversation 70' }] : []));
    const api = await installMockApi(page, { sessions: rows });
    const selected = rows[178]!;
    const foreign = Array.from({ length: 83 }, (_, i) => ({ id: `other-${i}`, familyId: `other-${i}`, title: `Other ${i}`, running: i === 0 }));
    const offsets: number[] = [];
    await page.route('**/api/workspaces/session-library?*', route => {
      const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
      offsets.push(offset);
      if (offset === 64 && offsets.filter(i => i === 64).length === 1) return route.fulfill({ status: 503, json: { error: 'Temporary catalogue failure' } });
      return route.fulfill({ json: { checkouts: [{ cwd: '/other', projectId: 'other', projectName: 'Another project', missing: false,
        sessions: offset ? foreign.slice(63) : foreign.slice(0, 64) }], ...(offset ? {} : { next: 64 }) } });
    });
    await page.goto(`/chat/${selected.id}?cwd=%2Fworkspace`);
    const nav = page.locator('.sidebar-nav');
    const links = nav.locator('.library-checkout a.session-main');
    await expect(links).toHaveCount(40);
    const active = nav.locator('[aria-current="page"]'); await expect(active).toContainText(selected.title);
    await expect(active).toBeInViewport();
    await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toBeVisible();
    await nav.getByRole('button', { name: 'Previous conversations', exact: true }).click();
    await expect(active).toHaveCount(0); await expect(links).toHaveCount(40);
    const reveal = nav.getByRole('button', { name: 'Show selected conversation', exact: true });
    await reveal.focus(); await page.keyboard.press('Enter');
    await expect(active).toBeInViewport(); await expect(active).toBeFocused();
    expect(new URL(page.url()).pathname).toBe(`/chat/${selected.id}`);
    const neighborReads = api.requests.filter(r => /^\/api\/sessions\/library-\d+(?:\/messages)?$/.test(r.path) && !r.path.startsWith(`/api/sessions/${selected.id}`));
    expect(neighborReads).toEqual([]);
    await nav.getByRole('button', { name: 'Another project', exact: true }).click();
    const group = nav.locator('.library-project').filter({ has: page.getByRole('button', { name: 'Another project', exact: true }) });
    const others = group.locator('a.session-main'); await expect(others).toHaveCount(40);
    const running = others.first().getByRole('img', { name: 'Agent running' });
    await expect(running).toBeVisible();
    await expect(others.first()).toHaveAccessibleName(/Other 0.*Agent running/);
    expect(await running.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await group.getByRole('button', { name: 'Next conversations' }).click();
    await expect(others).toHaveCount(24);
    await nav.getByRole('button', { name: 'More conversations', exact: true }).click();
    await expect(nav.getByRole('status')).toContainText('Library unavailable'); await expect(others).toHaveCount(24);
    await nav.getByRole('button', { name: 'Retry library page', exact: true }).click();
    await expect(others).toHaveCount(40); await group.getByRole('button', { name: 'Next conversations' }).click();
    await expect(others).toHaveCount(3);
    await expect(others.last()).toHaveAttribute('href', '/chat/other-82?cwd=%2Fother'); expect(offsets).toEqual([0, 64, 64]);
    expect(new URL(page.url()).pathname).toBe(`/chat/${selected.id}`);
    const pane = page.locator('#sidebar-sessions');
    const scrollBefore = await pane.evaluate(node => { node.scrollTop = node.scrollHeight; return node.scrollTop; });
    expect(scrollBefore).toBeGreaterThan(0);
    const trigger = page.getByRole('button', { name: 'Search conversations', exact: true });
    const search = page.getByRole('searchbox', { name: 'Search conversations' });
    const hit = page.locator('.search-results').getByRole('link', { name: /Conversation 70/ });
    await trigger.click(); await search.fill('Conversation 70');
    await expect(hit).toBeVisible(); await expect(nav).toBeHidden();
    await trigger.click(); await expect(nav).toBeVisible();
    await expect.poll(() => pane.evaluate(node => node.scrollTop)).toBe(scrollBefore);
    // A user collapse applies to this selection, not the next search destination.
    const currentGroup = nav.locator('.library-project:has([aria-current="page"])');
    await currentGroup.locator('header > button[aria-expanded]').click(); await expect(active).toHaveCount(0);
    await trigger.click(); await expect(search).toHaveValue('Conversation 70');
    await hit.click();
    await search.fill(''); await expect(active).toContainText('Conversation 70'); await expect(active).toBeInViewport();
  });

  test('hydrate la liste et ouvre une conversation existante', async ({ page }) => {
    await installMockApi(page, {
      sessions: [
        mockSession('session-one', 'Première conversation', [
          { role: 'user', content: 'Question déjà enregistrée' },
          { role: 'assistant', content: 'Réponse déjà enregistrée' },
        ]),
        mockSession('session-two', 'Deuxième conversation'),
      ],
    });
    await page.goto('/');

    const first = page.getByRole('link', { name: 'Première conversation' });
    const second = page.getByRole('link', { name: 'Deuxième conversation' });
    await expect(first).toBeVisible(); await expect(second).toBeVisible();
    await expect(first).toHaveAttribute('href', '/chat/session-one?cwd=%2Fworkspace');
    await expect(second).toHaveAttribute('href', '/chat/session-two?cwd=%2Fworkspace');
    await first.click();
    await expect(page).toHaveURL(/\/chat\/session-one/);
    await expect(page.locator('.message.user')).toContainText('Question déjà enregistrée');
    await expect(page.locator('.message.assistant')).toContainText('Réponse déjà enregistrée');
    await expect(page.getByPlaceholder(/Type your message/)).toBeEnabled();
  });

  test('préserve puis abandonne proprement un brouillon local sans appel réseau', async ({ page }) => {
    const api = await installMockApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'New chat' }).click();

    await expect(page).toHaveURL(/\/chat\/draft/);
    const prompt = page.getByPlaceholder(/Type your message/);
    await prompt.fill('Brouillon conservé pendant la navigation');
    await page.locator('input[type=file][accept="image/*"]').setInputFiles({
      name: 'draft.svg', mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>'),
    });
    await expect(page.getByRole('img', { name: 'draft.svg' })).toBeVisible();
    await expect(page.getByLabel('Select the model')).toHaveValue('');
    await expect(page.getByLabel('Select the model')).toHaveAttribute('placeholder', /mock-model/);
    await page.getByLabel('Tool preset').selectOption('read-only');

    const draftUrl = page.url();
    await page.reload();
    await expect(page).toHaveURL(draftUrl);
    await expect(prompt).toHaveValue('Brouillon conservé pendant la navigation');
    await expect(page.getByRole('img', { name: 'draft.svg' })).toBeVisible();
    await expect(page.getByLabel('Tool preset')).toHaveValue('read-only');

    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Untitled' }).click();
    await expect(prompt).toHaveValue('Brouillon conservé pendant la navigation');
    await expect(page.getByRole('img', { name: 'draft.svg' })).toBeVisible();
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/sessions')).toBe(false);

    page.once('dialog', dialog => dialog.accept());
    const draftRow = page.locator('.session-row').filter({ hasText: 'Untitled' });
    await draftRow.hover();
    await draftRow.getByRole('button', { name: 'Conversation actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete conversation' }).click();
    await expect(page.getByRole('button', { name: 'Untitled' })).toHaveCount(0);
    expect(api.requests.some(request => request.method === 'DELETE' && request.path.startsWith('/api/sessions/'))).toBe(false);
  });

  test('filtre, rafraîchit et fait défiler une longue liste de sessions du workspace', async ({ page }) => {
    const sessions = Array.from({ length: 140 }, (_, index) => mockSession(`listed-${index}`, `Conversation ${String(index + 1).padStart(3, '0')}`));
    const outside = mockSession('outside', 'Other workspace');
    outside.cwd = '/another-workspace';
    const api = await installMockApi(page, { sessions: [...sessions, outside] });
    await page.goto('/');

    const navigation = page.getByRole('navigation', { name: 'Conversations' });
    const links = navigation.locator('.session-row a.session-main');
    const next = navigation.getByRole('button', { name: 'Next conversations', exact: true });
    await expect.poll(() => page.locator('#sidebar-sessions').evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
    for (let start = 0; start < sessions.length; start += 40) {
      if (start) await next.click();
      const expected = sessions.slice(start, start + 40).map(row => `/chat/${row.id}?cwd=%2Fworkspace`);
      await expect(links).toHaveCount(expected.length);
      expect(await links.evaluateAll(rows => rows.map(row => row.getAttribute('href')))).toEqual(expected);
      await expect(navigation.getByRole('link', { name: 'Other workspace' })).toHaveCount(0);
    }
    await expect(next).toBeDisabled();
    const last = navigation.getByRole('link', { name: 'Conversation 140' });
    await expect(last).toHaveAttribute('href', '/chat/listed-139?cwd=%2Fworkspace');
    await last.scrollIntoViewIfNeeded();
    await last.click();
    const activeSession = page.locator('.sidebar-nav li.active');
    await expect(activeSession).toHaveCount(1);
    await expect(activeSession).toContainText('Conversation 140');
    await expect(activeSession.locator('small')).toContainText('0 ·');

    const before = api.requests.filter(request => request.method === 'GET' && request.path === '/api/sessions').length;
    await page.getByRole('button', { name: 'Search conversations', exact: true }).click();
    await page.locator('.session-search').getByRole('button', { name: 'Refresh conversations', exact: true }).click();
    await expect.poll(() => api.requests.filter(request => request.method === 'GET' && request.path === '/api/sessions').length).toBeGreaterThan(before);
    await expect(activeSession).toContainText('Conversation 140');
  });

  test('signale les agents de fond, les échecs et l’activité non lue', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('background', 'Background run'), mockSession('foreground', 'Foreground chat')],
      holdAgentRun: true,
    });
    await page.goto('/chat/background');
    await page.getByPlaceholder(/Type your message/).fill('Continue in background');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect.poll(() => api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')).toBe(true);

    const foreground = page.getByRole('link', { name: 'Foreground chat' });
    await expect(foreground).toHaveAttribute('href', '/chat/foreground?cwd=%2Fworkspace');
    await foreground.click();
    const backgroundRow = page.locator('.session-row').filter({ hasText: 'Background run' });
    await expect(backgroundRow.getByRole('img', { name: 'Agent running' })).toBeVisible();
    api.setRunPhase('background', 'failed');
    await expect(backgroundRow.getByRole('img', { name: 'Needs attention' })).toBeVisible({ timeout: 7_000 });
    await expect(backgroundRow.getByRole('img', { name: 'Unread activity' })).toBeVisible();
    await expect(backgroundRow.getByRole('img', { name: 'Agent running' })).toHaveCount(0);

    await backgroundRow.locator('.session-main').click();
    await expect(backgroundRow.getByLabel('Needs attention')).toHaveCount(0);
    await expect(backgroundRow.getByLabel('Unread activity')).toHaveCount(0);
  });

  test('génère, renomme puis supprime une conversation avec confirmation', async ({ page }) => {
    const managed = mockSession('managed', 'Ancien titre', [{ role: 'user', content: 'Name this conversation' }]);
    const api = await installMockApi(page, { sessions: [managed] });
    await page.goto('/');
    let row = page.locator('.session-row').filter({ hasText: 'Ancien titre' });
    await row.hover();
    await expect(row.locator('.session-actions :is(a, button):visible')).toHaveCount(1);
    await row.getByRole('button', { name: 'Conversation actions' }).click();
    await page.getByRole('menuitem', { name: 'Generate title' }).click();
    await expect(page.getByRole('link', { name: 'Generated conversation title' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Generated conversation title' })).toHaveAttribute('href', '/chat/managed?cwd=%2Fworkspace');
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/sessions/managed/auto-name')).toBe(true);

    row = page.locator('.session-row').filter({ hasText: 'Generated conversation title' });
    await row.hover();
    await row.getByRole('button', { name: 'Conversation actions' }).click();
    await page.getByRole('menuitem', { name: 'Rename conversation' }).click();
    await page.getByRole('textbox', { name: 'Rename conversation' }).fill('Nouveau titre');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('link', { name: 'Nouveau titre' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Nouveau titre' })).toHaveAttribute('href', '/chat/managed?cwd=%2Fworkspace');
    expect(api.requests.some(request => request.method === 'PATCH' && request.path === '/api/sessions/managed')).toBe(true);

    page.once('dialog', dialog => dialog.accept());
    const renamedRow = page.locator('.session-row').filter({ hasText: 'Nouveau titre' });
    await renamedRow.hover();
    await renamedRow.getByRole('button', { name: 'Conversation actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete conversation' }).click();
    await expect(page.getByRole('link', { name: 'Nouveau titre' })).toHaveCount(0);
    expect(api.requests.some(request => request.method === 'DELETE' && request.path === '/api/sessions/managed')).toBe(true);
  });

  test('exige une confirmation distincte avant de supprimer les branches', async ({ page }) => {
    const parent = mockSession('branch-parent', 'Parent conversation');
    const child = mockSession('branch-child', 'Child branch');
    child.parentId = parent.id;
    child.branchId = parent.id;
    const grandchild = mockSession('branch-grandchild', 'Nested branch');
    grandchild.parentId = child.id;
    grandchild.branchId = parent.id;
    const api = await installMockApi(page, { sessions: [parent, child, grandchild] });
    const confirmations: string[] = [];
    page.on('dialog', async dialog => {
      confirmations.push(dialog.message());
      await dialog.accept();
    });
    await page.goto('/chat/branch-parent');

    const row = page.locator('.session-row').filter({ hasText: 'Parent conversation' });
    await row.hover();
    await row.getByRole('button', { name: 'Conversation actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete conversation' }).click();
    await expect(page.getByRole('link', { name: 'Parent conversation' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Child branch' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Nested branch' })).toHaveCount(0);
    expect(confirmations).toHaveLength(2);
    expect(confirmations[1]).toContain('2 branch(es)');
    expect(api.requests.filter(request => request.method === 'DELETE' && request.path === '/api/sessions/branch-parent')).toHaveLength(2);
  });

  test('recherche le contenu exact côté serveur et navigue vers le message', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('searchable', 'Journal de travail', [
        { role: 'user', content: 'Une aiguille très précise' },
      ])],
    });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/sessions/search?*', async route => {
      const query = new URL(route.request().url()).searchParams.get('q');
      if (query === 'refused-query') return route.fulfill({ status: 503, json: { error: 'Search unavailable' } });
      if (query !== 'retired-query') return route.fallback();
      await gate;
      await route.fulfill({ json: { truncated: false, results: [{ sessionId: 'stale', title: 'Retired result', cwd: '/old', updatedAt: '2025-01-01T00:00:00Z' }] } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Search conversations', exact: true }).click();
    const search = page.getByRole('searchbox', { name: 'Search conversations' }), results = page.locator('.search-results');
    const started = page.waitForRequest(r => new URL(r.url()).searchParams.get('q') === 'retired-query');
    const retired = page.waitForEvent('requestfailed', { predicate: r => new URL(r.url()).searchParams.get('q') === 'retired-query' });
    await search.fill('retired-query'); await started; await expect(results).toContainText('Loading');
    try { await search.fill('refused-query'); await expect(results).toContainText('Search failed.'); } finally { release(); }
    await retired;
    await search.fill('no-matching-conversation'); await expect(results).toContainText('0 results');
    await expect(results.getByRole('link')).toHaveCount(0);
    await search.fill('aiguille');
    await expect(results).toContainText('Une aiguille très précise');
    const project = results.locator('.search-result-meta > span');
    await expect(project).toHaveText('workspace');
    await expect(project).toHaveAttribute('title', '/workspace');
    await expect(results.locator('time')).toHaveAttribute('datetime', '2025-01-01T12:00:00.000Z');
    const result = results.getByRole('link', { name: /Journal de travail/ });
    await expect(result).toHaveAttribute('href', '/chat/searchable?cwd=%2Fworkspace#searchable-message-1');
    await result.click();
    await expect(page).toHaveURL(/\/chat\/searchable.*#searchable-message-1$/);
    expect(api.requests.some(request => request.path === '/api/sessions/search')).toBe(true);
  });

  test('charge un historique long par fenêtres, rejoint une entrée exacte et préserve l’ancre', async ({ page }) => {
    const session = mockSession('long-history', 'Long history', Array.from({ length: 400 }, (_, index) => ({
      role: index % 2 ? 'assistant' as const : 'user' as const,
      content: `Historical message ${index + 1}`,
    })));
    const api = await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/long-history#long-history-message-21');

    await expect(page.locator('#long-history-message-21')).toContainText('Historical message 21');
    await expect(page.locator('.messages-container[data-virtualized="true"]')).toBeVisible();
    expect(await page.locator('.message').count()).toBeLessThan(45);
    expect(api.requests.some(request => request.path === '/api/sessions/long-history/messages')).toBe(true);

    await page.getByRole('button', { name: 'More conversation actions', exact: true }).click();
    await page.getByRole('button', { name: 'Conversation map' }).first().click();
    const minimap = page.getByRole('complementary', { name: 'Conversation map' });
    await expect(minimap).toContainText('160 of 400 loaded');
    await expect(minimap.getByRole('link', { name: 'Download full history' }))
      .toHaveAttribute('href', '/api/sessions/long-history/export?format=json');

    await minimap.locator('.minimap-entry').filter({ hasText: 'Historical message 321' }).click();
    await expect(page.locator('#long-history-message-321')).toBeVisible();
    await expect(page.getByText('Some messages are not loaded')).toBeVisible();
    const gapButton = page.getByRole('button', { name: 'Load omitted messages' });
    const anchorBefore = await page.locator('#long-history-message-321').evaluate(element => element.getBoundingClientRect().top);
    await gapButton.click();
    await expect(minimap).toContainText('240 of 400 loaded');
    // Filling an older window is not live unread output.
    await expect(page.getByRole('button', { name: /Back to bottom \(\d+\)/ })).toHaveCount(0);
    expect(await page.locator('.message').count()).toBeLessThan(45);
    await expect.poll(async () => Math.abs(
      await page.locator('#long-history-message-321').evaluate(element => element.getBoundingClientRect().top) - anchorBefore,
    )).toBeLessThan(3);
  });

  test('restaure la dernière conversation et navigue précédent/suivant sans état fantôme', async ({ page }) => {
    await installMockApi(page, {
      sessions: [
        mockSession('navigation-one', 'Navigation one'),
        mockSession('navigation-two', 'Navigation two'),
        mockSession('navigation-three', 'Navigation three'),
      ],
    });
    await page.goto('/chat/navigation-two?cwd=%2Fworkspace');
    await expect(page.locator('.chat-toolbar strong')).toHaveText('Navigation two');
    await expect.poll(() => page.evaluate(() => Object.values(sessionStorage).some(value => value.includes('navigation-two')))).toBe(true);

    await page.goto('/?cwd=%2Fworkspace');
    await expect(page).toHaveURL(/\/chat\/navigation-two\?cwd=%2Fworkspace$/);
    const more = page.getByRole('button', { name: 'More conversation actions', exact: true });
    const previous = page.getByRole('button', { name: 'Previous conversation', exact: true });
    const next = page.getByRole('button', { name: 'Next conversation', exact: true });
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await previous.click();
    await expect(page).toHaveURL(/\/chat\/navigation-one/);
    await more.click(); await expect(previous).toBeDisabled(); await next.click();
    await more.click(); await next.click();
    await expect(page).toHaveURL(/\/chat\/navigation-three/);
    await more.click(); await expect(next).toBeDisabled();
  });

  test('restaure la position de lecture virtualisée après navigation et rechargement', async ({ page }) => {
    const longSession = mockSession('scroll-session', 'Scroll session', Array.from({ length: 180 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' as const : 'assistant' as const,
      content: `Scroll marker ${index}: ${'content '.repeat(14)}`,
    })));
    await installMockApi(page, { sessions: [longSession, mockSession('scroll-other', 'Other session')] });
    await page.goto('/chat/scroll-session?cwd=%2Fworkspace#scroll-session-message-50');
    const conversation = page.getByRole('log', { name: 'Conversation messages' });
    await expect(conversation).toHaveAttribute('data-virtualized', 'true');
    // Finish the deep-link handoff, then let reader input retire its settling lease.
    await expect(page.locator('#scroll-session-message-50')).toBeInViewport();
    // The lazy explorer moves into the rail and can shift the log past its old left edge.
    await conversation.hover();
    const initialTop = await conversation.evaluate(element => element.scrollTop);
    await page.mouse.wheel(0, -720);
    await expect.poll(() => conversation.evaluate(element => element.scrollTop)).toBeLessThan(initialTop);
    // Place a real, partially visible virtual window near the boundary where
    // the reader controls can change the log geometry after scrolling.
    const marker = page.locator('#scroll-session-message-44');
    await expect(marker).toBeAttached();
    await conversation.evaluate(element => {
      const target = document.getElementById('scroll-session-message-44')!;
      element.scrollTop += target.getBoundingClientRect().top - element.getBoundingClientRect().top - 15;
    });
    await page.waitForTimeout(350);
    const anchor = await conversation.evaluate(element => {
      const top = element.getBoundingClientRect().top;
      const item = Array.from(element.querySelectorAll<HTMLElement>('article.message[id]'))
        .find(candidate => candidate.getBoundingClientRect().bottom >= top);
      return item ? { id: item.id, offset: item.getBoundingClientRect().top - top } : undefined;
    });
    expect(anchor).toBeTruthy();
    const savedScroll = () => page.evaluate(() => {
      const key = Object.keys(sessionStorage).find(candidate => candidate.startsWith('ai-harness:scroll:v1:'));
      return key ? JSON.parse(sessionStorage.getItem(key) ?? '{}')['scroll-session'] as { anchorId?: string; anchorOffset?: number } : undefined;
    });
    await expect.poll(savedScroll).toMatchObject({ anchorId: anchor!.id, anchorOffset: anchor!.offset });

    const more = page.getByRole('button', { name: 'More conversation actions', exact: true });
    await more.click(); await page.getByRole('button', { name: 'Next conversation' }).click();
    await expect(page).toHaveURL(/\/chat\/scroll-other/);
    await expect.poll(savedScroll).toMatchObject({ anchorId: anchor!.id });
    await more.click(); await page.getByRole('button', { name: 'Previous conversation' }).click();
    await expect(page).toHaveURL(/\/chat\/scroll-session/);
    const anchorDrift = () => conversation.evaluate((element, saved) => {
      const item = document.getElementById(saved.id);
      return item ? Math.abs(item.getBoundingClientRect().top - element.getBoundingClientRect().top - saved.offset) : 10_000;
    }, anchor!);
    await expect.poll(anchorDrift).toBeLessThan(35);

    await page.waitForTimeout(350);
    await page.reload();
    await expect(conversation).toHaveAttribute('data-virtualized', 'true');
    await expect.poll(anchorDrift).toBeLessThan(35);
    const savedEntries = await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find(candidate => candidate.startsWith('ai-harness:scroll:v1:'));
      return key ? Object.keys(JSON.parse(sessionStorage.getItem(key) ?? '{}')).length : 0;
    });
    expect(savedEntries).toBeGreaterThan(0);
    expect(savedEntries).toBeLessThanOrEqual(24);
  });

  test('distinguishes delayed conversation history from an empty saved chat', async ({ page }) => {
    const session = mockSession('delayed-history', 'Delayed history', [{ role: 'assistant', content: 'Saved reply arrived.' }]);
    const api = await installMockApi(page, { sessions: [session] });
    const started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    await page.route('**/api/agent/sessions/delayed-history/state?*', async route => {
      started.resolve(); await finish.promise; await route.fallback();
    });
    try {
      await page.goto('/chat/delayed-history?cwd=%2Fworkspace');
      await started.promise;
      await expect(page.getByRole('log').getByRole('status')).toHaveText('Loading…');
      await expect(page.getByText('No messages yet.', { exact: true })).toHaveCount(0);
      await page.getByRole('textbox', { name: 'Message composer', exact: true }).fill('Unsent while history arrives');
    } finally { finish.resolve(); }
    await expect(page.getByRole('log')).toContainText('Saved reply arrived.');
    await expect(page.locator('.chat-history-loading')).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toHaveValue('Unsent while history arrives');
    expect(api.requests.some(r => r.method === 'POST' && r.path === '/api/agent/runs')).toBe(false);
  });

  for (const cached of [false, true]) test(`retire un deep link supprimé du cache et propose une conversation valide (${cached ? 'catalogue obsolète' : 'absent'})`, async ({ page }) => {
    const available = mockSession('available', 'Available conversation');
    const stale = mockSession('deleted', 'Stale conversation', [{ role: 'assistant', content: 'Old reply.' }]);
    const api = await installMockApi(page, { sessions: cached ? [available, stale] : [available] });
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    let intercepted = 0;
    if (cached) {
      const finish = Promise.withResolvers<void>();
      await page.route('**/api/agent/sessions/deleted/state?*', async route => {
        intercepted++;
        await finish.promise;
        await route.fulfill({ status: 404, json: { error: 'Session not found' } });
      });
      await page.goto('/chat/available?cwd=%2Fworkspace');
      await draft.fill('Keep this other conversation draft');
      try {
        await page.locator('.sidebar-nav').getByRole('link', { name: /Stale conversation/ }).click();
        await expect(page.locator('.chat-toolbar strong')).toHaveText('Stale conversation');
      } finally { finish.resolve(); }
    } else await page.goto('/chat/deleted?cwd=%2Fworkspace');

    const unavailable = page.getByRole('alert');
    await expect(unavailable.getByRole('heading', { name: 'Conversation unavailable' })).toBeVisible();
    const stateRequests = () => intercepted + api.requests.filter(request => request.path === '/api/agent/sessions/deleted/state').length;
    await page.waitForTimeout(300);
    const settledRequestCount = stateRequests();
    expect(settledRequestCount).toBeGreaterThan(0);
    await page.waitForTimeout(1_200);
    expect(stateRequests()).toBe(settledRequestCount);
    await unavailable.getByRole('button', { name: 'Open an available conversation' }).click();
    await expect(page).toHaveURL(/\/chat\/available/);
    await expect(page.locator('.chat-toolbar strong')).toHaveText('Available conversation');
    if (cached) await expect(draft).toHaveValue('Keep this other conversation draft');
  });

  test('affiche les diagnostics complets de session et l’export', async ({ page }) => {
    const session = mockSession('diagnostics', 'Diagnostics', [
      { role: 'user', content: 'Analyse' },
      { role: 'assistant', content: 'Je lance un outil' },
      { role: 'tool', content: 'Résultat' },
    ]);
    session.messages[1]!.blocks = [{ type: 'tool_call', id: 'call-1', name: 'read', input: {} }];
    session.messages[2]!.blocks = [{ type: 'tool_result', toolCallId: 'call-1', content: 'Résultat' }];
    session.gitBranch = 'feature/info';
    session.metadata = { estimatedContextTokens: 2_000 };
    session.model = 'mock-model';
    session.providerConfig = { type: 'mock', contextWindowTokens: 8_000 };
    session.usage = {
      inputTokens: 1_000, outputTokens: 250, cacheReadTokens: 500,
      cacheWriteTokens: 100, totalTokens: 2_000, costUsd: 0.012345,
    };
    await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/diagnostics');
    const branches = page.getByRole('button', { name: 'Branches', exact: true });
    await branches.click();
    await expect(page.getByRole('navigation', { name: 'Branches' })).toBeVisible();
    await page.getByRole('button', { name: 'Information' }).click();
    await expect(page.getByRole('navigation', { name: 'Branches' })).toBeHidden();
    await expect(branches).toHaveAttribute('aria-expanded', 'false');

    const info = page.getByRole('complementary', { name: 'Information' });
    await expect(info).toContainText('diagnostics.jsonl');
    await expect(info).toContainText('/workspace');
    await expect(info).toContainText('feature/info');
    await expect(info).toContainText('mock / mock-model');
    await expect(info).toContainText('1 / 1 calls / results');
    await expect(info).toContainText('≈2000 / 8000 (25.0%)');
    await expect(info).toContainText('500 / 100 · 50.0%');
    await expect(info.getByRole('link', { name: 'Download full history' })).toHaveAttribute('href', '/api/sessions/diagnostics/export?format=json');
  });

  test('copies a persisted user entry while its source run continues', async ({ page }) => {
    const api = await installMockApi(page, { sessions: [mockSession('running-source', 'Running source', [
      { role: 'user', content: 'Persisted question' }, { role: 'assistant', content: 'Persisted answer' },
    ])], holdAgentRun: true });
    await page.goto('/chat/running-source');
    await page.getByPlaceholder(/Type your message/).fill('Continue in the source');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit from here' })).toHaveCount(0);
    await page.locator('.message.user').first().getByRole('button', { name: 'New chat from here' }).click();
    await expect(page).toHaveURL(/\/chat\/e2e-session-1/);
    await expect(page.locator('.message.user')).toHaveCount(1);
    await expect(page.locator('.message.user')).toContainText('Persisted question');
    expect(api.requests.some(request => /\/stop$/.test(request.path))).toBe(false);
    expect(api.requests.find(request => request.path === '/api/sessions/running-source/clone')?.body)
      .toMatchObject({ messageId: 'running-source-message-1' });
    await page.goto('/chat/running-source');
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
    await expect(page.locator('.message.user').last()).toContainText('Continue in the source');
  });

  test('renvoie une édition dans la même conversation et permet une copie indépendante', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('source', 'Conversation source', [
        { role: 'user', content: 'Point de branchement' },
        { role: 'assistant', content: 'Réponse' },
      ])],
    });
    await page.goto('/chat/source');
    const userMessage = page.locator('.message.user');
    await userMessage.getByRole('button', { name: 'Edit from here' }).click();
    await expect(page).toHaveURL(/\/chat\/source/);
    await expect(page.getByPlaceholder(/Type your message/)).toHaveValue('Point de branchement');
    expect(api.requests.some(request => request.path === '/api/agent/sessions/source/history')).toBe(false);
    await page.getByRole('button', { name: 'Cancel history edit' }).click();
    await expect(page.getByPlaceholder(/Type your message/)).toHaveValue('');
    await userMessage.getByRole('button', { name: 'Edit from here' }).click();
    await page.reload();
    expect(api.requests.some(request => request.path === '/api/agent/sessions/source/history')).toBe(false);
    await expect(page.getByRole('button', { name: 'Cancel history edit' })).toHaveCount(0);
    await userMessage.getByRole('button', { name: 'Edit from here' }).click();
    await page.getByPlaceholder(/Type your message/).fill('Edited question');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page).toHaveURL(/\/chat\/source/);
    await expect(page.locator('.message.user')).toHaveCount(1);
    await expect(page.locator('.message.user')).toContainText('Edited question');
    expect(api.requests.find(request => request.method === 'POST' && request.path === '/api/agent/sessions/source/history')?.body)
      .toMatchObject({ entryId: 'source-message-1', beforeUser: true });
    expect(api.requests.find(request => request.method === 'POST' && request.path === '/api/agent/runs')?.body)
      .toMatchObject({ sessionId: 'source', expectedActiveLeafId: null });
    expect(api.requests.some(request => request.path === '/api/sessions/source/fork')).toBe(false);

    const edited = api.sessions.find(session => session.id === 'source')!.messages.find(message => message.role === 'user')!;
    await page.locator('.message.user').getByRole('button', { name: 'New chat from here' }).click();
    await expect(page).toHaveURL(/\/chat\/e2e-session-1/);
    const clone = api.sessions.find(session => session.id === 'e2e-session-1');
    expect(clone?.parentId).toBeUndefined();
    expect(api.requests.find(request => request.method === 'POST' && request.path === '/api/sessions/source/clone')?.body)
      .toMatchObject({ messageId: edited.id });
  });
});
