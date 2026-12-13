import standard from './playwright.config';
import { defineConfig } from '@playwright/test';

// Keep the standard browser/fixtures and replace only the Web host with emitted assets.
export default defineConfig({
  ...standard,
  webServer: {
    command: 'node --no-maglev --no-turbofan node_modules/vite/bin/vite.js preview --configLoader native --config .docker/accessibility/preview.config.mjs --host 127.0.0.1 --port 3080 --strictPort',
    url: 'http://localhost:3080', reuseExistingServer: false, timeout: 120_000,
  },
});
