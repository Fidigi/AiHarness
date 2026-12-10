const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px top no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{display:flex;flex-direction:column}</style>';
  const before = '72f5452c-display/family-side-', after = 'final-display/family-side-';
  const comparisons = [
    ['desktop', true, [['Pinned Pi Web: existing side conversation in shared tab strip', 'pi-side.png', 605, 178, 835],
      ['AiHarness before: no side pane action in the family', `${before}en-1440-light.png`, 765, 262, 590],
      ['AiHarness after: named shortcut and unchanged Stop', `${after}en-1440-light.png`, 765, 262, 590]]],
    ['mobile', false, [['FR 320 px before', `${before}fr-320-light.png`, 320, 350, 0],
      ['FR 320 px shortcut', `${after}fr-320-light.png`, 320, 350, 0],
      ['FR 320 px empty pane, focused Close', `${after}fr-320-light-open.png`, 320, 350, 0]]],
  ];
  for (const [name, vertical, profiles] of comparisons) {
    await page.setContent(css + `<article class="${vertical ? 'column' : ''}">` + profiles.map(args => tile(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
