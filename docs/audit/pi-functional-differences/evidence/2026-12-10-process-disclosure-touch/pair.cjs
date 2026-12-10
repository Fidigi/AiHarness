const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, y = 0) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) left -${y}px no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const rows = [['light', 320, 'FR'], ['dark', 390, 'EN']].map(([theme, width, locale]) => {
    const scene = `process-mobile-${theme}`;
    return `<div class="row">${tile(`${locale} ${width}px: before`, `before/${scene}-closed.png`, width, 460, 240)}${
      tile('After: folded process', `after/${scene}-closed.png`, width, 460, 240)}${
      tile('After: result open', `after/${scene}.png`, width, 460, 240)}</div>`;
  });
  await page.setContent(css + '<article>' + rows.join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
