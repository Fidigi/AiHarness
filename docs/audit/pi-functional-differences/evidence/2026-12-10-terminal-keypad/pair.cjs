const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, top) => `<section><strong>${label}</strong><div style="width:${w}px;height:116px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) left -${top}px no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 820, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const rows = [
    ['FR 320 px', 'file-dock-fr-320-light.png', 320, 728],
    ['EN 390 px, light app / dark terminal', 'terminal-controls-en-dark-390-chromium-linux.png', 390, 290],
    ['FR 390 px, dark app / light terminal', 'terminal-controls-fr-light-390-chromium-linux.png', 390, 290],
  ].map(([label, file, w, top]) => `<div class="row">${tile(`${label}: before`, `before/${file}`, w, top)}${tile(`${label}: after`, `after/${file}`, w, top)}</div>`);
  await page.setContent(css + '<article>' + rows.join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
