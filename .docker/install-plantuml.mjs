import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const version = '1.2026.10';
const digest = (await readFile(new URL('./plantuml.sha256', import.meta.url), 'utf8')).trim().split(/\s+/)[0];
const source = `https://repo.maven.apache.org/maven2/net/sourceforge/plantuml/plantuml/${version}/plantuml-${version}.jar`;
export async function downloadPlantUml(fetcher = fetch) {
  const response = await fetcher(source, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`PlantUML build artifact unavailable (HTTP ${response.status}).`);
  return verify(Buffer.from(await response.arrayBuffer()));
}

function verify(bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error('PlantUML build artifact digest mismatch.');
  return bytes;
}

export async function readStagedPlantUml(file = new URL('./plantuml.jar', import.meta.url)) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0 || stat.size > 67108864) throw new Error('Unsafe pinned PlantUML input.');
  return verify(await readFile(file));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== '--staged')) throw new Error('Unknown PlantUML installer argument.');
  const bytes = process.argv[2] === '--staged' ? await readStagedPlantUml() : await downloadPlantUml();
  const directory = '/usr/local/share/ai-harness';
  await mkdir(directory, { recursive: true });
  await writeFile(`${directory}/plantuml.jar`, bytes, { mode: 0o644 });
}
