// Intercepted focus/presentation only. Durable side members are exercised separately.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [profile, mobile, fr, theme, forced] of [
  ['desktop-light', false, false, 'light', false], ['desktop-dark', false, true, 'dark', false],
  ['mobile-light', true, true, 'light', false], ['mobile-dark', true, false, 'dark', false],
  ['desktop-forced', false, false, 'dark', true],
] as const) test.describe(profile, () => {
  test.use({ viewport: mobile ? { width: 390, height: 640 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('focuses New without executing it when the last linked tab closes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: forced ? 'active' : 'none' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const parent = mockSession('side-parent', fr ? 'Conversation principale' : 'Main conversation');
    const closing = mockSession('side-closing', fr ? 'Premier détour' : 'First detour');
    const api = await installMockApi(page, { sessions: [parent] });
    await page.route('**/api/sessions/side-parent/side-chats', route => route.fulfill({ json: [{ id: closing.id, title: closing.title, updatedAt: closing.updatedAt }] }));
    await page.route(`**/api/agent/sessions/${closing.id}/state?*`, route => route.fulfill({ json: { sessionId: closing.id, lastSequence: 0,
      session: { ...closing, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
    } }));
    await page.route(`**/api/agent/sessions/${closing.id}/events?*`, route => route.fulfill({ contentType: 'text/event-stream',
      body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${closing.id}","lastSequence":0},"reset":false}\n\n`,
    }));
    const link = '/chat/side-parent?cwd=%2Fworkspace&side=side-closing';
    await page.goto(link);
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const first = pane.getByRole('button', { name: closing.title, exact: true });
    const next = pane.getByRole('button', { name: fr ? 'Nouveau chat latéral' : 'New side chat', exact: true });
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    const close = pane.getByRole('button', { name: fr ? 'Fermer cet onglet latéral' : 'Close this side tab', exact: true });
    await close.focus(); await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/chat/side-parent?cwd=%2Fworkspace');
    await expect(first).toHaveCount(0); await expect(next).toBeFocused();
    await expect(pane.getByRole('log')).toHaveCount(0);
    await expect(pane.getByRole('status')).toContainText(fr ? 'Aucun onglet latéral ouvert' : 'No open side tabs');
    // Workspace validation and the parent's editor lease occur during initial hydration.
    expect(api.requests.filter(({ method, path }) => method !== 'GET' && !(method === 'POST' &&
      (path === '/api/workspaces/validate' || path === '/api/agent/sessions/side-parent/lease')))).toEqual([]);
    await page.screenshot({ path: `/tmp/last-side-focus-${profile}.png`, animations: 'disabled' });
  });
});
