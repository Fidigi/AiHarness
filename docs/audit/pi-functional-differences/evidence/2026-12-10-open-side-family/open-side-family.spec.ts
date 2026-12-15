import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 760, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 640 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps the existing switcher usable beside the selected side draft and Stop', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const parent = mockSession('parent', 'Worktree review', [{ role: 'assistant', content: '## Worktree review\n\nNo tracked changes.' }]);
    const side = mockSession('side', fr ? 'Vérification indépendante' : 'Independent review', [{ role: 'assistant', content: fr ? 'Version à vérifier.' : 'Version ready for review.' }]);
    const draft = fr ? 'Suite non envoyée.' : 'Unsent follow-up.';
    await page.addInitScript(({ locale, theme, draft }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
      sessionStorage.setItem('aih-side-draft:["/workspace","parent","side"]', draft);
    }, { locale, theme, draft });
    const api = await installMockApi(page, { sessions: [parent] });
    await page.route('**/api/sessions/parent/side-chats', route => route.fulfill({ json: [
      { id: side.id, title: side.title, updatedAt: side.updatedAt },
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
    const input = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message' });
    const sideStop = pane.getByRole('button', { name: fr ? 'Arrêter le chat latéral' : 'Stop side chat', exact: true });
    await expect(input).toHaveValue(draft); await expect(sideStop).toBeVisible();
    const family = (mobile ? pane : page.locator('.chat-toolbar')).locator('.subagent-toggle');
    const members = page.getByRole('navigation', { name: fr ? 'Conversations de la famille' : 'Family conversations', exact: true });
    const shot = `/tmp/open-side-family-${locale}-${width}-${theme}`;
    await expect(page.locator('.subagent-toggle')).toHaveCount(1);
    await page.screenshot({ path: `${shot}.png`, animations: 'disabled' });
    if (mobile) {
      for (const control of [family, pane.locator('.side-chat-close'), pane.getByRole('button', { name: side.title, pressed: true })]) {
        await expect(control).toBeInViewport({ ratio: 1 }); await control.click({ trial: true });
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
    }
    if (mobile) await family.tap(); else await family.press('Enter');
    const active = members.getByRole('link', { name: new RegExp(side.title!) });
    await expect(active).toHaveAttribute('aria-current', 'true');
    await expect(active).toHaveAttribute('href', '/chat/parent?cwd=%2Fworkspace&side=side');
    await sideStop.click({ trial: true });
    await page.screenshot({ path: `${shot}-open.png`, animations: 'disabled' });
    await family.focus(); await page.keyboard.press('Escape');
    await expect(members).toHaveCount(0); await expect(family).toBeFocused();
    await expect(input).toHaveValue(draft);
    await expect(page).toHaveURL(/\/chat\/parent\?cwd=%2Fworkspace&side=side$/);
    expect(api.requests.some(request => request.method !== 'GET' && /\/(side-chats|runs|stop|acknowledge)$/.test(request.path))).toBe(false);
  });
});
