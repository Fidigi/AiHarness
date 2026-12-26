const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px top no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{flex-direction:column}</style>';
  const before = '73910639-display/side-tab-', after = '487e51ad-display/side-tab-';
  const comparisons = [
    ['desktop', true, [['Pinned Pi Web: one side tab in the shared host', 'pi-side.png', 605, 180, 835],
      ['AiHarness before: wrapped titles, selected partly hidden', `${before}en-1440-light.png`, 425, 255, 1015],
      ['AiHarness after: selected member with fixed Close tab and New', `${after}en-1440-light.png`, 425, 255, 1015]]],
    ['mobile', false, [['FR 320 px before', `${before}fr-320-light.png`, 320, 280, 0],
      ['FR 320 px after', `${after}fr-320-light.png`, 320, 280, 0]]],
  ];
  for (const [name, vertical, profiles] of comparisons) {
    await page.setContent(css + `<article class="${vertical ? 'column' : ''}">` + profiles.map(args => tile(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
