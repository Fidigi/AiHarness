const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const panel = (label, file, width, height, y) => `<section><strong>${label}</strong><div style="width:${width}px;height:${height}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) left -${y}px no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const style = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{display:flex;flex-direction:column}</style>';
  const before = 'ac3bb955-dock-review/dock-', after = 'e5b77edb-dock-review/dock-';
  const cases = [
    ['dock', true, [['Desktop before: 20 px gutter', `${before}en-1440-light-open.png`, 959, 152, 482],
      ['Desktop after: same edge as the sidebar', `${after}en-1440-light-open.png`, 959, 152, 482],
      ['959 px before: empty space reserved for an absent sidebar', `${before}en-1440-light-959.png`, 959, 152, 482],
      ['959 px after: terminal uses the chat column', `${after}en-1440-light-959.png`, 959, 152, 482]]],
    ['mobile', false, [['Before: focus lost', `${before}fr-320-light-hidden.png`, 320, 525, 0],
      ['Intermediate: focus behind Files', 'bf91d7cd-display/dock-fr-320-light-hidden.png', 320, 525, 0],
      ['After: original control position', `${after}fr-320-light-hidden.png`, 320, 525, 0]]],
  ];
  for (const [name, vertical, data] of cases) {
    await page.setContent(style + `<article class="${vertical ? 'column' : ''}">` + data.map(args => panel(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${name}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
