import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 760, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('reopens the exact closed side member through the single Family control', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const parent = mockSession('parent', 'Worktree review', [{ role: 'assistant', content: '## Worktree review\n\nNo tracked changes.' }]);
    const side = mockSession('side', fr ? 'Vérification indépendante' : 'Independent review', [{ role: 'assistant', content: 'Exact side transcript' }]);
    const draft = fr ? 'Suite non envoyée.' : 'Unsent follow-up.';
    await page.addInitScript(({ locale, theme, draft }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
      sessionStorage.setItem('aih-side-view:["/workspace","parent"]', 'open');
      sessionStorage.setItem('aih-side-view:["/workspace","parent"]:closed', '["side"]');
      sessionStorage.setItem('aih-side-draft:["/workspace","parent","side"]', draft);
    }, { locale, theme, draft });
    const api = await installMockApi(page, { sessions: [parent] });
    await page.route('**/api/sessions/parent/side-chats', route => route.fulfill({ json: [{ id: side.id, title: side.title, updatedAt: side.updatedAt }] }));
    await page.route('**/api/agent/sessions/side/state?*', route => route.fulfill({ json: {
      sessionId: side.id, lastSequence: 0, session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
    } }));
    await page.goto('/chat/parent?cwd=%2Fworkspace');
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const input = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message' });
    await expect(pane).toContainText(fr ? 'Aucun onglet latéral ouvert' : 'No open side tabs');
    await expect(input).toHaveCount(0);
    const controls = page.locator('.subagent-toggle');
    const family = (mobile ? pane : page.locator('.chat-toolbar')).locator('.subagent-toggle');
    const members = page.getByRole('navigation', { name: fr ? 'Conversations de la famille' : 'Family conversations', exact: true });
    const capture = `/tmp/empty-side-family-${locale}-${width}-${theme}`;
    await expect(controls).toHaveCount(1);
    await page.screenshot({ path: `${capture}.png`, animations: 'disabled' });
    await expect(family).toBeVisible();
    await family.press('Enter');
    const link = members.getByRole('link', { name: side.title, exact: true });
    await expect(link).toHaveAttribute('href', '/chat/parent?cwd=%2Fworkspace&side=side');
    expect(await pane.evaluate(element => element.contains(document.querySelector('.subagent-panel')))).toBe(mobile);
    await page.screenshot({ path: `${capture}-open.png`, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(family).toBeFocused(); await expect(members).toHaveCount(0);
    if (mobile) {
      const target = (await family.boundingBox())!;
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
      await family.press('Enter'); await expect(link).toBeVisible();
      await page.setViewportSize({ width: 900, height: 844 });
      await expect(page.locator('.chat-toolbar .subagent-toggle')).toBeVisible();
      await expect(members).toHaveCount(0);
      await page.setViewportSize({ width, height: 844 });
      await expect(family).toBeVisible();
      await expect(family).toHaveAttribute('aria-expanded', 'false');
    }
    await family.click(); await link.click();
    await expect(input).toHaveValue(draft);
    await expect(pane.getByRole('log')).toContainText('Exact side transcript');
    await expect(page.locator('.subagent-toggle')).toHaveCount(1);
    await expect((mobile ? pane.locator('header') : page.locator('.chat-toolbar')).locator('.subagent-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(api.requests.some(request => request.method !== 'GET' && /\/(side-chats|runs|stop|acknowledge)$/.test(request.path))).toBe(false);
  });
});
