const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const image = file => 'data:image/png;base64,' + readFileSync('/tmp/inputs/' + file).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1250, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} img{display:block}</style>';
  for (const profile of ['fr-320-light', 'en-390-dark']) {
    const inputs = [
      ['Pinned Pi Web: conversation without a map', 'pi-online.png'],
      ['Before: denser entries and small controls', `before/${profile}.png`],
      ['After: distinct 44 px targets', `after/${profile}.png`],
    ];
    await page.setContent(css + '<article>' + inputs.map(([label, file]) => `<section><strong>${label}</strong><img src="${image(file)}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  for (const profile of ['desktop-dark', 'desktop-light', 'tablet-dark', 'tablet-light', 'mobile-dark', 'mobile-light']) {
    const changes = await page.evaluate(async images => {
      const buffers = await Promise.all(images.map(async src => {
        const img = new Image(); img.src = src; await img.decode();
        const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
        const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height);
      }));
      const [a, b] = buffers;
      if (a.width !== b.width || a.height !== b.height) throw new Error('Unmatched capture size');
      let changed = 0;
      const bounds = [a.width, a.height, -1, -1];
      for (let i = 0; i < a.data.length; i += 4) {
        if (a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2] && a.data[i + 3] === b.data[i + 3]) continue;
        const x = (i / 4) % a.width, y = Math.floor(i / 4 / a.width);
        changed++;
        bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
      }
      return { changed, bounds: changed ? bounds : null };
    }, ['before', 'after'].map(state => image(`historical/${state}/${profile}.png`)));
    console.log(JSON.stringify({ profile, ...changes }));
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
