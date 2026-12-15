const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) left top no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1210, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const rows = [['fr-320-light', 320, 'pi-light.png'], ['en-390-dark', 390, 'pi-dark.png']].map(([profile, width, reference]) => {
    const image = `message-touch-${profile}.png`;
    return `<div class="row">${tile('Pi Web: idle reading reference', reference, 390, 400)}${tile(`${profile}: before`, `before/${image}`, width, 400)}${tile(`${profile}: after`, `after/${image}`, width, 400)}</div>`;
  });
  await page.setContent(css + '<article>' + rows.join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
