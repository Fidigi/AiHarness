export interface Lane { files: string[]; authority?: string; config?: string }
export const manifest: { version: number; vitest: Record<string, Lane>; node: Record<string, Lane>; browser: Record<string, Lane>; desktop: Record<string, Lane>; browserRepetitions: Array<{ file: string; owners: string[]; reason: string }>; profiles: Record<string, string> };
export function partition(lanes: Record<string, Lane>, expected: string[]): Record<string, Lane>;
export function vitestLanes(test: { include?: string[]; exclude?: string[] }, root?: string): Record<string, Lane>;
export function otherLanes(root?: string): typeof manifest;
