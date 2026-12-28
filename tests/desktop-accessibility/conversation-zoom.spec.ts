import type { Locator } from '@playwright/test';
import { expect, test, type Desktop } from './desktop';
import { installMockApi, mockSession } from '../../e2e/fixtures/mock-api';

for (const [locale, theme] of [['en', 'dark'], ['fr', 'light']] as const) {
  const fr = locale === 'fr';

  async function hearNotesTab(desktop: Desktop, files: Locator, tab: Locator) {
    await desktop.clickContent(tab);
    await expect(tab).toBeFocused();
    // Opening the file can focus the tab before the click. Require a fresh
    // announcement on keyboard return, not queued speech from opening it.
    const closeName = fr ? 'Fermer le fichier notes.md' : 'Close file notes.md';
    await desktop.key('Tab', 'Tab');
    await expect(files.getByRole('button', { name: closeName, exact: true })).toBeFocused();
    await desktop.queryButton(closeName);
    await desktop.key('Control_L');
    const tabMark = desktop.mark();
    await desktop.key('Shift+Tab', 'Shift+Tab');
    await expect(tab).toBeFocused();
    await desktop.spoken(tabMark, 'notes.md page tab');
  }

  test(`Chat ${locale}: native 200% Files Escape, draft and targeted Stop`, async ({ desktop }) => {
    const { page } = desktop;
    const sessionId = `zoom-${locale}`;
    const readName = fr ? 'Lire les notes' : 'Read the notes';
    const api = await installMockApi(page, {
      holdAgentRun: true,
      sessions: [mockSession(sessionId, fr ? 'Vérification du checkout' : 'Checkout review', [
        { role: 'assistant', content: `[${readName}](file:notes.md)` },
      ])],
      workspaceFiles: [{ path: 'notes.md', content: '# Checkout notes\n\nDisposable review fixture.', language: 'markdown' }],
    });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto(`/chat/${sessionId}?cwd=%2Fworkspace`);
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const send = page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
    const stopName = fr ? 'Arrêter le modèle' : 'Stop model';
    const stop = page.getByRole('button', { name: stopName, exact: true });
    const submitted = 'Disposable zoom run';
    const parked = 'Unsent at native zoom';
    await expect(composer).toBeVisible();
    await desktop.clickContent(composer);
    await desktop.type(submitted);
    await expect(send).toBeEnabled();
    const admitted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/agent/runs'
      && response.request().method() === 'POST' && response.status() === 202);
    await desktop.clickContent(send);
    const { run } = await (await admitted).json();
    await expect(stop).toBeVisible();
    await desktop.clickContent(composer);
    await desktop.type(parked);
    await expect(composer).toHaveValue(parked);
    await desktop.capture('conversation-100');
    await desktop.zoom200();
    await expect(composer).toHaveValue(parked);
    await expect(stop).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await desktop.capture('conversation-200');

    const explorer = page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true });
    const notes = page.getByRole('link', { name: readName, exact: true });
    await notes.scrollIntoViewIfNeeded();
    await desktop.clickContent(notes);
    const files = page.locator('.workspace-panel.panel-open');
    const tab = files.getByRole('tab', { name: 'notes.md', exact: true, selected: true });
    await expect(tab).toBeVisible();
    await hearNotesTab(desktop, files, tab);
    await desktop.capture('files-before-escape-200');
    const notice = page.locator('.pwa-status');
    await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
    const reader = (await files.boundingBox())!;
    expect(reader.y + reader.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
    const download = files.getByRole('link', { name: fr ? 'Télécharger' : 'Download', exact: true });
    await expect(download).toBeInViewport({ ratio: 1 });
    await download.click({ trial: true });
    await explorer.evaluate(button => button.addEventListener('focus', () => {
      button.dataset.expandedOnFocus = button.getAttribute('aria-expanded') ?? '';
    }, { once: true }));
    await desktop.key('Control_L'); // End the previous tab utterance; the Escape output must be fresh.
    const closeMark = desktop.mark();
    await desktop.key('Escape');
    await expect(files).toHaveCount(0);
    await expect(explorer).toBeFocused();
    await expect(explorer).toHaveAttribute('data-expanded-on-focus', 'false');
    await desktop.capture('files-closed-focus-200');
    if (!fr) {
      await desktop.spoken(closeMark, 'Workspace explorer collapsed push button');
      await desktop.key('Return');
      await expect(files).toBeVisible();
      const navigation = page.getByRole('button', { name: 'Toggle navigation', exact: true });
      // The named toolbar controls between Files and navigation also take native focus.
      for (let step = 0; step < 12 && !(await navigation.evaluate(button => button === document.activeElement)); step++) {
        await desktop.key('shift+Tab');
      }
      await expect(navigation).toBeFocused();
      await desktop.key('Escape');
      await expect(files).toHaveCount(0);
      await expect(navigation).toBeFocused();
    }
    await expect(composer).toHaveValue(parked);
    await expect(notice).toBeInViewport({ ratio: 1 });
    await desktop.capture('conversation-with-notice-200');
    const input = (await page.locator('.input-container').boundingBox())!;
    expect(input.y + input.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
    expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);

    await page.evaluate(() => {
      const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => { document.documentElement.dataset.zoomInstallPrompted = 'yes'; },
        userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
      });
      window.dispatchEvent(offer);
    });
    const install = notice.getByRole('button', { name: fr ? 'Installer l’application' : 'Install app', exact: true });
    await expect(install).toBeInViewport({ ratio: 1 });
    await expect(notice).toBeInViewport({ ratio: 1 });
    const withInstall = (await page.locator('.input-container').boundingBox())!;
    expect(withInstall.y + withInstall.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
    expect(await install.evaluate(element => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
    await install.focus();
    await expect(install).toBeFocused();
    await desktop.capture('install-focused-200');
    await desktop.key('Return');
    await expect(page.locator('html')).toHaveAttribute('data-zoom-install-prompted', 'yes');
    await expect(install).toHaveCount(0);
    await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
    await expect(composer).toHaveValue(parked);
    expect(api.requests.some(request => request.path.endsWith('/stop'))).toBe(false);

    await stop.focus(); // Assisted selection; the activation and optional reader query are native.
    if (!fr) await desktop.queryButton(stopName);
    await desktop.key('Return');
    await expect(stop).toHaveCount(0);
    await expect(composer).toHaveValue(parked);
    expect(api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/stop')).map(request => request.path))
      .toEqual([`/api/agent/runs/${run.id}/stop`]);
    expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
    await expect(page).toHaveURL(new RegExp(`/chat/${sessionId}\\?cwd=%2Fworkspace$`));
  });

  test(`Files ${locale}: source stays readable beside the notice at native 200%`, async ({ desktop }) => {
    const { page } = desktop;
    const id = `zoom-source-${locale}`;
    const readName = fr ? 'Lire les notes' : 'Read the notes';
    const lines = Array.from({ length: 24 }, (_, i) => `${fr ? 'Note de revue' : 'Review note'} ${i + 1} — été`);
    const api = await installMockApi(page, {
      sessions: [mockSession(id, 'Checkout review', [{ role: 'assistant', content: `[${readName}](file:notes.md)` }])],
      workspaceFiles: [{ path: 'notes.md', content: lines.join('\n'), language: 'markdown' }],
    });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto(`/chat/${id}?cwd=%2Fworkspace`);
    const address = page.url();
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await expect(composer).toBeVisible();
    await desktop.clickContent(composer);
    await desktop.type('Unsent at native zoom');
    await desktop.zoom200();
    const notes = page.getByRole('link', { name: readName, exact: true });
    await notes.scrollIntoViewIfNeeded();
    await desktop.clickContent(notes);
    const files = page.locator('.workspace-panel.panel-open');
    const tab = files.getByRole('tab', { name: 'notes.md', exact: true, selected: true });
    await expect(tab).toBeVisible();
    const notice = page.locator('.pwa-status');
    await expect(notice).toContainText(fr ? 'Hors ligne' : 'Offline');
    await page.evaluate(() => {
      window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => { document.documentElement.dataset.zoomInstallPrompted = 'yes'; },
        userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
      }));
    });
    const install = notice.getByRole('button', { name: fr ? 'Installer l’application' : 'Install app', exact: true });
    await expect(install).toBeInViewport({ ratio: 1 });
    const source = files.locator('.viewer-content');
    const readCount = () => api.requests.filter(request => request.path === '/api/files/content').length;
    const reads = readCount();
    expect(reads).toBeGreaterThan(0);
    const checkStart = async () => {
      await source.getByText(lines[0]!, { exact: true }).scrollIntoViewIfNeeded();
      for (const text of lines.slice(0, 3)) await expect(source.getByText(text, { exact: true })).toBeInViewport({ ratio: 1 });
    };
    await checkStart();
    const tail = source.getByText(lines.at(-1)!, { exact: true });
    await tail.scrollIntoViewIfNeeded();
    await expect(tail).toBeInViewport({ ratio: 1 });
    await desktop.capture('source-tail-with-offer-200');
    await desktop.clickContent(install);
    await expect(page.locator('html')).toHaveAttribute('data-zoom-install-prompted', 'yes');
    await expect(install).toHaveCount(0);
    await expect(notice).toBeInViewport({ ratio: 1 });
    await checkStart();
    await expect(tab).toBeVisible();
    expect(readCount()).toBe(reads);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await desktop.capture('source-start-with-plain-notice-200');
    await hearNotesTab(desktop, files, tab);
    await desktop.key('Escape');
    await expect(files).toHaveCount(0);
    await expect(page.getByRole('button', { name: fr ? 'Explorateur du workspace' : 'Workspace explorer', exact: true })).toBeFocused();
    await expect(composer).toHaveValue('Unsent at native zoom');
    await expect(page).toHaveURL(address);
    expect(api.requests.some(request => request.method !== 'GET' && /^\/api\/(files|agent\/(runs|commands))(\/|$)/.test(request.path))).toBe(false);
  });
}
