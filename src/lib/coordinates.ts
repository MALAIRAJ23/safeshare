import type { Point, RedactionBox, Size } from '../types/safeshare';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export interface RectBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Maps viewport client coordinates from a PointerEvent onto clamped working-image pixel coordinates.
 */
export function clientPointToImagePoint(
  clientX: number,
  clientY: number,
  canvasRect: RectBounds,
  imageWidth: number,
  imageHeight: number,
): Point {
  if (canvasRect.width <= 0 || canvasRect.height <= 0 || imageWidth <= 0 || imageHeight <= 0) {
    return { x: 0, y: 0 };
  }

  const scaleX = imageWidth / canvasRect.width;
  const scaleY = imageHeight / canvasRect.height;

  return {
    x: clamp((clientX - canvasRect.left) * scaleX, 0, imageWidth),
    y: clamp((clientY - canvasRect.top) * scaleY, 0, imageHeight),
  };
}

/**
 * Normalizes two drag endpoints in working-image coordinates into an integer-aligned rectangle.
 */
export function normalizeImageRect(
  start: Point,
  end: Point,
  imageWidth: number,
  imageHeight: number,
): Omit<RedactionBox, 'id' | 'mode'> | null {
  const x1 = clamp(start.x, 0, imageWidth);
  const y1 = clamp(start.y, 0, imageHeight);
  const x2 = clamp(end.x, 0, imageWidth);
  const y2 = clamp(end.y, 0, imageHeight);

  const left = Math.floor(Math.min(x1, x2));
  const top = Math.floor(Math.min(y1, y2));
  const right = Math.ceil(Math.max(x1, x2));
  const bottom = Math.ceil(Math.max(y1, y2));

  const width = Math.min(imageWidth - left, right - left);
  const height = Math.min(imageHeight - top, bottom - top);

  if (width < 1 || height < 1) {
    return null;
  }

  return { x: left, y: top, width, height };
}

/**
 * Rejects accidental micro-taps while permitting intentional small redactions on high-res or low-res cards.
 */
export function isMeaningfulSelection(
  rect: { width: number; height: number },
  canvasDisplayWidth: number,
  imageWidth: number,
  minScreenPx = 4,
): boolean {
  if (canvasDisplayWidth <= 0 || imageWidth <= 0) {
    return false;
  }
  const screenScale = canvasDisplayWidth / imageWidth;
  return (
    rect.width >= 2 &&
    rect.height >= 2 &&
    rect.width * screenScale >= minScreenPx &&
    rect.height * screenScale >= minScreenPx
  );
}

/**
 * Fits image dimensions into available viewport space while preserving exact aspect ratio.
 */
export function computeFittedDimensions(
  imageWidth: number,
  imageHeight: number,
  maxWidth: number,
  maxHeight: number,
  maxUpscale = 2.5,
): Size {
  if (imageWidth <= 0 || imageHeight <= 0 || maxWidth <= 0 || maxHeight <= 0) {
    return { width: 0, height: 0 };
  }

  const scale = Math.min(maxWidth / imageWidth, maxHeight / imageHeight, maxUpscale);
  return {
    width: Math.max(1, Math.round(imageWidth * scale)),
    height: Math.max(1, Math.round(imageHeight * scale)),
  };
}

/**
 * Computes an appropriate backing pixel size for the preview canvases so Retina displays look sharp
 * while keeping memory bounded on mobile devices for large 4000px images.
 */
export function computePreviewBackingSize(
  imageWidth: number,
  imageHeight: number,
  displayWidth: number,
  displayHeight: number,
  devicePixelRatio = 1,
  maxPreviewDimension = 2048,
): Size {
  if (imageWidth <= 0 || imageHeight <= 0) {
    return { width: 0, height: 0 };
  }

  const imageLongest = Math.max(imageWidth, imageHeight);
  const desiredLongest = Math.ceil(Math.max(displayWidth, displayHeight) * Math.max(1, devicePixelRatio));
  const targetLongest = Math.min(imageLongest, maxPreviewDimension, Math.max(1024, desiredLongest));
  const scale = targetLongest / imageLongest;

  return {
    width: Math.max(1, Math.round(imageWidth * scale)),
    height: Math.max(1, Math.round(imageHeight * scale)),
  };
}

export const MIN_BOX_SIZE = 6;

export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

/**
 * Hit-tests redaction boxes in working-image coordinates, checking the topmost (last) box first.
 * Prefers exact hits over tolerance halo hits so overlapping neighbors do not steal direct taps.
 */
export function hitTestRedactions(
  point: Point,
  redactions: readonly RedactionBox[],
  hitTolerance = 0,
): RedactionBox | null {
  for (let i = redactions.length - 1; i >= 0; i--) {
    const box = redactions[i];
    if (!box || box.width <= 0 || box.height <= 0) {
      continue;
    }
    if (
      point.x >= box.x &&
      point.x <= box.x + box.width &&
      point.y >= box.y &&
      point.y <= box.y + box.height
    ) {
      return box;
    }
  }

  const tol = Math.max(0, hitTolerance);
  if (tol <= 0) {
    return null;
  }

  for (let i = redactions.length - 1; i >= 0; i--) {
    const box = redactions[i];
    if (!box || box.width <= 0 || box.height <= 0) {
      continue;
    }
    if (
      point.x >= box.x - tol &&
      point.x <= box.x + box.width + tol &&
      point.y >= box.y - tol &&
      point.y <= box.y + box.height + tol
    ) {
      return box;
    }
  }

  return null;
}

/**
 * Translates a box by (dx, dy) while keeping its full footprint inside [0, imageWidth] x [0, imageHeight].
 */
export function moveBoxClamped(
  box: Pick<RedactionBox, 'x' | 'y' | 'width' | 'height'>,
  dx: number,
  dy: number,
  imageWidth: number,
  imageHeight: number,
): { x: number; y: number; width: number; height: number } {
  if (imageWidth <= 0 || imageHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const width = clamp(box.width, 0, imageWidth);
  const height = clamp(box.height, 0, imageHeight);
  const x = clamp(box.x + dx, 0, Math.max(0, imageWidth - width));
  const y = clamp(box.y + dy, 0, Math.max(0, imageHeight - height));

  return { x, y, width, height };
}

/**
 * Resizes a box from one corner handle to pointerPoint, clamping inside [0, imageWidth] x [0, imageHeight]
 * and enforcing a minimum dimension of at least MIN_BOX_SIZE (6px) in image coordinates.
 */
export function resizeBoxClamped(
  box: Pick<RedactionBox, 'x' | 'y' | 'width' | 'height'>,
  handle: ResizeHandle,
  pointerPoint: Point,
  imageWidth: number,
  imageHeight: number,
  minSize = MIN_BOX_SIZE,
): { x: number; y: number; width: number; height: number } {
  if (imageWidth <= 0 || imageHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const effectiveMinWidth = Math.min(imageWidth, Math.max(MIN_BOX_SIZE, minSize));
  const effectiveMinHeight = Math.min(imageHeight, Math.max(MIN_BOX_SIZE, minSize));

  const left = clamp(box.x, 0, imageWidth);
  const top = clamp(box.y, 0, imageHeight);
  const right = clamp(box.x + box.width, left, imageWidth);
  const bottom = clamp(box.y + box.height, top, imageHeight);

  const px = clamp(pointerPoint.x, 0, imageWidth);
  const py = clamp(pointerPoint.y, 0, imageHeight);

  let newLeft = left;
  let newRight = right;
  let newTop = top;
  let newBottom = bottom;

  if (handle === 'nw' || handle === 'sw') {
    if (right >= effectiveMinWidth) {
      newLeft = clamp(px, 0, right - effectiveMinWidth);
      newRight = right;
    } else {
      newLeft = 0;
      newRight = effectiveMinWidth;
    }
  } else {
    if (imageWidth - left >= effectiveMinWidth) {
      newLeft = left;
      newRight = clamp(px, left + effectiveMinWidth, imageWidth);
    } else {
      newLeft = imageWidth - effectiveMinWidth;
      newRight = imageWidth;
    }
  }

  if (handle === 'nw' || handle === 'ne') {
    if (bottom >= effectiveMinHeight) {
      newTop = clamp(py, 0, bottom - effectiveMinHeight);
      newBottom = bottom;
    } else {
      newTop = 0;
      newBottom = effectiveMinHeight;
    }
  } else {
    if (imageHeight - top >= effectiveMinHeight) {
      newTop = top;
      newBottom = clamp(py, top + effectiveMinHeight, imageHeight);
    } else {
      newTop = imageHeight - effectiveMinHeight;
      newBottom = imageHeight;
    }
  }

  return {
    x: newLeft,
    y: newTop,
    width: newRight - newLeft,
    height: newBottom - newTop,
  };
}
