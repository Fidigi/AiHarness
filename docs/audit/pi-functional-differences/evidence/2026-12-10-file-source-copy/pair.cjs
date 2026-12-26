const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x, y) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px -${y}px no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{display:flex;flex-direction:column}</style>';
  const before = '97a949ca-display/file-source-copy-', after = '72f5452c-display/file-source-copy-';
  const comparisons = [
    ['desktop', true, [['Pinned Pi Web: Preview, utilities in the header', 'pi-files.png', 605, 126, 835, 0],
      ['AiHarness before: denied clipboard, no footer feedback', `${before}en-1440-light.png`, 520, 92, 920, 808],
      ['AiHarness after: refusal stays beside the original action', `${after}en-1440-light.png`, 520, 92, 920, 808]]],
    ['mobile', false, [['FR 320 px before denial feedback', `${before}fr-320-light.png`, 320, 220, 0, 624],
      ['FR 320 px after denied action', `${after}fr-320-light.png`, 320, 220, 0, 624]]],
  ];
  for (const [name, vertical, profiles] of comparisons) {
    await page.setContent(css + `<article class="${vertical ? 'column' : ''}">` + profiles.map(args => tile(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
