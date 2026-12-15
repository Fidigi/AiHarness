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
    const title = fr ? 'Vérification indépendante du projet — journal' : 'Independent workspace review — journal';
    await page.route('**/api/sessions/saved-review/messages?*', route => {
      reads++;
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace');
      expect(p.get('expectedParentId')).toBe(parent.id);
      return route.fulfill({ json: { source: { id: child.id, title, cwd: '/workspace' }, messages: child.messages } });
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
    await expect(pane.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const close = pane.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
    await expect(close).toBeFocused(); await close.click({ trial: true });
    const details = pane.getByRole('link', { name: fr ? 'Ouvrir le détail' : 'Open details', exact: true });
    await expect(details).toHaveAttribute('href', '/chat/saved-review?cwd=%2Fworkspace');
    await expect(details).toBeInViewport({ ratio: 1 });
    if (mobile) for (const control of [close, details]) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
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

test('does not publish child identity or a route when the guarded page refuses', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const parent = mockSession('family', 'Worktree review');
  const child = { ...mockSession('retired-child', 'Stale summary title'), parentId: parent.id, metadata: { subagent: true } };
  await installMockApi(page, { sessions: [parent, child] });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/sessions/retired-child/messages?*', async route => {
    await gate;
    return route.fulfill({ status: 409, json: { code: 'SESSION_FAMILY_CHANGED', error: 'Not a child of this conversation.' } });
  });
  await page.goto('/chat/family?cwd=%2Fworkspace');
  const toggle = page.locator('.subagent-toggle');
  await toggle.click();
  await page.getByRole('region', { name: 'Saved child conversations' }).getByRole('button', { name: child.title }).click();
  const pane = page.locator('.child-history-panel');
  try {
    await expect(pane.getByRole('status')).toBeVisible();
    await expect(pane.getByRole('link')).toHaveCount(0);
    await expect(pane).not.toContainText(child.title);
    release();
    await expect(pane.getByRole('alert')).toBeVisible();
    await expect(pane.getByRole('link')).toHaveCount(0);
    await expect(pane.getByRole('log')).toHaveCount(0);
    await page.screenshot({ path: '/tmp/child-identity-refused.png', animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(pane).toHaveCount(0); await expect(toggle).toBeFocused();
  } finally { release(); }
});
