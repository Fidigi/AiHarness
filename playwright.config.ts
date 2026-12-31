import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';
import { dedicatedSpecs } from './.docker/e2e-suites.mjs';

const liveDataDir = path.join(os.tmpdir(), `aiharness-playwright-${process.pid}`);

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  metadata: { liveDataDir },
  testDir: './e2e',
  // npm test:e2e runs these files in their owning preview/static configurations.
  testIgnore: dedicatedSpecs.map(file => `**/${file}`),
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Direct and canonical runs both preserve the first failed attempt. */
  retries: 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }], ['json'],
    ...(process.env.AIH_E2E_CASE_PROGRESS === '1' ? [['./e2e/fixtures/ci-case-progress.ts'] as [string]] : [])] : 'html',
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL: 'http://localhost:3080',

    /* Canonical runs use zero retries: keep the trace of the original failure. */
    trace: 'retain-on-failure',
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium',
        },
      },
    },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: [
    {
      command: 'npm run build --workspace @ai-harness/core && npm run start --workspace @ai-harness/server -- --port 3099',
      url: 'http://127.0.0.1:3099/health',
      reuseExistingServer: false,
      timeout: 120 * 1000,
      env: {
        AI_HARNESS_DATA_DIR: liveDataDir,
        AI_HARNESS_DEFAULT_CWD: process.cwd(),
        AI_HARNESS_ALLOWED_ROOTS: process.cwd(),
        AI_HARNESS_ALLOWED_ORIGINS: 'http://localhost:3080',
      },
    },
    {
      command: 'node --no-maglev ../../node_modules/vite/bin/vite.js',
      cwd: path.join(import.meta.dirname, 'packages/web'),
      url: 'http://localhost:3080',
      reuseExistingServer: false,
      timeout: 120 * 1000,
    },
  ],
});
