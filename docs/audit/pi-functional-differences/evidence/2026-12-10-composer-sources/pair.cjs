const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const files = '/tmp/inputs/';
const panel = (label, file, width, height, bottom) => `<section><strong>${label}</strong><div style="width:${width}px;height:${height}px;background:url(data:image/png;base64,${readFileSync(files + file).toString('base64')}) ${width === 1020 ? '78%' : 'center'} ${bottom} no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 590 } });
  const style = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{display:flex;flex-direction:column}</style>';
  const desktop = [['Pinned Pi Web (EN, held run)','pi-ongoing.png'],['AiHarness before (EN, held run, draft focused)','86083964-display/composer-sources-en-1440-light.png'],['AiHarness after (same fixture and focus)','ac3bb955-display/composer-sources-en-1440-light.png']];
  const mobile = [['Pinned Pi Web (EN, idle, More closed)','pi-mobile.png',390],['AiHarness before (FR 320 px, More open)','86083964-display/composer-sources-fr-320-light-open.png',320],['AiHarness after (FR 320 px, More open)','ac3bb955-display/composer-sources-fr-320-light-more.png',320]];
  for (const [name, data, vertical] of [['desktop', desktop, true],['mobile', mobile, false]]) {
    await page.setContent(style + `<article class="${vertical ? 'column' : ''}">` + data.map(([label, file, width]) => panel(label, file, vertical ? 1020 : width, vertical ? 154 : 490, 'bottom')).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
