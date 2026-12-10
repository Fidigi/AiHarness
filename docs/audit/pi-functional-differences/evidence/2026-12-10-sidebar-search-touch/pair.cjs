const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  for (const [profile, width] of [['fr-320-light', 320], ['en-390-dark', 390]]) {
    const inputs = [['Pinned Pi Web: desktop sidebar crop', 'pi-sidebar.png', 260],
      ['Before: 32 px Refresh', `before/${profile}.png`, width], ['After: distinct 44 px controls', `after/${profile}.png`, width]];
    await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .crop{height:470px;background-repeat:no-repeat}</style><article>'
      + inputs.map(([label, file, w]) => `<section><strong>${label}</strong><div class="crop" style="width:${w}px;background-image:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')})"></div></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  for (const profile of ['en-1440-light', 'fr-1440-dark']) {
    const images = ['before', 'after'].map(state => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${state}/${profile}.png`).toString('base64'));
    const counts = await page.evaluate(async images => {
      const buffers = await Promise.all(images.map(async source => {
        const img = new Image(); img.src = source; await img.decode();
        const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
        const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height);
      }));
      const [a, b] = buffers;
      if (a.width !== b.width || a.height !== b.height) throw new Error('Unmatched capture size');
      let sidebar = 0, searchBand = 0, rest = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        if (a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2] && a.data[i + 3] === b.data[i + 3]) continue;
        const x = (i / 4) % a.width, y = Math.floor(i / 4 / a.width);
        if (x < 260) {
          sidebar++;
          if (y >= 171 && y < 220) searchBand++;
        } else rest++;
      }
      return { sidebar, searchBand, rest };
    }, images);
    console.log(JSON.stringify({ profile, ...counts }));
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
