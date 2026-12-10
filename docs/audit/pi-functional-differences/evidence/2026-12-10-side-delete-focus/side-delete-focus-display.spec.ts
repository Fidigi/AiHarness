// Intercepted focus/presentation only. Durable side members are exercised separately.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [profile, mobile, fr, theme, forced] of [
  ['desktop-light', false, false, 'light', false], ['desktop-dark', false, true, 'dark', false],
  ['mobile-light', true, true, 'light', false], ['mobile-dark', true, false, 'dark', false],
  ['desktop-forced', false, false, 'dark', true],
] as const) test.describe(profile, () => {
  test.use({ viewport: mobile ? { width: 390, height: 640 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('moves focus only after a confirmed deletion while the trigger still owns it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: forced ? 'active' : 'none' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const parent = mockSession('side-parent', fr ? 'Conversation principale' : 'Main conversation');
    const closing = mockSession('side-closing', fr ? 'Premier détour' : 'First detour');
    const remaining = mockSession('side-remaining', fr ? 'Deuxième détour' : 'Second detour', [{ role: 'assistant', content: fr ? 'Lecture voisine.' : 'Neighboring reading.' }]);
    await installMockApi(page, { sessions: [parent] });
    let heldDelete: Promise<void> | undefined, removed = false;
    await page.route('**/api/sessions/side-parent/side-chats', route => route.fulfill({
      json: (removed ? [remaining] : [closing, remaining]).map(({ id, title, updatedAt }) => ({ id, title, updatedAt })),
    }));
    await page.route(`**/api/sessions/${closing.id}`, async route => {
      expect(route.request().method()).toBe('DELETE');
      await heldDelete; removed = true;
      await route.fulfill({ json: { deletedCount: 1 } });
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
    const remove = pane.getByRole('button', { name: fr ? 'Supprimer le chat latéral' : 'Delete side chat', exact: true });
    await remove.focus(); page.once('dialog', dialog => dialog.accept()); await page.keyboard.press('Enter');
    await expect(first).toHaveCount(0); await expect(next).toBeFocused(); await expect(next).toHaveAttribute('aria-pressed', 'true');
    await expect(next).toHaveCSS('text-decoration-line', 'underline');
    await expect(pane.getByRole('log')).toContainText(remaining.messages[0]!.content);
    await expect(page).toHaveURL(link.replace(closing.id, remaining.id));
    await page.screenshot({ path: `/tmp/side-delete-focus-${profile}.png`, animations: 'disabled' });

    removed = false;
    const local = '/chat/side-parent?cwd=%2Fworkspace';
    await page.goto(local); await first.click();
    let release!: () => void;
    heldDelete = new Promise<void>(resolve => { release = resolve; });
    const newerFocus = pane.getByRole('button', { name: fr ? 'Fermer le panneau latéral' : 'Close side chat panel', exact: true });
    try {
      const requested = page.waitForRequest(request => request.method() === 'DELETE');
      await remove.focus(); page.once('dialog', dialog => dialog.accept()); await page.keyboard.press('Enter');
      await requested; await newerFocus.focus();
      await expect(first).toHaveAttribute('aria-pressed', 'true');
    } finally { release(); heldDelete = undefined; }
    await expect(first).toHaveCount(0); await expect(next).toHaveAttribute('aria-pressed', 'true');
    await expect(newerFocus).toBeFocused(); await expect(page).toHaveURL(local);
  });
});
