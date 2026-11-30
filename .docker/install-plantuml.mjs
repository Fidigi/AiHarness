import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

const version = '1.2026.10';
const digest = '71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e';
const source = `https://repo.maven.apache.org/maven2/net/sourceforge/plantuml/plantuml/${version}/plantuml-${version}.jar`;
const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
if (!response.ok) throw new Error('PlantUML build artifact unavailable.');
const bytes = Buffer.from(await response.arrayBuffer());
if (createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error('PlantUML build artifact digest mismatch.');
const directory = '/usr/local/share/ai-harness';
await mkdir(directory, { recursive: true });
await writeFile(`${directory}/plantuml.jar`, bytes, { mode: 0o644 });
