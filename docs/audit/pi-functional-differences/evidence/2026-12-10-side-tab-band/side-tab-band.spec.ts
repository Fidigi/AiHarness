import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps the active side title and lifecycle controls in one visible band', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const parent = mockSession('parent', 'Worktree review', [{ role: 'assistant', content: '## Worktree review\n\nNo tracked changes.' }]);
    const side = mockSession('side', fr ? 'Vérification indépendante des modifications' : 'Independent review of the checkout changes', [
      { role: 'user', content: fr ? 'Que faut-il vérifier ?' : 'What should be reviewed?' },
    ]);
    const api = await installMockApi(page, { sessions: [parent] });
    const row = { id: side.id, title: side.title, updatedAt: side.updatedAt };
    await page.route('**/api/sessions/parent/side-chats', route => route.fulfill({ json: [
      ...Array.from({ length: 5 }, (_, i) => ({ ...row, id: `other-${i}`, title: fr ? `Autre vérification ${i + 1}` : `Another review ${i + 1}` })), row,
    ] }));
    await page.route('**/api/agent/sessions/side/state?*', route => route.fulfill({ json: {
      sessionId: side.id, lastSequence: 0, session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
      run: { id: 'held-side', sessionId: side.id, cwd: parent.cwd, provider: 'mock', phase: 'streaming', steerQueue: [], followUpQueue: [], lastSequence: 0 },
    } }));
    await page.route('**/api/agent/sessions/side/events?*', route => route.fulfill({ contentType: 'text/event-stream',
      body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`,
    }));
    await page.goto('/chat/parent?cwd=%2Fworkspace&side=side');
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message' });
    const value = fr ? 'Garder ce brouillon.' : 'Keep this draft.';
    const stop = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
    await draft.fill(value); await expect(stop).toBeVisible();
    await page.screenshot({ path: `/tmp/side-tab-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    const active = pane.getByRole('button', { name: side.title, exact: true, pressed: true });
    const close = pane.getByRole('button', { name: fr ? 'Fermer cet onglet latéral' : 'Close this side tab', exact: true });
    const add = pane.getByRole('button', { name: fr ? 'Nouveau chat latéral' : 'New side chat', exact: true });
    for (const control of [active, close, add]) {
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true });
      if (mobile) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect((await active.boundingBox())!.y).toBe((await add.boundingBox())!.y);
    await stop.click({ trial: true });
    await expect(draft).toBeFocused(); await expect(draft).toHaveValue(value);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(request => request.method !== 'GET' && /\/(side-chats|runs|stop)$/.test(request.path))).toBe(false);
  });
});
