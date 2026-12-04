import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const version = '1.2026.10';
const digest = '71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e';
const source = `https://repo.maven.apache.org/maven2/net/sourceforge/plantuml/plantuml/${version}/plantuml-${version}.jar`;
export async function downloadPlantUml(fetcher = fetch) {
  const response = await fetcher(source, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`PlantUML build artifact unavailable (HTTP ${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error('PlantUML build artifact digest mismatch.');
  return bytes;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const bytes = await downloadPlantUml();
  const directory = '/usr/local/share/ai-harness';
  await mkdir(directory, { recursive: true });
  await writeFile(`${directory}/plantuml.jar`, bytes, { mode: 0o644 });
}
