const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('/app/node_modules/playwright-core/lib/utilsBundle');
const root = process.argv[2];
const names = fs.readdirSync(path.join(root, 'before')).filter(name => name.endsWith('.png'));
const changed = new Map();
const read = (dir, name) => PNG.sync.read(fs.readFileSync(path.join(root, dir, name)));
for (const name of names) {
  const a = read('before', name), b = read('after', name);
  const sameSize = a.width === b.width && a.height === b.height;
  if (sameSize && a.data.equals(b.data)) continue;
  let diff = null;
  if (sameSize) {
    let count = 0, left = a.width, top = a.height, right = 0, bottom = 0;
    for (let i = 0; i < a.width * a.height; i++) {
      if (a.data.readUInt32LE(4 * i) === b.data.readUInt32LE(4 * i)) continue;
      const x = i % a.width, y = Math.floor(i / a.width);
      count++; left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
    }
    diff = { count, left, top, right, bottom };
  }
  console.log(name, `${a.width}x${a.height} -> ${b.width}x${b.height}`, JSON.stringify(diff));
  changed.set(name, [a, b]);
}
for (const theme of ['light', 'dark']) {
  const pairs = [...changed].filter(([name]) => name.includes(`mobile-${theme}`)).map(([, pair]) => pair);
  if (!pairs.length) continue;
  const width = Math.max(...pairs.flat().map(png => png.width));
  const height = pairs.reduce((sum, pair) => sum + Math.max(...pair.map(png => png.height)) + 12, 0);
  const sheet = new PNG({ width: width * 2 + 12, height });
  sheet.data.fill(255);
  let y = 0;
  for (const [a, b] of pairs) {
    for (const [image, left] of [[a, 0], [b, width + 12]]) {
      for (let row = 0; row < image.height; row++) {
        image.data.copy(sheet.data, 4 * (sheet.width * (y + row) + left),
          4 * image.width * row, 4 * image.width * (row + 1));
      }
    }
    y += Math.max(a.height, b.height) + 12;
  }
  fs.writeFileSync(path.join(root, `${theme}.png`), PNG.sync.write(sheet));
}
console.log(`Changed: ${changed.size} of ${names.length}`);
