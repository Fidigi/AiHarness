const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x = 0) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px top no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1250, height: 980 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const read = 'empty-side-family-';
  const rows = [['fr-320-light', 320, 480], ['en-390-dark', 390, 285]].map(([profile, width, height]) => `<div class="row">${
    tile(`${profile}: covered Family`, `before/${read}${profile}.png`, width, height)}${
    tile(`${profile}: Family visible`, `after/${read}${profile}.png`, width, height)}${
    tile(`${profile}: exact family navigation`, `after/${read}${profile}-open.png`, width, height)}</div>`);
  await page.setContent(css + '<article>' + rows.join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
