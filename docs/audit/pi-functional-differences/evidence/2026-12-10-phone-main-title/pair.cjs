const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) left top no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const rows = [
    ['FR 320 px', 'phone-title-fr-320-light.png', 320, 'pi-light.png'],
    ['EN 390 px', 'phone-title-en-390-dark.png', 390, 'pi-dark.png'],
  ].map(([label, file, width, reference]) => `<div class="row">${tile('Pi Web: idle history reference', reference, 390, 240)}${tile(`${label}: before`, `before/${file}`, width, 240)}${tile(`${label}: after`, `after/${file}`, width, 240)}</div>`);
  await page.setContent(css + '<article>' + rows.join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
