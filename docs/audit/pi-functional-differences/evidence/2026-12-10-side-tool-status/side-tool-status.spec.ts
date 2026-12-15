// Intercepted presentation only. The real server and durable journal checks are separate.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps exact side tool activity and Stop visible while reading history', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const parent = mockSession('side-parent', fr ? 'Conversation principale' : 'Main conversation', [{ role: 'user', content: fr ? 'Continuer ici.' : 'Continue here.' }]);
    const before = mockSession('side-before', 'Earlier', [{ role: 'assistant', content: fr ? 'Une réponse antérieure.' : 'An earlier answer.' }]);
    const side = mockSession('side-member', fr ? 'Lecture latérale' : 'Side reading', [{ role: 'user', content: fr ? 'Relire la réponse.' : 'Read the answer again.' }]);
    await installMockApi(page, { sessions: [parent] });
    await page.route('**/api/sessions/side-parent/side-chats', route => route.fulfill({ json: [{ id: side.id, title: side.title, updatedAt: side.updatedAt }] }));
    await page.route('**/api/agent/sessions/side-member/state?*', route => route.fulfill({ json: { sessionId: side.id, lastSequence: 0,
      run: { id: 'side-run', sessionId: side.id, cwd: '/workspace', provider: 'mock', phase: 'tool',
        activeTools: [{ id: 'read-call', name: 'read', input: { path: 'example.txt' } }],
        steerQueue: [], followUpQueue: [], lastSequence: 0 },
      session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' },
        messagePage: { start: 1, end: 2, total: 2, hasMoreBefore: true, hasMoreAfter: false, nextBefore: side.messages[0]!.id, revision: 1 } },
    } }));
    await page.route('**/api/agent/sessions/side-member/events?*', route => {
      const starts = [
        { sequence: 1, sessionId: parent.id, runId: 'side-run', data: { id: 'foreign-session', name: 'foreign-session' } },
        { sequence: 2, sessionId: side.id, runId: 'stale-run', data: { id: 'foreign-run', name: 'foreign-run' } },
        { sequence: 3, sessionId: side.id, runId: 'side-run', data: { id: 'nested', name: 'nested', parentId: 'read-call' } },
        { sequence: 4, sessionId: side.id, runId: 'side-run', data: { id: 'read-call', name: 'duplicate' } },
        { sequence: 5, sessionId: side.id, runId: 'side-run', data: { id: 'ls-call', name: 'ls' } },
      ];
      return route.fulfill({ contentType: 'text/event-stream',
        body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`
          + starts.map(frame => `data: ${JSON.stringify({ ...frame, type: 'tool.started' })}\n\n`).join(''),
      });
    });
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
    const label = fr ? 'Exécution de l’outil : read, ls' : 'Running tool: read, ls';
    await expect(pane.getByRole('status').filter({ hasText: label })).toHaveText(label);
    await expect(pane).not.toContainText('example.txt');
    const stop = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
    await stop.click({ trial: true });
    if (mobile) expect((await stop.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(draft).toHaveValue(value);
    await page.screenshot({ path: `/tmp/side-tool-status-${profile}.png`, animations: 'disabled' });
  });
});
