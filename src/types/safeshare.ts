export type RedactionMode = 'solid' | 'blur' | 'pixelate';

export type SensitiveFieldType = 'aadhaar' | 'pan' | 'dob' | 'mobile' | 'vid';

export type RedactionSource = 'manual' | 'aadhaar' | 'pan' | 'dob' | 'mobile' | 'vid' | 'qr';

export interface MaskOptions {
  maskVid: boolean;
}

export interface RedactionBox {
  id: string;
  /** X coordinate in working image pixel space */
  x: number;
  /** Y coordinate in working image pixel space */
  y: number;
  /** Width in working image pixel space */
  width: number;
  /** Height in working image pixel space */
  height: number;
  mode: RedactionMode;
  /** Origin of the redaction box (manual draw or auto-detected PII/QR) */
  source?: RedactionSource;
  /** Whether the box is locked against accidental modification or deletion */
  locked?: boolean;
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface WatermarkConfig {
  text: string;
  /** Opacity from 0 to 1 */
  opacity: number;
  /** Angle in degrees (-90 to 90) */
  angle: number;
  /** CSS hex color string */
  color: string;
  /** Normalized font size relative to 1000px longest side */
  size: number;
}

export interface DecodedImage {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  wasDownscaled: boolean;
  fileName: string;
  fileSize: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export type ExportFormat = 'png' | 'jpg';
