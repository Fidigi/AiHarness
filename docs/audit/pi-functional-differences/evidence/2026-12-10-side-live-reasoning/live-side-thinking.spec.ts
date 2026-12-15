// Intercepted presentation only. The real server and durable journal checks are separate.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('hides active reasoning only while reading an earlier history window', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const parent = mockSession('side-parent', fr ? 'Conversation principale' : 'Main conversation', [{ role: 'user', content: fr ? 'Continuer ici.' : 'Continue here.' }]);
    const before = mockSession('side-before', 'Earlier', [{ role: 'assistant', content: fr ? 'Une réponse antérieure.' : 'An earlier answer.' }]);
    const reasoning = fr ? 'Notes en cours : examiner le résultat.' : 'Live notes: review the result.';
    const side = mockSession('side-member', fr ? 'Lecture latérale' : 'Side reading', [{ role: 'user', content: fr ? 'Relire la réponse.' : 'Read the answer again.' }]);
    await installMockApi(page, { sessions: [parent] });
    await page.route('**/api/sessions/side-parent/side-chats', route => route.fulfill({ json: [{ id: side.id, title: side.title, updatedAt: side.updatedAt }] }));
    await page.route('**/api/agent/sessions/side-member/state?*', route => route.fulfill({ json: { sessionId: side.id, lastSequence: 0,
      run: { id: 'later-run', sessionId: side.id, cwd: '/workspace', provider: 'mock', phase: 'streaming',
        partialMessage: { id: 'partial', content: '', reasoning },
        steerQueue: [], followUpQueue: [], lastSequence: 0 },
      session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' },
        messagePage: { start: 1, end: 2, total: 2, hasMoreBefore: true, hasMoreAfter: false, nextBefore: side.messages[0]!.id, revision: 1 } },
    } }));
    await page.route('**/api/agent/sessions/side-member/events?*', route => route.fulfill({ contentType: 'text/event-stream',
      body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`,
    }));
    await page.route('**/api/sessions/side-member/messages?*', route => {
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace'); expect(p.get('expectedSideParentId')).toBe(parent.id);
      expect(p.get('before')).toBe(side.messages[0]!.id); expect(p.get('limit')).toBe('80');
      return route.fulfill({ json: { source: { id: side.id, cwd: '/workspace' }, messages: before.messages,
        start: 0, end: 1, total: 2, hasMoreBefore: false, hasMoreAfter: true, revision: 1 } });
    });
    const url = '/chat/side-parent?cwd=%2Fworkspace&side=side-member'; await page.goto(url);
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message' });
    const value = fr ? 'Ne pas envoyer ce brouillon.' : 'Keep this side draft unsent.'; await draft.fill(value);
    const log = pane.getByRole('log'); await expect(log).toContainText(side.messages[0]!.content);
    const earlier = pane.getByRole('button', { name: fr ? 'Charger les messages précédents' : 'Load earlier messages' });
    if (mobile) { expect((await earlier.boundingBox())!.height).toBeGreaterThanOrEqual(44); await earlier.tap(); }
    else { await earlier.focus(); await page.keyboard.press('Enter'); }
    const latest = pane.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages' });
    await expect(latest).toBeFocused(); await expect(log).toContainText(before.messages[0]!.content);
    await expect(log).not.toContainText(side.messages[0]!.content); await expect(draft).toHaveValue(value);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const active = log.locator('.side-chat-partial details'); await expect(active).toHaveCount(0);
    const stop = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
    await stop.click({ trial: true });
    await latest.click(); await expect(log).toContainText(side.messages[0]!.content);
    const label = active.locator('summary'); await expect(label).toHaveText(fr ? 'Raisonnement' : 'Reasoning');
    if (mobile) { expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44); await label.tap(); }
    else { await label.focus(); await page.keyboard.press('Enter'); }
    await expect(active.locator('pre')).toHaveText(reasoning); await expect(active.locator('pre')).toBeVisible();
    await expect(draft).toHaveValue(value); await stop.click({ trial: true });
    await page.screenshot({ path: `/tmp/live-side-thinking-${profile}.png`, animations: 'disabled' });
  });
});
