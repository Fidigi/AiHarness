import { expect, test, reserveReadBudget } from './fixtures/test-budget';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { subagentServer } from '../tests/fixtures/web06-subagents';
import { selectSubagentProfile } from './fixtures/settings-navigation';

test('saved child preview shares the side pane without navigating or dispatching a second run', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript(() => {
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false }));
  });
  const f = await subagentServer();
  try {
    await f.trustAndLoad();
    expect((await page.request.post(f.base() + '/api/auth/login', { data: { token: f.admin } })).ok()).toBe(true);
    await reserveReadBudget(page.request, f.base());
    const started = await f.request('/api/agent/runs', 'POST', { cwd: f.cwd, provider: 'mock', input: 'delegate:sync', maxRetries: 0 });
    expect(started.status).toBe(202); const { session } = await started.json();
    await expect.poll(async () => (await (await f.request(`/api/agent/sessions/${session.id}/state`)).json()).run.phase).toBe('completed');
    const [child] = await (await f.request(`/api/subagents/runs?parentSessionId=${session.id}`)).json();
    expect((await f.request(`/api/sessions/${session.id}/side-chats`, 'POST', {})).status).toBe(201);
    const address = `${f.base()}/chat/${session.id}?cwd=${encodeURIComponent(f.cwd)}`;
    await page.goto(address);
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true }); await composer.fill('Draft in the parent');
    await page.getByRole('button', { name: 'Side chats', exact: true }).click();
    const side = page.getByRole('textbox', { name: 'Side chat message' }); await side.fill('Draft in the side pane');
    const calls = f.frames.length;
    await page.locator('.subagent-toggle').click();
    await page.getByRole('button', { name: 'View in panel', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Child agent history', exact: true });
    await expect(panel.getByRole('log')).toContainText('CHILD_RESULT_é😀');
    const childPrompt = panel.getByRole('article').filter({ hasText: 'child:done' }).locator('.message-output');
    await expect(childPrompt).toHaveCSS('border-top-style', 'solid');
    await expect(panel.locator('header')).toContainText('General purpose: child:done');
    await expect(panel.getByRole('link', { name: 'Open details', exact: true })).toHaveAttribute('href', `/chat/${child.childSessionId}?cwd=${encodeURIComponent(f.cwd)}`);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: f.base() });
    const reply = panel.getByRole('log').locator('article').filter({ hasText: 'CHILD_RESULT_é😀' });
    const copy = reply.getByRole('button', { name: 'Copy message', exact: true });
    await expect(copy).toBeVisible(); await copy.press('Enter');
    await expect(reply.getByRole('status')).toHaveText('Message copied.');
    await expect(copy).toBeFocused();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('CHILD_RESULT_é😀');
    const childReads: URL[] = [];
    page.on('request', request => {
      const target = new URL(request.url());
      if (target.pathname === `/api/sessions/${child.childSessionId}/messages`) childReads.push(target);
    });
    const notice = page.locator('.pwa-status');
    await page.context().setOffline(true);
    try {
      await expect(notice).toContainText('Offline');
      const box = (await panel.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
      await copy.click({ trial: true });
      await expect(copy).toBeFocused();
      await expect(reply.getByRole('status')).toHaveText('Message copied.');
    } finally { await page.context().setOffline(false); }
    await expect(notice).toHaveCount(0);
    await expect(copy).toBeFocused();
    expect(childReads).toHaveLength(0);
    await expect(panel.getByRole('textbox')).toHaveCount(0); await expect(side).toHaveCount(0);
    await expect(page).toHaveURL(address); await expect(composer).toHaveValue('Draft in the parent');
    await page.locator('.subagent-toggle').click();
    const family = page.getByRole('complementary', { name: 'Conversation family', exact: true });
    await expect(family.getByRole('link', { name: 'Main conversation' })).toHaveAttribute('aria-current', 'page');
    const preview = family.getByRole('button', { name: 'In panel', exact: true });
    await expect(preview).toHaveAttribute('aria-current', 'true');
    await family.getByRole('button', { name: 'Close', exact: true }).click();
    await page.setViewportSize({ width: 820, height: 720 });
    const close = panel.getByRole('button', { name: 'Close', exact: true });
    await panel.getByRole('link', { name: 'Open details', exact: true }).click({ trial: true });
    await close.click({ trial: true });
    await close.press('Enter');
    await expect(panel).toHaveCount(0); await expect(side).toHaveValue('Draft in the side pane');
    await expect(page.locator('.subagent-toggle')).toBeFocused();
    await expect(composer).toHaveValue('Draft in the parent');
    expect(childReads).toHaveLength(0);
    expect(f.frames).toHaveLength(calls);
    await page.setViewportSize({ width: 1280, height: 720 });

    const fork = await f.request(`/api/sessions/${session.id}/fork`, 'POST', { title: 'Ordinary fork' });
    expect(fork.status).toBe(201);
    await page.goto('about:blank');
    await f.restart();
    expect(await (await f.request(`/api/subagents/runs?parentSessionId=${session.id}`)).json()).toEqual([]);
    expect((await page.request.post(f.base() + '/api/auth/login', { data: { token: f.admin } })).ok()).toBe(true);
    await reserveReadBudget(page.request, f.base());
    const coldAddress = `${f.base()}/chat/${session.id}?cwd=${encodeURIComponent(f.cwd)}`;
    childReads.length = 0;
    await page.goto(coldAddress);
    await composer.fill('Draft after restart');
    await page.locator('.subagent-toggle').click();
    const saved = family.getByRole('region', { name: 'Saved child conversations' });
    const history = saved.getByRole('button', { name: /child:done/ });
    await expect(history).toBeVisible();
    await expect(saved.getByRole('button')).toHaveCount(1);
    await expect(saved).not.toContainText('Ordinary fork');
    expect(childReads).toHaveLength(0);
    await history.press('Enter');
    await expect(panel.getByRole('log')).toContainText('CHILD_RESULT_é😀');
    await expect(panel.getByRole('textbox')).toHaveCount(0);
    expect(childReads).toHaveLength(1);
    expect(childReads[0].searchParams.get('expectedCwd')).toBe(f.cwd);
    expect(childReads[0].searchParams.get('expectedParentId')).toBe(session.id);
    await expect(page).toHaveURL(coldAddress);
    await expect(composer).toHaveValue('Draft after restart');
    expect(f.frames).toHaveLength(calls);
  } finally { await f.close(); }
});

for (const [locale, theme, width, files, height, shared] of [
  ['fr', 'light', 1280, false], ['en', 'dark', 1440, false],
  ['fr', 'light', 1280, true], ['en', 'dark', 1440, true],
  ['fr', 'light', 320, false, 780], ['en', 'dark', 390, false, 844],
  ['fr', 'light', 1280, true, undefined, true], ['en', 'dark', 1440, true, undefined, true],
] as const) {
  test(shared ? `native workspace family tabs ${locale}/${width}`
    : `native child history above the ${height ? 'phone' : 'desktop'} dock ${locale}/${width}${files ? ' with Files' : ''}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: height ?? 900 });
    if (height) await (await page.context().newCDPSession(page)).send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { locale, theme });
    const f = await subagentServer(), fr = locale === 'fr';
    try {
      await f.trustAndLoad();
      const created = await f.request('/api/sessions', 'POST', { cwd: f.cwd, title: 'Child dock review' });
      expect(created.status).toBe(201);
      const { id } = await created.json();
      if (files) expect((await f.request(`/api/sessions/${id}/messages`, 'POST', {
        role: 'assistant', content: '[Read fixture notes](file:AGENTS.md)',
      })).status).toBe(201);
      const started = await f.request('/api/subagents/runs', 'POST', {
        parentSessionId: id, profileId: 'general', task: 'child:done', provider: 'mock', background: true,
      });
      expect(started.status).toBe(202);
      const child = await started.json();
      await expect.poll(async () => (await (await f.request(`/api/subagents/runs/${child.id}`)).json()).status).toBe('completed');
      const sides: string[] = [];
      if (shared) for (const title of ['Side alpha', 'Side beta']) {
        const createdSide = await f.request(`/api/sessions/${id}/side-chats`, 'POST', {});
        expect(createdSide.status).toBe(201);
        const { id: side } = await createdSide.json();
        expect((await f.request(`/api/sessions/${side}`, 'PATCH', { title })).status).toBe(200);
        sides.push(side);
      }
      // Cold saved history: no runtime child acknowledgement is attributable to opening it.
      await f.restart();
      expect((await page.request.post(f.base() + '/api/auth/login', { data: { token: f.admin } })).ok()).toBe(true);
      await reserveReadBudget(page.request, f.base());
      const address = `${f.base()}/chat/${id}?cwd=${encodeURIComponent(f.cwd)}`;
      const sideAddress = (index: number) => `${address}&side=${encodeURIComponent(sides[index]!)}`;
      await page.goto(shared ? sideAddress(0) : address);
      const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      await draft.fill('Parent draft — été');
      const sideDraft = page.getByRole('textbox', { name: fr ? 'Message du chat latéral' : 'Side chat message', exact: true });
      if (shared) await sideDraft.fill('Alpha draft — à garder');
      const launching = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
      await page.getByRole('button', { name: fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal', exact: true }).click();
      const launch = await launching;
      expect(launch.status()).toBe(201);
      const { id: terminalId } = await launch.json();
      const dock = page.getByRole('region', { name: 'Terminal', exact: true });
      const moveToDock = dock.getByRole('button', { name: fr ? 'Déplacer le terminal dans le dock inférieur' : 'Move terminal to lower dock' });
      const moveToReader = dock.getByRole('button', { name: fr ? 'Déplacer le terminal dans le panneau droit' : 'Move terminal to right pane' });
      await expect(page.locator('.workspace-reader').getByRole('region', { name: 'Terminal', exact: true })).toBeVisible();
      await expect(dock.locator('.xterm-rows')).toContainText(/[$#]/);
      const xterm = await dock.locator('.xterm').elementHandle();
      if (!shared) await moveToDock.press('Enter');
      const reads: URL[] = [], writes: string[] = [], fileReads: string[] = [], terminalReconnects: string[] = [];
      page.on('request', request => {
        const target = new URL(request.url());
        if (target.pathname === `/api/sessions/${child.childSessionId}/messages`) reads.push(target);
        if (target.pathname === '/api/files/content') fileReads.push(target.searchParams.get('path') ?? '');
        if (target.pathname === `/api/terminals/${terminalId}/events`) terminalReconnects.push(target.pathname);
        if (target.pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())
          && target.pathname !== `/api/terminals/${terminalId}/resize`) writes.push(`${request.method()} ${target.pathname}`);
      });
      const reader = page.locator('.workspace-panel.viewer-open');
      const source = reader.getByText('Explicit disposable child-runtime trust.', { exact: true });
      const selectedFile = reader.getByRole('tab', { name: 'AGENTS.md', exact: true, selected: true });
      if (files) {
        await page.locator('.chat-view').getByRole('link', { name: 'Read fixture notes', exact: true }).click();
        await expect(selectedFile).toBeVisible();
        await expect(source).toBeInViewport();
      }
      const family = page.locator('.subagent-toggle');
      await family.press('Enter');
      await page.getByRole('region', { name: fr ? 'Conversations d’agents enfants enregistrées' : 'Saved child conversations' })
        .getByRole('button', { name: /child:done/ }).press('Enter');
      const pane = page.getByRole('complementary', { name: fr ? 'Historique de l’agent enfant' : 'Child agent history', exact: true });
      await expect(pane.getByRole('log')).toContainText('CHILD_RESULT_é😀');
      const close = pane.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
      await expect(close).toBeFocused();
      await expect(pane.getByRole('textbox')).toHaveCount(0);
      await expect(pane.getByRole('link', { name: fr ? 'Ouvrir le détail' : 'Open details', exact: true }))
        .toHaveAttribute('href', `/chat/${child.childSessionId}?cwd=${encodeURIComponent(f.cwd)}`);
      if (shared) {
        const strip = reader.getByRole('tablist', { name: fr ? 'Onglets du workspace' : 'Workspace tabs', exact: true });
        const childTab = strip.getByRole('tab', { name: /child:done/ });
        const file = strip.getByRole('tab', { name: 'AGENTS.md', exact: true });
        const terminal = strip.getByRole('tab', { name: 'Terminal 1', exact: true });
        const alpha = strip.getByRole('tab', { name: 'Side alpha', exact: true });
        const beta = strip.getByRole('tab', { name: 'Side beta', exact: true });
        await expect(strip.getByRole('tab')).toHaveCount(5);
        await expect(childTab).toHaveAttribute('aria-selected', 'true');
        await expect(childTab).toHaveAttribute('tabindex', '0');
        await expect(strip.getByRole('tab', { selected: true })).toHaveCount(1);
        await expect(childTab).toBeInViewport({ ratio: 1 });
        const resize = reader.getByRole('separator');
        const initialWidth = Number(await resize.getAttribute('aria-valuenow'));
        await resize.press('ArrowLeft');
        await expect(resize).toHaveAttribute('aria-valuenow', String(initialWidth + 12));
        await expect(pane.getByText('CHILD_RESULT_é😀', { exact: true })).toBeInViewport({ ratio: 1 });
        await expect(draft).toBeInViewport({ ratio: 1 });
        await draft.click({ trial: true });
        await page.screenshot({ path: testInfo.outputPath('workspace-child.png'), animations: 'disabled', caret: 'hide' });
        await childTab.press('Home');
        await expect(file).toBeFocused();
        await expect(source).toBeVisible();
        await file.press('ArrowRight');
        await expect(terminal).toBeFocused();
        await expect(terminal).toHaveAttribute('aria-selected', 'true');
        await expect(strip.getByRole('tab', { selected: true })).toHaveCount(1);
        await moveToDock.press('Enter');
        await expect(page.locator('.app > .terminal-panel')).toBeVisible();
        await expect(moveToReader).toBeFocused();
        await expect(source).toBeVisible();
        expect(await xterm?.evaluate(node => node.closest('.terminal-panel')?.parentElement?.classList.contains('app'))).toBe(true);
        await moveToReader.press('Enter');
        await expect(moveToDock).toBeFocused();
        await expect(terminal).toHaveAttribute('aria-selected', 'true');
        expect(await xterm?.evaluate(node => !!node.closest('.workspace-reader'))).toBe(true);
        await beta.press('Enter');
        await expect(page).toHaveURL(sideAddress(1));
        await expect(beta).toBeFocused();
        await expect(sideDraft).toHaveValue('');
        await sideDraft.fill('Beta draft');
        await alpha.press('Enter');
        await expect(page).toHaveURL(sideAddress(0));
        await expect(alpha).toBeFocused();
        await expect(sideDraft).toHaveValue('Alpha draft — à garder');
        if (fr) await (await page.context().newCDPSession(page)).send('Emulation.setTouchEmulationEnabled', { enabled: true });
        await page.setViewportSize({ width: fr ? 390 : 844, height: fr ? 844 : 625 });
        await expect(alpha).toBeInViewport({ ratio: 1 });
        await expect(sideDraft).toBeInViewport({ ratio: 1 });
        await sideDraft.click({ trial: true });
        const sidePane = reader.getByRole('complementary', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true });
        const sideSend = sidePane.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
        await expect(sideSend).toBeInViewport({ ratio: 1 });
        await sideSend.click({ trial: true });
        expect((await sidePane.getByRole('log').boundingBox())!.height).toBeGreaterThanOrEqual(64);
        await page.screenshot({ path: testInfo.outputPath('workspace-side-reflow.png'), animations: 'disabled', caret: 'hide' });
        await alpha.press('End');
        await expect(childTab).toBeFocused();
        await expect(pane.getByRole('log')).toContainText('CHILD_RESULT_é😀');
        await close.press('Escape');
        await expect(childTab).toHaveCount(0);
        await expect(file).toBeFocused();
        await expect(source).toBeVisible();
        await alpha.press('Enter');
        await expect(sideDraft).toHaveValue('Alpha draft — à garder');
        await page.locator('.side-chat-close').press('Enter');
        await expect(page).toHaveURL(address);
        await expect(alpha).toHaveCount(0);
        await expect(file).toBeFocused();
        await expect(source).toBeVisible();
        await page.setViewportSize({ width, height: 900 });
        await page.getByRole('button', { name: fr ? 'Chats latéraux' : 'Side chats', exact: true }).press('Enter');
        await expect(alpha).toHaveAttribute('aria-selected', 'true');
        await expect(sideDraft).toHaveValue('Alpha draft — à garder');
        await beta.press('Enter');
        await expect(sideDraft).toHaveValue('Beta draft');
        await file.press('Enter');
        await expect(source).toBeVisible();
        await expect(draft).toHaveValue('Parent draft — été');
        expect(await xterm?.evaluate(node => node.isConnected)).toBe(true);
        expect(await (await f.request(`/api/terminals?cwd=${encodeURIComponent(f.cwd)}`)).json())
          .toEqual([expect.objectContaining({ id: terminalId, cwd: f.cwd, status: 'running' })]);
        expect(reads.map(url => [url.searchParams.get('expectedCwd'), url.searchParams.get('expectedParentId')])).toEqual([[f.cwd, id]]);
        expect(fileReads).toEqual(['AGENTS.md']);
        expect(terminalReconnects).toEqual([]);
        expect(writes).toEqual([]);
        expect(f.frames).toHaveLength(1);
        return;
      }
      await page.screenshot({ path: testInfo.outputPath('child-dock-open.png'), animations: 'disabled', caret: 'hide' });
      const dockTop = (await dock.boundingBox())!.y;
      const log = pane.getByRole('log');
      for (const control of [draft, log, ...(files ? [reader] : [])]) {
        const box = (await control.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(dockTop);
      }
      if (height) {
        expect((await log.boundingBox())!.height).toBeGreaterThanOrEqual(64);
        expect(Math.min((await close.boundingBox())!.width, (await close.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
        // The temporary Markdown placeholder has the same text but is replaced on load.
        const answer = log.getByText('CHILD_RESULT_é😀', { exact: true }).and(page.getByRole('paragraph'));
        await expect(answer).toBeVisible();
        await log.hover();
        await page.mouse.wheel(0, 240);
        await expect(answer).toBeInViewport({ ratio: 1 });
        expect(await answer.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(dockTop);
        await expect(close).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath('child-dock-answer.png'), animations: 'disabled', caret: 'hide' });
      }
      const send = page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true });
      if (files) {
        const hint = page.locator('.icon-control-hint');
        await expect(hint).toHaveText(fr ? 'Fermer' : 'Close');
        await expect.poll(async () => {
          const box = (await close.boundingBox())!, label = (await hint.boundingBox())!;
          return label.y >= box.y + box.height || label.y + label.height <= box.y;
        }).toBe(true);
        await expect(close).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath('child-dock-close-hint.png'), animations: 'disabled', caret: 'hide' });
      }
      for (const control of height || files ? [draft, send, close] : [draft, send]) expect(await control.evaluate(node => {
        const box = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(pane).toHaveCount(0);
      await expect(files ? selectedFile : family).toBeFocused();
      await expect(draft).toHaveValue('Parent draft — été');
      await expect(page).toHaveURL(address);
      expect(await xterm?.evaluate(node => node.isConnected)).toBe(true);
      const terminals = await f.request(`/api/terminals?cwd=${encodeURIComponent(f.cwd)}`);
      expect(await terminals.json()).toEqual([expect.objectContaining({ id: terminalId, cwd: f.cwd, status: 'running' })]);
      expect(reads).toHaveLength(1);
      expect(reads[0].searchParams.get('expectedCwd')).toBe(f.cwd);
      expect(reads[0].searchParams.get('expectedParentId')).toBe(id);
      if (files) {
        await expect(selectedFile).toBeVisible();
        await expect(source).toBeInViewport();
      }
      expect(fileReads).toEqual(files ? ['AGENTS.md'] : []);
      expect(writes).toEqual([]);
      expect(f.frames).toHaveLength(1);
      await page.screenshot({ path: testInfo.outputPath('child-dock-closed.png'), animations: 'disabled', caret: 'hide' });
    } finally { await f.close(); }
  });
}

for (const [locale, theme, width, height] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
] as const) test.describe(`saved child details return ${locale}/${width}`, () => {
  const phone = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  test('returns to the exact parent and its unsent draft without creating or running a member', async ({ page }, testInfo) => {
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { locale, theme });
    const f = await subagentServer();
    try {
      await f.trustAndLoad();
      const started = await f.request('/api/agent/runs', 'POST', { cwd: f.cwd, provider: 'mock', input: 'delegate:sync', maxRetries: 0 });
      expect(started.status).toBe(202);
      const { session } = await started.json();
      await expect.poll(async () => (await (await f.request(`/api/agent/sessions/${session.id}/state`)).json()).run.phase).toBe('completed');
      const [child] = await (await f.request(`/api/subagents/runs?parentSessionId=${session.id}`)).json();
      await f.restart();
      expect((await page.request.post(f.base() + '/api/auth/login', { data: { token: f.admin } })).ok()).toBe(true);
      await reserveReadBudget(page.request, f.base());
      const to = (id: string) => `/chat/${id}?cwd=${encodeURIComponent(f.cwd)}`;
      const parent = f.base() + to(session.id);
      const parentDraft = 'Parent draft — à garder';
      const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      const frames = f.frames.length;
      const writes: string[] = [], leases: string[] = [];
      const readOwners: string[] = [], validations: unknown[] = [], previewReads: URL[] = [];
      const childLease = `/api/agent/sessions/${child.childSessionId}/lease`;
      page.on('request', request => {
        const url = new URL(request.url()), path = url.pathname;
        if (request.method() === 'GET' && path === `/api/sessions/${child.childSessionId}/messages`) previewReads.push(url);
        if (!path.startsWith('/api/') || ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return;
        if (request.method() === 'POST' && [`/api/agent/sessions/${session.id}/lease`, childLease].includes(path)) {
          leases.push(path); return;
        }
        if (request.method() === 'POST' && path === '/api/workspaces/validate') {
          validations.push(request.postDataJSON()); return;
        }
        if (request.method() === 'POST' && path === '/api/sessions/ui-state/read') {
          const { sessionId, cwd } = request.postDataJSON();
          readOwners.push(`${sessionId}:${cwd}`); return;
        }
        writes.push(`${request.method()} ${path}`);
      });
      await page.goto(parent);
      await composer.fill(parentDraft);
      const family = page.locator('.subagent-toggle');
      if (phone) await family.tap(); else await family.press('Enter');
      const row = page.getByRole('region', { name: fr ? 'Conversations d’agents enfants enregistrées' : 'Saved child conversations' })
        .getByRole('button', { name: /child:done/ });
      await page.emulateMedia({ forcedColors: 'active' });
      await expect(row).toHaveCSS('border-inline-start-width', '0px');
      if (phone) await row.tap(); else await row.press('Enter');
      await page.emulateMedia({ forcedColors: 'none' });
      const pane = page.getByRole('complementary', { name: fr ? 'Historique de l’agent enfant' : 'Child agent history', exact: true });
      await expect(pane.getByRole('log')).toContainText('CHILD_RESULT_é😀');
      await expect(pane.getByRole('textbox')).toHaveCount(0);
      await expect(page).toHaveURL(parent);
      await expect(composer).toHaveValue(parentDraft);
      const details = pane.getByRole('link', { name: fr ? 'Ouvrir le détail' : 'Open details', exact: true });
      await expect(details).toHaveAttribute('href', to(child.childSessionId));
      expect(leases).not.toContain(childLease);
      expect(readOwners.every(owner => owner === `${session.id}:${f.cwd}`)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('child-preview.png'), animations: 'disabled', caret: 'hide' });
      await page.emulateMedia({ forcedColors: 'active' });
      await family.press('Enter');
      const familyPanel = page.getByRole('complementary', { name: fr ? 'Famille de conversations' : 'Conversation family', exact: true });
      await expect(row).toHaveAttribute('aria-current', 'true');
      const closeFamily = familyPanel.getByRole('button', { name: fr ? 'Fermer' : 'Close', exact: true });
      await page.keyboard.press('Tab');
      await expect(familyPanel.getByRole('button', { name: fr ? 'Nouveau chat latéral' : 'New side chat', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(closeFamily).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('saved-child-selection.png'), animations: 'disabled', caret: 'hide' });
      await expect(row).toHaveCSS('border-inline-start-width', '3px');
      await page.emulateMedia({ forcedColors: 'none' });
      await page.screenshot({ path: testInfo.outputPath('family-above-child.png'), animations: 'disabled', caret: 'hide' });
      const saved = familyPanel.getByRole('region', { name: fr ? 'Conversations d’agents enfants enregistrées' : 'Saved child conversations' });
      const caption = row.getByText(fr ? 'Dans le panneau' : 'In panel', { exact: true });
      for (const label of [saved.locator('strong'), caption]) {
        await expect(label).toBeVisible();
        expect(await label.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      }
      await expect(row).toBeInViewport({ ratio: 1 });
      expect(await row.evaluate(node => {
        const box = node.getBoundingClientRect();
        return [box.top + 2, box.bottom - 2].every(y => node.contains(document.elementFromPoint(box.x + box.width / 2, y)));
      })).toBe(true);
      await page.keyboard.press('Escape');
      await expect(familyPanel).toHaveCount(0);
      await expect(family).toBeFocused();
      await expect(pane.getByRole('log')).toContainText('CHILD_RESULT_é😀');
      await expect(composer).toHaveValue(parentDraft);
      await expect(page).toHaveURL(parent);
      expect(leases).not.toContain(childLease);
      expect(previewReads.map(url => [url.searchParams.get('expectedCwd'), url.searchParams.get('expectedParentId'), url.searchParams.get('limit')]))
        .toEqual([[f.cwd, session.id, '80']]);
      if (phone) await details.tap(); else await details.press('Enter');
      await expect(page).toHaveURL(f.base() + to(child.childSessionId));
      await expect(pane).toHaveCount(0);
      await expect(page.getByRole('log')).toContainText('CHILD_RESULT_é😀');
      await expect(composer).toHaveValue('');
      const back = page.getByRole('button', { name: fr ? 'Revenir à l’agent parent' : 'Back to parent agent', exact: true });
      await expect(back).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('child-details.png'), animations: 'disabled', caret: 'hide' });
      if (phone) await back.tap(); else await back.press('Enter');
      await expect(page).toHaveURL(parent);
      await expect(composer).toHaveValue(parentDraft);
      await expect(composer).toBeInViewport({ ratio: 1 });
      await expect(pane).toHaveCount(0);
      expect(f.frames).toHaveLength(frames);
      expect(leases).toContain(childLease);
      expect(readOwners.every(owner => [`${session.id}:${f.cwd}`, `${child.childSessionId}:${f.cwd}`].includes(owner))).toBe(true);
      expect(validations).toEqual([{ cwd: f.cwd }]);
      expect(writes).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath('child-parent-return.png'), animations: 'disabled', caret: 'hide' });
    } finally { await f.close(); }
  });
});

test('child history expands and copies the exact saved tool output without redispatch', async ({ page }) => {
  const f = await subagentServer();
  try {
    await f.trustAndLoad();
    const parentResponse = await f.request('/api/sessions', 'POST', { cwd: f.cwd, title: 'Child output review' });
    expect(parentResponse.status).toBe(201);
    const parent = await parentResponse.json();
    const started = await f.request('/api/subagents/runs', 'POST', {
      parentSessionId: parent.id, profileId: 'general', task: 'child:long', provider: 'mock', background: true,
    });
    expect(started.status).toBe(202);
    const child = await started.json();
    await expect.poll(async () => (await (await f.request(`/api/subagents/runs/${child.id}`)).json()).status).toBe('completed');
    const scope = new URLSearchParams({ expectedCwd: f.cwd, expectedParentId: parent.id });
    const history = await f.request(`/api/sessions/${child.childSessionId}/messages?${scope}`);
    expect(history.status).toBe(200);
    const journal = (await history.json()).messages;
    const result = journal.find((message: { role: string }) => message.role === 'tool');
    const reasoningText = 'Saved child reasoning — notes.md:14';
    expect(journal.at(-1).blocks).toContainEqual(expect.objectContaining({ type: 'reasoning', text: reasoningText }));
    const complete: string = result.blocks.find((block: { type: string }) => block.type === 'tool_result').fullContent;
    expect(complete).toContain('[Structured result]\n{"verified":true}\n\u001b[32mChild output');
    expect(complete.endsWith('CHILD_OUTPUT_END')).toBe(true);
    expect(result.content).not.toContain('CHILD_OUTPUT_END');
    expect(result.metadata.toolProgress).toMatchObject({ status: 'completed', toolCallId: result.toolCallId,
      toolName: 'wait_child', content: 'Child review progress', details: { reviewed: 3 } });
    const frames = f.frames.length;
    expect((await page.request.post(f.base() + '/api/auth/login', { data: { token: f.admin } })).ok()).toBe(true);
    await reserveReadBudget(page.request, f.base());
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: f.base() });
    await page.goto(`${f.base()}/chat/${parent.id}?cwd=${encodeURIComponent(f.cwd)}`);
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await draft.fill('Unsent parent draft');
    await page.locator('.subagent-toggle').click();
    await page.getByRole('button', { name: 'View in panel', exact: true }).click();
    const pane = page.getByRole('complementary', { name: 'Child agent history', exact: true });
    const progress = pane.locator('.generic-tool-progress[data-status="completed"]');
    await expect(progress).toHaveCount(1);
    await expect(progress).toContainText('Child review progress');
    const block = pane.locator('.tool-block');
    await expect(block).toHaveCount(1);
    await expect(block.locator('pre')).not.toContainText('CHILD_OUTPUT_END');
    const expand = block.getByRole('button', { name: 'Show complete output', exact: true });
    await expand.press('Enter');
    await expect(block.locator('pre')).toContainText('CHILD_OUTPUT_END');
    await expect(block.getByRole('link')).toHaveCount(0);
    await expect(block.getByRole('button', { name: /workspace-note/ })).toHaveCount(0);
    const copy = block.getByRole('button', { name: 'Copy', exact: true });
    await copy.press('Enter');
    await expect(block.getByRole('status')).toHaveText('Output copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(complete);
    const [download] = await Promise.all([page.waitForEvent('download'), block.getByRole('button', { name: 'Download', exact: true }).click()]);
    expect(await readFile(await download.path(), 'utf8')).toBe(complete);
    const reasoning = pane.locator('.reasoning-block');
    await expect(reasoning).toHaveCount(1);
    await expect(reasoning.locator('pre')).toBeHidden();
    await reasoning.locator('summary').press('Enter');
    await expect(reasoning.locator('pre')).toHaveText(reasoningText);
    await expect(reasoning.getByRole('link')).toHaveCount(0);
    await reasoning.getByRole('button', { name: 'Copy', exact: true }).press('Enter');
    await expect(reasoning.getByRole('status')).toHaveText('Output copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(reasoningText);
    await expect(pane.getByRole('textbox')).toHaveCount(0);
    await expect(draft).toHaveValue('Unsent parent draft');
    expect(f.frames).toHaveLength(frames);
  } finally { await f.close(); }
});

for (const scene of [
  { locale: 'en', theme: 'light', width: 1280 }, { locale: 'fr', theme: 'dark', width: 1280 },
  { locale: 'en', theme: 'dark', width: 390 }, { locale: 'fr', theme: 'light', width: 390 },
] as const) {
  test.describe(`native child lifecycle ${scene.locale}/${scene.theme}/${scene.width}`, () => {
    test.use({ viewport: { width: scene.width, height: 900 }, hasTouch: scene.width === 390, isMobile: scene.width === 390 });
    test('delegates sync/background, stops, notifies, acknowledges and opens durable linked history', async ({ page }) => {
      test.setTimeout(60_000);
      const f = await subagentServer(), fr = scene.locale === 'fr';
      const json = async (url: string, body?: unknown) => {
        const response = await f.request(url, body === undefined ? 'GET' : 'POST', body);
        expect(response.ok).toBe(true); return response.json();
      };
      try {
        await f.trustAndLoad();
        expect((await page.request.post(f.base() + '/api/auth/login', { data: { token: f.admin } })).status()).toBe(200);
        await reserveReadBudget(page.request, f.base());
        await page.addInitScript(scene => {
          localStorage.setItem('ai-harness-locale', scene.locale);
          localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme: scene.theme, filesOpen: false, sidebarVisible: false, sound: false }));
        }, scene);
        const parent = await json('/api/agent/runs', { cwd: f.cwd, provider: 'mock', input: 'delegate:sync', maxRetries: 0 });
        const id = parent.session.id;
        await page.goto(`${f.base()}/chat/${id}?cwd=${encodeURIComponent(f.cwd)}`);
        await expect(page.locator('.message.assistant').last()).toContainText('CHILD_RESULT_é😀', { timeout: 10_000 });
        const toggle = page.locator('.subagent-toggle');
        await expect(toggle.locator('.subagent-toggle-count')).toHaveText('1');
        await expect(toggle).toHaveClass(/attention/);
        await expect(page.locator('.status-center')).toContainText(fr ? 'est terminé' : 'child agent completed');
        await toggle.click();
        const panel = page.locator('.subagent-panel');
        await expect(panel.locator('.subagent-run.completed')).toHaveCount(1);
        await expect.poll(async () => (await json(`/api/subagents/runs?parentSessionId=${id}`)).every((run: { attention: boolean }) => !run.attention)).toBe(true);
        const sync = (await json(`/api/subagents/runs?parentSessionId=${id}`))[0];
        expect(f.frames.filter(frame => frame.sessionId === sync.childSessionId)).toHaveLength(1);
        await panel.getByRole('button', { name: fr ? 'Ouvrir le détail' : 'Open details', exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/chat/${sync.childSessionId}`));
        await expect(page.locator('.message.assistant').last()).toContainText('CHILD_RESULT_é😀');
        await page.getByRole('button', { name: fr ? 'Revenir à l’agent parent' : 'Back to parent agent' }).click();
        await expect(page).toHaveURL(new RegExp(`/chat/${id}`));
        await json('/api/agent/runs', { sessionId: id, cwd: f.cwd, provider: 'mock', input: 'delegate:background', maxRetries: 0 });
        await expect.poll(async () => (await json(`/api/subagents/runs?parentSessionId=${id}`)).length).toBe(2);
        const held = (await json(`/api/subagents/runs?parentSessionId=${id}`)).find((run: { background: boolean }) => run.background)!;
        await expect.poll(() => f.frames.some(frame => frame.sessionId === held.childSessionId && frame.tools.includes('wait_child'))).toBe(true);
        // The background child's lifetime is independent of its completed parent turn and page reload.
        await expect.poll(async () => (await json(`/api/agent/sessions/${id}/state`)).run.phase).toBe('completed');
        await page.reload();
        await expect(toggle.locator('.subagent-toggle-count')).toHaveText('2');
        await toggle.click();
        await panel.locator('.subagent-run.running').getByRole('button', { name: fr ? 'Arrêter l’agent enfant' : 'Stop child agent', exact: true }).click();
        await expect(panel.locator('.subagent-run.stopped')).toHaveCount(1, { timeout: 10_000 });
        const failed = await json('/api/subagents/runs', { parentSessionId: id, profileId: 'general', provider: 'mock', task: 'child:fail', background: true });
        await expect.poll(async () => (await json(`/api/subagents/runs/${failed.id}`)).status, { timeout: 10_000 }).toBe('failed');
        await expect(panel.locator('.subagent-run.failed')).toHaveCount(1, { timeout: 10_000 });
        await expect(page.locator('.status-center')).toContainText(fr ? 'requiert votre attention' : 'needs attention', { timeout: 10_000 });
        const attention = fr ? 'Attention requise' : 'Needs attention';
        const marker = panel.getByRole('img', { name: attention, exact: true });
        await expect(marker).toHaveCount(2);
        await expect(panel.locator('.subagent-run.failed').getByRole('img', { name: attention, exact: true })).toBeVisible();
        await expect(panel.locator('.subagent-run.stopped').getByRole('img', { name: attention, exact: true })).toBeVisible();
        await expect(toggle).toHaveAccessibleDescription(`${attention}: 2`);
        await test.info().attach('child-attention', { body: await page.screenshot(), contentType: 'image/png' });
        await toggle.click(); await toggle.click();
        await expect.poll(async () => (await json(`/api/subagents/runs?parentSessionId=${id}`)).every((run: { attention: boolean }) => !run.attention)).toBe(true);
        await expect(panel.locator('.subagent-run')).toHaveCount(3);
        const canonical = await json('/api/subagents/runs');
        expect(canonical).toHaveLength(3);
        for (const run of canonical) {
          expect(f.frames.filter(frame => frame.sessionId === run.childSessionId).every(frame => frame.input === run.task)).toBe(true);
        }
        await expect(panel.locator('.subagent-run > p:first-of-type')).toHaveText(['child:fail', 'child:hold', 'child:done']);
        await expect(toggle).not.toHaveClass(/attention/);
        await expect(toggle).not.toHaveAttribute('aria-description');
        await expect(marker).toHaveCount(0);
        const dismiss = page.locator('.status-center .status-notice button');
        const notices = await dismiss.count();
        // The narrow family overlay covers the notice shelf; dismiss from the chat.
        if (scene.width === 390 && notices) await toggle.click();
        for (let index = 0; index < notices; index++) await dismiss.first().click();
        if (scene.width === 390 && notices) await toggle.click();
        await expect(panel.locator('.subagent-run')).toHaveCount(3);
        await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
        await page.evaluate(() => document.fonts.ready);
        expect((await new AxeBuilder({ page }).include('.subagent-panel').analyze()).violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        if (scene.width === 1280) {
          // Rounded corners expose the transcript: reproduce its recorded reference position.
          const history = page.locator('.messages-container');
          const top = scene.locale === 'en' ? 25 : 97;
          // The Agents panel opens on the left. Wheel over exposed history on the right.
          await history.hover({ position: { x: (await history.boundingBox())!.width - 32, y: 2 } });
          await page.mouse.wheel(0, -(await history.evaluate(element => element.scrollHeight)));
          await expect.poll(() => history.evaluate(element => element.scrollTop)).toBe(0);
          await page.mouse.wheel(0, top);
          await expect.poll(() => history.evaluate(element => element.scrollTop)).toBe(top);
        }
        // Keep transient hover paint and fractional outside pixels out of the panel capture.
        await page.mouse.move(scene.width - 1, 899);
        await panel.evaluate(element => {
          const rect = element.getBoundingClientRect();
          element.style.translate = `${Math.ceil(rect.x) - rect.x}px ${Math.ceil(rect.y) - rect.y}px`;
        });
        // At phone width, the rounded corners should compare the panel, not the live transcript behind it.
        const backdrop = scene.width === 390 ? await page.addStyleTag({ content:
          'html { background: var(--surface-panel) } body { visibility: hidden } .subagent-panel { visibility: visible }',
        }) : undefined;
        try {
          await expect(panel).toHaveScreenshot(`children-${scene.locale}-${scene.theme}-${scene.width}.png`);
        } finally {
          await backdrop?.evaluate(style => style.remove()).catch(() => undefined);
        }
        if (scene.locale === 'en' && scene.width === 1280) {
          await page.goto(`${f.base()}/settings?cwd=${encodeURIComponent(f.cwd)}#subagents`);
          const settings = page.locator('#subagents');
          await expect(settings.locator('.subagent-profile-card')).toHaveCount(3);
          await selectSubagentProfile(page, 'General purpose');
          await settings.getByRole('article', { name: 'General purpose', exact: true }).getByRole('button', { name: 'Duplicate', exact: true }).click();
          await selectSubagentProfile(page, 'General purpose copy');
          const copy = settings.getByRole('article', { name: 'General purpose copy', exact: true });
          const editor = copy.locator('.subagent-profile-editor');
          await expect(editor).toBeVisible();
          await editor.getByLabel('Model', { exact: true }).fill('mock-model');
          await editor.getByRole('combobox', { name: 'Thinking', exact: true }).selectOption('low');
          await editor.getByRole('button', { name: 'Save', exact: true }).click();
          await expect(editor).toHaveCount(0);
          await copy.getByRole('button', { name: 'Edit', exact: true }).click();
          await editor.getByLabel('Model', { exact: true }).fill('');
          await editor.getByRole('combobox', { name: 'Thinking', exact: true }).selectOption('');
          await editor.getByRole('button', { name: 'Save', exact: true }).click();
          await expect(editor).toHaveCount(0);
          const saved = await json(`/api/subagents/settings?cwd=${encodeURIComponent(f.cwd)}&scope=project`);
          expect(saved.profiles.find((profile: { name: string }) => profile.name === 'General purpose copy')).toMatchObject({ tools: [], skills: [], extensions: [] });
          const custom = saved.profiles.find((profile: { name: string }) => profile.name === 'General purpose copy');
          expect(custom.model).toBeUndefined(); expect(custom.thinking).toBeUndefined();
          expect((await json('/api/subagents/settings?scope=global')).profiles).toHaveLength(3);
          page.once('dialog', dialog => dialog.accept());
          await copy.getByRole('button', { name: 'Delete', exact: true }).click();
          await expect(settings.locator('.subagent-profile-card')).toHaveCount(3);
          await expect(settings.getByRole('article')).toHaveCount(0);
          await expect(settings.getByRole('status')).toHaveText('The selected profile is unavailable in this view.');
          await selectSubagentProfile(page, 'General purpose');
          await expect(settings.getByRole('article', { name: 'General purpose', exact: true })).toBeVisible();
        }
        // A cold Server keeps journals, not stale process-local run/attention records.
        await page.goto('about:blank'); await f.restart();
        expect((await page.request.post(f.base() + '/api/auth/login', { data: { token: f.admin } })).status()).toBe(200);
        await reserveReadBudget(page.request, f.base());
        await page.goto(`${f.base()}/chat/${sync.childSessionId}?cwd=${encodeURIComponent(f.cwd)}`);
        await expect(page.locator('.message.assistant').last()).toContainText('CHILD_RESULT_é😀');
        await expect(page.getByRole('button', { name: fr ? 'Revenir à l’agent parent' : 'Back to parent agent' })).toBeVisible();
        expect(await json('/api/subagents/runs')).toEqual([]);
      } finally { await page.goto('about:blank').catch(() => undefined); await f.close(); }
    });
  });
}

test('a refused real child-panel asset stays local and preserves the composer', async ({ page }) => {
  const f = await subagentServer();
  try {
    await f.trustAndLoad();
    expect((await page.request.post(f.base() + '/api/auth/login', { data: { token: f.admin } })).status()).toBe(200);
    await reserveReadBudget(page.request, f.base());
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'en'));
    let refused = 0;
    await page.context().route('**/assets/SubagentPanel-*.js', route => { refused++; return route.abort(); });
    const response = await f.request('/api/sessions', 'POST', { cwd: f.cwd, title: 'Panel asset owner' });
    const parent = await response.json(); expect(response.status).toBe(201);
    await page.goto(`${f.base()}/chat/${parent.id}?cwd=${encodeURIComponent(f.cwd)}`);
    await expect(page.locator('.chat-toolbar').getByRole('alert')).toContainText('Child-agent status is unavailable.');
    expect(refused).toBeGreaterThan(0);
    await page.getByPlaceholder(/Type your message/).fill('Keep my unsent delegation question');
    await expect(page.getByPlaceholder(/Type your message/)).toHaveValue('Keep my unsent delegation question');
    expect(await f.request('/api/subagents/runs').then(response => response.json())).toEqual([]);
  } finally { await page.goto('about:blank').catch(() => undefined); await f.close(); }
});
