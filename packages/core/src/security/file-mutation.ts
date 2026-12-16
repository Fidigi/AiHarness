import path from 'node:path';

const mutations = new Set<{ paths: readonly string[]; done: Promise<void> }>();
function contains(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** Serialize overlapping canonical paths, including descendants of a moved or deleted directory. */
export async function withWorkspacePathMutation<T>(paths: readonly string[], operation: () => Promise<T>): Promise<T> {
  const owned = [...paths];
  const waiting = [...mutations].filter(item => item.paths.some(a => owned.some(b => contains(a, b) || contains(b, a))));
  let release = (): void => undefined;
  const done = new Promise<void>(resolve => { release = resolve; });
  const current = { paths: owned, done };
  mutations.add(current);
  try {
    await Promise.all(waiting.map(item => item.done));
    return await operation();
  } finally { mutations.delete(current); release(); }
}

export function withWorkspaceFileMutation<T>(filePath: string, operation: () => Promise<T>): Promise<T> {
  return withWorkspacePathMutation([filePath], operation);
}
