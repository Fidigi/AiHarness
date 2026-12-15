const { chromium } = require('/app/node_modules/playwright');
const { readFileSync, writeFileSync } = require('node:fs');
const data = path => 'data:image/png;base64,' + readFileSync('/tmp/inputs/' + path).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage();
  for (const profile of ['desktop-light', 'desktop-dark', 'tablet-light', 'tablet-dark', 'mobile-light', 'mobile-dark']) {
    const pair = await page.evaluate(async (sources) => {
      const [old, current] = await Promise.all(sources.map(async src => {
        const image = new Image(); image.src = src; await image.decode(); return image;
      }));
      const width = Math.min(660, old.width), height = Math.round(width * old.height / old.width);
      const canvas = Object.assign(document.createElement('canvas'), { width: width * 2 + 12, height: height + 24 });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#222'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif';
      ctx.fillText('Historical reference', 6, 17); ctx.fillText('Docker proposal', width + 18, 17);
      ctx.drawImage(old, 0, 24, width, height); ctx.drawImage(current, width + 12, 24, width, height);
      return canvas.toDataURL('image/png').split(',')[1];
    }, ['before', 'after'].map(state => data(`${state}/session-info-${profile}-chromium-linux.png`)));
    writeFileSync(`/tmp/pair-${profile}.png`, Buffer.from(pair, 'base64'));
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
