import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { start, stop } from '../packages/server/dist/index.js';
import { expect, test, reserveReadBudget, type Route } from './fixtures/test-budget';
import { installViewportSignals, signals } from './fixtures/viewport-signals';

for (const scene of [{ locale: 'en', width: 1280 }, { locale: 'fr', width: 390 }] as const) {
  test.describe(`native PTY lifetime ${scene.locale}/${scene.width}`, () => {
    // The pending-file checks must hold the real module request in page.route.
    test.use({ viewport: { width: scene.width, height: 900 }, hasTouch: scene.width === 390, isMobile: scene.width === 390,
      serviceWorkers: 'block' });
    test('owns Unicode paste, reconnect, exit, expired IDs and independent workspace restoration', async ({ page, context }, testInfo) => {
      test.setTimeout(60_000);
      const root = await mkdtemp(path.join(os.tmpdir(), 'aih-web05-browser-'));
      const cwd = path.join(root, 'first'), other = path.join(root, 'second');
      await mkdir(cwd); await mkdir(other);
      await mkdir(path.join(cwd, 'first-picker-ready')); await mkdir(path.join(other, 'second-picker-ready'));
      const names = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR'] as const;
      const previous = names.map(name => process.env[name]);
      process.env.AI_HARNESS_AUTH_TOKEN = 'web05-browser-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'web05-browser-admin';
      process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
      let release = () => {};
      const fr = scene.locale === 'fr';
      try {
        for (const folder of [cwd, other]) await writeFile(path.join(folder, 'AGENTS.md'), 'Explicit fixture trust.');
        await writeFile(path.join(cwd, 'review.txt'), 'Review note\n\nCheck the source\nKeep this line visible\n');
        const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd,
          allowedRoots: [root], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true });
        const base = `http://127.0.0.1:${server.port}`;
        expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'web05-browser-admin' } })).status()).toBe(200);
        await reserveReadBudget(page.request, base);
        for (const folder of [cwd, other]) expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd: folder, confirm: true } })).status()).toBe(200);
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
        await page.addInitScript(locale => {
          localStorage.setItem('ai-harness-locale', locale);
          localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme: locale === 'fr' ? 'light' : 'dark', filesOpen: false, sound: false }));
        }, scene.locale);
        const cursors: number[] = [], inputs: string[] = [], created: string[] = [];
        const dispatches: string[] = [];
        let reviewReads = 0;
        const contentReads: string[] = [];
        page.on('request', request => {
          const url = new URL(request.url());
          if (request.method() === 'GET' && url.pathname === '/api/files/content') {
            const file = url.searchParams.get('path') ?? '';
            contentReads.push(file);
            if (file === 'review.txt') reviewReads++;
          }
          if (request.method() === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(url.pathname)) dispatches.push(url.pathname);
          if (/\/api\/terminals\/[^/]+\/events$/.test(url.pathname)) cursors.push(Number(url.searchParams.get('after')));
          if (/\/api\/terminals\/[^/]+\/input$/.test(url.pathname)) inputs.push((request.postDataJSON() as { data: string }).data);
        });
        page.on('response', async response => {
          if (new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST' && response.status() === 201)
            created.push((await response.json() as { id: string }).id);
        });
        const session = await page.request.post(`${base}/api/sessions`, { data: { cwd, title: 'Terminal and file review' } });
        expect(session.status()).toBe(201);
        const { id: sessionId } = await session.json() as { id: string };
        const message = await page.request.post(`${base}/api/sessions/${sessionId}/messages`, {
          data: { role: 'assistant', content: fr ? '[Ouvrir la ligne de revue](file:review.txt#L4)'
            : '[Open fixture instructions](file:AGENTS.md#L1) · [Open review line](file:review.txt#L4)' },
        });
        expect(message.status()).toBe(201);
        if (fr) await installViewportSignals(page);
        await page.goto(`${base}/chat/${encodeURIComponent(sessionId)}?cwd=${encodeURIComponent(cwd)}`);
        await expect(page.locator('.workspace-button small')).toContainText(cwd);
        const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
        const unsent = fr ? 'Brouillon — garder le terminal actif' : 'Draft — keep the terminal running';
        await draft.fill(unsent);
        const address = page.url();
        const openName = fr ? 'Ouvrir le terminal du workspace' : 'Open workspace terminal';
        // Start directly in the alternate dock so the later Files import is still cold.
        const firstFit = page.waitForResponse(response => /\/api\/terminals\/[^/]+\/resize$/.test(new URL(response.url()).pathname) && response.ok());
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('aih-open-terminal', { detail: { dock: true } })));
        const panel = page.getByRole('region', { name: 'Terminal', exact: true });
        const moveToDock = () => panel.getByRole('button', { name: fr ? 'Déplacer le terminal dans le dock inférieur' : 'Move terminal to lower dock' }).press('Enter');
        await expect(panel.locator('.xterm-rows')).toContainText(/[$#]/);
        await expect.poll(() => created.length).toBe(1); const id = created[0];
        const rows = panel.locator('.xterm-rows');
        const gridText = () => panel.locator('header small').textContent();
        const grid = async () => {
          const response = await page.request.get(`${base}/api/terminals/${id}`);
          expect(response.status()).toBe(200);
          return await response.json() as { cols: number; rows: number; id: string };
        };
        await expect(rows).toHaveCSS('font-size', '13px');
        expect(await (await firstFit).json()).toMatchObject({ id });
        await expect.poll(async () => {
          const { cols, rows } = await grid();
          return (await gridText())?.includes(`${cols}×${rows}`);
        }).toBe(true);
        const original = await grid();
        const witness = await panel.locator('.xterm').elementHandle();
        const streamCount = cursors.length;
        const typography = await context.newPage();
        try {
          await typography.goto(`${base}/settings#appearance`);
          const size = typography.getByRole('slider', { name: fr ? /^Taille du texte de la conversation/ : /^Conversation text size/ });
          await size.press('End');
          await expect(rows).toHaveCSS('font-size', '23px');
          await expect(draft).toHaveCSS('font-size', '24px');
          await expect.poll(async () => (await grid()).cols).toBeLessThan(original.cols);
          const large = await grid();
          expect(large.id).toBe(id);
          expect((await page.request.post(`${base}/api/terminals/${id}/input`, { data: { data: "printf 'TYPE_GRID='; stty size\r" } })).status()).toBe(200);
          await expect(rows).toContainText(`TYPE_GRID=${large.rows} ${large.cols}`);
          const mono = typography.getByRole('textbox', { name: fr ? 'Police à chasse fixe' : 'Monospace font', exact: true });
          await mono.fill('Liberation Mono');
          await mono.press('Enter');
          await typography.getByRole('slider', { name: fr ? /^Graisse de la police à chasse fixe/ : /^Monospace font weight/ }).press('End');
          await expect(rows).toHaveCSS('font-family', /^"Liberation Mono"/);
          await expect(rows.locator('span:not(.xterm-bold)').first()).toHaveCSS('font-weight', '600');
          expect((await page.request.post(`${base}/api/terminals/${id}/input`, { data: { data: "printf '\\033[1mTYPE_BOLD\\033[0m\\n'\r" } })).status()).toBe(200);
          const bold = rows.locator('.xterm-bold').filter({ hasText: 'TYPE_BOLD' });
          await expect(bold).toHaveCSS('font-weight', '700');
          await page.screenshot({ path: testInfo.outputPath('large-live-terminal-font.png'), animations: 'disabled', caret: 'hide' });
          await typography.getByRole('button', { name: fr ? 'Réinitialiser la police à chasse fixe' : 'Reset monospace font', exact: true }).press('Enter');
          await expect(rows).not.toHaveCSS('font-family', /^"Liberation Mono"/);
          await size.press('Home');
          await expect(rows).toHaveCSS('font-size', '11px');
          await expect(draft).toHaveCSS('font-size', fr ? '16px' : '12px');
          await expect.poll(async () => (await grid()).cols).toBeGreaterThan(original.cols);
          await typography.getByRole('button', { name: fr ? 'Réinitialiser la taille du texte de la conversation' : 'Reset conversation text size', exact: true }).press('Enter');
          await expect(rows).toHaveCSS('font-size', '13px');
          await expect.poll(async () => (await grid()).cols).toBe(original.cols);
          await expect(rows).toContainText('TYPE_GRID=');
          expect(await witness?.evaluate(element => element.isConnected)).toBe(true);
          expect(created).toEqual([id]);
          expect(cursors).toHaveLength(streamCount);
          await expect(draft).toHaveValue(unsent);
        } finally { await typography.close(); }
        const resultFile = path.join(cwd, 'paste.json');
        const text = 'é😀漢字'.repeat(3_000);
        const framed = Buffer.from('\x1b[200~' + text + '\x1b[201~');
        const code = `const fs=require("node:fs"),c=require("node:crypto");process.stdin.setRawMode(true);process.stdin.resume();process.stdout.write("\\x1b[?2004hPTY_"+"READY\\r\\n");let all=Buffer.alloc(0);process.stdin.on("data",b=>{if(b.length===1&&b[0]===4)process.exit(7);if(b.toString()==="t"){process.stdout.write("\\r\\nTAIL_"+"OFFLINE\\r\\n");return}if(b.toString()==="m"){process.stdout.write("\\r\\nREADER_"+"MAXIMIZED\\r\\n");return}all=Buffer.concat([all,b]);if(all.length>=${framed.length}){fs.writeFileSync(${JSON.stringify(resultFile)},JSON.stringify({bytes:all.length,sha:c.createHash("sha256").update(all).digest("hex")}));process.stdout.write("\\r\\nPASTE_"+"OK_é😀漢字\\r\\n")}})`;
        expect((await page.request.post(`${base}/api/terminals/${id}/input`, { data: { data: `exec node -e '${code}'\r` } })).status()).toBe(200);
        await expect(panel.locator('.xterm-rows')).toContainText('PTY_READY');
        await page.evaluate(value => navigator.clipboard.writeText(value), text);
        const textarea = panel.locator('.xterm-helper-textarea'); await textarea.focus();
        await textarea.press('Control+Shift+V');
        await expect.poll(async () => JSON.parse(await readFile(resultFile, 'utf8').catch(() => '{}'))).toEqual({ bytes: framed.length, sha: createHash('sha256').update(framed).digest('hex') });
        await expect(panel.locator('.xterm-rows')).toContainText('PASTE_OK_é😀漢字');
        expect(inputs.filter(value => value.includes(text))).toEqual([framed.toString()]);
        const beforeOversize = inputs.length;
        await page.evaluate(value => navigator.clipboard.writeText(value), text + text);
        await textarea.focus(); await textarea.press('Control+Shift+V');
        await expect(panel.getByRole('alert')).toContainText(fr ? 'Saisie trop volumineuse' : 'Input too large');
        expect(inputs).toHaveLength(beforeOversize);
        await context.setOffline(true);
        expect((await page.request.post(`${base}/api/terminals/${id}/input`, { data: { data: 't' } })).status()).toBe(200);
        await context.setOffline(false);
        await expect(panel.locator('.xterm-rows')).toContainText('TAIL_OFFLINE');
        await expect.poll(() => cursors.some(value => value > 0)).toBe(true);
        expect(await panel.locator('.xterm-rows').innerText().then(value => value.split('TAIL_OFFLINE').length - 1)).toBe(1);

        const hide = panel.getByRole('button', { name: fr ? 'Masquer le terminal' : 'Hide terminal', exact: true });
        const explorer = page.getByRole('button', { name: 'Explorateur du workspace', exact: true });
        if (fr) {
          await page.screenshot({ path: testInfo.outputPath('phone-chat-dock.png'), animations: 'disabled', caret: 'hide' });
          for (const control of [draft, page.getByRole('button', { name: 'Envoyer', exact: true })]) {
            const box = (await control.boundingBox())!;
            expect(box.y + box.height).toBeLessThanOrEqual((await panel.boundingBox())!.y);
            await control.click({ trial: true });
          }
          await expect(draft).toHaveValue(unsent);
          await expect(page).toHaveURL(address);
          expect(dispatches).toEqual([]);
          const chat = page.locator('.chat-view');
          const dockTop = (await panel.boundingBox())!.y;
          const original = await panel.locator('.xterm').elementHandle();
          const inputCount = inputs.length;
          await draft.tap();
          await signals(page, { height: 545, offsetTop: 16 });
          await expect(chat).toHaveAttribute('data-mobile-keyboard', 'true');
          expect((await draft.boundingBox())!.y + (await draft.boundingBox())!.height).toBeGreaterThan(dockTop);
          for (const control of [draft, page.getByRole('button', { name: 'Envoyer', exact: true }), page.locator('.attach-button')]) {
            expect(await control.evaluate(element => {
              const box = element.getBoundingClientRect(), viewport = visualViewport!;
              return box.top >= viewport.offsetTop && box.bottom <= viewport.offsetTop + viewport.height
                && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            })).toBe(true);
          }
          await expect(draft).toBeFocused();
          await expect(draft).toHaveValue(unsent);
          await page.screenshot({ path: testInfo.outputPath('phone-chat-dock-reduced.png'), animations: 'disabled', caret: 'hide' });
          expect((await page.request.post(`${base}/api/terminals/${id}/input`, { data: { data: 't' } })).status()).toBe(200);
          const rows = panel.locator('.xterm-rows');
          const markers = async () => (await rows.textContent())!.split('TAIL_OFFLINE').length - 1;
          await expect.poll(markers).toBe(2);
          await signals(page, { height: 900, offsetTop: 0 });
          await expect(chat).toHaveAttribute('data-mobile-keyboard', 'false');
          expect((await panel.boundingBox())!.y).toBe(dockTop);
          expect(await original?.evaluate(element => element.isConnected)).toBe(true);
          await expect.poll(markers).toBe(2);
          const terminal = await page.request.get(`${base}/api/terminals/${id}`);
          expect(terminal.ok()).toBe(true);
          expect(await terminal.json()).toMatchObject({ id, cwd, status: 'running' });
          expect(created).toEqual([id]);
          expect(inputs).toHaveLength(inputCount);
          expect(dispatches).toEqual([]);
          await expect(draft).toBeFocused();
          await expect(draft).toHaveValue(unsent);
          await expect(page).toHaveURL(address);
          await page.screenshot({ path: testInfo.outputPath('phone-chat-dock-keyboard-restored.png'), animations: 'disabled', caret: 'hide' });
          let loadingModule: Route | undefined;
          const panelAsset = /\/assets\/WorkspacePanel-[^/]+\.js$/;
          await page.route(panelAsset, route => { loadingModule = route; });
          await page.evaluate(() => window.addEventListener('aih-open-file', event => {
            document.documentElement.dataset.pendingFileIntent = (event as CustomEvent<string>).detail;
          }, { once: true }));
          await page.getByRole('link', { name: 'Ouvrir la ligne de revue', exact: true }).tap();
          const waiting = page.locator('.workspace-panel-loading');
          await expect(waiting.getByRole('status')).toBeVisible();
          await expect.poll(() => Boolean(loadingModule)).toBe(true);
          await expect(page.locator('html')).toHaveAttribute('data-pending-file-intent', 'review.txt#L4');
          const cancel = waiting.getByRole('button', { name: 'Annuler', exact: true });
          const inputCountBeforeCancel = inputs.length;
          const loaded = page.waitForResponse(response => panelAsset.test(response.url()));
          try {
            await page.screenshot({ path: testInfo.outputPath('phone-pending-files-dock.png'), animations: 'disabled', caret: 'hide' });
            expect((await waiting.boundingBox())!.y + (await waiting.boundingBox())!.height).toBeLessThanOrEqual(dockTop);
            for (const control of [cancel, hide]) {
              expect(await control.evaluate(element => {
                const box = element.getBoundingClientRect();
                return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
              })).toBe(true);
            }
            expect(reviewReads).toBe(0);
            expect(await original?.evaluate(element => element.isConnected)).toBe(true);
            expect(created).toEqual([id]);
            await cancel.tap();
            await expect(waiting).toHaveCount(0);
            await expect(explorer).toHaveAttribute('aria-expanded', 'false');
            await draft.tap();
            await expect(draft).toBeFocused();
          } finally { await loadingModule!.continue(); }
          const moduleResponse = await loaded;
          expect(moduleResponse.ok()).toBe(true);
          expect(await moduleResponse.finished()).toBeNull();
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const files = page.locator('.workspace-panel.panel-open');
          await expect(files).toHaveCount(0);
          await expect(waiting).toHaveCount(0);
          await expect(explorer).toHaveAttribute('aria-expanded', 'false');
          await expect(draft).toBeFocused();
          await expect(draft).toHaveValue(unsent);
          await expect(page).toHaveURL(address);
          await expect.poll(markers).toBe(2);
          expect(await original?.evaluate(element => element.isConnected)).toBe(true);
          expect(inputs).toHaveLength(inputCountBeforeCancel);
          expect(created).toEqual([id]);
          expect(reviewReads).toBe(0);
          expect(dispatches).toEqual([]);
          await page.screenshot({ path: testInfo.outputPath('phone-pending-files-cancelled.png'), animations: 'disabled', caret: 'hide' });
          await explorer.tap();
          await expect(files.getByRole('button', { name: 'review.txt', exact: true })).toBeVisible();
          await expect(files.getByRole('tab', { name: 'review.txt', exact: true })).toHaveCount(0);
          expect(reviewReads).toBe(0);
          await page.screenshot({ path: testInfo.outputPath('phone-files-reopened-without-old-intent.png'), animations: 'disabled', caret: 'hide' });
          expect((await files.boundingBox())!.y + (await files.boundingBox())!.height).toBeLessThanOrEqual((await panel.boundingBox())!.y);
          const dockHeight = (await panel.boundingBox())!.height;
          await panel.locator('.xterm').evaluate(node => node.setAttribute('data-resize-witness', 'same-terminal'));
          await files.getByRole('button', { name: 'review.txt', exact: true }).click();
          await expect(files.getByText('Keep this line visible', { exact: true })).toBeInViewport({ ratio: 1 });
          await expect(files.getByRole('region', { name: 'Explorateur du workspace', exact: true })).toBeHidden();
          await files.getByRole('button', { name: 'Retour aux fichiers', exact: true }).click({ trial: true });
          await hide.click({ trial: true });
          expect((await panel.boundingBox())!.height).toBeLessThan(dockHeight);
          await expect(panel.locator('.xterm[data-resize-witness="same-terminal"]')).toHaveCount(1);
          await expect(panel.locator('.xterm-rows')).toContainText('TAIL_OFFLINE');
          await page.setViewportSize({ width: 844, height: 390 });
          const reader = (await files.boundingBox())!, dock = (await panel.boundingBox())!;
          expect(dock.x + dock.width).toBeLessThanOrEqual(reader.x);
          await expect(files.getByRole('tab', { name: 'review.txt', selected: true })).toBeVisible();
          await expect(files.getByText('Review note', { exact: true })).toBeInViewport({ ratio: 1 });
          const lastLine = files.getByText('Keep this line visible', { exact: true });
          await lastLine.scrollIntoViewIfNeeded();
          await expect(lastLine).toBeInViewport({ ratio: 1 });
          await hide.click({ trial: true });
          await expect(panel.locator('.xterm[data-resize-witness="same-terminal"]')).toHaveCount(1);
          await expect(panel.locator('.xterm-rows')).toContainText('TAIL_OFFLINE');
          await page.setViewportSize({ width: 390, height: 900 });
          expect(reviewReads).toBe(1);
          await expect(files.getByText('Keep this line visible', { exact: true })).toBeInViewport({ ratio: 1 });
          await page.screenshot({ path: testInfo.outputPath('files-and-dock.png'), animations: 'disabled', caret: 'hide' });
          const maximize = files.getByRole('button', { name: 'Agrandir le viewer', exact: true });
          await maximize.press('Enter');
          await expect(files.getByRole('dialog', { name: 'Lecteur de fichiers', exact: true })).toBeFocused();
          await expect(files.getByRole('tab', { name: 'review.txt', selected: true })).toBeVisible();
          await expect(files.getByText('Keep this line visible', { exact: true })).toBeInViewport({ ratio: 1 });
          await page.screenshot({ path: testInfo.outputPath('files-maximized.png'), animations: 'disabled', caret: 'hide' });
          expect((await page.request.post(`${base}/api/terminals/${id}/input`, { data: { data: 'm' } })).status()).toBe(200);
          await page.keyboard.press('Escape');
          await expect(files).not.toHaveClass(/viewer-expanded/);
          await expect(maximize).toBeFocused();
          await expect(files.getByRole('tab', { name: 'review.txt', selected: true })).toBeVisible();
          await expect(panel.locator('.xterm[data-resize-witness="same-terminal"]')).toHaveCount(1);
          await expect(panel.locator('.xterm-rows')).toContainText('READER_MAXIMIZED');
          expect(created).toEqual([id]);
          expect(reviewReads).toBe(1);
          await page.screenshot({ path: testInfo.outputPath('files-restored.png'), animations: 'disabled', caret: 'hide' });
          await files.getByRole('button', { name: 'Retour aux fichiers', exact: true }).tap();
          await expect(files.getByRole('button', { name: 'review.txt', exact: true })).toBeFocused();
          await expect(draft).toHaveValue(unsent);
          await expect(page).toHaveURL(address);
          expect(reviewReads).toBe(1);
          await expect.poll(async () => (await panel.boundingBox())!.height).toBe(dockHeight);
          await expect(panel.locator('.xterm[data-resize-witness="same-terminal"]')).toHaveCount(1);
          await hide.click({ trial: true });
          await expect(panel.locator('.xterm-rows')).toContainText('TAIL_OFFLINE');
          await hide.press('Enter');
          await expect(explorer).toBeFocused();
          await expect(files).toBeVisible();
          await explorer.press('Enter');
          await expect(files).toHaveCount(0);
        } else {
          await page.screenshot({ path: testInfo.outputPath('desktop-draft-dock.png'), animations: 'disabled', caret: 'hide' });
          const dockTop = (await panel.boundingBox())!.y;
          for (const control of [draft, page.getByRole('button', { name: 'Send', exact: true })]) {
            const box = (await control.boundingBox())!;
            expect(box.y + box.height).toBeLessThanOrEqual(dockTop);
            expect(await control.evaluate(element => {
              const box = element.getBoundingClientRect();
              return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            })).toBe(true);
          }
          await draft.click(); await draft.press('End'); await draft.pressSequentially('!');
          await expect(draft).toHaveValue(`${unsent}!`);
          await expect(panel.locator('.xterm-rows')).toContainText('TAIL_OFFLINE');
          expect(created).toEqual([id]);
          await panel.locator('.xterm').evaluate(node => node.setAttribute('data-resize-witness', 'same-terminal'));
          let heldPanel: Route | undefined;
          await page.route(/\/assets\/WorkspacePanel-[^/]+\.js$/, route => { heldPanel = route; }, { times: 1 });
          const observed = page.locator('html');
          await page.evaluate(() => window.addEventListener('aih-open-file', event => {
            document.documentElement.dataset.pendingFileIntent = (event as CustomEvent<string>).detail;
          }));
          await page.getByRole('link', { name: 'Open fixture instructions', exact: true }).click();
          const workspaceFiles = page.getByRole('region', { name: 'Workspace explorer', exact: true });
          await expect(workspaceFiles.getByRole('status')).toHaveText('Loading the file pane…');
          await expect.poll(() => Boolean(heldPanel)).toBe(true);
          await expect(observed).toHaveAttribute('data-pending-file-intent', 'AGENTS.md#L1');
          await page.getByRole('link', { name: 'Open review line', exact: true }).click();
          await expect(observed).toHaveAttribute('data-pending-file-intent', 'review.txt#L4');
          await page.mouse.move(0, 0);
          await page.screenshot({ path: testInfo.outputPath('desktop-pending-files-dock.png'), animations: 'disabled', caret: 'hide' });
          const dockLeft = (await panel.boundingBox())!.x;
          for (const control of [draft, page.getByRole('button', { name: 'Send', exact: true }), workspaceFiles.getByRole('button', { name: 'Cancel', exact: true })]) {
            const box = (await control.boundingBox())!;
            // In the left rail the loading control can be beside, not above, the dock.
            expect(box.y + box.height <= dockTop || box.x + box.width <= dockLeft).toBe(true);
            await control.click({ trial: true });
          }
          expect(reviewReads).toBe(0);
          await draft.focus();
          await page.keyboard.press('Control+Shift+S');
          const pending = page.locator('.app.sidebar-hidden > .workspace-panel-loading');
          await expect(pending.getByRole('status')).toHaveText('Loading the file pane…');
          await expect(draft).toBeFocused();
          await expect(draft).toHaveValue(`${unsent}!`);
          for (const control of [draft, page.getByRole('button', { name: 'Send', exact: true }), pending.getByRole('button', { name: 'Cancel', exact: true })]) {
            expect(await control.evaluate(element => {
              const box = element.getBoundingClientRect();
              const dock = document.querySelector('.terminal-panel')!.getBoundingClientRect();
              return box.bottom <= dock.top && element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            })).toBe(true);
          }
          await expect(panel.locator('.xterm[data-resize-witness="same-terminal"] .xterm-rows')).toContainText('TAIL_OFFLINE');
          expect(contentReads).toEqual([]);
          await page.screenshot({ path: testInfo.outputPath('desktop-pending-files-sidebar-hidden.png'), animations: 'disabled', caret: 'hide' });
          await heldPanel!.continue();
          const reader = page.getByRole('complementary', { name: 'File reader', exact: true });
          const reviewTab = reader.getByRole('tab', { name: 'review.txt', selected: true, exact: true });
          await expect(reviewTab).toBeVisible();
          await expect(reader.getByRole('tab', { name: 'AGENTS.md', exact: true })).toHaveCount(0);
          await expect(reader.locator('#source-line-4')).toHaveClass(/target-line/);
          await expect(reader.getByText('Keep this line visible', { exact: true })).toBeVisible();
          expect(contentReads).toEqual(['review.txt']);
          await page.screenshot({ path: testInfo.outputPath('desktop-loaded-files-sidebar-hidden.png'), animations: 'disabled', caret: 'hide' });
          await reviewTab.focus();
          await page.keyboard.press('Control+Shift+S');
          await expect(page.locator('.app')).not.toHaveClass(/sidebar-hidden/);
          await expect(reviewTab).toBeFocused();
          await expect(reader.locator('#source-line-4')).toHaveClass(/target-line/);
          await expect(reader.getByText('Keep this line visible', { exact: true })).toBeVisible();
          expect(contentReads).toEqual(['review.txt']);
          await page.screenshot({ path: testInfo.outputPath('desktop-files-dock.png'), animations: 'disabled', caret: 'hide' });
          for (const control of [draft, page.getByRole('button', { name: 'Send', exact: true }), reader.getByRole('link', { name: 'Download', exact: true })]) {
            const box = (await control.boundingBox())!;
            expect(box.y + box.height).toBeLessThanOrEqual(dockTop);
            await control.click({ trial: true });
          }
          const maximize = reader.getByRole('button', { name: 'Maximize file viewer', exact: true });
          await maximize.press('Enter');
          const dialog = reader.getByRole('dialog', { name: 'File reader', exact: true });
          await expect(dialog.getByRole('button', { name: 'Restore file viewer', exact: true })).toBeFocused();
          await expect(dialog.getByText('Keep this line visible', { exact: true })).toBeInViewport({ ratio: 1 });
          await page.screenshot({ path: testInfo.outputPath('desktop-files-maximized.png'), animations: 'disabled', caret: 'hide' });
          expect((await page.request.post(`${base}/api/terminals/${id}/input`, { data: { data: 'm' } })).status()).toBe(200);
          const originalRows = panel.locator('.xterm[data-resize-witness="same-terminal"] .xterm-rows');
          await expect(originalRows).toContainText('READER_MAXIMIZED');
          await page.keyboard.press('Escape');
          await expect(dialog).toHaveCount(0);
          await expect(maximize).toBeFocused();
          await expect(reader.getByRole('tab', { name: 'review.txt', selected: true })).toBeVisible();
          await expect(originalRows).toContainText('READER_MAXIMIZED');
          await expect(draft).toHaveValue(`${unsent}!`);
          await expect(page).toHaveURL(address);
          await draft.click({ trial: true });
          expect(reviewReads).toBe(1);
          expect(created).toEqual([id]);
          await page.screenshot({ path: testInfo.outputPath('desktop-files-restored.png'), animations: 'disabled', caret: 'hide' });
          await page.setViewportSize({ width: scene.width, height: 600 });
          await page.mouse.move(0, 0);
          await page.screenshot({ path: testInfo.outputPath('desktop-files-short.png'), animations: 'disabled', caret: 'hide' });
          for (const control of [draft, page.getByRole('button', { name: 'Send', exact: true }), reader.getByRole('link', { name: 'Download', exact: true })]) {
            const box = (await control.boundingBox())!;
            expect(box.y + box.height).toBeLessThanOrEqual((await panel.boundingBox())!.y);
            await control.click({ trial: true });
          }
          await expect(reader.getByText('Keep this line visible', { exact: true })).toBeInViewport({ ratio: 1 });
          await expect(originalRows).toContainText('READER_MAXIMIZED');
          await expect(draft).toHaveValue(`${unsent}!`);
          await expect(page).toHaveURL(address);
          expect(reviewReads).toBe(1);
          await page.setViewportSize({ width: scene.width, height: 900 });
          await hide.press('Enter');
          await expect(reader.getByRole('tab', { name: 'review.txt', selected: true })).toBeVisible();
          expect(reviewReads).toBe(1);
          await expect(page.locator('main').getByRole('button', { name: openName, exact: true })).toBeFocused();
          await reader.getByRole('button', { name: 'Close file review.txt', exact: true }).click();
          await page.keyboard.press('Control+Shift+F');
          await expect(workspaceFiles).toHaveCount(0);
        }
        const launcher = page.locator('main').getByRole('button', { name: openName, exact: true });
        await launcher.click({ trial: true });
        const hidden = await page.request.get(`${base}/api/terminals/${id}`);
        expect(hidden.status()).toBe(200);
        expect(await hidden.json()).toMatchObject({ id, cwd, status: 'running' });
        await expect(draft).toHaveValue(fr ? unsent : `${unsent}!`);
        await expect(page).toHaveURL(address);
        expect(dispatches).toEqual([]);
        await launcher.press('Enter');
        await expect(panel.locator('.xterm-rows')).toContainText('TAIL_OFFLINE');
        await moveToDock();
        expect(created).toEqual([id]);
        await textarea.focus();
        if (fr) {
          await panel.getByRole('button', { name: 'CTRL', exact: true }).tap(); await page.keyboard.type('d');
        } else await textarea.press('Control+d');
        const exitLabel = fr ? 'Code de sortie : 7' : 'exit 7';
        const failedDescription = `${fr ? 'Échec' : 'Failed'} · ${exitLabel}`;
        await expect(panel.locator('header small')).toContainText(exitLabel);
        const firstTerminal = panel.getByRole('button', { name: 'Terminal 1', exact: true });
        await expect(firstTerminal).toHaveAttribute('aria-current', 'true');
        await expect(firstTerminal).toHaveAccessibleDescription(failedDescription);
        await expect(panel.locator('.xterm-rows')).toContainText('[process exited 7]');
        expect((await page.request.get(`${base}/api/terminals/${id}`)).status()).toBe(200);

        let secondId: string;
        if (!fr) {
          let entered!: () => void; const pending = new Promise<void>(resolve => { entered = resolve; });
          const held = new Promise<void>(resolve => { release = resolve; });
          await page.route('**/api/terminals', async route => {
            if (route.request().method() !== 'POST') return route.fallback();
            const response = await route.fetch(); secondId = (await response.json() as { id: string }).id;
            entered(); await held; try { await route.fulfill({ response }); } catch { /* Original view retired. */ }
          });
          await panel.getByRole('button', { name: 'New terminal', exact: true }).click(); await pending;
          // The workspace picker belongs to Files, closed above to check terminal ownership.
          await page.keyboard.press('Control+Shift+F');
          await expect(page.locator('.workspace-button small')).toContainText(cwd);
          // Retire a genuine admitted response while the same React app changes workspace.
          await page.locator('.workspace-button').click();
          const targetPicker = page.locator('.directory-picker');
          await expect(targetPicker.getByRole('button', { name: 'first-picker-ready', exact: true })).toBeVisible();
          await targetPicker.getByLabel('Workspace path', { exact: true }).fill(other);
          await expect(targetPicker.getByLabel('Workspace path', { exact: true })).toHaveValue(other);
          await targetPicker.getByRole('button', { name: 'Use this workspace', exact: true }).click();
          await expect(page.locator('.workspace-button small')).toContainText(other);
          release(); await page.unroute('**/api/terminals');
          await expect(page.locator('.workspace-button small')).toContainText(other);
          await expect(panel).toHaveCount(0);
          await page.getByRole('button', { name: openName, exact: true }).click();
          await moveToDock();
          await expect(panel.locator('header nav > div')).toHaveCount(1);
          const secondList = await page.request.get(`${base}/api/terminals?cwd=${encodeURIComponent(other)}`).then(response => response.json());
          expect(secondList).toHaveLength(1); expect(secondList[0].cwd).toBe(other);
          await page.locator('.workspace-button').click();
          const picker = page.locator('.directory-picker');
          await expect(picker.getByRole('button', { name: 'second-picker-ready', exact: true })).toBeVisible();
          await picker.getByLabel('Workspace path', { exact: true }).fill(cwd);
          await expect(picker.getByLabel('Workspace path', { exact: true })).toHaveValue(cwd);
          await picker.getByRole('button', { name: 'Use this workspace', exact: true }).click();
          await expect(panel.locator('header nav > div')).toHaveCount(2);
          await panel.getByRole('button', { name: 'Terminal 2', exact: true }).click();
          await expect(panel.locator('.xterm-rows')).toContainText(/[$#]/);
        } else {
          const response = page.waitForResponse(response => new URL(response.url()).pathname === '/api/terminals' && response.request().method() === 'POST');
          await panel.getByRole('button', { name: 'Nouveau terminal', exact: true }).click();
          secondId = (await (await response).json() as { id: string }).id;
          await expect(panel.locator('.xterm-rows')).toContainText(/[$#]/);
        }
        const secondTerminal = panel.getByRole('button', { name: 'Terminal 2', exact: true });
        await expect(secondTerminal).toHaveAttribute('aria-current', 'true');
        await expect(secondTerminal).toHaveAccessibleDescription(fr ? 'En cours' : 'Running');
        await expect(firstTerminal).not.toHaveAttribute('aria-current');
        await expect(firstTerminal).toHaveAccessibleDescription(failedDescription);
        const count = created.length;
        expect((await page.request.delete(`${base}/api/terminals/${secondId!}`)).status()).toBe(200);
        await expect(panel.getByRole('alert')).toContainText(fr ? 'Ce terminal n’est plus disponible' : 'This terminal is no longer available');
        expect(created).toHaveLength(count);
        expect((await page.request.get(`${base}/api/terminals/${secondId!}`)).status()).toBe(404);
        // Reload keeps the retained exited ID, but does not silently replace the removed one.
        await page.reload(); await expect(panel.locator('header nav > div')).toHaveCount(1);
        expect(created).toHaveLength(count);
        expect((await page.request.delete(`${base}/api/terminals/${id}`)).status()).toBe(200);
        await page.reload(); await expect(panel.locator('header nav > div')).toHaveCount(0);
        await expect(panel.getByRole('alert')).toContainText(fr ? 'Ce terminal n’est plus disponible' : 'This terminal is no longer available');
        expect(created).toHaveLength(count);
        await panel.locator('.terminal-add').click();
        await expect(panel.locator('header nav > div')).toHaveCount(1);
        await expect.poll(() => created.length).toBe(count + 1);
        const lastId = created.at(-1)!;
        let entered!: () => void;
        const pending = new Promise<void>(resolve => { entered = resolve; });
        const hold = new Promise<void>(resolve => { release = resolve; });
        await page.route(`**/api/terminals/${lastId}`, async route => {
          if (route.request().method() !== 'DELETE') return route.fallback();
          const response = await route.fetch();
          entered(); await hold; await route.fulfill({ response });
        });
        page.once('dialog', dialog => dialog.accept());
        await panel.getByRole('button', { name: fr ? 'Fermer Terminal 1' : 'Close Terminal 1', exact: true }).press('Enter');
        await pending;
        if (!fr) await hide.focus();
        release();
        await expect(panel.locator('header nav > div')).toHaveCount(0);
        await expect(fr ? panel.locator('.terminal-add') : hide).toBeFocused();
        expect((await page.request.get(`${base}/api/terminals/${lastId}`)).status()).toBe(404);
        expect(created).toHaveLength(count + 1);
      } finally {
        release(); await context.setOffline(false); await page.goto('about:blank').catch(() => undefined);
        await stop(); await rm(root, { recursive: true, force: true });
        names.forEach((name, index) => previous[index] === undefined ? delete process.env[name] : process.env[name] = previous[index]);
      }
    });
  });
}
