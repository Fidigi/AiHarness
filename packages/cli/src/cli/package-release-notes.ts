import { terminalText, type PluginService } from '@ai-harness/core';

/** Called only after the interactive screen exists. Print/JSON/RPC never enter here. */
export async function presentPackageReleaseNotes(options: {
  service: PluginService; cwd: string; projectTrusted?: boolean; fresh: boolean; condensed: boolean;
  write(text: string): Promise<void>;
}): Promise<void> {
  if (!options.fresh) return;
  const input = { cwd: options.cwd, ...(options.projectTrusted === undefined ? {} : { projectTrusted: options.projectTrusted }) };
  const notes = await options.service.initializeReleaseNotes(input);
  for (const pkg of notes.packages) {
    if (!pkg.unreadEntries.length) continue;
    const label = terminalText(pkg.packageName ?? pkg.source);
    const text = options.condensed
      ? `Package notes: ${label} (${pkg.unreadEntries.map(entry => entry.version).join(', ')})`
      : `Package notes: ${label}\n${pkg.unreadEntries.map(entry => entry.markdown).join('\n\n')}`;
    await options.write(terminalText(text));
    await options.service.acknowledgeReleaseNotes({ ...input, key: pkg.key, receipt: pkg.receipt });
  }
}
