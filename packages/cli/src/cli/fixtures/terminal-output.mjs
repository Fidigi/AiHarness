import { stripVTControlCharacters as strip } from 'node:util';

// Node's projection leaves private CSI/OSC suffixes in captured PTY text.
// Consume complete frames, without touching printable lookalikes or raw evidence.
export function stripVTControlCharacters(text) {
  return strip(text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, ''));
}
