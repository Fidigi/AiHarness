#!/usr/bin/env node

import path from 'node:path';
import { openExternalTarget } from '@ai-harness/core';
import { fileURLToPath } from 'node:url';
import { parseWebCliArgs, parseWebInstanceCommand, webCliHelp, type WebInstanceCommand } from './web-cli-options.js';
import { listWebInstances, publishWebInstance } from './runtime/web-instance.js';
import { checkWebLauncherUpdate } from './runtime/app-update.js';

let redact = (value: string) => value;

function browserUrl(hostname: string, port: number): string {
  const browserHost = hostname === '0.0.0.0' || hostname === '::' ? '127.0.0.1' : hostname;
  const formattedHost = browserHost.includes(':') && !browserHost.startsWith('[') ? `[${browserHost}]` : browserHost;
  return `http://${formattedHost}:${port}`;
}

async function runInstanceCommand(command: WebInstanceCommand): Promise<void> {
  const all = await listWebInstances();
  if (command.action === 'status') {
    if (!all.length) console.log('Aucune instance AiHarness Web vérifiée.');
    for (const { status } of all) console.log(`${status.url} (PID ${status.pid}${status.stopping ? ', arrêt en cours' : ''})`);
    return;
  }
  const candidates = command.port === undefined ? all : all.filter(row => row.status.port === command.port);
  if (!candidates.length) throw new Error('Aucune instance AiHarness Web vérifiée ne correspond.');
  if (candidates.length !== 1) throw new Error(command.port === undefined
    ? `Plusieurs instances AiHarness Web : choisissez --port (${[...new Set(candidates.map(row => row.status.port))].join(', ')}).`
    : 'Plusieurs instances utilisent ce port ; action refusée.');
  const instance = candidates[0]!;
  if (command.action === 'open') {
    const status = await instance.refresh();
    if (status.stopping) throw new Error('Cette instance est en cours d’arrêt.');
    await openExternalTarget(status.url, 'url');
    console.log(`Ouverture de ${status.url}`);
  } else {
    await instance.stop();
    console.log(`AiHarness Web arrêté sur ${instance.status.url}`);
  }
}

async function runWebCli(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === 'update') {
    if (args.length !== 2 || args[1] !== '--check') throw new Error('Utilisez ai-harness-web update --check (aucune installation automatique).');
    const result = await checkWebLauncherUpdate();
    console.log(result.available
      ? `Mise à jour disponible : ${result.current} → ${result.latest}\n${result.url}`
      : `Aucune version plus récente (version installée : ${result.current}, publiée : ${result.latest}).`);
    return;
  }
  const command = parseWebInstanceCommand(args);
  if (command) { await runInstanceCommand(command); return; }
  const options = parseWebCliArgs(args, process.env);
  if (options.help) {
    process.stdout.write(webCliHelp());
    return;
  }

  const { getProxy, start, stop } = await import('./index.js');
  redact = value => getProxy().redactText(value);
  const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
  const webRoot = path.resolve(currentDirectory, '../../web/dist');
  const result = await start({ port: options.port, host: options.hostname, webRoot });
  const url = browserUrl(result.host, result.port);
  let instance: Awaited<ReturnType<typeof publishWebInstance>> | undefined;
  let closing: Promise<void> | undefined;
  function shutdown(reason: string): Promise<void> {
    if (!closing) {
      console.log(`\n[Web] Arrêt (${reason})…`);
      closing = stop();
    }
    return closing;
  }
  function onSignal(signal: string): void {
    void shutdown(signal).then(async () => { await instance?.close(); process.exit(0); },
      async () => { await instance?.close(); process.exit(1); });
  }
  process.once('SIGINT', () => onSignal('SIGINT'));
  process.once('SIGTERM', () => onSignal('SIGTERM'));
  try {
    instance = await publishWebInstance(result.port, url, () => shutdown('CLI'), success => process.exit(success ? 0 : 1));
  } catch {
    console.warn('[Web] Contrôle local indisponible ; le serveur reste en fonctionnement.');
  }
  if (closing) { await instance?.close(); return; }
  console.log(redact(`[Web] AiHarness Web disponible sur ${url}`));
  if (!options.noOpen) void openExternalTarget(url, 'url').catch(error => {
    console.warn(redact(`[Web] Ouverture automatique impossible : ${error instanceof Error ? error.message : String(error)}`));
  });
}

runWebCli().catch(error => {
  console.error(redact(`[Web] ${error instanceof Error ? error.message : String(error)}`));
  process.exit(1);
});
