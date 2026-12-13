import type { SubagentRunSnapshot } from '@ai-harness/core';
import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

const run = (parent: string, status: SubagentRunSnapshot['status'] = 'running'): SubagentRunSnapshot => ({
  id: `child-${parent}`, parentSessionId: parent, childSessionId: `history-${parent}`, profileId: 'general',
  profileName: parent, task: `task-${parent}`, provider: 'mock', status, phase: status, background: true,
  attention: status === 'completed', turn: 1, maxTurns: 8, startedAt: '2026-10-24T12:00:00Z',
});
const barrier = () => { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; };

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`saved child history retirement ${locale}/${width}`, () => {
  const fr = locale === 'fr', phone = width < 960;
  test.use({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, colorScheme: theme });
  test('Escape cancels an older read before opening a sibling and returning to the first child', async ({ page }, testInfo) => {
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { locale, theme });
    const parent = mockSession('preview-parent', 'Parent review', [{ role: 'user', content: 'Shared note.' }]);
    const child = (id: string, title: string) => ({
      ...mockSession(id, title, [{ role: 'assistant', content: `Latest: ${title}` }]), parentId: parent.id, metadata: { subagent: true },
    });
    const a = child('preview-a', 'Child A'), b = child('preview-b', 'Child B');
    await installMockApi(page, { sessions: [parent, a, b] });
    const held = barrier(), entered = barrier(), replied = barrier();
    const reads: [string, string | null][] = [], writes: string[] = [];
    await page.route(/\/api\/sessions\/preview-[ab]\/messages\?/, async route => {
      const url = new URL(route.request().url()), preview = url.pathname.includes(a.id) ? a : b;
      expect(route.request().method()).toBe('GET');
      expect(url.searchParams.get('expectedCwd')).toBe('/workspace');
      expect(url.searchParams.get('expectedParentId')).toBe(parent.id);
      expect(url.searchParams.get('limit')).toBe('80');
      expect(url.searchParams.has('around')).toBe(false);
      const before = url.searchParams.get('before');
      reads.push([preview.id, before]);
      const source = { id: preview.id, cwd: '/workspace', title: preview.title };
      if (before) {
        entered.release(); await held.promise;
        await route.fulfill({ json: { source, messages: [{ ...a.messages[0], content: 'Retired child page' }] } }).catch(() => undefined);
        replied.release(); return;
      }
      await route.fulfill({ json: { source, messages: preview.messages, nextBefore: preview === a ? 'older-a' : undefined } });
    });
    const address = '/chat/preview-parent?cwd=%2Fworkspace';
    try {
      // Observe the parent route's own initial lease before attributing requests to preview actions.
      const parentLease = page.waitForResponse(response => response.status() === 200
        && response.request().method() === 'POST'
        && new URL(response.url()).pathname === `/api/agent/sessions/${parent.id}/lease`);
      await page.goto(address);
      await parentLease;
      const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      const draftText = 'Unsent parent draft — été';
      await draft.fill(draftText);
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method()) && path !== '/api/sessions/ui-state/read') {
          writes.push(`${request.method()} ${path}`);
        }
      });
      const family = page.locator('.subagent-toggle');
      const roster = page.getByRole('region', { name: fr ? 'Conversations d’agents enfants enregistrées' : 'Saved child conversations' });
      const pane = page.getByRole('complementary', { name: fr ? 'Historique de l’agent enfant' : 'Child agent history', exact: true });
      const log = pane.getByRole('log');
      const open = async (member: typeof a) => {
        await family.press('Enter');
        await roster.getByRole('button', { name: member.title, exact: true }).press('Enter');
        await expect(log.getByText(`Latest: ${member.title}`, { exact: true })).toBeVisible();
        await expect(pane.getByRole('link', { name: fr ? 'Ouvrir le détail' : 'Open details', exact: true }))
          .toHaveAttribute('href', `/chat/${member.id}?cwd=%2Fworkspace`);
      };
      await open(a);
      await pane.getByRole('button', { name: fr ? 'Charger les messages précédents' : 'Load earlier messages', exact: true }).press('Enter');
      await entered.promise;
      await expect(pane.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages', exact: true })).toBeFocused();
      await expect(log).toHaveCount(0);
      await expect(pane.getByRole('link')).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath('child-history-held.png'), animations: 'disabled', caret: 'hide' });
      const cancelled = page.waitForEvent('requestfailed', request => {
        const url = new URL(request.url());
        return url.pathname === `/api/sessions/${a.id}/messages` && url.searchParams.get('before') === 'older-a';
      });
      await page.keyboard.press('Escape');
      await expect(pane).toHaveCount(0);
      await expect(family).toBeFocused();
      expect((await cancelled).failure()?.errorText).toBe('net::ERR_ABORTED');
      await open(b);
      held.release(); await replied.promise;
      await expect(log).not.toContainText('Retired child page');
      await page.screenshot({ path: testInfo.outputPath('child-history-sibling.png'), animations: 'disabled', caret: 'hide' });
      await page.keyboard.press('Escape');
      await open(a);
      await expect(log).not.toContainText('Retired child page');
      await expect(pane.getByRole('textbox')).toHaveCount(0);
      await expect(page).toHaveURL(address);
      await expect(draft).toHaveValue(draftText);
      await testInfo.attach('child-history-reads', { body: JSON.stringify(reads), contentType: 'application/json' });
      expect(reads.filter(([, before]) => before !== null)).toEqual([[a.id, 'older-a']]);
      // Standard dev mounts can replay the initial read, not change its scope or page order.
      const scopes = reads.filter(([id, before], i) => i === 0 || id !== reads[i - 1][0] || before !== reads[i - 1][1]);
      expect(scopes).toEqual([[a.id, null], [a.id, 'older-a'], [b.id, null], [a.id, null]]);
      expect(writes).toEqual([]);
    } finally { held.release(); }
  });
});

test('retires a held parent poll on actual in-app navigation', async ({ page }) => {
  const a = mockSession('parent-a', 'First parent'), b = mockSession('parent-b', 'Second parent');
  await installMockApi(page, { sessions: [a, b], subagentRuns: [run(b.id)] });
  const held = barrier(), entered = barrier();
  await page.route('**/api/subagents/runs?parentSessionId=parent-a', async route => {
    entered.release(); await held.promise;
    await route.fulfill({ json: [run(a.id)] }).catch(() => undefined);
  });
  try {
    await page.goto('/chat/parent-a'); await entered.promise;
    await page.locator('a.session-main').filter({ hasText: 'Second parent' }).click();
    await expect(page).toHaveURL(/\/chat\/parent-b/);
    await expect(page.locator('.subagent-toggle-count')).toHaveText('1');
    await page.locator('.subagent-toggle').click();
    await expect(page.locator('.subagent-panel')).toContainText('task-parent-b');
    await page.evaluate(() => {
      const values: boolean[] = []; (window as unknown as { staleChildren: boolean[] }).staleChildren = values;
      new MutationObserver(() => values.push(document.querySelector('.subagent-panel')!.textContent!.includes('task-parent-a')))
        .observe(document.querySelector('.subagent-panel')!, { childList: true, subtree: true, characterData: true });
    });
    const next = page.waitForResponse(response => response.url().includes('/api/subagents/runs?parentSessionId=parent-b'));
    held.release(); await next;
    expect(await page.evaluate(() => (window as unknown as { staleChildren: boolean[] }).staleChildren)).not.toContain(true);
    await expect(page.locator('.subagent-panel')).not.toContainText('task-parent-a');
    await expect(page.locator('.subagent-panel')).toContainText('task-parent-b');
  } finally { held.release(); }
});

test('withdraws late stop diagnostics after session replacement without retrying writes', async ({ page }) => {
  const a = mockSession('parent-a', 'First parent'), b = mockSession('parent-b', 'Second parent');
  await installMockApi(page, { sessions: [a, b], subagentRuns: [run(a.id), run(b.id)] });
  const held = barrier(), entered = barrier(); let writes = 0;
  await page.route('**/api/subagents/runs/child-parent-a/stop', async route => {
    writes++; entered.release(); await held.promise;
    await route.fulfill({ status: 503, json: { error: 'PRIVATE_RETIRED_CHILD_DIAGNOSTIC' } }).catch(() => undefined);
  });
  try {
    await page.goto('/chat/parent-a'); await expect(page.locator('.subagent-toggle-count')).toHaveText('1');
    await page.locator('.subagent-toggle').click();
    await page.getByRole('button', { name: 'Stop child agent', exact: true }).click(); await entered.promise;
    await page.locator('a.session-main').filter({ hasText: 'Second parent' }).click();
    await expect(page.locator('.subagent-toggle-count')).toHaveText('1'); await page.locator('.subagent-toggle').click();
    await expect(page.locator('.subagent-panel')).toContainText('task-parent-b');
    await page.evaluate(() => {
      const values: boolean[] = []; (window as unknown as { retiredDiagnostics: boolean[] }).retiredDiagnostics = values;
      new MutationObserver(() => values.push(document.querySelector('.subagent-panel')!.textContent!.includes('PRIVATE_RETIRED_CHILD_DIAGNOSTIC')))
        .observe(document.querySelector('.subagent-panel')!, { childList: true, subtree: true, characterData: true });
    });
    const next = page.waitForResponse(response => response.url().includes('/api/subagents/runs?parentSessionId=parent-b'));
    held.release(); await next;
    expect(await page.evaluate(() => (window as unknown as { retiredDiagnostics: boolean[] }).retiredDiagnostics)).not.toContain(true);
    await expect(page.locator('.subagent-panel [role=alert]')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('PRIVATE_RETIRED_CHILD_DIAGNOSTIC'); expect(writes).toBe(1);
  } finally { held.release(); }
});

test('a late Stop acknowledgment cannot resurrect a child already observed settled', async ({ page }) => {
  const parent = mockSession('parent-a', 'First parent'), active = run(parent.id);
  const api = await installMockApi(page, { sessions: [parent], subagentRuns: [active] });
  const held = barrier(), entered = barrier();
  await page.route('**/api/subagents/runs/child-parent-a/stop', async route => {
    api.subagentRuns[0] = { ...active, status: 'stopped', phase: 'stopped' };
    entered.release(); await held.promise;
    await route.fulfill({ json: { ...active, phase: 'stopping' } });
  });
  try {
    await page.goto('/chat/parent-a'); await expect(page.locator('.subagent-toggle-count')).toHaveText('1');
    await page.locator('.subagent-toggle').click();
    await page.getByRole('button', { name: 'Stop child agent', exact: true }).click(); await entered.promise;
    await expect(page.locator('.subagent-run.stopped')).toHaveCount(1);
    await page.evaluate(() => {
      const values: boolean[] = []; (window as unknown as { resurrectedChild: boolean[] }).resurrectedChild = values;
      new MutationObserver(() => values.push(document.querySelector('.subagent-run')!.classList.contains('running')))
        .observe(document.querySelector('.subagent-run')!, { attributes: true, attributeFilter: ['class'] });
    });
    const next = page.waitForResponse(response => response.url().includes('/api/subagents/runs?parentSessionId=parent-a'));
    held.release(); await next;
    expect(await page.evaluate(() => (window as unknown as { resurrectedChild: boolean[] }).resurrectedChild)).not.toContain(true);
    await expect(page.getByRole('button', { name: 'Stop child agent', exact: true })).toHaveCount(0);
  } finally { held.release(); }
});

test('does not restore acknowledged attention from an older admitted poll', async ({ page }) => {
  const parent = mockSession('parent-a', 'First parent'), completed = run(parent.id, 'completed');
  await installMockApi(page, { sessions: [parent], subagentRuns: [completed] });
  await page.goto('/chat/parent-a'); await expect(page.locator('.subagent-toggle-count')).toHaveText('1');
  const held = barrier(), entered = barrier(); let first = true;
  await page.route('**/api/subagents/runs?parentSessionId=parent-a', async route => {
    if (!first) return route.fallback(); first = false; entered.release(); await held.promise;
    await route.fulfill({ json: [completed] });
  });
  try {
    await entered.promise; await page.locator('.subagent-toggle').click();
    await expect(page.locator('.subagent-toggle')).not.toHaveClass(/attention/);
    await page.evaluate(() => {
      const values: boolean[] = []; (window as unknown as { attentionHistory: boolean[] }).attentionHistory = values;
      new MutationObserver(() => values.push(document.querySelector('.subagent-toggle')!.classList.contains('attention')))
        .observe(document.querySelector('.subagent-toggle')!, { attributes: true, attributeFilter: ['class'] });
    });
    const nextPoll = page.waitForResponse(response => response.url().includes('/api/subagents/runs?parentSessionId=parent-a'));
    held.release(); await nextPoll;
    await page.waitForResponse(response => response.url().includes('/api/subagents/runs?parentSessionId=parent-a'));
    await expect(page.locator('.subagent-toggle')).not.toHaveClass(/attention/);
    expect(await page.evaluate(() => (window as unknown as { attentionHistory: boolean[] }).attentionHistory)).not.toContain(true);
  } finally { held.release(); }
});
