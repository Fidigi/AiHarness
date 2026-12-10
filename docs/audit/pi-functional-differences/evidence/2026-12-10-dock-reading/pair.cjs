const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1240, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} img{display:block}</style>';
  for (const [profile, title, pi] of [['fr-320-light', 'FR 320 px', true], ['en-390-dark', 'EN 390 px', false]]) {
    const profiles = [
      ...(pi ? [['Pinned Pi Web: Preview, no PTY', 'pi-files.png']] : []),
      [`${title}: equal split clips source`, `4c736cd7-display/file-dock-${profile}.png`],
      [`${title}: more source, same PTY`, `7fecf31d-display/file-dock-${profile}.png`],
    ];
    await page.setContent(css + '<article>' + profiles.map(([label, file]) => `<section><strong>${label}</strong><img src="data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
