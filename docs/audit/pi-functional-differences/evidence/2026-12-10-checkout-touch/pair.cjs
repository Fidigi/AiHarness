const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const src = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  for (const [profile, width] of [['fr-320-light', 320], ['en-390-dark', 390]]) {
    const inputs = [['Pinned Pi Web: desktop Files menu (crop)', 'pi-worktree.png', 260],
      ['Before: 36 px high checkout row', `before/${profile}.png`, width], ['After: distinct 44 px controls', `after/${profile}.png`, width]];
    await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} div.crop{height:400px;background-repeat:no-repeat}</style><article>'
      + inputs.map(([label, file, width]) => `<section><strong>${label}</strong><div class="crop" style="width:${width}px;background-image:url(${src(file)});background-position:0 ${file === 'pi-worktree.png' ? '-380px' : '0'}"></div></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
