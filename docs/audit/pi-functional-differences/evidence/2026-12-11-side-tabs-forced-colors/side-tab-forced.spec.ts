import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps selected side and keyboard focus distinguishable in forced colors', async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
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
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
    const active = pane.getByRole('button', { name: side.title, exact: true, pressed: true });
    const close = pane.getByRole('button', { name: fr ? 'Fermer cet onglet latéral' : 'Close this side tab', exact: true });
    const add = pane.getByRole('button', { name: fr ? 'Nouveau chat latéral' : 'New side chat', exact: true });
    for (const control of [active, close, add]) {
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true });
      if (mobile) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect((await active.boundingBox())!.y).toBe((await add.boundingBox())!.y);
    const inactive = pane.getByRole('group').getByRole('button', { pressed: false }).last();
    await expect(active).toHaveCSS('text-decoration-line', 'underline');
    await expect(inactive).toHaveCSS('text-decoration-line', 'none');
    const highlight = await page.evaluate(() => {
      const sample = document.createElement('span');
      sample.style.cssText = 'forced-color-adjust:none;color:Highlight';
      document.body.append(sample);
      const color = getComputedStyle(sample).color;
      sample.remove();
      return color;
    });
    await page.keyboard.press('Tab'); // Establish keyboard modality before assisted focus.
    await active.focus();
    const expectFocus = async (control: typeof active) => {
      await expect(control).toBeFocused();
      await expect(control).toBeInViewport({ ratio: 1 });
      await expect(control).toHaveCSS('outline-style', 'solid');
      await expect(control).toHaveCSS('outline-width', '3px');
      await expect(control).toHaveCSS('outline-color', highlight);
    };
    await expectFocus(active);
    await page.screenshot({ path: testInfo.outputPath('forced-selected.png'), animations: 'disabled', caret: 'hide' });
    await page.keyboard.press('Tab'); await expectFocus(close);
    await page.screenshot({ path: testInfo.outputPath('forced-close-focus.png'), animations: 'disabled', caret: 'hide' });
    await page.keyboard.press('Tab'); await expectFocus(add);
    await page.screenshot({ path: testInfo.outputPath('forced-new-focus.png'), animations: 'disabled', caret: 'hide' });
    await page.keyboard.press('Shift+Tab'); await expectFocus(close);
    await page.keyboard.press('Shift+Tab'); await expectFocus(active);
    await expect(stop).toBeVisible();
    await expect(draft).toHaveValue(value);
    await expect(page).toHaveURL(/\/chat\/parent\?cwd=%2Fworkspace&side=side$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.filter(({ method, path }) => method === 'DELETE' && path.startsWith('/api/sessions/')
      || !['GET', 'HEAD', 'OPTIONS'].includes(method) && /^\/api\/(agent\/(runs|commands)|sessions\/[^/]+\/side-chats)(\/|$)/.test(path))).toEqual([]);
  });
});
