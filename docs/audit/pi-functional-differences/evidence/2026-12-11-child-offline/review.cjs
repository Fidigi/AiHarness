const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const src = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1680, height: 900 } });
  for (const profile of ['en-1440-light', 'fr-1440-dark']) {
    const images = [['Pinned Pi Web: online side pane, not child history', 'pi-side.png'],
      ['Before: notice floats inside the reading surface', `before/${profile}.png`], ['After: status below the reader', `after/${profile}.png`]];
    await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white;width:536px} strong{display:block;font:14px sans-serif;padding:6px} img{display:block;width:100%;height:auto}</style><article>'
      + images.map(([label, file]) => `<section><strong>${label}</strong><img src="${src(file)}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
