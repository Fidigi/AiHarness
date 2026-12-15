const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const img = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .crop{width:567px;height:844px;background-position:right bottom;background-size:auto 844px} img{display:block}</style>';
  for (const [profile, width] of [['fr-320-light', 320], ['en-390-dark', 390]]) {
    await page.setContent(css + `<article><section><strong>Pinned Pi Web: online desktop side pane (crop)</strong><div class="crop" style="background-image:url(${img('pi-side.png')})"></div></section>`
      + [['Before: status covers side actions', 'before'], ['After: separate status row', 'after']].map(([label, state]) =>
        `<section><strong>${label}</strong><img width="${width}" src="${img(`${state}/${profile}.png`)}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
