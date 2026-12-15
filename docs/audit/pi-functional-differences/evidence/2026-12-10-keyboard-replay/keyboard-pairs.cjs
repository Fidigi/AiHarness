const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const img = file => 'data:image/png;base64,' + readFileSync('/tmp/inputs/' + file).toString('base64');
const cell = ([label, file]) => `<section><strong>${label}</strong><img src="${img(file)}"></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} img{display:block}</style>';
  for (const [phase, theme] of [['expanded', 'dark'], ['collapsed', 'light']]) {
    const file = `keyboard-${phase}-mobile-${theme}-chromium-linux.png`;
    const profiles = [
      ['Pinned Pi Web: online reading, no viewport reduction', 'pi-online.png'],
      [`Previous AiHarness ${phase} reference`, `before/${file}`],
      ['Current AiHarness keyboard review', `after/${file}`],
    ];
    await page.setContent(css + '<article>' + profiles.map(cell).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${phase}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
