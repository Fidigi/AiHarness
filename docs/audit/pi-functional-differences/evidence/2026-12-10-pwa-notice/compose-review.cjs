const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const image = file => 'data:image/png;base64,' + readFileSync('/tmp/inputs/' + file).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1220, height: 900 } });
  for (const [profile, title, pi] of [['fr-320-light', 'FR 320 px', true], ['en-390-dark', 'EN 390 px', false]]) {
    const inputs = [
      ...(pi ? [['Pinned Pi Web: online reading, no status notice', 'pi-online.png']] : []),
      [`${title}: overlay covers the composer`, `before/${profile}.png`],
      [`${title}: full-width notice below controls`, `after/${profile}.png`],
    ];
    await page.setContent('<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} img{display:block}</style><article>'
      + inputs.map(([label, file]) => `<section><strong>${label}</strong><img src="${image(file)}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${profile}.png` });
  }
  for (const profile of ['en-1440-light', 'fr-1440-dark']) {
    const differences = await page.evaluate(async images => {
      const read = async src => {
        const image = new Image(); image.src = src; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, canvas.width, canvas.height);
      };
      const [a, b] = await Promise.all(images.map(read));
      if (a.width !== b.width || a.height !== b.height) throw new Error('Unmatched capture size');
      let changed = 0, xMin = a.width, yMin = a.height, xMax = -1, yMax = -1;
      for (let i = 0; i < a.data.length; i += 4) {
        if (a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2] && a.data[i + 3] === b.data[i + 3]) continue;
        changed++;
        const x = (i / 4) % a.width, y = Math.floor(i / 4 / a.width);
        xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
        yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
      }
      return { changed, bounds: changed ? [xMin, yMin, xMax, yMax] : null };
    }, ['before', 'after'].map(state => image(`${state}/${profile}.png`)));
    console.log(JSON.stringify({ profile, ...differences }));
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
