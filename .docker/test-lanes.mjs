import { globSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const manifest = JSON.parse(readFileSync(new URL('./test-lanes.json', import.meta.url), 'utf8'));

export function partition(lanes, expected) {
  const files = Object.values(lanes).flatMap(lane => lane.files), sorted = [...expected].sort();
  if (!files.length || files.some(file => typeof file !== 'string' || path.isAbsolute(file)
    || file.split('/').some(part => !part || part === '.' || part === '..'))
    || new Set(files).size !== files.length || files.length !== expected.length
    || [...files].sort().some((file, index) => file !== sorted[index])) {
    throw new Error('Test lane manifest has missing, duplicate, stale or unsafe files.');
  }
  return lanes;
}

export function vitestLanes(test, root = process.cwd()) {
  const expected = [...globSync(test.include, { cwd: root, exclude: test.exclude })].sort();
  return partition(manifest.vitest, expected);
}

export function otherLanes(root = process.cwd()) {
  partition(manifest.node, [...globSync(['.docker/**/*.test.mjs', 'scripts/*.test.mjs', 'demo/tests/*.test.mjs'], { cwd: root })]);
  const browser = Object.entries(manifest.browser).flatMap(([owner, lane]) => lane.files.map(file => ({ owner, file })));
  const byFile = new Map();
  for (const { owner, file } of browser) {
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push(owner);
  }
  const repeated = [...byFile].filter(([, owners]) => owners.length > 1)
    .map(([file, owners]) => ({ file, owners: [...owners].sort() })).sort((a, b) => a.file.localeCompare(b.file));
  const declared = manifest.browserRepetitions.map(({ file, owners }) => ({ file, owners: [...owners].sort() }))
    .sort((a, b) => a.file.localeCompare(b.file));
  if (JSON.stringify(repeated) !== JSON.stringify(declared)) throw new Error('Undeclared or stale browser host repetition.');
  partition({ browser: { files: [...byFile.keys()] } }, [...globSync(['e2e/**/*.spec.ts', 'e2e/**/*.browser.ts'], { cwd: root })]);
  partition(manifest.desktop, [...globSync('tests/desktop-accessibility/*.spec.ts', { cwd: root })]);
  return manifest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const [operation, lane, ...extra] = process.argv.slice(2);
    otherLanes();
    if (operation === 'list' && !lane) console.log(JSON.stringify(manifest, null, 2));
    else if (operation === 'node' && manifest.node[lane] && !extra.length) {
      const child = spawn(process.execPath, ['--test', ...manifest.node[lane].files], { stdio: 'inherit' });
      child.once('error', () => { process.exitCode = 1; });
      child.once('exit', (code, signal) => { process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1); });
    } else throw new Error('Expected list or node <declared control lane>.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
