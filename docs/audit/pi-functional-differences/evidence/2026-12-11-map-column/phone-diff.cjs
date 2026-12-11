const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const img = file => 'data:image/png;base64,' + readFileSync(`/tmp/inputs/${file}`).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage();
  for (const [profile, map] of [['fr-320-light',[34,103,314,656]], ['en-390-dark',[104,103,384,668]]]) {
    console.log(profile, await page.evaluate(async ({ sources, map }) => {
      const [a, b] = await Promise.all(sources.map(async src => {
        const image = new Image(); image.src = src; await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
        const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      }));
      let changed = 0, mapChanged = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        if ([0,1,2,3].some(j => a.data[i + j] !== b.data[i + j])) {
          changed++; const x = i / 4 % a.width, y = Math.floor(i / 4 / a.width);
          if (x >= map[0] && y >= map[1] && x < map[2] && y < map[3]) mapChanged++;
        }
      }
      return { changed, mapChanged };
    }, { sources: ['localized-before','localized-after'].map(state => img(`${state}/${profile}.png`)), map }));
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
