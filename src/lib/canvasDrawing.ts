import type { RedactionBox, WatermarkConfig } from '../types/safeshare';
import { clamp } from './coordinates';

/**
 * Draws the decoded base image at full working coordinates.
 */
export function drawBaseImage(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
): void {
  ctx.drawImage(source, 0, 0, width, height);
}

/**
 * Downscales a source region into a tiny scratch canvas and upscales it back into the target rect.
 * Uses progressive halving for smooth blur (no ctx.filter) and nearest-neighbor upscale for pixelate.
 */
function drawDownscaledRegion(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
  imageLongestSide: number,
  smoothUpscale: boolean,
  scratchA: HTMLCanvasElement,
  scratchB: HTMLCanvasElement,
): void {
  const blockSize = smoothUpscale
    ? Math.max(14, Math.round(imageLongestSide / 48))
    : Math.max(8, Math.round(imageLongestSide / 75));

  const minSmallDim = smoothUpscale ? 2 : 1;
  const smallW = Math.max(minSmallDim, Math.round(width / blockSize));
  const smallH = Math.max(minSmallDim, Math.round(height / blockSize));

  const ctxA = scratchA.getContext('2d');
  const ctxB = scratchB.getContext('2d');
  if (!ctxA || !ctxB) {
    return;
  }

  let currentW = Math.max(smallW, Math.round(width));
  let currentH = Math.max(smallH, Math.round(height));

  // Initial copy of the source region at bounded size
  const initialW = smoothUpscale ? Math.max(smallW, Math.min(currentW, Math.round(width / 2))) : smallW;
  const initialH = smoothUpscale ? Math.max(smallH, Math.min(currentH, Math.round(height / 2))) : smallH;

  scratchA.width = initialW;
  scratchA.height = initialH;
  ctxA.imageSmoothingEnabled = true;
  ctxA.imageSmoothingQuality = 'high';
  ctxA.drawImage(source, x, y, width, height, 0, 0, initialW, initialH);

  let activeCanvas = scratchA;
  currentW = initialW;
  currentH = initialH;

  // Progressive 2x downscale avoids single-pass sampling artifacts on high-contrast ID text
  if (smoothUpscale) {
    while (currentW > smallW || currentH > smallH) {
      const nextW = Math.max(smallW, Math.floor(currentW / 2));
      const nextH = Math.max(smallH, Math.floor(currentH / 2));
      const targetCanvas = activeCanvas === scratchA ? scratchB : scratchA;
      const targetCtx = targetCanvas === scratchA ? ctxA : ctxB;

      targetCanvas.width = nextW;
      targetCanvas.height = nextH;
      targetCtx.imageSmoothingEnabled = true;
      targetCtx.imageSmoothingQuality = 'high';
      targetCtx.drawImage(activeCanvas, 0, 0, currentW, currentH, 0, 0, nextW, nextH);

      activeCanvas = targetCanvas;
      currentW = nextW;
      currentH = nextH;
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.imageSmoothingEnabled = smoothUpscale;
  if (smoothUpscale) {
    ctx.imageSmoothingQuality = 'high';
  }
  ctx.drawImage(activeCanvas, 0, 0, currentW, currentH, x, y, width, height);
  ctx.restore();
}

/**
 * Renders all redaction boxes in working image coordinates onto ctx.
 * Shared verbatim by both the layered preview redaction canvas and full-res export.
 */
export function drawRedactions(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  redactions: readonly RedactionBox[],
  imageWidth: number,
  imageHeight: number,
): void {
  if (redactions.length === 0) {
    return;
  }

  const imageLongestSide = Math.max(imageWidth, imageHeight);
  let scratchA: HTMLCanvasElement | null = null;
  let scratchB: HTMLCanvasElement | null = null;

  try {
    for (const box of redactions) {
      const x = clamp(box.x, 0, imageWidth);
      const y = clamp(box.y, 0, imageHeight);
      const width = clamp(box.width, 0, imageWidth - x);
      const height = clamp(box.height, 0, imageHeight - y);

      if (width < 1 || height < 1) {
        continue;
      }

      if (box.mode === 'solid') {
        ctx.save();
        ctx.fillStyle = '#000000';
        ctx.fillRect(x, y, width, height);
        ctx.restore();
      } else {
        if (!scratchA) {
          scratchA = document.createElement('canvas');
          scratchB = document.createElement('canvas');
        }
        drawDownscaledRegion(
          ctx,
          source,
          x,
          y,
          width,
          height,
          imageLongestSide,
          box.mode === 'blur',
          scratchA,
          scratchB!,
        );
      }
    }
  } finally {
    if (scratchA) {
      scratchA.width = 0;
      scratchA.height = 0;
    }
    if (scratchB) {
      scratchB.width = 0;
      scratchB.height = 0;
    }
  }
}

/**
 * Renders a seamless staggered diagonal tiled text watermark using Canvas createPattern.
 * Shared verbatim by both the layered preview watermark canvas and full-res export.
 */
export function drawWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: WatermarkConfig,
): void {
  const text = config.text.trim();
  const opacity = clamp(config.opacity, 0, 1);
  if (!text || opacity <= 0 || width <= 0 || height <= 0) {
    return;
  }

  const referenceScale = Math.max(width, height) / 1000;
  const fontSize = Math.max(10, Math.round(config.size * referenceScale));
  const font = `600 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

  const tileCanvas = document.createElement('canvas');
  try {
    const tileCtx = tileCanvas.getContext('2d');
    if (!tileCtx) {
      return;
    }

    tileCtx.font = font;
    const measuredWidth = tileCtx.measureText(text).width;
    const horizontalGap = Math.max(fontSize * 3, 40);
    const verticalGap = Math.max(fontSize * 4.2, 64);

    const tileWidth = Math.min(4096, Math.max(64, Math.ceil(measuredWidth + horizontalGap)));
    const tileHeight = Math.min(4096, Math.max(64, Math.ceil(verticalGap)));

    tileCanvas.width = tileWidth;
    tileCanvas.height = tileHeight;

    tileCtx.font = font;
    tileCtx.fillStyle = config.color;
    tileCtx.textAlign = 'center';
    tileCtx.textBaseline = 'middle';

    // Row 1 centered; Row 2 staggered by 50% and wrapped across horizontal edges for seamless tiling
    tileCtx.fillText(text, tileWidth * 0.5, tileHeight * 0.25);
    tileCtx.fillText(text, 0, tileHeight * 0.75);
    tileCtx.fillText(text, tileWidth, tileHeight * 0.75);

    const pattern = ctx.createPattern(tileCanvas, 'repeat');
    if (!pattern) {
      return;
    }

    const coverSize = Math.hypot(width, height) + 16;
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(width / 2, height / 2);
    ctx.rotate((config.angle * Math.PI) / 180);
    ctx.fillStyle = pattern;
    ctx.fillRect(-coverSize / 2, -coverSize / 2, coverSize, coverSize);
    ctx.restore();
  } finally {
    tileCanvas.width = 0;
    tileCanvas.height = 0;
  }
}
