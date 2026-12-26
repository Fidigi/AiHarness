const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const image = file => 'data:image/png;base64,' + readFileSync('/tmp/inputs/' + file).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:8px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} img{display:block}</style>';
  for (const [phase, files] of [
    ['root', [['Pinned Pi Web: online reading, no viewport reduction', 'pi-online.png'], ['Previous integrated reference', 'before/root-en-light.png'], ['Current: inline Send, real Server', 'after/root-en-light.png']]],
    ['mcp', [['EN/light, same reference', 'after/mcp-en-light.png'], ['FR/dark, localized review', 'after/mcp-fr-dark.png']]],
  ]) {
    await page.setContent(css + '<article>' + files.map(([label, file]) => `<section><strong>${label}</strong><img src="${image(file)}"></section>`).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/pair-${phase}.png` });
  }
  const comparison = await page.evaluate(async images => {
    const read = async src => {
      const image = new Image(); image.src = src; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, canvas.width, canvas.height);
    };
    const [a, b] = await Promise.all(images.map(read));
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
    return { width: a.width, height: a.height, changed, bounds: changed ? bounds : null };
  }, ['adopted.png', 'after/root-en-light.png'].map(image));
  console.log(JSON.stringify(comparison));
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
