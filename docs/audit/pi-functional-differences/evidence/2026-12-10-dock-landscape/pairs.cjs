const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:grid;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} img{display:block}</style>';
  for (const [profile, label] of [['fr-844-light', 'FR 844 × 390'], ['en-932-dark', 'EN 932 × 430']]) {
    const inputs = [[`${label}: stacked overlap covers the dock`, `before/file-dock-${profile}.png`], [`${label}: both owners side by side`, `after/file-dock-${profile}.png`]];
    await page.setContent(css + '<article>' + inputs.map(([label, file]) => `<section><strong>${label}</strong><img src="data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
