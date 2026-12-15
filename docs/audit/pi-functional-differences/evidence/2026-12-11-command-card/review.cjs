const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const src = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1660, height: 920 } });
  for (const [profile, width] of [['desktop-light',520],['desktop-dark',520],['tablet-light',452],['tablet-dark',452],['mobile-light',390],['mobile-dark',390],['fr-mobile-light',320]]) {
    const form = profile === 'fr-mobile-light' ? 'mobile-light' : profile;
    const kind = form.split('-')[0] === 'tablet' ? form.replace('tablet','desktop') : form;
    const images = [['Pinned Pi Web: online reading, no matching controls', `pi-${kind}.png`],
      [profile.startsWith('fr-') ? 'Same product before the command fix' : 'Previous AiHarness reference', `before/${profile}.png`],
      ['Candidate: independent command and model targets', `after/${profile}.png`]];
    await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:13px sans-serif;padding:6px} img{display:block;width:100%;height:auto}</style><article>'
      + images.map(([label, file]) => `<section style="width:${width}px"><strong>${label}</strong><img src="${src(file)}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
