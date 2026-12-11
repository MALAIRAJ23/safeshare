import type { DecodedImage, ExportFormat, RedactionBox, WatermarkConfig } from '../types/safeshare';
import { drawBaseImage, drawRedactions, drawWatermark } from './canvasDrawing';

export function buildExportFileName(originalName: string, format: ExportFormat): string {
  const dotIdx = originalName.lastIndexOf('.');
  const rawBase = (dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName).trim();
  const safeBase = rawBase
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  if (!safeBase) {
    return `safeshare-redacted.${format}`;
  }
  return `${safeBase}-safeshare.${format}`;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode exported image.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality,
    );
  });
}

/**
 * Composites base image, redactions, and watermark onto an offscreen canvas at full working
 * resolution and re-encodes via toBlob (stripping all EXIF/metadata).
 */
export async function composeExportBlob(
  image: DecodedImage,
  redactions: readonly RedactionBox[],
  watermark: WatermarkConfig,
  format: ExportFormat,
  jpgQuality = 0.92,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable for export.');
    }

    if (format === 'jpg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, image.width, image.height);
    }

    drawBaseImage(ctx, image.bitmap, image.width, image.height);
    drawRedactions(ctx, image.bitmap, redactions, image.width, image.height);
    drawWatermark(ctx, image.width, image.height, watermark);

    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
    return await canvasToBlob(canvas, mimeType, format === 'jpg' ? jpgQuality : undefined);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Triggers a browser download for a Blob and revokes the temporary object URL after use.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
