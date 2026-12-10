const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px top no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1300, height: 920 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const before = '487e51ad-display/file-dock-', after = 'bf073877-display/file-dock-';
  const comparisons = [
    ['tablet', [['959 px before: Files covers terminal actions', `${before}en-959-light.png`, 569, 650, 390],
      ['959 px after: both control rows visible', `${after}en-959-light.png`, 569, 650, 390]]],
    ['mobile', [['Pinned Pi Web: reader only (no terminal)', 'pi-files.png', 390, 844, 0],
      ['FR 320 px before: terminal fully covered', `${before}fr-320-light.png`, 320, 844, 0],
      ['FR 320 px after: both panels reachable', `${after}fr-320-light.png`, 320, 844, 0]]],
  ];
  for (const [name, profiles] of comparisons) {
    await page.setContent(css + '<article>' + profiles.map(args => tile(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
