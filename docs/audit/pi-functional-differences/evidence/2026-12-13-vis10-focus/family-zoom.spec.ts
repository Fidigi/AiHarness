import { expect, test } from './desktop';
import { installMockApi, mockSession } from '../../e2e/fixtures/mock-api';

for (const [locale, theme] of [['en', 'dark'], ['fr', 'light']] as const) {
  const fr = locale === 'fr';
  test(`Family ${locale}: named Close and native 200% Escape preserve the side draft`, async ({ desktop }) => {
    const { page } = desktop;
    const parent = mockSession('zoom-parent', 'Parent review', [{ role: 'user', content: 'Shared note.' }]);
    const side = mockSession('zoom-side', 'Side review', [{ role: 'assistant', content: 'Saved side answer — été.' }]);
    const api = await installMockApi(page, { sessions: [parent] });
    await page.route(/\/api\/sessions\/zoom-parent\/side-chats(?:\?activity=true)?$/, route => route.request().method() === 'GET'
      ? route.fulfill({ json: [{ id: side.id, title: side.title, updatedAt: side.updatedAt }] }) : route.fallback());
    await page.route('**/api/agent/sessions/zoom-side/state?*', route => route.fulfill({ json: {
      sessionId: side.id, lastSequence: 0, session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
    } }));
    await page.route('**/api/agent/sessions/zoom-side/events?*', route => route.fulfill({ contentType: 'text/event-stream',
      body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`,
    }));
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { locale, theme });
    const parentPath = `/chat/${parent.id}?cwd=%2Fworkspace`;
    const sidePath = `${parentPath}&side=${side.id}`;
    await page.goto(sidePath);
    const address = page.url();
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
    await expect(pane.getByRole('log')).toContainText('Saved side answer — été.');
    await draft.fill('Native zoom draft — été');
    await desktop.activate();
    await desktop.capture('side-100');
    await desktop.zoom200();
    await desktop.clickContent(draft); // Return focus from native Chrome to the page.
    await expect(draft).toBeFocused();
    const familyName = fr ? 'Famille de conversations' : 'Conversation family';
    const trigger = pane.getByRole('button', { name: new RegExp(`^${familyName} ·`) });
    await expect(trigger).toBeInViewport({ ratio: 1 });
    await trigger.focus(); // Assisted entry; opening, Tab, query and Escape are native X11.
    await expect(trigger).toBeFocused();
    await desktop.key('Return');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const family = page.getByRole('complementary', { name: familyName, exact: true });
    await expect(family.getByRole('link', { name: fr ? 'Conversation principale' : 'Main conversation', exact: true })).toHaveAttribute('aria-current', 'page');
    const shown = family.getByRole('link', { name: /^Side review/ });
    await expect(shown).toHaveAttribute('aria-current', 'true');
    await expect(shown).toHaveAttribute('href', sidePath);
    await expect(shown).toBeInViewport({ ratio: 1 });
    const closeName = fr ? 'Fermer' : 'Close';
    const close = family.getByRole('button', { name: closeName, exact: true });
    await desktop.key('Tab');
    await expect(close).toBeFocused();
    await expect(close).toBeInViewport({ ratio: 1 });
    await desktop.capture('family-close-200');
    await desktop.queryButton(closeName);
    await desktop.key('Escape');
    await expect(family).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(draft).toHaveValue('Native zoom draft — été');
    await expect(pane.getByRole('log')).toContainText('Saved side answer — été.');
    await expect(page).toHaveURL(address);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(request => request.method !== 'GET' && /(?:\/side-chats|\/runs|\/stop)$/.test(request.path))).toBe(false);
    await desktop.capture('family-returned-200');
  });
}
