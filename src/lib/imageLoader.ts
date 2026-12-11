import type { DecodedImage } from '../types/safeshare';

export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_WORKING_DIMENSION = 4000;

export type ValidationErrorCode =
  | 'EMPTY_FILE'
  | 'TOO_LARGE'
  | 'HEIC'
  | 'PDF'
  | 'UNSUPPORTED_TYPE'
  | 'DECODE_FAILED';

export class FileValidationError extends Error {
  readonly code: ValidationErrorCode;

  constructor(code: ValidationErrorCode, message: string) {
    super(message);
    this.name = 'FileValidationError';
    this.code = code;
  }
}

type SupportedMime = 'image/jpeg' | 'image/png' | 'image/webp';

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'mif1',
  'msf1',
  'heim',
  'heis',
  'hevm',
  'hevs',
]);

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

export function detectFormatFromMagicBytes(
  bytes: Uint8Array,
): SupportedMime | 'heic' | 'pdf' | 'unknown' {
  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 4) === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: %PDF-
  if (bytes.length >= 5 && readAscii(bytes, 0, 5) === '%PDF-') {
    return 'pdf';
  }

  // ISO BMFF (HEIC/HEIF): ....ftyp<brand>
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    const brand = readAscii(bytes, 8, 4).toLowerCase();
    if (HEIC_BRANDS.has(brand)) {
      return 'heic';
    }
  }

  return 'unknown';
}

function getFileExtension(name: string): string {
  const dotIdx = name.lastIndexOf('.');
  return dotIdx >= 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Validates file type (JPG, PNG, WebP only; explicit errors for HEIC, PDF, and other formats)
 * and enforces the 15 MB size limit before decoding.
 */
export async function validateImageFile(file: File): Promise<SupportedMime> {
  if (file.size === 0) {
    throw new FileValidationError('EMPTY_FILE', 'The selected file is empty.');
  }

  const headerSlice = file.slice(0, 16);
  const headerBytes = new Uint8Array(await headerSlice.arrayBuffer());
  const detected = detectFormatFromMagicBytes(headerBytes);
  const mime = file.type.toLowerCase();
  const ext = getFileExtension(file.name);

  if (
    detected === 'heic' ||
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    mime === 'image/heic-sequence' ||
    mime === 'image/heif-sequence' ||
    ext === 'heic' ||
    ext === 'heif'
  ) {
    throw new FileValidationError(
      'HEIC',
      'HEIC/HEIF photos are not supported. Please convert the image to JPG, PNG, or WebP and try again.',
    );
  }

  if (detected === 'pdf' || mime === 'application/pdf' || ext === 'pdf') {
    throw new FileValidationError(
      'PDF',
      'PDF files are not supported. Please export or screenshot the page as a JPG, PNG, or WebP image.',
    );
  }

  if (detected === 'unknown') {
    const formatHint = ext ? `.${ext}` : mime || 'this file type';
    throw new FileValidationError(
      'UNSUPPORTED_TYPE',
      `Unsupported format (${formatHint}). SafeShare only accepts JPG, PNG, and WebP images.`,
    );
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new FileValidationError(
      'TOO_LARGE',
      `File is too large (${formatMegabytes(file.size)}). Maximum allowed size is 15 MB.`,
    );
  }

  return detected;
}

/**
 * Decodes an image file via createImageBitmap with EXIF orientation baked in ('from-image'),
 * and downscales proportionally if the longest side exceeds 4000px.
 */
export async function loadImageFile(file: File): Promise<DecodedImage> {
  const mimeType = await validateImageFile(file);

  let decoded: ImageBitmap;
  try {
    decoded = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new FileValidationError(
      'DECODE_FAILED',
      'Could not decode this image. The file may be corrupted or unsupported by your browser.',
    );
  }

  const originalWidth = decoded.width;
  const originalHeight = decoded.height;

  if (originalWidth <= 0 || originalHeight <= 0) {
    decoded.close();
    throw new FileValidationError('DECODE_FAILED', 'Image dimensions are invalid.');
  }

  const longestSide = Math.max(originalWidth, originalHeight);
  if (longestSide <= MAX_WORKING_DIMENSION) {
    return {
      bitmap: decoded,
      width: originalWidth,
      height: originalHeight,
      originalWidth,
      originalHeight,
      wasDownscaled: false,
      fileName: file.name,
      fileSize: file.size,
      mimeType,
    };
  }

  const scale = MAX_WORKING_DIMENSION / longestSide;
  const targetWidth = Math.max(1, Math.round(originalWidth * scale));
  const targetHeight = Math.max(1, Math.round(originalHeight * scale));

  const scratch = document.createElement('canvas');
  scratch.width = targetWidth;
  scratch.height = targetHeight;

  try {
    const ctx = scratch.getContext('2d');
    if (!ctx) {
      throw new FileValidationError('DECODE_FAILED', 'Canvas 2D context is unavailable.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded, 0, 0, targetWidth, targetHeight);

    const downscaled = await createImageBitmap(scratch);
    return {
      bitmap: downscaled,
      width: targetWidth,
      height: targetHeight,
      originalWidth,
      originalHeight,
      wasDownscaled: true,
      fileName: file.name,
      fileSize: file.size,
      mimeType,
    };
  } finally {
    decoded.close();
    scratch.width = 0;
    scratch.height = 0;
  }
}
