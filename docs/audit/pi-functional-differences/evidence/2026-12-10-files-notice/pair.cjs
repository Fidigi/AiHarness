const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  for (const [profile, width] of [['fr-320-light', 320], ['en-390-dark', 390], ['fr-native-200', 650]]) {
    const inputs = [
      ...(profile === 'fr-320-light' ? [['Pinned Pi Web: online Preview', 'pi-files.png', 390]] : []),
      ['Before: notice overlays reading actions', `before/${profile}.png`, width],
      ['After: distinct status row', `after/${profile}.png`, width],
    ];
    await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} img{display:block;height:auto}</style><article>'
      + inputs.map(([label, file, width]) => `<section><strong>${label}</strong><img width="${width}" src="data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
