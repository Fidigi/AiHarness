const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const img = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1640, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .crop{width:472px;height:345px;background-position:right bottom}</style>';
  for (const profile of ['en-1440-light','fr-1440-dark']) {
    const inputs = [['Pinned Pi Web: online side pane', 'pi-side.png'], ['Before: notice covers the footer', `before/${profile}.png`], ['After: status below both editors', `after/${profile}.png`]];
    await page.setContent(css + '<article>' + inputs.map(([label, file]) => `<section><strong>${label}</strong><div class="crop" style="background-image:url(${img(file)})"></div></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
