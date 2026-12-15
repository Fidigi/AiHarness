const queues = new Map<string, Promise<void>>();

/** Serialize in-process mutations of one already confined canonical file path. */
export async function withWorkspaceFileMutation<T>(filePath: string, operation: () => Promise<T>): Promise<T> {
  const previous = queues.get(filePath) ?? Promise.resolve();
  let release = (): void => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const current = previous.then(() => gate);
  queues.set(filePath, current);
  await previous;
  try { return await operation(); }
  finally {
    release();
    if (queues.get(filePath) === current) queues.delete(filePath);
  }
}
