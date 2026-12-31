import type { MessageContentBlock } from '@ai-harness/core';

export function indexedCopilotArchiveBlocks<T extends MessageContentBlock>(blocks: readonly T[]): T[];
export function indexedCopilotArchiveHistory<T extends Record<string, unknown>>(messages: readonly T[]): T[];
