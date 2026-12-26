import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
import { expectContrast } from './fixtures/contrast';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) for (const kind of ['side', 'child'] as const) test.describe(`${locale}-${width}-${theme}-${kind}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('distinguishes a saved request from its plain response without changing source text', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
      let text = '';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => text, writeText: async (value: string) => { text = value; },
      } });
    }, { locale, theme });
    const request = fr ? 'Que faut-il vérifier indépendamment ?' : 'What should be reviewed independently?';
    const response = '### Worktree review\n\nThe implementation is ready for an independent review.\n\n- Keep each checkout isolated.\n- Open a side conversation for a focused question.\n\n```ts\nexport const reviewed = true;\n```';
    const parent = mockSession('parent', 'Worktree review', [{ role: 'assistant', content: '## Worktree review\n\nNo tracked changes.' }]);
    const member = mockSession(kind, fr ? 'Vérification indépendante' : 'Independent review', [
      { role: 'user', content: request }, { role: 'assistant', content: response },
    ]);
    const api = await installMockApi(page, { sessions: kind === 'child' ? [parent, { ...member, parentId: parent.id, metadata: { subagent: true } }] : [parent] });
    if (kind === 'child') {
      await page.route('**/api/sessions/child/messages?*', route => {
        const query = new URL(route.request().url()).searchParams;
        expect(query.get('expectedCwd')).toBe('/workspace'); expect(query.get('expectedParentId')).toBe(parent.id);
        return route.fulfill({ json: { source: { id: member.id, title: member.title, cwd: '/workspace' }, messages: member.messages } });
      });
      await page.goto('/chat/parent?cwd=%2Fworkspace');
      await page.locator('.subagent-toggle').press('Enter');
      await page.getByRole('button', { name: member.title, exact: true }).press('Enter');
    } else {
      await page.route('**/api/sessions/parent/side-chats', route => route.fulfill({ json: [{ id: member.id, title: member.title, updatedAt: member.updatedAt }] }));
      await page.route('**/api/agent/sessions/side/state?*', route => route.fulfill({ json: { sessionId: member.id, lastSequence: 0,
        session: { ...member, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' } },
      } }));
      await page.goto('/chat/parent?cwd=%2Fworkspace&side=side');
    }
    const pane = page.locator(kind === 'child' ? '.child-history-panel' : '.side-chat-panel');
    const reading = pane.getByRole('log');
    const user = reading.getByRole('article').filter({ hasText: request });
    const answer = reading.getByRole('article').filter({ hasText: 'The implementation is ready for an independent review.' });
    const prompt = user.locator('.message-output');
    const copy = user.getByRole('button', { name: fr ? 'Copier le message' : 'Copy message', exact: true });
    await expect(answer).toContainText('export const reviewed = true;');
    await page.screenshot({ path: `/tmp/pane-hierarchy-${locale}-${width}-${theme}-${kind}.png`, animations: 'disabled' });
    await expect(prompt).toHaveCSS('border-top-style', 'solid');
    await expect(answer.locator('.message-output')).toHaveCSS('border-top-style', 'none');
    const promptBounds = (await prompt.boundingBox())!, answerBounds = (await answer.boundingBox())!;
    expect(promptBounds.x).toBeGreaterThan(answerBounds.x);
    expect(promptBounds.x + promptBounds.width).toBeLessThanOrEqual(answerBounds.x + answerBounds.width);
    await expectContrast(prompt.getByText(request, { exact: true }));
    await copy.press('Enter'); await expect(copy).toBeFocused();
    await expect(user.getByRole('status')).toHaveText(fr ? 'Message copié.' : 'Message copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(request);
    if (mobile) { const box = (await copy.boundingBox())!; expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
  });
});
