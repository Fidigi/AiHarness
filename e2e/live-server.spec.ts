import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { start, stop } from '../packages/server/dist/index.js';
import { expect, test, type Page } from './fixtures/test-budget';

async function trustActiveWorkspace(page: Page): Promise<void> {
  const trustWarning = page.getByRole('button', { name: /Project not trusted/i });
  if (await trustWarning.isVisible()) {
    await trustWarning.click();
    const dialog = page.getByRole('alertdialog', { name: 'Trust this project?' });
    await dialog.getByRole('button', { name: 'Trust project' }).click();
    await expect(dialog).toHaveCount(0);
  }
}

test.describe('Intégration navigateur avec le vrai serveur', () => {
  test('exécute le provider mock, persiste la session et la restaure après rechargement', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('.workspace-button small')).not.toBeEmpty();
    await trustActiveWorkspace(page);

    await page.getByRole('complementary', { name: 'Main navigation' }).getByRole('button', { name: 'New chat', exact: true }).click();
    await page.getByPlaceholder(/Type your message/).fill('real server persistence check');
    await page.getByRole('button', { name: 'Send' }).click();

    await expect(page.locator('.message.user').last()).toContainText('real server persistence check');
    await expect(page.locator('.message.assistant').last()).toContainText('[Mock AI Response]', { timeout: 15_000 });
    await expect(page).toHaveURL(/\/chat\/(?!draft%3A)[^?]+\?cwd=/);

    await page.reload();

    await expect(page.locator('.message.user').last()).toContainText('real server persistence check');
    await expect(page.locator('.message.assistant').last()).toContainText('[Mock AI Response]');
  });

  test('keeps an actually configured credential out of the built browser cache and reload', async ({ page }) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-browser-credential-'));
    const cwd = path.join(root, 'work'); await mkdir(cwd);
    const names = ['AI_HARNESS_MASTER_KEY', 'AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN'] as const;
    const previous = names.map(name => process.env[name]);
    process.env.AI_HARNESS_MASTER_KEY = 'disposable-browser-credential-master';
    process.env.AI_HARNESS_AUTH_TOKEN = ''; process.env.AI_HARNESS_ADMIN_TOKEN = '';
    const secret = 'disposable-browser-provider-secret-012345';
    try {
      const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'),
        defaultCwd: cwd, allowedRoots: [cwd], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true });
      const base = `http://127.0.0.1:${server.port}`;
      expect((await page.request.post(`${base}/api/config`, { data: { type: 'local', apiKey: secret,
        baseUrl: 'http://127.0.0.1:1/v1', model: 'privacy-model' } })).status()).toBe(200);
      expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200);
      const workspace = await page.request.get(`${base}/api/workspaces/default`).then(response => response.json()) as { id: string };
      const created = await page.request.post(`${base}/api/sessions`, { data: { cwd, title: 'Credential cache boundary' } });
      expect(created.status()).toBe(201); const session = await created.json() as { id: string };
      expect((await page.request.post(`${base}/api/sessions/${session.id}/messages`, {
        data: { role: 'assistant', content: `Public cache prefix ${secret} public suffix` },
      })).status()).toBe(201);
      await page.goto(`${base}/chat/${session.id}?cwd=${encodeURIComponent(cwd)}`);
      await expect(page.locator('.message.assistant').last()).toContainText('Public cache prefix [REDACTED] public suffix');
      const cacheKey = `ai-harness-session-view-v2:${workspace.id}`;
      await expect.poll(() => page.evaluate(key => sessionStorage.getItem(key), cacheKey)).toContain('Public cache prefix');
      const cached = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
      expect(cached).not.toContain(secret); expect(cached).toContain('[REDACTED]');
      await page.reload();
      await expect(page.locator('.message.assistant').last()).toContainText('Public cache prefix [REDACTED] public suffix');
    } finally {
      await page.goto('about:blank').catch(() => undefined); await stop();
      for (const [index, name] of names.entries()) {
        if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index];
      }
      await rm(root, { recursive: true, force: true });
    }
  });

  for (const [locale, width] of [['en', 1280], ['fr', 390]] as const) test(`native explorer management ${locale}: reconciles open files and confirms permanent deletion`, async ({ page }, testInfo) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-browser-manage-')), cwd = path.join(root, 'work');
    const env = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR'] as const;
    const previous = env.map(key => process.env[key]);
    process.env.AI_HARNESS_AUTH_TOKEN = 'manage-journey-reader'; process.env.AI_HARNESS_ADMIN_TOKEN = 'manage-journey-writer';
    process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
    const fr = locale === 'fr';
    const label = fr ? { explorer: 'Explorateur du workspace', mkdir: 'Nouveau dossier', menu: 'Actions sur',
      rename: 'Renommer', move: 'Déplacer', delete: 'Supprimer…', commit: 'Supprimer définitivement',
      text: 'Source à modifier', edit: 'Modifier', composer: 'Zone de rédaction', cancel: 'Annuler',
      collision: 'existe déjà', changed: 'La cible a changé' }
      : { explorer: 'Workspace explorer', mkdir: 'New folder', menu: 'Actions for',
        rename: 'Rename', move: 'Move', delete: 'Delete…', commit: 'Delete permanently',
        text: 'File text', edit: 'Edit', composer: 'Message composer', cancel: 'Cancel',
        collision: 'already exists', changed: 'The target changed' };
    try {
      await mkdir(cwd);
      await writeFile(path.join(cwd, 'notes.txt'), 'Original notes');
      await writeFile(path.join(cwd, 'other.txt'), 'Other file');
      const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd,
        allowedRoots: [cwd], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true });
      const base = `http://127.0.0.1:${server.port}`;
      expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'manage-journey-writer' } })).status()).toBe(200);
      expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200);
      const created = await page.request.post(`${base}/api/sessions`, { data: { cwd, title: 'Explorer management' } });
      expect(created.status()).toBe(201);
      const { id } = await created.json() as { id: string };
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(locale => {
        localStorage.setItem('ai-harness-locale', locale);
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: true, theme: locale === 'fr' ? 'dark' : 'light' }));
      }, locale);
      const operations: { action: string; status: number }[] = [];
      page.on('response', response => {
        if (new URL(response.url()).pathname === '/api/files/manage') {
          operations.push({ action: response.request().postDataJSON().action, status: response.status() });
        }
      });
      await page.goto(`${base}/chat/${id}?cwd=${encodeURIComponent(cwd)}`);
      const composer = page.getByRole('textbox', { name: label.composer, exact: true });
      await composer.fill('Unsent chat input');
      const explorer = page.getByRole('region', { name: label.explorer });
      if (!await explorer.isVisible()) await page.keyboard.press('Control+Shift+F');
      const panel = page.locator('.workspace-reader');
      const row = (file: string) => explorer.locator(`button.file-name[title="${file}"]`);
      const menu = (file: string) => explorer.locator(`summary[aria-label="${label.menu} ${file}"]`);
      const command = async (file: string, action: string) => {
        await menu(file).click();
        await explorer.getByRole('group', { name: `${label.menu} ${file}`, exact: true }).getByRole('button', { name: action, exact: true }).click();
      };
      const submit = (action: string) => page.getByRole('dialog', { name: action, exact: true });
      await explorer.getByRole('button', { name: label.mkdir, exact: true }).click();
      await submit(label.mkdir).getByRole('textbox').fill('destination');
      await submit(label.mkdir).getByRole('button', { name: label.mkdir, exact: true }).click();
      await expect(row('destination')).toBeVisible();
      await command('destination', label.mkdir);
      await submit(label.mkdir).getByRole('textbox').fill('nested');
      await submit(label.mkdir).getByRole('button', { name: label.mkdir, exact: true }).click();
      await expect(row('destination/nested')).toBeVisible();
      await row('other.txt').click();
      await expect(panel.locator('.source-view code')).toHaveText('Other file');
      await row('notes.txt').click();
      await panel.getByRole('button', { name: label.edit, exact: true }).click();
      await panel.getByRole('textbox', { name: `${label.text}: notes.txt` }).fill('Preserved draft — été');
      await command('notes.txt', label.rename);
      const naming = submit(label.rename);
      await naming.getByRole('textbox').fill('other.txt');
      await naming.getByRole('button', { name: label.rename, exact: true }).click();
      await expect(naming.getByRole('alert')).toContainText(label.collision);
      await naming.getByRole('textbox').fill('renamed.txt');
      await naming.getByRole('button', { name: label.rename, exact: true }).click();
      await expect(row('notes.txt')).toHaveCount(0);
      await expect(panel.getByRole('textbox', { name: `${label.text}: renamed.txt` })).toHaveValue('Preserved draft — été');
      if (fr) await command('renamed.txt', label.move);
      else await row('renamed.txt').dragTo(row('destination/nested'));
      const moving = submit(label.move);
      if (fr) await moving.getByRole('textbox').fill('destination/nested');
      else await expect(moving.getByRole('textbox')).toHaveValue('destination/nested');
      const moved = 'destination/nested/renamed.txt';
      const newWatch = page.waitForResponse(response => new URL(response.url()).pathname === '/api/files/watch'
        && new URL(response.url()).searchParams.get('path') === moved && response.status() === 200);
      await moving.getByRole('button', { name: label.move, exact: true }).click();
      await newWatch;
      await expect(row(moved)).toBeVisible();
      await expect(panel.getByRole('textbox', { name: `${label.text}: ${moved}` })).toHaveValue('Preserved draft — été');
      expect(await readFile(path.join(cwd, moved), 'utf8')).toBe('Original notes');

      await command('destination', label.delete);
      const deleting = page.getByRole('alertdialog', { name: label.delete, exact: true });
      const confirm = deleting.getByRole('button', { name: label.commit, exact: true });
      await expect(deleting.getByText(`${cwd}/destination`, { exact: true })).toBeVisible();
      await expect(confirm).toBeEnabled();
      await expect(deleting.getByRole('button', { name: label.cancel, exact: true })).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('recursive-delete-confirmation.png') });
      await page.keyboard.press('Escape');
      await expect(deleting).toHaveCount(0);
      await expect(menu('destination')).toBeFocused();
      expect(operations.filter(item => item.action === 'delete')).toEqual([]);

      await command('destination', label.delete);
      await expect(confirm).toBeEnabled();
      await writeFile(path.join(cwd, moved), 'Changed while the dialog was open');
      await confirm.click();
      await expect(deleting.getByRole('alert')).toContainText(label.changed);
      await expect(confirm).toBeDisabled();
      expect(await readFile(path.join(cwd, moved), 'utf8')).toBe('Changed while the dialog was open');
      await deleting.getByRole('button', { name: label.cancel, exact: true }).click();
      await command('destination', label.delete);
      await expect(confirm).toBeEnabled();
      await confirm.click();
      await expect(row('destination')).toHaveCount(0);
      await expect(panel.locator('.source-view code')).toHaveText('Other file');
      await expect(panel.getByRole('tab', { name: 'renamed.txt' })).toHaveCount(0);
      expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
      await expect(lstat(path.join(cwd, 'destination'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(operations.filter(item => item.action === 'delete')).toEqual([{ action: 'delete', status: 409 }, { action: 'delete', status: 200 }]);
      await expect(composer).toHaveValue('Unsent chat input');
      if (!fr) {
        const upload = explorer.getByRole('button', { name: 'Upload files', exact: true });
        const payload = { name: 'other.txt', mimeType: 'text/plain', buffer: Buffer.from('Keep both copy') };
        await upload.click();
        const uploadInput = explorer.locator('input[type="file"]');
        await uploadInput.setInputFiles(payload);
        await expect(explorer.getByRole('alert')).toHaveText('other.txt already exists. Choose a conflict policy in Upload files before retrying.');
        await expect(upload).toBeEnabled();
        expect(await readFile(path.join(cwd, 'other.txt'), 'utf8')).toBe('Other file');
        await upload.press('Enter');
        await explorer.getByLabel('On conflict').selectOption('rename');
        await uploadInput.setInputFiles(payload);
        await expect(row('other (1).txt')).toBeVisible();
        expect(await readFile(path.join(cwd, 'other (1).txt'), 'utf8')).toBe('Keep both copy');
        await expect(panel.locator('.viewer-path')).toHaveText('other.txt');
        await expect(composer).toHaveValue('Unsent chat input');

        expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'manage-journey-reader' } })).status()).toBe(200);
        await page.reload();
        await expect(row('other.txt')).toBeVisible();
        await expect(menu('other.txt')).toHaveCount(0);
        await expect(explorer.getByRole('button', { name: label.mkdir, exact: true })).toHaveCount(0);
        await expect(row('other.txt')).toHaveAttribute('draggable', 'false');
      }
    } finally {
      page.on('dialog', dialog => void dialog.accept());
      await page.goto('about:blank').catch(() => undefined); await stop();
      for (const [index, key] of env.entries()) {
        if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index];
      }
      await rm(root, { recursive: true, force: true });
    }
  });

  for (const [locale, width] of [['en', 1280], ['fr', 390]] as const) test(`native text editor ${locale}: saves exact bytes and keeps the draft on conflict`, async ({ page }, testInfo) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-browser-file-edit-'));
    const cwd = path.join(root, 'work'), name = 'notes.md', target = path.join(cwd, name);
    const fr = locale === 'fr';
    const labels = fr ? { explorer: 'Explorateur du workspace', edit: 'Modifier', text: 'Source à modifier', save: 'Enregistrer',
      preview: 'Aperçu', source: 'Source', reload: 'Recharger le fichier', copy: 'Copier le brouillon', close: 'Fermer le fichier',
      conflict: 'Le fichier a changé', composer: 'Zone de rédaction', cancel: 'Annuler' }
      : { explorer: 'Workspace explorer', edit: 'Edit', text: 'File text', save: 'Save', preview: 'Preview', source: 'Source',
        reload: 'Reload file', copy: 'Copy draft', close: 'Close file', conflict: 'The file changed', composer: 'Message composer', cancel: 'Cancel' };
    const env = ['AI_HARNESS_AUTH_TOKEN', 'AI_HARNESS_ADMIN_TOKEN', 'AI_HARNESS_AGENT_DIR'] as const;
    const previous = env.map(key => process.env[key]);
    process.env.AI_HARNESS_AUTH_TOKEN = 'editor-journey-reader'; process.env.AI_HARNESS_ADMIN_TOKEN = 'editor-journey-writer';
    process.env.AI_HARNESS_AGENT_DIR = path.join(root, 'agent');
    try {
      await mkdir(cwd);
      await writeFile(target, '\uFEFF# Version A\r\n', { mode: 0o640 });
      await writeFile(path.join(cwd, 'other.txt'), 'Independent source');
      const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: cwd,
        allowedRoots: [cwd], webRoot: path.resolve('packages/web/dist'), enableMockProvider: true });
      const base = `http://127.0.0.1:${server.port}`;
      expect((await page.request.post(`${base}/api/auth/login`, { data: { token: 'editor-journey-writer' } })).status()).toBe(200);
      expect((await page.request.post(`${base}/api/workspaces/trust`, { data: { cwd, confirm: true } })).status()).toBe(200);
      const created = await page.request.post(`${base}/api/sessions`, { data: { cwd, title: 'Text editing' } });
      expect(created.status()).toBe(201);
      const session = await created.json() as { id: string };
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(locale => {
        localStorage.setItem('ai-harness-locale', locale);
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: true, theme: locale === 'fr' ? 'dark' : 'light' }));
      }, locale);
      // FR tests the real PUT conflict when no watch change reaches the browser.
      if (fr) await page.route(url => url.pathname === '/api/files/watch', route => route.fulfill({ contentType: 'text/event-stream',
        body: 'event: connection.ready\ndata: {"revision":0}\n\n' }));
      const writes: number[] = [];
      const runs: string[] = [];
      const isWrite = (response: { url(): string; request(): { method(): string } }) =>
        new URL(response.url()).pathname === '/api/files/content' && response.request().method() === 'PUT';
      page.on('response', response => { if (isWrite(response)) writes.push(response.status()); });
      page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/agent/runs') runs.push(request.url()); });
      await page.goto(`${base}/chat/${session.id}?cwd=${encodeURIComponent(cwd)}`);
      const draft = page.getByRole('textbox', { name: labels.composer, exact: true });
      await draft.fill('Unsent chat input');
      const explorer = page.getByRole('region', { name: labels.explorer });
      if (!await explorer.isVisible()) await page.keyboard.press('Control+Shift+F');
      const panel = page.locator('.workspace-reader');
      const select = (file: string) => explorer.locator(`button.file-name[title="${file}"]`).click();
      await select('other.txt');
      await expect(panel.locator('.source-view code')).toHaveText('Independent source');
      await select(name);
      const edit = panel.getByRole('button', { name: labels.edit, exact: true });
      await expect(edit).toBeEnabled();
      await panel.getByRole('button', { name: labels.preview, exact: true }).click();
      await expect(edit).toHaveCount(0);
      await panel.getByRole('button', { name: labels.source, exact: true }).click();
      await edit.click();
      const text = panel.getByRole('textbox', { name: `${labels.text}: ${name}` });
      const save = panel.getByRole('button', { name: labels.save, exact: true });
      await expect(text).toBeFocused();
      await expect(text).toHaveValue('# Version A\n');
      await save.click(); // No change: no HTTP mutation.
      await expect(edit).toBeFocused();
      expect(writes).toEqual([]);
      await edit.click(); await text.fill('# My draft — été\n');
      expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(false);
      await text.press('Escape');
      await expect(text).toHaveValue('# My draft — été\n');
      await panel.getByRole('tab', { name: 'other.txt', exact: true }).click();
      await expect(panel.locator('.source-view code')).toHaveText('Independent source');
      const watch = fr ? undefined : page.waitForResponse(response => new URL(response.url()).pathname === '/api/files/watch'
        && new URL(response.url()).searchParams.get('path') === name && response.status() === 200);
      await panel.getByRole('tab', { name, exact: true }).click();
      await watch;
      await expect(text).toHaveValue('# My draft — été\n');
      await writeFile(target, '\uFEFF# Version B\r\n');
      if (fr) {
        const rejected = page.waitForResponse(isWrite);
        await text.press('Control+s');
        expect((await rejected).status()).toBe(409);
      }
      await expect(panel.getByRole('alert')).toContainText(labels.conflict);
      await expect(save).toBeDisabled();
      await expect(text).toHaveValue('# My draft — été\n');
      await panel.getByRole('button', { name: labels.copy, exact: true }).click();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('# My draft — été\n');
      page.once('dialog', dialog => void dialog.dismiss());
      await panel.getByRole('button', { name: `${labels.close} ${name}`, exact: true }).click();
      await expect(text).toHaveValue('# My draft — été\n');
      expect(await readFile(target, 'utf8')).toBe('\uFEFF# Version B\r\n');
      await page.screenshot({ path: testInfo.outputPath('text-editor-conflict.png') });
      page.once('dialog', dialog => void dialog.accept());
      await panel.getByRole('button', { name: labels.reload, exact: true }).click();
      await expect(panel.locator('.source-view')).toContainText('# Version B');
      await edit.click();
      await expect(text).toHaveValue('# Version B\n');
      await text.fill('# Saved — été\n');
      if (!fr) {
        // Interrupt one Save without mutating the loopback file, then retry normally.
        const fileContent = (url: URL) => url.pathname === '/api/files/content' && url.searchParams.get('path') === name;
        await page.route(fileContent, route => route.request().method() === 'PUT'
          ? route.fulfill({ status: 503, json: { error: 'Synthetic unavailable response' } }) : route.fallback(), { times: 1 });
        await save.click();
        await expect(panel.getByRole('alert')).toHaveText('Could not save. Your draft is still here.');
        await expect(text).toHaveValue('# Saved — été\n');
        await expect(save).toBeEnabled();
        expect(await readFile(target, 'utf8')).toBe('\uFEFF# Version B\r\n');
      }
      const written = page.waitForResponse(isWrite);
      await text.press('Control+s');
      expect((await written).status()).toBe(204);
      await expect(panel.locator('.source-view')).toContainText('# Saved — été');
      await edit.click(); await text.fill('Discard this local change');
      page.once('dialog', dialog => void dialog.accept());
      await panel.getByRole('button', { name: labels.cancel, exact: true }).click();
      await expect(panel.locator('.source-view')).toContainText('# Saved — été');
      expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
      expect(await readFile(target, 'utf8')).toBe('\uFEFF# Saved — été\r\n');
      expect(await readFile(path.join(cwd, 'other.txt'), 'utf8')).toBe('Independent source');
      await expect(draft).toHaveValue('Unsent chat input');
      expect(runs).toEqual([]);
      expect(writes).toEqual(fr ? [409, 204] : [503, 204]);
    } finally {
      page.on('dialog', dialog => void dialog.accept());
      await page.goto('about:blank').catch(() => undefined); await stop();
      for (const [index, key] of env.entries()) {
        if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index];
      }
      await rm(root, { recursive: true, force: true });
    }
  });

  test('utilise un vrai PTY et refuse une traversée de fichiers', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.workspace-button small')).not.toBeEmpty();
    await trustActiveWorkspace(page);
    const workspace = await page.request.get('/api/workspaces/default').then(response => response.json()) as { cwd: string };
    const traversal = await page.request.get(`/api/files?cwd=${encodeURIComponent(workspace.cwd)}&path=${encodeURIComponent('../../etc')}`);
    expect([400, 403]).toContain(traversal.status());

    const uploaded = await page.request.post('/api/files/upload', {
      data: {
        cwd: workspace.cwd,
        path: '.',
        collision: 'overwrite',
        files: [{ name: 'aih-live-upload.txt', content: Buffer.from('LIVE_FILE_OK\n').toString('base64') }],
      },
    });
    expect(uploaded.status()).toBe(201);
    await page.evaluate(() => window.dispatchEvent(new Event('aih-show-files')));
    const explorer = page.getByRole('region', { name: 'Workspace explorer' });
    await expect(explorer).toBeVisible();
    // The upload bypassed the explorer UI. Refresh its directory explicitly so
    // this case also works on a fresh server, without an earlier case warming it.
    await explorer.getByRole('button', { name: 'Refresh files', exact: true }).click();
    // Exercise the mounted file row, not a window event racing lazy hydration.
    await explorer.getByRole('button', { name: /^aih-live-upload\.txt(?:\s|$)/ }).click();
    await expect(page.locator('.file-viewer')).toContainText('LIVE_FILE_OK');

    await page.getByRole('button', { name: 'Open workspace terminal' }).click();
    const terminal = page.getByRole('region', { name: 'Terminal' });
    await expect(terminal).toBeVisible();
    const input = terminal.locator('.xterm-helper-textarea');
    await input.focus();
    await input.type("printf 'LIVE_PTY_OK\\n'; rm -f -- aih-live-upload.txt", { delay: 5 });
    await input.press('Enter');
    await expect(terminal.locator('.xterm-rows')).toContainText('LIVE_PTY_OK', { timeout: 10_000 });

    page.once('dialog', dialog => void dialog.accept());
    await terminal.getByRole('button', { name: /Close Terminal/ }).click();
    await expect(terminal.locator('.terminal-status.running')).toHaveCount(0);
  });
});
