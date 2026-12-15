import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { JsonlSessionStore, SessionManager } from '@ai-harness/core';
import { start, stop } from '../packages/server/dist/index.js';
import { expect, test } from './fixtures/test-budget';

const auth = 'plantuml-browser-disposable';
const source = '@startuml\nAlice -> Bob: Browser fixture\nBob --> Alice: Done\n@enduml';
const bad = 'this is not a PlantUML diagram';
const names = {
  en: { render: 'Render PlantUML locally', close: 'Close PlantUML preview', image: 'PlantUML diagram', copy: 'Copy',
    invalid: 'PlantUML could not render this source.', unavailable: 'Local PlantUML rendering is unavailable.' },
  fr: { render: 'Rendre le diagramme PlantUML localement', close: 'Fermer l’aperçu PlantUML', image: 'Diagramme PlantUML', copy: 'Copier',
    invalid: 'PlantUML n’a pas pu rendre ce code source.', unavailable: 'Le rendu local PlantUML est indisponible.' },
} as const;

for (const locale of ['en', 'fr'] as const) test(`${locale}: uses a local PNG only after a click and retires a late preview when navigating`, async ({ page }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-plantuml-live-'));
  const cwd = path.join(root, 'work'), dataDir = path.join(root, 'data');
  const previous = { AI_HARNESS_AUTH_TOKEN: process.env.AI_HARNESS_AUTH_TOKEN, AI_HARNESS_ADMIN_TOKEN: process.env.AI_HARNESS_ADMIN_TOKEN };
  process.env.AI_HARNESS_AUTH_TOKEN = auth;
  process.env.AI_HARNESS_ADMIN_TOKEN = 'plantuml-browser-synthetic-admin';
  let host: Awaited<ReturnType<typeof start>> | undefined;
  let release: (() => void) | undefined;
  try {
    await mkdir(cwd);
    const store = new JsonlSessionStore(path.join(dataDir, 'sessions'));
    const manager = new SessionManager({ store });
    const first = await manager.create({ cwd, title: 'PlantUML visible fixture' });
    await manager.addMessage(first.id, { role: 'assistant', content: `\`\`\`plantuml\n${source}\n\`\`\`` });
    await manager.addMessage(first.id, { role: 'assistant', content: `\`\`\`puml\n${bad}\n\`\`\`` });
    const second = await manager.create({ cwd, title: 'Second diagram conversation' });
    const secondSource = locale === 'en' ? source : source.replace('Browser fixture', 'Second source');
    await manager.addMessage(second.id, { role: 'assistant', content: `\`\`\`PlantUML\n${secondSource}\n\`\`\`` });
    const file = store.getSessionFilePath(first.id)!, bytes = await readFile(file);
    host = await start({ host: '127.0.0.1', port: 0, dataDir, defaultCwd: cwd, allowedRoots: [cwd], offline: true,
      webRoot: path.resolve('packages/web/dist') });
    const base = `http://127.0.0.1:${host.port}`, endpoint = `${base}/api/diagrams/plantuml`;
    expect((await page.request.post(`${base}/api/auth/login`, { data: { token: auth } })).status()).toBe(200);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
    const requests: string[] = [], external: string[] = [];
    page.on('request', request => {
      const url = request.url();
      if (url === endpoint) requests.push(request.postData() ?? '');
      if (/^https?:\/\//u.test(url) && new URL(url).origin !== base) external.push(url);
    });
    const labels = names[locale];
    await page.goto(`${base}/chat/${first.id}?cwd=${encodeURIComponent(cwd)}`);
    const controls = page.getByRole('button', { name: labels.render, exact: true });
    await expect(controls).toHaveCount(2);
    expect(requests).toEqual([]);
    const good = page.locator('article.message').filter({ hasText: 'Browser fixture' });
    await expect(good.locator('pre')).toHaveText(source);
    await good.getByRole('button', { name: labels.render, exact: true }).click();
    const image = page.getByRole('img', { name: labels.image, exact: true });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(10);
    await expect(image).toHaveAttribute('src', /^blob:/u);
    await expect(good.locator('pre')).toHaveText(source);
    await good.locator('.code-container').getByRole('button', { name: labels.copy, exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(source);
    await good.getByRole('button', { name: labels.close, exact: true }).click(); await expect(image).toHaveCount(0);
    await page.locator('article.message').filter({ hasText: bad }).getByRole('button', { name: labels.render, exact: true }).click();
    await expect(page.getByText(labels.invalid, { exact: true })).toBeVisible();
    await expect(page.locator('pre').filter({ hasText: bad })).toBeVisible();
    expect(requests).toEqual([source, bad]);

    await page.route(endpoint, async route => {
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' });
    }, { times: 1 });
    await good.getByRole('button', { name: labels.render, exact: true }).click();
    await expect(page.getByText(labels.unavailable, { exact: true })).toBeVisible();
    await expect(image).toHaveCount(0);

    let captured!: () => void;
    const held = new Promise<void>(resolve => { captured = resolve; });
    const resume = new Promise<void>(resolve => { release = resolve; });
    await page.route(endpoint, async route => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      captured(); await resume;
      await route.fulfill({ response }).catch(() => { /* The original browser request was retired. */ });
    }, { times: 1 });
    await good.getByRole('button', { name: labels.render, exact: true }).click(); await held;
    if (!await page.locator('.sidebar').isVisible()) {
      await page.locator('.main-content').focus();
      await page.keyboard.press('Control+Shift+S');
    }
    await page.locator(`a[href*="/chat/${second.id}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/chat/${second.id}`));
    await expect(controls).toHaveCount(1);
    await expect(page.locator('article.message pre')).toHaveText(secondSource);
    release!(); await expect(image).toHaveCount(0);
    expect(requests).toEqual([source, bad, source, source]);
    expect(external).toEqual([]);
    expect(await readFile(file)).toEqual(bytes);
  } finally {
    release?.();
    if (host) await stop(host);
    for (const [name, value] of Object.entries(previous)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await rm(root, { recursive: true, force: true });
  }
});
