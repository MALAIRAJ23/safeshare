import type { LoggerMessage, PSM as TesseactPsm, Worker } from 'tesseract.js';
import type { DecodedImage, RedactionBox } from '../types/safeshare';
import { clamp } from './coordinates';

const OCR_TARGET_LONGEST_SIDE = 2000;

export interface OcrBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrSymbol {
  text: string;
  bbox: OcrBbox;
}

export interface OcrWord {
  text: string;
  bbox: OcrBbox;
  symbols?: OcrSymbol[];
}

export interface OcrLine {
  text: string;
  words: OcrWord[];
}

export interface OcrParagraph {
  lines: OcrLine[];
}

export interface OcrBlock {
  paragraphs: OcrParagraph[];
}

export interface OcrProgressUpdate {
  status: string;
  progress: number;
}

export interface OcrBlocksResult {
  blocks: OcrBlock[];
  ocrWidth: number;
  ocrHeight: number;
}

export interface AadhaarDetectionResult {
  boxes: Array<Omit<RedactionBox, 'id' | 'mode'>>;
  totalMatches: number;
  verhoeffVerifiedCount: number;
  verhoeffUnverifiedCount: number;
}

export interface MatchedCandidate {
  box: Omit<RedactionBox, 'id' | 'mode'>;
  verhoeffValid: boolean;
  wordIndices: number[];
}

// Verhoeff multiplication and permutation tables
const VERHOEFF_D: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/**
 * Validates a digit string against the Verhoeff checksum (used as a confidence hint only).
 */
export function verifyVerhoeff(digits: string): boolean {
  if (!/^\d+$/.test(digits)) {
    return false;
  }

  let checksum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = digits.charCodeAt(digits.length - 1 - i) - 48;
    const permRow = VERHOEFF_P[i % 8]!;
    checksum = VERHOEFF_D[checksum]![permRow[digit]!]!;
  }
  return checksum === 0;
}

export interface DigitToken {
  kind: 'digits';
  digits: string;
  bbox: OcrBbox;
  digitSymbols?: OcrBbox[];
  wordIndex: number;
}

export interface BreakToken {
  kind: 'break';
}

export type LineToken = DigitToken | BreakToken;

export function buildSubBbox(
  bbox: OcrBbox,
  startChar: number,
  endChar: number,
  totalChars: number,
): OcrBbox {
  if (totalChars <= 0) return bbox;
  const w = bbox.x1 - bbox.x0;
  return {
    x0: bbox.x0 + (w * startChar) / totalChars,
    y0: bbox.y0,
    x1: bbox.x0 + (w * endChar) / totalChars,
    y1: bbox.y1,
  };
}

export function unionBboxes(boxes: readonly OcrBbox[]): OcrBbox | null {
  if (boxes.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;

  for (const b of boxes) {
    if (b.x0 < x0) x0 = b.x0;
    if (b.y0 < y0) y0 = b.y0;
    if (b.x1 > x1) x1 = b.x1;
    if (b.y1 > y1) y1 = b.y1;
  }

  return { x0, y0, x1, y1 };
}

export function tokenizeLineWords(words: readonly OcrWord[]): LineToken[] {
  const tokens: LineToken[] = [];

  for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
    const word = words[wordIndex]!;
    const raw = word.text.trim();
    if (!raw) continue;

    // Standalone hyphen/dash connectors between 4-4-4 groups don't break a digit sequence
    if (/^[-–—]+$/.test(raw)) {
      continue;
    }

    // Strip common edge punctuation/noise and optional attached label prefix (e.g. "VID:9123", "No.1234")
    const edgeStripped = raw.replace(
      /^[,.;:()[\]"'|*•“”‘’]+|[,.;:()[\]"'|*•“”‘’]+$/g,
      '',
    );
    const labelStripped = edgeStripped.replace(/^[A-Za-z]{1,12}[:.#]\s*/, '');

    if (/^\d+(?:[-–—\s]+\d+)*$/.test(labelStripped)) {
      const parts = labelStripped.split(/[-–—\s]+/).filter(Boolean);
      const digitSymbols =
        word.symbols
          ?.filter((s) => /^\d$/.test(s.text.trim()))
          .map((s) => s.bbox) ?? [];
      const totalMatchedDigits = parts.reduce((sum, p) => sum + p.length, 0);
      const hasAlignedSymbols = digitSymbols.length === totalMatchedDigits;

      let symbolOffset = 0;
      let charSearchStart = 0;

      for (const part of parts) {
        let partBox: OcrBbox;
        let partSymbolBoxes: OcrBbox[] | undefined;

        if (hasAlignedSymbols) {
          partSymbolBoxes = digitSymbols.slice(symbolOffset, symbolOffset + part.length);
          partBox = unionBboxes(partSymbolBoxes)!;
          symbolOffset += part.length;
        } else {
          const idx = raw.indexOf(part, charSearchStart);
          const start = idx >= 0 ? idx : charSearchStart;
          const end = start + part.length;
          charSearchStart = end;
          partBox = buildSubBbox(word.bbox, start, end, raw.length);
        }

        tokens.push({
          kind: 'digits',
          digits: part,
          bbox: partBox,
          digitSymbols: partSymbolBoxes,
          wordIndex,
        });
      }
      continue;
    }

    tokens.push({ kind: 'break' });
  }

  return tokens;
}

export function splitContiguousDigitRuns(tokens: readonly LineToken[]): DigitToken[][] {
  const runs: DigitToken[][] = [];
  let current: DigitToken[] = [];

  for (const token of tokens) {
    if (token.kind === 'break') {
      if (current.length > 0) {
        runs.push(current);
        current = [];
      }
      continue;
    }

    const prev = current[current.length - 1];
    if (prev) {
      const charHeight = Math.max(prev.bbox.y1 - prev.bbox.y0, token.bbox.y1 - token.bbox.y0, 8);
      const horizontalGap = token.bbox.x0 - prev.bbox.x1;
      // Split across large column gaps so unrelated table fields don't merge into false 16-digit VIDs
      if (horizontalGap > Math.max(charHeight * 3.5, 40) || horizontalGap < -charHeight) {
        runs.push(current);
        current = [];
      }
    }

    current.push(token);
  }

  if (current.length > 0) {
    runs.push(current);
  }

  return runs;
}

export function toImageRect(
  ocrBox: OcrBbox,
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
  maxRightOcrX?: number,
): Omit<RedactionBox, 'id' | 'mode'> | null {
  const heightOcr = Math.max(1, ocrBox.y1 - ocrBox.y0);
  const padX = Math.max(2, Math.round(heightOcr * 0.1));
  const padY = Math.max(2, Math.round(heightOcr * 0.14));

  const x0Ocr = Math.max(0, ocrBox.x0 - padX);
  const y0Ocr = Math.max(0, ocrBox.y0 - padY);
  let x1Ocr = Math.min(ocrWidth, ocrBox.x1 + padX);
  if (maxRightOcrX !== undefined && maxRightOcrX >= ocrBox.x1) {
    x1Ocr = Math.min(x1Ocr, maxRightOcrX);
  }
  const y1Ocr = Math.min(ocrHeight, ocrBox.y1 + padY);

  const scaleX = imageWidth / ocrWidth;
  const scaleY = imageHeight / ocrHeight;

  const x = clamp(Math.floor(x0Ocr * scaleX), 0, imageWidth);
  const y = clamp(Math.floor(y0Ocr * scaleY), 0, imageHeight);
  const right = clamp(Math.ceil(x1Ocr * scaleX), 0, imageWidth);
  const bottom = clamp(Math.ceil(y1Ocr * scaleY), 0, imageHeight);

  const width = right - x;
  const height = bottom - y;

  if (width < 2 || height < 2) {
    return null;
  }

  return { x, y, width, height };
}

export function sliceTokenPrefixBox(
  token: DigitToken,
  prefixDigits: number,
): { box: OcrBbox; maxRightX: number } {
  if (token.digitSymbols && token.digitSymbols.length === token.digits.length) {
    const prefixBox = unionBboxes(token.digitSymbols.slice(0, prefixDigits))!;
    const nextDigitBox = token.digitSymbols[prefixDigits];
    const maxRightX = nextDigitBox ? Math.max(prefixBox.x1, nextDigitBox.x0 - 1) : prefixBox.x1;
    return { box: prefixBox, maxRightX };
  }

  const splitX =
    token.bbox.x0 + ((token.bbox.x1 - token.bbox.x0) * prefixDigits) / token.digits.length;
  return {
    box: {
      x0: token.bbox.x0,
      y0: token.bbox.y0,
      x1: splitX,
      y1: token.bbox.y1,
    },
    maxRightX: splitX,
  };
}

export function matchAadhaarFromRun(
  run: readonly DigitToken[],
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
): MatchedCandidate[] {
  const candidates: MatchedCandidate[] = [];
  const totalDigits = run.reduce((sum, t) => sum + t.digits.length, 0);
  // Ignore 16-digit VIDs (whether 16 continuous or 4-4-4-4)
  if (totalDigits === 16) {
    return candidates;
  }

  const shape = run.map((t) => t.digits.length).join('-');
  let rect: Omit<RedactionBox, 'id' | 'mode'> | null = null;
  const digits12 = run.map((t) => t.digits).join('');

  if (shape === '4-4-4') {
    const firstEightBox = unionBboxes([run[0]!.bbox, run[1]!.bbox]);
    if (firstEightBox) {
      rect = toImageRect(
        firstEightBox,
        ocrWidth,
        ocrHeight,
        imageWidth,
        imageHeight,
        run[2]!.bbox.x0 - 1,
      );
    }
  } else if (shape === '8-4') {
    rect = toImageRect(
      run[0]!.bbox,
      ocrWidth,
      ocrHeight,
      imageWidth,
      imageHeight,
      run[1]!.bbox.x0 - 1,
    );
  } else if (shape === '4-8') {
    const prefix = sliceTokenPrefixBox(run[1]!, 4);
    const firstEightBox = unionBboxes([run[0]!.bbox, prefix.box]);
    if (firstEightBox) {
      rect = toImageRect(
        firstEightBox,
        ocrWidth,
        ocrHeight,
        imageWidth,
        imageHeight,
        prefix.maxRightX,
      );
    }
  } else if (shape === '12') {
    const prefix = sliceTokenPrefixBox(run[0]!, 8);
    rect = toImageRect(
      prefix.box,
      ocrWidth,
      ocrHeight,
      imageWidth,
      imageHeight,
      prefix.maxRightX,
    );
  } else {
    // Check individual 12-digit continuous tokens inside mixed runs (not 16-digit)
    for (const token of run) {
      if (token.digits.length === 12) {
        const prefix = sliceTokenPrefixBox(token, 8);
        const singleRect = toImageRect(
          prefix.box,
          ocrWidth,
          ocrHeight,
          imageWidth,
          imageHeight,
          prefix.maxRightX,
        );
        if (singleRect) {
          candidates.push({
            box: singleRect,
            verhoeffValid: verifyVerhoeff(token.digits),
            wordIndices: [token.wordIndex],
          });
        }
      }
    }
    return candidates;
  }

  if (rect) {
    candidates.push({
      box: rect,
      verhoeffValid: verifyVerhoeff(digits12),
      wordIndices: Array.from(new Set(run.map((t) => t.wordIndex))),
    });
  }

  return candidates;
}

function matchAadhaarCandidatesFromBlocks(
  blocks: readonly OcrBlock[],
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
): MatchedCandidate[] {
  const candidates: MatchedCandidate[] = [];

  if (ocrWidth <= 0 || ocrHeight <= 0 || imageWidth <= 0 || imageHeight <= 0) {
    return candidates;
  }

  for (const block of blocks) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        const tokens = tokenizeLineWords(line.words ?? []);
        const runs = splitContiguousDigitRuns(tokens);

        for (const run of runs) {
          candidates.push(
            ...matchAadhaarFromRun(run, ocrWidth, ocrHeight, imageWidth, imageHeight),
          );
        }
      }
    }
  }

  return candidates;
}

function summarizeCandidates(candidates: readonly MatchedCandidate[]): AadhaarDetectionResult {
  const uniqueBoxes: Array<Omit<RedactionBox, 'id' | 'mode'>> = [];
  let verhoeffVerifiedCount = 0;
  let verhoeffUnverifiedCount = 0;

  for (const cand of candidates) {
    const isDuplicate = uniqueBoxes.some((existing) => {
      const candArea = cand.box.width * cand.box.height;
      const existingArea = existing.width * existing.height;
      if (candArea <= 0 || existingArea <= 0) return false;
      const overlap = intersectionArea(cand.box, existing);
      return overlap / Math.min(candArea, existingArea) >= 0.65;
    });

    if (isDuplicate) continue;

    uniqueBoxes.push(cand.box);
    if (cand.verhoeffValid) {
      verhoeffVerifiedCount += 1;
    } else {
      verhoeffUnverifiedCount += 1;
    }
  }

  return {
    boxes: uniqueBoxes,
    totalMatches: uniqueBoxes.length,
    verhoeffVerifiedCount,
    verhoeffUnverifiedCount,
  };
}

/**
 * Matches Aadhaar numbers (4-4-4 or 12 continuous digits) at line level while ignoring
 * 16-digit Virtual IDs (VID), masking only the first 8 digits and keeping the last 4 visible.
 */
export function findAadhaarMaskBoxesFromBlocks(
  blocks: readonly OcrBlock[],
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
): AadhaarDetectionResult {
  const candidates = matchAadhaarCandidatesFromBlocks(
    blocks,
    ocrWidth,
    ocrHeight,
    imageWidth,
    imageHeight,
  );
  return summarizeCandidates(candidates);
}

export function intersectionArea(
  a: Pick<RedactionBox, 'x' | 'y' | 'width' | 'height'>,
  b: Pick<RedactionBox, 'x' | 'y' | 'width' | 'height'>,
): number {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return xOverlap * yOverlap;
}

/**
 * Filters out candidate boxes that overlap >= threshold (default 65%) with existing solid redactions
 * or earlier accepted candidates in the same batch.
 */
export function filterNonOverlappingBoxes<T extends Pick<RedactionBox, 'x' | 'y' | 'width' | 'height'>>(
  candidates: readonly T[],
  existingRedactions: readonly RedactionBox[],
  overlapThreshold = 0.65,
): T[] {
  const solidExisting: Array<Pick<RedactionBox, 'x' | 'y' | 'width' | 'height'>> =
    existingRedactions.filter((box) => box.mode === 'solid');

  const unique: T[] = [];

  for (const cand of candidates) {
    const candArea = cand.width * cand.height;
    if (candArea <= 0) continue;

    const alreadyMasked = solidExisting.some((existing) => {
      const existingArea = existing.width * existing.height;
      if (existingArea <= 0) return false;
      const overlap = intersectionArea(cand, existing);
      return overlap / Math.min(candArea, existingArea) >= overlapThreshold;
    });

    if (!alreadyMasked) {
      unique.push(cand);
      solidExisting.push(cand);
    }
  }

  return unique;
}

/**
 * Prevents adding duplicate solid-black masks when Auto-mask Aadhaar is run more than once.
 */
export function filterDuplicateMaskBoxes(
  candidates: readonly Omit<RedactionBox, 'id' | 'mode'>[],
  existingRedactions: readonly RedactionBox[],
): Array<Omit<RedactionBox, 'id' | 'mode'>> {
  return filterNonOverlappingBoxes(candidates, existingRedactions);
}

/**
 * Builds a separate grayscale copy of the base image scaled to ~2000px longest side for OCR.
 */
function renderGrayscaleOcrCanvas(image: DecodedImage): {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
} {
  const longest = Math.max(image.width, image.height);
  const scale = OCR_TARGET_LONGEST_SIDE / longest;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('Canvas 2D context is unavailable for OCR preprocessing.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image.bitmap, 0, 0, width, height);

  const imgData = ctx.getImageData(0, 0, width, height);
  const pixels = imgData.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = ((pixels[i] ?? 0) * 77 + (pixels[i + 1] ?? 0) * 150 + (pixels[i + 2] ?? 0) * 29) >> 8;
    pixels[i] = gray;
    pixels[i + 1] = gray;
    pixels[i + 2] = gray;
    pixels[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);

  return { canvas, width, height };
}

function getTesseractPaths(): { workerPath: string; corePath: string; langPath: string } {
  const rawBase = import.meta.env.BASE_URL || '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return {
    workerPath: `${base}tesseract/worker.min.js`,
    corePath: `${base}tesseract`,
    langPath: `${base}tesseract`,
  };
}

let singletonWorkerPromise: Promise<{ worker: Worker; psm: typeof TesseactPsm }> | null = null;
let recognizeQueue: Promise<unknown> = Promise.resolve();
let activeProgressCallback: ((update: OcrProgressUpdate) => void) | null = null;

function handleWorkerLogger(msg: LoggerMessage): void {
  if (!activeProgressCallback) return;
  const progress = Number.isFinite(msg.progress) ? clamp(msg.progress, 0, 1) : 0;
  activeProgressCallback({
    status: msg.status || 'processing',
    progress,
  });
}

async function getReusableWorker(): Promise<{ worker: Worker; psm: typeof TesseactPsm }> {
  if (!singletonWorkerPromise) {
    singletonWorkerPromise = (async () => {
      const { createWorker, OEM, PSM } = await import('tesseract.js');
      const { workerPath, corePath, langPath } = getTesseractPaths();

      const worker = await createWorker('eng', OEM.LSTM_ONLY, {
        workerPath,
        corePath,
        langPath,
        workerBlobURL: false,
        gzip: true,
        cacheMethod: 'none',
        logger: handleWorkerLogger,
        errorHandler: () => {
          // Rejections propagate through worker method promises without logging OCR details
        },
      });
      return { worker, psm: PSM };
    })().catch((err) => {
      singletonWorkerPromise = null;
      throw err;
    });
  }

  return singletonWorkerPromise;
}

/**
 * Runs dual-pass OCR (SPARSE_TEXT + AUTO) once on a ~2000px grayscale copy using the
 * shared lazy singleton Tesseract worker and serialized queue, returning all block/line/word/symbol output.
 */
export function runOcrBlocks(
  image: DecodedImage,
  onProgress?: (update: OcrProgressUpdate) => void,
): Promise<OcrBlocksResult> {
  const runTask = async (): Promise<OcrBlocksResult> => {
    let ocrCanvas: HTMLCanvasElement | null = null;
    let passIndex = 0;

    activeProgressCallback = onProgress
      ? (update) => {
          const isRecognizing = update.status.toLowerCase().includes('recogniz');
          if (!isRecognizing) {
            onProgress({ status: update.status, progress: update.progress * 0.25 });
            return;
          }
          const base = passIndex === 0 ? 0.25 : 0.625;
          onProgress({
            status: update.status,
            progress: clamp(base + update.progress * 0.375, 0, 1),
          });
        }
      : null;

    try {
      onProgress?.({ status: 'loading OCR engine', progress: 0 });
      const { worker, psm } = await getReusableWorker();

      const prepared = renderGrayscaleOcrCanvas(image);
      ocrCanvas = prepared.canvas;

      const allBlocks: OcrBlock[] = [];
      const psmPasses = [psm.SPARSE_TEXT, psm.AUTO];

      for (let i = 0; i < psmPasses.length; i++) {
        passIndex = i;
        await worker.setParameters({
          tessedit_pageseg_mode: psmPasses[i]!,
          user_defined_dpi: '300',
        });
        const result = await worker.recognize(
          ocrCanvas,
          undefined,
          { blocks: true, text: false },
        );
        allBlocks.push(...((result.data.blocks ?? []) as OcrBlock[]));
      }

      return {
        blocks: allBlocks,
        ocrWidth: prepared.width,
        ocrHeight: prepared.height,
      };
    } finally {
      activeProgressCallback = null;
      if (ocrCanvas) {
        ocrCanvas.width = 0;
        ocrCanvas.height = 0;
      }
    }
  };

  const queued = recognizeQueue.then(runTask, runTask);
  recognizeQueue = queued.then(
    () => undefined,
    () => undefined,
  );
  return queued;
}

/**
 * Lazy-loads Tesseract.js on demand using self-hosted assets under public/tesseract/,
 * reuses one worker, runs dual-pass OCR (SPARSE_TEXT + AUTO) on a ~2000px grayscale copy
 * so both large and small occurrences on mixed-script cards are caught, and returns
 * Aadhaar mask boxes mapped back to working/original image coordinates.
 */
export async function detectAadhaarNumbers(
  image: DecodedImage,
  onProgress?: (update: OcrProgressUpdate) => void,
): Promise<AadhaarDetectionResult> {
  const { blocks, ocrWidth, ocrHeight } = await runOcrBlocks(image, onProgress);
  return findAadhaarMaskBoxesFromBlocks(blocks, ocrWidth, ocrHeight, image.width, image.height);
}
