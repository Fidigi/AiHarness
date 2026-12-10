const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x = 0, y = 0) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px -${y}px no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1240, height: 1000 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const mobile = [
    tile('Pinned Pi Web: idle reply and code', 'pi-mobile.png', 390, 626),
    tile('Historical AiHarness tail (673 px)', 'old/reading-mobile-dark-chromium-linux.png', 390, 673),
    tile('Current AiHarness tail (626 px)', 'new/reading-mobile-dark-chromium-linux.png', 390, 626),
  ];
  const desktop = [
    tile('Pinned Pi Web: idle reading hierarchy', 'pi-desktop.png', 388, 590, 450),
    tile('Historical AiHarness tail, left crop', 'old/reading-desktop-dark-chromium-linux.png', 388, 580, 80, 110),
    tile('Current AiHarness tail, left crop', 'new/reading-desktop-dark-chromium-linux.png', 388, 580, 80, 110),
  ];
  for (const [name, tiles] of [['phone', mobile], ['desktop', desktop]]) {
    await page.setContent(css + `<article><div class="row">${tiles.join('')}</div></article>`);
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
