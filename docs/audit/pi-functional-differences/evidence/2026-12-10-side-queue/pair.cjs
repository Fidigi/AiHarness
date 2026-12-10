const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const panel = (label, file, width, x) => `<section><strong>${label}</strong><div style="width:${width}px;height:230px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px bottom no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const style = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{display:flex;flex-direction:column}</style>';
  const before = 'e5b77edb-display/side-queue-', after = '96d9301a-display/side-queue-';
  const cases = [
    ['desktop', true, [['Pinned Pi Web side pane: idle draft', 'pi-side.png', 605, 835],
      ['AiHarness before: active tool, same seeded draft', `${before}en-1440-light.png`, 425, 1015],
      ['AiHarness after: live counts below existing status', `${after}en-1440-light.png`, 425, 1015]]],
    ['mobile', false, [['FR 320 px before', `${before}fr-320-light.png`, 320, 0],
      ['FR 320 px after', `${after}fr-320-light.png`, 320, 0]]],
  ];
  for (const [name, vertical, data] of cases) {
    await page.setContent(style + `<article class="${vertical ? 'column' : ''}">` + data.map(args => panel(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
