import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 390, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width === 390, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('shows only this family’s saved child summaries, not reconstructed runs', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
    const parent = mockSession('review', 'Worktree review', [{ role: 'user', content: 'Review the worktree.' }]);
    const child = { ...mockSession('saved-review', fr ? 'Vérification indépendante du projet' : 'Independent workspace review', [
      { role: 'assistant', content: '## Review results\n\nNo tracked changes.' },
    ]), parentId: parent.id, metadata: { subagent: true } };
    const api = await installMockApi(page, { sessions: [parent, child,
      { ...child, id: 'foreign-parent', parentId: 'other', title: 'Foreign family' },
      { ...child, id: 'foreign-workspace', workspaceId: 'other', title: 'Foreign workspace' },
      { ...child, id: 'plain-fork', metadata: {}, title: 'Ordinary fork' },
    ] });
    let reads = 0;
    await page.route('**/api/sessions/saved-review/messages?*', route => {
      reads++;
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace');
      expect(p.get('expectedParentId')).toBe(parent.id);
      return route.fulfill({ json: { source: { id: child.id, title: child.title, cwd: '/workspace' }, messages: child.messages } });
    });
    const address = '/chat/review?cwd=%2Fworkspace';
    await page.goto(address);
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill(fr ? 'Brouillon du parent' : 'Parent draft');
    const toggle = page.locator('.subagent-toggle');
    await toggle.click();
    const saved = page.getByRole('region', { name: fr ? 'Conversations d’agents enfants enregistrées' : 'Saved child conversations' });
    const preview = saved.getByRole('button', { name: child.title, exact: true });
    await expect(preview).toBeInViewport({ ratio: 1 });
    await expect(saved.getByRole('button')).toHaveCount(1);
    await expect(page.locator('.subagent-run')).toHaveCount(0);
    expect(reads).toBe(0);
    if (mobile) expect((await preview.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const name = `/tmp/saved-children-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${name}.png`, animations: 'disabled' });
    await preview.press('Enter');
    const pane = page.locator('.child-history-panel');
    await expect(pane.getByRole('log')).toContainText('No tracked changes.');
    expect(reads).toBe(1);
    await expect(pane.getByRole('textbox')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${address.replace('?', '\\?')}$`));
    await expect(draft).toHaveValue(fr ? 'Brouillon du parent' : 'Parent draft');
    await page.screenshot({ path: `${name}-preview.png`, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(pane).toHaveCount(0); await expect(toggle).toBeFocused();
    expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
  });
});

test('limits the saved summary list without loading any of those journals', async ({ page }) => {
  const parent = mockSession('many-children', 'Worktree review');
  const api = await installMockApi(page, { sessions: [parent, ...Array.from({ length: 42 }, (_, index) => ({
    ...mockSession(`saved-${index}`, `Saved child ${index + 1}`), parentId: parent.id, metadata: { subagent: true },
  }))] });
  await page.goto('/chat/many-children?cwd=%2Fworkspace');
  await page.locator('.subagent-toggle').click();
  const saved = page.getByRole('region', { name: 'Saved child conversations' });
  await expect(saved.getByRole('button')).toHaveCount(40);
  await expect(saved).toContainText('Showing 40 of 42');
  expect(api.requests.some(request => /^\/api\/sessions\/saved-/.test(request.path))).toBe(false);
});
