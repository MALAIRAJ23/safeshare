import type { Point, RedactionBox, DecodedImage, Size } from '../types/safeshare';
import { clamp } from './coordinates';

const FULL_SCAN_MAX_DIM = 2000;
const REGION_CANVAS_MAX_DIM = 2800;

export interface ScanRegion {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Maps jsQR corner coordinates from an upscaled/cropped scan region back into
 * working/original image pixel coordinates with quiet-zone padding.
 */
export function mapQrCornersToImageRect(
  corners: readonly Point[],
  region: ScanRegion,
  scanSize: Size,
  imageSize: Size,
): Omit<RedactionBox, 'id' | 'mode'> | null {
  if (corners.length === 0 || scanSize.width <= 0 || scanSize.height <= 0) {
    return null;
  }

  const scaleBackX = region.sw / scanSize.width;
  const scaleBackY = region.sh / scanSize.height;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const pt of corners) {
    const imgX = region.sx + pt.x * scaleBackX;
    const imgY = region.sy + pt.y * scaleBackY;
    if (imgX < minX) minX = imgX;
    if (imgX > maxX) maxX = imgX;
    if (imgY < minY) minY = imgY;
    if (imgY > maxY) maxY = imgY;
  }

  const qrWidth = maxX - minX;
  const qrHeight = maxY - minY;
  const padding = Math.max(8, Math.round(Math.max(qrWidth, qrHeight) * 0.08));

  const x = clamp(Math.floor(minX - padding), 0, imageSize.width);
  const y = clamp(Math.floor(minY - padding), 0, imageSize.height);
  const right = clamp(Math.ceil(maxX + padding), 0, imageSize.width);
  const bottom = clamp(Math.ceil(maxY + padding), 0, imageSize.height);

  const width = right - x;
  const height = bottom - y;

  if (width < 4 || height < 4) {
    return null;
  }

  return { x, y, width, height };
}

function applyContrastStretch(data: Uint8ClampedArray): void {
  let minLum = 255;
  let maxLum = 0;

  for (let i = 0; i < data.length; i += 16) {
    const lum = ((data[i] ?? 0) * 77 + (data[i + 1] ?? 0) * 150 + (data[i + 2] ?? 0) * 29) >> 8;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  const range = maxLum - minLum;
  if (range < 16 || (minLum <= 12 && maxLum >= 243)) {
    return;
  }

  const scale = 255 / range;
  for (let i = 0; i < data.length; i += 4) {
    const lum = ((data[i] ?? 0) * 77 + (data[i + 1] ?? 0) * 150 + (data[i + 2] ?? 0) * 29) >> 8;
    const stretched = clamp(Math.round((lum - minLum) * scale), 0, 255);
    data[i] = stretched;
    data[i + 1] = stretched;
    data[i + 2] = stretched;
    data[i + 3] = 255;
  }
}

function scanRegion(
  jsQR: typeof import('jsqr').default,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  image: DecodedImage,
  region: ScanRegion,
  scale: number,
  contrastStretch = false,
): Omit<RedactionBox, 'id' | 'mode'> | null {
  const longestDest = Math.max(region.sw, region.sh) * scale;
  const effectiveScale =
    longestDest > REGION_CANVAS_MAX_DIM ? REGION_CANVAS_MAX_DIM / Math.max(region.sw, region.sh) : scale;

  const destW = Math.max(1, Math.round(region.sw * effectiveScale));
  const destH = Math.max(1, Math.round(region.sh * effectiveScale));

  canvas.width = destW;
  canvas.height = destH;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image.bitmap, region.sx, region.sy, region.sw, region.sh, 0, 0, destW, destH);

  const imgData = ctx.getImageData(0, 0, destW, destH);
  if (contrastStretch) {
    applyContrastStretch(imgData.data);
  }

  const code = jsQR(imgData.data, destW, destH, {
    inversionAttempts: 'attemptBoth',
  });

  if (!code) {
    return null;
  }

  const { topLeftCorner, topRightCorner, bottomRightCorner, bottomLeftCorner } = code.location;
  return mapQrCornersToImageRect(
    [topLeftCorner, topRightCorner, bottomRightCorner, bottomLeftCorner],
    region,
    { width: destW, height: destH },
    { width: image.width, height: image.height },
  );
}

function buildOverlappingRegions(imageWidth: number, imageHeight: number): ScanRegion[] {
  const halfW = Math.round(imageWidth * 0.58);
  const halfH = Math.round(imageHeight * 0.62);
  const rightX = Math.max(0, imageWidth - halfW);
  const bottomY = Math.max(0, imageHeight - halfH);
  const centerX = Math.max(0, Math.round(imageWidth * 0.2));
  const centerY = Math.max(0, Math.round(imageHeight * 0.2));
  const centerW = Math.min(imageWidth - centerX, Math.round(imageWidth * 0.6));
  const centerH = Math.min(imageHeight - centerY, Math.round(imageHeight * 0.6));

  return [
    // Bottom-right first (standard Aadhaar front QR placement)
    { sx: rightX, sy: bottomY, sw: imageWidth - rightX, sh: imageHeight - bottomY },
    // Top-right (standard Aadhaar back / e-Aadhaar placement)
    { sx: rightX, sy: 0, sw: imageWidth - rightX, sh: Math.min(imageHeight, halfH) },
    // Bottom-left & top-left (rotated/portrait cards)
    { sx: 0, sy: bottomY, sw: Math.min(imageWidth, halfW), sh: imageHeight - bottomY },
    { sx: 0, sy: 0, sw: Math.min(imageWidth, halfW), sh: Math.min(imageHeight, halfH) },
    // Center crop for tightly cropped cards
    { sx: centerX, sy: centerY, sw: centerW, sh: centerH },
  ];
}

/**
 * Lazy-loads jsQR and locates the QR code bounding box with quiet-zone padding
 * in working/original image coordinates. Uses overlapping upscaled region scans so dense
 * high-version Aadhaar Secure QR codes on busy card layouts are detected reliably.
 * Never retains or logs decoded QR contents.
 */
export async function detectQrMaskBox(
  image: DecodedImage,
): Promise<Omit<RedactionBox, 'id' | 'mode'> | null> {
  const { default: jsQR } = await import('jsqr');

  const canvas = document.createElement('canvas');
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return null;
    }

    const longest = Math.max(image.width, image.height);
    const fullRegion: ScanRegion = { sx: 0, sy: 0, sw: image.width, sh: image.height };

    // Pass 1: Fast full-frame scan
    const fastScale = Math.min(1, FULL_SCAN_MAX_DIM / longest);
    const pass1 = scanRegion(jsQR, canvas, ctx, image, fullRegion, fastScale);
    if (pass1) return pass1;

    if (longest > FULL_SCAN_MAX_DIM) {
      const pass1Full = scanRegion(jsQR, canvas, ctx, image, fullRegion, 1);
      if (pass1Full) return pass1Full;
    }

    // Pass 2: Overlapping region crops with targeted upscaling for dense Aadhaar Secure QRs
    const regions = buildOverlappingRegions(image.width, image.height);
    const scales = longest <= 1800 ? [3, 2] : longest <= 2800 ? [2, 3] : [1, 1.5, 2];

    for (const scale of scales) {
      for (const region of regions) {
        const hit = scanRegion(jsQR, canvas, ctx, image, region, scale, false);
        if (hit) return hit;
      }
    }

    // Pass 3: Contrast-stretched fallback for faint/low-contrast scans
    const fallbackScale = longest <= 2000 ? 3 : 1.5;
    for (const region of regions) {
      const hit = scanRegion(jsQR, canvas, ctx, image, region, fallbackScale, true);
      if (hit) return hit;
    }

    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
