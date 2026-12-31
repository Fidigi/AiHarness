import { spawn, execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { browserAccounting } from './test-accounting.mjs';
import { ciBrowserPilotPartitions } from './e2e-suites.mjs';

const execute = promisify(execFile);
const roots = ['playwright-report', 'test-results', '.e2e-updated-baselines'];
const fileLimit = 64 * 1024 ** 2, treeLimit = 256 * 1024 ** 2;
// Docker emits uncompressed tar. Allow headers/long names as well as payload,
// but stop the stream itself: a post-copy size check alone cannot bound I/O.
export const wireLimit = treeLimit + 10_000 * 8192 + 1024;
const tarEnv = { ...process.env, LC_ALL: 'C.UTF-8', TAR_OPTIONS: '' };
const metadataName = '.e2e-source.json';

export async function inspectTree(directory) {
  const root = await lstat(directory);
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('Invalid artifact root.');
  let entries = 0, bytes = 0;
  async function visit(dir, depth) {
    for (const entry of await readdir(dir)) {
      if (++entries > 10_000 || depth > 24) throw new Error('Artifact tree limit.');
      const file = path.join(dir, entry), stat = await lstat(file);
      if (stat.isSymbolicLink()) throw new Error('Linked artifact.');
      if (stat.isDirectory()) await visit(file, depth + 1);
      else {
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > fileLimit) throw new Error('Invalid artifact file.');
        bytes += stat.size;
        if (bytes > treeLimit) throw new Error('Artifact byte limit.');
      }
    }
  }
  await visit(directory, 1);
  return { entries, bytes };
}

/** A small owned receipt, not a reporter payload or a secret scrubber. */
export async function recordSource(root, runnerExitCode) {
  const trees = {};
  for (const name of roots) {
    try { await inspectTree(path.join(root, name)); trees[name] = true; }
    catch { trees[name] = false; }
  }
  await writeFile(path.join(root, metadataName), JSON.stringify({ version: 1, runnerExitCode, trees }), { flag: 'wx', mode: 0o600 });
  return roots.every(name => trees[name]);
}

// GNU tar's C quoting keeps even names containing newlines on one listing line.
function unquote(quoted) {
  const bytes = [];
  for (let i = 1; i < quoted.length - 1; i++) {
    if (quoted[i] !== '\\') {
      const char = String.fromCodePoint(quoted.codePointAt(i));
      bytes.push(Buffer.from(char)); i += char.length - 1; continue;
    }
    const octal = /^[0-7]{1,3}/.exec(quoted.slice(i + 1));
    if (octal) { bytes.push(Buffer.from([parseInt(octal[0], 8)])); i += octal[0].length; }
    else {
      const escaped = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', a: '\x07', '\\': '\\', '"': '"', '?': '?' }[quoted[++i]];
      if (escaped === undefined) throw new Error('Invalid quoted name.');
      bytes.push(Buffer.from(escaped));
    }
  }
  return Buffer.concat(bytes).toString('utf8');
}

export function inspectListing(listing, name) {
  const seen = new Set(), files = []; let entries = 0, bytes = 0;
  for (const line of listing.trimEnd().split('\n')) {
    const match = /^([d-])\S*\s+\d+\/\d+\s+(\d+)\s+\S+\s+\S+\s+("(?:[^"\\]|\\.)*")$/.exec(line);
    if (!match || /[sStT]/.test(line.split(/\s/, 1)[0])) throw new Error('Nonregular or invalid archive member.');
    const member = unquote(match[3]).replace(/^\.\//, '').replace(/\/$/, '');
    const parts = member.split('/'), size = Number(match[2]);
    if (parts[0] !== name || parts.some(p => !p || p === '.' || p === '..') || /[\\\0]/.test(member)
      || !Number.isSafeInteger(size) || size < 0 || seen.has(member)) throw new Error('Unsafe archive path.');
    seen.add(member);
    if (parts.length > 1 && (++entries > 10_000 || parts.length - 1 > 24)) throw new Error('Archive tree limit.');
    if (name === metadataName && (parts.length !== 1 || match[1] !== '-' || size > 4096)) throw new Error('Invalid source receipt.');
    if (match[1] === '-') {
      if (size > fileLimit || (bytes += size) > treeLimit) throw new Error('Archive byte limit.');
      files.push({ member, size });
    }
  }
  return { entries, bytes, files };
}

async function archive(container, name, temporary) {
  const file = path.join(temporary, name + '.tar'), destination = path.join(temporary, name + '-unpacked');
  const copied = await new Promise(resolve => {
    const output = createWriteStream(file, { flags: 'wx', mode: 0o600 });
    const child = spawn('docker', ['cp', `${container}:/app/${name}`, '-'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let bytes = 0, failed = false;
    const limit = name === metadataName ? 65536 : wireLimit;
    const stop = () => { failed = true; child.kill('SIGKILL'); child.stdout.resume(); };
    output.on('error', stop);
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > limit) { stop(); return; }
      if (!output.write(chunk)) { child.stdout.pause(); output.once('drain', () => child.stdout.resume()); }
    });
    child.once('error', () => { failed = true; });
    child.once('close', code => output.end(() => resolve({ complete: !failed && code === 0, bytes, limited: bytes > limit })));
  });
  if (copied.limited || !copied.bytes) throw new Error('Unavailable or oversized archive.');
  const { stdout } = await execute('tar', ['--list', '--verbose', '--numeric-owner', '--full-time', '--quoting-style=c', '--file', file], { env: tarEnv, maxBuffer: fileLimit });
  const inventory = inspectListing(stdout, name);
  await mkdir(destination);
  await execute('tar', ['--extract', '--file', file, '--directory', destination, '--no-same-owner', '--no-same-permissions'], { env: tarEnv, maxBuffer: fileLimit });
  for (const { member, size } of inventory.files) {
    const stat = await lstat(path.join(destination, member));
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== size) throw new Error('Incomplete archive file.');
  }
  const extracted = path.join(destination, name);
  if (name !== metadataName) await inspectTree(extracted);
  return { ...inventory, complete: copied.complete, extracted };
}

async function baselines(source, root) {
  const candidates = [];
  async function visit(directory, prefix = '') {
    for (const name of await readdir(directory, { withFileTypes: true })) {
      const relative = prefix + name.name;
      if (name.isDirectory()) await visit(path.join(directory, name.name), relative + '/');
      else {
        if (!/^e2e\/.+-snapshots\/.+\.(png|jpe?g|webp)$/.test(relative)) throw new Error('Invalid baseline destination.');
        candidates.push(relative);
      }
    }
  }
  await visit(source);
  for (const relative of candidates) {
    let current = root;
    for (const part of relative.split('/')) {
      current = path.join(current, part);
      const stat = await lstat(current).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (stat?.isSymbolicLink() || stat?.isFile() && stat.nlink !== 1) throw new Error('Linked baseline destination.');
    }
  }
  for (const relative of candidates) {
    await mkdir(path.dirname(path.join(root, relative)), { recursive: true });
    await copyFile(path.join(source, relative), path.join(root, relative));
  }
}

export async function collectArtifacts(container, runnerExitCode, root = process.cwd()) {
  const temporary = await mkdtemp(path.join(root, '.e2e-export-'));
  const receipt = { version: 1, runnerExitCode, browserExitCode: null, trees: {}, requiredReports: false,
    failureEvidence: { available: 0, unavailable: 0 }, exportFailed: false };
  const accounting = { version: 1, attempt: null, plannedSuites: null, uninvokedSuites: null, suites: [], complete: false };
  const timingStart = performance.now();
  const timing = process.env.PERF_TIMING === '1' || process.env.CI_PHASE_TIMING === '1'
    ? { clock: 'node.performance.now', events: [] } : null;
  const mark = (phase, event) => { if (timing) timing.events.push({ phase, event, elapsedMs: performance.now() - timingStart }); };
  let source, containerState;
  mark('collector-before-receipt', 'start');
  try {
    mark('inspection', 'start');
    if (!container) throw new Error('No owned container.');
    const format = '{"imageId":{{json .Image}},"status":{{json .State.Status}},"exitCode":{{json .State.ExitCode}},"oomKilled":{{json .State.OOMKilled}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}}}';
    let state = await execute('docker', ['inspect', '--format', format, container], { maxBuffer: 65536 });
    if (JSON.parse(state.stdout).status === 'running') {
      await execute('docker', ['kill', container]);
      state = await execute('docker', ['inspect', '--format', format, container], { maxBuffer: 65536 });
    }
    containerState = state.stdout;
    mark('inspection', 'end');
    await mkdir(path.join(root, 'test-results'), { recursive: true });
    // Publish container metadata after the report tree, so it cannot make an
    // otherwise empty/missing native report look complete.
    mark('source-archive-validate', 'start');
    const metadata = await archive(container, metadataName, temporary);
    mark('source-archive-validate', 'end');
    source = JSON.parse(await readFile(metadata.extracted, 'utf8'));
    if (!metadata.complete || source.version !== 1 || !Number.isInteger(source.runnerExitCode)
      || source.runnerExitCode < 0 || source.runnerExitCode > 255) throw new Error('Invalid source receipt.');
    receipt.browserExitCode = source.runnerExitCode;
    for (const name of roots) {
      mark(`archive-validate-publish:${name}`, 'start');
      try {
        if (source.trees?.[name] !== true) throw new Error('Source tree refused.');
        const tree = await archive(container, name, temporary);
        receipt.trees[name] = { disposition: tree.complete ? 'copied' : 'partial', entries: tree.entries, bytes: tree.bytes };
        if (!tree.complete) receipt.exportFailed = true;
        if (name === '.e2e-updated-baselines') {
          if (!tree.complete) throw new Error('Incomplete baseline archive.');
          await baselines(tree.extracted, root);
        } else {
          const target = path.join(root, name);
          const existing = await lstat(target).catch(error => { if (error.code !== 'ENOENT') throw error; });
          if (existing && (!existing.isDirectory() || existing.isSymbolicLink() || (await readdir(target)).length)) throw new Error('Existing report output.');
          if (existing) await rm(target, { recursive: true });
          await rename(tree.extracted, target);
        }
      } catch { receipt.trees[name] = { disposition: 'unavailable-or-rejected' }; receipt.exportFailed = true; }
      finally { mark(`archive-validate-publish:${name}`, 'end'); }
    }
    mark('accounting-and-required-evidence', 'start');
    const ledger = JSON.parse(await readFile(path.join(root, 'test-results', 'e2e-suites.json'), 'utf8'));
    accounting.attempt = ledger.attempt ?? null;
    accounting.plannedSuites = ledger.plannedSuites ?? null;
    accounting.uninvokedSuites = ledger.uninvokedSuites ?? null;
    if (!Array.isArray(ledger.results) || !ledger.results.length || ledger.status !== source.runnerExitCode
      || new Set(ledger.results.map(s => s.name)).size !== ledger.results.length) throw new Error('Missing suite receipts.');
    if (ledger.partition && (!Number.isInteger(ledger.partition.index) || ledger.partition.index < 1
      || ![4, 6].includes(ledger.partition.total) || ledger.partition.index > ledger.partition.total)) throw new Error('Invalid partition receipt.');
    if (ledger.partition?.total === 6) {
      const lane = ciBrowserPilotPartitions[ledger.partition.index - 1];
      const owners = [...(lane.standardShard ? ['standard'] : []), ...lane.suites].sort();
      if (!Array.isArray(ledger.plannedSuites) || JSON.stringify([...ledger.plannedSuites].sort()) !== JSON.stringify(owners)
        || ledger.results.some(suite => !owners.includes(suite.name)
          || suite.shard !== (suite.name === 'standard' ? lane.standardShard : undefined))) throw new Error('Invalid browser pilot ownership.');
    }
    async function failureEvidence(suites) {
      for (const suite of suites) {
        for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) for (const result of test.results ?? []) {
          if (result.status === 'skipped' || result.status === (test.expectedStatus ?? 'passed')) continue;
          const attachments = (result.attachments ?? []).filter(a => a.name === 'trace' || a.name === 'screenshot');
          if (!attachments.some(a => a.name === 'trace')) receipt.failureEvidence.unavailable++;
          for (const attachment of attachments) {
            const relative = typeof attachment.path === 'string' ? attachment.path.replace(/^\/app\//, '') : '';
            const parts = relative.split('/');
            try {
              if (parts[0] !== 'test-results' || parts.some(p => !p || p === '.' || p === '..') || /[\\\0]/.test(relative)) throw new Error('Invalid attachment path.');
              const stat = await lstat(path.join(root, relative));
              if (!stat.isFile() || stat.nlink !== 1 || !stat.size) throw new Error('Missing failure evidence.');
              receipt.failureEvidence.available++;
            } catch { receipt.failureEvidence.unavailable++; }
          }
        }
        await failureEvidence(suite.suites ?? []);
      }
    }
    for (const suite of ledger.results) {
      if (!/^(standard|interactions|locale|workspace|pane|linked|title|progress|demo|focused)$/.test(suite.name)) throw new Error('Incomplete browser preparation.');
      const suffix = `${ledger.partition ? `partition-${ledger.partition.index}/` : ''}${suite.name}`;
      try {
        const report = JSON.parse(await readFile(path.join(root, 'test-results', suffix, 'report.json'), 'utf8'));
        if (!Array.isArray(report.suites) || !report.stats || !(await lstat(path.join(root, 'playwright-report', suffix, 'index.html'))).size) throw new Error('Missing native reports.');
        const summary = browserAccounting(report);
        await failureEvidence(report.suites);
        accounting.suites.push({ name: suite.name, ...summary });
      } catch {
        // A lost owner must fail export without hiding later suites' native results.
        receipt.exportFailed = true;
      }
    }
    receipt.requiredReports = accounting.suites.length === ledger.results.length;
    accounting.complete = receipt.requiredReports && ledger.finished === true && ledger.attempt?.contextValid === true
      && Array.isArray(ledger.phases) && ledger.phases.filter(phase => phase.kind === 'build').length === 1
      && ledger.phases.every(phase => phase.state === 'finished' && Number.isInteger(phase.status)
        && Number.isFinite(phase.controllerWaitDurationMs) && phase.controllerWaitDurationMs >= 0)
      && ledger.results.every(suite => ledger.phases.filter(phase => phase.kind === 'browser'
        && phase.owner === suite.name && phase.status === suite.status).length === 1)
      && typeof ledger.attempt.invocationId === 'string' && Array.isArray(ledger.plannedSuites)
      && new Set(ledger.plannedSuites).size === ledger.plannedSuites.length
      && ledger.plannedSuites.length === accounting.suites.length && ledger.uninvokedSuites?.length === 0
      && ledger.plannedSuites.every(name => accounting.suites.some(suite => suite.name === name))
      && accounting.suites.every(suite => suite.complete);
    if (!accounting.complete || !runnerExitCode && accounting.suites.some(suite => suite.hasFailures)) receipt.exportFailed = true;
    if (receipt.failureEvidence.unavailable) receipt.exportFailed = true;
    mark('accounting-and-required-evidence', 'end');
  } catch { receipt.exportFailed = true; }
  finally {
    mark('retirement', 'start');
    if (container) await execute('docker', ['rm', '-f', container]).catch(() => { receipt.exportFailed = true; });
    await rm(temporary, { recursive: true, force: true }).catch(() => { receipt.exportFailed = true; });
    mark('retirement', 'end');
  }
  accounting.unaccountedSuites = Array.isArray(accounting.plannedSuites)
    ? accounting.plannedSuites.filter(name => !accounting.suites.some(suite => suite.name === name)) : null;
  const knownCatalog = accounting.unaccountedSuites?.length === 0 && accounting.suites.length > 0
    && accounting.suites.every(suite => suite.plannedCases !== null);
  accounting.plannedCases = knownCatalog ? accounting.suites.reduce((sum, suite) => sum + suite.plannedCases, 0) : null;
  accounting.unreportedCases = knownCatalog ? accounting.suites.reduce((sum, suite) => sum + suite.unreportedCases, 0) : null;
  receipt.finalExitCode = runnerExitCode || (receipt.exportFailed ? 1 : 0);
  await mkdir(path.join(root, 'test-results'), { recursive: true });
  if (containerState) await writeFile(path.join(root, 'test-results', 'e2e-container.json'), containerState);
  await writeFile(path.join(root, 'test-results', 'e2e-accounting.json'), JSON.stringify(accounting, null, 2) + '\n');
  mark('collector-before-receipt', 'end');
  if (timing) receipt.timing = timing;
  await writeFile(path.join(root, 'test-results', 'e2e-export.json'), JSON.stringify(receipt) + '\n');
  if (receipt.exportFailed) console.error('E2E_EXPORT_INCOMPLETE: keep native failure and available bounded diagnostics; never infer complete reports.');
  return receipt.finalExitCode;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [container, status, output] = process.argv.slice(2);
  try {
    if (container === '--check-tools') {
      const { stdout } = await execute('tar', ['--version'], { maxBuffer: 65536 });
      if (!stdout.includes('GNU tar')) throw new Error('GNU tar required.');
    } else process.exitCode = await collectArtifacts(container, Number(status), output);
  } catch {
    console.error('E2E export requires working Node/GNU tar and writable receipt output.');
    process.exitCode = Number(status) || 1;
  }
}
