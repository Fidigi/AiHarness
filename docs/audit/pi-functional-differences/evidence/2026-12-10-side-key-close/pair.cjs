const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px bottom no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{flex-direction:column}</style>';
  const before = 'fde300d4-display/side-key-close-', after = 'b653258d-display/side-key-close-';
  const comparisons = [
    ['desktop', true, [['Pinned Pi Web: returned to parent with side draft still open', 'pi-returned.png', 1180, 170, 260],
      ['AiHarness before: keyboard Close lost focus', `${before}en-1440-light.png`, 1180, 170, 260],
      ['AiHarness after: keyboard Close returns focus to parent draft', `${after}en-1440-light.png`, 1180, 170, 260]]],
    ['mobile', false, [['FR 320 px before Close handoff', `${before}fr-320-light.png`, 320, 188, 0],
      ['FR 320 px after keyboard Close', `${after}fr-320-light.png`, 320, 188, 0]]],
  ];
  for (const [name, vertical, profiles] of comparisons) {
    await page.setContent(css + `<article class="${vertical ? 'column' : ''}">` + profiles.map(args => tile(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
