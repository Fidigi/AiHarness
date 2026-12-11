const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const image = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1100, height: 500 } });
  const sources = [['Pinned Pi Web: main chat, online', 'pi-mobile.png'], ['AiHarness before: disabled Delete wraps', 'before/fr-320-light.png'], ['AiHarness after: Send / Stop on one row', 'after/fr-320-light.png']];
  await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .crop{width:320px;height:340px;background-position:right bottom}</style><article>' + sources.map(([label, file]) => `<section><strong>${label}</strong><div class="crop" style="background-image:url(${image(file)})"></div></section>`).join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
