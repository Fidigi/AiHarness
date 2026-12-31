import AxeBuilder from '@axe-core/playwright';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, rename, rm, stat, truncate, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { start, stop } from '../packages/server/dist/index.js';
import { docxDocument, pdfDocument, richDocxDocument } from '../tests/fixtures/web04-documents';
import { expect, test, reserveReadBudget } from './fixtures/test-budget';

const exec = promisify(execFile);
for (const scenario of [
  { locale: 'en', theme: 'light', width: 1280 }, { locale: 'en', theme: 'dark', width: 390 },
  { locale: 'fr', theme: 'light', width: 390 }, { locale: 'fr', theme: 'dark', width: 1280 },
] as const) test(`native file previews ${scenario.locale}/${scenario.theme}/${scenario.width}`, async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const { locale, theme, width } = scenario;
  const copy = locale === 'fr' ? { explorer: 'Explorateur du workspace', preview: 'Aperçu', download: 'Télécharger', next: 'Page suivante', pageText: 'Texte de la page', failed: 'Aperçu indisponible', changes: 'Modifications' }
    : { explorer: 'Workspace explorer', preview: 'Preview', download: 'Download', next: 'Next page', pageText: 'Page text', failed: 'Preview unavailable', changes: 'Changes' };
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-web04-live-'));
  const cwd = path.join(root, 'project'); await mkdir(cwd);
  const names = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR'] as const;
  const previous = names.map(name => process.env[name]);
  process.env.AI_HARNESS_AUTH_TOKEN = 'web04-live-user'; process.env.AI_HARNESS_ADMIN_TOKEN = 'web04-live-admin';
  process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
  try {
    await writeFile(path.join(cwd, 'AGENTS.md'), 'Explicit project trust required.');
    const csv = 'name,value\r\n"a,b","line one\nline two"\r\nformula,=1+1\r\nliteral,<script>not executable</script>\r\n';
    await writeFile(path.join(cwd, 'data.csv'), csv);
    await writeFile(path.join(cwd, 'data.tsv'), 'name\tvalue\nTSV\t=SUM(1,2)\n');
    await writeFile(path.join(cwd, 'report.docx'), docxDocument());
    // Keep the PDF pager test scrollable even when the phone reader uses the full height.
    await writeFile(path.join(cwd, 'report.pdf'), pdfDocument(2, width === 390 ? 720 : 200));
    await writeFile(path.join(cwd, 'bad.docx'), 'PRIVATE-DOCX-PARSER-DETAIL');
    const unicodeHtml = '<script>window.fileEncodingExecuted=true</script>';
    const unicodeText = `Journal Windows 😀\n${unicodeHtml}\n`
      + '<h2 id="borrowed" style="color:red" onclick="window.fileEncodingExecuted=true">Document &amp; notes</h2>'
      + '<p>Open <a href="https://external.invalid/html-link">literal link label</a></p>'
      + '<ol><li>First<li>Second</ol><table><thead><tr><th>Count</th></tr></thead><tbody><tr><td>42</td></tr></tbody></table>'
      + '<img src="https://external.invalid/html-image"><iframe src="https://external.invalid/html-frame"></iframe>'
      + '<style>@import url(https://external.invalid/html-style);</style>'
      + '<form action="https://external.invalid/html-form"><input><button>Send</button></form>';
    const unicodeBytes = Buffer.from(`\uFEFF${unicodeText}`, 'utf16le').swap16();
    const deepHtml = '<div>'.repeat(16) + 'deep literal' + '</div>'.repeat(16);
    if (locale === 'en' && width === 1280) {
      await writeFile(path.join(cwd, 'field-notes.docx'), richDocxDocument());
      await writeFile(path.join(cwd, 'windows.html'), unicodeBytes);
      await writeFile(path.join(cwd, 'deep-page.htm'), deepHtml);
      await writeFile(path.join(cwd, 'broken-encoding.txt'), Buffer.concat([Buffer.from('damaged text '), Buffer.from([0xe2, 0x82])]));
      const large = Buffer.alloc(2 * 1024 * 1024, 'log\n');
      large.write('First large page\n');
      large.write('Second large page\n', 256 * 1024);
      large.write('Third large page\n', 512 * 1024);
      await writeFile(path.join(cwd, 'large-source.ts'), Buffer.concat([large, Buffer.from('End of large source.\n')]));
      await writeFile(path.join(cwd, 'highlight.yaml'), 'message: "a string"\n# note');
      await writeFile(path.join(cwd, 'highlight.cpp'), '/* first line\nsecond line */\nint value = 42;');
      await writeFile(path.join(cwd, 'fallback.cpp'), '/* unformatted comment */\nint no_worker = 42;');
    }
    await writeFile(path.join(cwd, 'tracked.txt'), 'before\n');
    await exec('git', ['init', '-q', cwd]);
    await exec('git', ['-C', cwd, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'add', '.']);
    await exec('git', ['-C', cwd, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture']);
    await writeFile(path.join(cwd, 'tracked.txt'), 'before\nafter\n');
    const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd,
      allowedRoots: [root], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true });
    const base = `http://127.0.0.1:${server.port}`;
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'web04-live-admin' } })).status()).toBe(200);
    await reserveReadBudget(page.request, base);
    const selector = new URLSearchParams({ cwd, path: 'report.docx' });
    expect((await page.request.get(`${base}/api/files/preview?${selector}`)).status()).toBe(409);
    expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200);
    const session = await page.request.post(`${base}/api/sessions`, { data: { cwd, title: 'File previews' } }).then(response => response.json());
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme, filesOpen: true, sound: false }));
    }, { locale, theme });
    const external: string[] = [];
    const workerAsset = /\/assets\/source-highlight\.worker-[\w-]+\.js$/u;
    const sourceWorkers: string[] = [];
    page.on('request', request => {
      if (request.url().startsWith('https://external.invalid/')) external.push(request.url());
      if (workerAsset.test(new URL(request.url()).pathname)) sourceWorkers.push(request.url());
    });
    await page.goto(`${base}/chat/${session.id}?cwd=${encodeURIComponent(cwd)}`);
    const draft = page.getByRole('textbox', { name: locale === 'fr' ? 'Zone de rédaction' : 'Message composer', exact: true });
    await expect(draft).toBeVisible();
    const inspectCatalogue = locale === 'en' ? width === 1280 : width === 390;
    const explorer = page.getByRole('region', { name: copy.explorer });
    const panel = page.getByRole('complementary', { name: locale === 'fr' ? 'Lecteur de fichiers' : 'File reader' });
    if (!await explorer.isVisible()) await page.keyboard.press('Control+Shift+F');
    await expect(explorer.locator('.file-name').filter({ hasText: 'data.csv' })).toBeVisible();
    const open = async (name: string) => {
      await explorer.locator('.file-name').filter({ hasText: name }).click();
      await expect(panel.locator('.file-viewer > header')).toContainText(name);
      await panel.locator('.file-viewer nav').getByRole('button', { name: copy.preview, exact: true }).click();
    };
    await open('data.csv');
    await expect(panel.getByRole('cell', { name: 'a,b', exact: true })).toBeVisible();
    await expect(panel.getByRole('cell', { name: '=1+1', exact: true })).toBeVisible();
    await expect(panel.locator('table')).toContainText('line one\nline two');
    await expect(panel.locator('table script')).toHaveCount(0);
    await open('data.tsv'); await expect(panel.getByRole('cell', { name: '=SUM(1,2)', exact: true })).toBeVisible();
    await open('report.docx'); await expect(panel.locator('.docx-preview pre')).toHaveText('Read-only DOCX <script>literal</script>');
    await expect(panel.locator('.docx-preview script, .docx-preview a, .docx-preview iframe')).toHaveCount(0);
    await open('report.pdf');
    await expect(panel.locator('.pdf-preview canvas')).toBeVisible();
    const pageText = panel.locator('.pdf-preview summary').filter({ hasText: copy.pageText });
    const nextPage = panel.getByRole('button', { name: copy.next, exact: true });
    const previousPage = panel.getByRole('button', { name: locale === 'fr' ? 'Page précédente' : 'Previous page', exact: true });
    const touch = width === 390 ? await page.context().newCDPSession(page) : undefined;
    await touch?.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    try {
      await pageText.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.screenshot({ path: testInfo.outputPath('pdf-page-text.png'), animations: 'disabled', caret: 'hide' });
      if (touch) {
        expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
        const box = (await pageText.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        await pageText.click({ trial: true, position: { x: 8, y: box.height - 2 } });
      }
      await pageText.press('Enter');
      await expect(pageText).toBeFocused();
      const pageContent = panel.locator('.pdf-preview pre');
      await expect(pageContent).toContainText('Read-only PDF page 1');
      if (touch) {
        await page.setViewportSize({ width, height: 640 });
        await pageContent.scrollIntoViewIfNeeded();
        const reader = panel.locator('.viewer-content');
        const controls = panel.locator('.pdf-controls');
        expect(await reader.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
        await page.screenshot({ path: testInfo.outputPath('pdf-pager-scrolled.png'), animations: 'disabled', caret: 'hide' });
        expect(await controls.evaluate(element => {
          const frame = element.closest('.viewer-content')!.getBoundingClientRect();
          const text = element.parentElement!.querySelector('pre')!.getBoundingClientRect();
          const pager = element.getBoundingClientRect();
          return { text: text.top >= pager.bottom && text.bottom <= frame.bottom + 1,
            buttons: [...element.querySelectorAll('button')].map(button => {
              const box = button.getBoundingClientRect();
              return box.top >= frame.top - 1 && box.bottom <= frame.bottom
                && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            }) };
        })).toEqual({ text: true, buttons: [true, true] });
        await page.setViewportSize({ width: 320, height: 640 });
        await pageContent.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('pdf-pager-320.png'), animations: 'disabled', caret: 'hide' });
        await expect(pageText).toBeFocused();
        await expect(pageText).toHaveCSS('outline-style', 'solid');
        const { outlineBottom, textTop } = await pageText.evaluate(summary => {
          const style = getComputedStyle(summary);
          return {
            outlineBottom: summary.getBoundingClientRect().bottom + parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth),
            textTop: summary.parentElement!.querySelector('pre')!.getBoundingClientRect().top,
          };
        });
        expect(outlineBottom).toBeLessThanOrEqual(textTop);
        expect(await controls.evaluate(element => {
          const pager = element.getBoundingClientRect();
          const children = [...element.children].map(child => child.getBoundingClientRect());
          const text = element.parentElement!.querySelector('pre')!.getBoundingClientRect();
          const frame = element.closest('.viewer-content')!.getBoundingClientRect();
          return {
            singleRow: children.every(box => Math.abs(box.top + box.height / 2 - (pager.top + pager.height / 2)) < 1),
            widthFits: children.every(box => box.left >= pager.left && box.right <= pager.right),
            targets: [children[0]!, children[2]!].every(box => Math.min(box.width, box.height) >= 44),
            textVisible: text.top >= pager.bottom && text.bottom <= frame.bottom + 1,
          };
        })).toEqual({ singleRow: true, widthFits: true, targets: true, textVisible: true });
        await expect(explorer).toBeHidden();
        const address = page.url();
        const notice = page.locator('.pwa-status');
        await expect(notice).toHaveCount(0);
        const fileRequests: string[] = [];
        page.on('request', request => {
          const pathname = new URL(request.url()).pathname;
          if (pathname === '/api/files/preview' || (pathname.startsWith('/api/files/') && request.method() !== 'GET')) fileRequests.push(pathname);
        });
        await page.context().setOffline(true);
        try {
          await expect(notice).toContainText(locale === 'fr' ? 'Hors ligne' : 'Offline');
          for (const phoneWidth of [390, 320]) {
            await page.setViewportSize({ width: phoneWidth, height: 640 });
            await pageContent.scrollIntoViewIfNeeded();
            await expect(pageText).toBeFocused();
            await expect(pageContent).toHaveText('Read-only PDF page 1');
            expect(await reader.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
            await page.screenshot({ path: testInfo.outputPath(`pdf-pager-offline-${phoneWidth}.png`), animations: 'disabled', caret: 'hide' });
            expect(await controls.evaluate(element => {
              const frame = element.closest('.viewer-content')!.getBoundingClientRect();
              const text = element.parentElement!.querySelector('pre')!.getBoundingClientRect();
              const pager = element.getBoundingClientRect();
              const status = document.querySelector('.pwa-status')!.getBoundingClientRect();
              return {
                text: text.top >= pager.bottom && text.bottom <= frame.bottom + 1,
                noticeBelowReader: frame.bottom <= status.top,
                buttons: [...element.querySelectorAll('button')].map(button => {
                  const box = button.getBoundingClientRect();
                  return Math.min(box.width, box.height) >= 44 && box.top >= frame.top - 1 && box.bottom <= frame.bottom
                    && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
                }),
              };
            })).toEqual({ text: true, noticeBelowReader: true, buttons: [true, true] });
          }
          const box = (await nextPage.boundingBox())!;
          await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
          await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await expect(pageContent).toHaveText('Read-only PDF page 2');
          await expect(nextPage).toBeDisabled();
          await previousPage.press('Enter');
          await expect(pageContent).toHaveText('Read-only PDF page 1');
          await expect(previousPage).toBeFocused();
          await expect(previousPage).toBeDisabled();
          await expect(panel.getByRole('tab', { name: 'report.pdf', selected: true, exact: true })).toBeVisible();
          await expect(page).toHaveURL(address);
          expect(fileRequests).toEqual([]);
        } finally { await page.context().setOffline(false); }
        await expect(notice).toHaveCount(0);
        await panel.getByRole('button', { name: locale === 'fr' ? 'Retour aux fichiers' : 'Back to files', exact: true }).press('Enter');
        const explorerHeader = explorer.locator('header');
        await expect(explorerHeader).toBeVisible();
        for (const phoneWidth of [320, 390]) {
          await page.setViewportSize({ width: phoneWidth, height: 640 });
          expect(await explorerHeader.evaluate((element, singleRow) => {
            const frame = element.getBoundingClientRect();
            const buttons = [...element.querySelectorAll('button')];
            const top = buttons[0]!.getBoundingClientRect().top;
            return buttons.map(button => {
              const box = button.getBoundingClientRect();
              const row = singleRow ? top : button.parentElement!.firstElementChild!.getBoundingClientRect().top;
              return Math.abs(box.top - row) < 1 && box.left >= frame.left && box.right <= frame.right
                && Math.min(box.width, box.height) >= 44
                && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            });
          }, phoneWidth === 390)).toEqual([true, true, true, true, true, true]);
        }
      }
    } finally {
      await touch?.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      if (touch) await page.setViewportSize({ width, height: 900 });
      await touch?.detach();
    }
    await nextPage.press('Enter');
    await expect(panel.locator('.pdf-preview pre')).toContainText('Read-only PDF page 2');
    await page.mouse.move(0, 0);
    await page.screenshot({ path: testInfo.outputPath('pdf-page-navigation.png'), animations: 'disabled', caret: 'hide' });
    const pageDetails = panel.locator('.pdf-preview details');
    await expect(pageDetails).toHaveJSProperty('open', true);
    await expect(pageDetails.locator('pre')).toBeVisible();
    await expect(nextPage).toBeFocused();
    await expect(nextPage).toBeDisabled();
    await page.keyboard.press('Enter');
    await expect(panel.locator('.pdf-preview canvas')).toHaveAccessibleName('Page 2');
    await pageText.press('Enter');
    await expect(pageDetails).toHaveJSProperty('open', false);
    await previousPage.press('Enter');
    await expect(panel.locator('.pdf-preview pre')).toContainText('Read-only PDF page 1');
    await expect(pageDetails).toHaveJSProperty('open', false);
    await expect(previousPage).toBeFocused();
    await expect(previousPage).toBeDisabled();
    await page.keyboard.press('Enter');
    await expect(panel.locator('.pdf-preview canvas')).toHaveAccessibleName('Page 1');
    expect(await page.evaluate(() => 'web04Executed' in globalThis)).toBe(false); expect(external).toEqual([]);
    await open('bad.docx'); await expect(panel.getByRole('alert')).toContainText(copy.failed);
    await expect(panel.getByRole('tab', { name: 'bad.docx', selected: true, exact: true })).toBeInViewport({ ratio: 1 });
    await expect(panel).not.toContainText('PRIVATE-DOCX-PARSER-DETAIL');
    // Inactive tabs cache no document bytes: returning requires a fresh native read.
    const fresh = csv + 'fresh,canonical read\r\n'; await writeFile(path.join(cwd, 'data.csv'), fresh);
    await panel.getByRole('tab', { name: 'data.csv', exact: true }).click();
    await expect(panel.getByRole('cell', { name: 'canonical read', exact: true })).toBeVisible();
    await expect(panel.getByRole('tab')).toHaveCount(5);
    expect((await new AxeBuilder({ page }).include('.workspace-panel').include('.workspace-explorer').analyze()).violations).toEqual([]);
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await expect(panel).toHaveScreenshot(`file-previews-${locale}-${theme}-${width}.png`);
    const download = page.waitForEvent('download');
    await panel.getByRole('link', { name: copy.download, exact: true }).click();
    expect(await readFile((await (await download).path())!, 'utf8')).toBe(fresh);
    // Real collision refusal must not overwrite; rename is a distinct explicit action.
    const upload = explorer.locator('input[type=file]');
    const uploadButton = explorer.getByRole('button', { name: locale === 'fr' ? 'Importer des fichiers' : 'Upload files', exact: true });
    await uploadButton.click();
    await expect(explorer.locator('.upload-options')).toContainText(cwd);
    await expect(explorer.locator('.upload-options select')).toHaveValue('reject');
    const rejected = page.waitForResponse(response => new URL(response.url()).pathname === '/api/files/upload');
    await upload.setInputFiles({ name: 'data.csv', mimeType: 'text/csv', buffer: Buffer.from('new,value\n') });
    expect((await rejected).status()).toBe(409); expect(await readFile(path.join(cwd, 'data.csv'), 'utf8')).toBe(fresh);
    await expect(upload).toBeEnabled();
    await uploadButton.click();
    await explorer.locator('.upload-options select').selectOption('rename');
    const renamed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/files/upload');
    await upload.setInputFiles({ name: 'data.csv', mimeType: 'text/csv', buffer: Buffer.from('new,value\n') });
    expect((await renamed).status()).toBe(201);
    expect(await readFile(path.join(cwd, 'data (1).csv'), 'utf8')).toBe('new,value\n');
    await explorer.getByRole('button', { name: new RegExp(`^${copy.changes}`) }).click();
    await explorer.locator('.change-row > button:first-child').filter({ hasText: 'tracked.txt' }).click();
    await expect(panel.locator('.diff-view .added')).toContainText('+after');

    if (locale === 'en' && width === 1280) {
      await explorer.getByRole('button', { name: 'Files', exact: true }).click();
      expect(sourceWorkers).toEqual([]);
      let refusedWorker = false;
      await page.context().route(workerAsset, async route => { refusedWorker = true; await route.abort(); });
      try {
        await explorer.getByRole('button', { name: 'fallback.cpp', exact: true }).click();
        await expect.poll(() => refusedWorker).toBe(true);
        await expect(panel.locator('#source-line-1 code')).toHaveText('/* unformatted comment */');
        await expect(panel.locator('#source-line-2 code')).toHaveText('int no_worker = 42;');
        await expect(panel.locator('.source-view .syntax-comment')).toHaveCount(0);
        await panel.getByRole('button', { name: 'Close file fallback.cpp', exact: true }).click();
      } finally { await page.context().unroute(workerAsset); }
      await open('windows.html');
      const html = panel.locator('.html-preview');
      await expect(html).toContainText('Journal Windows 😀');
      const heading = html.getByRole('heading', { level: 2, name: 'Document & notes' });
      await expect(heading).toBeVisible();
      expect(await heading.getAttribute('id')).toBeNull();
      expect(await heading.getAttribute('style')).toBeNull();
      expect(await heading.getAttribute('onclick')).toBeNull();
      await expect(html.locator('ol > li')).toHaveText(['First', 'Second']);
      await expect(html.getByRole('columnheader')).toHaveText('Count');
      await expect(html.getByRole('cell')).toHaveText('42');
      await expect(html).toContainText('literal link label');
      await expect(html.locator('a, img, iframe, script, style, form, input, button, [src], [href]')).toHaveCount(0);
      await expect(html).not.toContainText('fileEncodingExecuted');
      await heading.click();
      expect(await page.evaluate(() => 'fileEncodingExecuted' in globalThis)).toBe(false);
      expect(external).toEqual([]);
      await panel.getByRole('button', { name: 'Source', exact: true }).click();
      await expect(panel.locator('#source-line-1 code')).toHaveText('Journal Windows 😀');
      await expect(panel.locator('#source-line-2 .syntax-keyword').first()).toBeVisible();
      expect(sourceWorkers.length).toBeGreaterThan(0);
      await expect(panel.locator('.source-view script')).toHaveCount(0);
      const delayedPreview = (url: URL) => url.pathname === '/api/files/preview' && url.searchParams.get('path') === 'windows.html';
      const previewArrived = Promise.withResolvers<void>(), releasePreview = Promise.withResolvers<void>(), previewSettled = Promise.withResolvers<void>();
      await page.route(delayedPreview, async route => {
        const response = await route.fetch();
        previewArrived.resolve();
        await releasePreview.promise;
        try { await route.fulfill({ response }); } catch { /* Source retired this request. */ }
        finally { previewSettled.resolve(); }
      }, { times: 1 });
      try {
        await panel.getByRole('button', { name: 'Preview', exact: true }).click();
        await previewArrived.promise;
        await panel.getByRole('button', { name: 'Source', exact: true }).click();
        releasePreview.resolve();
        await previewSettled.promise;
        await expect(html).toHaveCount(0);
        await expect(panel.locator('#source-line-1 code')).toHaveText('Journal Windows 😀');
      } finally { releasePreview.resolve(); await page.unroute(delayedPreview); }
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
      const copySource = panel.getByRole('button', { name: 'Copy', exact: true });
      await copySource.press('Enter');
      await expect(panel.getByRole('status')).toHaveText('File source copied.');
      await expect(copySource).toBeFocused();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(unicodeText);
      const unicodeDownload = page.waitForEvent('download');
      await panel.getByRole('link', { name: copy.download, exact: true }).click();
      expect(await readFile((await (await unicodeDownload).path())!)).toEqual(unicodeBytes);
      await panel.getByRole('button', { name: 'Close file windows.html', exact: true }).click();
      await open('deep-page.htm');
      await expect(panel.locator('.html-literal pre')).toHaveText(deepHtml);
      await expect(html).toHaveCount(0);
      await panel.getByRole('button', { name: 'Close file deep-page.htm', exact: true }).click();
      await open('broken-encoding.txt');
      await expect(panel.locator('.text-preview')).toHaveText('damaged text �');
      await panel.getByRole('button', { name: 'Close file broken-encoding.txt', exact: true }).click();
      const workersBeforeLarge = sourceWorkers.length;
      await explorer.locator('.file-name').filter({ hasText: 'large-source.ts' }).click();
      const large = panel.locator('.paged-source');
      const pages = large.getByRole('combobox', { name: 'Loaded source page' });
      await expect(large.locator('.source-view')).toContainText('First large page');
      expect(await large.locator('.source-view > span').count()).toBeLessThan(100);
      await large.getByRole('button', { name: 'Load more', exact: true }).click();
      await expect(large.locator('.source-view')).toContainText('Second large page');
      await expect(pages).toHaveValue('1');
      const paused = Promise.withResolvers<void>();
      let fetched = false;
      const continuation = /\/api\/files\/source\?.*after=524288$/u;
      await page.route(continuation, async route => {
        const result = await route.fetch();
        fetched = true;
        await paused.promise;
        try { await route.fulfill({ response: result }); } catch { /* Actual reader is already cancelled. */ }
      }, { times: 1 });
      try {
        await large.getByRole('button', { name: 'Load all', exact: true }).click();
        await expect.poll(() => fetched).toBe(true);
        await large.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(large.getByRole('button', { name: 'Load all', exact: true })).toBeEnabled();
        await expect(pages.locator('option')).toHaveCount(2);
      } finally { paused.resolve(); }
      await large.getByRole('button', { name: 'Load all', exact: true }).click();
      await expect(pages.locator('option')).toHaveCount(9);
      await expect(large.getByRole('button', { name: 'Load all', exact: true })).toHaveCount(0);
      await pages.selectOption('2');
      await expect(large.locator('.source-view')).toContainText('Third large page');
      await pages.selectOption('8');
      await expect(large.locator('.source-view')).toContainText('End of large source.');
      await expect(large.locator('[class^="syntax-"]')).toHaveCount(0);
      await panel.locator('.file-viewer nav').getByRole('button', { name: copy.preview, exact: true }).click();
      await expect(large).toHaveCount(0);
      const largeDownload = page.waitForEvent('download');
      await panel.getByRole('link', { name: copy.download, exact: true }).click();
      expect(await readFile((await (await largeDownload).path())!)).toEqual(await readFile(path.join(cwd, 'large-source.ts')));
      expect(sourceWorkers).toHaveLength(workersBeforeLarge);
      await panel.getByRole('button', { name: 'Close file large-source.ts', exact: true }).click();
      await explorer.getByRole('button', { name: 'highlight.yaml', exact: true }).click();
      await expect(panel.locator('#source-line-1 .syntax-string')).toHaveText('"a string"');
      await expect(panel.locator('#source-line-2 .syntax-comment')).toHaveText('# note');
      await panel.getByRole('button', { name: 'Close file highlight.yaml', exact: true }).click();
      await explorer.getByRole('button', { name: 'highlight.cpp', exact: true }).click();
      await expect(panel.locator('#source-line-2 .syntax-comment')).toHaveText('second line */');
      await panel.getByRole('button', { name: 'Close file highlight.cpp', exact: true }).click();
      await open('field-notes.docx');
      const docx = panel.locator('.docx-preview');
      await expect(docx.getByRole('heading', { level: 2 })).toHaveText('Field report');
      await expect(docx.locator('ol > li')).toHaveText(['First observation', 'Second observation']);
      await expect(docx.locator('ul > li')).toHaveText(['Unordered note']);
      await expect(docx.getByRole('cell')).toHaveText(['Count', '42']);
      await expect(docx).toContainText('<script>literal</script>');
      await expect(docx.locator('a, iframe, script, svg, object')).toHaveCount(0);
      const image = docx.getByRole('img', { name: 'Embedded document image' });
      await expect(image).toHaveCount(1);
      await expect(image).toHaveAttribute('src', /^data:image\/png;base64,iVBORw0KGgo/u);
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(2);
      expect(external).toEqual([]);
      const originalDocx = page.waitForEvent('download');
      await panel.getByRole('link', { name: copy.download, exact: true }).click();
      expect(await readFile((await (await originalDocx).path())!)).toEqual(richDocxDocument());

      const largeUpload = path.join(root, 'browser-upload.bin');
      const largeUploadSize = 65 * 1024 * 1024;
      await writeFile(largeUpload, 'browser multipart payload');
      await truncate(largeUpload, largeUploadSize);
      await expect(uploadButton).toBeEnabled();
      await uploadButton.click();
      const transferred = page.waitForResponse(response => new URL(response.url()).pathname === '/api/files/upload');
      await upload.setInputFiles(largeUpload);
      const transfer = await transferred;
      expect(transfer.status()).toBe(201);
      expect(transfer.request().headers()['content-type']).toMatch(/^multipart\/form-data; boundary=/);
      expect((await stat(path.join(cwd, 'browser-upload.bin'))).size).toBe(largeUploadSize);
      const sourceRequests: string[] = [];
      page.on('request', request => { if (new URL(request.url()).pathname === '/api/files/source') sourceRequests.push(request.url()); });
      await explorer.locator('.file-name').filter({ hasText: 'browser-upload.bin' }).click();
      await expect(panel.locator('.viewer-content')).toContainText('too large to preview');
      expect(sourceRequests).toEqual([]);
      const largeAttachment = page.waitForEvent('download');
      await panel.getByRole('link', { name: copy.download, exact: true }).click();
      expect((await stat((await (await largeAttachment).path())!)).size).toBe(largeUploadSize);

      // Genuine Sidebar -> Git worktree -> fresh trust -> rekeyed files, not mocked DTOs.
      const checkout = path.join(root, 'checkout');
      await page.getByRole('button', { name: 'Create a worktree', exact: true }).click();
      const form = page.locator('.worktree-form');
      await form.getByPlaceholder('Destination path').fill(checkout);
      await form.getByPlaceholder('Branch name').fill('web04-preview');
      await form.getByRole('button', { name: 'Create worktree', exact: true }).click();
      const trust = page.getByRole('alertdialog'); await expect(trust).toBeVisible();
      expect((await page.request.get(`${base}/api/files/preview?${new URLSearchParams({ cwd: checkout, path: 'report.docx' })}`)).status()).toBe(409);
      await trust.getByRole('button', { name: 'Trust project', exact: true }).click();
      await expect(page.locator('.worktree-switcher select')).toHaveValue(checkout);
      await expect(panel.getByRole('tab')).toHaveCount(0);
      await open('data.csv'); await expect(panel.locator('table')).not.toContainText('canonical read');
      await page.locator('.worktree-switcher select').selectOption(cwd);
      await expect(panel.getByRole('tab')).toHaveCount(0);
      await writeFile(path.join(checkout, 'dirty.txt'), 'keep unless explicitly forced');
      await page.getByRole('button', { name: 'Create a worktree', exact: true }).click();
      const remove = page.locator('.worktree-form button.danger').filter({ hasText: 'web04-preview' });
      let dialogs = 0;
      const declineForce = async (dialog: import('@playwright/test').Dialog) => { dialogs++; if (dialogs === 1) await dialog.accept(); else await dialog.dismiss(); };
      page.on('dialog', declineForce);
      await remove.click(); await expect.poll(() => dialogs).toBe(2);
      expect(await readFile(path.join(checkout, 'dirty.txt'), 'utf8')).toContain('keep');
      page.off('dialog', declineForce);
      const accept = async (dialog: import('@playwright/test').Dialog) => { await dialog.accept(); };
      page.on('dialog', accept);
      const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith('/api/workspaces/worktrees') && response.status() === 200);
      await remove.click(); await removed; page.off('dialog', accept);
      await expect(remove).toHaveCount(0); expect(await readFile(path.join(cwd, 'data.csv'), 'utf8')).toBe(fresh);
      await page.getByRole('button', { name: 'Create a worktree', exact: true }).click();
      await expect(form).toBeHidden();
    }
    if (inspectCatalogue) {
      const fr = locale === 'fr', unsent = 'Unsent catalogue draft — été';
      const address = page.url();
      if (fr) await page.keyboard.press('Control+Shift+F');
      await draft.fill(unsent);
      if (fr) {
        await page.setViewportSize({ width: 320, height: 900 });
        await (await page.context().newCDPSession(page)).send('Emulation.setTouchEmulationEnabled', { enabled: true });
        expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
        await page.keyboard.press('Control+Shift+F');
      }
      const prefix = `catalogue/${'archive-'.repeat(12)}lot local`;
      const alpha = `${prefix}/witness-alpha.txt`, omega = `${prefix}/witness-omega.txt`, beta = `${prefix}/witness-beta.txt`;
      await mkdir(path.join(cwd, prefix), { recursive: true });
      await Promise.all(Array.from({ length: 140 }, (_, index) => writeFile(path.join(cwd, 'catalogue',
        `catalogue-item-${String(index).padStart(3, '0')}.txt`), 'Catalogue fixture.\n')));
      await writeFile(path.join(cwd, alpha), 'Alpha evidence.\n');
      await writeFile(path.join(cwd, omega), 'Exact omega evidence.\n');
      const options = explorer.getByRole('button', { name: fr ? 'Options des fichiers' : 'File options', exact: true });
      await options.press('Enter');
      await expect(explorer.getByRole('checkbox', { name: fr ? 'Afficher les fichiers cachés' : 'Show hidden files' })).toBeInViewport({ ratio: 1 });
      await options.press('Escape');
      await expect(options).toBeFocused();
      await explorer.getByRole('button', { name: fr ? 'Fichiers' : 'Files', exact: true }).click();
      const refresh = explorer.getByRole('button', { name: fr ? 'Actualiser les fichiers' : 'Refresh files', exact: true });
      await refresh.press('Enter');
      const tree = explorer.locator('.file-tree');
      const folder = tree.locator('.file-name[title="catalogue"]');
      await expect(folder).toHaveAccessibleName('catalogue •');
      await folder.press('Enter');
      await expect(tree.getByRole('button', { name: /^catalogue-item-\d{3}\.txt/ })).toHaveCount(140);
      const tail = tree.getByRole('button', { name: /^catalogue-item-139\.txt/ });
      await tail.focus();
      await expect(tail).toBeInViewport({ ratio: 1 });
      expect(await tree.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      const search = explorer.getByRole('searchbox');
      const disclose = explorer.getByRole('button', { name: fr ? 'Rechercher des fichiers' : 'Search files', exact: true });
      if (await disclose.isVisible()) await disclose.press('Enter');
      await search.fill('catalogue-item');
      await expect(tree.getByRole('button', { name: /^catalogue\/catalogue-item-\d{3}\.txt$/ })).toHaveCount(100);
      const limited = tree.getByRole('status').filter({ hasText: fr ? 'Résultats potentiellement incomplets' : 'Search results may be incomplete' });
      await expect(limited).toBeVisible();
      await search.fill('witness-');
      await expect(limited).toHaveCount(0);
      const hit = (file: string) => tree.getByRole('button', { name: file, exact: true });
      for (const file of [alpha, omega]) {
        const row = hit(file);
        await row.scrollIntoViewIfNeeded();
        await expect(row).toBeInViewport({ ratio: 1 });
        // The identifying suffix must actually paint within the control, not just exist in its name.
        expect(await row.evaluate((button, name) => {
          const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
          for (let node = text.nextNode(); node; node = text.nextNode()) {
            const index = node.textContent?.lastIndexOf(name) ?? -1;
            if (index < 0) continue;
            const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + name.length);
            const box = button.getBoundingClientRect();
            const lines = [...range.getClientRects()];
            return lines.length > 0 && lines.every(line => line.left >= box.left && line.right <= box.right && line.bottom <= box.bottom);
          }
          return false;
        }, path.basename(file))).toBe(true);
      }
      await page.screenshot({ path: testInfo.outputPath('catalogue-paths.png'), animations: 'disabled', caret: 'hide' });
      const reads: string[] = [], writes: string[] = [];
      page.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname === '/api/files/content') reads.push(url.searchParams.get('path') ?? '');
        if (request.method() !== 'GET' && /^\/api\/(files|agent\/(runs|commands))(\/|$)/.test(url.pathname)) writes.push(url.pathname);
      });
      await hit(omega).press('Enter');
      await expect(panel.locator('.viewer-path')).toHaveText(omega);
      await expect(panel.locator('.source-view')).toContainText('Exact omega evidence.');
      if (fr) {
        await panel.getByRole('button', { name: 'Retour aux fichiers', exact: true }).press('Enter');
        await expect(hit(omega)).toBeFocused();
      }
      await rename(path.join(cwd, alpha), path.join(cwd, beta));
      await refresh.press('Enter');
      await expect(hit(beta)).toBeVisible();
      await expect(hit(alpha)).toHaveCount(0);
      await expect(hit(omega)).toHaveAttribute('aria-current', 'true');
      await expect(search).toHaveValue('witness-');
      await expect(refresh).toBeFocused();
      const mention = tree.getByRole('button', { name: `${fr ? 'Mentionner' : 'Mention'} ${omega}`, exact: true });
      const resultBox = (await hit(omega).boundingBox())!, mentionBox = (await mention.boundingBox())!;
      expect(mentionBox.x).toBeGreaterThanOrEqual(resultBox.x + resultBox.width);
      if (fr) expect(Math.min(mentionBox.width, mentionBox.height)).toBeGreaterThanOrEqual(44);
      await mention.click({ trial: true });
      await mention.press('Enter');
      await expect(draft).toHaveValue(`${unsent} @"${omega}" `);
      if (fr) await expect(panel).toBeHidden();
      await expect(page.getByRole('complementary', { name: fr ? 'Lecteur de fichiers' : 'File reader', includeHidden: true })
        .locator('.viewer-path')).toHaveText(omega);
      await expect(page).toHaveURL(address);
      expect(reads).toEqual([omega]);
      expect(writes).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('catalogue-refreshed.png'), animations: 'disabled', caret: 'hide' });
    }
  } finally {
    await stop(); await rm(root, { recursive: true, force: true });
    names.forEach((name, index) => previous[index] === undefined ? delete process.env[name] : process.env[name] = previous[index]);
  }
});
