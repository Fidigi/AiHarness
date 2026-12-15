const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x, y) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px -${y}px no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{flex-direction:column}</style>';
  const before = 'b653258d-display/pane-hierarchy-', after = '73910639-display/pane-hierarchy-';
  const comparisons = [
    ['desktop', true, [['Pinned Pi Web: side request and reply (inherited history cropped)', 'pi-side.png', 605, 300, 835, 426],
      ['AiHarness before: flat left-aligned messages', `${before}en-1440-light-side.png`, 425, 360, 1015, 108],
      ['AiHarness after: distinct request, plain response', `${after}en-1440-light-side.png`, 425, 360, 1015, 108]]],
    ['mobile', false, [['FR 320 px before', `${before}fr-320-light-side.png`, 320, 458, 0, 166],
      ['FR 320 px after', `${after}fr-320-light-side.png`, 320, 458, 0, 166]]],
  ];
  for (const [name, vertical, profiles] of comparisons) {
    await page.setContent(css + `<article class="${vertical ? 'column' : ''}">` + profiles.map(args => tile(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
