import { expect, test } from './desktop';
import { installMockApi, mockSession } from '../../e2e/fixtures/mock-api';

for (const [locale, theme] of [['en', 'dark'], ['fr', 'light']] as const) {
  const fr = locale === 'fr';
  test(`Information ${locale}: named ID Copy and Escape at native 200%`, async ({ desktop }) => {
    const { page } = desktop;
    const id = 'information-zoom';
    const api = await installMockApi(page, { sessions: [mockSession(id, 'Information review', [{ role: 'assistant', content: 'Saved review.' }])] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(`/chat/${id}?cwd=%2Fworkspace`);
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Native zoom draft — été');
    await desktop.activate();
    await desktop.zoom200();
    await desktop.clickContent(draft);
    await expect(draft).toBeFocused();
    const toolbar = page.locator('.chat-toolbar');
    const more = toolbar.getByRole('button', { name: fr ? 'Autres actions de conversation' : 'More conversation actions', exact: true });
    const infoName = fr ? 'Informations' : 'Information';
    await more.focus();
    await desktop.key('Return');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const info = toolbar.getByRole('button', { name: infoName, exact: true });
    await info.focus();
    await desktop.key('Return');
    const panel = page.getByRole('complementary', { name: infoName, exact: true });
    const close = panel.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
    await close.focus(); // Assisted entry; the next Tab, Return and Escape are native X11.
    const copyName = fr ? 'Copier : ID' : 'Copy: ID';
    const copy = panel.getByRole('button', { name: copyName, exact: true });
    await desktop.key('Tab');
    await expect(copy).toBeFocused();
    await expect(copy).toBeInViewport({ ratio: 1 });
    await desktop.queryButton(copyName);
    await desktop.key('Return');
    await expect(copy.locator('..').getByRole('status')).toHaveText(fr ? 'Copié.' : 'Copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
    await expect(copy).toBeFocused();
    await desktop.capture('information-id-copied-200');
    await desktop.key('Escape');
    await expect(panel).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(draft).toHaveValue('Native zoom draft — été');
    await expect(page).toHaveURL(address);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.filter(request => request.method === 'GET' && request.path === `/api/sessions/${id}/info`)).toHaveLength(1);
    expect(api.requests.some(request => request.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(request.path))).toBe(false);
    await desktop.capture('information-returned-200');
  });
}
