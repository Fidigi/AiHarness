const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, top = 0, left = 0) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${left}px -${top}px no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1220, height: 1100 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const rows = [['fr-320-light', 320], ['en-390-dark', 390]].map(([profile, width]) => {
    const scene = `progress-target-${profile}`;
    return `<div class="row">${tile(`${profile}: before`, `before/${scene}-closed.png`, width, 460, 110)}${
      tile('After: folded, larger target', `after/${scene}-closed.png`, width, 460, 110)}${
      tile('After: precise reported details', `after/${scene}.png`, width, 460, 110)}</div>`;
  });
  await page.setContent(css + '<article>' + rows.join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair.png' });
  const desktop = [tile('Pinned Pi Web: questionnaire process rows', 'pi-tool.png', 575, 420, 374, 400),
    tile('AiHarness: expanded generic report, then plain reply', 'after/progress-target-en-1440-light.png', 570, 500, 198, 300)];
  await page.setContent(css + '<article><div class="row">' + desktop.join('') + '</div></article>');
  await page.locator('article').screenshot({ path: '/tmp/pair-desktop.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
