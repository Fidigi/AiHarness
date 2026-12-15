// Intercepted presentation only. The real server and durable journal checks are separate.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('expands historical tool output without changing the side editor', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, fr }) => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, fr });
    const parent = mockSession('side-parent', fr ? 'Conversation principale' : 'Main conversation', [{ role: 'user', content: fr ? 'Continuer ici.' : 'Continue here.' }]);
    const preview = fr ? 'Résultat enregistré.' : 'Saved output.';
    const marker = fr ? 'Fin de la sortie complète.' : 'End of complete output.';
    const earlierTool = { ...mockSession('side-before', 'Earlier', [{ role: 'tool', content: preview }]).messages[0]!,
      name: 'read', toolCallId: 'side-read', blocks: [{ type: 'tool_result', toolCallId: 'side-read', name: 'read',
        truncated: true, content: preview, fullContent: `${mobile ? preview : `\u001b[36m${preview}\u001b[0m`}\nnotes.md:14\n${marker}` }],
    };
    const side = mockSession('side-member', fr ? 'Lecture latérale' : 'Side reading', [{ role: 'user', content: fr ? 'Relire la réponse.' : 'Read the answer again.' }]);
    await installMockApi(page, { sessions: [parent] });
    await page.route('**/api/sessions/side-parent/side-chats', route => route.fulfill({ json: [{ id: side.id, title: side.title, updatedAt: side.updatedAt }] }));
    await page.route('**/api/agent/sessions/side-member/state?*', route => route.fulfill({ json: { sessionId: side.id, lastSequence: 0,
      session: { ...side, sideChat: { parentSessionId: parent.id, boundaryEntryId: 'side-boundary' },
        messagePage: { start: 1, end: 2, total: 2, hasMoreBefore: true, hasMoreAfter: false, nextBefore: side.messages[0]!.id, revision: 1 } },
    } }));
    await page.route('**/api/agent/sessions/side-member/events?*', route => route.fulfill({ contentType: 'text/event-stream',
      body: `event: connection.ready\ndata: {"snapshot":{"sessionId":"${side.id}","lastSequence":0},"reset":false}\n\n`,
    }));
    let rejectNext = false;
    await page.route('**/api/sessions/side-member/messages?*', route => {
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace'); expect(p.get('expectedSideParentId')).toBe(parent.id);
      if (rejectNext || p.has('around')) return route.fulfill({ status: 409, json: { error: 'History unavailable' } });
      expect(p.get('before')).toBe(side.messages[0]!.id); expect(p.get('limit')).toBe('80');
      return route.fulfill({ json: { source: { id: side.id, cwd: '/workspace' }, messages: [earlierTool],
        start: 0, end: 1, total: 2, hasMoreBefore: false, hasMoreAfter: true, revision: 1 } });
    });
    const url = '/chat/side-parent?cwd=%2Fworkspace&side=side-member'; await page.goto(url);
    const pane = page.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
    const close = pane.getByRole('button', { name: fr ? 'Fermer le panneau latéral' : 'Close side chat panel', exact: true });
    const closeBox = await close.boundingBox();
    expect(await close.evaluate(el => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
    if (mobile) { expect(closeBox!.width).toBeGreaterThanOrEqual(44); expect(closeBox!.height).toBeGreaterThanOrEqual(44); }
    const draft = pane.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message' });
    const value = fr ? 'Ne pas envoyer ce brouillon.' : 'Keep this side draft unsent.'; await draft.fill(value);
    const log = pane.getByRole('log'); await expect(log).toContainText(side.messages[0]!.content);
    const earlier = pane.getByRole('button', { name: fr ? 'Charger les messages précédents' : 'Load earlier messages' });
    if (mobile) { expect((await earlier.boundingBox())!.height).toBeGreaterThanOrEqual(44); await earlier.tap(); }
    else { await earlier.focus(); await page.keyboard.press('Enter'); }
    const latest = pane.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages' });
    await expect(latest).toBeFocused(); await expect(log).toContainText(preview);
    await expect(log).not.toContainText(side.messages[0]!.content); await expect(draft).toHaveValue(value);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const block = log.locator('details.tool-block');
    const expand = block.locator('button[aria-expanded]');
    await expect(block).not.toContainText(marker);
    if (mobile) {
      const box = await expand.boundingBox(); expect(box!.width).toBeGreaterThanOrEqual(44); expect(box!.height).toBeGreaterThanOrEqual(44);
      await expand.tap();
    } else { await expand.focus(); await page.keyboard.press('Enter'); }
    await expect(expand).toHaveAttribute('aria-expanded', 'true'); await expect(block).toContainText(marker);
    await expect(block.getByRole('button', { name: /notes\.md/ })).toHaveCount(0);
    const copy = block.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    if (mobile) await copy.tap(); else { await copy.focus(); await page.keyboard.press('Enter'); }
    await expect(block.getByRole('status')).toHaveText(fr ? 'Impossible de copier la sortie.' : 'Could not copy the output.');
    await expect(draft).toHaveValue(value);
    await page.screenshot({ path: `/tmp/side-output-${profile}.png`, animations: 'disabled' });
    await latest.click(); await expect(log).toContainText(side.messages[0]!.content);
    rejectNext = true; await earlier.click(); await expect(log.getByRole('alert')).toBeVisible();
    await expect(log).not.toContainText(side.messages[0]!.content); await expect(draft).toHaveValue(value);
    await latest.click(); await expect(log).toContainText(side.messages[0]!.content);
    expect(new URL(page.url()).searchParams.get('side')).toBe(side.id);
    await page.goto(`${url}&sideMessage=missing-anchor`); await expect(log.getByRole('alert')).toBeVisible();
    await expect(log).not.toContainText(side.messages[0]!.content);
    await latest.click(); await expect(log).toContainText(side.messages[0]!.content); await expect(draft).toHaveValue(value);
  });
});
