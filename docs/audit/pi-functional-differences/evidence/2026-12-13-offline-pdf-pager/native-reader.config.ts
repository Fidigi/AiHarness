import base from '../playwright.config';

// The spec starts and tears down its own emitted Server and serves the frozen Web build.
export default { ...base, testDir: '.', testMatch: 'file-previews-live.spec.ts', webServer: undefined };
