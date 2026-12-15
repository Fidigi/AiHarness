// Intercepted focus/presentation only. Durable side members are exercised separately.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [profile, mobile, fr, theme, forced] of [
  ['desktop-light', false, false, 'light', false], ['desktop-dark', false, true, 'dark', false],
  ['mobile-light', true, true, 'light', false], ['mobile-dark', true, false, 'dark', false],
  ['desktop-forced', false, false, 'dark', true],
] as const) test.describe(profile, () => {
  test.use({ viewport: mobile ? { width: 390, height: 640 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('focus follows a closing side deep link unless the user has moved it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: forced ? 'active' : 'none' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const parent = mockSession('side-parent', fr ? 'Conversation principale' : 'Main conversation');
    const closing = mockSession('side-closing', fr ? 'Premier détour' : 'First detour');
    const remaining = mockSession('side-remaining', fr ? 'Deuxième détour' : 'Second detour', [{ role: 'assistant', content: fr ? 'Lecture voisine.' : 'Neighboring reading.' }]);
    const api = await installMockApi(page, { sessions: [parent] });
    let heldList: Promise<void> | undefined;
    await page.route('**/api/sessions/side-parent/side-chats', async route => {
      await heldList;
      await route.fulfill({ json: [closing, remaining].map(({ id, title, updatedAt }) => ({ id, title, updatedAt })) });
    });
    for (const side of [closing, remaining]) {
      await page.route(`**/api/agent/sessions/${side.id}/state?*`, route => route.fulfill({ json: { sessionId: side.id, lastSequence: 0,
        session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
      } }));
      await page.route(`**/api/agent/sessions/${side.id}/events?*`, route => route.fulfill({ contentType: 'text/event-stream',
        body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`,
      }));
    }
    const link = '/chat/side-parent?cwd=%2Fworkspace&side=side-closing';
    await page.goto(link);
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const first = pane.getByRole('button', { name: closing.title, exact: true });
    const next = pane.getByRole('button', { name: remaining.title, exact: true });
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    const close = pane.getByRole('button', { name: fr ? 'Fermer cet onglet latéral' : 'Close this side tab', exact: true });
    await close.focus(); await page.keyboard.press('Enter');
    await expect(first).toHaveCount(0); await expect(next).toBeFocused(); await expect(next).toHaveAttribute('aria-pressed', 'true');
    await expect(next).toHaveCSS('text-decoration-line', 'underline');
    await expect(pane.getByRole('log')).toContainText(remaining.messages[0]!.content);
    await expect(page).toHaveURL(link.replace(closing.id, remaining.id));
    // Workspace validation and the parent's editor lease occur during initial hydration.
    expect(api.requests.filter(({ method, path }) => method !== 'GET' && !(method === 'POST' &&
      (path === '/api/workspaces/validate' || path === '/api/agent/sessions/side-parent/lease')))).toEqual([]);
    await page.screenshot({ path: `/tmp/side-route-focus-${profile}.png`, animations: 'disabled' });

    await page.goto(link);
    await expect(first).toHaveAttribute('aria-pressed', 'true'); await expect(first).not.toBeFocused();
    let release!: () => void;
    heldList = new Promise<void>(resolve => { release = resolve; });
    const refocused = pane.getByRole('button', { name: fr ? 'Fermer le panneau latéral' : 'Close side chat panel', exact: true });
    try {
      await close.focus(); await page.keyboard.press('Enter');
      await expect(page).toHaveURL(link.replace(closing.id, remaining.id));
      await refocused.focus(); await expect(refocused).toBeFocused();
    } finally { release(); heldList = undefined; }
    await expect(next).toHaveAttribute('aria-pressed', 'true'); await expect(refocused).toBeFocused();
  });
});
