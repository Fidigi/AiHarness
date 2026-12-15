const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const src = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  for (const profile of ['en-820-dark', 'fr-820-light']) {
    const images = [['Pinned Pi Web: online side pane, unmatched width', 'pi-side.png'],
      ['Before: disabled Delete adds a row', `before/${profile}.png`], ['After: Send, Stop and disabled Delete', `after/${profile}.png`]];
    await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .crop{width:412px;height:228px;background-position:right bottom}</style><article>'
      + images.map(([label, file]) => `<section><strong>${label}</strong><div class="crop" style="background-image:url(${src(file)})"></div></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
