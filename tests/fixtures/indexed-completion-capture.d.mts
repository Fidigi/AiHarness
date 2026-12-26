export function indexedCapture<T extends { expectedBlocks: unknown; cases: { expectedBody: unknown }[] }>(
  row: T, facade: string,
): { expectedBlocks: T['expectedBlocks']; expectedBody: T['cases'][number]['expectedBody'] };
