const { chromium } = require('/app/node_modules/playwright');
const { readFileSync } = require('node:fs');
const tile = (label, file, w, h, x, y) => `<section><strong>${label}</strong><div style="width:${w}px;height:${h}px;background:url(data:image/png;base64,${readFileSync('/tmp/inputs/' + file).toString('base64')}) -${x}px -${y}px no-repeat"></div></section>`;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const css = '<style>body{margin:0;background:#e8ebee} article{padding:8px;width:max-content} .row{display:flex;gap:6px;margin-bottom:6px} section{background:white} strong{display:block;font:14px sans-serif;padding:6px}</style>';
  const native = [];
  for (const locale of ['en', 'fr']) for (const [phase, label] of [['before', 'before: focus lost on Escape'], ['after', 'after: visible Files focus after Escape']]) {
    native.push(`<div class="row">${tile(`${locale.toUpperCase()} native 200% ${label}`, `${phase}/${locale}-closed-200.png`, 1264, 104, 18, 152)}</div>`);
  }
  await page.setContent(css + '<article>' + native.join('') + '</article>');
  await page.locator('article').screenshot({ path: '/tmp/pair-native.png' });
  await page.setContent(css + '<article><div class="row">' + [
    tile('Pinned Pi Web: phone file viewer', 'pi-files.png', 390, 844, 0, 0),
    tile('FR 320 px: after Escape (before fix)', 'before/files-escape-fr-320-light.png', 320, 844, 0, 0),
    tile('FR 320 px: after Escape (candidate)', 'after/files-escape-fr-320-light.png', 320, 844, 0, 0),
  ].join('') + '</div></article>');
  await page.locator('article').screenshot({ path: '/tmp/pair-mobile.png' });
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
