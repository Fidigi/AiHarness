import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('shows counts only for the exact observed side queue', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const parent = mockSession('parent', fr ? 'Conversation principale' : 'Main conversation', [{ role: 'user', content: 'Worktree review' }]);
    const side = mockSession('side', fr ? 'Lecture latérale' : 'Side reading', [
      { role: 'user', content: fr ? 'Relire la réponse.' : 'Read the answer again.' },
    ]);
    const api = await installMockApi(page, { sessions: [parent] });
    const item = { id: 'opaque', kind: 'steer', content: 'Private queue fixture' };
    const followUps = ['follow-one', 'follow-two'].map(id => ({ ...item, id, kind: 'follow-up' }));
    await page.route('**/api/sessions/parent/side-chats', route => route.fulfill({ json: [{ id: side.id, title: side.title, updatedAt: side.updatedAt }] }));
    await page.route('**/api/agent/sessions/side/state?*', route => route.fulfill({ json: { sessionId: side.id, lastSequence: 0,
      run: { id: 'side-run', sessionId: side.id, cwd: '/workspace', provider: 'mock', phase: 'tool',
        steerQueue: [], followUpQueue: [], lastSequence: 0 },
      session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
    } }));
    await page.route('**/api/agent/sessions/side/events?*', route => {
      const frames = [
        { sequence: 1, sessionId: side.id, runId: 'side-run', type: 'queue.updated', data: { steer: [item], followUp: followUps } },
        { sequence: 2, sessionId: side.id, runId: 'retired-run', type: 'queue.updated', data: { steer: [], followUp: [] } },
        { sequence: 3, sessionId: parent.id, runId: 'side-run', type: 'queue.updated', data: { steer: [item, item, item], followUp: [] } },
        { sequence: 4, sessionId: side.id, runId: 'side-run', type: 'tool.started', data: { id: 'read-call', name: 'read' } },
      ];
      return route.fulfill({ contentType: 'text/event-stream',
        body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`
          + frames.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
      });
    });
    await page.goto('/chat/parent?cwd=%2Fworkspace&side=side');
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message' });
    const value = fr ? 'Garder ce brouillon.' : 'Keep this draft.';
    await draft.fill(value);
    await expect(pane.getByRole('status').filter({ hasText: fr ? 'Exécution de l’outil : read' : 'Running tool: read' })).toBeVisible();
    await page.screenshot({ path: `/tmp/side-queue-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    const queue = pane.getByRole('status', { name: fr ? 'Messages en attente' : 'Pending agent messages', exact: true });
    await expect(queue).toContainText(fr ? 'Orientations: 1' : 'Steering: 1');
    await expect(queue).toContainText(fr ? 'Messages suivants: 2' : 'Follow-ups: 2');
    await expect(pane).not.toContainText(item.content);
    await expect(pane.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true })).toBeDisabled();
    await pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true }).click({ trial: true });
    await expect(draft).toHaveValue(value);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(request => request.path.endsWith('/queue') && request.method !== 'GET')).toBe(false);
  });
});
