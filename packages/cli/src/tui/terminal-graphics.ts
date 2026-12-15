import type { RasterPreview } from '@ai-harness/core';

type ImageProtocol = 'kitty' | 'iterm2';
export interface TerminalImageOptions { protocol: ImageProtocol; cells: number }
export interface TerminalImagePlacement { rows: number; columns: number }

export function sizePreview(image: RasterPreview, width: number, height: number, cells: number): TerminalImagePlacement | undefined {
  if (width < 8 || height < 2) return undefined;
  const columns = Math.max(1, Math.min(80, width, cells, Math.floor(height * 2 * image.width / image.height)));
  return { columns, rows: Math.min(height, Math.max(1, Math.ceil(columns * image.height / (2 * image.width)))) };
}

/** Protocol parameters are host-only. The payload is a raster worker's bounded base64 PNG. */
export function graphicsSequence(protocol: ImageProtocol, image: RasterPreview, placement: TerminalImagePlacement, id: number, fixedCursor = false): string {
  const { rows, columns } = placement;
  if (protocol === 'iterm2') {
    const size = Buffer.from(image.data, 'base64').length;
    return `\x1b]1337;File=size=${size};width=${columns};height=${rows};preserveAspectRatio=1;inline=1:${image.data}\x07`;
  }
  const chunks: string[] = [];
  for (let offset = 0; offset < image.data.length; offset += 4096) {
    const control = offset === 0 ? `a=T,t=d,f=100,q=2,i=${id},c=${columns},r=${rows}${fixedCursor ? ',C=1' : ''},` : '';
    chunks.push(`\x1b_G${control}m=${offset + 4096 < image.data.length ? 1 : 0};${image.data.slice(offset, offset + 4096)}\x1b\\`);
  }
  return chunks.join('');
}

export function removeKittyImage(id: number): string { return `\x1b_Ga=d,d=I,q=2,i=${id}\x1b\\`; }
