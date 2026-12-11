import { useCallback, useEffect, useRef, useState } from 'react';
import {
  detectAadhaarNumbers,
  filterDuplicateMaskBoxes,
  type OcrProgressUpdate,
} from '../lib/aadhaarOcr';
import { detectQrMaskBox } from '../lib/qrMasker';
import {
  detectAllSensitiveFields,
  filterDuplicateFieldBoxes,
  type AllFieldsDetectionResult,
} from '../lib/sensitiveFields';
import type { DecodedImage, RedactionBox, RedactionSource } from '../types/safeshare';

export interface StatusNotice {
  tone: 'success' | 'warning' | 'error';
  text: string;
}

interface UseAutoMaskingParams {
  image: DecodedImage | null;
  redactions: readonly RedactionBox[];
  addSolidRedactions: (rects: ReadonlyArray<Omit<RedactionBox, 'id' | 'mode'>>) => string[];
  removeRedactionById: (id: string) => void;
}

const MASK_SUMMARY_ORDER: ReadonlyArray<{
  key: Exclude<RedactionSource, 'manual'>;
  label: string;
}> = [
  { key: 'aadhaar', label: 'Aadhaar' },
  { key: 'qr', label: 'QR' },
  { key: 'pan', label: 'PAN' },
  { key: 'dob', label: 'DOB' },
  { key: 'mobile', label: 'mobile' },
  { key: 'vid', label: 'VID' },
];

function formatMaskAllSummary(rects: ReadonlyArray<Omit<RedactionBox, 'id' | 'mode'>>): string {
  const counts: Partial<Record<RedactionSource, number>> = {};
  for (const rect of rects) {
    if (!rect.source) continue;
    counts[rect.source] = (counts[rect.source] ?? 0) + 1;
  }

  const parts: string[] = [];
  for (const { key, label } of MASK_SUMMARY_ORDER) {
    const count = counts[key] ?? 0;
    if (count > 0) {
      parts.push(`${count} ${label}`);
    }
  }

  return `Masked: ${parts.join(', ')}. Please check the preview before downloading.`;
}

export function useAutoMasking({
  image,
  redactions,
  addSolidRedactions,
  removeRedactionById,
}: UseAutoMaskingParams) {
  const [isOcrRunning, setIsOcrRunning] = useState(false);
  const [isMaskAllRunning, setIsMaskAllRunning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrProgressUpdate | null>(null);
  const [ocrNotice, setOcrNotice] = useState<StatusNotice | null>(null);
  const [maskVid, setMaskVid] = useState(false);

  const [isQrRunning, setIsQrRunning] = useState(false);
  const [qrBoxId, setQrBoxId] = useState<string | null>(null);
  const [qrNotice, setQrNotice] = useState<StatusNotice | null>(null);

  const mountedRef = useRef(true);
  const imageGenRef = useRef(0);
  const ocrSeqRef = useRef(0);
  const qrSeqRef = useRef(0);
  const redactionsRef = useRef(redactions);
  redactionsRef.current = redactions;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    imageGenRef.current += 1;
    setIsOcrRunning(false);
    setIsMaskAllRunning(false);
    setOcrProgress(null);
    setOcrNotice(null);
    setIsQrRunning(false);
    setQrBoxId(null);
    setQrNotice(null);
  }, [image]);

  const isQrHidden = qrBoxId !== null && redactions.some((box) => box.id === qrBoxId);

  const runAadhaarAutoMask = useCallback(async () => {
    if (!image || isOcrRunning || isMaskAllRunning) {
      return;
    }

    const runImageGen = imageGenRef.current;
    const runSeq = ++ocrSeqRef.current;

    setIsOcrRunning(true);
    setOcrNotice(null);
    setOcrProgress({ status: 'loading OCR engine', progress: 0 });

    try {
      const detection = await detectAadhaarNumbers(image, (update) => {
        if (!mountedRef.current || runImageGen !== imageGenRef.current || runSeq !== ocrSeqRef.current) {
          return;
        }
        setOcrProgress(update);
      });

      if (!mountedRef.current || runImageGen !== imageGenRef.current || runSeq !== ocrSeqRef.current) {
        return;
      }

      const freshBoxes = filterDuplicateMaskBoxes(detection.boxes, redactionsRef.current);

      if (detection.totalMatches === 0) {
        setOcrNotice({
          tone: 'warning',
          text: 'No 12-digit Aadhaar number detected — please mask it manually. Please check the preview before downloading.',
        });
      } else if (freshBoxes.length === 0) {
        setOcrNotice({
          tone: 'success',
          text: 'Detected Aadhaar number is already masked. Please check the preview before downloading.',
        });
      } else {
        addSolidRedactions(
          freshBoxes.map((box) => ({
            ...box,
            source: 'aadhaar' as const,
          })),
        );
        const noun = freshBoxes.length === 1 ? 'number' : 'numbers';

        if (detection.verhoeffVerifiedCount > 0 && detection.verhoeffUnverifiedCount === 0) {
          setOcrNotice({
            tone: 'success',
            text: `Masked ${freshBoxes.length} Aadhaar ${noun} (checksum verified). Please check the preview before downloading.`,
          });
        } else if (detection.verhoeffVerifiedCount === 0) {
          setOcrNotice({
            tone: 'warning',
            text: `Masked ${freshBoxes.length} possible Aadhaar ${noun} (checksum unverified). Please check the preview before downloading.`,
          });
        } else {
          setOcrNotice({
            tone: 'success',
            text: `Masked ${freshBoxes.length} Aadhaar ${noun} (${detection.verhoeffVerifiedCount} checksum verified, ${detection.verhoeffUnverifiedCount} unverified). Please check the preview before downloading.`,
          });
        }
      }
    } catch {
      if (!mountedRef.current || runImageGen !== imageGenRef.current || runSeq !== ocrSeqRef.current) {
        return;
      }
      setOcrNotice({
        tone: 'error',
        text: 'Could not run Aadhaar OCR in this browser. Please mask the Aadhaar number manually. Please check the preview before downloading.',
      });
    } finally {
      if (mountedRef.current && runImageGen === imageGenRef.current && runSeq === ocrSeqRef.current) {
        setIsOcrRunning(false);
        setOcrProgress(null);
      }
    }
  }, [image, isOcrRunning, isMaskAllRunning, addSolidRedactions]);

  const toggleHideQr = useCallback(async () => {
    if (!image || isQrRunning || isMaskAllRunning) {
      return;
    }

    setQrNotice(null);

    if (isQrHidden && qrBoxId) {
      removeRedactionById(qrBoxId);
      setQrBoxId(null);
      return;
    }

    const runImageGen = imageGenRef.current;
    const runSeq = ++qrSeqRef.current;
    setIsQrRunning(true);

    try {
      const qrBox = await detectQrMaskBox(image);

      if (!mountedRef.current || runImageGen !== imageGenRef.current || runSeq !== qrSeqRef.current) {
        return;
      }

      if (!qrBox) {
        setQrBoxId(null);
        setQrNotice({
          tone: 'warning',
          text: 'No QR code detected. If your card shows a QR code, please mask it manually.',
        });
        return;
      }

      const [addedId] = addSolidRedactions([{ ...qrBox, source: 'qr' }]);
      setQrBoxId(addedId ?? null);
    } catch {
      if (!mountedRef.current || runImageGen !== imageGenRef.current || runSeq !== qrSeqRef.current) {
        return;
      }
      setQrBoxId(null);
      setQrNotice({
        tone: 'error',
        text: 'QR detection failed. Please mask the QR code manually.',
      });
    } finally {
      if (mountedRef.current && runImageGen === imageGenRef.current && runSeq === qrSeqRef.current) {
        setIsQrRunning(false);
      }
    }
  }, [image, isQrRunning, isMaskAllRunning, isQrHidden, qrBoxId, addSolidRedactions, removeRedactionById]);

  const runMaskAll = useCallback(async () => {
    if (!image || isOcrRunning || isMaskAllRunning || isQrRunning) {
      return;
    }

    const runImageGen = imageGenRef.current;
    const runOcrSeq = ++ocrSeqRef.current;
    const runQrSeq = ++qrSeqRef.current;
    const shouldScanQr = !isQrHidden;

    const isStale = () =>
      !mountedRef.current ||
      runImageGen !== imageGenRef.current ||
      runOcrSeq !== ocrSeqRef.current ||
      runQrSeq !== qrSeqRef.current;

    setIsMaskAllRunning(true);
    setOcrNotice(null);
    setQrNotice(null);
    setOcrProgress({ status: 'loading OCR engine', progress: 0 });

    try {
      const ocrPromise: Promise<
        { ok: true; value: AllFieldsDetectionResult } | { ok: false }
      > = detectAllSensitiveFields(image, { maskVid }, (update) => {
        if (isStale()) {
          return;
        }
        setOcrProgress(update);
      }).then(
        (value) => ({ ok: true as const, value }),
        () => ({ ok: false as const }),
      );

      const qrPromise: Promise<Omit<RedactionBox, 'id' | 'mode'> | null> = shouldScanQr
        ? detectQrMaskBox(image).catch(() => null)
        : Promise.resolve(null);

      const [ocrOutcome, detectedQrBox] = await Promise.all([ocrPromise, qrPromise]);

      if (isStale()) {
        return;
      }

      const existing = redactionsRef.current;

      if (!ocrOutcome.ok) {
        if (shouldScanQr && detectedQrBox) {
          const freshQr = filterDuplicateMaskBoxes([detectedQrBox], existing);
          if (freshQr.length > 0) {
            const [addedQrId] = addSolidRedactions([{ ...freshQr[0]!, source: 'qr' }]);
            setQrBoxId(addedQrId ?? null);
            setOcrNotice({
              tone: 'error',
              text: 'OCR failed in this browser, but 1 QR code was masked. Please mask text fields manually and check the preview before downloading.',
            });
            return;
          }
        }
        setOcrNotice({
          tone: 'error',
          text: 'Could not scan sensitive fields in this browser. Please mask them manually. Please check the preview before downloading.',
        });
        return;
      }

      const freshOcrBoxes = filterDuplicateFieldBoxes(ocrOutcome.value.boxes, existing);
      const ocrRectsToAdd: Array<Omit<RedactionBox, 'id' | 'mode'>> = freshOcrBoxes.map((box) => ({
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        source: box.type,
      }));

      let qrRectToAdd: Omit<RedactionBox, 'id' | 'mode'> | null = null;
      if (shouldScanQr && detectedQrBox) {
        const virtualExisting: RedactionBox[] = [
          ...existing,
          ...ocrRectsToAdd.map((rect, idx) => ({
            ...rect,
            id: `pending-ocr-${idx}`,
            mode: 'solid' as const,
          })),
        ];
        const freshQr = filterDuplicateMaskBoxes([detectedQrBox], virtualExisting);
        if (freshQr.length > 0) {
          qrRectToAdd = { ...freshQr[0]!, source: 'qr' };
        }
      }

      const rectsToAdd = qrRectToAdd ? [...ocrRectsToAdd, qrRectToAdd] : ocrRectsToAdd;

      if (rectsToAdd.length > 0) {
        const addedIds = addSolidRedactions(rectsToAdd);
        if (qrRectToAdd) {
          setQrBoxId(addedIds[addedIds.length - 1] ?? null);
        }
        setOcrNotice({
          tone: 'success',
          text: formatMaskAllSummary(rectsToAdd),
        });
      } else if (ocrOutcome.value.boxes.length > 0 || detectedQrBox !== null) {
        setOcrNotice({
          tone: 'success',
          text: 'All detected sensitive fields are already masked. Please check the preview before downloading.',
        });
      } else if (isQrHidden) {
        setOcrNotice({
          tone: 'warning',
          text: 'No additional sensitive fields detected — QR code is already masked. Please check the preview before downloading.',
        });
      } else {
        setOcrNotice({
          tone: 'warning',
          text: 'No sensitive fields detected — please mask manually. Please check the preview before downloading.',
        });
      }
    } finally {
      if (!isStale()) {
        setIsMaskAllRunning(false);
        setOcrProgress(null);
      }
    }
  }, [
    image,
    isOcrRunning,
    isMaskAllRunning,
    isQrRunning,
    isQrHidden,
    maskVid,
    addSolidRedactions,
  ]);

  return {
    isOcrRunning,
    isMaskAllRunning,
    ocrProgress,
    ocrNotice,
    maskVid,
    setMaskVid,
    runAadhaarAutoMask,
    runMaskAll,
    isQrRunning,
    isQrHidden,
    qrNotice,
    toggleHideQr,
  };
}
