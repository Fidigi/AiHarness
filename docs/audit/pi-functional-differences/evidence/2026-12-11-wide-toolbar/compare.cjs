const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const data = path => 'data:image/png;base64,' + readFileSync('/tmp/inputs/' + path).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage();
  for (const profile of ['fr-1024-light', 'en-1180-dark', 'en-1440-light', 'fr-1440-dark']) {
    console.log(profile, await page.evaluate(async (sources) => {
      const [a, b] = await Promise.all(sources.map(async src => {
        const image = new Image(); image.src = src; await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
        const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height);
      }));
      let changed = 0, upperRightChanged = 0, l = a.width, r = -1, t = a.height, btm = -1;
      for (let i = 0; i < a.data.length; i += 4) {
        if ([0, 1, 2, 3].every(j => a.data[i + j] === b.data[i + j])) continue;
        changed++; const x = i / 4 % a.width, y = Math.floor(i / 4 / a.width);
        if (x >= 760 && y < 44) upperRightChanged++;
        l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); btm = Math.max(btm, y);
      }
      return { changed, upperRightChanged, bounds: changed ? [l, t, r, btm] : null };
    }, ['before', 'after'].map(state => data(`${state}/${profile}.png`))));
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
