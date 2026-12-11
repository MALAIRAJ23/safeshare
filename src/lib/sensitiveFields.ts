import type {
  DecodedImage,
  MaskOptions,
  RedactionBox,
  SensitiveFieldType,
} from '../types/safeshare';
import {
  buildSubBbox,
  filterNonOverlappingBoxes,
  intersectionArea,
  matchAadhaarFromRun,
  runOcrBlocks,
  sliceTokenPrefixBox,
  splitContiguousDigitRuns,
  toImageRect,
  tokenizeLineWords,
  unionBboxes,
  type DigitToken,
  type OcrBbox,
  type OcrBlock,
  type OcrProgressUpdate,
  type OcrWord,
} from './aadhaarOcr';

/** Number of leading PAN characters masked (6 of 10), keeping the last 4 characters visible. */
export const PAN_MASKED_PREFIX_CHARS = 6;

const VID_MASKED_PREFIX_DIGITS = 12;

export interface DetectedFieldBox {
  x: number;
  y: number;
  width: number;
  height: number;
  type: SensitiveFieldType;
  verhoeffValid?: boolean;
}

export interface AllFieldsDetectionResult {
  boxes: DetectedFieldBox[];
  counts: Record<SensitiveFieldType, number>;
  aadhaarVerhoeffVerifiedCount: number;
  aadhaarVerhoeffUnverifiedCount: number;
}

interface LineWordSpan {
  word: OcrWord;
  wordIndex: number;
  trimmedText: string;
  startChar: number;
  endChar: number;
}

interface BuiltLineText {
  joinedText: string;
  spans: LineWordSpan[];
}

const OCR_TO_LETTER: Readonly<Record<string, string>> = {
  '0': 'O',
  '1': 'I',
  '5': 'S',
  '8': 'B',
};

const OCR_TO_DIGIT: Readonly<Record<string, string>> = {
  O: '0',
  I: '1',
  S: '5',
  B: '8',
};

const DOB_LABEL_RE =
  /(?:^|[^A-Za-z])(?:d\.?\s*o\.?\s*b\.?|date\s+of\s+birth|year\s+of\s+birth|y\.?\s*o\.?\s*b\.?|birth)(?=$|[^A-Za-z])/gi;

const NON_DOB_DATE_LABEL_RE =
  /(?:^|[^A-Za-z])(?:issued?|download(?:ed)?|print(?:ed)?|generated|valid(?:ity)?|thru|till|expir(?:y|es|ed)?|exp\.?\s*date|d\.?\s*o\.?\s*[ie]\.?|enrol(?:l)?ment|updated?)(?=$|[^A-Za-z])/gi;

const YOB_TRAIL_LINE_RE =
  /(?:^|[^A-Za-z])(?:year\s+of\s+birth|y\.?\s*o\.?\s*b\.?|birth\s+year)[ \t]*[:\-–—.]?[ \t]*$/i;

const YOB_INLINE_RE =
  /(?:^|[^A-Za-z])(?:year\s+of\s+birth|y\.?\s*o\.?\s*b\.?|birth\s+year)[ \t]*[:\-–—.]?[ \t]*(\d{4})(?=$|[^0-9A-Za-z])/gi;

const FULL_DATE_RE =
  /(?:^|[^0-9A-Za-z])(\d{1,2}) ?([./-]) ?(\d{1,2}) ?\2 ?(\d{4})(?=$|[^0-9A-Za-z])/g;

const PAN_CANDIDATE_RE =
  /(?:^|[^A-Za-z0-9])([A-Za-z0-9]{10})(?=$|[^A-Za-z0-9])/g;

const MOBILE_RE =
  /(?:^|[^0-9A-Za-z+])((?:\(\s*\+91\s*\)[ -]?|\+91[ -]?|91[ -]|0[ -]?)?(?:[6-9]\d{9}|[6-9]\d{4}[ -]\d{5}|[6-9]\d{3}[ -]\d{6}|[6-9]\d{2}[ -]\d{3}[ -]\d{4}|[6-9]\d{3}[ -]\d{3}[ -]\d{3}))(?=$|[^0-9A-Za-z])/g;

function createEmptyCounts(): Record<SensitiveFieldType, number> {
  return {
    aadhaar: 0,
    pan: 0,
    dob: 0,
    mobile: 0,
    vid: 0,
  };
}

function buildLineText(words: readonly OcrWord[]): BuiltLineText {
  const spans: LineWordSpan[] = [];
  let joinedText = '';
  let prevWord: OcrWord | null = null;

  for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
    const word = words[wordIndex]!;
    const trimmedText = word.text.trim();
    if (!trimmedText) continue;

    if (prevWord) {
      const charHeight = Math.max(
        prevWord.bbox.y1 - prevWord.bbox.y0,
        word.bbox.y1 - word.bbox.y0,
        8,
      );
      const horizontalGap = word.bbox.x0 - prevWord.bbox.x1;
      const sep =
        horizontalGap > Math.max(charHeight * 2.5, 30) || horizontalGap < -charHeight
          ? '\t'
          : ' ';
      joinedText += sep;
    }

    const startChar = joinedText.length;
    joinedText += trimmedText;
    const endChar = joinedText.length;

    spans.push({
      word,
      wordIndex,
      trimmedText,
      startChar,
      endChar,
    });

    prevWord = word;
  }

  return { joinedText, spans };
}

function nonWhitespaceCharIndex(text: string, index: number): number {
  let count = 0;
  for (let i = 0; i < index && i < text.length; i++) {
    if (!/\s/.test(text[i]!)) {
      count += 1;
    }
  }
  return count;
}

function bboxRangeFromLineSpans(
  spans: readonly LineWordSpan[],
  startChar: number,
  endChar: number,
): OcrBbox | null {
  if (endChar <= startChar) return null;
  const boxes: OcrBbox[] = [];

  for (const span of spans) {
    if (span.endChar <= startChar || span.startChar >= endChar) {
      continue;
    }

    const localStart = Math.max(0, startChar - span.startChar);
    const localEnd = Math.min(span.trimmedText.length, endChar - span.startChar);
    if (localEnd <= localStart) continue;

    if (localStart === 0 && localEnd === span.trimmedText.length) {
      boxes.push(span.word.bbox);
      continue;
    }

    const nonWsSymbols = span.word.symbols?.filter((s) => s.text.trim().length > 0);
    const nonWsLength = span.trimmedText.replace(/\s+/g, '').length;

    if (nonWsSymbols && nonWsSymbols.length === nonWsLength) {
      const symStart = nonWhitespaceCharIndex(span.trimmedText, localStart);
      const symEnd = nonWhitespaceCharIndex(span.trimmedText, localEnd);
      const slicedSymbols = nonWsSymbols.slice(symStart, symEnd).map((s) => s.bbox);
      const symUnion = unionBboxes(slicedSymbols);
      if (symUnion) {
        boxes.push(symUnion);
        continue;
      }
    }

    boxes.push(buildSubBbox(span.word.bbox, localStart, localEnd, span.trimmedText.length));
  }

  return unionBboxes(boxes);
}

function spanOverlapsReservedWord(
  spans: readonly LineWordSpan[],
  startChar: number,
  endChar: number,
  reservedWordIndices: ReadonlySet<number>,
): boolean {
  for (const span of spans) {
    if (span.endChar <= startChar || span.startChar >= endChar) {
      continue;
    }
    if (reservedWordIndices.has(span.wordIndex)) {
      return true;
    }
  }
  return false;
}

function findLastMatchIndex(text: string, pattern: RegExp): number {
  pattern.lastIndex = 0;
  let lastIdx = -1;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    lastIdx = match.index;
    if (match.index === pattern.lastIndex) {
      pattern.lastIndex += 1;
    }
  }
  return lastIdx;
}

function isValidPanCandidate(raw: string): boolean {
  if (raw.length !== 10) return false;
  const upper = raw.toUpperCase();

  let rawLetterCountInLetterSlots = 0;
  let rawDigitCountInDigitSlots = 0;
  let normalized = '';

  for (let i = 0; i < 10; i++) {
    const ch = upper[i]!;
    const isDigitSlot = i >= 5 && i <= 8;

    if (isDigitSlot) {
      if (ch >= '0' && ch <= '9') {
        rawDigitCountInDigitSlots += 1;
        normalized += ch;
      } else {
        const mapped = OCR_TO_DIGIT[ch];
        if (!mapped) return false;
        normalized += mapped;
      }
    } else {
      if (ch >= 'A' && ch <= 'Z') {
        rawLetterCountInLetterSlots += 1;
        normalized += ch;
      } else {
        const mapped = OCR_TO_LETTER[ch];
        if (!mapped) return false;
        normalized += mapped;
      }
    }
  }

  // Require at least one actual digit in slots 5-8 and one actual letter in slots 0-4,9
  // so 10-letter English words (e.g. "COMMISSION") and 10-digit numbers don't false-positive.
  if (rawDigitCountInDigitSlots === 0 || rawLetterCountInLetterSlots === 0) {
    return false;
  }

  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalized);
}

/**
 * Matches 16-digit Virtual IDs (4-4-4-4, 16 continuous, or 4-aligned splits) and masks the first 12 digits
 * while keeping the last 4 digits visible (matching Aadhaar partial-masking style).
 */
function matchVidFromRun(
  run: readonly DigitToken[],
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
  emitMask: boolean,
): { boxes: DetectedFieldBox[]; wordIndices: number[] } {
  const boxes: DetectedFieldBox[] = [];
  const wordIndices: number[] = [];
  const totalDigits = run.reduce((sum, t) => sum + t.digits.length, 0);

  if (totalDigits === 16 && run.every((t) => t.digits.length % 4 === 0)) {
    for (const token of run) {
      wordIndices.push(token.wordIndex);
    }
    if (!emitMask) {
      return { boxes, wordIndices };
    }

    const prefixBoxes: OcrBbox[] = [];
    let remaining = VID_MASKED_PREFIX_DIGITS;
    let maxRightOcrX: number | undefined;

    for (const token of run) {
      if (remaining <= 0) {
        maxRightOcrX = token.bbox.x0 - 1;
        break;
      }
      if (token.digits.length <= remaining) {
        prefixBoxes.push(token.bbox);
        remaining -= token.digits.length;
      } else {
        const sliced = sliceTokenPrefixBox(token, remaining);
        prefixBoxes.push(sliced.box);
        maxRightOcrX = sliced.maxRightX;
        remaining = 0;
        break;
      }
    }

    const unioned = unionBboxes(prefixBoxes);
    if (unioned) {
      const rect = toImageRect(
        unioned,
        ocrWidth,
        ocrHeight,
        imageWidth,
        imageHeight,
        maxRightOcrX,
      );
      if (rect) {
        boxes.push({ ...rect, type: 'vid' });
      }
    }
    return { boxes, wordIndices };
  }

  // Handle individual 16-digit continuous tokens inside mixed runs
  for (const token of run) {
    if (token.digits.length === 16) {
      wordIndices.push(token.wordIndex);
      if (emitMask) {
        const sliced = sliceTokenPrefixBox(token, VID_MASKED_PREFIX_DIGITS);
        const rect = toImageRect(
          sliced.box,
          ocrWidth,
          ocrHeight,
          imageWidth,
          imageHeight,
          sliced.maxRightX,
        );
        if (rect) {
          boxes.push({ ...rect, type: 'vid' });
        }
      }
    }
  }

  return { boxes, wordIndices };
}

function detectPanInLine(
  lineText: BuiltLineText,
  reservedWordIndices: ReadonlySet<number>,
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
): DetectedFieldBox[] {
  const results: DetectedFieldBox[] = [];
  PAN_CANDIDATE_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = PAN_CANDIDATE_RE.exec(lineText.joinedText)) !== null) {
    const rawPan = match[1]!;
    const panStart = match.index + (match[0].length - rawPan.length);
    const panEnd = panStart + rawPan.length;

    if (spanOverlapsReservedWord(lineText.spans, panStart, panEnd, reservedWordIndices)) {
      continue;
    }

    if (!isValidPanCandidate(rawPan)) {
      continue;
    }

    const maskedBox = bboxRangeFromLineSpans(
      lineText.spans,
      panStart,
      panStart + PAN_MASKED_PREFIX_CHARS,
    );
    if (!maskedBox) continue;

    const keptSuffixBox = bboxRangeFromLineSpans(
      lineText.spans,
      panStart + PAN_MASKED_PREFIX_CHARS,
      panEnd,
    );
    const maxRightOcrX = keptSuffixBox
      ? Math.max(maskedBox.x1, keptSuffixBox.x0 - 1)
      : maskedBox.x1;

    const rect = toImageRect(
      maskedBox,
      ocrWidth,
      ocrHeight,
      imageWidth,
      imageHeight,
      maxRightOcrX,
    );
    if (rect) {
      results.push({ ...rect, type: 'pan' });
    }
  }

  return results;
}

function detectDobInLine(
  lineText: BuiltLineText,
  reservedWordIndices: ReadonlySet<number>,
  prevLineState: { nonDobPending: boolean; yobPending: boolean },
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
): { boxes: DetectedFieldBox[]; nextNonDobPending: boolean; nextYobPending: boolean } {
  const boxes: DetectedFieldBox[] = [];
  const text = lineText.joinedText;
  let sawAnyPlausibleDate = false;

  FULL_DATE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FULL_DATE_RE.exec(text)) !== null) {
    const day = Number(match[1]);
    const month = Number(match[3]);
    const year = Number(match[4]);

    if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900 || year > 2099) {
      continue;
    }

    sawAnyPlausibleDate = true;
    const leadingNonAlnum = match[0].length - (match[0].trimStart().length || 0);
    // Find exact start of day digits inside match[0]
    const dayOffsetInFull = match[0].indexOf(match[1]!);
    const dateStart = match.index + (dayOffsetInFull >= 0 ? dayOffsetInFull : leadingNonAlnum);
    const dateEnd = match.index + match[0].length;

    if (spanOverlapsReservedWord(lineText.spans, dateStart, dateEnd, reservedWordIndices)) {
      continue;
    }

    const prefixText = text.slice(0, dateStart);
    const lastDobIdx = findLastMatchIndex(prefixText, DOB_LABEL_RE);
    const lastNonDobIdx = findLastMatchIndex(prefixText, NON_DOB_DATE_LABEL_RE);

    if (lastNonDobIdx > lastDobIdx) {
      continue;
    }
    if (lastDobIdx === -1 && lastNonDobIdx === -1 && prevLineState.nonDobPending) {
      continue;
    }

    const dateBox = bboxRangeFromLineSpans(lineText.spans, dateStart, dateEnd);
    if (!dateBox) continue;

    const rect = toImageRect(dateBox, ocrWidth, ocrHeight, imageWidth, imageHeight);
    if (rect) {
      boxes.push({ ...rect, type: 'dob' });
    }
  }

  let matchedYob = false;
  YOB_INLINE_RE.lastIndex = 0;
  while ((match = YOB_INLINE_RE.exec(text)) !== null) {
    const yearStr = match[1]!;
    const year = Number(yearStr);
    if (year < 1900 || year > 2099) continue;

    const yearStart = match.index + match[0].length - yearStr.length;
    const yearEnd = yearStart + yearStr.length;

    if (spanOverlapsReservedWord(lineText.spans, yearStart, yearEnd, reservedWordIndices)) {
      continue;
    }

    const yearBox = bboxRangeFromLineSpans(lineText.spans, yearStart, yearEnd);
    if (!yearBox) continue;

    const rect = toImageRect(yearBox, ocrWidth, ocrHeight, imageWidth, imageHeight);
    if (rect) {
      boxes.push({ ...rect, type: 'dob' });
      matchedYob = true;
    }
  }

  if (!sawAnyPlausibleDate && !matchedYob && prevLineState.yobPending) {
    const wrappedYearMatch = /^[ \t]*(\d{4})(?=$|[^0-9A-Za-z])/.exec(text);
    if (wrappedYearMatch) {
      const yearStr = wrappedYearMatch[1]!;
      const year = Number(yearStr);
      if (year >= 1900 && year <= 2099) {
        const yearStart = wrappedYearMatch[0].indexOf(yearStr);
        const yearEnd = yearStart + yearStr.length;
        if (!spanOverlapsReservedWord(lineText.spans, yearStart, yearEnd, reservedWordIndices)) {
          const yearBox = bboxRangeFromLineSpans(lineText.spans, yearStart, yearEnd);
          if (yearBox) {
            const rect = toImageRect(yearBox, ocrWidth, ocrHeight, imageWidth, imageHeight);
            if (rect) {
              boxes.push({ ...rect, type: 'dob' });
              matchedYob = true;
            }
          }
        }
      }
    }
  }

  const lineLastDobIdx = findLastMatchIndex(text, DOB_LABEL_RE);
  const lineLastNonDobIdx = findLastMatchIndex(text, NON_DOB_DATE_LABEL_RE);
  const nextNonDobPending =
    !sawAnyPlausibleDate && !matchedYob && lineLastNonDobIdx > lineLastDobIdx;
  const nextYobPending = !sawAnyPlausibleDate && !matchedYob && YOB_TRAIL_LINE_RE.test(text);

  return { boxes, nextNonDobPending, nextYobPending };
}

function detectMobileInLine(
  lineText: BuiltLineText,
  reservedWordIndices: ReadonlySet<number>,
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
): DetectedFieldBox[] {
  const results: DetectedFieldBox[] = [];
  const text = lineText.joinedText;
  MOBILE_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = MOBILE_RE.exec(text)) !== null) {
    const mobileText = match[1]!;
    const matchStart = match.index + (match[0].length - mobileText.length);
    const matchEnd = matchStart + mobileText.length;

    // Reject hyphenated extensions of longer numeric IDs (e.g. "1234-9876543210" or "9876543210-1234")
    if (/\d[-–—]$/.test(text.slice(0, matchStart)) || /^[-–—]\d/.test(text.slice(matchEnd))) {
      continue;
    }

    if (spanOverlapsReservedWord(lineText.spans, matchStart, matchEnd, reservedWordIndices)) {
      continue;
    }

    // Mask prefix + first 8 mobile digits, keeping only the last 2 digits visible
    let digitsSeenFromEnd = 0;
    let cutOffset = -1;
    for (let i = mobileText.length - 1; i >= 0; i--) {
      const ch = mobileText[i]!;
      if (ch >= '0' && ch <= '9') {
        digitsSeenFromEnd += 1;
        if (digitsSeenFromEnd === 2) {
          cutOffset = i;
          break;
        }
      }
    }
    if (cutOffset <= 0) continue;

    const maskedBox = bboxRangeFromLineSpans(lineText.spans, matchStart, matchStart + cutOffset);
    if (!maskedBox) continue;

    const keptLastTwoBox = bboxRangeFromLineSpans(
      lineText.spans,
      matchStart + cutOffset,
      matchEnd,
    );
    const maxRightOcrX = keptLastTwoBox
      ? Math.max(maskedBox.x1, keptLastTwoBox.x0 - 1)
      : maskedBox.x1;

    const rect = toImageRect(
      maskedBox,
      ocrWidth,
      ocrHeight,
      imageWidth,
      imageHeight,
      maxRightOcrX,
    );
    if (rect) {
      results.push({ ...rect, type: 'mobile' });
    }
  }

  return results;
}

function deduplicateAndSummarize(
  candidates: readonly DetectedFieldBox[],
): AllFieldsDetectionResult {
  const uniqueBoxes: DetectedFieldBox[] = [];
  const counts = createEmptyCounts();
  let aadhaarVerhoeffVerifiedCount = 0;
  let aadhaarVerhoeffUnverifiedCount = 0;

  for (const cand of candidates) {
    const candArea = cand.width * cand.height;
    if (candArea <= 0) continue;

    const isDuplicate = uniqueBoxes.some((existing) => {
      const existingArea = existing.width * existing.height;
      if (existingArea <= 0) return false;
      const overlap = intersectionArea(cand, existing);
      return overlap / Math.min(candArea, existingArea) >= 0.65;
    });

    if (isDuplicate) continue;

    uniqueBoxes.push(cand);
    counts[cand.type] += 1;

    if (cand.type === 'aadhaar') {
      if (cand.verhoeffValid) {
        aadhaarVerhoeffVerifiedCount += 1;
      } else {
        aadhaarVerhoeffUnverifiedCount += 1;
      }
    }
  }

  return {
    boxes: uniqueBoxes,
    counts,
    aadhaarVerhoeffVerifiedCount,
    aadhaarVerhoeffUnverifiedCount,
  };
}

/**
 * Detects Aadhaar, optional VID (16-digit), PAN, DOB, and Indian mobile numbers from OCR blocks,
 * applying partial masking where appropriate (first 8 of Aadhaar, first 12 of VID, first 6 of PAN,
 * all but last 2 of Mobile, full DOB) and 65% overlap deduplication within the run.
 */
export function findSensitiveFieldsFromBlocks(
  blocks: readonly OcrBlock[],
  ocrWidth: number,
  ocrHeight: number,
  imageWidth: number,
  imageHeight: number,
  options?: MaskOptions,
): AllFieldsDetectionResult {
  if (ocrWidth <= 0 || ocrHeight <= 0 || imageWidth <= 0 || imageHeight <= 0) {
    return {
      boxes: [],
      counts: createEmptyCounts(),
      aadhaarVerhoeffVerifiedCount: 0,
      aadhaarVerhoeffUnverifiedCount: 0,
    };
  }

  const maskVid = options?.maskVid === true;
  const candidates: DetectedFieldBox[] = [];

  for (const block of blocks) {
    for (const paragraph of block.paragraphs ?? []) {
      let prevLineDobState = { nonDobPending: false, yobPending: false };

      for (const line of paragraph.lines ?? []) {
        const words = line.words ?? [];
        const tokens = tokenizeLineWords(words);
        const runs = splitContiguousDigitRuns(tokens);
        const reservedWordIndices = new Set<number>();

        // 1. Aadhaar and VID runs (always reserve 12-digit Aadhaar and 16-digit VID word indices
        //    so Mobile detection never masks a 10-digit substring inside them)
        for (const run of runs) {
          const aadhaarMatches = matchAadhaarFromRun(
            run,
            ocrWidth,
            ocrHeight,
            imageWidth,
            imageHeight,
          );
          for (const match of aadhaarMatches) {
            for (const idx of match.wordIndices) {
              reservedWordIndices.add(idx);
            }
            candidates.push({
              ...match.box,
              type: 'aadhaar',
              verhoeffValid: match.verhoeffValid,
            });
          }

          const vidResult = matchVidFromRun(
            run,
            ocrWidth,
            ocrHeight,
            imageWidth,
            imageHeight,
            maskVid,
          );
          for (const idx of vidResult.wordIndices) {
            reservedWordIndices.add(idx);
          }
          candidates.push(...vidResult.boxes);
        }

        const lineText = buildLineText(words);

        // 2. PAN
        candidates.push(
          ...detectPanInLine(
            lineText,
            reservedWordIndices,
            ocrWidth,
            ocrHeight,
            imageWidth,
            imageHeight,
          ),
        );

        // 3. DOB / Year of Birth
        const dobResult = detectDobInLine(
          lineText,
          reservedWordIndices,
          prevLineDobState,
          ocrWidth,
          ocrHeight,
          imageWidth,
          imageHeight,
        );
        candidates.push(...dobResult.boxes);
        prevLineDobState = {
          nonDobPending: dobResult.nextNonDobPending,
          yobPending: dobResult.nextYobPending,
        };

        // 4. Mobile (excluding words inside Aadhaar/VID runs)
        candidates.push(
          ...detectMobileInLine(
            lineText,
            reservedWordIndices,
            ocrWidth,
            ocrHeight,
            imageWidth,
            imageHeight,
          ),
        );
      }
    }
  }

  return deduplicateAndSummarize(candidates);
}

/**
 * Runs dual-pass OCR once via the shared worker/queue in aadhaarOcr.ts and extracts
 * all configured sensitive fields mapped back to working/original image coordinates.
 */
export async function detectAllSensitiveFields(
  image: DecodedImage,
  options?: MaskOptions,
  onProgress?: (update: OcrProgressUpdate) => void,
): Promise<AllFieldsDetectionResult> {
  const { blocks, ocrWidth, ocrHeight } = await runOcrBlocks(image, onProgress);
  return findSensitiveFieldsFromBlocks(
    blocks,
    ocrWidth,
    ocrHeight,
    image.width,
    image.height,
    options,
  );
}

/**
 * Filters out candidate field boxes that overlap >= 65% with existing solid redactions
 * or earlier accepted candidates in the same batch.
 */
export function filterDuplicateFieldBoxes(
  candidates: readonly DetectedFieldBox[],
  existingRedactions: readonly RedactionBox[],
): DetectedFieldBox[] {
  return filterNonOverlappingBoxes(candidates, existingRedactions);
}
