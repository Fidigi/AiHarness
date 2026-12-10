const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file) => `<section><strong>${label}</strong><div style="width:390px;height:110px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) top left no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 820, height: 320 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const rows = ['en-dark', 'fr-light'].map(profile => {
    const file = `terminal-controls-${profile}-390-chromium-linux.png`;
    return `<div class="row">${tile(`${profile} before`, `before/${file}`)}${tile(`${profile} after`, `after/${file}`)}</div>`;
  });
  await page.setContent(css + '<article>' + rows.join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
