import { expect, test } from './fixtures/test-budget';
import { expectContrast } from './fixtures/contrast';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
  ['en', 820, 'dark'], ['fr', 820, 'light'],
] as const) test.describe(`PWA notice ${locale} ${width} ${theme}`, () => {
  const narrow = width < 400, tablet = width === 820;
  test.use({ viewport: { width, height: narrow || tablet ? 844 : 900 }, hasTouch: narrow || tablet, isMobile: narrow || tablet, colorScheme: theme });
  if (!tablet) test('keeps the offline notice, install action and phone draft reachable', async ({ context, page }, testInfo) => {
    const fr = locale === 'fr', draft = fr ? 'Notes non envoyées' : 'Unsent review notes';
    const api = await installMockApi(page, { sessions: [mockSession('notice', fr ? 'Revue du checkout' : 'Checkout review')] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/notice?cwd=%2Fworkspace');
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const notice = page.locator('.pwa-status');
    await composer.fill(draft);
    await context.setOffline(true);
    try {
      await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
      await page.evaluate(() => {
        const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt: async () => { document.documentElement.dataset.fixtureInstallPrompted = 'yes'; },
          userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
        });
        window.dispatchEvent(event);
      });
      const install = notice.getByRole('button', { name: fr ? 'Installer l’application' : 'Install app', exact: true });
      await expect(install).toBeInViewport({ ratio: 1 });
      await expect(notice).toBeInViewport({ ratio: 1 });
      await expect(composer).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('offline.png'), animations: 'disabled' });
      if (narrow) {
        const footer = (await page.locator('.input-container').boundingBox())!;
        expect(footer.y + footer.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
        await composer.click({ trial: true });
        await install.tap();
      } else {
        await install.press('Enter');
      }
      await expect(page.locator('html')).toHaveAttribute('data-fixture-install-prompted', 'yes');
      await expect(install).toHaveCount(0);
      await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
    } finally { await context.setOffline(false); }
    await expect(notice).toHaveCount(0);
    await expect(composer).toHaveValue(draft);
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/agent/runs')).toBe(false);
    await expect(page).toHaveURL(/\/chat\/notice\?cwd=%2Fworkspace$/);
  });

  if (narrow) test('keeps the loaded file actions above the offline notice', async ({ context, page }, testInfo) => {
    const fr = locale === 'fr', file = 'notes.txt';
    const api = await installMockApi(page, { sessions: [mockSession('notice-files', 'Checkout review')],
      workspaceFiles: [{ path: file, content: 'Keep the loaded source readable.\n' }] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/notice-files?cwd=%2Fworkspace');
    const explorer = page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    await explorer.tap();
    const files = page.locator('.workspace-panel.panel-open');
    await files.getByRole('button', { name: file, exact: true }).tap();
    const source = files.getByText('Keep the loaded source readable.', { exact: true });
    const download = files.getByRole('link', { name: fr ? 'Télécharger' : 'Download', exact: true });
    await expect(source).toBeInViewport({ ratio: 1 });
    const contentReads = () => api.requests.filter(request => request.path === '/api/files/content').length;
    const before = contentReads();
    expect(before).toBeGreaterThan(0);
    await download.focus();
    await context.setOffline(true);
    const notice = page.locator('.pwa-status');
    try {
      await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
      await expect(notice).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('files-offline.png'), animations: 'disabled' });
      const panel = (await files.boundingBox())!;
      expect(panel.y + panel.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
      await expect(source).toBeInViewport({ ratio: 1 });
      await expect(download).toBeFocused();
      await download.click({ trial: true });
    } finally { await context.setOffline(false); }
    await expect(notice).toHaveCount(0);
    await expect(download).toBeFocused();
    await expect(files.getByRole('tab', { name: file, selected: true })).toBeVisible();
    expect(contentReads()).toBe(before);
  });

  test('keeps the side draft and Stop above the offline notice', async ({ context, page }, testInfo) => {
    const fr = locale === 'fr', draft = fr ? 'Brouillon latéral' : 'Side draft';
    const parent = mockSession('notice-parent', 'Checkout review');
    const side = mockSession('notice-side', fr ? 'Lecture latérale' : 'Side reading', [
      { role: 'assistant', content: fr ? 'Réponse enregistrée.' : 'Saved answer.' },
    ]);
    const api = await installMockApi(page, { sessions: [parent] });
    await page.route('**/api/sessions/notice-parent/side-chats', route => route.fulfill({ json: [
      { id: side.id, title: side.title, updatedAt: side.updatedAt },
    ] }));
    await page.route('**/api/agent/sessions/notice-side/state?*', route => route.fulfill({ json: {
      sessionId: side.id, lastSequence: 0, session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
      run: { id: 'notice-side-run', sessionId: side.id, cwd: parent.cwd, provider: 'mock', phase: 'streaming', steerQueue: [], followUpQueue: [], lastSequence: 0 },
    } }));
    await page.route('**/api/agent/sessions/notice-side/events?*', route => route.fulfill({ contentType: 'text/event-stream',
      body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`,
    }));
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: locale === 'en', theme }));
    }, { locale, theme });
    await page.goto('/chat/notice-parent?cwd=%2Fworkspace&side=notice-side');
    const address = page.url();
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const composer = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message' });
    const stop = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
    const reply = pane.getByText(side.messages[0]!.content, { exact: true });
    const buttons = [pane.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }), stop,
      pane.getByRole('button', { name: fr ? 'Supprimer le chat latéral' : 'Delete side chat', exact: true })];
    await composer.fill(draft);
    await expect(stop).toBeVisible();
    await expect(reply).toBeInViewport({ ratio: 1 });
    const before = (await pane.boundingBox())!;
    await context.setOffline(true);
    const notice = page.locator('.pwa-status');
    try {
      await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
      await expect(notice).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('side-offline.png'), animations: 'disabled', caret: 'hide' });
      const panel = (await pane.boundingBox())!;
      expect(panel.y + panel.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
      expect(panel.x).toBe(before.x);
      expect(panel.width).toBe(before.width);
      if (tablet) {
        expect(panel.x).toBeGreaterThan(0);
        expect(panel.x + panel.width).toBe(width);
      }
      await expect(buttons[2]).toBeDisabled();
      if (width === 320 || tablet) {
        const boxes = await Promise.all(buttons.map(button => button.boundingBox()));
        for (const [index, box] of boxes.entries()) {
          expect(box!.y).toBe(boxes[0]!.y);
          expect(box!.width).toBeGreaterThanOrEqual(44);
          expect(box!.height).toBeGreaterThanOrEqual(44);
          if (index) expect(boxes[index - 1]!.x + boxes[index - 1]!.width).toBeLessThanOrEqual(box!.x);
        }
      }
      await expect(reply).toBeInViewport({ ratio: 1 });
      await expect(composer).toBeFocused();
      await stop.click({ trial: true });
    } finally { await context.setOffline(false); }
    await expect(notice).toHaveCount(0);
    await expect(composer).toHaveValue(draft);
    await expect(composer).toBeFocused();
    await expect(page).toHaveURL(address);
    if (tablet) {
      const close = pane.getByRole('button', { name: fr ? 'Fermer le panneau latéral' : 'Close side chat panel', exact: true });
      const files = page.locator('.mobile-files');
      await files.click({ trial: true });
      const box = (await close.boundingBox())!, launcher = (await files.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(launcher.x);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await close.tap();
      await expect(pane).toHaveCount(0);
    }
    expect(api.requests.some(request => request.method === 'POST' && /\/api\/agent\/runs(?:\/.*)?$/.test(request.path))).toBe(false);
  });
  test('keeps the loaded child history above the offline notice', async ({ context, page }, testInfo) => {
    const fr = locale === 'fr', text = fr ? 'Réponse de l’agent enfant.' : 'Saved child reply.';
    const parent = mockSession('notice-family', 'Checkout review');
    const child = { ...mockSession('notice-child', 'Independent review', [
      ...Array.from({ length: 10 }, (_, index) => ({ role: 'assistant' as const,
        content: `${fr ? 'Note de vérification' : 'Review note'} ${index + 1}` })),
      { role: 'assistant', content: text },
    ]), parentId: parent.id, metadata: { subagent: true } };
    const api = await installMockApi(page, { sessions: [parent, child] });
    let reads = 0;
    await page.route('**/api/sessions/notice-child/messages?*', route => {
      reads++;
      const params = new URL(route.request().url()).searchParams;
      expect(params.get('expectedCwd')).toBe(parent.cwd);
      expect(params.get('expectedParentId')).toBe(parent.id);
      return route.fulfill({ json: { source: { id: child.id, title: child.title, cwd: parent.cwd }, messages: child.messages } });
    });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: locale === 'en', theme }));
    }, { locale, theme });
    await page.goto('/chat/notice-family?cwd=%2Fworkspace');
    await page.locator('.subagent-toggle').click();
    await page.getByRole('button', { name: child.title, exact: true }).click();
    const panel = page.getByRole('complementary', { name: fr ? 'Historique de l’agent enfant' : 'Child agent history', exact: true });
    const close = panel.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
    const log = panel.getByRole('log');
    const reply = log.getByText(text, { exact: true });
    const copy = log.getByRole('button', { name: fr ? 'Copier le message' : 'Copy message', exact: true }).last();
    // Finish the lazy Markdown reflow before measuring the selected tail.
    await expect(log.locator('.markdown-content:not(.markdown-loading)').filter({ hasText: text })).toBeAttached();
    await expect(close).toBeFocused();
    await context.setOffline(true);
    const notice = page.locator('.pwa-status');
    try {
      await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
      await log.evaluate(element => { element.scrollTop = element.scrollHeight; });
      await page.screenshot({ path: testInfo.outputPath('child-offline.png'), animations: 'disabled', caret: 'hide' });
      const box = (await panel.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
      await expect(reply).toBeInViewport({ ratio: 1 });
      await expect(copy).toBeInViewport({ ratio: 1 });
      await copy.click({ trial: true });
      await expect(close).toBeFocused();
    } finally { await context.setOffline(false); }
    await expect(notice).toHaveCount(0);
    await expect(close).toBeFocused();
    await expect(reply).toBeVisible();
    await expect(page).toHaveURL(/\/chat\/notice-family\?cwd=%2Fworkspace$/);
    if (tablet) {
      const files = page.locator('.mobile-files');
      const details = panel.getByRole('link', { name: fr ? 'Ouvrir le détail' : 'Open details', exact: true });
      await expect(panel.getByRole('heading', { name: child.title, exact: true })).toBeVisible();
      await expect(details).toHaveAttribute('href', '/chat/notice-child?cwd=%2Fworkspace');
      await details.click({ trial: true });
      await files.click({ trial: true });
      const box = (await close.boundingBox())!, launcher = (await files.boundingBox())!, link = (await details.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(launcher.x);
      expect(link.x + link.width).toBeLessThanOrEqual(box.x);
      expect(Math.abs((link.y + link.height / 2) - (box.y + box.height / 2))).toBeLessThan(1);
      for (const target of [box, link]) {
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }
      await close.tap();
      await expect(panel).toHaveCount(0);
      await expect(page).toHaveURL(/\/chat\/notice-family\?cwd=%2Fworkspace$/);
    }
    expect(reads).toBe(1);
    expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
  });
});

for (const width of [320, 1440]) test.describe(`Global feedback ${width}`, () => {
  const phone = width === 320;
  test.use({ viewport: { width, height: phone ? 480 : 900 }, hasTouch: phone, isMobile: phone });

  test('keeps urgent and successful notices separate from the active run controls', async ({ context, page }, testInfo) => {
    const api = await installMockApi(page, { sessions: [mockSession('feedback', 'Feedback review')], holdAgentRun: true });
    const boot = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    await page.route('**/api/auth/status', async route => {
      await boot.promise;
      await route.fallback();
    });
    const profiles = ['Readback', 'Review', ...Array.from({ length: 7 }, (_, index) => `${index}-${'A'.repeat(100)}`)];
    await page.route('**/api/subagents/runs', async route => {
      await finish.promise;
      await route.fulfill({ json: profiles.map((profileName, index) => ({
        id: `audit-child-${index}`, profileName, attention: true,
        status: index === 0 ? 'completed' : 'failed',
      })) });
    });
    const scheme = phone ? 'dark' : 'light';
    await page.emulateMedia({ colorScheme: scheme });
    await page.addInitScript(scheme => {
      localStorage.setItem('ai-harness-locale', 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme: `reference-contrast-${scheme}` }));
    }, scheme);
    const draft = '  Keep the unsent draft.  ';
    try {
      await page.goto('/chat/feedback?cwd=%2Fworkspace');
      const loading = page.locator('.app-loading[role="status"]');
      await expect(loading).toHaveText('Loading…');
      await page.screenshot({ path: testInfo.outputPath('initializing.png'), animations: 'disabled' });
      boot.resolve();
      const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
      const send = page.getByRole('button', { name: 'Send', exact: true });
      await composer.fill('Run the synthetic review.');
      await send.click();
      const stop = page.getByRole('button', { name: 'Stop model', exact: true });
      await expect(stop).toBeVisible();
      await composer.fill(draft);
      await composer.evaluate((input: HTMLTextAreaElement) => input.setSelectionRange(2, 6));
      const shelf = page.locator('.status-center');
      const urgent = shelf.getByRole('alert'), polite = shelf.getByRole('status');
      await expect(urgent).toBeAttached();
      await expect(polite).toBeAttached();
      finish.resolve();
      await expect(urgent).toContainText('Review child agent needs attention.');
      await expect(polite).toContainText('Readback child agent completed.');
      const cards = shelf.locator('.status-notice');
      await expect(cards).toHaveCount(profiles.length);
      await expectContrast(cards, 'color', 7);
      await expectContrast(shelf.locator('.status-notice button'), 'color', 3);
      await expectContrast(stop, 'color', 7);
      await page.emulateMedia({ forcedColors: 'active' });
      await expect(urgent).toContainText('Review child agent needs attention.');
      await expect(polite).toContainText('Readback child agent completed.');
      await expectContrast(cards);
      const close = urgent.getByRole('button', { name: 'Close', exact: true }).first();
      await expect(close).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('forced-feedback.png'), animations: 'disabled', caret: 'hide' });
      await page.emulateMedia({ forcedColors: 'none' });
      await context.setOffline(true);
      await expect(page.locator('.pwa-status').getByRole('alert')).toContainText('Offline');
      await expect(composer).toBeFocused();
      expect(await composer.evaluate((input: HTMLTextAreaElement) => [input.selectionStart, input.selectionEnd])).toEqual([2, 6]);
      expect(await shelf.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
      for (const control of [composer, stop]) {
        expect(await control.evaluate(element => {
          const box = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        })).toBe(true);
      }
      await expect(close).toBeInViewport({ ratio: 1 });
      if (phone) {
        const box = (await close.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({ path: testInfo.outputPath('overlap.png'), animations: 'disabled', caret: 'hide' });
      await context.setOffline(false);
      await expect(page.locator('.pwa-status')).toHaveCount(0);
      await expect(composer).toBeFocused();
      await expect(composer).toHaveValue(draft);
      await stop.click({ trial: true });
      await page.screenshot({ path: testInfo.outputPath('reconnected.png'), animations: 'disabled', caret: 'hide' });
      await close.click();
      await expect(shelf.locator('.status-notice')).toHaveCount(profiles.length - 1);
      await expect(polite).toContainText('Readback child agent completed.');
      await expect(page).toHaveURL(/\/chat\/feedback\?cwd=%2Fworkspace$/);
      expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
      expect(api.requests.some(request => request.method === 'POST' && request.path.endsWith('/stop'))).toBe(false);
    } finally {
      boot.resolve();
      finish.resolve();
      await context.setOffline(false);
    }
  });
});

test.describe('Application shell', () => {
  test('expose le manifeste et le fallback hors ligne de la PWA', async ({ request }) => {
    const manifestResponse = await request.get('/manifest.webmanifest');
    expect(manifestResponse.ok()).toBe(true);
    expect(await manifestResponse.json()).toMatchObject({
      name: 'AiHarness',
      start_url: '/',
      display: 'standalone',
    });
    await expect.poll(async () => (await request.get('/sw.js')).status()).toBe(200);
    await expect.poll(async () => (await request.get('/offline.html')).status()).toBe(200);
  });

  test('conserve un shell utile hors ligne via le service worker', async ({ page, context }) => {
    await page.goto('/');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome to AiHarness' })).toBeVisible();
    // The heading can render before the worker has cached the lazy sidebar's imports.
    const navigation = page.getByRole('complementary', { name: 'Main navigation', exact: true });
    await expect(navigation).toBeVisible();

    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Welcome to AiHarness' })).toBeVisible();
      await expect(navigation).toBeVisible();
      await expect(page.getByText(/Offline.*server actions/i)).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test('affiche l’état vide et permet d’ouvrir les réglages', async ({ page }) => {
    await installMockApi(page);

    await page.goto('/');

    await expect(page).toHaveTitle(/AiHarness/i);
    await expect(page.getByRole('heading', { name: 'AiHarness', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome to AiHarness' })).toBeVisible();
    await expect(page.getByText('Select a conversation or create a new one.')).toBeVisible();

    await page.getByRole('button', { name: /settings/i }).click();
    await expect(page).toHaveURL(/\/settings(?:\?|$)/);
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  });

  test('reste navigable lorsque l’API est indisponible', async ({ page }) => {
    const api = await installMockApi(page, { unavailable: true });

    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Welcome to AiHarness' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New chat' })).toBeEnabled();

    await page.getByRole('button', { name: /settings/i }).click();
    await expect(page).toHaveURL(/\/settings(?:\?|$)/);
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect.poll(() => api.requests.length).toBeGreaterThanOrEqual(2);
  });

  test('gère une route inconnue sans faire disparaître la navigation', async ({ page }) => {
    await installMockApi(page);

    await page.goto('/route-inconnue');

    await expect(page.getByRole('heading', { name: 'AiHarness', exact: true })).toBeVisible();
    await expect(page.getByRole('navigation')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New chat' })).toBeVisible();
    await expect(page.locator('main')).toBeVisible();
  });

  test('demande une décision persistée même si le dossier frais paraît fiable', async ({ page }) => {
    const api = await installMockApi(page, {
      workspaceTrusted: true,
      workspaceOperationTrusted: false,
    });

    await page.goto('/');

    const warning = page.getByRole('button', { name: /Project not trusted/i });
    await warning.click();
    const dialog = page.getByRole('alertdialog', { name: 'Trust this project?' });
    await expect(dialog).toContainText('/workspace');
    await expect(dialog).toContainText(/execute code and modify files/i);
    await expect(dialog.getByRole('heading', { name: 'Trust this project?' })).toBeFocused();
    await page.keyboard.press('Enter');
    expect(api.requests.some(request => request.method === 'POST' && request.path === '/api/workspaces/trust')).toBe(false);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(warning).toBeFocused();
    await warning.click();
    const release = Promise.withResolvers<void>();
    await page.route('**/api/workspaces/trust', async route => {
      await release.promise;
      await route.fulfill({ status: 503, json: { error: 'Synthetic trust refusal.' } });
    }, { times: 1 });
    const trust = dialog.getByRole('button', { name: 'Trust project', exact: true });
    try {
      await Promise.all([page.waitForRequest('**/api/workspaces/trust'), trust.click()]);
      await expect(dialog).toHaveAttribute('aria-busy', 'true');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
    } finally { release.resolve(); }
    await expect(dialog.getByRole('alert')).toHaveText('Synthetic trust refusal.');
    await expect(page.locator('.sidebar-error')).toHaveCount(0);
    await expect(trust).toBeFocused();
    await trust.click();

    await expect(warning).toHaveCount(0);
    expect(api.requests.some(request => request.method === 'POST'
      && request.path === '/api/workspaces/trust'
      && (request.body as { confirm?: boolean })?.confirm === true)).toBe(true);
  });

  for (const viewport of [
    { name: 'mobile', width: 375, height: 667 },
    { name: 'tablette', width: 768, height: 1024 },
  ]) {
    test(`s’adapte au viewport ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(() => localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({
        version: 4, sidebarVisible: false, filesOpen: false,
      })));
      await installMockApi(page);

      await page.goto('/');

      await expect(page.locator('body')).toBeVisible();
      await expect(page.getByRole('button', { name: 'New chat' })).toHaveCount(0);
      const phone = viewport.width <= 640;
      const toggle = page.getByRole('button', { name: 'Toggle navigation' });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const navigation = page.getByRole(phone ? 'dialog' : 'complementary', { name: 'Main navigation' });
      await expect(navigation).toBeVisible();
      if (!phone) {
        const rail = (await navigation.boundingBox())!, main = (await page.getByRole('main').boundingBox())!;
        expect(rail.x + rail.width).toBeLessThanOrEqual(main.x);
      }
      await expect(navigation.getByRole('button', { name: 'New chat' })).toBeVisible();
      await expect(navigation.getByRole('button', { name: /settings/i })).toBeVisible();
      const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(documentWidth).toBeLessThanOrEqual(viewport.width);
    });
  }
});
