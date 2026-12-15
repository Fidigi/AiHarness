import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:https';
import { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';

test('optional TLS Basic login exchanges a browser challenge for a native user session', async ({ browser }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-basic-browser-'));
  const cert = path.join(root, 'cert.pem'), key = path.join(root, 'key.pem');
  const username = 'browser-fixture', password = 'disposable-browser-basic-password';
  const env = { ...process.env };
  const { createApp, stop } = await import('../packages/server/dist/index.js');
  let server: ReturnType<typeof createServer> | undefined;
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    delete process.env.AI_HARNESS_AUTH_TOKEN;
    delete process.env.AI_HARNESS_ADMIN_TOKEN;
    process.env.AI_HARNESS_WEB_BASIC_USER = username;
    process.env.AI_HARNESS_WEB_BASIC_PASSWORD = password;
    const app = createApp({ defaultCwd: root, allowedRoots: [root], dataDir: path.join(root, 'data'), webRoot: path.resolve('packages/web/dist') });
    server = createServer({ cert: await readFile(cert), key: await readFile(key) }, app);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const origin = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const context = await browser.newContext({ ignoreHTTPSErrors: true, httpCredentials: { username, password, origin } });
    try {
      const page = await context.newPage();
      await page.goto(origin);
      const login = page.locator('a[href="/api/auth/basic"]');
      await expect(login).toBeVisible();
      await login.click();
      await expect(page.locator('.login-view')).toHaveCount(0);
      const status = () => page.evaluate(() => fetch('/api/auth/status').then(response => response.json()));
      await expect.poll(status).toMatchObject({ authenticated: true, role: 'user' });
      expect(await context.cookies()).toContainEqual(expect.objectContaining({ name: 'aih_session', secure: true, httpOnly: true, sameSite: 'Strict' }));
      await page.reload();
      await expect.poll(status).toMatchObject({ authenticated: true, role: 'user' });
      await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST' }));
      await page.reload();
      await expect(login).toBeVisible();
      await expect.poll(status).toMatchObject({ authenticated: false });
    } finally { await context.close(); }
  } finally {
    server?.closeAllConnections();
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await stop();
    process.env = env;
    await rm(root, { recursive: true, force: true });
  }
});
