const { chromium } = require('/app/node_modules/playwright');
const { readdirSync, readFileSync } = require('node:fs');
const input = '/tmp/inputs/';
const panel = (label, file, width, height, x = 0, y = 0) => {
  const png = readFileSync(input + file);
  return `<section><strong>${label}</strong><div style="width:${width || png.readUInt32BE(16)}px;height:${height}px;background:url(data:image/png;base64,${png.toString('base64')}) -${x}px -${y}px no-repeat"></div></section>`;
};
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const style = '<style>body{margin:0;background:#e8ebee} article{display:flex;gap:6px;padding:8px;width:max-content} section{background:white} strong{display:block;font:14px sans-serif;padding:6px} .column{display:flex;flex-direction:column} .row{display:flex;gap:6px}</style>';
  const before = '96d9301a-display/reader-', after = 'b2781d47-display/reader-';
  const cases = [
    ['pair-desktop', true, [['Pinned Pi Web (Preview)', 'pi-desktop.png', 605, 270, 835],
      ['AiHarness before (same README, Preview)', `${before}en-1440-light.png`, 520, 270, 920],
      ['AiHarness after (same fixture and focus)', `${after}en-1440-light.png`, 520, 270, 920]]],
    ['pair-mobile', false, [['Pinned Pi Web EN 390 px', 'pi-mobile.png', 390, 408],
      ['Before, FR 320 px, maximized', `${before}fr-320-light-maximized.png`, 320, 408],
      ['After, FR 320 px, maximized', `${after}fr-320-light-maximized.png`, 320, 408]]],
  ];
  for (const [name, vertical, data] of cases) {
    await page.setContent(style + `<article class="${vertical ? 'column' : ''}">` + data.map(args => panel(...args)).join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/${name}.png` });
  }
  const files = readdirSync(input + 'review-after');
  for (const family of ['reader-touch', 'reader-source', 'reader-colors', 'file-previews', 'workspace-files-mobile', 'workspace-files-desktop']) {
    const rows = files.filter(file => file.startsWith(family)).map(file => {
      const mobile = family === 'workspace-files-mobile', desktop = family === 'workspace-files-desktop';
      return '<div class="row">' + ['before', 'after'].map(state => panel(`${state}: ${file.replace('-chromium-linux.png','')}`,
        `review-${state}/${file}`, desktop ? 520 : 0, mobile ? 395 : 300, desktop ? 920 : 0, mobile ? 350 : 0)).join('') + '</div>';
    });
    await page.setContent(style + '<article class="column">' + rows.join('') + '</article>');
    await page.locator('article').screenshot({ path: `/tmp/review-${family}.png` });
  }
  for (const theme of ['dark', 'light']) {
    const sources = ['before', 'after'].map(state => readFileSync(`${input}review-${state}/workspace-files-desktop-${theme}-chromium-linux.png`).toString('base64'));
    const result = await page.evaluate(async data => {
      const buffers = await Promise.all(data.map(async base64 => {
        const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, 916, image.height).data;
      }));
      let changed = 0;
      for (let i = 0; i < buffers[0].length; i += 4) {
        if ([0, 1, 2, 3].some(channel => buffers[0][i + channel] !== buffers[1][i + channel])) changed++;
      }
      return changed;
    }, sources);
    console.info(`${theme}: ${result} changed pixels outside reader and divider (x=0..915)`);
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
