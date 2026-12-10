import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`PWA notice ${locale} ${width} ${theme}`, () => {
  const narrow = width < 400;
  test.use({ viewport: { width, height: narrow ? 844 : 900 }, hasTouch: narrow, isMobile: narrow, colorScheme: theme });
  test('keeps the offline notice, install action and phone draft reachable', async ({ context, page }, testInfo) => {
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
    const download = files.locator('.file-viewer footer a[download]');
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

    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Welcome to AiHarness' })).toBeVisible();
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

    await page.getByRole('button', { name: /Project not trusted/i }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Trust this project?' });
    await expect(dialog).toContainText('/workspace');
    await expect(dialog).toContainText(/execute code and modify files/i);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: /Project not trusted/i }).click();
    await dialog.getByRole('button', { name: 'Trust project' }).click();

    await expect(page.getByRole('button', { name: /Project not trusted/i })).toHaveCount(0);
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
      await installMockApi(page);

      await page.goto('/');

      await expect(page.locator('body')).toBeVisible();
      await expect(page.getByRole('button', { name: 'New chat' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Toggle navigation' }).click();
      await expect(page.getByRole('dialog', { name: 'Main navigation' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'New chat' })).toBeVisible();
      await expect(page.getByRole('button', { name: /settings/i })).toBeVisible();
      const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(documentWidth).toBeLessThanOrEqual(viewport.width);
    });
  }
});
