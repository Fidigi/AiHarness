import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { start, stop } from '../packages/server/dist/index.js';
import { AiProxyServer } from '../packages/server/dist/api/proxy.js';
import { expect, test } from './fixtures/test-budget';
import type { Page } from '@playwright/test';

for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) {
  test(`durable sidebar families and projects, ${mobile ? 'mobile' : 'desktop'} ${theme}`, async ({ page, browser }) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-sidebar-web-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'data');
    await mkdir(cwd); await mkdir(path.join(root, 'second'));
    const names = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR'] as const;
    const previous = names.map(name => process.env[name]);
    process.env.AI_HARNESS_AUTH_TOKEN = 'sidebar-web-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'sidebar-web-admin'; process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
    const peer = await browser.newContext();
    try {
      const proxy = new AiProxyServer({ enableMockProvider: true });
      const provider = proxy.getAgentProvider('mock')!, original = provider.streamChat.bind(provider);
      provider.streamChat = async (...args) => {
        if (!args[0].some(message => message.content === 'Hold sidebar run')) return original(...args);
        const signal = args[4]?.signal;
        await new Promise<void>((_resolve, reject) => {
          if (signal?.aborted) reject(new Error('Stopped sidebar fixture'));
          else signal?.addEventListener('abort', () => reject(new Error('Stopped sidebar fixture')), { once: true });
        });
      };
      const server = await start({ port: 0, host: '127.0.0.1', dataDir, defaultCwd: cwd, allowedRoots: [root], webRoot: path.resolve('packages/web/dist'), proxy });
      const base = `http://127.0.0.1:${server.port}`;
      expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'sidebar-web-user' } })).status()).toBe(200);
      expect((await peer.request.post(`${base}/api/auth/login`, { data: { token: 'sidebar-web-user' } })).status()).toBe(200);
      const create = async (route: string, body: unknown) => {
        const response = await page.request.post(`${base}/api/sessions${route}`, { data: body }); expect(response.status()).toBe(201); return response.json();
      };
      const source = await create('', { cwd, title: 'Root conversation' });
      await create(`/${source.id}/fork`, { title: 'Related fork' });
      const clone = await create(`/${source.id}/clone`, { title: 'Independent clone' });
      const journals = await Promise.all((await readdir(path.join(dataDir, 'sessions'))).filter(file => file.endsWith('.jsonl'))
        .map(async file => [file, await readFile(path.join(dataDir, 'sessions', file), 'utf8')] as const));
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 });
      await page.addInitScript(({ theme, now }) => {
        localStorage.setItem('ai-harness-locale', 'en');
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ theme }));
        Date.now = () => now;
      }, { theme, now: Date.parse(clone.updatedAt) });
      await page.goto(`${base}/chat/${clone.id}?cwd=${encodeURIComponent(cwd)}`);
      const sidebar = page.locator('.sidebar');
      const open = async () => { if (mobile) await page.getByRole('button', { name: 'Toggle navigation', exact: true }).click(); };
      await open();
      await sidebar.getByText('Organise navigation', { exact: true }).click();
      const refresh = sidebar.getByRole('button', { name: 'Refresh organisation', exact: true });
      await expect(sidebar.getByRole('link', { name: /Root conversation/ }).first()).toBeVisible();
      await sidebar.getByLabel('Select families', { exact: true }).check();
      const rootSelector = sidebar.getByLabel('Select family: Root conversation', { exact: true });
      const cloneSelector = sidebar.getByLabel('Select family: Independent clone', { exact: true });
      await cloneSelector.check();
      const summary = sidebar.locator('.sidebar-organisation > summary'); await summary.click();
      const orgWrites: unknown[] = [];
      page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/sessions/ui-state') orgWrites.push(request.postDataJSON()); });
      const organiseFork = async (archivedOnly = false) => {
        const fork = sidebar.getByRole('link', { name: /Related fork/ }).first();
        await fork.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
        if (mobile) await sidebar.getByRole('menuitem', { name: 'More native actions', exact: true }).click();
        const organise = sidebar.getByRole('menuitem', { name: 'Organise this family', exact: true });
        await expect(organise).toBeVisible(); await organise.click();
        await expect(summary).toBeFocused(); await expect(rootSelector).toBeChecked();
        await expect(sidebar.getByLabel('Select family: Related fork', { exact: true })).toBeChecked();
        if (archivedOnly) await expect(cloneSelector).toHaveCount(0);
        else await expect(cloneSelector).not.toBeChecked();
        await expect(sidebar.locator('.sidebar-organisation [aria-live]')).toContainText('Root conversation');
      };
      const direct = async (label: 'Pin' | 'Archive', key: 'p' | 'a') => {
        const row = sidebar.locator('.sidebar-nav li').filter({ hasText: 'Related fork' }).first();
        await row.getByRole('link').focus();
        await row.getByRole('button', { name: 'Conversation actions', exact: true }).press('Enter');
        const action = sidebar.getByRole('menuitem', { name: label, exact: true });
        await expect(action).toHaveAttribute('aria-keyshortcuts', key.toUpperCase());
        if (mobile) await action.click(); else await action.press(key);
      };
      await direct('Pin', 'p');
      await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(2);
      expect(orgWrites.at(-1)).toMatchObject({ change: { kind: 'families', ids: [source.id], pinned: true } });
      await sidebar.getByRole('button', { name: 'Undo organisation', exact: true }).click();
      await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(0);
      await direct('Archive', 'a');
      await expect(sidebar.locator('.sidebar-nav li')).toHaveCount(1);
      expect(orgWrites.at(-1)).toMatchObject({ change: { kind: 'families', ids: [source.id], archived: true } });
      await sidebar.getByRole('button', { name: 'Undo organisation', exact: true }).click();
      await expect(sidebar.locator('.sidebar-nav li')).toHaveCount(3);
      const writesBeforeOrganising = orgWrites.length;
      await organiseFork(); expect(orgWrites).toHaveLength(writesBeforeOrganising);
      const pin = sidebar.getByRole('button', { name: 'Pin', exact: true });
      await expect(pin).toBeEnabled();
      // Native keyboard activation, including on the narrow modal sidebar.
      await pin.focus(); await page.keyboard.press('Enter');
      await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(2);
      await rootSelector.check(); await sidebar.getByRole('button', { name: 'Archive', exact: true }).click();
      await expect(sidebar.locator('.sidebar-nav li')).toHaveCount(1);
      await sidebar.getByRole('button', { name: 'Undo organisation', exact: true }).click();
      await expect(sidebar.locator('.sidebar-nav li')).toHaveCount(3);
      // A separate authenticated browser changes state without touching this tab's memory.
      const canonical = await (await peer.request.get(`${base}/api/sessions/ui-state`)).json();
      expect((await peer.request.post(`${base}/api/sessions/ui-state`, { data: { revision: canonical.revision,
        change: { kind: 'project', cwd, name: 'Shared project' } } })).status()).toBe(200);
      const afterName = await (await peer.request.get(`${base}/api/sessions/ui-state`)).json();
      expect((await peer.request.post(`${base}/api/sessions/ui-state`, { data: { revision: afterName.revision,
        change: { kind: 'project', cwd: path.join(root, 'second'), name: 'Other workspace' } } })).status()).toBe(200);
      await rootSelector.check(); await sidebar.getByRole('button', { name: 'Unpin', exact: true }).click();
      await expect(sidebar.getByRole('alert')).toContainText('Organisation changed');
      await expect(sidebar.locator('.workspace-button')).toContainText('Shared project');
      await refresh.click();
      await rootSelector.check(); await sidebar.getByRole('button', { name: 'Archive', exact: true }).click();
      await expect(sidebar.locator('.sidebar-nav li')).toHaveCount(1);
      await sidebar.getByRole('button',{name:'Archived',exact:true}).click();
      await expect(sidebar.getByLabel('Archived', { exact: true })).toHaveCount(2);
      await organiseFork(true); await sidebar.getByRole('button', { name: 'Unarchive', exact: true }).click();
      await expect(sidebar.getByLabel('Archived', { exact: true })).toHaveCount(0);
      expect(orgWrites.at(-1)).toMatchObject({ change: { kind: 'families', ids: [source.id], archived: false } });
      expect((await (await peer.request.get(`${base}/api/sessions/ui-state`)).json()).families).toEqual([]);
      await sidebar.getByRole('button', { name: 'Undo organisation', exact: true }).click();
      await expect(sidebar.getByLabel('Archived', { exact: true })).toHaveCount(2);
      await sidebar.getByRole('button',{name:'Projects',exact:true}).click();
      await sidebar.locator('.sidebar-projects > summary').click();
      await sidebar.getByRole('button', { name: 'Project display name: Shared project', exact: true }).click();
      await sidebar.getByRole('textbox', { name: 'Project display name', exact: true }).fill('Team workspace');
      await sidebar.getByRole('button', { name: 'Save display name', exact: true }).click();
      await expect(sidebar.locator('.workspace-button')).toContainText('Team workspace');
      await sidebar.getByRole('button', { name: 'Move project down: Team workspace', exact: true }).click();
      await expect(sidebar.locator('.sidebar-projects li').first()).toContainText('Other workspace');
      const groups = sidebar.locator('.library-project-toggle');
      await expect(groups).toHaveText(['Other workspace', 'Team workspace']);
      await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(0);
      await expect(sidebar.locator('.sidebar-nav [aria-current="page"]')).toContainText('Independent clone');
      const second = await peer.newPage();
      await second.goto(`${base}/?cwd=${encodeURIComponent(cwd)}`);
      await expect(second.locator('.workspace-button')).toContainText('Team workspace');
      await expect(second.locator('.library-project-toggle')).toHaveText(['Other workspace', 'Team workspace']);
      expect((await (await peer.request.get(`${base}/api/sessions/ui-state`)).json()).families).toEqual([{ id: source.id, pinned: false, archived: true, archivedAt:expect.any(Number) }]);
      for (const [file, bytes] of journals) expect(await readFile(path.join(dataDir, 'sessions', file), 'utf8')).toBe(bytes);
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      // Leave the reordered button's hover; show the current row in the scrollable library.
      await page.mouse.move(0, 0);
      const current = sidebar.locator('.sidebar-nav [aria-current="page"]'); await current.focus();
      await expect(current).toBeFocused(); await expect(current).toBeInViewport();
      await expect(sidebar).toHaveScreenshot(`sidebar-${mobile ? 'mobile' : 'desktop'}-${theme}.png`, { maxDiffPixelRatio: 0.02,
        mask: [sidebar.locator('.workspace-button small')] });
      // The project menu changes presentation, not workspace or family state.
      const writesBeforeGrouping = orgWrites.length;
      const projectActions = sidebar.getByRole('button', { name: 'Project actions: Team workspace', exact: true });
      const other = groups.filter({ hasText: 'Other workspace' });
      await projectActions.press('Enter');
      await sidebar.getByRole('menuitem', { name: 'Expand all projects', exact: true }).click();
      await expect(other).toHaveAttribute('aria-expanded', 'true');
      await projectActions.press('Enter');
      await sidebar.getByRole('menuitem', { name: 'Collapse other projects', exact: true }).click();
      await expect(other).toHaveAttribute('aria-expanded', 'false');
      await projectActions.press('Enter');
      await sidebar.getByRole('menuitem', { name: 'View archived · 1', exact: true }).click();
      const archive = sidebar.locator('.library-section > summary');
      await expect(archive).toHaveText('Team workspace · 2');
      await expect(archive).toBeFocused();
      expect(orgWrites).toHaveLength(writesBeforeGrouping);
      // Native session anchor navigation preserves archives and closes the mobile modal.
      await sidebar.locator('.sidebar-nav').getByRole('link', { name: /Root conversation/ }).first().click();
      await expect(page).toHaveURL(new RegExp(`/chat/${source.id}`));
      if (mobile) await expect(page.getByRole('button', { name: 'Toggle navigation', exact: true })).toHaveAttribute('aria-expanded', 'false');
      await page.reload(); await open();
      await expect(sidebar.locator('.workspace-button')).toContainText('Team workspace');
      await expect(sidebar.locator('.sidebar-nav').getByRole('link', { name: /Root conversation/ }).first()).toBeVisible();
      if (mobile) { await page.keyboard.press('Escape'); await expect(page.getByRole('button', { name: 'Toggle navigation', exact: true })).toHaveAttribute('aria-expanded', 'false'); }
      if (mobile && theme === 'light') {
        await open();
        await sidebar.getByText('Organise navigation', { exact: true }).click();
        await sidebar.getByLabel('Select families', { exact: true }).check();
        await rootSelector.check(); await pin.click();
        await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(2);
        await rootSelector.check();
        let release!: () => void, committed!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        const saved = new Promise<void>(resolve => { committed = resolve; });
        let first = true;
        await page.route('**/api/sessions/ui-state', async route => {
          if (route.request().method() !== 'POST' || !first) { await route.continue(); return; }
          first = false;
          const response = await route.fetch(); expect(response.status()).toBe(200); committed();
          await held; await route.fulfill({ response }).catch(() => undefined);
        });
        try {
          await sidebar.getByRole('button', { name: 'Unpin', exact: true }).click(); await saved;
          await page.keyboard.press('Escape'); await open();
          await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(0);
          await rootSelector.check(); await expect(pin).toBeEnabled();
          await pin.click(); await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(2);
          release(); await page.unroute('**/api/sessions/ui-state');
          await expect(sidebar.getByRole('alert')).toHaveCount(0);
        } finally { release(); }
      }
      if (!mobile && theme === 'light') {
        await sidebar.getByText('Organise navigation', { exact: true }).click();
        await sidebar.getByLabel('Select families', { exact: true }).check();
        await rootSelector.check(); await pin.click();
        await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(2);
        await rootSelector.check();
        let writes = 0;
        await page.route('**/api/sessions/ui-state', async route => {
          if (route.request().method() !== 'POST') { await route.continue(); return; }
          writes++;
          expect((await route.fetch()).status()).toBe(200); // Server commits; only the reply is lost.
          await route.abort('failed');
        });
        await sidebar.getByRole('button', { name: 'Unpin', exact: true }).click();
        await expect(sidebar.getByRole('alert')).toContainText('Organisation unavailable');
        expect(writes).toBe(1);
        await expect(sidebar.getByLabel('Pinned', { exact: true })).toHaveCount(0);
        await page.unroute('**/api/sessions/ui-state');
        await refresh.click(); await expect(sidebar.getByRole('alert')).toHaveCount(0);
        await page.route('**/api/sessions/ui-state', route => route.fulfill({ status: 503, json: { code: 'sidebar-state-unavailable' } }));
        await refresh.click(); await expect(sidebar.getByRole('alert')).toContainText('Organisation unavailable');
        await sidebar.getByLabel('Select family: Root conversation', { exact: true }).check();
        await expect(pin).toBeDisabled();
        await page.unroute('**/api/sessions/ui-state');
        await refresh.click(); await expect(pin).toBeEnabled();
      }
      if (!mobile && theme === 'dark') {
        // Genuine detached run: an archived, unselected family must reappear without Stop/delete.
        const adminHeaders = { Authorization: 'Bearer sidebar-web-admin' };
        expect((await peer.request.post(`${base}/api/workspaces/trust`, { headers: adminHeaders, data: { cwd, confirm: true } })).status()).toBe(200);
        const started = await peer.request.post(`${base}/api/agent/runs`, { data: { sessionId: source.id, cwd, provider: 'mock', input: 'Hold sidebar run', toolPreset: 'chat-only' } });
        expect(started.status()).toBe(202); const { run } = await started.json();
        await page.goto(`${base}/chat/${clone.id}?cwd=${encodeURIComponent(cwd)}`);
        await expect(sidebar.locator('.sidebar-nav').getByRole('link', { name: /Root conversation/ }).first()).toBeVisible();
        const running = await peer.request.get(`${base}/api/agent/runs/${run.id}`);
        expect(running.status()).toBe(200);
        expect(['completed', 'failed', 'stopped']).not.toContain((await running.json()).phase);
        const liveFlags = await peer.request.get(`${base}/api/sessions/ui-state`).then(response=>response.json());
        const refused = await peer.request.post(`${base}/api/sessions/ui-state`,{data:{revision:liveFlags.revision,change:{kind:'families',ids:[source.id],archived:true}}});
        expect(refused.status()).toBe(409);
        expect(await refused.json()).toMatchObject({code:'sidebar-family-running'});
        expect((await peer.request.post(`${base}/api/agent/runs/${run.id}/stop`)).status()).toBe(202);
      }
    } finally {
      await page.goto('about:blank').catch(() => undefined); await peer.close(); await stop();
      names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
      await rm(root, { recursive: true, force: true });
    }
  });
}

for (const [locale, theme, width, height] of [['en', 'dark', 1440, 900], ['fr', 'light', 390, 844]] as const) {
  test(`stale family Undo preserves the peer archive ${locale}`, async ({ page, browser }, testInfo) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-sidebar-undo-'));
    const cwd = path.join(root, 'work'), dataDir = path.join(root, 'data');
    const peer = await browser.newContext();
    const fr = locale === 'fr';
    const names = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR'] as const;
    const previous = names.map(name => process.env[name]);
    const token = 'sidebar-undo-user';
    process.env.AI_HARNESS_AUTH_TOKEN = token;
    process.env.AI_HARNESS_ADMIN_TOKEN = 'sidebar-undo-admin';
    process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
    try {
      await mkdir(cwd);
      const server = await start({ port: 0, host: '127.0.0.1', defaultCwd: cwd, dataDir, allowedRoots: [root],
        webRoot: path.resolve('packages/web/dist'), proxy: new AiProxyServer({ enableMockProvider: true }) });
      const base = `http://127.0.0.1:${server.port}`, statePath = '/api/sessions/ui-state';
      const other = await peer.newPage();
      for (const tab of [page, other]) {
        expect((await tab.request.post(`${base}/api/auth/login`, { data: { token } })).status()).toBe(200);
        await tab.setViewportSize({ width, height });
        await tab.addInitScript(({ locale, theme }) => {
          localStorage.setItem('ai-harness-locale', locale);
          localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
        }, { locale, theme });
      }
      const create = async (title: string) => {
        const reply = await page.request.post(`${base}/api/sessions`, { data: { cwd, title } });
        expect(reply.status()).toBe(201);
        return (await reply.json()).id as string;
      };
      const keeper = await create('Current review'), first = await create('Family alpha'), second = await create('Family beta');
      const address = `${base}/chat/${keeper}?cwd=${encodeURIComponent(cwd)}`;
      const journal = (id: string) => readFile(path.join(dataDir, 'sessions', `${id}.jsonl`));
      const original = await Promise.all([keeper, first, second].map(journal));
      const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      const open = async (tab: Page) => {
        const sidebar = tab.locator('.sidebar');
        if (fr) await tab.getByRole('button', { name: 'Afficher ou masquer la navigation', exact: true }).click();
        await sidebar.getByText(fr ? 'Organiser la navigation' : 'Organise navigation', { exact: true }).click();
        await sidebar.getByLabel(fr ? 'Sélectionner les familles' : 'Select families', { exact: true }).check();
        return sidebar;
      };
      const posted = (tab: Page) => tab.waitForResponse(reply => new URL(reply.url()).pathname === statePath && reply.request().method() === 'POST');
      const archive = async (tab: Page, sidebar: ReturnType<Page['locator']>, title: string, id: string) => {
        await sidebar.getByLabel(`${fr ? 'Sélectionner la famille' : 'Select family'}: ${title}`, { exact: true }).check();
        const response = posted(tab);
        await sidebar.getByRole('button', { name: fr ? 'Archiver' : 'Archive', exact: true }).press('Enter');
        const reply = await response;
        expect(reply.status(), await reply.text()).toBe(200);
        expect(reply.request().postDataJSON().change).toEqual({ kind: 'families', ids: [id], archived: true });
        return reply.json();
      };
      await page.goto(address);
      await draft.fill('Keep this draft — été');
      const sidebar = await open(page);
      const firstWrite = await archive(page, sidebar, 'Family alpha', first);
      const undo = sidebar.getByRole('button', { name: fr ? 'Annuler l’organisation' : 'Undo organisation', exact: true });
      await expect(undo).toBeEnabled();
      await other.goto(address);
      const secondWrite = await archive(other, await open(other), 'Family beta', second);
      const response = posted(page);
      await undo.press('Enter');
      const rejected = await response;
      expect(rejected.status()).toBe(409);
      expect(await rejected.json()).toMatchObject({ code: 'sidebar-state-conflict' });
      expect(rejected.request().postDataJSON()).toEqual({ revision: firstWrite.state.revision, undoToken: firstWrite.undoToken });
      const alert = sidebar.getByRole('alert');
      await expect(alert).toContainText(fr ? 'L’organisation a changé' : 'Organisation changed');
      await expect(undo).toHaveCount(0);
      await expect(sidebar.locator('.sidebar-nav a.session-main[aria-current="page"]')).toContainText('Current review');
      await expect(sidebar.locator('.sidebar-nav li')).toHaveCount(1);
      await alert.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath('stale-undo.png'), animations: 'disabled', caret: 'hide' });
      const readBack = async () => {
        const reply = await peer.request.get(`${base}${statePath}`);
        expect(reply.status()).toBe(200);
        return reply.json();
      };
      const canonical = await readBack();
      expect(canonical.revision).toBe(secondWrite.state.revision);
      expect(canonical.families).toEqual([{ id: first, pinned: false, archived: true, archivedAt:expect.any(Number) }, { id: second, pinned: false, archived: true, archivedAt:expect.any(Number) }]);

      const refreshed = page.waitForResponse(reply => new URL(reply.url()).pathname === statePath && reply.request().method() === 'GET');
      await sidebar.getByRole('button', { name: fr ? 'Actualiser l’organisation' : 'Refresh organisation', exact: true }).press('Enter');
      const refreshedState = await refreshed;
      expect(refreshedState.status()).toBe(200);
      expect((await refreshedState.json()).revision).toBe(canonical.revision);
      await expect(alert).toHaveCount(0);
      await sidebar.getByRole('button',{name:fr?'Archives':'Archived',exact:true}).click();
      await sidebar.getByLabel(`${fr ? 'Sélectionner la famille' : 'Select family'}: Family alpha`, { exact: true }).check();
      const restore = sidebar.getByRole('button', { name: fr ? 'Désarchiver' : 'Unarchive', exact: true });
      await expect(restore).toBeEnabled();
      const restoreResponse = posted(page);
      await restore.press('Enter');
      const restored = await restoreResponse;
      expect(restored.status(), await restored.text()).toBe(200);
      expect(restored.request().postDataJSON()).toEqual({ revision: canonical.revision, change: { kind: 'families', ids: [first], archived: false } });
      const restoreWrite = await restored.json();
      expect(restoreWrite.undoToken).toEqual(expect.any(String));
      expect(restoreWrite.undoToken).not.toBe(firstWrite.undoToken);
      expect(await readBack()).toEqual(restoreWrite.state);
      expect(restoreWrite.state.families).toEqual([canonical.families[1]]);
      await sidebar.getByRole('button',{name:fr?'Projets':'Projects',exact:true}).click();
      const row = (id: string) => sidebar.locator(`.sidebar-nav a.session-main[href="/chat/${id}?cwd=${encodeURIComponent(cwd)}"]`);
      await expect(row(first)).toBeVisible();
      await expect(row(second)).toHaveCount(0);
      await expect(undo).toBeEnabled();
      await undo.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath('restored-family.png'), animations: 'disabled', caret: 'hide' });

      const undoResponse = posted(page);
      await undo.press('Enter');
      const undone = await undoResponse;
      expect(undone.status(), await undone.text()).toBe(200);
      expect(undone.request().postDataJSON()).toEqual({ revision: restoreWrite.state.revision, undoToken: restoreWrite.undoToken });
      const undoneState = (await undone.json()).state;
      expect(await readBack()).toEqual(undoneState);
      expect(undoneState.families).toEqual(canonical.families);
      await expect(row(first)).toHaveCount(0);
      await expect(row(second)).toHaveCount(0);
      await expect(undo).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath('fresh-undo.png'), animations: 'disabled', caret: 'hide' });
      expect(await Promise.all([keeper, first, second].map(journal))).toEqual(original);

      // Pi Web: Pin is an explicit restore. Re-archive removes the pin; only newer root conversation messages auto-reveal.
      const archives = sidebar.getByRole('button',{name:fr?'Archives':'Archived',exact:true});
      await archives.click();
      await sidebar.getByLabel(`${fr ? 'Sélectionner la famille' : 'Select family'}: Family alpha`,{exact:true}).check();
      const pinResponse = posted(page);
      await sidebar.getByRole('button',{name:fr?'Épingler':'Pin',exact:true}).click();
      expect((await (await pinResponse).json()).state.families).toContainEqual({id:first,pinned:true,archived:false,pinnedAt:expect.any(Number)});
      await expect(row(first)).toHaveCount(0);
      const recent = sidebar.getByRole('button',{name:fr?'Récentes':'Recent',exact:true});
      await recent.click();
      const pins = sidebar.locator('.library-section').filter({hasText:fr?'Conversations épinglées':'Pinned conversations'});
      await expect(pins.locator(`a.session-main[href^="/chat/${first}"]`)).toBeVisible();
      await expect(row(keeper)).toBeVisible();
      await page.screenshot({path:testInfo.outputPath('recent-pinned.png'),animations:'disabled',caret:'hide'});
      const rearchived = await archive(page,sidebar,'Family alpha',first);
      expect(rearchived.state.families.find((item:{id:string})=>item.id===first)).toEqual({id:first,pinned:false,archived:true,archivedAt:expect.any(Number)});
      const fork = await page.request.post(`${base}/api/sessions/${first}/fork`,{data:{title:'Related activity'}});
      expect(fork.status()).toBe(201);
      const {id:related} = await fork.json();
      expect((await page.request.post(`${base}/api/workspaces/trust`,{
        headers:{Authorization:'Bearer sidebar-undo-admin'},data:{cwd,confirm:true},
      })).status()).toBe(200);
      const send = async (sessionId:string,input:string) => {
        const reply = await peer.request.post(`${base}/api/agent/runs`,{data:{sessionId,cwd,provider:'mock',input,toolPreset:'chat-only'}});
        expect(reply.status(),await reply.text()).toBe(202);
        const {run} = await reply.json();
        await expect.poll(async ()=>(await peer.request.get(`${base}/api/agent/runs/${run.id}`).then(response=>response.json())).phase).toBe('completed');
      };
      expect((await peer.request.patch(`${base}/api/sessions/${first}`,{data:{title:'Renamed archive'}})).status()).toBe(200);
      await send(related,'Fork activity does not restore the root');
      expect((await readBack()).families).toEqual(rearchived.state.families);
      await archives.click();
      await expect(row(first)).toBeVisible();
      await page.screenshot({path:testInfo.outputPath('archive.png'),animations:'disabled',caret:'hide'});
      await send(first,'New root message restores this family');
      const afterRoot = await readBack();
      expect(afterRoot.revision).toBe(rearchived.state.revision);
      expect(afterRoot.families.map((item:{id:string})=>item.id)).toEqual([second]);
      await sidebar.getByRole('button',{name:fr?'Rechercher dans les conversations':'Search conversations',exact:true}).click();
      await sidebar.getByRole('button',{name:fr?'Actualiser les conversations':'Refresh conversations',exact:true}).click();
      await expect(row(first)).toHaveCount(0);
      await recent.click();
      await expect(row(first)).toBeVisible();
      await expect(row(second)).toHaveCount(0);
      await expect(pins).toHaveCount(0);
      if (fr) await page.keyboard.press('Escape');
      await expect(draft).toHaveValue('Keep this draft — été');
      await expect(page).toHaveURL(address);
      expect(await journal(keeper)).toEqual(original[0]);
      expect(await journal(second)).toEqual(original[2]);
    } finally {
      await page.goto('about:blank').catch(() => undefined); await peer.close(); await stop();
      names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
      await rm(root, { recursive: true, force: true });
    }
  });
}

test('direct project menu keeps checked batches and Files scoped to the named project', async ({ page }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-project-menu-'));
  const cwd = path.join(root, 'origin'), team = path.join(root, 'team');
  await mkdir(cwd); await mkdir(team);
  const names = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR'] as const;
  const previous = names.map(name => process.env[name]);
  process.env.AI_HARNESS_AUTH_TOKEN = 'sidebar-project-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'sidebar-project-admin';
  process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
  try {
    const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd,
      allowedRoots: [root], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true });
    const base = `http://127.0.0.1:${server.port}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'en'));
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'sidebar-project-admin' } })).status()).toBe(200);
    expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: team, confirm: true } })).ok()).toBe(true);
    const create = async (target: string, title: string) => {
      const response = await page.request.post(`${base}/api/sessions`, { data: { cwd: target, title } });
      expect(response.status()).toBe(201); return response.json();
    };
    const parent = await create(team, 'Team root');
    const fork = await page.request.post(`${base}/api/sessions/${parent.id}/fork`, { data: { title: 'Team branch' } });
    expect(fork.status()).toBe(201); const child = await fork.json();
    const source = await create(cwd, 'Original conversation');
    const address = `${base}/chat/${source.id}?cwd=${encodeURIComponent(cwd)}`;
    await page.goto(address);
    const composer = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await composer.fill('Draft stays in origin');
    const rail = page.locator('.sidebar'), groups = rail.locator('.library-project-toggle');
    const menu = async (name: string) => {
      await rail.getByRole('button', { name: `Project actions: ${name}`, exact: true }).press('Enter');
      const popover = rail.getByRole('menu', { name: `Project actions: ${name}`, exact: true });
      await expect(popover).toBeVisible(); return popover;
    };
    await expect(groups).toHaveCount(2);
    const beforeRename = await groups.allTextContents();
    await (await menu('team')).getByRole('menuitem', { name: 'Rename…', exact: true }).click();
    await rail.getByRole('textbox', { name: 'Project name', exact: true }).fill('Team display');
    await rail.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(groups).toHaveText(beforeRename.map(name => name.trim() === 'team' ? 'Team display' : name));
    const teamFirst = beforeRename[0]!.trim() === 'team';
    await (await menu('Team display')).getByRole('menuitem', { name: `Move ${teamFirst ? 'down' : 'up'}`, exact: true }).click();
    await expect(teamFirst ? groups.last() : groups.first()).toHaveText('Team display');
    await (await menu('Team display')).getByRole('menuitem', { name: 'Pin project', exact: true }).click();
    await expect(groups.first()).toContainText('Team display');
    await expect(groups.first().getByLabel('Pinned', { exact: true })).toBeVisible();
    await (await menu('Team display')).getByRole('menuitem', { name: 'Open in Files', exact: true }).click();
    await expect(rail.locator('.workspace-button')).toContainText('Team display');
    await expect(rail.getByRole('region', { name: 'Workspace explorer', exact: true })).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Files navigation', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.goBack(); await expect(page).toHaveURL(address); await expect(composer).toHaveValue('Draft stays in origin');
    const archive = (await menu('Team display')).getByRole('menuitem', { name: 'Archive all conversations · 1', exact: true });
    // Reopen while the write is still in flight: a pre-commit preview would keep showing zero archives.
    const pending = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    let archiveWrites = 0;
    await page.route('**/api/sessions/ui-state', async route => {
      const request = route.request();
      if (request.method() === 'POST' && request.postDataJSON().change?.kind === 'archive-project') {
        archiveWrites++; pending.resolve(); await release.promise;
      }
      await route.continue();
    });
    try {
      await archive.click(); await pending.promise;
      await menu('Team display');
      await expect(rail.getByRole('button', { name: 'Project actions: Team display' })).toHaveAttribute('aria-expanded', 'true');
    } finally { release.resolve(); }
    const view = rail.getByRole('menu', { name: 'Project actions: Team display' }).getByRole('menuitem', { name: 'View archived · 1', exact: true });
    await expect(view).toBeEnabled();
    await view.click();
    expect(archiveWrites).toBe(1);
    await expect(rail.getByRole('link', { name: /Team root/ })).toBeVisible();
    await expect(rail.getByRole('link', { name: /Team branch/ })).toBeVisible();
    await rail.getByRole('button', { name: 'Undo organisation', exact: true }).click();
    await rail.locator('.sidebar-organisation > summary').click();
    await rail.getByRole('button', { name: 'Projects', exact: true }).click();
    const deletion = (await menu('Team display')).getByRole('menuitem', { name: 'Delete all conversations… · 2', exact: true });
    await deletion.click();
    await expect(rail.getByRole('status').filter({ hasText: 'Delete 2 conversations in “Team display”' })).toBeVisible();
    const cancel = rail.getByRole('menuitem', { name: 'Cancel deletion', exact: true });
    await expect(cancel).toBeFocused(); await page.keyboard.press('Enter');
    await expect(cancel).toBeHidden();
    expect((await page.request.get(`${base}/api/sessions/${parent.id}`)).status()).toBe(200);
    await (await menu('Team display')).getByRole('menuitem', { name: 'Delete all conversations… · 2', exact: true }).click();
    await rail.getByRole('menuitem', { name: 'Delete 2 conversations', exact: true }).click();
    await expect.poll(async () => (await page.request.get(`${base}/api/sessions/${child.id}`)).status()).toBe(404);
    expect((await page.request.get(`${base}/api/sessions/${parent.id}`)).status()).toBe(404);
    expect((await page.request.get(`${base}/api/sessions/${source.id}`)).status()).toBe(200);
    await expect(page).toHaveURL(address); await expect(composer).toHaveValue('Draft stays in origin');
  } finally {
    await stop();
    for (const [index, name] of names.entries()) { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; }
    await rm(root, { force: true, recursive: true });
  }
});

test('visible transcript reads clear an older badge in a second browser, never a newer reply', async ({ page, browser }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-sidebar-read-'));
  const cwd = path.join(root, 'work');
  await mkdir(cwd);
  const names = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR'] as const;
  const previous = names.map(name => process.env[name]);
  process.env.AI_HARNESS_AUTH_TOKEN = 'read-receipt-user';
  process.env.AI_HARNESS_ADMIN_TOKEN = 'read-receipt-admin';
  process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
  const peer = await browser.newContext();
  const failure = 'Synthetic sidebar failure';
  const replies = new Map(['First visible reply', 'Second visible reply', failure].map(input => [input, Promise.withResolvers<void>()]));
  const deliver = Promise.withResolvers<void>();
  try {
    const proxy = new AiProxyServer({ enableMockProvider: true });
    const provider = proxy.getAgentProvider('mock')!, original = provider.streamChat.bind(provider);
    provider.streamChat = async (...args) => {
      const gate = replies.get(args[0].at(-1)?.content ?? '');
      if (gate) await gate.promise;
      if (args[0].at(-1)?.content === failure) throw new Error('Rejected by sidebar fixture');
      return original(...args);
    };
    const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd,
      allowedRoots: [root], webRoot: path.resolve('packages/web/dist'), proxy });
    const base = `http://127.0.0.1:${server.port}`;
    for (const client of [page.request, peer.request]) {
      expect((await client.post(`${base}/api/auth/login`, { data: { token: 'read-receipt-user' } })).status()).toBe(200);
    }
    expect((await page.request.post(`${base}/api/workspaces/trust`, { headers: { Authorization: 'Bearer read-receipt-admin' }, data: { cwd, confirm: true } })).status()).toBe(200);
    const create = async (title: string) => {
      const response = await page.request.post(`${base}/api/sessions`, { data: { cwd, title } });
      expect(response.status()).toBe(201);
      return (await response.json()).id as string;
    };
    const source = await create('Shared transcript');
    const other = await create('Independent view');
    const reader = await peer.newPage();
    for (const tab of [page, reader]) {
      await tab.setViewportSize({ width: 1280, height: 900 });
      await tab.addInitScript(() => localStorage.setItem('ai-harness-locale', 'en'));
    }
    // Control Chromium's visibility input, not the application hook or API.
    await reader.addInitScript(() => Object.defineProperty(document, 'hidden', { configurable: true, value: true }));
    const setHidden = (hidden: boolean) => reader.evaluate(hidden => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    const go = (tab: Page, id: string) => tab.goto(`${base}/chat/${id}?cwd=${encodeURIComponent(cwd)}`);
    const readPath = '/api/sessions/ui-state/read';
    const readResponse = () => reader.waitForResponse(response => new URL(response.url()).pathname === readPath);
    const firstCommitted = Promise.withResolvers<{ sequence: number; messageId: string }>();
    let readPosts = 0;
    reader.on('request', request => { if (new URL(request.url()).pathname === readPath) readPosts++; });
    await reader.route(`**${readPath}`, async route => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      firstCommitted.resolve(await response.json());
      await deliver.promise;
      await route.fulfill({ response }).catch(() => undefined);
    }, { times: 1 });
    await go(page, other);
    await go(reader, source);
    const log = reader.getByRole('log', { name: 'Conversation messages', exact: true });
    await expect(log).toBeVisible();
    const row = page.locator('.sidebar-nav li').filter({ hasText: 'Shared transcript' });
    const unread = row.getByLabel('Unread activity', { exact: true });
    const meta = row.locator('.session-meta');
    const receipt = async () => (await (await page.request.get(`${base}/api/sessions/ui-state`)).json()).reads?.find((read: { sessionId: string }) => read.sessionId === source);
    const syncOtherBrowser = async () => {
      const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/sessions/ui-state');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await refreshed).status()).toBe(200);
    };
    const finish = async (input: string) => {
      const started = await page.request.post(`${base}/api/agent/runs`, { data: { sessionId: source, cwd, provider: 'mock', input, toolPreset: 'chat-only' } });
      expect(started.status()).toBe(202);
      await expect(meta.getByLabel('Agent running', { exact: true })).toBeVisible();
      await expect(meta.locator('small')).toHaveClass('visually-hidden');
      replies.get(input)!.resolve();
      await expect(unread).toBeVisible();
      await expect(meta.getByLabel('Unread activity', { exact: true })).toBeVisible();
      await expect(log.locator('.message.assistant')).toHaveCount(input.startsWith('First') ? 1 : 2);
    };

    await finish('First visible reply');
    expect(await receipt()).toBeUndefined();
    expect(readPosts).toBe(0);
    await setHidden(false);
    const first = await firstCommitted.promise;
    await syncOtherBrowser();
    await expect(unread).toHaveCount(0);

    await setHidden(true);
    await finish('Second visible reply');
    deliver.resolve(); // A late response for the older read must not clear the new mark.
    await syncOtherBrowser();
    await expect(unread).toBeVisible();
    expect(await receipt()).toMatchObject(first);
    expect(readPosts).toBe(1);
    const secondRead = readResponse();
    await setHidden(false);
    const response = await secondRead;
    expect(response.status()).toBe(200);
    const second = await response.json();
    expect(second.messageId).not.toBe(first.messageId);
    expect(second.sequence).toBeGreaterThan(first.sequence);
    await syncOtherBrowser();
    await expect(unread).toHaveCount(0);
    await expect(meta.locator('small')).not.toHaveClass('visually-hidden');
    const failed = await page.request.post(`${base}/api/agent/runs`, { data: {
      sessionId: source, cwd, provider: 'mock', input: failure, toolPreset: 'chat-only',
    } });
    expect(failed.status()).toBe(202);
    const { run } = await failed.json();
    // Observe admission before releasing the provider, then separate retries from badge propagation.
    await expect(meta.getByLabel('Agent running', { exact: true })).toBeVisible();
    replies.get(failure)!.resolve();
    await expect.poll(async () => (await (await page.request.get(`${base}/api/agent/runs/${run.id}`)).json()).phase).toBe('failed');
    await expect(meta.getByLabel('Needs attention', { exact: true })).toBeVisible();
    await expect(meta.getByLabel('Agent running', { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/chat/${other}`));
  } finally {
    deliver.resolve();
    for (const gate of replies.values()) gate.resolve();
    await page.goto('about:blank').catch(() => undefined); await peer.close(); await stop();
    names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
    await rm(root, { recursive: true, force: true });
  }
});
