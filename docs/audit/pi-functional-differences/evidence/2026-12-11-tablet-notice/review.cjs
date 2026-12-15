const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const src = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1560, height: 900 } });
  for (const [pane, profile] of [['side', 'en-820-dark'], ['side', 'fr-820-light'], ['child', 'en-820-dark'], ['child', 'fr-820-light']]) {
    const images = [['Pinned Pi Web: online side pane, not a tablet status state', 'pi-side.png'],
      ['Before: notice floats over the pane', `before/${pane}-${profile}.png`], ['After: status in a separate row', `after/${pane}-${profile}.png`]];
    await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white;width:500px} strong{display:block;font:14px sans-serif;padding:6px} img{display:block;width:100%;height:auto}</style><article>'
      + images.map(([label, file]) => `<section><strong>${label}</strong><img src="${src(file)}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${pane}-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
